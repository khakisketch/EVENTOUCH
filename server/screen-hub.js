'use strict';

// 독립 스크린 SSE 허브(프로세스당 하나).
//
// 흐름: 쓰기 커밋 → Postgres 트리거의 NOTIFY(커밋 시점에만 전달) → database.listen → 행사별로 150ms 디바운스 →
// 행사당 한 번에 하나만 도는 재조회(도는 동안 또 오면 dirty로 한 번 더) → 연결마다 장면을 계산해
// h가 바뀐 연결에만 `state`를 보낸다. 데이터는 항상 커밋된 DB 상태에서 읽고 클라이언트 입력은 방송하지 않는다(RT-01).
//
// 놓침 복구: 하트비트(기본 15초, 5~25초)마다 모든 스트림에 `ping`을 보내고, 같은 틱에 행사 판(events/event_workspaces
// revision)을 한 번의 질의로 확인해 움직인 행사를 다시 읽는다. LISTEN이 끊긴 동안은 틱이 2초로 줄고, 다시 붙으면 전체를 다시 읽는다.
// 프록시(Next rewrite)의 30초 유휴 제한보다 하트비트가 짧아야 한다.
//
// 시각 경계: 행사마다 가장 가까운 nextEdgeAt(추첨 신원 공개, 체크인 표시 만료)에 타이머를 걸어 DB 없이 캐시한 행으로 다시 계산한다.
//
// 상한(프로세스 메모리, 이 저장소의 허용된 패턴): 토큰당 3(가장 오래된 것을 닫는다), 프로세스당 500(넘으면 503).

const { createEventView } = require('./screen-projection');

const SCHEMA_CHANNEL = 'eventouch_screen';
const DEFAULTS = Object.freeze({
  debounceMs: 150,
  heartbeatMs: 15000,
  listenDownTickMs: 2000,
  perTokenMax: 3,
  perProcessMax: 500,
  presenceThrottleMs: 30000,
  rateLimitMs: 800,
  maxBufferedBytes: 1024 * 1024,
});
const HEARTBEAT_MIN_MS = 5000;
const HEARTBEAT_MAX_MS = 25000;
const MAX_TIMER_MS = 2 ** 31 - 1;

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
  const rateSeen = new Map(); // tokenHash -> at
  let schema = null;
  let listener = null;
  let heartbeatTimer = null;
  let lastPingAt = 0;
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
    if (connections.size >= settings.perProcessMax) return null;
    const siblings = byToken.get(tokenHash);
    if (siblings && siblings.size >= settings.perTokenMax) {
      const oldest = [...siblings].sort((a, b) => a.openedSeq - b.openedSeq)[0];
      endConnection(oldest, frame('bye', { reason: 'replaced' }));
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
      connection: 'keep-alive',
    });
    res.write('retry: 3000\n\n');
    sequence += 1;
    const conn = { id: sequence, openedSeq: sequence, tokenHash, eventId: String(eventId), screenId: String(screenId), req, res, lastH: null, closed: false };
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
      eventStates.set(eventId, { row: null, version: null, timer: null, edgeTimer: null, dirty: false, running: null, debounce: null });
    }
    return eventStates.get(eventId);
  }

  function dropEventState(eventId) {
    const state = eventStates.get(eventId);
    if (!state) return;
    if (state.debounce) clearTimeout(state.debounce);
    if (state.edgeTimer) clearTimeout(state.edgeTimer);
    eventStates.delete(eventId);
  }

  async function readEvent(eventId) {
    const result = await database.query(
      `SELECT e.id AS event_id, e.slug, e.payload AS event_payload, e.revision AS er,
              w.payload AS workspace_payload, w.revision AS wr, w.updated_at AS workspace_updated_at,
              COALESCE((SELECT array_agg(t.token_hash) FROM display_screen_tokens t
                         WHERE t.event_id = e.id AND t.revoked_at IS NULL), '{}') AS active_hashes
         FROM events e JOIN event_workspaces w ON w.event_id = e.id
        WHERE e.id = $1`,
      [eventId]
    );
    return result.rows[0] || null;
  }

  // 행사당 한 번에 하나. 도는 동안 요청이 오면 dirty로 표시해 끝난 뒤 한 번 더 돈다.
  function refreshEvent(eventId) {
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
            // 읽기 실패는 스트림을 닫지 않는다. 다음 NOTIFY·하트비트가 다시 시도한다.
            process.stderr.write('[eventouch] screen reload failed\n');
            return;
          }
          if (!byEvent.has(eventId)) return;
          publish(eventId, row);
        } while (state.dirty && !closed);
      } finally {
        state.running = null;
      }
    })();
    return state.running;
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

  // row가 null이면 행사가 없어진 것이다. 캐시한 행으로 다시 부를 수도 있다(시각 경계).
  function publish(eventId, row) {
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
      conn.lastH = key;
      send(conn, frame('state', envelope, `${envelope.v}.${envelope.t}`));
    }
    armEdge(eventId, edge, stamp);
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
      if (state.row && byEvent.has(eventId)) publish(eventId, state.row);
    }, delay);
    state.edgeTimer.unref?.();
  }

  // ---- NOTIFY ----------------------------------------------------------

  function onNotify(payload) {
    if (closed) return;
    const text = String(payload || '');
    const split = text.indexOf(':');
    if (split < 0) return;
    // NOTIFY 채널은 데이터베이스 전체가 공유한다. 다른 스키마(다른 배포·시험)의 알림은 무시한다.
    if (schema !== null && text.slice(0, split) !== schema) return;
    scheduleRefresh(text.slice(split + 1));
  }

  // ---- 하트비트 + 판 확인 -----------------------------------------------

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
      // 없어진 행사(삭제)도 다시 읽으면 gone으로 끝난다.
      if (!seen.has(id) || !known || known.version !== seen.get(id)) refreshEvent(id);
    }
  }

  async function tick() {
    if (closed || tickRunning) return;
    tickRunning = true;
    try {
      const stamp = now();
      if (stamp - lastPingAt >= settings.heartbeatMs - 50) {
        lastPingAt = stamp;
        for (const conn of [...connections]) {
          const state = eventStates.get(conn.eventId);
          send(conn, frame('ping', { v: state && state.version, t: stamp }));
        }
      }
      await versionCheck();
    } finally {
      tickRunning = false;
    }
  }

  function startTicker() {
    const listenerUp = () => settings.listen === false ? false : Boolean(listener && listener.connected);
    const loop = () => {
      const delay = listenerUp() ? settings.heartbeatMs : Math.min(settings.heartbeatMs, settings.listenDownTickMs);
      heartbeatTimer = setTimeout(async () => {
        await tick();
        if (!closed) loop();
      }, delay);
      heartbeatTimer.unref?.();
    };
    loop();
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
        onUp: () => { for (const id of [...byEvent.keys()]) scheduleRefresh(id); },
        ...(settings.listenBackoff || {}),
      });
    }
    lastPingAt = now();
    startTicker();
  }

  // ---- 스로틀(공개 읽기 경로가 쓴다) ---------------------------------------

  // 같은 토큰으로 800ms 안의 반복 호출은 거절한다. 거절이면 true.
  function rateLimited(tokenHash) {
    const stamp = now();
    const last = rateSeen.get(tokenHash);
    if (last !== undefined && stamp - last < settings.rateLimitMs) return true;
    rateSeen.set(tokenHash, stamp);
    // 제한 시간보다 오래된 기록은 쓸모가 없으므로 지운다(없는 토큰을 무더기로 보내도 메모리가 제한 시간 안의 요청 수를 넘지 않는다).
    if (rateSeen.size > 2000) {
      for (const [key, at] of rateSeen) if (stamp - at >= settings.rateLimitMs) rateSeen.delete(key);
    }
    return false;
  }

  // 마지막 통신 기록. 클라이언트가 시작한 요청(스트림 연결·폴링·alive)에서만 쓰고, 토큰당 30초에 한 번(전송 방식이 바뀌면 즉시).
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
    // 시험·진단용: LISTEN 연결을 끊어 재연결·복구 경로를 태운다.
    dropListener() { if (listener) listener.drop(); },
    // 시험·진단용 읽기
    stats() {
      return { connections: connections.size, tokens: byToken.size, events: byEvent.size, listening: Boolean(listener && listener.connected), draining };
    },
  };
}

module.exports = { createScreenHub, heartbeatFromEnv, SCHEMA_CHANNEL, HEARTBEAT_MIN_MS, HEARTBEAT_MAX_MS };
