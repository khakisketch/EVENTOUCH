'use strict';

// 「라이브 화면」을 진짜 파일로 그려 놓고 눌러 본다. 서버도 진짜 처리(server/commands)이고, 데이터베이스와 브라우저만 대역이다.
// 지키려는 것: 먼저 고른 TV에서만 띄우고 내린다. 답을 놓치거나 다른 사람이 먼저 바꿔도 다른 TV의 것까지 내리지 않는다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { React, mountWeb } = require('./helpers/mount-web.cjs');
const { EVENT } = require('./helpers/web-module.cjs');
const screens = require('../server/commands/screens');
const engagement = require('../server/commands/engagement');
const { clean, failure } = require('../server/commands/shared.ts');

const POLL = { id: 'm1', type: 'poll', title: '점심 투표', options: ['비빔밥', '파스타'], status: 'OPEN', published: true, revealed: false };
const NOTICE = { id: 'n1', title: '점심 식사 안내', body: '1층 식당', status: 'PUBLISHED' };
const question = (id, order) => ({ id, type: 'quiz', title: `${order}번 문제`, order, answer: '서울', answers: ['서울'], status: 'DRAFT', published: false, revealed: false });
const poll = { kind: 'program', display: { type: 'poll', moduleId: 'm1' } }, notice = { kind: 'program', display: { type: 'notice', noticeId: 'n1' } }, welcome = { kind: 'welcome' };
const tv = (id, name, content = welcome, more = {}) => ({ id, name, content, revision: 1, generation: 1, revokedAt: null, deletedAt: null, ...more });

/** 행사 하나. 서버의 진짜 처리와 화면이 같은 것을 본다. */
function eventWorld(tvs, more) {
  const event = { id: 'e1', slug: 'devcon', name: '데브콘', date: '2027-01-07', stage: 'LIVE', features: ['notice', 'poll', 'quiz', 'draw', 'screen', 'qa', 'survey'] };
  const workspace = { modules: [POLL], responses: [], quizSets: [], participants: [], notices: [NOTICE], desks: [], screens: tvs, display: { type: 'idle', moduleId: null }, ...structuredClone(more) };
  const receipts = new Map(), sent = [];
  let turn = 0;
  /** 다른 운영자도 이것으로 바꾼다. 같은 번호로 다시 온 것은 처음 답을 돌려준다. */
  const run = async (command, input, commandId = `other-${turn}`) => {
    if (receipts.has(commandId)) return receipts.get(commandId);
    turn += 1;
    const ctx = {
      command, input: structuredClone(input), commandId, event, workspace, actor: { id: 'u1', role: 'AGENCY' }, now: new Date(1_800_000_000_000 + turn).toISOString(), makeId: (kind) => `${kind}-${turn}`, clean, fail: failure, onFailure() {},
      client: { query: async () => ({ rows: [], rowCount: 0 }) },
    };
    let answer;
    try { const { status = 200, body = {} } = await (screens.COMMANDS.has(command) ? screens : engagement).apply(ctx); answer = { status, body }; }
    catch (error) { if (!error.status) throw error; answer = { status: error.status, body: { error: error.message, code: error.code } }; }
    receipts.set(commandId, answer);
    return answer;
  };
  const query = async (sql) => {
    const rows = /FROM accounts/.test(sql) ? [{ id: 'u1' }] : /FROM organization_memberships/.test(sql) ? [{ org_id: 'o1', role: 'AGENCY', permissions: [], org_name: '코프먼', revision: 1 }] : /SELECT org_id FROM events/.test(sql) ? [{ org_id: 'o1' }]
      : /FROM events e JOIN event_workspaces/.test(sql) ? [{ id: event.id, slug: event.slug, name: event.name, stage: event.stage, workspace_payload: workspace }]
        : /FROM display_screen_tokens/.test(sql) ? workspace.screens.map((one) => ({ screen_id: one.id, last_seen_at: new Date(), last_transport: 'sse', db_now: new Date() })) : null;
    if (!rows) throw new Error(`모르는 읽기: ${sql}`);
    return { rows, rowCount: rows.length };
  };
  const reads = screens.createScreenReads({ transaction: (work) => work({ query }) });
  return {
    event, workspace, sent, run,
    version: () => `v${turn}`, list: () => reads.readScreens({ eventId: event.id, account: { id: 'u1' } }),
    /** 그 TV(없으면 행사 대형 화면)에 띄워 둔 것. */
    on: (id) => { const shown = id ? workspace.screens.find((one) => one.id === id).content : { kind: 'program', display: workspace.display }; return shown.kind === 'program' ? shown.display.type : shown.kind; },
  };
}

/** 「라이브 화면」 하나를 연다. main = 행사 대형 화면도 열려 있다. */
async function open(tvs, more = {}, { main = false } = {}) {
  const world = eventWorld(tvs, more), listeners = new Set(), lost = new Map(), refused = new Map(), unread = new Set();
  const reply = (status, body) => { const answer = { ok: status < 300, status, json: async () => { unread.delete(answer); return structuredClone(body); } }; return answer; };
  const consoleFetch = async (url, init) => {
    if (url === '/api/auth/me') return reply(200, { user: { id: 'u1', role: 'AGENCY' } });
    if (url.endsWith('/screens')) {
      const body = await world.list(), answer = reply(200, main ? { ...body, main: { ...body.main, connected: true, lastSeenAt: new Date().toISOString() } } : body);
      unread.add(answer);
      return answer;
    }
    if (url.includes('/bootstrap')) return reply(200, { state: { events: [world.event], workspaces: { e1: world.workspace }, refreshVersion: world.version() } });
    if (!url.endsWith('/commands')) throw new Error(`모르는 주소: ${url}`);
    const { command, commandId, payload } = JSON.parse(init.body);
    world.sent.push(command);
    if (refused.get(command) > 0) { refused.set(command, refused.get(command) - 1); return reply(409, { error: '지금은 바꿀 수 없습니다' }); }
    const { status, body } = await world.run(command, payload, commandId);
    // 처리는 됐는데 답이 오다가 끊겼다.
    if (lost.get(command) > 0) { lost.set(command, lost.get(command) - 1); throw new TypeError('network'); }
    return reply(status, body);
  };
  const useLiveReload = (eventId, run) => {
    const latest = React.useRef(run);
    latest.current = run;
    React.useEffect(() => { if (!eventId) return undefined; const hear = () => latest.current(); listeners.add(hear); return () => listeners.delete(hear); }, [eventId]);
  };
  const nothing = { __esModule: true, default: () => null }, router = { push() {}, replace() {} };
  const api = { consoleFetch, subscribeConsoleFreshness: () => () => {}, SESSION_EXPIRED_EVENT: 'expired' };
  const app = await mountWeb(`${EVENT}/tvs/TvWall.tsx`, { eventId: 'e1' }, {
    'next/navigation': { useRouter: () => router }, './console-api': api, '../../../../../lib/console-api': api, '../../../../../lib/live-changes': { useLiveReload },
    '../../../../../lib/use-operator-context': { useOperatorContextSnapshot: () => ({ changed: false }) }, '../../../../../lib/use-screen-wake-lock': { useScreenWakeLock() {} }, '../../../../../lib/use-event-receipts': { useEventReceipts: () => [] },
    '../../../console-draft-guard': { useConsoleLeaveConfirmation: () => async () => true }, '../console-draft-guard': { useConsoleDraftGuard() {} },
    '../../../../OrganizationSwitcher': { OrganizationContextNotice: () => null }, '../../../../ui/OperatorReceiptRecovery': nothing,
    '@astryxdesign/core/DropdownMenu': { DropdownMenu: ({ items }) => items.map((item) => React.createElement('button', { key: item.id, type: 'button', 'data-in-menu': item.id, onClick: item.onClick }, item.label)) },
    './MakeSteps': nothing, './EditSteps': nothing, './LookStep': nothing, './ResultStep': nothing, '../scenes/SceneDeck': nothing,
  }, '/console/events/e1/tvs', (module) => {
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    globalThis.CSS = { escape: String };
    globalThis.getComputedStyle = () => ({ paddingBlockEnd: '0' });
    return module.default;
  });
  await app.settle();
  const dialog = () => app.box.querySelector('[role="dialog"]:not([hidden])');
  const words = (node) => node?.textContent.replace(/\s+/g, ' ').trim() ?? '';
  const inside = (selector, label) => [...app.box.querySelectorAll(selector)].find((one) => words(one) === label);
  return {
    ...app, world, lost, refused, unread, dialog: () => words(dialog()),
    tile: (id) => words(app.box.querySelector(`[data-tv="${id}"] p b`)?.parentNode),
    /** TV의 버튼이나 ⋯ 안의 것을 누르고, 열린 창이 행사를 다 읽을 때까지 기다린다. */
    act: async (id, label) => { await app.press(inside(`[data-tv="${id}"] button`, label)); await app.settle(20); },
    choose: async (label) => { await app.press(inside('[role="dialog"] button', label)); await app.settle(20); },
    pick: async (choice) => { await app.press(`[data-choice="${choice}"]`); await app.settle(20); },
    /** 1초마다 하는 확인이 바뀐 것을 알아챘다. times = 앞의 읽기가 끝나기 전에 잇달아 알아챈 횟수. */
    refresh: async (times = 1) => { await app.act(() => { for (let i = 0; i < times; i += 1) for (const hear of [...listeners]) void hear(); }); await app.settle(20); },
  };
}

const A = '무대 TV에는 환영 화면이 다시 나옵니다.', STAYS = '다른 화면에는 그대로 나옵니다.';

test('두 TV에 나오는 이벤트를 한 TV에서 내리면 그 TV에서만 내려간다: ⋯에서도, 진행하던 창에서도', async () => {
  for (const way of [['내리기'], ['계속 진행', '내리기']]) {
    const app = await open([tv('a', '무대 TV', poll), tv('b', '로비 TV', poll)]);
    try {
      await app.act('a', way[0]);
      for (const label of way.slice(1)) await app.choose(label);
      assert.equal(app.dialog(), `「점심 투표」를 무대 TV에서 내릴까요?${A} ${STAYS}계속 두기내리기`);
      await app.choose('내리기');
      assert.deepEqual([app.dialog(), app.world.on('a'), app.world.on('b'), app.world.sent], ['', 'welcome', 'poll', ['screen.content.set']], way.join(' → '));
    } finally { await app.close(); }
  }
});

test('내렸다는 답을 놓치거나 다른 사람이 먼저 내렸으면 창이 닫힌다: 한 번 더 눌러 다른 TV의 것까지 내리는 일이 없다', async () => {
  const app = await open([tv('a', '무대 TV', poll), tv('b', '로비 TV', poll)]);
  try {
    await app.act('a', '내리기');
    app.lost.set('screen.content.set', 2);
    await app.choose('내리기'); await app.settle(1400);
    assert.deepEqual([app.dialog(), app.tile('a'), app.tile('b')], ['', '무대 TV환영 화면', '로비 TV점심 투표']);
    await app.act('b', '내리기');
    assert.match(app.dialog(), /^「점심 투표」를 내릴까요\?/u);
    await app.world.run('screen.content.set', { targets: ['b'], expected: { b: 1 }, content: { kind: 'base' } });
    await app.refresh();
    assert.equal(app.dialog(), '');
  } finally { await app.close(); }
  // 공지 아래에 입장·퇴장 고객이 있던 TV: 공지만 내리고, 그 아래 것까지 내리려고 다시 묻지 않는다.
  const entry = await open([tv('a', '무대 TV', notice, { baseContent: { kind: 'checkins', deskId: 'all', showSeconds: 10 } })]);
  try {
    await entry.act('a', '내리기');
    entry.lost.set('screen.content.set', 2);
    await entry.choose('내리기'); await entry.settle(1400);
    assert.deepEqual([entry.dialog(), entry.world.on('a')], ['', 'checkins']);
  } finally { await entry.close(); }
});

test('퀴즈는 행사 대형 화면과 TV를 따로 내리고 다시 띄울 수 있고, 그동안 퀴즈는 멈추지 않는다', async () => {
  const quiz = { modules: [question('q1', 1), question('q2', 2)], quizSets: [{ id: 's1', title: '입장 퀴즈', moduleIds: ['q1', 'q2'] }] };
  const app = await open([tv('a', '무대 TV')], quiz, { main: true });
  const { world } = app, where = () => [world.on('a'), world.on(null), world.workspace.quizLive.active];
  const step = async () => { await world.run('quiz.live.next', { expectedRevision: world.workspace.quizLive.revision }); await app.refresh(); };
  try {
    await world.run('quiz.live.start', { expectedRevision: 0, setId: 's1', screens: { main: true, screenIds: ['a'] } });
    await app.refresh();
    await app.act('a', '내리기'); await app.choose('내리기');
    assert.deepEqual(where(), ['welcome', 'quiz', true]);
    await app.act('a', '화면에 띄우기'); await app.pick('quizSet:s1'); await app.choose('띄우기');
    assert.deepEqual(where(), ['quiz', 'quiz', true]);
    await app.press('닫기'); await app.settle(20);
    await app.act('main', '내리기');
    assert.equal(app.dialog(), `「입장 퀴즈」를 행사 대형 화면에서 내릴까요?행사 대형 화면에는 기본 화면이 다시 나옵니다. ${STAYS}계속 두기내리기`);
    await app.choose('내리기'); await step();
    assert.deepEqual(where(), ['quiz', 'idle', true], '다음 문제로 넘겨도 내려 둔 화면에 저절로 다시 뜨지 않는다');
    await app.act('main', '화면에 띄우기'); await app.pick('quizSet:s1'); await app.choose('띄우기');
    assert.deepEqual([...where(), world.workspace.display.moduleId], ['quiz', 'quiz', true, 'q1'], '지금 문제가 나온다');
    await app.press('닫기'); await app.settle(20);
    // 진행 중인 퀴즈 위에 다른 것을 띄우면 다음 문제에서 퀴즈로 돌아온다고 미리 말한다.
    await app.act('main', '다른 것 띄우기'); await app.pick('notice:n1');
    assert.match(app.dialog(), /지금 나오는 「입장 퀴즈」 대신 나옵니다\. 퀴즈를 다음으로 넘기면 퀴즈가 다시 나옵니다\./u);
    await app.press('닫기'); await app.settle(20);
    await app.act('a', '내리기'); await app.choose('내리기'); await app.act('main', '내리기');
    assert.match(app.dialog(), /^「입장 퀴즈」를 내릴까요\?.*퀴즈도 멈춥니다\./u, '마지막 한 화면에서 내리면 퀴즈도 멈춘다고 말한다');
    await app.choose('내리기');
    assert.deepEqual(where(), ['welcome', 'idle', false]);
  } finally { await app.close(); }
});

test('「…에 띄울까요?」는 묻는 사이에 바뀐 것을 따라가고, 띄웠다는 답을 놓쳐도 진행으로 넘어간다', async () => {
  const app = await open([tv('a', '무대 TV', notice)]);
  try {
    await app.act('a', '다른 것 띄우기'); await app.pick('poll:m1');
    assert.match(app.dialog(), /^「점심 투표」를 무대 TV에 띄울까요\?지금 나오는 「점심 식사 안내」를 내리고 띄웁니다\./u);
    await app.world.run('screen.content.set', { targets: ['a'], expected: { a: 1 }, content: { kind: 'base' } });
    await app.refresh();
    assert.match(app.dialog(), /^「점심 투표」를 무대 TV에 띄울까요\?참가자 휴대폰에도 띄우기/u, '이미 내려간 공지를 내린다고 하지 않는다');
    app.lost.set('screen.content.set', 2);
    await app.choose('띄우기'); await app.settle(1400);
    assert.match(app.dialog(), /^투표를 받고 있습니다무대 TV에 나오는 중/u);
  } finally { await app.close(); }
});

test('휴대폰에서만 안 됐으면 이유를 보이고, 한 번 더 누르면 된다', async () => {
  const app = await open([tv('a', '무대 TV')]);
  const refuse = () => app.refused.set('attendee.spotlight.set', 1), phones = () => app.world.workspace.attendeeSpotlight?.moduleId;
  try {
    await app.act('a', '화면에 띄우기'); await app.pick('poll:m1');
    refuse(); await app.choose('띄우기');
    assert.match(app.dialog(), /무대 TV에는 이미 나오고 있습니다\..*지금은 바꿀 수 없습니다/u);
    await app.choose('띄우기');
    assert.match(app.dialog(), /^투표를 받고 있습니다무대 TV와 참가자 휴대폰에 나오는 중/u);
    assert.equal(phones(), 'm1');
    await app.press('닫기'); await app.settle(20);
    await app.act('a', '내리기');
    refuse(); await app.choose('내리기');
    assert.match(app.dialog(), /참가자 휴대폰에서는 사라집니다\.지금은 바꿀 수 없습니다/u);
    await app.choose('내리기');
    assert.deepEqual([app.dialog(), app.world.on('a'), phones()], ['', 'welcome', undefined]);
  } finally { await app.close(); }
});

test('새 읽기에 밀린 TV 목록의 답도 끝까지 읽는다: 읽지 않고 버리면 온종일 켜 둔 창에 끝나지 않은 요청이 쌓인다', async () => {
  const app = await open([tv('a', '무대 TV')]);
  try {
    await app.refresh(3);
    assert.deepEqual([app.unread.size, app.tile('a')], [0, '무대 TV환영 화면']);
  } finally { await app.close(); }
});

test('TV를 지우면 창에서 사라지고, 다른 TV는 그대로다', async () => {
  const app = await open([tv('a', '무대 TV', poll), tv('b', '로비 TV', poll)]);
  try {
    await app.act('a', 'TV 지우기');
    assert.match(app.dialog(), /^「무대 TV」를 지울까요\?/u);
    await app.choose('지우기');
    assert.deepEqual([app.dialog(), app.tile('a'), app.tile('b'), app.world.on('b')], ['', '', '로비 TV점심 투표', 'poll']);
  } finally { await app.close(); }
});
