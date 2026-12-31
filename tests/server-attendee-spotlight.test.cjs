'use strict';

// 2026-12-22 owner: 「참가자 휴대폰을 고르면 참가자 UI에 바로 보이게」.
// attendee.spotlight.set: 라이브 이벤트 현황의 실행 팝업이 「참가자 휴대폰」을 고르면 참가자 화면이 그 이벤트를 바로 띄울 포인터를 남긴다.
// 권한(programs 열쇠)·다른 행사·공개 전 모듈 거절, 영수증 재전송, 감사 한 줄, 공개 읽기에는 참가자에게 이미 공개된 것만(종류·id·이름·상태),
// 내린 뒤·모듈 삭제 뒤에는 공개 읽기에서 사라지고, 조건부 내리기(ifModuleId)는 다른 것을 띄운 뒤에는 지우지 않는다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startScreenHarness, createWorld, requestJson } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

let harness;
let world;
before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness({});
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

const publicSpotlight = async (event) => (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace.spotlight;

test('attendee.spotlight.set: programs key only, own event only, public modules only; the public read shows only what attendees may see', async () => {
  const event = await world.event({ features: ['screen', 'poll', 'qa', 'quiz', 'draw'] });
  const other = await world.event({ features: ['screen', 'poll'] });
  const poll = (await world.run('manager', event, 'module.save', { type: 'poll', title: '점심 메뉴', options: ['국밥', '냉면'] })).json.module;
  const qa = (await world.run('manager', event, 'module.save', { type: 'qa', title: '연사에게 질문' })).json.module;
  const set = (who, payload, target = event, commandId) => world.run(who, target, 'attendee.spotlight.set', payload, commandId ? { id: commandId } : undefined);

  assert.equal(await publicSpotlight(event), null, 'nothing pushed yet');
  assert.equal((await set('staff', { kind: 'module', moduleId: poll.id })).status, 403);
  assert.equal((await set('settings', { kind: 'module', moduleId: poll.id })).status, 403, 'needs the programs key');
  assert.equal((await set('other', { kind: 'module', moduleId: poll.id })).status, 403, 'a manager of another event');
  assert.equal((await set('manager', { kind: 'module', moduleId: poll.id }, other)).status, 404, 'the id is not in the other event');
  const draft = await set('manager', { kind: 'module', moduleId: poll.id });
  assert.equal(draft.status, 409, 'a draft poll is not public yet');
  assert.equal(draft.json.code, 'SPOTLIGHT_NOT_PUBLIC');
  assert.equal((await set('manager', { kind: 'nope' })).status, 400);
  assert.equal((await world.workspace(event)).attendeeSpotlight, undefined, 'refusals write nothing');

  assert.equal((await world.run('manager', event, 'module.status', { id: poll.id, status: 'OPEN' })).status, 200);
  const pushed = await set('programs', { kind: 'module', moduleId: poll.id }, event, 'spot-poll-1');
  assert.equal(pushed.status, 200, JSON.stringify(pushed.json));
  assert.equal(pushed.json.spotlight.moduleId, poll.id);
  assert.equal((await set('programs', { kind: 'module', moduleId: poll.id }, event, 'spot-poll-1')).status, 200, 'same command id replays the receipt');
  const stored = await world.workspace(event);
  assert.equal(stored.attendeeSpotlight.revision, 1, 'the replay did not apply twice');
  assert.equal(stored.audit.filter((row) => row.type === 'attendee.spotlight.set').length, 1, 'one audit row');
  assert.match(stored.audit.find((row) => row.type === 'attendee.spotlight.set').detail, /점심 메뉴 참가자 휴대폰에 띄움/u);

  const shown = await publicSpotlight(event);
  assert.deepEqual(Object.keys(shown).sort(), ['at', 'kind', 'moduleId', 'revision', 'status', 'title', 'type']);
  assert.equal(shown.title, '점심 메뉴');
  assert.equal(shown.status, 'OPEN');
  assert.equal(await publicSpotlight(other), null, 'another event never sees it');

  // 조건부 내리기: 다른 것을 띄운 뒤의 오래된 내리기는 지우지 않는다.
  assert.equal((await world.run('manager', event, 'module.status', { id: qa.id, status: 'OPEN' })).status, 200);
  assert.equal((await set('manager', { kind: 'module', moduleId: qa.id })).status, 200);
  const stale = await set('manager', { kind: 'none', ifKind: 'module', ifModuleId: poll.id });
  assert.equal(stale.status, 200);
  assert.equal(stale.json.cleared, false);
  assert.equal((await publicSpotlight(event)).moduleId, qa.id, 'the newer push stays');
  const lowered = await set('manager', { kind: 'none', ifKind: 'module', ifModuleId: qa.id });
  assert.equal(lowered.json.cleared, true);
  assert.equal(await publicSpotlight(event), null, 'lowered: the public read no longer shows it');

  // 삭제한 모듈은 같은 명령에서 포인터도 지운다.
  assert.equal((await set('manager', { kind: 'module', moduleId: poll.id })).status, 200);
  assert.equal((await world.run('manager', event, 'module.remove', { id: poll.id })).status, 200);
  assert.equal((await world.workspace(event)).attendeeSpotlight, undefined);
  assert.equal(await publicSpotlight(event), null);

  // 퀴즈 포인터는 퀴즈가 진행 중일 때만 공개된다.
  assert.equal((await set('manager', { kind: 'quiz' })).status, 200);
  assert.equal(await publicSpotlight(event), null, 'no live quiz: nothing to show');
});

test('attendee.spotlight.set: nothing made is refused, and switching the feature off hides the pointer', async () => {
  const event = await world.event({ features: ['screen', 'poll'] });
  assert.equal((await world.run('manager', event, 'attendee.spotlight.set', { kind: 'roulette' })).status, 409, 'no roulette was made, so nothing is switched on');
  const poll = (await world.run('manager', event, 'module.save', { type: 'poll', title: '투표', options: ['가', '나'] })).json.module;
  assert.equal((await world.run('manager', event, 'module.status', { id: poll.id, status: 'OPEN' })).status, 200);
  assert.equal((await world.run('manager', event, 'attendee.spotlight.set', { kind: 'module', moduleId: poll.id })).status, 200);
  assert.equal((await publicSpotlight(event)).moduleId, poll.id);
  assert.equal((await world.run('manager', event, 'event.features', { features: ['screen'] })).status, 200);
  assert.equal(await publicSpotlight(event), null, 'the poll feature is off: the pointer is not public');
});
