'use strict';

// 이미 만든 메시지에 하는 일(use-campaign-work): 지금 보내기·취소·도착 결과 묻기·업체에서 본 결과 적기.
// 서버의 답이 정말 그 메시지의 것인지 보고, 모르는 것은 모른다고 하고, 모르는 동안에는 같은 번호로만 다시 보낸다. 진짜 파일을 작은 훅 대역으로 돌린다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');

/** 다시 그리기와 effect만 있는 작은 React. */
function hooks(render) {
  const cells = [];
  let at = 0, dirty = false, value;
  const cell = (make) => { const index = at++; if (!(index in cells)) cells[index] = make(); return cells[index]; };
  const same = (a, b) => a && b && a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
  let waiting = [];
  const react = {
    useState: (first) => { const own = cell(() => ({ now: typeof first === 'function' ? first() : first })); return [own.now, (next) => { const to = typeof next === 'function' ? next(own.now) : next; if (!Object.is(to, own.now)) { own.now = to; dirty = true; } }]; },
    useRef: (current) => cell(() => ({ current })),
    useCallback: (fn, deps) => { const own = cell(() => ({})); if (!same(own.deps, deps)) Object.assign(own, { fn, deps }); return own.fn; },
    useMemo: (make, deps) => { const own = cell(() => ({})); if (!same(own.deps, deps)) Object.assign(own, { made: make(), deps }); return own.made; },
    useEffect: (run, deps) => { const own = cell(() => ({})); if (deps && same(own.deps, deps)) return; own.deps = deps; waiting.push(() => { own.stop?.(); own.stop = run() ?? undefined; }); },
  };
  const draw = () => { do { dirty = false; at = 0; value = render(react); const run = waiting; waiting = []; for (const effect of run) effect(); } while (dirty); return value; };
  return { react, draw };
}

const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const lost = () => { throw new Error('network'); };
const done = (id, status, more = {}) => answer(200, { message: { id, status }, ...more });

function work(answers) {
  const log = [], left = [], gone = [], calls = { reload: 0, settled: 0, checked: 0, made: [] };
  let receipts = [], made = new Set(), ids = 0;
  const listeners = new Map();
  globalThis.window = { setTimeout: (run) => { run(); return 0; }, requestAnimationFrame: (run) => run(), addEventListener: (name, run) => listeners.set(name, run), removeEventListener: () => {} };
  globalThis.document = { getElementById: () => null };
  let useCampaignWork;
  const app = hooks(() => useCampaignWork('e1', { made, reload: async () => { calls.reload += 1; return true; }, onSettled: () => { calls.settled += 1; }, onMade: (id) => { calls.made.push(id); }, onChecked: () => { calls.checked += 1; } }));
  const context = loadWebModule('lib/operator-context.ts');
  ({ useCampaignWork } = loadWebModule(`${EVENT}/messages/shared/use-campaign-work.ts`, {
    react: app.react,
    './console-api': { consoleFetch: async (url, init) => { log.push(JSON.parse(init.body)); const next = answers.shift(); return typeof next === 'function' ? next() : next; } },
    './command-id': { randomCommandId: () => `id-${++ids}` },
    './operator-context': { isOrganizationContextBlock: () => false },
    '../../../../../../lib/operator-context': { confirmsProviderCheck: context.confirmsProviderCheck, abandonOperatorAttempt: (id) => left.push(id), acknowledgeOperatorReceipt: () => {} },
    '../../../../../../lib/operator-receipts': { forgetOperatorReceipt: (id) => { gone.push(id); return true; }, manageOperatorReceipt: () => () => {}, waitForOperatorReceiptIdle: async () => {} },
    '../../../../../../lib/use-event-receipts': { useEventReceipts: () => receipts },
    '../../../../console-draft-guard': { useConsoleDraftGuard: () => {}, UNCONFIRMED_WRITE_CLOSE_MESSAGE: '' },
  }));
  const now = () => app.draw();
  return {
    now, log, calls, left, gone,
    press: async (kind, id, auto) => { const outcome = await now().run(kind, id, auto); now(); return outcome; },
    wait: (list) => { receipts = list; now(); },
    list: (ids) => { made = new Set(ids); now(); },
    tell: (detail) => listeners.get('eventouch:operator-receipt-applied')?.({ detail }),
  };
}

test('답을 듣지 못한 보내기가 목록에 있으면 처리된 것이다: 「처리 결과 확인」에서 스스로 빠진다', async () => {
  const app = work([]);
  const entry = (command, commandId) => ({ eventId: 'e1', userId: 'u', organizationId: 'o', command, commandId });
  app.wait([entry('message.create-charset-reviewed', 'send-1'), entry('message.cancel', 'cancel-1')]);
  assert.equal(app.now().otherSend, true, '모르는 보내기가 있으면 새로 보내기를 멈춘다');
  app.list(['m1', 'cancel-1']);
  await Promise.resolve();
  assert.deepEqual([app.calls.made, app.gone], [[], []], '목록에 없으면 아직 모르는 것이고, 번호가 같아도 보내기가 아니면 이 규칙이 아니다');
  app.list(['send-1', 'm1']);
  await Promise.resolve();
  assert.deepEqual([app.calls.made, app.gone, app.log], [['send-1'], ['send-1'], []], '한 번만 알리고, 서버에는 아무것도 다시 보내지 않는다');
  app.wait([]);
  assert.equal(app.now().otherSend, false);
});

test('답이 이 메시지의 것일 때만 끝난 일이다', async () => {
  const cases = [
    ['retry', done('m1', 'SENT', { messageCharsetPolicyVersion: 1 }), true], ['retry', done('m1', 'SENT'), false], ['retry', done('m2', 'SENT', { messageCharsetPolicyVersion: 1 }), false],
    ['cancel', done('m1', 'CANCELLED'), true], ['cancel', done('m1', 'SCHEDULED'), false], ['sync', done('m1', 'SENT'), true], ['sync', done('m2', 'SENT'), false], ['sync', answer(200, {}), false],
  ];
  for (const [index, [kind, reply, ok]] of cases.entries()) {
    const screen = work([reply, answer(200, {})]);
    const outcome = await screen.press(kind, 'm1');
    assert.equal(outcome.ok, ok, String(index));
    assert.deepEqual([screen.log.length, screen.calls.reload], ok ? [1, 1] : [2, 0], '모르면 같은 번호로 한 번 더 보내고, 목록은 그대로 둔다');
    assert.deepEqual(screen.log[0].payload, { id: 'm1' });
  }
});

test('결과를 모르는 보내기를 다시 누르면 같은 번호로 보낸다: 두 번 나가지 않는다', async () => {
  const screen = work([lost, lost, done('m1', 'SENT', { messageCharsetPolicyVersion: 1 }), done('m1', 'SENT', { messageCharsetPolicyVersion: 1 })]);
  const first = await screen.press('retry', 'm1');
  assert.equal(first.uncertain, true);
  assert.deepEqual([screen.now().holding('retry', 'm1'), screen.now().holding('cancel', 'm1'), screen.now().holding('retry', 'm2')], [true, false, false]);
  await screen.press('retry', 'm1');
  assert.equal(screen.now().holding('retry', 'm1'), false);
  await screen.press('retry', 'm1');
  assert.deepEqual(screen.log.map((item) => item.commandId), ['id-1', 'id-1', 'id-1', 'id-2']);
});

test('모르던 요청이 「처리 결과 확인」에서 풀리면 알려 주고, 다음에 누르면 새 요청이다', async () => {
  const screen = work([lost, lost, done('m1', 'CANCELLED')]);
  await screen.press('cancel', 'm1');
  screen.wait([{ commandId: 'id-1', command: 'message.cancel' }]);
  assert.deepEqual([screen.now().holding('cancel', 'm1'), screen.calls.settled], [true, 0]);
  screen.wait([]);
  assert.deepEqual([screen.now().holding('cancel', 'm1'), screen.calls.settled], [false, 1]);
  await screen.press('cancel', 'm1');
  assert.equal(screen.log.at(-1).commandId, 'id-2');
});

test('거절되면 서버 말을 전하고 목록을 다시 읽으며, 그 요청은 남겨 두지 않는다', async () => {
  const screen = work([answer(409, { error: '취소할 수 없는 상태입니다' })]);
  const outcome = await screen.press('cancel', 'm1');
  assert.deepEqual([outcome.uncertain, outcome.message, screen.calls.reload, screen.left], [false, '취소할 수 없는 상태입니다', 1, ['id-1']]);
});

test('창을 열 때 저절로 물은 것은 몰라도 남겨 두지 않는다: 누른 사람이 없다', async () => {
  const screen = work([lost, lost, done('m1', 'SENT')]);
  const outcome = await screen.press('sync', 'm1', true);
  assert.deepEqual([outcome.uncertain, screen.now().holding('sync', 'm1'), screen.left], [true, false, ['id-1']]);
  await screen.press('sync', 'm1');
  assert.equal(screen.log.at(-1).commandId, 'id-2');
});

test('한 번에 하나만 보낸다', async () => {
  let release;
  const screen = work([() => new Promise((resolve) => { release = () => resolve(done('m1', 'CANCELLED')); })]);
  const first = screen.now().run('cancel', 'm1');
  assert.equal(screen.now().busy, 'cancel:m1');
  assert.equal(await screen.now().run('retry', 'm1'), null);
  release();
  assert.equal((await first).ok, true);
  assert.deepEqual([screen.now().busy, screen.log.length], [null, 1]);
});

test('다른 창에서 보낸 요청이 남아 있으면 말하고, 이 창이 만들 메시지와 겹치지 않게 한다', () => {
  const screen = work([]);
  const waiting = (command) => screen.wait([{ commandId: 'other', command }]);
  const state = () => { const { otherWork, otherSend, unanswered } = screen.now(); return [otherWork, otherSend, unanswered(() => false, false), unanswered(() => false, true), unanswered((id) => id === 'other', true)]; };
  waiting('message.create-charset-reviewed');
  assert.deepEqual(state(), [false, true, true, true, false], '이 창이 보낸 요청이면 막지 않는다');
  waiting('message.cancel');
  assert.deepEqual(state(), [true, false, false, true, false], '예약을 고칠 때만 그 예약의 취소도 본다');
  waiting('message.sync');
  assert.deepEqual(state(), [true, false, false, false, false]);
  waiting('notice.save');
  assert.deepEqual(state(), [false, false, false, false, false]);
});

const CAMPAIGN = { id: 'm1', submissionId: 's1' };
const checked = answer(200, {
  providerCheck: { id: 'm1', participantId: 'p1', outcome: 'ACCEPTED', expectedSubmissionId: 's1' },
  message: { id: 'm1', deliveries: [{ participantId: 'p1', status: 'ACCEPTED', genericProviderResult: 'ACCEPTED', manualProviderReview: { outcome: 'ACCEPTED', actorId: 'u1', at: '2026-12-30T00:00:00Z' } }] },
});
async function record(screen) {
  screen.now().check.onOpen(CAMPAIGN, 'p1', '강수아');
  screen.now().check.onChoose('accepted');
  screen.now().check.onAsk();
  screen.now().check.onRun(screen.now().check.attempt);
  await new Promise((resolve) => setImmediate(resolve));
  return screen.now().check;
}

test('업체에서 본 결과는 확인한 그 사람의 것으로 적힌 답이 왔을 때만 끝난다', async () => {
  const good = work([checked]);
  assert.equal((await record(good)).attempt, null);
  assert.deepEqual([good.log[0].command, good.log[0].payload, good.calls.checked, good.calls.reload], ['message.record-provider-check', { id: 'm1', participantId: 'p1', outcome: 'ACCEPTED', expectedSubmissionId: 's1' }, 1, 1]);
  const unsure = work([answer(200, {}), answer(200, {}), checked]);
  const held = await record(unsure);
  assert.deepEqual([held.attempt.uncertain, held.asking, unsure.calls.checked], [true, false, 0]);
  assert.match(held.error, /적었는지 확인하지 못했습니다/);
  held.onRun(held.attempt);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(unsure.now().check.attempt, null);
  assert.deepEqual(unsure.log.map((item) => item.commandId), ['id-1', 'id-1', 'id-1']);
});

test('업체에서 본 결과를 서버가 거절하면 까닭을 보이고 다시 고를 수 있다', async () => {
  const screen = work([answer(409, { error: '그사이 다시 보냈습니다.' })]);
  const state = await record(screen);
  assert.deepEqual([state.error, state.attempt.uncertain, state.asking, screen.left], ['그사이 다시 보냈습니다.', false, false, ['id-1']]);
});

test('처리됐다는 소식이 이 화면이 보낸 것이면 목록을 다시 읽는다', async () => {
  const screen = work([lost, lost]);
  await screen.press('retry', 'm1');
  screen.tell({ eventId: 'e1', command: 'message.retry-charset-reviewed', commandId: 'id-1' });
  screen.tell({ eventId: 'e1', command: 'message.retry-charset-reviewed', commandId: 'someone' });
  screen.tell({ eventId: 'e2', command: 'message.retry-charset-reviewed', commandId: 'id-1' });
  assert.equal(screen.calls.reload, 1);
});
