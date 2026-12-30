'use strict';

// 화면이 쓰기 요청을 보내는 길(use-safe-post)과 차례로 묻는 창의 공통 흐름(use-event-steps). 진짜 파일을 최소한의 훅 대역으로 돌린다.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');

const refs = () => ({ useCallback: (fn) => fn, useMemo: (make) => make(), useRef: (current) => ({ current }) });
const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

/** 서버의 답을 차례로 준다. 함수면 그때 던진다. */
function safePost(answers, over = {}) {
  const sent = [];
  let ids = 0;
  globalThis.window = { setTimeout: (run) => { run(); return 0; } };
  // 상대 경로로 부르는 것도 이 길에서는 대역을 쓴다.
  const { useSafePost } = loadWebModule('lib/use-safe-post.ts', {
    react: refs(),
    './console-api': { consoleFetch: async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); const next = answers.shift(); if (typeof next === 'function') return next(); return next; } },
    './command-id': { randomCommandId: () => `id-${++ids}` },
    './operator-context': { isOrganizationContextBlock: (error) => error?.blocked === true },
    ...over,
  });
  return { ...useSafePost(), log: sent };
}
const lost = () => { throw new Error('network'); };
const body = (commandId) => ({ command: 'notice.save', payload: { title: '안내' }, commandId });

test('응답만 놓치면 같은 번호로 한 번 더 보낸다: 서버 영수증이 처음 결과를 돌려주므로 두 번 실행되지 않는다', async () => {
  const wire = safePost([lost, answer(200, { ok: true })]);
  const outcome = await wire.post('/api/x', body);
  assert.equal(outcome.ok, true);
  assert.deepEqual(wire.log.map((item) => item.body.commandId), ['id-1', 'id-1']);
  assert.equal(wire.sent('id-1'), true);
  assert.equal(wire.sent('id-9'), false);
});

test('두 번 다 모르면 모른다고 하고, 같은 내용을 다시 누르면 또 같은 번호를, 내용이 다르면 새 번호를 쓴다', async () => {
  const wire = safePost([lost, answer(503, null), answer(200, {}), answer(200, {}), answer(200, {})]);
  const first = await wire.post('/api/x', body);
  assert.deepEqual([first.ok, first.uncertain], [false, true]);
  assert.match(first.message, /같은 요청을 다시 보냅니다/);
  await wire.post('/api/x', body);
  await wire.post('/api/x', body);
  await wire.post('/api/x', (commandId) => ({ ...body(commandId), payload: { title: '다른 글' } }));
  assert.deepEqual(wire.log.map((item) => item.body.commandId), ['id-1', 'id-1', 'id-1', 'id-2', 'id-3'], '확인된 뒤에는 새 요청이다');
});

test('서버가 거절하면 다시 보내지 않고 서버 말을 그대로 전한다', async () => {
  const wire = safePost([answer(409, { error: '다른 사람이 먼저 바꿨습니다.', code: 'NOTICE_CHANGED', field: 'title' })]);
  assert.deepEqual(await wire.post('/api/x', body), { ok: false, commandId: 'id-1', status: 409, code: 'NOTICE_CHANGED', uncertain: false, field: 'title', message: '다른 사람이 먼저 바꿨습니다.' });
  assert.equal(wire.log.length, 1);
});

test('첫 요청이 처리됐을 수 있는데 로그인·권한이 바뀌어 확인하지 못했으면 아직 모르는 것이다', async () => {
  for (const status of [401, 403]) {
    const outcome = await safePost([lost, answer(status, { error: '권한이 없습니다.' })]).post('/api/x', body);
    assert.deepEqual([outcome.ok, outcome.status, outcome.uncertain], [false, status, true]);
    assert.equal(outcome.message, '처리됐는지 확인하지 못했습니다. 권한이 없습니다.', '거절된 것처럼 들리지 않는다');
  }
});

test('모르던 요청을 다시 눌렀는데 로그인·권한 때문에 거절돼도, 처음 요청은 아직 모르는 것이다', async () => {
  const wire = safePost([lost, lost, answer(401, { error: '로그인이 필요합니다.' }), answer(200, {}), answer(403, { error: '권한이 없습니다.' })]);
  await wire.post('/api/x', body);
  const again = await wire.post('/api/x', body);
  assert.deepEqual([again.status, again.uncertain, again.commandId], [401, true, 'id-1']);
  assert.equal((await wire.post('/api/x', body)).ok, true);
  const fresh = await wire.post('/api/x', body);
  assert.deepEqual([fresh.status, fresh.uncertain, fresh.message], [403, false, '권한이 없습니다.'], '처음 보내는 요청의 거절은 그대로 거절이다');
  assert.deepEqual(wire.log.map((item) => item.body.commandId), ['id-1', 'id-1', 'id-1', 'id-1', 'id-2']);
});

test('모르던 결과를 다른 곳에서 확인했으면, 같은 내용을 다시 보내도 새 요청이다', async () => {
  const wire = safePost([lost, lost, answer(200, {})]);
  const first = await wire.post('/api/x', body);
  wire.drop(first.commandId);
  await wire.post('/api/x', body);
  assert.deepEqual(wire.log.map((item) => item.body.commandId), ['id-1', 'id-1', 'id-2']);
});

test('2xx여도 이 요청의 결과가 아니면 확인된 것으로 치지 않는다', async () => {
  const wire = safePost([answer(200, { id: 'other' }), answer(200, { id: 'mine' })]);
  assert.equal((await wire.post('/api/x', body, (data) => data.id === 'mine')).ok, true);
  assert.equal(wire.log.length, 2);
});

test('다른 탭에서 조직을 바꿨으면 보내지 않은 것이므로 다시 보내지 않는다', async () => {
  const wire = safePost([() => { throw Object.assign(new Error('blocked'), { blocked: true }); }]);
  const outcome = await wire.post('/api/x', body);
  assert.deepEqual([outcome.code, outcome.uncertain, wire.log.length], ['ORGANIZATION_CONTEXT_CHANGED', false, 1]);
});

/* 차례로 묻는 창 */
function steps({ reads, sends }) {
  const set = {};
  const calls = [];
  const forgotten = [];
  let changed = 0;
  const react = { ...refs(), useEffect: () => {}, useState: (initial) => { const key = Object.keys(set).length; set[key] = initial; return [initial, (next) => { set[key] = typeof next === 'function' ? next(set[key]) : next; }]; } };
  const { useEventSteps } = loadWebModule(`${EVENT}/use-event-steps.ts`, {
    react,
    './live-board/use-run-command': { useRunCommand: () => async (command, payload) => { calls.push([command, payload]); return sends.shift(); } },
    './read-event': { readEvent: async () => reads.shift() ?? null },
    '../../../../lib/operator-receipts': { forgetOperatorReceipt: (commandId) => { forgotten.push(commandId); return true; } },
  });
  const made = useEventSteps('e1', (event) => event, () => { changed += 1; }, { stage: 'READY' });
  return { ...made, calls, forgotten, state: set, changed: () => changed };
}
const at = (stage) => ({ event: { stage }, workspace: {} });
const stageCall = [{ command: 'event.stage', payload: { stage: 'LIVE' } }];

test('보내기 전에 행사를 다시 읽고, 그때 맞는 명령만 보낸다', async () => {
  const flow = steps({ reads: [at('LIVE'), at('LIVE')], sends: [] });
  const done = await flow.run((latest) => (latest.stage === 'LIVE' ? [] : stageCall));
  assert.deepEqual(flow.calls, [], '다른 기기에서 이미 시작했으면 다시 보내지 않는다');
  assert.equal(done.facts.stage, 'LIVE');
});

test('읽지 못하면 아무것도 보내지 않고, 막을 까닭이 있으면 그 말을 보인다', async () => {
  const blind = steps({ reads: [], sends: [] });
  assert.equal(await blind.run(() => stageCall), null);
  assert.deepEqual(blind.calls, []);
  assert.ok(Object.values(blind.state).includes('행사 정보를 불러오지 못했습니다. 연결을 확인한 뒤 다시 눌러 주세요.'));
  const stopped = steps({ reads: [at('ENDED')], sends: [] });
  assert.equal(await stopped.run(() => '끝난 행사입니다.'), null);
  assert.deepEqual(stopped.calls, []);
});

test('중간에 거절되면 거기서 멈추고, 앞의 일이 되었을 수 있으므로 행사를 다시 읽는다', async () => {
  const flow = steps({ reads: [at('READY'), at('READY')], sends: [{ ok: true, data: {} }, { ok: false, status: 409, code: 'X', message: '거절', uncertain: false }] });
  assert.equal(await flow.run(() => [...stageCall, { command: 'form.publish', payload: {} }, { command: 'never', payload: {} }]), null);
  assert.deepEqual(flow.calls.map(([command]) => command), ['event.stage', 'form.publish']);
  assert.equal(flow.changed(), 1);
});

test('첫 요청의 응답이 끊겨도 행사를 다시 읽어 보인다', async () => {
  const flow = steps({ reads: [at('READY'), at('LIVE')], sends: [{ ok: false, status: 0, code: '', message: '모름', uncertain: true }] });
  assert.equal(await flow.run(() => stageCall), null);
  assert.equal(flow.changed(), 1);
  assert.ok(Object.values(flow.state).some((value) => value?.stage === 'LIVE'), '되었는지 지금 상태로 말한다');
});

test('결과를 모르던 일이 다시 읽은 행사에 되어 있으면 내가 한 것으로 알고, 확인할 목록에서 뺀다', async () => {
  const flow = steps({ reads: [at('READY'), at('LIVE'), at('LIVE'), at('LIVE')], sends: [{ ok: false, status: 0, code: '', message: '모름', uncertain: true, commandId: 'c1' }] });
  const seen = [];
  const calls = (latest, lost) => { seen.push(lost); return latest.stage === 'LIVE' ? (lost === 'event.stage' ? [] : '다른 곳에서 먼저 했습니다.') : stageCall; };
  assert.equal(await flow.run(calls), null);
  assert.deepEqual(flow.forgotten, [], '아직 모르면 목록에 남긴다');
  assert.ok(await flow.run(calls));
  assert.deepEqual([seen, flow.forgotten, flow.calls.length], [['', 'event.stage'], ['c1'], 1]);
});

test('서버가 거절한 뒤에 남이 먼저 한 일은 내가 한 것으로 알지 않는다', async () => {
  const flow = steps({ reads: [at('READY'), at('LIVE')], sends: [{ ok: false, status: 409, code: 'X', message: '거절', uncertain: false, commandId: 'c1' }] });
  const calls = (latest, lost) => (latest.stage === 'LIVE' ? (lost ? [] : '다른 곳에서 먼저 했습니다.') : stageCall);
  assert.equal(await flow.run(calls), null);
  assert.equal(await flow.run(calls), null);
  assert.ok(Object.values(flow.state).includes('다른 곳에서 먼저 했습니다.'));
  assert.deepEqual(flow.forgotten, []);
});

/* 작은 도우미 */
test('TV가 기억하는 값은 모양이 맞을 때만 쓴다', () => {
  const { openTv, parseTv } = loadWebModule('app/tv/tv-store.ts');
  const token = 'a'.repeat(24);
  const before = 'b'.repeat(24);
  assert.deepEqual(parseTv(JSON.stringify({ token, code: '123456', until: 5 })), { token, code: '123456', until: 5 });
  assert.deepEqual(parseTv(JSON.stringify({ token, code: '12' })), { token });
  for (const bad of [null, '', '{', '[]', JSON.stringify({ token: 'short' }), JSON.stringify({ token: '../../etc/passwd/////////' })]) assert.equal(parseTv(bad), null, String(bad));
  assert.deepEqual(parseTv(JSON.stringify({ token, code: '123456', until: 5, before })), { token, code: '123456', until: 5, before });
  for (const odd of ['short', token, 7]) assert.equal(parseTv(JSON.stringify({ token, code: '123456', until: 5, before: odd })).before, undefined, String(odd));
  // /tv를 열면 언제나 번호부터(소유자 2026-12-30): 이미 연결했던 화면으로 저절로 넘어가지 않고, 돌아갈 곳으로만 남긴다.
  assert.deepEqual(openTv(null), { waiting: null, before: '' });
  assert.deepEqual(openTv({ token }), { waiting: null, before: token });
  assert.deepEqual(openTv({ token, code: '123456', until: 5, before }), { waiting: { token, code: '123456', until: 5 }, before });
});

test('시각과 전화번호는 한국 시간·한국 모양으로', () => {
  const { whenWords } = loadWebModule('lib/when-words.ts');
  const now = Date.parse('2026-12-29T10:00:00+09:00');
  assert.equal(whenWords('2026-12-28T16:30:00Z', now), '01:30', '한국 날짜로 오늘이면 시각만');
  assert.equal(whenWords('2026-12-28T14:30:00Z', now), '12월 28일 23:30');
  assert.equal(whenWords('어제', now), '');
  const { phoneWords } = loadWebModule('lib/phone-words.ts');
  assert.deepEqual(['01001000001', '0111234567', '+82 10 1', '내선'].map(phoneWords), ['010-0100-0001', '011-123-4567', '82101', '내선']);
  const { localDateTime, isoFromLocalDateTime } = loadWebModule('lib/seoul-input-time.ts');
  assert.equal(isoFromLocalDateTime('2026-12-29T09:30'), '2026-12-29T09:30:00+09:00');
  assert.equal(isoFromLocalDateTime('2026-02-30T09:30'), null);
  assert.equal(localDateTime('2026-12-29T00:30:00Z'), '2026-12-29T09:30');
  assert.equal(localDateTime(null), '');
});

test('하나만 고치는 창은 그사이 남이 바꾼 것을 말없이 덮어쓰지 않는다', () => {
  const { movedKey, movedWords } = loadWebModule('app/console/events/[id]/moved-answer.ts');
  const seen = { name: '정문', limit: 1, options: ['한식', '양식'] };
  assert.equal(movedKey(seen, { ...seen, limit: 3 }, { name: '후문' }), null, '다른 답이 바뀐 것은 그대로 두고 내 답만 얹는다');
  assert.equal(movedKey(seen, { ...seen, name: '로비' }, { name: '후문' }), 'name');
  assert.equal(movedKey(seen, { ...seen, name: '후문' }, { name: '후문' }), null, '같은 답으로 바뀌었으면 묻지 않는다');
  assert.equal(movedKey(seen, { ...seen, options: ['한식', '분식'] }, { options: ['한식', '중식'] }), 'options');
  assert.equal(movedKey(seen, { ...seen, options: ['한식', '양식'] }, { options: ['한식', '중식'] }), null);
  assert.equal(movedWords('로비'), '그사이 다른 곳에서 「로비」로 바꿨습니다. 그래도 바꾸려면 한 번 더 눌러 주세요.');
  assert.equal(movedWords('정문'), '그사이 다른 곳에서 「정문」으로 바꿨습니다. 그래도 바꾸려면 한 번 더 눌러 주세요.');
  assert.equal(movedWords(), '그사이 다른 곳에서 바꿨습니다. 그래도 바꾸려면 한 번 더 눌러 주세요.');
});
