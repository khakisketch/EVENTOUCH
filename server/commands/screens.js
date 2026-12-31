'use strict';

// 독립 스크린 명령(screen.*). 설정은 작업공간 JSON(screens, screenPublic)에 두고, 주소 토큰은 해시만
// display_screen_tokens에 둔다. 원문 토큰은 발급·재발급 응답에서 단 한 번만 나가며(domain.js가 커밋 뒤 붙인다)
// 영수증·감사·로그 어디에도 남지 않는다. 같은 트랜잭션에서 작업공간이 바뀌므로(revision +1) NOTIFY가 해제도 알린다.

const crypto = require('node:crypto');
const { resolveDisplayTarget } = require('./engagement');
const { evaluateScreen, screenPresence, PRESENCE_CONNECTED_MS, CHECKIN_SECONDS_MIN, CHECKIN_SECONDS_MAX, CHECKIN_SECONDS_DEFAULT } = require('../screen-projection');
const { baseContentOf, usualContentOf, putScreenContent, dropCheckins } = require('../screen-content');
const { WITHOUT_LOG } = require('../workspace-columns');
const { mainScreenPresence } = require('../main-screen-presence');
const { tvPairing } = require('../tv-pairing');
const { publicOrigin } = require('../public-origin');
const { managerWriteAllowed } = require('../event-permissions');
const { failure, list } = require('./shared.ts');

const COMMANDS = new Set([
  'screen.create',
  'screen.update',
  'screen.delete',
  'screen.reissue',
  'screen.revoke',
  'screen.content.set',
  'screen.publicFields',
]);

const MAX_LIVE_SCREENS = 50;
/** 모든 출입구를 한 TV에 보이는 checkins 내용의 deskId. 데스크 id로는 쓰이지 않는다. */
const ALL_DESKS = 'all';
const NAME_MAX = 40;
const KINDS = new Set(['follow', 'rotation', 'welcome', 'timetable', 'attendance', 'program', 'checkins', 'quiz', 'base']);
const NAME_POLICIES = new Set(['none', 'masked', 'full']);
// 팀 활동 기록에는 코드값이 아니라 콘솔에 보이는 말로 쓴다(운영자가 그대로 읽는다).
const KIND_LABELS = {
  follow: '행사 대형 화면과 같게',
  welcome: '환영·대기',
  rotation: '자동 순환',
  timetable: '일정표',
  attendance: '입장 현황',
  checkins: '입장·퇴장 고객',
  program: '프로그램 화면',
  quiz: '퀴즈 진행',
  base: '내림',
};
const NAME_POLICY_LABELS = { none: '이름 표시 안 함', masked: '가린 이름', full: '전체 이름' };

function featureEnabled(ctx) {
  if (!list(ctx.event.features).includes('screen')) throw ctx.fail(409, '이 행사에서는 쓰지 않는 기능입니다');
}

// 종료된 행사의 주소는 곧바로 410이라 새로 만들거나 다시 발급해도 쓸 수 없다. 해제·삭제는 막지 않는다.
function openEvent(ctx) {
  if (String(ctx.event.stage || '').toUpperCase() === 'ENDED') throw ctx.fail(409, '종료된 행사에서는 스크린 주소를 새로 만들거나 다시 발급할 수 없습니다');
}

function liveScreens(ctx) {
  return list(ctx.workspace.screens).filter((item) => item && typeof item === 'object' && !item.deletedAt);
}

function findScreen(ctx, id) {
  const wanted = ctx.clean(id, 120);
  const found = wanted ? liveScreens(ctx).find((item) => item.id === wanted) : null;
  if (!found) throw ctx.fail(404, '스크린을 찾을 수 없습니다');
  return found;
}

function requireName(ctx, value) {
  const name = ctx.clean(value, NAME_MAX + 1);
  if (!name) throw ctx.fail(400, '스크린 이름을 입력하세요', 'name');
  if (name.length > NAME_MAX) throw ctx.fail(400, `스크린 이름은 ${NAME_MAX}자 이하로 입력하세요`, 'name');
  return name;
}

function requireRevision(ctx, value, field) {
  if (!Number.isSafeInteger(value) || value < 0) throw ctx.fail(400, '확인한 스크린 정보를 다시 불러오세요', field);
  return value;
}

function changed(ctx, field) {
  return ctx.fail(409, '스크린이 그사이 바뀌었습니다. 최신 상태를 확인한 뒤 다시 시도하세요', field, 'SCREEN_CHANGED');
}

// 화면 내용을 한 번 검증해 저장 모양으로 만든다. 잘못되면 명령 전체가 실패한다.
function normalizeContent(ctx, value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  const kind = source ? ctx.clean(source.kind, 20) : '';
  if (!KINDS.has(kind)) throw ctx.fail(400, '스크린에 보일 내용을 선택하세요', 'content');
  if (kind === 'program') {
    const display = source.display && typeof source.display === 'object' && !Array.isArray(source.display) ? source.display : null;
    if (!display) throw ctx.fail(400, '스크린에 보일 프로그램을 선택하세요', 'content');
    // 대형 화면과 같은 규칙으로 올릴 수 있는 대상인지 본다(공지 게시 여부, 프로그램 공개·상태, 추첨 결과 등).
    const target = resolveDisplayTarget(ctx, display);
    if (target.type === 'idle') throw ctx.fail(400, '스크린에 보일 프로그램을 선택하세요', 'content');
    return { kind, display: target };
  }
  if (kind === 'checkins') {
    const deskId = ctx.clean(source.deskId, 120);
    // 'all' = 모든 출입구. 입장과 퇴장을 한 TV에 함께 보인다(owner 2026-12-28).
    const desk = deskId ? list(ctx.workspace.desks).find((item) => item && String(item.id) === deskId && !item.deletedAt) : null;
    if (deskId !== ALL_DESKS && (!desk || !['IN', 'OUT'].includes(String(desk.action || '').toUpperCase()))) {
      throw ctx.fail(404, '보여 줄 출입구를 찾을 수 없습니다', 'deskId');
    }
    let showSeconds = CHECKIN_SECONDS_DEFAULT;
    if (source.showSeconds !== undefined) {
      if (!Number.isInteger(source.showSeconds) || source.showSeconds < CHECKIN_SECONDS_MIN || source.showSeconds > CHECKIN_SECONDS_MAX) {
        throw ctx.fail(400, `표시 시간은 ${CHECKIN_SECONDS_MIN}~${CHECKIN_SECONDS_MAX}초로 입력하세요`, 'showSeconds');
      }
      showSeconds = source.showSeconds;
    }
    return { kind, deskId, showSeconds };
  }
  if (kind === 'base' && source.of !== undefined) {
    if (source.of !== 'checkins') throw ctx.fail(400, '내릴 내용을 다시 선택하세요', 'content');
    return { kind, of: 'checkins' };
  }
  return { kind };
}

// 원문은 여기서만 만들어지고 해시만 저장한다. 호출자가 secret으로 돌려주면 domain.js가 커밋 뒤 응답에만 붙인다.
// TV가 스스로 받은 토큰(번호 연결)은 해시만 넘어온다: 그때는 돌려줄 원문이 없다.
async function issueToken(ctx, screen, pairedHash = null) {
  const token = pairedHash ? null : crypto.randomBytes(32).toString('base64url');
  const tokenHash = pairedHash || crypto.createHash('sha256').update(token).digest('hex');
  await ctx.client.query(
    'INSERT INTO display_screen_tokens (token_hash, event_id, screen_id, generation) VALUES ($1, $2, $3, $4)',
    [tokenHash, ctx.event.id, screen.id, screen.generation]
  );
  return token;
}

async function revokeTokens(ctx, screenIds) {
  if (!screenIds.length) return;
  await ctx.client.query(
    `UPDATE display_screen_tokens SET revoked_at = now()
      WHERE event_id = $1 AND screen_id = ANY($2::text[]) AND revoked_at IS NULL`,
    [ctx.event.id, screenIds]
  );
}

// TV에 나온 번호 6자리. 맞으면 그 TV가 이미 갖고 있는 토큰의 해시를 받는다(번호 하나는 한 번만 쓴다).
function pairedHashFor(ctx, value) {
  const code = String(value === undefined || value === null ? '' : value).replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) throw ctx.fail(400, 'TV에 나온 번호 6자리를 넣어 주세요', 'pairCode');
  const claimed = tvPairing.claim(code, String(ctx.actor.id), ctx.commandId);
  if (claimed.reason === 'TOO_MANY') throw ctx.fail(429, '번호를 여러 번 틀렸습니다. 10분 뒤 다시 해 주세요', 'pairCode', 'TV_CODE_LIMITED');
  if (!claimed.tokenHash) throw ctx.fail(404, '이 번호를 쓰는 TV가 없습니다. TV에 지금 나온 번호를 확인하세요', 'pairCode', 'TV_CODE_UNKNOWN');
  // 저장이 되지 않으면 번호를 돌려놓는다. 돌려놓지 않으면 TV에 나온 번호가 10분 동안 「없는 번호」가 된다.
  ctx.onFailure(() => tvPairing.release(code, ctx.commandId));
  return claimed.tokenHash;
}

// 화면에 나가는 모양(비밀 없음). 작업공간 행 그대로지만 한곳에서 고정한다.
function screenBody(screen) {
  return { ...screen };
}

async function create(ctx) {
  featureEnabled(ctx);
  openEvent(ctx);
  const name = requireName(ctx, ctx.input.name);
  if (liveScreens(ctx).length >= MAX_LIVE_SCREENS) throw ctx.fail(409, `스크린은 행사당 ${MAX_LIVE_SCREENS}대까지 만들 수 있습니다`);
  const content = ctx.input.content === undefined ? { kind: 'welcome' } : normalizeContent(ctx, ctx.input.content);
  if (content.kind === 'base') throw ctx.fail(400, '스크린에 보일 내용을 선택하세요', 'content');
  const pairedHash = ctx.input.pairCode === undefined ? null : pairedHashFor(ctx, ctx.input.pairCode);
  if (!Array.isArray(ctx.workspace.screens)) ctx.workspace.screens = [];
  const screen = {
    id: ctx.makeId('screen'),
    name,
    content,
    revision: 1,
    generation: 1,
    issuedAt: ctx.now,
    revokedAt: null,
    createdAt: ctx.now,
    createdBy: String(ctx.actor.id),
    updatedAt: ctx.now,
    // 내용을 마지막으로 정한 시각. 이름 변경은 올리지 않는다(추첨 준비 화면이 이후의 결과를 따라가는 기준).
    contentAt: ctx.now,
    deletedAt: null,
  };
  ctx.workspace.screens.push(screen);
  const token = await issueToken(ctx, screen, pairedHash);
  return {
    status: 201,
    body: { screen: screenBody(screen) },
    ...(token ? { secret: { screenId: screen.id, token } } : {}),
    auditDetail: token ? `${name} · 주소 1차 발급` : `${name} · TV 연결`,
  };
}

function update(ctx) {
  const screen = findScreen(ctx, ctx.input.id);
  const name = requireName(ctx, ctx.input.name);
  if (requireRevision(ctx, ctx.input.expectedRevision, 'expectedRevision') !== screen.revision) throw changed(ctx, 'expectedRevision');
  screen.name = name;
  screen.revision += 1;
  screen.updatedAt = ctx.now;
  return { body: { screen: screenBody(screen) }, auditDetail: name };
}

async function remove(ctx) {
  const ids = Array.isArray(ctx.input.ids) ? [...new Set(ctx.input.ids.map((id) => ctx.clean(id, 120)).filter(Boolean))] : [];
  if (!ids.length || ids.length > MAX_LIVE_SCREENS) throw ctx.fail(400, '삭제할 스크린을 선택하세요', 'ids');
  const expected = ctx.input.expected && typeof ctx.input.expected === 'object' && !Array.isArray(ctx.input.expected) ? ctx.input.expected : null;
  if (!expected) throw ctx.fail(400, '확인한 스크린 정보를 다시 불러오세요', 'expected');
  const results = [];
  const deleted = [];
  for (const id of ids) {
    const screen = liveScreens(ctx).find((item) => item.id === id);
    if (!screen) { results.push({ id, applied: false, code: 'GONE' }); continue; }
    if (requireRevision(ctx, expected[id], 'expected') !== screen.revision) { results.push({ id, applied: false, code: 'CHANGED' }); continue; }
    screen.deletedAt = ctx.now;
    screen.revokedAt = screen.revokedAt || ctx.now;
    screen.revision += 1;
    screen.updatedAt = ctx.now;
    deleted.push(screen);
    results.push({ id, applied: true });
  }
  // 삭제는 주소도 함께 끊는다(같은 트랜잭션).
  await revokeTokens(ctx, deleted.map((item) => item.id));
  return {
    body: { results },
    auditDetail: deleted.length ? deleted.map((item) => item.name).join(', ') : '적용된 삭제 없음',
  };
}

async function reissue(ctx) {
  featureEnabled(ctx);
  openEvent(ctx);
  const screen = findScreen(ctx, ctx.input.id);
  if (requireRevision(ctx, ctx.input.expectedGeneration, 'expectedGeneration') !== screen.generation) throw changed(ctx, 'expectedGeneration');
  // 끊긴 TV를 다시 연결할 때도 번호로 한다. 이름과 나오던 내용은 그대로다.
  const pairedHash = ctx.input.pairCode === undefined ? null : pairedHashFor(ctx, ctx.input.pairCode);
  await revokeTokens(ctx, [screen.id]);
  screen.generation += 1;
  screen.issuedAt = ctx.now;
  screen.revokedAt = null;
  screen.revision += 1;
  screen.updatedAt = ctx.now;
  const token = await issueToken(ctx, screen, pairedHash);
  return {
    body: { screen: screenBody(screen) },
    ...(token ? { secret: { screenId: screen.id, token } } : {}),
    auditDetail: token ? `${screen.name} · 주소 ${screen.generation}차 발급(이전 주소 해제)` : `${screen.name} · TV 다시 연결`,
  };
}

async function revoke(ctx) {
  const screen = findScreen(ctx, ctx.input.id);
  if (requireRevision(ctx, ctx.input.expectedGeneration, 'expectedGeneration') !== screen.generation) throw changed(ctx, 'expectedGeneration');
  if (screen.revokedAt) throw ctx.fail(409, '이미 접근을 해제한 스크린입니다', 'id', 'SCREEN_ALREADY_REVOKED');
  await revokeTokens(ctx, [screen.id]);
  screen.revokedAt = ctx.now;
  screen.revision += 1;
  screen.updatedAt = ctx.now;
  return { body: { screen: screenBody(screen) }, auditDetail: `${screen.name} · 접근 해제` };
}

function setContent(ctx) {
  featureEnabled(ctx);
  const content = normalizeContent(ctx, ctx.input.content);
  const expected = ctx.input.expected && typeof ctx.input.expected === 'object' && !Array.isArray(ctx.input.expected) ? ctx.input.expected : null;
  if (!expected) throw ctx.fail(400, '확인한 스크린 정보를 다시 불러오세요', 'expected');
  const live = liveScreens(ctx);
  let ids;
  if (ctx.input.targets === 'all') {
    // 전체 적용은 사용자가 본 집합과 지금 집합이 정확히 같을 때만 한다(그사이 늘거나 줄었으면 아무것도 바꾸지 않는다).
    const wanted = Object.keys(expected).sort();
    const current = live.map((item) => item.id).sort();
    if (!current.length || wanted.length !== current.length || wanted.some((id, index) => id !== current[index])) {
      throw ctx.fail(409, '스크린 목록이 그사이 바뀌었습니다. 목록을 새로 확인한 뒤 다시 적용하세요', 'targets', 'SCREENS_CHANGED');
    }
    ids = current;
  } else {
    ids = Array.isArray(ctx.input.targets) ? [...new Set(ctx.input.targets.map((id) => ctx.clean(id, 120)).filter(Boolean))] : [];
    if (!ids.length || ids.length > MAX_LIVE_SCREENS) throw ctx.fail(400, '내용을 바꿀 스크린을 선택하세요', 'targets');
  }
  const results = [];
  for (const id of ids) {
    const screen = live.find((item) => item.id === id);
    if (!screen) { results.push({ id, applied: false, code: 'GONE' }); continue; }
    if (requireRevision(ctx, expected[id], 'expected') !== screen.revision) { results.push({ id, applied: false, code: 'CHANGED' }); continue; }
    // base = 내리기: 화면마다 그 전에 늘 나오던 것으로 돌아간다. of: 'checkins'는 입장·퇴장 고객만 내린다(server/screen-content.js).
    if (content.kind === 'base' && content.of === 'checkins') {
      if (baseContentOf(screen).kind !== 'checkins') { results.push({ id, applied: true, revision: screen.revision }); continue; }
      dropCheckins(screen, ctx.now);
    } else putScreenContent(screen, content.kind === 'base' ? baseContentOf(screen) : content, ctx.now);
    results.push({ id, applied: true, revision: screen.revision });
  }
  const applied = results.filter((item) => item.applied).length;
  return {
    body: { results },
    auditDetail: `${KIND_LABELS[content.kind] || '화면 내용'} · ${ids.length}대 중 ${applied}대 적용`,
  };
}

function setPublicFields(ctx) {
  const input = ctx.input;
  const current = ctx.workspace.screenPublic && typeof ctx.workspace.screenPublic === 'object' ? ctx.workspace.screenPublic : {};
  const revision = Number.isSafeInteger(current.revision) && current.revision >= 0 ? current.revision : 0;
  if (requireRevision(ctx, input.expectedRevision, 'expectedRevision') !== revision) throw changed(ctx, 'expectedRevision');
  const name = typeof input.name === 'string' ? input.name : '';
  if (!NAME_POLICIES.has(name)) throw ctx.fail(400, '이름 표시 방법을 선택하세요', 'name');
  if (typeof input.company !== 'boolean') throw ctx.fail(400, '소속 표시 여부를 선택하세요', 'company');
  const disclosing = name !== 'none' || input.company === true;
  // 개인정보를 화면에 보이는 설정은 운영자가 참가자에게 알렸다는 확인이 있어야 켠다.
  if (disclosing && input.noticeConfirmed !== true) {
    throw ctx.fail(400, '참가자에게 공개 사실을 알렸는지 확인하세요', 'noticeConfirmed');
  }
  ctx.workspace.screenPublic = {
    name,
    company: input.company === true,
    confirmedAt: disclosing ? ctx.now : null,
    confirmedBy: disclosing ? String(ctx.actor.id) : null,
    revision: revision + 1,
  };
  return {
    body: { screenPublic: { ...ctx.workspace.screenPublic } },
    auditDetail: `${NAME_POLICY_LABELS[name]} · 소속 ${input.company === true ? '표시' : '숨김'}`,
  };
}

async function apply(ctx) {
  switch (ctx.command) {
    case 'screen.create': return create(ctx);
    case 'screen.update': return update(ctx);
    case 'screen.delete': return remove(ctx);
    case 'screen.reissue': return reissue(ctx);
    case 'screen.revoke': return revoke(ctx);
    case 'screen.content.set': return setContent(ctx);
    case 'screen.publicFields': return setPublicFields(ctx);
    default: throw failure(400, '지원하지 않는 스크린 작업입니다');
  }
}

// 콘솔 읽기 권한: 운영자만(AGENCY 또는 이 행사 멤버십이 있는 MANAGER). 목록과 화면 보기가 같은 검사를 쓴다.
// 답 = TV를 바꿀 수도 있는 계정인지(이벤트 진행 권한). 볼 수만 있는 사람에게 누를 수 없는 버튼을 보이지 않으려고 쓴다. 막는 것은 명령마다 따로 한다.
async function requireScreenOperator(client, account, row) {
  const { resolveEventAuthority } = require('../tenancy');
  let scope;
  try {
    scope = await resolveEventAuthority(client, account, row.id, { requireHeaders: false });
  } catch (error) {
    if (!error.status) throw error; // 거절에는 늘 번호가 있다. 데이터베이스가 낸 오류를 권한 탓으로 돌리지 않는다.
    throw failure(error.status, error.message || '권한을 확인하세요', undefined, error.code);
  }
  if (scope.role === 'MANAGER') {
    const member = await client.query('SELECT write_permissions FROM memberships WHERE account_id = $1 AND event_id = $2 LIMIT 1', [String(account.id), row.id]);
    if (!member.rowCount) throw failure(403, '권한을 확인하세요');
    return managerWriteAllowed(member.rows[0].write_permissions, 'screen.content.set');
  }
  if (scope.role !== 'AGENCY') throw failure(403, '권한을 확인하세요');
  return true;
}

// 화면에 띄운 것의 이름만 고른다. 「라이브 화면」은 이것으로 TV마다 무엇이 나오는지 적는다(바뀔 때마다 행사 전체를 읽지 않게).
function shownNames(workspace, displays) {
  const live = workspace.quizLive && typeof workspace.quizLive === 'object' ? workspace.quizLive : {};
  const ids = new Set([live.setId, ...displays.flatMap((display) => [display.moduleId, display.programId, display.noticeId, display.sceneId, display.rouletteId, display.setId, ...list(display.noticeIds)])].filter(Boolean).map(String));
  const pick = (key, ...fields) => list(workspace[key])
    .filter((item) => item && typeof item === 'object' && (ids.has(String(item.id)) || ids.has(String(item.moduleId || ''))))
    .map((item) => Object.fromEntries(['id', ...fields].map((field) => [field, String(item[field] || '')])));
  const one = (key, field) => ({ [field]: String((workspace[key] && workspace[key][field]) || '') });
  return {
    modules: pick('modules', 'title'), drawPrograms: pick('drawPrograms', 'name', 'moduleId'), notices: pick('notices', 'title'),
    roulettes: pick('roulettes', 'name'), screenScenes: pick('screenScenes', 'title'), rouletteConfig: one('rouletteConfig', 'name'), voteConfig: one('voteConfig', 'title'),
    quizSets: pick('quizSets', 'title'), quizLive: { active: live.active === true, setId: String(live.setId || '') },
  };
}

// 콘솔 목록 읽기: 스크린 설정 + 마지막 통신. 운영자만(AGENCY 또는 이 행사 멤버십이 있는 MANAGER).
function createScreenReads(database) {
  async function readScreens({ eventId, account }) {
    if (!account || !account.id) throw failure(401, '로그인이 필요합니다');
    return database.transaction(async (client) => {
      const found = await client.query(
        `SELECT e.id, e.slug, e.payload->>'name' AS name, e.payload->>'stage' AS stage, ${WITHOUT_LOG} AS workspace_payload
           FROM events e JOIN event_workspaces w ON w.event_id = e.id WHERE e.id = $1`,
        [String(eventId)]
      );
      const row = found.rows[0];
      if (!row) throw failure(404, '요청한 행사를 찾을 수 없습니다.');
      const canEdit = await requireScreenOperator(client, account, row);
      // 마지막 통신은 가장 최근 주소의 기록이다. 서버(DB) 시각으로 판정해 기기 시계 차이가 끼지 않는다.
      const presence = await client.query(
        `SELECT DISTINCT ON (screen_id) screen_id, last_seen_at, last_transport, now() AS db_now
           FROM display_screen_tokens WHERE event_id = $1 ORDER BY screen_id, created_at DESC`,
        [row.id]
      );
      const seen = new Map(presence.rows.map((item) => [String(item.screen_id), item]));
      const workspace = row.workspace_payload && typeof row.workspace_payload === 'object' ? row.workspace_payload : {};
      const nowMs = presence.rows[0] ? new Date(presence.rows[0].db_now).getTime() : Date.now();
      const screens = liveScreensOf(workspace).map((screen) => {
        const record = seen.get(String(screen.id));
        const lastSeenAt = record && record.last_seen_at ? new Date(record.last_seen_at).toISOString() : null;
        const state = screen.revokedAt ? 'revoked' : screenPresence(lastSeenAt, nowMs);
        return {
          ...screenBody(screen),
          // 내리면 돌아갈 화면: 콘솔이 「무대 TV에는 환영 화면이 다시 나옵니다」라고 미리 말한다.
          baseContent: baseContentOf(screen),
          usualContent: usualContentOf(screen),
          presence: {
            state,
            connected: state === 'connected',
            lastSeenAt,
            lastTransport: record && record.last_transport ? record.last_transport : null,
          },
        };
      });
      const stored = workspace.screenPublic && typeof workspace.screenPublic === 'object' && !Array.isArray(workspace.screenPublic) ? workspace.screenPublic : {};
      const screenPublic = { name: 'none', company: false, confirmedAt: null, confirmedBy: null, revision: 0, ...stored };
      const display = workspace.display && typeof workspace.display === 'object' && !Array.isArray(workspace.display) ? workspace.display : {};
      return {
        event: { name: String(row.name || ''), slug: row.slug, stage: String(row.stage || '') }, canEdit,
        screens, screenPublic, main: { ...mainScreenPresence(row.slug), display }, serverTimeMs: nowMs, connectedWithinMs: PRESENCE_CONNECTED_MS,
        names: shownNames(workspace, [display, ...screens.map((screen) => (screen.content && screen.content.display) || {})]),
        // TV에서 여는 주소. 공개 주소를 정하지 않은 서버면 null이고, 콘솔은 지금 열린 주소를 쓴다.
        publicBase: publicOrigin(),
      };
    });
  }
  // 운영자가 한 스크린이 지금 받는 봉투를 그대로 본다. 토큰이 없고 해시도 읽지 않으며, 장면은 공개 투영(createEventView)을 그대로 쓴다.
  // 해제·삭제된 스크린은 404, 종료·보관된 행사는 410(주소가 받는 것과 같다).
  // ifVersion = 이미 받은 봉투의 v. 행사가 그 판 그대로면 행사 내용을 읽지 않고 「그대로」라고만 답한다(bootstrap의 ifVersion과 같다).
  async function readScreenView({ eventId, screenId, account, ifVersion = '' }) {
    if (!account || !account.id) throw failure(401, '로그인이 필요합니다');
    return database.transaction(async (client) => {
      const found = await client.query(
        `SELECT e.id AS event_id, e.id, e.slug, e.payload AS event_payload, e.revision AS er,
                CASE WHEN e.revision || '.' || w.revision = $2 THEN NULL ELSE ${WITHOUT_LOG} END AS workspace_payload, w.revision AS wr
           FROM events e JOIN event_workspaces w ON w.event_id = e.id WHERE e.id = $1`,
        [String(eventId), String(ifVersion)]
      );
      const row = found.rows[0];
      if (!row) throw failure(404, '요청한 행사를 찾을 수 없습니다.');
      await requireScreenOperator(client, account, row);
      if (`${row.er}.${row.wr}` === ifVersion) return { unchanged: true, v: ifVersion };
      const verdict = evaluateScreen({ ...row, screen_id: String(screenId) }, Date.now());
      if (verdict.kind === 'gone') throw failure(404, '이 스크린을 찾을 수 없습니다');
      if (verdict.kind === 'closed') throw failure(410, '종료된 행사의 스크린입니다');
      return verdict.envelope;
    });
  }
  return { readScreens, readScreenView };
}

function liveScreensOf(workspace) {
  return list(workspace.screens).filter((item) => item && typeof item === 'object' && !item.deletedAt);
}

module.exports = { COMMANDS, apply, createScreenReads, normalizeContent };
