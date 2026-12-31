'use strict';

// 독립 스크린 SSE 허브(프로세스당 하나).
//
// 흐름: 쓰기 커밋 → Postgres 트리거의 NOTIFY(커밋 시점에만 전달) → database.listen → 행사별로 150ms 디바운스 →
// 행사당 한 번에 하나만 도는 재조회(도는 동안 또 오면 dirty로 한 번 더) → 연결마다 장면을 계산해
// h가 바뀐 연결에만 `state`를 보낸다. 데이터는 항상 커밋된 DB 상태에서 읽고 클라이언트 입력은 방송하지 않는다(RT-01).
//
// 놓침 복구: 하트비트(기본 15초, 5~25초)마다 모든 스트림에 `ping`을 보낸다. ping은 DB와 무관한 자기 타이머로 돌아
// 느린 DB가 ping 간격을 프록시(Next rewrite)의 30초 유휴 제한 너머로 밀지 못한다. 판 확인은 따로 도는 두 번째 타이머가 한다:
// 행사 판(events/event_workspaces revision)을 한 번의 질의로 확인해 움직인 행사를 다시 읽고, 스트림을 보낸 뒤 아직
// 첫 `state`를 못 받은 연결(초기 읽기 실패)이 있는 행사도 다시 읽는다. LISTEN이 끊긴 동안은 판 확인이 2초로 줄고,
// 다시 붙으면 전체를 다시 읽는다. 반쯤 죽은 LISTEN 연결은 자기 탐침이 찾아낸다: 판 확인마다 LISTEN 연결 자신으로 nonce를 NOTIFY하고(풀 상태와 무관)
// probeTimeoutMs(기본 5초) 안에 돌아오지 않으면 LISTEN이 끊긴 것으로 보고 연결을 새로 맺는다.
//
// 시각 경계: 행사마다 가장 가까운 nextEdgeAt(추첨 신원 공개, 체크인 표시 만료)에 타이머를 걸어 DB 없이 캐시한 행으로 다시 계산한다.
//
// 상한(프로세스 메모리, 이 저장소의 허용된 패턴): 토큰당 3(넘으면 가장 오래된 것에 `bye {reason:'replaced'}`를 보내고 닫는다),
// 프로세스당 500(넘으면 503). 토큰당 스냅샷·alive·연결 호출은 각자 제한기를 쓴다(아래 limited).
//
// 보드 종류(follow·rotation·program)는 연결마다 앞·뒤 스로틀(boardThrottleMs, 기본 1초)을 둔다: 첫 변경은 바로 나가고
// 그 뒤 변경은 모아 마지막 것만 나간다. 체크인·현황 장면은 바로 나간다.

const { createEventView, BOARD_KINDS } = require('./screen-projection');
const { WITHOUT_LOG } = require('./workspace-columns');

const SCHEMA_CHANNEL = 'eventouch_screen';
const PROBE_PREFIX = 'probe\u0001';
const DEFAULTS = Object.freeze({
  debounceMs: 150,
  heartbeatMs: 15000,
  listenDownTickMs: 2000,
  perTokenMax: 3,
  perProcessMax: 500,
  presenceThrottleMs: 20000, // alive 주기(30초)보다 짧아야 alive가 조금 일찍 와도 기록된다. 기기 1대당 쓰기는 많아야 20초에 한 번
  // 토큰당 호출 제한. rateLimit:false면 끈다(시험).
  rateLimit: true,
  snapshotBurst: 4, // 스냅샷 GET: 한 토큰에 기기 3대가 1초 간격으로 폴링해도 걸리지 않는 토큰 버킷
  snapshotRefillPerSec: 4,
  aliveBurst: 3, // alive도 자기 제한기를 쓴다(스냅샷과 섞이지 않는다). 타이머가 겹친 기기 3대가 429를 받지 않는 버킷
  aliveRefillPerSec: 1.25,
  connectBurst: 4, // SSE 연결: 기기 3대가 한꺼번에 붙고 재시도해도 되지만 연결 폭주는 막는다
  connectRefillPerSec: 1,
  pressBurst: 4, // TV 앞에서 누르기: 사람이 이어 누르는 만큼
  pressRefillPerSec: 2,
  boardThrottleMs: 1000,
  probeTimeoutMs: 5000,
  initialRetryMs: 1000,
  maxBufferedBytes: 1024 * 1024,
});
const HEARTBEAT_MIN_MS = 5000;
const HEARTBEAT_MAX_MS = 25000;
const MAX_TIMER_MS = 2 ** 31 - 1;
const BUCKET_KEEP_MS = 5000;

function heartbeatFromEnv(env) {
  const value = Number(env && env.EVENTOUCH_SCREEN_HEARTBEAT_MS);
  if (!Number.isFinite(value) || value <= 0) return DEFAULTS.heartbeatMs;
  return Math.min(HEARTBEAT_MAX_MS, Math.max(HEARTBEAT_MIN_MS, Math.round(value)));
}

function frame(event, data, id) {
  return `${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

// options는 시험용 재정의다(환경 변수의 하트비트 한계는 운영 값이므로 시험은 options로 줄인다).
function createScreenHub({ database, env = process.env, options = {}, now = Date.now } = {}) {
  const settings = { ...DEFAULTS, heartbeatMs: heartbeatFromEnv(env), ...options };
  const connections = new Set();
  const byToken = new Map();
  const byEvent = new Map();
  const eventStates = new Map(); // eventId -> { row, version, timer, dirty, running, debounce }
  const presenceWritten = new Map(); // tokenHash -> { at, transport }
  const buckets = new Map(); // `${kind}:${tokenHash}` -> { tokens, at }
  const hooks = {}; // 시험용 훅(afterCheck): 확인과 등록 사이의 틈에 커밋을 끼워 넣는다
  let lastBucketSweep = 0;
  let probe = null; // { nonce, timer }
  let probeDown = false;
  let probeFailures = 0;
  let pingTimer = null;
  let schema = null;
  let listener = null;
  let heartbeatTimer = null;
  let draining = false;
  let closed = false;
  let sequence = 0;
  let tickRunning = false;

  // ---- 연결 -------------------------------------------------------------

  function endConnection(conn, finalFrame) {
    if (conn.closed) return;
    conn.closed = true;
    connections.delete(conn);
    const tokenSet = byToken.get(conn.tokenHash);
    if (tokenSet) { tokenSet.delete(conn); if (!tokenSet.size) byToken.delete(conn.tokenHash); }
    const eventSet = byEvent.get(conn.eventId);
    if (eventSet) {
      eventSet.delete(conn);
      if (!eventSet.size) {
        byEvent.delete(conn.eventId);
        dropEventState(conn.eventId);
      }
    }
    try {
      if (finalFrame && !conn.res.writableEnded && !conn.res.destroyed) conn.res.write(finalFrame);
      if (!conn.res.writableEnded) conn.res.end();
    } catch (error) {
      try { conn.res.destroy(); } catch (ignored) { /* 이미 끊긴 소켓 */ }
    }
  }

  function send(conn, text) {
    if (conn.closed) return false;
    try {
      if (conn.res.writableLength > settings.maxBufferedBytes) {
        // 읽지 않는 클라이언트가 서버 메모리를 쌓지 못하게 한다. 클라이언트는 재연결해 최신 스냅샷을 받는다.
        endConnection(conn);
        return false;
      }
      conn.res.write(text);
      return true;
    } catch (error) {
      endConnection(conn);
      return false;
    }
  }

  // 스트림을 연다. 응답 헤더·retry를 쓰고 등록한 뒤 돌려준다(스냅샷은 sendInitial이 그 뒤에 계산한다).
  // 상한을 넘으면 null(호출자가 503). 먼저 등록하므로 첫 조회와 스트림 사이의 변경은 놓치지 않는다(RT-03).
  function open({ tokenHash, eventId, screenId, req, res }) {
    if (draining || closed) return null;
    // 가벼운 확인을 기다리는 동안 클라이언트가 떠났으면 자리를 잡지 않는다.
    if (req.destroyed || res.destroyed || (res.socket && res.socket.destroyed)) return null;
    // 같은 토큰의 가장 오래된 연결을 먼저 내보낸다(그래야 프로세스 상한이 꽉 찬 때도 같은 화면의 새 연결이 자리를 얻는다).
    // 쫓겨난 클라이언트는 `bye {reason:'replaced'}`를 받으면 폴링으로 돌아가고 60초 이상 기다린 뒤에 SSE를 다시 시도한다.
    const siblings = byToken.get(tokenHash);
    if (siblings && siblings.size >= settings.perTokenMax) {
      const oldest = [...siblings].sort((a, b) => a.openedSeq - b.openedSeq)[0];
      endConnection(oldest, frame('bye', { reason: 'replaced' }));
    }
    if (connections.size >= settings.perProcessMax) return null;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
      connection: 'keep-alive',
    });
    res.write('retry: 3000\n\n');
    sequence += 1;
    const conn = { id: sequence, openedSeq: sequence, tokenHash, eventId: String(eventId), screenId: String(screenId), req, res, lastH: null, lastSentAt: 0, initialPending: true, closed: false };
    connections.add(conn);
    if (!byToken.has(tokenHash)) byToken.set(tokenHash, new Set());
    byToken.get(tokenHash).add(conn);
    if (!byEvent.has(conn.eventId)) byEvent.set(conn.eventId, new Set());
    byEvent.get(conn.eventId).add(conn);
    const onClose = () => endConnection(conn);
    req.on('close', onClose);
    res.on('close', onClose);
    res.on('error', onClose);
    return conn;
  }

  // 등록 뒤 최신 스냅샷을 읽어 첫 `state`(또는 `gone`)를 보낸다. 연결이 이미 닫혔으면 아무것도 하지 않는다.
  async function sendInitial(conn) {
    await refreshEvent(conn.eventId);
  }

  // ---- 행사 재조회 ------------------------------------------------------

  function stateFor(eventId) {
    if (!eventStates.has(eventId)) {
      eventStates.set(eventId, { row: null, version: null, edgeTimer: null, throttleTimer: null, retryTimer: null, dirty: false, running: null, debounce: null });
    }
    return eventStates.get(eventId);
  }

  function dropEventState(eventId) {
    const state = eventStates.get(eventId);
    if (!state) return;
    if (state.debounce) clearTimeout(state.debounce);
    if (state.edgeTimer) clearTimeout(state.edgeTimer);
    if (state.throttleTimer) clearTimeout(state.throttleTimer);
    if (state.retryTimer) clearTimeout(state.retryTimer);
    eventStates.delete(eventId);
  }

  async function readEvent(eventId) {
    const result = await database.query(
      `SELECT e.id AS event_id, e.slug, e.payload AS event_payload, e.revision AS er,
              ${WITHOUT_LOG} AS workspace_payload, w.revision AS wr, w.updated_at AS workspace_updated_at,
              COALESCE((SELECT array_agg(t.token_hash) FROM display_screen_tokens t
                         WHERE t.event_id = e.id AND t.revoked_at IS NULL), '{}') AS active_hashes
         FROM events e JOIN event_workspaces w ON w.event_id = e.id
        WHERE e.id = $1`,
      [eventId]
    );
    return result.rows[0] || null;
  }

  // 행사당 한 번에 하나. 도는 동안 요청이 오면 dirty로 표시해 끝난 뒤 한 번 더 돈다.
  // 열린 스트림이 없는 행사는 읽지 않고 상태도 만들지 않는다.
  function refreshEvent(eventId) {
    if (!byEvent.has(eventId)) return Promise.resolve();
    const state = stateFor(eventId);
    if (state.running) {
      state.dirty = true;
      return state.running;
    }
    state.running = (async () => {
      try {
        do {
          state.dirty = false;
          let row = null;
          try {
            row = await readEvent(eventId);
          } catch (error) {
            // 읽기 실패는 스트림을 닫지 않는다. 첫 `state`를 아직 못 받은 연결이 있으면 곧 다시 읽고,
            // 아니면 다음 NOTIFY·판 확인이 다시 시도한다.
            process.stderr.write('[eventouch] screen reload failed\n');
            scheduleInitialRetry(eventId, state);
            return;
          }
          if (!byEvent.has(eventId)) return;
          publish(eventId, row);
        } while (state.dirty && !closed);
      } finally {
        state.running = null;
        // 그사이 스트림이 모두 끝났으면 상태를 남기지 않는다.
        if (!byEvent.has(eventId)) dropEventState(eventId);
      }
    })();
    return state.running;
  }

  function hasPending(eventId) {
    const conns = byEvent.get(eventId);
    if (!conns) return false;
    for (const conn of conns) if (conn.initialPending) return true;
    return false;
  }

  function scheduleInitialRetry(eventId, state) {
    if (closed || state.retryTimer || !hasPending(eventId)) return;
    state.retryTimer = setTimeout(() => {
      state.retryTimer = null;
      if (hasPending(eventId)) refreshEvent(eventId);
    }, settings.initialRetryMs);
    state.retryTimer.unref?.();
  }

  function scheduleRefresh(eventId) {
    if (closed || !byEvent.has(eventId)) return;
    const state = stateFor(eventId);
    if (state.debounce) return;
    state.debounce = setTimeout(() => {
      state.debounce = null;
      refreshEvent(eventId);
    }, settings.debounceMs);
    state.debounce.unref?.();
  }

  // row가 null이면 행사가 없어진 것이다. 캐시한 행으로 다시 부를 수도 있다(시각 경계·보드 스로틀).
  function publish(eventId, row, { force = false } = {}) {
    const conns = byEvent.get(eventId);
    if (!conns || !conns.size) return;
    const state = stateFor(eventId);
    if (!row) {
      for (const conn of [...conns]) endConnection(conn, frame('gone', { code: 'SCREEN_NOT_FOUND' }));
      return;
    }
    state.row = row;
    state.version = `${row.er}.${row.wr}`;
    const stamp = now();
    const view = createEventView(row, stamp);
    const active = new Set(Array.isArray(row.active_hashes) ? row.active_hashes : []);
    let edge = null;
    let throttleDue = null;
    for (const conn of [...conns]) {
      const verdict = active.has(conn.tokenHash) ? view.state(conn.screenId) : 'gone';
      if (verdict === 'gone') { endConnection(conn, frame('gone', { code: 'SCREEN_NOT_FOUND' })); continue; }
      if (verdict === 'closed') { endConnection(conn, frame('gone', { code: 'SCREEN_EVENT_CLOSED' })); continue; }
      const envelope = view.envelope(view.screen(conn.screenId));
      if (envelope.nextEdgeAt !== null && (edge === null || envelope.nextEdgeAt < edge)) edge = envelope.nextEdgeAt;
      // 첫 전송이거나 장면 내용(h)이 바뀐 연결에만 보낸다. 다른 데스크의 스캔은 이 스크린의 h를 바꾸지 않는다.
      // 이름만 바뀐 경우(h 같음)도 새 판이므로 한 번 보낸다.
      const key = `${envelope.h}\u0000${envelope.screen.name}`;
      if (conn.lastH === key) continue;
      // 보드 종류는 앞·뒤 스로틀: 첫 변경은 바로, 직전 전송 뒤 boardThrottleMs 안의 변경은 모아 마지막 것만 보낸다.
      // 시각 경계(force)는 스로틀을 건너뛴다: 같은 결정이 모든 스크린에 같은 시각에 나가야 한다(RT-06).
      if (!force && conn.lastH !== null && settings.boardThrottleMs > 0 && BOARD_KINDS.has(envelope.screen.kind)) {
        const due = conn.lastSentAt + settings.boardThrottleMs;
        if (stamp < due) { if (throttleDue === null || due < throttleDue) throttleDue = due; continue; }
      }
      conn.lastH = key;
      conn.lastSentAt = stamp;
      conn.initialPending = false;
      send(conn, frame('state', envelope, `${envelope.v}.${envelope.t}`));
    }
    armEdge(eventId, edge, stamp);
    armThrottle(eventId, throttleDue, stamp);
  }

  function armThrottle(eventId, due, stamp) {
    const state = eventStates.get(eventId);
    if (!state) return;
    if (state.throttleTimer) { clearTimeout(state.throttleTimer); state.throttleTimer = null; }
    if (due === null || closed) return;
    state.throttleTimer = setTimeout(() => {
      state.throttleTimer = null;
      // 캐시한 최신 행으로 다시 계산한다. 스로틀 창이 지난 연결만 보내고 나머지는 다시 기다린다.
      if (state.row && byEvent.has(eventId)) publish(eventId, state.row);
    }, Math.min(MAX_TIMER_MS, Math.max(0, due - stamp) + 5));
    state.throttleTimer.unref?.();
  }

  function armEdge(eventId, edge, stamp) {
    const state = eventStates.get(eventId);
    if (!state) return;
    if (state.edgeTimer) { clearTimeout(state.edgeTimer); state.edgeTimer = null; }
    if (edge === null || closed) return;
    const delay = Math.min(MAX_TIMER_MS, Math.max(0, edge - stamp) + 25);
    state.edgeTimer = setTimeout(() => {
      state.edgeTimer = null;
      // DB를 읽지 않고 캐시한 행으로 다시 계산한다. 같은 서버 결정이 모든 스크린에 같은 시각에 나간다(RT-06).
      if (state.row && byEvent.has(eventId)) publish(eventId, state.row, { force: true });
    }, delay);
    state.edgeTimer.unref?.();
  }

  // ---- NOTIFY ----------------------------------------------------------

  function onNotify(payload) {
    // swallowNotify는 시험용: 연결은 살아 있지만 알림이 오지 않는 반쯤 죽은 LISTEN을 흉내 낸다.
    if (closed || hooks.swallowNotify) return;
    const text = String(payload || '');
    // 자기 탐침: 돌아왔으면 LISTEN 연결이 살아 있다. 다른 프로세스의 탐침은 nonce가 달라 무시된다.
    if (text.startsWith(PROBE_PREFIX)) {
      if (probe && text === `${PROBE_PREFIX}${probe.nonce}`) { clearTimeout(probe.timer); probe = null; probeDown = false; }
      return;
    }
    const split = text.indexOf(':');
    if (split < 0) return;
    // NOTIFY 채널은 데이터베이스 전체가 공유한다. 다른 스키마(다른 배포·시험)의 알림은 무시한다.
    if (schema !== null && text.slice(0, split) !== schema) return;
    scheduleRefresh(text.slice(split + 1));
  }

  // ---- 판 확인 · 탐침 · ping ----------------------------------------------

  function listenerUp() {
    return settings.listen === false ? false : Boolean(listener && listener.connected) && !probeDown;
  }

  // 반쯤 죽은 LISTEN 연결 찾기: nonce를 NOTIFY해 probeTimeoutMs 안에 돌아오는지 본다. 안 돌아오면 끊긴 것으로 보고
  // (판 확인 간격이 2초로 줄고) 연결을 새로 맺는다. 다시 붙으면 onUp이 모든 행사를 다시 읽는다.
  function sendProbe() {
    // probeDown이어도 탐침은 계속 보낸다: 하나라도 돌아오면 스스로 풀린다.
    if (settings.listen === false || !listener || !listener.connected || probe || !byEvent.size) return;
    const nonce = `${now()}-${(sequence += 1)}`;
    const entry = { nonce, timer: null };
    entry.timer = setTimeout(() => {
      if (probe !== entry) return;
      probe = null;
      probeDown = true;
      probeFailures += 1;
      if (listener && !hooks.noDrop) listener.drop(); // noDrop은 시험용: 재연결 없이 probeDown이 스스로 풀리는지 본다
    }, settings.probeTimeoutMs);
    entry.timer.unref?.();
    probe = entry;
    // 풀이 아니라 LISTEN 연결 자신으로 보낸다(같은 세션이 자기 알림을 받는다). 풀이 가득 차도 끊김으로 오해하지 않고,
    // 연결이 죽었으면 이 질의가 끝나지 않아 위 타이머가 판정한다. 오류는 연결 쪽에서 이미 재연결 경로를 탄다.
    listener.notify(`${PROBE_PREFIX}${nonce}`).catch(() => {});
  }

  async function versionCheck() {
    const ids = [...byEvent.keys()];
    if (!ids.length) return;
    let rows;
    try {
      rows = (await database.query(
        `SELECT e.id, e.revision AS er, w.revision AS wr
           FROM events e JOIN event_workspaces w ON w.event_id = e.id WHERE e.id = ANY($1::text[])`,
        [ids]
      )).rows;
    } catch (error) {
      return;
    }
    const seen = new Map(rows.map((row) => [String(row.id), `${row.er}.${row.wr}`]));
    for (const id of ids) {
      const known = eventStates.get(id);
      // 없어진 행사(삭제)도 다시 읽으면 gone으로 끝난다. 첫 `state`를 못 받은 연결이 있는 행사도 다시 읽는다.
      if (!seen.has(id) || !known || known.version !== seen.get(id) || hasPending(id)) refreshEvent(id);
    }
  }

  async function tick() {
    if (closed || tickRunning) return;
    tickRunning = true;
    try {
      sendProbe();
      await versionCheck();
    } finally {
      tickRunning = false;
    }
  }

  function startTicker() {
    const loop = () => {
      const delay = listenerUp() ? settings.heartbeatMs : Math.min(settings.heartbeatMs, settings.listenDownTickMs);
      heartbeatTimer = setTimeout(async () => {
        await tick();
        if (!closed) loop();
      }, delay);
      heartbeatTimer.unref?.();
    };
    loop();
    // ping은 DB를 기다리지 않는 자기 타이머다. `v`는 참고용일 뿐 클라이언트가 이 값으로 다시 읽지 않는다
    // (판은 쓰기마다 앞서 가므로 따라잡기는 서버 밀기와 판 확인이 맡는다).
    pingTimer = setInterval(() => {
      const stamp = now();
      for (const conn of [...connections]) {
        const state = eventStates.get(conn.eventId);
        send(conn, frame('ping', { v: state && state.version, t: stamp }));
      }
    }, settings.heartbeatMs);
    pingTimer.unref?.();
  }

  async function start() {
    try {
      schema = (await database.query('SELECT current_schema() AS schema')).rows[0].schema;
    } catch (error) {
      schema = null;
    }
    if (closed) return;
    if (settings.listen !== false && typeof database.listen === 'function') {
      listener = database.listen(SCHEMA_CHANNEL, onNotify, {
        // 다시 붙으면 끊긴 동안의 알림이 사라졌으므로 스트림이 있는 모든 행사를 다시 읽는다.
        onUp: () => {
          probeDown = false;
          if (probe) { clearTimeout(probe.timer); probe = null; }
          for (const id of [...byEvent.keys()]) scheduleRefresh(id);
        },
        ...(settings.listenBackoff || {}),
      });
    }
    startTicker();
  }

  // ---- 스로틀(공개 읽기 경로가 쓴다) ---------------------------------------

  // 토큰당 호출 제한기. 거절이면 true. kind마다 따로 센다(alive가 스냅샷을 막지 않는다).
  //   snapshot: 토큰 버킷(burst·초당 보충). 한 토큰에 기기 3대가 1초 간격으로 폴링해도 걸리지 않는다.
  //   connect:  토큰 버킷. SSE 연결 폭주를 막는다.
  //   press:    TV 앞에서 누르기. 사람이 이어 누르는 만큼만 받는다.
  //   alive:    토큰 버킷(burst 3). 클라이언트는 alive의 429를 무시한다(다음 주기에 다시 보낸다).
  const LIMITS = {
    snapshot: () => ({ burst: settings.snapshotBurst, perSec: settings.snapshotRefillPerSec }),
    connect: () => ({ burst: settings.connectBurst, perSec: settings.connectRefillPerSec }),
    alive: () => ({ burst: settings.aliveBurst, perSec: settings.aliveRefillPerSec }),
    press: () => ({ burst: settings.pressBurst, perSec: settings.pressRefillPerSec }),
  };

  function rateLimited(tokenHash, kind = 'snapshot') {
    if (settings.rateLimit === false) return false;
    const stamp = now();
    const key = `${kind}:${tokenHash}`;
    const entry = buckets.get(key);
    const { burst, perSec } = LIMITS[kind]();
    const tokens = entry ? Math.min(burst, entry.tokens + ((stamp - entry.at) / 1000) * perSec) : burst;
    const limited = tokens < 1;
    buckets.set(key, { tokens: limited ? tokens : tokens - 1, at: stamp });
    // 5초가 지난 기록은 가득 찬 버킷과 같으므로 지운다. 훑는 일은 초당 한 번만 한다(요청마다 전체를 훑지 않는다).
    if (stamp - lastBucketSweep >= 1000) {
      lastBucketSweep = stamp;
      for (const [id, value] of buckets) if (stamp - value.at > BUCKET_KEEP_MS) buckets.delete(id);
    }
    return limited;
  }

  // 마지막 통신 기록. 클라이언트가 시작한 요청(스트림 연결·폴링·alive)에서만 쓰고, 토큰당 20초에 한 번(전송 방식이 바뀌면 즉시).
  // 작업공간을 건드리지 않으므로 revision·NOTIFY가 생기지 않는다.
  function touchPresence(tokenHash, transport) {
    const stamp = now();
    const previous = presenceWritten.get(tokenHash);
    if (previous && previous.transport === transport && stamp - previous.at < settings.presenceThrottleMs) return;
    presenceWritten.set(tokenHash, { at: stamp, transport });
    if (presenceWritten.size > 5000) {
      for (const [key, value] of presenceWritten) if (stamp - value.at > 600000) presenceWritten.delete(key);
    }
    database.query(
      `UPDATE display_screen_tokens SET last_seen_at = now(), last_transport = $2
        WHERE token_hash = $1 AND revoked_at IS NULL`,
      [tokenHash, transport]
    ).catch(() => {
      // 통신 기록 실패가 화면 응답을 바꾸지 않는다. 다음 기회에 다시 기록한다.
      presenceWritten.delete(tokenHash);
    });
  }

  // ---- 종료 ------------------------------------------------------------

  // 서버를 닫기 전에 모든 스트림을 `bye`로 끝낸다. 열린 소켓이 server.close()를 붙잡아 30초 데드라인에 닿는 일을 막는다.
  function drain() {
    draining = true;
    for (const conn of [...connections]) endConnection(conn, frame('bye', { reason: 'shutdown' }));
  }

  async function close() {
    if (closed) return;
    drain();
    closed = true;
    if (heartbeatTimer) clearTimeout(heartbeatTimer);
    if (pingTimer) clearInterval(pingTimer);
    if (probe) { clearTimeout(probe.timer); probe = null; }
    for (const [id] of [...eventStates]) dropEventState(id);
    if (listener) {
      const handle = listener;
      listener = null;
      await handle.close();
    }
  }

  const ready = start();
  ready.catch(() => {});

  return {
    ready,
    open,
    sendInitial,
    rateLimited,
    touchPresence,
    drain,
    close,
    settings,
    hooks,
    // 시험·진단용: LISTEN 연결을 끊어 재연결·복구 경로를 태운다.
    dropListener() { if (listener) listener.drop(); },
    // 시험·진단용 읽기
    stats() {
      return { connections: connections.size, tokens: byToken.size, events: byEvent.size, eventStates: eventStates.size, probeFailures, listening: Boolean(listener && listener.connected) && !probeDown, draining };
    },
  };
}

module.exports = { createScreenHub, heartbeatFromEnv, SCHEMA_CHANNEL, HEARTBEAT_MIN_MS, HEARTBEAT_MAX_MS };
