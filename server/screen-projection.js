'use strict';

// 독립 스크린이 받는 공개 스냅샷(봉투)의 계약과 그것을 만드는 곳.
//
// ── 계약 (GET /api/public/screens/:token, SSE `state` 이벤트, 폴링이 모두 같은 봉투를 쓴다) ──
//   { v:        `${events.revision}.${event_workspaces.revision}`   // 행사·작업공간 판. 순서 비교는 (er, wr, t)
//     t:        서버가 이 봉투를 계산한 시각(ms). 판이 같아도 시각으로 만료·공개 시점이 바뀌면 커진다
//     h:        장면 내용의 sha256 앞 16자리(hex). v·t·serverTimeMs·nextEdgeAt와 스크린 이름은 빠진다. 같은 내용을 보는 스크린은 h가 같다
//     serverTimeMs: 서버 시계(ms). 클라이언트가 자기 시계와의 차이를 잰다
//     status:   'ok' | 'standby'
//     standby?: 'not-ready' | 'feature-off' | 'desk-missing'      // status가 standby일 때만, 그때는 장면 조각이 없다
//     screen:   { name, kind }                                    // kind = content.kind
//     nextEdgeAt: number | null                                   // 시각만으로 장면이 바뀌는 가장 가까운 순간(ms)
//     board?:      { event, workspace }                           // follow·rotation·program
//     checkins?:   { desk:{name, action}, items:[{key, action, at, expiresAt, reentry?, name?, company?}] }  // 최대 3, 최신순
//     attendance?: { inside, cumulative, exited, total, updatedAt }
//     welcome?:    { eventName, date, venueName }
//     timetable?:  { eventSlug, program:[...], image:{fileId, alt}|null }
//   }
//   상태 코드: 토큰 모양 불일치·없음·해제·삭제는 모두 404 SCREEN_NOT_FOUND 하나, 행사 종료·보관은 410 SCREEN_EVENT_CLOSED.
//
// ── 개인정보 (H14) ──
//   - 이 파일에서 참가자 레코드는 `name`과 `company` 두 필드만 읽는다(판정용 상태 플래그 제외). 전화·이메일·티켓·참가자 id·
//     추가 질문 답은 읽는 코드가 없으므로 보낼 수도 없다. 관리자 객체를 내려보낸 뒤 숨기는 방식은 쓰지 않는다.
//   - 이름은 screenPublic.name 이 'none'(기본)이면 아예 없고, 'masked'면 maskName, 'full'이면 그대로. 소속은 screenPublic.company 일 때만.
//   - 공개 정책이 확인(confirmedAt)되지 않았으면 'none'/false로 본다.
//   - 추첨 당첨자 이름은 기존 추첨 정책(publicWinner)을 그대로 따른다. screenPublic은 체크인 장면에만 적용된다.
//
// ── 장면 ──
//   board 종류의 workspace는 공개 행사 투영(publicWorkspace)에서 BOARD_KEYS만 고른 것이다. 이 키들은 DisplayBoard의
//   toBoard가 읽는 키와 정확히 같다(시험이 pruned/full 동치를 확인한다).

const crypto = require('node:crypto');
const { publicEvent, publicWorkspace, publicDisplay } = require('./public-events');
const { checkinStats } = require('../apps/web/lib/checkin-stats.cjs');

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const BOARD_KEYS = Object.freeze([
  'notices', 'program', 'modules', 'questions', 'photos', 'display', 'quizLive', 'quizConfig', 'branding',
  'drawPrograms', 'drawStyle', 'luckyDigits', 'venue',
]);
const BOARD_KINDS = new Set(['follow', 'rotation', 'program']);
const CHECKIN_MAX_ITEMS = 3;
const CHECKIN_SECONDS_MIN = 5;
const CHECKIN_SECONDS_MAX = 30;
const CHECKIN_SECONDS_DEFAULT = 10;
// 마지막 통신이 이 안이면 연결됨. 하트비트(5~25초)와 alive(30초)를 한 번 놓쳐도 끊김으로 보지 않는 값.
const PRESENCE_CONNECTED_MS = 75000;
const NAME_POLICIES = new Set(['none', 'masked', 'full']);

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function array(value) {
  return Array.isArray(value) ? value : [];
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function tokenHashOf(token) {
  return sha256(String(token));
}

function isTokenShape(token) {
  return typeof token === 'string' && TOKEN_SHAPE.test(token);
}

// 키 순서와 무관한 직렬화(같은 장면이면 같은 h).
function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

// 공개 화면용 가린 이름. 홍길동→홍*동, 김철→김*, 남궁민수→남**수, Latin 단어는 첫 글자 + ***.
function maskName(value) {
  const words = String(value === undefined || value === null ? '' : value).trim().split(/\s+/).filter(Boolean);
  return words.map((word) => {
    const chars = Array.from(word);
    if (/^[A-Za-z]/.test(word)) return `${chars[0]}***`;
    if (chars.length <= 1) return '*';
    if (chars.length === 2) return `${chars[0]}*`;
    return `${chars[0]}${'*'.repeat(chars.length - 2)}${chars[chars.length - 1]}`;
  }).join(' ');
}

// 확인(confirmedAt)된 정책만 효력이 있다. 확인 없는 값은 비공개로 본다.
function screenPublicPolicy(workspace) {
  const stored = object(object(workspace).screenPublic);
  const confirmed = typeof stored.confirmedAt === 'string' && stored.confirmedAt !== '';
  return {
    name: confirmed && NAME_POLICIES.has(stored.name) ? stored.name : 'none',
    company: confirmed && stored.company === true,
  };
}

function screenPresence(lastSeenAt, nowMs) {
  if (lastSeenAt === null || lastSeenAt === undefined || lastSeenAt === '') return 'never';
  const seen = lastSeenAt instanceof Date ? lastSeenAt.getTime() : Date.parse(lastSeenAt);
  if (!Number.isFinite(seen)) return 'never';
  return nowMs - seen <= PRESENCE_CONNECTED_MS ? 'connected' : 'lost';
}

// 토큰으로 스크린 행사 상태를 한 번에 읽는다(토큰 → 행사 → 작업공간, 같은 스냅샷).
async function loadScreen(database, tokenHash) {
  const result = await database.query(
    `SELECT t.screen_id, t.generation, e.id AS event_id, e.slug, e.payload AS event_payload,
            e.revision AS er, w.payload AS workspace_payload, w.revision AS wr, w.updated_at AS workspace_updated_at
       FROM display_screen_tokens t
       JOIN events e ON e.id = t.event_id
       JOIN event_workspaces w ON w.event_id = e.id
      WHERE t.token_hash = $1 AND t.revoked_at IS NULL`,
    [tokenHash]
  );
  return result.rows[0] || null;
}

// alive용 가벼운 읽기: 판과 스크린 상태만. 작업공간 전체를 읽지 않는다.
async function loadScreenVersion(database, tokenHash) {
  const result = await database.query(
    `SELECT t.screen_id, e.id AS event_id, e.payload->>'stage' AS stage,
            e.revision AS er, w.revision AS wr, w.payload->'screens' AS screens
       FROM display_screen_tokens t
       JOIN events e ON e.id = t.event_id
       JOIN event_workspaces w ON w.event_id = e.id
      WHERE t.token_hash = $1 AND t.revoked_at IS NULL`,
    [tokenHash]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    eventId: String(row.event_id),
    screenId: String(row.screen_id),
    stage: String(row.stage || '').toUpperCase(),
    v: `${row.er}.${row.wr}`,
    screen: liveScreen(row.screens, row.screen_id),
  };
}

function liveScreen(screens, screenId) {
  const found = array(screens).find((item) => item && typeof item === 'object' && item.id === screenId);
  return found && !found.deletedAt && !found.revokedAt ? found : null;
}

function isCancelledPerson(person) {
  return person.erased === true || person.revoked === true || person.cancelled === true ||
    String(person.status || '').toUpperCase() === 'CANCELLED';
}

// 한 행사 행(loadScreen의 결과)에서 장면을 계산하는 뷰. 같은 행에서 여러 스크린이 같은 내용이면 장면을 한 번만 만든다.
function createEventView(row, now) {
  const raw = object(row.workspace_payload);
  const eventPayload = object(row.event_payload);
  const stage = String(eventPayload.stage || '').toUpperCase();
  const features = array(eventPayload.features);
  const version = `${row.er}.${row.wr}`;
  const policy = screenPublicPolicy(raw);
  const scenes = new Map();
  let publicEventCache;
  let baseCache;
  let statsCache;

  const eventRow = () => {
    if (publicEventCache === undefined) {
      publicEventCache = publicEvent({ id: row.event_id, slug: row.slug, payload: eventPayload });
    }
    return publicEventCache;
  };
  const base = () => {
    if (baseCache === undefined) baseCache = publicWorkspace(raw, eventRow());
    return baseCache;
  };
  const stats = () => {
    if (statsCache === undefined) statsCache = checkinStats(raw);
    return statsCache;
  };

  // 시각만으로 공개 화면이 바뀌는 순간: 추첨 당첨자 신원 공개(identityRevealAt).
  function revealEdge() {
    let edge = null;
    const consider = (winner) => {
      const at = Date.parse(object(winner).identityRevealAt);
      if (Number.isFinite(at) && at > now && (edge === null || at < edge)) edge = at;
    };
    for (const module of array(raw.modules)) {
      for (const result of array(object(module).drawHistory)) array(object(result).winners).forEach(consider);
    }
    for (const program of array(raw.drawPrograms)) array(object(program).winners).forEach(consider);
    return edge;
  }

  function boardScene(content) {
    const projection = base();
    let display = projection.display;
    if (content.kind === 'rotation') display = publicDisplay({ type: 'idle', moduleId: null }, projection.modules);
    if (content.kind === 'program') display = publicDisplay(object(content.display), projection.modules);
    const workspace = {};
    for (const key of BOARD_KEYS) if (Object.hasOwn(projection, key)) workspace[key] = projection[key];
    return { parts: { board: { event: eventRow(), workspace: { ...workspace, display } } }, nextEdgeAt: revealEdge() };
  }

  function checkinsScene(content) {
    const deskId = String(content.deskId || '');
    const desk = array(raw.desks).find((item) => item && typeof item === 'object' && String(item.id) === deskId && !item.deletedAt);
    const action = desk ? String(desk.action || '').toUpperCase() : '';
    if (!desk || (action !== 'IN' && action !== 'OUT')) return { standby: 'desk-missing' };
    const seconds = Number.isInteger(content.showSeconds) && content.showSeconds >= CHECKIN_SECONDS_MIN &&
      content.showSeconds <= CHECKIN_SECONDS_MAX ? content.showSeconds : CHECKIN_SECONDS_DEFAULT;
    const oldest = now - seconds * 1000;
    const people = new Map(array(raw.participants).filter((item) => item && typeof item === 'object').map((item) => [String(item.id), item]));
    const items = [];
    // checks는 최신순이다. 표시 창보다 오래된 첫 행에서 멈춘다.
    for (const check of array(raw.checks)) {
      if (!check || typeof check !== 'object') continue;
      const at = Date.parse(check.at);
      if (!Number.isFinite(at)) continue;
      if (at < oldest) break;
      if (String(check.deskId) !== deskId || check.corrected === true || check.source) continue;
      if (check.action !== 'IN' && check.action !== 'OUT') continue;
      const person = people.get(String(check.participantId));
      if (!person || isCancelledPerson(person)) continue;
      const item = { key: String(check.id), action: check.action, at, expiresAt: at + seconds * 1000 };
      if (check.action === 'IN' && object(check.before).everIn === true) item.reentry = true;
      // 참가자 레코드에서 읽는 것은 이름과 소속뿐이다.
      if (policy.name === 'masked') item.name = maskName(person.name);
      if (policy.name === 'full') item.name = String(person.name === undefined || person.name === null ? '' : person.name);
      if (policy.company && typeof person.company === 'string' && person.company.trim()) item.company = person.company;
      items.push(item);
      if (items.length >= CHECKIN_MAX_ITEMS) break;
    }
    const edges = items.map((item) => item.expiresAt).filter((value) => value > now);
    return {
      parts: { checkins: { desk: { name: String(desk.name || ''), action }, items } },
      nextEdgeAt: edges.length ? Math.min(...edges) : null,
    };
  }

  function buildScene(content) {
    const kind = String(content.kind || 'welcome');
    if (!eventRow()) return { kind, standby: 'not-ready' };
    if (!features.includes('screen')) return { kind, standby: 'feature-off' };
    if (BOARD_KINDS.has(kind)) return { kind, ...boardScene({ ...content, kind }) };
    if (kind === 'checkins') return { kind, ...checkinsScene(content) };
    if (kind === 'attendance') {
      const { inside, cumulative, exited, total } = stats();
      return {
        kind,
        parts: { attendance: { inside, cumulative, exited, total, updatedAt: row.workspace_updated_at ? new Date(row.workspace_updated_at).toISOString() : null } },
        nextEdgeAt: null,
      };
    }
    if (kind === 'timetable') {
      const projection = base();
      const image = projection.timetable && projection.timetable.image && projection.timetable.image.fileId
        ? { fileId: projection.timetable.image.fileId, alt: String(projection.timetable.alt || '') } : null;
      return { kind, parts: { timetable: { eventSlug: eventRow().slug, program: projection.program, image } }, nextEdgeAt: null };
    }
    const event = eventRow();
    return {
      kind: 'welcome',
      parts: { welcome: { eventName: event.name, date: event.date, venueName: String(base().venue.name || '') } },
      nextEdgeAt: null,
    };
  }

  function sceneFor(content) {
    const source = object(content);
    const key = stableStringify(source);
    if (!scenes.has(key)) {
      const built = buildScene(source);
      const body = built.standby ? { status: 'standby', standby: built.standby } : { status: 'ok', ...built.parts };
      const stable = { ...body };
      // updatedAt은 어떤 쓰기에도 바뀌어 h를 흔들므로 장면 동일성에서 뺀다.
      if (stable.attendance) stable.attendance = { ...stable.attendance, updatedAt: undefined };
      scenes.set(key, { kind: built.kind, body, canonical: stableStringify(stable), nextEdgeAt: built.nextEdgeAt ?? null });
    }
    return scenes.get(key);
  }

  return {
    eventId: String(row.event_id),
    stage,
    version,
    now,
    // 'ok' | 'gone'(404) | 'closed'(410)
    state(screenId) {
      if (!liveScreen(raw.screens, screenId)) return 'gone';
      if (stage === 'ENDED' || stage === 'ARCHIVED') return 'closed';
      return 'ok';
    },
    screen(screenId) {
      return liveScreen(raw.screens, screenId);
    },
    envelope(screen) {
      const scene = sceneFor(screen.content);
      // h는 장면 내용만의 해시다(스크린 이름은 뺀다). 같은 내용을 보는 스크린은 같은 h를 갖는다.
      const h = sha256(scene.canonical).slice(0, 16);
      return {
        v: version,
        t: now,
        h,
        serverTimeMs: now,
        ...scene.body,
        screen: { name: String(screen.name || ''), kind: scene.kind },
        nextEdgeAt: scene.nextEdgeAt,
      };
    },
  };
}

// 한 요청의 판정: { kind:'ok', envelope } | { kind:'gone' } | { kind:'closed' }
function evaluateScreen(row, now = Date.now()) {
  const view = createEventView(row, now);
  const state = view.state(String(row.screen_id));
  if (state !== 'ok') return { kind: state };
  return { kind: 'ok', envelope: view.envelope(view.screen(String(row.screen_id))), view };
}

module.exports = {
  BOARD_KEYS,
  PRESENCE_CONNECTED_MS,
  CHECKIN_SECONDS_MIN,
  CHECKIN_SECONDS_MAX,
  CHECKIN_SECONDS_DEFAULT,
  maskName,
  screenPublicPolicy,
  screenPresence,
  tokenHashOf,
  isTokenShape,
  stableStringify,
  loadScreen,
  loadScreenVersion,
  liveScreen,
  createEventView,
  evaluateScreen,
};
