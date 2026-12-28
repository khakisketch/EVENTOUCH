'use strict';

// 한 TV에 공지를 여러 개 띄우면 차례로 나온다(owner 2026-12-28). 하나를 지우거나 휴대폰에서 내려도 같이 나오던 공지는 계속 나오고,
// 마지막 하나가 없어지면 그 TV는 원래 보이던 화면으로 돌아간다. 모든 상태 변화는 실제 명령으로 일으킨다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { testDatabaseUrl } = require('./helpers/postgres-test.cjs');
const { startScreenHarness, createWorld, getScreen } = require('./helpers/screen-harness.cjs');

const databaseUrl = testDatabaseUrl();
const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

let harness;
let world;
before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness();
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

const ok = (response) => { assert.ok(response.status >= 200 && response.status < 300, `${response.status} ${JSON.stringify(response.json)}`); return response.json; };
const run = (event, command, payload) => world.run('manager', event, command, payload);
const notice = async (event, title, published = true) => ok(await run(event, 'notice.save', { title, body: `${title} 내용`, pinned: false, color: '', textColor: '', published })).notice;
const screenOf = async (event, id) => (await world.workspace(event)).screens.find((item) => item.id === id);
const put = async (event, id, content) => run(event, 'screen.content.set', { targets: [id], expected: { [id]: (await screenOf(event, id)).revision }, content });
const program = (...ids) => ({ kind: 'program', display: { type: 'notice', noticeId: ids[0], noticeIds: ids } });
const shownOn = (screen) => (screen.content.kind === 'program' ? screen.content.display.noticeIds ?? [screen.content.display.noticeId] : screen.content.kind);

test('한 TV에 띄운 공지 둘은 띄운 차례대로 남고, 하나만 띄우면 예전과 같은 모양으로 남는다', async () => {
  const event = await world.event({ features: [] });
  const [a, b] = [await notice(event, '점심 안내'), await notice(event, '주차 안내')];
  const { screen } = ok(await run(event, 'screen.create', { name: '휴게실 TV' }));
  ok(await put(event, screen.id, program(b.id, a.id)));
  assert.deepEqual(shownOn(await screenOf(event, screen.id)), [b.id, a.id]);
  ok(await put(event, screen.id, program(a.id)));
  const one = (await screenOf(event, screen.id)).content.display;
  assert.equal(one.noticeId, a.id);
  assert.equal(Object.hasOwn(one, 'noticeIds'), false);
});

test('아직 올리지 않은 공지나 열 개가 넘는 공지는 화면에 띄울 수 없다', async () => {
  const event = await world.event({ features: [] });
  const [a, hidden] = [await notice(event, '점심 안내'), await notice(event, '쓰는 중', false)];
  const { screen } = ok(await run(event, 'screen.create', { name: '휴게실 TV' }));
  assert.equal((await put(event, screen.id, program(a.id, hidden.id))).status, 404);
  assert.equal((await run(event, 'display.set', { type: 'notice', noticeIds: [a.id, hidden.id] })).status, 404);
  assert.equal((await run(event, 'display.set', { type: 'notice', noticeIds: Array.from({ length: 11 }, (_, index) => `n${index}`) })).status, 400);
  assert.equal((await run(event, 'display.set', { type: 'notice', noticeIds: [] })).status, 400);
  assert.notEqual((await world.workspace(event)).display?.type, 'notice');
});

test('행사 대형 화면: 가렸다가 다시 보여도 띄운 공지 둘이 그대로이고, 공개 화면에는 두 id가 함께 나간다', async () => {
  const event = await world.event({ features: [], stage: 'LIVE' });
  const [a, b] = [await notice(event, '점심 안내'), await notice(event, '주차 안내')];
  ok(await run(event, 'display.set', { type: 'notice', noticeIds: [a.id, b.id] }));
  const display = async () => (await world.workspace(event)).display;
  for (const hidden of [true, false]) {
    const now = await display();
    ok(await run(event, 'display.set', { hidden, expectedDisplay: { type: now.type, moduleId: now.moduleId ?? null, noticeId: now.noticeId ?? null, noticeIds: now.noticeIds, at: now.at, hidden: now.hidden === true } }));
    assert.deepEqual((await display()).noticeIds, [a.id, b.id]);
    assert.equal((await display()).hidden === true, hidden);
  }
});

test('지우거나 휴대폰에서 내린 공지만 화면에서 빠지고, 마지막 하나까지 없어지면 원래 화면으로 돌아간다', async () => {
  const event = await world.event({ features: [] });
  const [a, b, c] = [await notice(event, '점심 안내'), await notice(event, '주차 안내'), await notice(event, '기념품 안내')];
  const { screen } = ok(await run(event, 'screen.create', { name: '휴게실 TV' }));
  ok(await put(event, screen.id, { kind: 'timetable' }));
  ok(await put(event, screen.id, program(a.id, b.id, c.id)));
  ok(await run(event, 'display.set', { type: 'notice', noticeIds: [a.id, b.id] }));

  ok(await run(event, 'notice.delete', { id: a.id }));
  assert.deepEqual(shownOn(await screenOf(event, screen.id)), [b.id, c.id]);
  assert.equal((await world.workspace(event)).display.noticeId, b.id);

  ok(await run(event, 'notice.publish', { id: b.id, expectedVersion: b.version, published: false }));
  assert.deepEqual(shownOn(await screenOf(event, screen.id)), [c.id]);
  assert.equal((await world.workspace(event)).display.type, 'idle', '대형 화면에는 남은 공지가 없다');

  // 옛 화면은 notice.save로도 올림을 끈다: 그때도 TV에 남지 않는다.
  ok(await run(event, 'notice.save', { id: c.id, title: c.title, body: c.body, pinned: false, color: '', textColor: '', published: false, expectedVersion: c.version }));
  assert.equal(shownOn(await screenOf(event, screen.id)), 'timetable', '늘 보이던 화면으로 돌아간다');
});

test('메뉴 칸 순서: 저장한 순서가 참가자 화면까지 가고, 순서를 모르는 옛 화면이 저장해도 지워지지 않는다', async () => {
  const event = await world.event({ features: [], stage: 'LIVE' });
  // 한 번도 저장하지 않은 행사에는 아직 값이 없다: 화면이 읽는 처음 값과 같다.
  const page = async () => (await world.workspace(event)).pageExperience ?? { draft: { accent: '#E76D26', intro: '' }, draftVersion: 0 };
  const save = async (homeMenus) => {
    const now = await page();
    const response = await run(event, 'attendee.page.save', { accent: now.draft.accent, intro: now.draft.intro, showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: true, homeMenus, expectedDraftVersion: now.draftVersion });
    if (response.status !== 200) return response;
    const draft = await page();
    return run(event, 'attendee.page.publish', { expectedDraftVersion: draft.draftVersion });
  };
  const menus = { order: [], hidden: [], programs: [] };
  ok(await save({ ...menus, tiles: ['notice', 'qr', 'guide', 'program'] }));
  assert.deepEqual((await page()).published.homeMenus.tiles, ['notice', 'qr', 'guide', 'program']);
  ok(await save(menus));
  assert.deepEqual((await page()).published.homeMenus.tiles, ['notice', 'qr', 'guide', 'program']);
  assert.equal((await save({ ...menus, tiles: ['notice', 'notice', 'guide', 'program'] })).status, 400);
  ok(await save({ ...menus, tiles: ['qr', 'guide', 'notice', 'program'] }));
  assert.equal(Object.hasOwn((await page()).published.homeMenus, 'tiles'), false, '처음 순서로 되돌리면 적어 두지 않는다');
});
