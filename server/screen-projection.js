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
//     nextEdgeAt: number | null                                   // 시각만으로 장면이 바뀌는 가장 가까운 순간(ms): 당첨자 신원 공개, 체크인 표시 만료, 추첨 회전 만료, 룰렛 시작·종료
//     board?:      { event, workspace }                           // follow·rotation·program
//     press?:      { do, seen } | { do:'', why }                  // 추첨·룰렛 장면에서 누르면 하는 일(server/screen-press.js). TV는 seen을 그대로 POST …/press에 돌려보낸다
//     checkins?:   { desk:{name, action}, items:[{key, action, at, expiresAt, reentry?, name?, company?}] }  // 최대 3, 최신순
//     attendance?: { inside, cumulative, exited, total, updatedAt }
//     welcome?:    { eventName, date, venueName }
//     timetable?:  { eventSlug, date, program:[...], image:{fileId, alt, sessionId, title}|null }  // image = 진행 중(없으면 오늘 다음) 일정의 이미지, 일정 이미지가 없으면 행사 타임테이블 이미지   // date = 행사 날짜(YYYY-MM-DD, 없으면 '')
//   }
//   상태 코드: 토큰 모양 불일치·없음·해제·삭제는 모두 404 SCREEN_NOT_FOUND 하나, 행사 종료·보관은 410 SCREEN_EVENT_CLOSED.
//   checkins.items[].key는 체크인 id의 sha256 앞 16자리(목록 키 전용)다. 명령 id(영수증 키)를 그대로 내보내지 않는다.
//
// ── 전송 계약 (클라이언트가 지킬 것) ──
//   GET  /api/public/screens/:token          스냅샷(폴링 폴백 겸용). 토큰 버킷: 토큰당 burst 4, 초당 4 보충(기기 3대가 1초 폴링해도 안 걸림). 넘으면 429 + retry-after:1
//   GET  /api/public/screens/:token/stream   SSE. 토큰당 연결 버킷(burst 4, 초당 1). 넘으면 429, 프로세스 상한이면 503(둘 다 폴링으로 버티고 다시 시도)
//   GET  /api/public/screens/:token/alive    204, 본문·판 머리글 없음. 접속 기록(presence)만 갱신한다. 404/410이면 스크린이 사라진 것. 자기 토큰 버킷(burst 3). 클라이언트는 alive의 429를 무시한다(다음 주기에 다시 보낸다)
//   POST /api/public/screens/:token/press    { commandId, seen } → { did }. 이 주소로 할 수 있는 하나뿐인 쓰기다: 그 TV에 지금 나오는 추첨·룰렛을 돌리고 멈춘다.
//     seen이 지금 상태와 다르면 409 SCREEN_PRESS_STALE. 같은 commandId는 저장된 답을 돌려준다. 당첨자·경품은 답에 없고 봉투로 온다. 토큰당 burst 4, 초당 2
//   SSE 프레임: `state`(봉투) · `ping {v,t}` · `gone {code}`(404/410 의미, 다시 연결하지 말 것) · `bye {reason}`.
//   - `ping.v`는 참고용이다. 클라이언트는 ping의 판이 앞섰다고 다시 읽지 않는다(판은 관련 없는 쓰기로도 계속 앞선다).
//     서버가 밀어 주고 하트비트마다 판을 확인해 따라잡으므로 라이브 중에는 클라이언트 쪽 따라잡기가 필요 없다.
//   - 순서 비교는 (er, wr, t). 같은 h의 `state`는 내용이 같다(이름만 바뀐 경우는 판·이름이 달라 한 번 더 온다).
//   - `bye {reason:'replaced'}`: 같은 토큰의 네 번째 기기가 가장 오래된 연결을 밀어냈다. 쫓겨난 클라이언트는 SSE를 닫고
//     스냅샷 폴링으로 돌아가며, 60초 이상 기다린 뒤에만 SSE를 다시 시도한다(기기 두 대가 서로를 밀어내며 도는 일을 막는다).
//   - `bye {reason:'shutdown'}`: 서버가 내려간다. EventSource의 retry(3초)로 다시 붙는다.
//   - 보드 종류(follow·rotation·program)는 연결마다 1초 앞·뒤 스로틀이 걸려 변경이 모여 나갈 수 있다. 체크인·현황은 바로 나간다.
//   - 스트림은 연결 직후 최신 `state`를 한 번 보낸다. 첫 읽기가 실패하면 서버가 곧 다시 시도하므로 클라이언트가 따로 재요청하지 않는다.
//
// ── 개인정보 (H14) ──
//   - 이 파일에서 참가자 레코드는 `name`과 `company` 두 필드만 읽는다(판정용 상태 플래그 제외). 전화·이메일·티켓·참가자 id·
//     추가 질문 답은 읽는 코드가 없으므로 보낼 수도 없다. 관리자 객체를 내려보낸 뒤 숨기는 방식은 쓰지 않는다.
//   - 이름은 screenPublic.name 이 'none'(기본)이면 아예 없고, 'masked'면 maskName, 'full'이면 그대로. 소속은 screenPublic.company 일 때만.
//   - 공개 정책이 확인(confirmedAt)되지 않았으면 'none'/false로 본다.
//   - 추첨 당첨자 이름은 기존 추첨 정책(publicWinner)을 그대로 따른다. screenPublic은 체크인 장면에만 적용된다.
//
// ── 장면 ──
//   board 종류의 workspace는 공개 행사 투영(publicWorkspace)에서 BOARD_KEYS만 고른 것이다. BOARD_KEYS는 DisplayBoard의
//   toBoard가 직접 읽는 키를 모두 포함하고(시험이 소스에서 읽는 키를 뽑아 확인한다), toBoard가 받는 workspace 타입에 선언된 키만
//   담는다. 그래서 가려낸 workspace로도 대형 화면과 같은 장면이 그려진다.
//   program 종류 중 추첨 준비(ready) 화면은 투영 시점에 따라간다: 내용을 정한 뒤 그 프로그램의 공개된 결과가 생기면
//   가장 새 결과(drawId)로 바꿔 보낸다. 저장된 내용·workspace.display는 바꾸지 않는다.
//   board.workspace.drawSpin({ programId, startedAt } | null, 추첨 기능이 켜진 행사만)은 그 스크린이 실제로 그리는 장면 기준이다:
//   같은 추첨 장면을 가리지 않고 보이는 스크린만 회전을 받고(follow는 대형 화면과 같다), 회전이 끝나는 순간은 nextEdgeAt이다.
//   회전은 당첨을 정하지 않는다(server/draw-spin.js). 회전이 시작·취소되거나 결과로 바뀌면 h가 바뀌어 곧바로 밀려 나간다.

const crypto = require('node:crypto');
const { publicEvent, publicWorkspace, publicDisplay, publicQuizRank, publicVoteBoard, publicStageWheel, shownScenes } = require('./public-events');
const { exposedDrawSpin } = require('./draw-spin');
const { pressOf, publicPress } = require('./screen-press');
const { WITHOUT_LOG } = require('./workspace-columns');
const { rouletteSchedule } = require('./roulette-schedule');
const { wheelOf } = require('./roulette-wheels');
const { checkinStats } = require('../apps/web/lib/checkin-stats.cjs');

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const BOARD_KEYS = Object.freeze([
  'notices', 'program', 'modules', 'questions', 'photos', 'display', 'quizLive', 'quizConfig', 'branding',
  'drawPrograms', 'drawStyle', 'liveStyle', 'luckyDigits', 'venue', 'drawSpin', 'scenes', 'quizRank', 'stageWheel',
]);
const BOARD_KINDS = new Set(['follow', 'rotation', 'program']);
// 퀴즈 진행 스크린: 진행 중이면 대형 화면과 같은 퀴즈 장면(board), 아니면 대기 문구(quizWait).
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
            e.revision AS er, ${WITHOUT_LOG} AS workspace_payload, w.revision AS wr, w.updated_at AS workspace_updated_at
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

  // 룰렛 장면이 시각만으로 바뀌는 순간: 돌릴 수 있는 시간의 시작과 끝(끝나는 순간까지는 돌릴 수 있다).
  function wheelEdge(display) {
    const wheel = wheelOf(raw, display.rouletteId);
    const { valid, start, end } = rouletteSchedule(wheel ? wheel.config : {});
    if (!valid) return null;
    const next = [start, end === null ? null : end + 1].filter((at) => at !== null && at > now);
    return next.length ? Math.min(...next) : null;
  }

  // 타임테이블 장면의 그림: 지금 진행 중인 일정의 이미지, 없으면 오늘(한국 시각) 다음에 시작하는 이미지 있는 일정의 이미지.
  // 일정 이미지가 하나도 없는 행사만 행사 전체 타임테이블 이미지로 대신한다(옛 행사가 화면 그림을 잃지 않게).
  // 일정 이미지가 있는데 오늘 해당하는 일정이 없을 때도 같은 대신 그림이다. 둘 다 없으면 그림 없이 목록이 전체 너비를 쓴다.
  // 시각은 서버 시계(+09:00, 일정 날짜 또는 행사 날짜 기준)로 잰다.
  // 그림이 바뀌는 순간(이미지 일정의 시작·종료, 이미지 일정이 다른 날이면 한국 시각 자정)을 nextEdgeAt으로 내보내 SSE가 그 시각에 다시 밀어 준다.
  function sessionImage(program, eventDate, timetable) {
    const KST_DAY = 86400000;
    const today = new Date(now + 9 * 3600000).toISOString().slice(0, 10);
    const midnight = Date.parse(`${today}T00:00:00+09:00`) + KST_DAY;
    let live = null;
    let upcoming = null;
    let edge = null;
    const consider = (at) => { if (edge === null || at < edge) edge = at; };
    for (const item of array(program)) {
      const picture = object(object(item).image);
      if (!picture.fileId) continue;
      const date = String(item.date || eventDate || '');
      const start = Date.parse(`${date}T${item.start}:00+09:00`);
      const end = Date.parse(`${date}T${item.end}:00+09:00`);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      const entry = { fileId: String(picture.fileId), alt: String(picture.alt || ''), sessionId: String(item.id || ''), title: String(item.title || '') };
      if (start <= now && now < end) {
        if (!live) live = entry;
        consider(end);
      } else if (start > now) {
        if (start < midnight) {
          if (!upcoming || start < upcoming.start) upcoming = { ...entry, start };
          consider(start);
        } else consider(midnight);
      }
    }
    const fallbackFile = String(object(object(timetable).image).fileId || '');
    const fallback = fallbackFile
      ? { fileId: fallbackFile, alt: String(object(timetable).alt || ''), sessionId: '', title: '' } : null;
    if (live) return { image: live, nextEdgeAt: edge };
    if (upcoming) {
      const { start, ...image } = upcoming;
      return { image, nextEdgeAt: edge };
    }
    return { image: fallback, nextEdgeAt: edge };
  }

  function boardScene(content) {
    const projection = base();
    let display = projection.display;
    if (content.kind === 'rotation') display = publicDisplay({ type: 'idle', moduleId: null }, projection.modules);
    // 직접 꾸민 화면: 대형 화면에 올라간 장면이 아니라 이 TV에 올린 장면을 공개 모양으로 싣는다.
    let scenes = projection.scenes;
    if (content.kind === 'program') {
      const chosen = object(content.display);
      scenes = chosen.type === 'scene' ? shownScenes(raw, chosen) : [];
      display = publicDisplay(chosen, projection.modules, scenes, raw);
    }
    // 퀴즈 진행 스크린은 대형 화면의 선택과 상관없이 진행 중인 퀴즈 장면을 그린다(같은 공개 투영, 정답은 공개 뒤에만).
    if (content.kind === 'quiz') display = publicDisplay({ type: 'quiz', moduleId: null, noticeId: null }, projection.modules);
    const workspace = {};
    for (const key of BOARD_KEYS) if (Object.hasOwn(projection, key)) workspace[key] = projection[key];
    if (Object.hasOwn(projection, 'scenes')) workspace.scenes = scenes;
    // 퀴즈 순위 장면은 이 스크린이 그리는 장면 기준으로 만든다(프로그램 스크린은 대형 화면과 장면이 다를 수 있다).
    delete workspace.quizRank;
    if (display.type === 'quizrank' && features.includes('quiz')) workspace.quizRank = publicQuizRank(raw, display);
    if (display.type === 'vote' && features.includes('poll')) workspace.voteBoard = publicVoteBoard(raw, display);
    let nextEdgeAt = revealEdge();
    delete workspace.stageWheel;
    if (display.type === 'roulette' && features.includes('draw')) {
      workspace.stageWheel = publicStageWheel(raw, display, now);
      const edge = wheelEdge(display);
      if (edge !== null && (nextEdgeAt === null || edge < nextEdgeAt)) nextEdgeAt = edge;
    }
    // 회전은 이 스크린이 그리는 장면 기준으로 다시 정한다(program·rotation은 대형 화면과 장면이 다르다).
    if (Object.hasOwn(projection, 'drawSpin')) {
      // A program screen pinned to one result never spins: its result stays that old winner, so a spin there would
      // land back on it. Follow screens, ready screens and "latest result" screens move with the new result.
      const stored = object(content.display);
      const pinned = content.kind === 'program' && content.readyFollow !== true && typeof stored.drawId === 'string' && stored.drawId !== '';
      const spin = pinned ? null : exposedDrawSpin(raw, display, now, features);
      workspace.drawSpin = spin ? { programId: spin.programId, startedAt: spin.startedAt } : null;
      if (spin && (nextEdgeAt === null || spin.expiresMs < nextEdgeAt)) nextEdgeAt = spin.expiresMs;
    }
    const press = publicPress(pressOf(raw, features, content, now));
    return { parts: { board: { event: eventRow(), workspace: { ...workspace, display } }, ...(press ? { press } : {}) }, nextEdgeAt };
  }

  function checkinsScene(content) {
    const deskId = String(content.deskId || '');
    // 'all' = 모든 출입구: 입장과 퇴장을 한 TV에 함께 보인다. 데스크를 거치지 않은 기록(명단에서 고친 출입)은 문 앞의 손님이 아니다.
    const every = deskId === 'all';
    const desk = every ? { name: '' } : array(raw.desks).find((item) => item && typeof item === 'object' && String(item.id) === deskId && !item.deletedAt);
    const action = every ? 'ALL' : desk ? String(desk.action || '').toUpperCase() : '';
    if (!every && action !== 'IN' && action !== 'OUT') return { standby: 'desk-missing' };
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
      if ((every ? !check.deskId : String(check.deskId) !== deskId) || check.corrected === true || check.source) continue;
      if (check.action !== 'IN' && check.action !== 'OUT') continue;
      const person = people.get(String(check.participantId));
      if (!person || isCancelledPerson(person)) continue;
      // key는 목록 키일 뿐이다. 명령 id(영수증 키)를 그대로 내보내지 않도록 해시한다.
      const item = { key: sha256(String(check.id)).slice(0, 16), action: check.action, at, expiresAt: at + seconds * 1000 };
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
    if (kind === 'quiz') {
      if (object(base().quizLive).active === true) return { kind, ...boardScene({ ...content, kind }) };
      const event = eventRow();
      return { kind, parts: { quizWait: { eventName: event.name, date: event.date, venueName: String(base().venue.name || '') } }, nextEdgeAt: null };
    }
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
      const { image, nextEdgeAt } = sessionImage(projection.program, String(eventRow().date || ''), projection.timetable);
      return { kind, parts: { timetable: { eventSlug: eventRow().slug, date: String(eventRow().date || ''), program: projection.program, image } }, nextEdgeAt };
    }
    const event = eventRow();
    return {
      kind: 'welcome',
      parts: { welcome: { eventName: event.name, date: event.date, venueName: String(base().venue.name || '') } },
      nextEdgeAt: null,
    };
  }

  // 추첨 준비 화면(ready)을 지정한 프로그램 스크린은 대형 화면과 달리 `draw.program.run`의 showOnScreen 결합이 없다.
  // 대신 투영 시점에, 내용을 정한 뒤 그 프로그램의 공개된 결과가 생겼으면 가장 새 결과로 바꿔 보여 준다.
  // 저장된 내용·workspace.display는 건드리지 않고 아무것도 시작하지 않는다(모든 스크린이 같은 결과를 같은 h로 본다).
  function effectiveContent(screen) {
    const content = object(screen.content);
    if (content.kind !== 'program') return content;
    const display = object(content.display);
    if (display.type !== 'draw' || display.ready !== true || !display.programId) return content;
    const since = Date.parse(screen.contentAt || screen.updatedAt);
    if (!Number.isFinite(since)) return content;
    const module = array(raw.modules).find((item) => item && typeof item === 'object' && item.id === display.moduleId);
    let newest = null;
    let newestAt = -Infinity;
    for (const result of array(object(module).drawHistory)) {
      const item = object(result);
      const at = Date.parse(item.at);
      if (item.published !== true || item.programId !== display.programId || !Number.isFinite(at) || at < since) continue;
      // 당첨자가 모두 취소된 결과는 따라가지 않는다(준비 화면으로 돌아간다).
      if (!array(item.winners).some((winner) => winner && typeof winner === 'object' && !winner.cancelled)) continue;
      if (at > newestAt) { newest = item; newestAt = at; }
    }
    if (!newest) return content;
    // readyFollow: still the ready scene that follows its program's newest result (a spin may turn on it).
    return { ...content, readyFollow: true, display: { type: 'draw', moduleId: display.moduleId, noticeId: null, drawId: String(newest.id) } };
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
      const canonical = stableStringify(stable);
      scenes.set(key, { kind: built.kind, body, canonical, h: sha256(canonical).slice(0, 16), nextEdgeAt: built.nextEdgeAt ?? null });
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
    // 지금 이 TV에서 누르면 하는 일. 봉투의 press와 같은 계산이고, 서버 안에서만 쓰는 target까지 돌려준다(server/commands/screen-press.js).
    press(screen) {
      const content = effectiveContent(screen);
      return eventRow() && BOARD_KINDS.has(String(content.kind)) ? pressOf(raw, features, content, now) : null;
    },
    envelope(screen) {
      const scene = sceneFor(effectiveContent(screen));
      // h는 장면 내용만의 해시다(스크린 이름은 뺀다). 같은 내용을 보는 스크린은 같은 h를 갖는다. 장면마다 한 번만 계산한다.
      const h = scene.h;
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
  BOARD_KINDS,
  evaluateScreen,
};
