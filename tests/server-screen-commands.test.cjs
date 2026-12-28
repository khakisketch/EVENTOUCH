'use strict';

// 독립 스크린 명령(HT09·10·11·19): 여러 스크린의 독립 설정과 주소, 개별·선택·전체 변경, 행사 간 분리.
// 모든 상태 변화는 실제 명령으로 일으킨다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  startScreenHarness, createWorld, getScreen, sha256, requestJson, person,
} = require('./helpers/screen-harness.cjs');
const { databaseUrl, insertMembership } = require('./helpers/postgres-api-server.cjs');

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

test('HT09: four screens get separate ids, tokens and settings; only a hash of each token is stored', async () => {
  const event = await world.event({});
  const made = [];
  for (const name of ['입구 A', '입구 B', '로비', '메인 무대']) made.push(await world.screen(event, name));
  assert.equal(new Set(made.map((item) => item.screen.id)).size, 4);
  assert.equal(new Set(made.map((item) => item.token)).size, 4);
  for (const item of made) {
    assert.match(item.token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(item.screen.generation, 1);
    assert.deepEqual(item.screen.content, { kind: 'welcome' }, 'a new screen starts at the welcome scene');
    assert.equal(item.body.access.token, item.token);
  }
  // 토큰은 해시로만 저장된다: 표, 영수증, 감사, 작업공간 어디에도 원문이 없다.
  const rows = await harness.database.query('SELECT token_hash, screen_id, generation, revoked_at FROM display_screen_tokens WHERE event_id = $1', [event.id]);
  assert.equal(rows.rowCount, 4);
  for (const item of made) {
    assert.ok(rows.rows.some((row) => row.token_hash === sha256(item.token) && row.screen_id === item.screen.id && row.revoked_at === null));
  }
  const receipts = await harness.database.query('SELECT result FROM command_receipts WHERE event_id = $1', [event.id]);
  const everything = JSON.stringify([receipts.rows, await world.workspace(event), rows.rows]);
  for (const item of made) assert.equal(everything.includes(item.token), false, 'the raw token is never stored');
  const audit = (await world.workspace(event)).audit.filter((entry) => entry.type === 'screen.create');
  assert.equal(audit.length, 4);
  assert.ok(audit.every((entry) => entry.detail.includes('주소 1차 발급')));
  // 각 주소는 자기 스크린 이름으로 열린다.
  for (const item of made) {
    const read = await getScreen(harness, item.token);
    assert.equal(read.status, 200);
    assert.equal(read.json.screen.name, item.screen.name);
  }
});

test('the one-time secret is returned only on the first answer, never on a replay', async () => {
  const event = await world.event({ desks: false });
  const id = `cmd-replay-${world.suffix}`;
  const first = await world.run('manager', event, 'screen.create', { name: '재전송' }, { id });
  assert.equal(first.status, 201);
  assert.match(first.json.access.token, /^[A-Za-z0-9_-]{43}$/);
  const replay = await world.run('manager', event, 'screen.create', { name: '재전송' }, { id });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.access, undefined, 'a replay cannot show the address again');
  assert.equal(replay.json.screen.id, first.json.screen.id);
  const tokens = await harness.database.query('SELECT 1 FROM display_screen_tokens WHERE event_id = $1', [event.id]);
  assert.equal(tokens.rowCount, 1, 'a replay issues nothing');
  // 영수증으로 읽어도 비밀은 없다.
  const receipt = await requestJson(harness.baseUrl, `/api/events/${event.id}/command-receipts/${id}`, { cookie: world.cookies.manager });
  assert.equal(JSON.stringify(receipt.json || {}).includes(first.json.access.token), false);
});

test('HT09: only operators of the event can manage its screens; STAFF and other members cannot', async () => {
  const a = await world.event({});
  const b = await world.event({ grant: false, desks: false });
  // 다른 행사의 멤버십만 있는 매니저는 이 행사 명령을 못 쓴다.
  const outsider = await world.run('other', a, 'screen.create', { name: '침입' });
  assert.ok([403, 404].includes(outsider.status), `outsider got ${outsider.status}`);
  const staff = await world.run('staff', a, 'screen.create', { name: '스태프' });
  assert.ok([401, 403].includes(staff.status), `staff got ${staff.status}`);
  // programs 열쇠는 스크린 관리, settings 열쇠는 공개 정보 정책.
  const byPrograms = await world.run('programs', a, 'screen.create', { name: '프로그램 담당' });
  assert.equal(byPrograms.status, 201);
  const policyByPrograms = await world.run('programs', a, 'screen.publicFields', { name: 'masked', company: false, noticeConfirmed: true, expectedRevision: 0 });
  assert.equal(policyByPrograms.status, 403, 'a programs-only manager cannot widen what personal data a screen shows');
  const policyBySettings = await world.run('settings', a, 'screen.publicFields', { name: 'masked', company: false, noticeConfirmed: true, expectedRevision: 0 });
  assert.equal(policyBySettings.status, 200);
  const createBySettings = await world.run('settings', a, 'screen.create', { name: '설정 담당' });
  assert.equal(createBySettings.status, 403);
  // 열린 행사가 없는 b에도 영향이 없다.
  assert.equal((await harness.database.query('SELECT 1 FROM display_screen_tokens WHERE event_id = $1', [b.id])).rowCount, 0);
});

test('screen.update renames with a compare-and-set and screen.publicFields needs the notice confirmation', async () => {
  const event = await world.event({});
  const { screen } = await world.screen(event, '로비');
  const renamed = await world.run('manager', event, 'screen.update', { id: screen.id, name: '로비 대형', expectedRevision: screen.revision });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.json.screen.name, '로비 대형');
  assert.equal(renamed.json.screen.revision, screen.revision + 1);
  const stale = await world.run('manager', event, 'screen.update', { id: screen.id, name: '늦은 이름', expectedRevision: screen.revision });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'SCREEN_CHANGED');
  assert.equal((await world.run('manager', event, 'screen.update', { id: screen.id, name: '', expectedRevision: renamed.json.screen.revision })).status, 400);
  assert.equal((await world.run('manager', event, 'screen.update', { id: screen.id, name: 'x'.repeat(41), expectedRevision: renamed.json.screen.revision })).status, 400);

  const noConfirm = await world.run('manager', event, 'screen.publicFields', { name: 'full', company: false, expectedRevision: 0 });
  assert.equal(noConfirm.status, 400);
  assert.equal(noConfirm.json.field, 'noticeConfirmed');
  const bad = await world.run('manager', event, 'screen.publicFields', { name: 'everyone', company: false, noticeConfirmed: true, expectedRevision: 0 });
  assert.equal(bad.status, 400);
  const ok = await world.run('manager', event, 'screen.publicFields', { name: 'masked', company: true, noticeConfirmed: true, expectedRevision: 0 });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.screenPublic.name, 'masked');
  assert.equal(ok.json.screenPublic.revision, 1);
  assert.ok(ok.json.screenPublic.confirmedAt && ok.json.screenPublic.confirmedBy);
  const stalePolicy = await world.run('manager', event, 'screen.publicFields', { name: 'none', company: false, expectedRevision: 0 });
  assert.equal(stalePolicy.status, 409);
  // 'none'/false로 되돌리는 것은 확인 없이 된다.
  const back = await world.run('manager', event, 'screen.publicFields', { name: 'none', company: false, expectedRevision: 1 });
  assert.equal(back.status, 200);
  assert.equal(back.json.screenPublic.confirmedAt, null);
});

test('HT10: content.set on one screen changes only that screen, and a fresh GET restores it', async () => {
  const event = await world.event({ people: [(id) => person(id, '홍길동')] });
  const one = await world.screen(event, '입구 A');
  const two = await world.screen(event, '입구 B');
  const set = await world.run('manager', event, 'screen.content.set', {
    targets: [one.screen.id], expected: { [one.screen.id]: one.screen.revision }, content: { kind: 'attendance' },
  });
  assert.equal(set.status, 200);
  assert.deepEqual(set.json.results, [{ id: one.screen.id, applied: true, revision: one.screen.revision + 1 }]);
  const first = await getScreen(harness, one.token);
  const second = await getScreen(harness, two.token);
  assert.equal(first.json.screen.kind, 'attendance');
  assert.ok(first.json.attendance);
  assert.equal(second.json.screen.kind, 'welcome', 'the other screen is untouched');
  assert.equal(second.json.attendance, undefined);
  // 새로고침(다시 조회)해도 같은 설정이 복원된다. 주소는 그대로다.
  const again = await getScreen(harness, one.token);
  assert.equal(again.json.screen.kind, 'attendance');
  assert.equal(again.json.h, first.json.h);
  // 잘못된 내용은 명령 전체가 실패한다.
  const invalid = await world.run('manager', event, 'screen.content.set', {
    targets: [one.screen.id, two.screen.id], expected: { [one.screen.id]: set.json.results[0].revision, [two.screen.id]: two.screen.revision },
    content: { kind: 'hologram' },
  });
  assert.equal(invalid.status, 400);
  assert.equal((await getScreen(harness, two.token)).json.screen.kind, 'welcome');
  // 데스크 체크인 화면은 이 행사의 데스크만 고를 수 있다.
  const badDesk = await world.run('manager', event, 'screen.content.set', {
    targets: [two.screen.id], expected: { [two.screen.id]: two.screen.revision }, content: { kind: 'checkins', deskId: 'no-such-desk' },
  });
  assert.equal(badDesk.status, 404);
  const goodDesk = await world.run('manager', event, 'screen.content.set', {
    targets: [two.screen.id], expected: { [two.screen.id]: two.screen.revision }, content: { kind: 'checkins', deskId: event.desks.in1, showSeconds: 12 },
  });
  assert.equal(goodDesk.status, 200);
  assert.deepEqual((await getScreen(harness, two.token)).json.checkins.desk, { name: '입구 A', action: 'IN' });
  const shortWindow = await world.run('manager', event, 'screen.content.set', {
    targets: [two.screen.id], expected: { [two.screen.id]: goodDesk.json.results[0].revision }, content: { kind: 'checkins', deskId: event.desks.in1, showSeconds: 3 },
  });
  assert.equal(shortWindow.status, 400);
});

test('HT11: a selection reports each target; "all" needs the exact live set or nothing is applied', async () => {
  const event = await world.event({});
  const [a, b, c] = [await world.screen(event, 'A'), await world.screen(event, 'B'), await world.screen(event, 'C')];
  // 사용자가 본 목록: A, B, C. 그사이 B가 바뀌고 C가 삭제됐다.
  const seen = { [a.screen.id]: a.screen.revision, [b.screen.id]: b.screen.revision, [c.screen.id]: c.screen.revision };
  assert.equal((await world.run('manager', event, 'screen.update', { id: b.screen.id, name: 'B2', expectedRevision: b.screen.revision })).status, 200);
  const removed = await world.run('manager', event, 'screen.delete', { ids: [c.screen.id], expected: { [c.screen.id]: c.screen.revision } });
  assert.deepEqual(removed.json.results, [{ id: c.screen.id, applied: true }]);
  const partial = await world.run('manager', event, 'screen.content.set', {
    targets: [a.screen.id, b.screen.id, c.screen.id], expected: seen, content: { kind: 'timetable' },
  });
  assert.equal(partial.status, 200);
  assert.deepEqual(partial.json.results.map((item) => [item.id, item.applied, item.code || null]), [
    [a.screen.id, true, null], [b.screen.id, false, 'CHANGED'], [c.screen.id, false, 'GONE'],
  ]);
  assert.equal((await getScreen(harness, a.token)).json.screen.kind, 'timetable');
  assert.equal((await getScreen(harness, b.token)).json.screen.kind, 'welcome', 'a stale target is skipped, not overwritten');
  assert.equal((await getScreen(harness, c.token)).status, 404, 'a deleted screen address stops answering');

  // 전체: 본 집합과 지금 집합이 다르면 409, 아무것도 안 바뀐다.
  const wrongSet = await world.run('manager', event, 'screen.content.set', { targets: 'all', expected: seen, content: { kind: 'attendance' } });
  assert.equal(wrongSet.status, 409);
  assert.equal(wrongSet.json.code, 'SCREENS_CHANGED');
  assert.equal((await getScreen(harness, a.token)).json.screen.kind, 'timetable');
  assert.equal((await getScreen(harness, b.token)).json.screen.kind, 'welcome');
  // 지금 목록을 다시 읽어 그대로 보내면 전체에 적용된다.
  const listed = await world.readScreens(event);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json.screens.map((item) => item.id).sort(), [a.screen.id, b.screen.id].sort(), 'a deleted screen is not listed');
  const expected = Object.fromEntries(listed.json.screens.map((item) => [item.id, item.revision]));
  const all = await world.run('manager', event, 'screen.content.set', { targets: 'all', expected, content: { kind: 'attendance' } });
  assert.equal(all.status, 200);
  assert.ok(all.json.results.every((item) => item.applied));
  assert.equal((await getScreen(harness, a.token)).json.screen.kind, 'attendance');
  assert.equal((await getScreen(harness, b.token)).json.screen.kind, 'attendance');
});

test('reissue gives a new address and cuts the old one; revoke keeps the settings; delete cuts the address', async () => {
  const event = await world.event({});
  const { screen, token } = await world.screen(event, '로비');
  const stale = await world.run('manager', event, 'screen.reissue', { id: screen.id, expectedGeneration: 5 });
  assert.equal(stale.status, 409);
  const reissued = await world.run('manager', event, 'screen.reissue', { id: screen.id, expectedGeneration: screen.generation });
  assert.equal(reissued.status, 200);
  assert.equal(reissued.json.screen.generation, 2);
  const next = reissued.json.access.token;
  assert.notEqual(next, token);
  assert.equal((await getScreen(harness, token)).status, 404, 'the old address stops');
  assert.equal((await getScreen(harness, next)).status, 200);
  const rows = await harness.database.query('SELECT generation, revoked_at FROM display_screen_tokens WHERE event_id = $1 ORDER BY generation', [event.id]);
  assert.equal(rows.rowCount, 2, 'the old row is kept for the record');
  assert.ok(rows.rows[0].revoked_at && rows.rows[1].revoked_at === null);

  const revoked = await world.run('manager', event, 'screen.revoke', { id: screen.id, expectedGeneration: 2 });
  assert.equal(revoked.status, 200);
  assert.ok(revoked.json.screen.revokedAt);
  assert.equal((await getScreen(harness, next)).status, 404);
  assert.equal((await world.run('manager', event, 'screen.revoke', { id: screen.id, expectedGeneration: 2 })).status, 409);
  assert.equal((await world.readScreens(event)).json.screens[0].name, '로비', 'the settings stay after a revoke');
  // 해제된 스크린은 다시 발급받을 수 있다.
  const again = await world.run('manager', event, 'screen.reissue', { id: screen.id, expectedGeneration: 2 });
  assert.equal(again.status, 200);
  assert.equal((await getScreen(harness, again.json.access.token)).status, 200);
  // 감사에는 처리 종류와 세대만 남고 토큰은 없다.
  const audit = (await world.workspace(event)).audit.filter((entry) => entry.type.startsWith('screen.'));
  assert.deepEqual(audit.map((entry) => entry.type).reverse(), ['screen.create', 'screen.reissue', 'screen.revoke', 'screen.reissue']);
  assert.equal(JSON.stringify(audit).includes(next), false);

  const deleted = await world.run('manager', event, 'screen.delete', { ids: [screen.id], expected: { [screen.id]: again.json.screen.revision } });
  assert.deepEqual(deleted.json.results, [{ id: screen.id, applied: true }]);
  assert.equal((await getScreen(harness, again.json.access.token)).status, 404);
  assert.equal((await harness.database.query('SELECT 1 FROM display_screen_tokens WHERE event_id = $1 AND revoked_at IS NULL', [event.id])).rowCount, 0);
});

test('a TV switches the screen feature on by itself; reissue still refuses while it is off, and delete and revoke always work', async () => {
  const event = await world.event({});
  const { screen } = await world.screen(event, '끄기 전');
  const off = await world.run('manager', event, 'event.features', { features: [] });
  assert.equal(off.status, 200);
  const features = async () => (await harness.database.query('SELECT payload FROM events WHERE id = $1', [event.id])).rows[0].payload.features;
  assert.equal((await world.run('manager', event, 'screen.reissue', { id: screen.id, expectedGeneration: 1 })).status, 409);
  assert.deepEqual(await features(), [], 'a refused command switches nothing on');
  assert.equal((await world.run('manager', event, 'screen.create', { name: '' })).status, 400);
  assert.deepEqual(await features(), [], 'neither does a rejected one');
  assert.equal((await world.run('manager', event, 'screen.create', { name: '새 화면' })).status, 201);
  assert.deepEqual(await features(), ['screen']);
  assert.equal((await world.run('manager', event, 'screen.revoke', { id: screen.id, expectedGeneration: 1 })).status, 200);
  const deleted = await world.run('manager', event, 'screen.delete', { ids: [screen.id], expected: { [screen.id]: 2 } });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.results[0].applied, true);
});

test('an ended event refuses a new address and a reissue, leaves no token row, and still lets revoke and delete through', async () => {
  const event = await world.event({});
  const { screen } = await world.screen(event, '종료 전');
  const before = (await harness.database.query('SELECT count(*)::int AS n FROM display_screen_tokens WHERE event_id = $1', [event.id])).rows[0].n;
  assert.equal((await world.run('manager', event, 'event.stage', { stage: 'ENDED' })).status, 200);
  const created = await world.run('manager', event, 'screen.create', { name: '종료 후' });
  assert.equal(created.status, 409);
  assert.match(created.json.error, /종료된 행사/u);
  const reissued = await world.run('manager', event, 'screen.reissue', { id: screen.id, expectedGeneration: screen.generation });
  assert.equal(reissued.status, 409);
  assert.match(reissued.json.error, /종료된 행사/u);
  const rows = (await harness.database.query('SELECT count(*)::int AS n, count(*) FILTER (WHERE revoked_at IS NULL)::int AS live FROM display_screen_tokens WHERE event_id = $1', [event.id])).rows[0];
  assert.equal(rows.n, before, 'a refused command leaves no token row');
  assert.equal(rows.live, 1, 'the earlier address was not cut by the refused reissue');
  assert.equal((await world.readScreens(event)).json.screens.length, 1, 'no screen row was added');
  assert.equal((await world.run('manager', event, 'screen.revoke', { id: screen.id, expectedGeneration: screen.generation })).status, 200);
  const revoked = (await world.readScreens(event)).json.screens[0];
  const deleted = await world.run('manager', event, 'screen.delete', { ids: [screen.id], expected: { [screen.id]: revoked.revision } });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.results[0].applied, true, 'delete still works on an ended event');
});

test('program content uses the display.set rules: only a published notice can be picked', async () => {
  const event = await world.event({});
  const { screen } = await world.screen(event, '무대');
  const draft = await world.run('manager', event, 'notice.save', { title: '초안 공지', body: '아직 비공개', published: false });
  assert.equal(draft.status, 201);
  const refused = await world.run('manager', event, 'screen.content.set', {
    targets: [screen.id], expected: { [screen.id]: screen.revision },
    content: { kind: 'program', display: { type: 'notice', noticeId: draft.json.notice.id } },
  });
  assert.equal(refused.status, 404, 'an unpublished notice is refused like display.set does');
  const live = await world.run('manager', event, 'notice.save', { title: '공개 공지', body: '모두 보세요', published: true });
  assert.equal(live.status, 201);
  const picked = await world.run('manager', event, 'screen.content.set', {
    targets: [screen.id], expected: { [screen.id]: screen.revision },
    content: { kind: 'program', display: { type: 'notice', noticeId: live.json.notice.id } },
  });
  assert.equal(picked.status, 200, JSON.stringify(picked.json));
  const stored = (await world.readScreens(event)).json.screens[0];
  assert.deepEqual(stored.content, { kind: 'program', display: { type: 'notice', moduleId: null, noticeId: live.json.notice.id } });
  const idle = await world.run('manager', event, 'screen.content.set', {
    targets: [screen.id], expected: { [screen.id]: picked.json.results[0].revision }, content: { kind: 'program', display: { type: 'idle' } },
  });
  assert.equal(idle.status, 400, 'idle is the rotation scene, not a program');
});

test('HT19: another event\'s screen ids and tokens never reach this event, and its manager cannot act on it', async () => {
  const a = await world.event({ name: '행사 A', grant: true });
  const b = await world.event({ name: '행사 B', grant: false, desks: false });
  await insertMembership(harness.database, world.ids.other, b.id, ['all']);
  const inA = await world.screen(a, 'A의 화면');
  const inB = await world.screen(b, 'B의 화면', undefined, 'other');
  // B의 스크린 id를 A의 명령에 넣으면 찾지 못한다(404), B 쪽 설정은 그대로다.
  for (const [command, payload] of [
    ['screen.update', { id: inB.screen.id, name: '탈취', expectedRevision: 1 }],
    ['screen.reissue', { id: inB.screen.id, expectedGeneration: 1 }],
    ['screen.revoke', { id: inB.screen.id, expectedGeneration: 1 }],
  ]) {
    const result = await world.run('manager', a, command, payload);
    assert.equal(result.status, 404, `${command} on a foreign screen id`);
  }
  const foreignSet = await world.run('manager', a, 'screen.content.set', { targets: [inB.screen.id], expected: { [inB.screen.id]: 1 }, content: { kind: 'attendance' } });
  assert.deepEqual(foreignSet.json.results, [{ id: inB.screen.id, applied: false, code: 'GONE' }]);
  const foreignDelete = await world.run('manager', a, 'screen.delete', { ids: [inB.screen.id], expected: { [inB.screen.id]: 1 } });
  assert.deepEqual(foreignDelete.json.results, [{ id: inB.screen.id, applied: false, code: 'GONE' }]);
  assert.equal((await getScreen(harness, inB.token)).json.screen.kind, 'welcome');
  assert.equal((await getScreen(harness, inB.token)).json.welcome.eventName, '행사 B');
  // A의 토큰은 A 데이터만 보인다.
  assert.equal((await getScreen(harness, inA.token)).json.welcome.eventName, '행사 A');
  // B의 매니저는 A에 쓰지 못하고, A의 목록도 읽지 못한다.
  const asOther = await world.run('other', a, 'screen.delete', { ids: [inA.screen.id], expected: { [inA.screen.id]: 1 } });
  assert.ok([403, 404].includes(asOther.status));
  assert.ok([403, 404].includes((await world.readScreens(a, 'other')).status));
  assert.equal((await getScreen(harness, inA.token)).status, 200);
  // 읽기: 멤버십이 있어야 하고 STAFF는 못 읽는다.
  assert.equal((await world.readScreens(a, 'manager')).status, 200);
  assert.equal((await world.readScreens(a, 'staff')).status, 403);
  assert.equal((await requestJson(harness.baseUrl, `/api/events/${a.id}/screens`)).status, 401);
});

test('the team activity text uses the console Korean labels, never a raw kind or name-policy code, and keeps the token out', async () => {
  const event = await world.event({});
  const made = await world.screen(event, '로비');
  const kindLabels = { follow: '행사 대형 화면과 같게', welcome: '환영·대기', rotation: '자동 순환', timetable: '타임테이블', attendance: '입장 현황', checkins: '데스크 체크인 결과' };
  let revision = made.screen.revision;
  for (const [kind, label] of Object.entries(kindLabels)) {
    const set = await world.run('manager', event, 'screen.content.set', { targets: [made.screen.id], expected: { [made.screen.id]: revision }, content: { kind, ...(kind === 'checkins' ? { deskId: event.desks.in1 } : {}) } });
    assert.equal(set.status, 200, JSON.stringify(set.json));
    revision = set.json.results[0].revision;
    const latest = (await world.workspace(event)).audit.find((row) => row.type === 'screen.content.set');
    assert.equal(latest.detail, `${label} · 1대 중 1대 적용`);
  }
  const policies = { none: '이름 표시 안 함', masked: '가린 이름', full: '전체 이름' };
  let policyRevision = 0;
  for (const [name, label] of Object.entries(policies)) {
    const saved = await world.run('manager', event, 'screen.publicFields', { name, company: name === 'full', noticeConfirmed: true, expectedRevision: policyRevision });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    policyRevision += 1;
    const latest = (await world.workspace(event)).audit.find((row) => row.type === 'screen.publicFields');
    assert.equal(latest.detail, `${label} · 소속 ${name === 'full' ? '표시' : '숨김'}`);
  }
  const summaries = (await world.workspace(event)).audit.filter((row) => row.type.startsWith('screen.')).map((row) => row.detail);
  for (const detail of summaries) {
    assert.equal(/\b(follow|welcome|rotation|timetable|attendance|checkins|program|none|masked|full)\b/.test(detail), false, `raw code in "${detail}"`);
    assert.equal(detail.includes(made.token), false, 'the token is never in the activity text');
  }
  // 구조 필드(id·행사·행위자)는 그대로다.
  const row = (await world.workspace(event)).audit.find((item) => item.type === 'screen.content.set');
  assert.equal(row.eventId, event.id);
  assert.equal(typeof row.actor, 'string');
});
