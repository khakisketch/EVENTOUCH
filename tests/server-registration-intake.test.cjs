'use strict';

// 양식 설정의 「신청 받기」가 기대는 서버 약속. 화면에 새 명령은 없다: 받는 방식은 event.basics.save(settings 권한, 본 값과 견준다),
// 신청 열기는 form.publish(양식을 올리며 함께 연다, participants 권한), 그만 받기는 form.close. 화면이 실제로 만드는 명령을 진짜 API에 보낸다.
const { test: nodeTest } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { emptyWorkspace } = require('../server/state');
const { databaseUrl, startApiHarness, insertAccount, insertEvent, insertMembership, sessionCookie, requestJson, LEGACY_ORG } = require('./helpers/postgres-api-server.cjs');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const { readBasics, basicsSavePayload } = require('../apps/web/lib/event-basics-payload.ts');
const { countFormChanges } = require('../apps/web/lib/form-publish-label.ts');
const form = loadWebModule(`${EVENT}/form/form-model.ts`);
const gates = loadWebModule(`${EVENT}/operations/gate-model.ts`);
const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL database' }, fn);

const date = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

async function fixture(h, { stage = 'READY', workspace = {}, features = [] } = {}) {
  const id = `intake-${crypto.randomUUID()}`;
  const accounts = { all: `all-${crypto.randomUUID()}`, participants: `parts-${crypto.randomUUID()}`, settings: `settings-${crypto.randomUUID()}` };
  for (const account of Object.values(accounts)) {
    await insertAccount(h.database, { id: account, role: 'MANAGER', name: '합성 운영자', email: `${account}@example.test`, orgId: LEGACY_ORG });
  }
  const w = { ...emptyWorkspace(), ...workspace };
  const event = { id, slug: id, name: '합성 접수 행사', clientId: '', date: date(30), start: '09:00', end: '17:00', capacity: 100, format: '', stage, features };
  await insertEvent(h.database, { id, slug: id, orgId: LEGACY_ORG, payload: event, workspace: w });
  await insertMembership(h.database, accounts.all, id, ['all']);
  await insertMembership(h.database, accounts.participants, id, ['participants']);
  await insertMembership(h.database, accounts.settings, id, ['settings']);
  const cookies = {};
  for (const [key, account] of Object.entries(accounts)) cookies[key] = await sessionCookie(h, account);
  const send = (command, payload, { commandId = crypto.randomUUID(), as = 'all' } = {}) =>
    requestJson(h.baseUrl, `/api/events/${id}/commands`, { method: 'POST', cookie: cookies[as], body: { commandId, command, payload } });
  const read = async () => {
    const result = await h.database.query('SELECT e.payload AS event, w.payload AS workspace FROM events e JOIN event_workspaces w ON w.event_id = e.id WHERE e.id = $1', [id]);
    return result.rows[0];
  };
  return { id, send, read, cookies };
}

// The same values the web reads from a bootstrap response: the event row plus the workspace flags.
const baseline = async (f) => { const { event, workspace } = await f.read(); return readBasics(event, workspace); };
const intake = async (f) => { const { event, workspace } = await f.read(); return form.intakeOf(event, workspace); };
/** 받는 방식 하나를 바꿀 때 창이 보내는 event.basics.save. */
const policySave = (now, patch) => { const [call] = form.ruleCalls(now, { ...form.ruleOf(now), ...patch }); assert.equal(call.command, 'event.basics.save'); return call.payload; };

test('a new event starts with automatic confirmation, and the web reader agrees', () => {
  assert.equal(emptyWorkspace().approvalRequired, false);
  assert.equal(readBasics({}, emptyWorkspace()).approvalRequired, false);
});

test('policy save: only the policy changes, no stage key, verification kept; settings permission only', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h, { workspace: { verificationRequired: true, price: 0 } });
    const saved = await baseline(f);
    assert.equal(saved.verificationRequired, true);
    const payload = policySave(await intake(f), { capacity: 40, approvalRequired: true });
    assert.equal(Object.hasOwn(payload, 'stage'), false);
    assert.equal((await f.send('event.basics.save', payload, { as: 'participants' })).status, 403, '참가 접수의 정책 저장은 settings 권한이다');
    const response = await f.send('event.basics.save', payload);
    assert.equal(response.status, 200, JSON.stringify(response.json));
    const { event, workspace } = await f.read();
    assert.equal(event.capacity, 40);
    assert.equal(workspace.approvalRequired, true);
    assert.equal(workspace.verificationRequired, true, '연락처 인증 survives a policy save');
    // 재입장은 출입구 설정의 스위치가 같은 명령으로 그것만 바꾼다.
    const reentry = await f.send('event.basics.save', gates.reentryCall(gates.gateFactsOf(event, workspace), false).payload);
    assert.equal(reentry.status, 200, JSON.stringify(reentry.json));
    const after = (await f.read()).workspace;
    assert.deepEqual([after.allowReentry, after.approvalRequired, after.verificationRequired], [false, true, true]);
    for (const key of ['name', 'slug', 'date', 'start', 'end', 'clientId']) assert.equal(event[key] ?? '', saved[key], `${key} unchanged (the server stores an empty client as null)`);
    assert.equal(event.stage, 'READY', 'a policy save never moves the stage');
    assert.equal(workspace.registrationOpen, false, 'nor opens intake');
    // The roster is not touched: a policy change does not change existing applications.
    assert.deepEqual(workspace.participants, []);
  } finally { await h.close(); }
});

test('two screens: a stale baseline gets 409 EVENT_BASICS_CHANGED, the latest read saves cleanly and keeps the other screen\'s policy', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h);
    const loadedByBoth = await baseline(f);
    // 양식 설정이 받는 방식을 먼저 저장한다.
    const policy = await f.send('event.basics.save', policySave(await intake(f), { capacity: 60, approvalRequired: true }));
    assert.equal(policy.status, 200, JSON.stringify(policy.json));
    // 행사 설정 still holds the old baseline and saves a new name.
    const stale = await f.send('event.basics.save', basicsSavePayload({ ...loadedByBoth, name: '바뀐 행사명' }, loadedByBoth, 100));
    assert.equal(stale.status, 409);
    assert.equal(stale.json.code, 'EVENT_BASICS_CHANGED');
    assert.equal(stale.json.field, 'expectedBasics');
    assert.equal((await f.read()).event.name, '합성 접수 행사', 'nothing of the stale request applied');
    // After the re-read, the same edit succeeds and the policy saved on the other screen is intact.
    const latest = await baseline(f);
    const heldByForm = await intake(f);
    assert.equal(latest.approvalRequired, true);
    const again = await f.send('event.basics.save', basicsSavePayload({ ...latest, name: '바뀐 행사명' }, latest, Number(latest.capacity)));
    assert.equal(again.status, 200, JSON.stringify(again.json));
    const { event, workspace } = await f.read();
    assert.equal(event.name, '바뀐 행사명'); assert.equal(event.capacity, 60); assert.equal(workspace.approvalRequired, true);
    // And the reverse order: the policy screen with an old baseline is refused the same way.
    const staleSecond = await f.send('event.basics.save', policySave(heldByForm, { capacity: 70, approvalRequired: false }));
    assert.equal(staleSecond.status, 409); assert.equal(staleSecond.json.code, 'EVENT_BASICS_CHANGED');
  } finally { await h.close(); }
});

test('an unconfirmed policy save retried with the same command id applies once and replays the answer', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h);
    const payload = policySave(await intake(f), { capacity: 25, approvalRequired: true });
    const commandId = crypto.randomUUID();
    const first = await f.send('event.basics.save', payload, { commandId });
    assert.equal(first.status, 200, JSON.stringify(first.json));
    // Another change lands before the operator's retry (the response of the first was lost).
    const second = await f.send('event.basics.save', policySave(await intake(f), { approvalRequired: false }));
    assert.equal(second.status, 200, JSON.stringify(second.json));
    assert.equal((await f.read()).workspace.approvalRequired, false);
    const replay = await f.send('event.basics.save', payload, { commandId });
    assert.equal(replay.status, 200, 'receipt replay precedes the changed baseline');
    assert.deepEqual(replay.json, first.json, 'the very same answer, so the web can prove it');
    assert.equal((await f.read()).workspace.approvalRequired, false, 'the retry did not apply the policy a second time');
    const receipt = await requestJson(h.baseUrl, `/api/events/${f.id}/command-receipts/${commandId}`, { cookie: f.cookies.all });
    assert.equal(receipt.status, 200); assert.equal(receipt.json.status, 'APPLIED'); assert.equal(receipt.json.command, 'event.basics.save');
  } finally { await h.close(); }
});

test('opening intake with an unpublished draft publishes the draft with it and counts the change', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h, { stage: 'READY' });
    let { workspace } = await f.read();
    assert.equal(workspace.registrationOpen, false);
    const before = { version: workspace.publishedVersion, formVersion: workspace.formVersion };
    const add = await f.send('field.save', { id: 'field-meal', label: '식사 선택', type: 'select', required: false, options: ['일반', '채식'], expectedFormVersion: workspace.formVersion });
    assert.equal(add.status, 200, JSON.stringify(add.json));
    ({ workspace } = await f.read());
    assert.ok(workspace.formVersion > before.formVersion, 'the draft moved ahead of the published form');
    const asList = (fields) => (fields || []).map((field) => ({ id: field.id, label: field.label, type: field.type, required: field.required === true, options: field.options || [] }));
    const changesBefore = countFormChanges(asList(workspace.fields), asList(workspace.publishedFields));
    assert.ok(changesBefore >= 1, '「게시본과 다른 변경 n건」 is at least the added field');
    // participants permission opens intake; the screen sends the reviewed versions and no consent text.
    const publish = await f.send('form.publish', { expectedFormVersion: workspace.formVersion, expectedConsentVersion: workspace.consentVersion, expectedConsentText: workspace.consentText }, { as: 'participants' });
    assert.equal(publish.status, 200, JSON.stringify(publish.json));
    ({ workspace } = await f.read());
    assert.equal(workspace.registrationOpen, true, 'publishing opened intake');
    assert.ok(workspace.publishedVersion > before.version, 'the published version moved up');
    assert.equal(workspace.publishedVersion, workspace.formVersion);
    assert.ok(workspace.publishedFields.some((field) => field.id === 'field-meal'), 'the draft field is public now');
    assert.equal(countFormChanges(asList(workspace.fields), asList(workspace.publishedFields)), 0, 'nothing is left to publish');
    assert.equal((await intake(f)).behind, false, '화면도 밀린 항목이 없다고 읽는다');
    // A stale review of the draft is refused and nothing changes (the screen then re-reads).
    const stale = await f.send('form.publish', { expectedFormVersion: workspace.formVersion - 1, expectedConsentVersion: workspace.consentVersion, expectedConsentText: workspace.consentText });
    assert.equal(stale.status, 409); assert.equal(stale.json.field, 'expectedFormVersion');
    assert.equal((await f.send('form.publish', { expectedFormVersion: workspace.formVersion, expectedConsentVersion: workspace.consentVersion, expectedConsentText: workspace.consentText }, { as: 'settings' })).status, 403, '접수 열기는 participants 권한이다');
  } finally { await h.close(); }
});

test('publishing the form while intake is closed opens it again, and form.close shuts it', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h, { stage: 'READY', workspace: { registrationOpen: true, publishedVersion: 1, formVersion: 1, publishedFields: emptyWorkspace().fields } });
    assert.equal((await f.send('form.close', {}, { as: 'participants' })).status, 200);
    assert.equal((await f.read()).workspace.registrationOpen, false);
    const { workspace } = await f.read();
    const publish = await f.send('form.publish', { expectedFormVersion: workspace.formVersion, expectedConsentVersion: workspace.consentVersion, expectedConsentText: workspace.consentText }, { as: 'participants' });
    assert.equal(publish.status, 200, JSON.stringify(publish.json));
    assert.equal((await f.read()).workspace.registrationOpen, true, 'form.publish opens a closed intake');
    assert.equal((await f.send('form.close', {}, { as: 'settings' })).status, 403, 'closing is a participants write too');
  } finally { await h.close(); }
});

test('ENDED: publishing is refused (the screen says so before asking), closing intake works, and then the event archives', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h, { stage: 'ENDED', workspace: { registrationOpen: true, publishedVersion: 1, formVersion: 1 } });
    const { workspace } = await f.read();
    assert.match(form.closedForGood((await intake(f)).stage), /끝난 행사라서 신청을 받을 수 없습니다/);
    const publish = await f.send('form.publish', { expectedFormVersion: workspace.formVersion, expectedConsentVersion: workspace.consentVersion, expectedConsentText: workspace.consentText });
    assert.equal(publish.status, 409, 'the server refuses what the screen disables');
    assert.equal((await f.read()).workspace.registrationOpen, true, 'a refused publish changed nothing');
    const early = await f.send('event.stage', { stage: 'ARCHIVED' });
    assert.equal(early.status, 409, 'an open intake blocks the archive');
    assert.equal((await f.send('form.close', {})).status, 200, 'closing stays available from ENDED');
    const archived = await f.send('event.stage', { stage: 'ARCHIVED' });
    assert.equal(archived.status, 200, JSON.stringify(archived.json));
    assert.equal((await f.read()).event.stage, 'ARCHIVED');
    assert.equal((await f.send('form.publish', {})).status, 409, 'archived is read-only');
    assert.equal((await f.send('form.close', {})).status, 409);
  } finally { await h.close(); }
});

test('창을 열어 둔 사이 다른 곳에서 바뀐 받는 방식은 되돌리지 않는다: 바뀐 값에 내 답만 얹어 다시 확인받고 연다', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h, { workspace: { verificationRequired: false } });
    const opened = await intake(f);
    const before = form.ruleOf(opened);
    const mine = { ...before, capacity: 80 };
    // 그사이 다른 화면이 연락처 인증을 켠다.
    const other = await f.send('event.basics.save', policySave(opened, { verificationRequired: true }));
    assert.equal(other.status, 200, JSON.stringify(other.json));
    const latest = await intake(f);
    assert.equal(form.openCalls(latest, mine)[0].payload.verificationRequired, false, '합치지 않으면 이렇게 말없이 되돌린다');
    const moved = form.movedRule(before, mine, form.ruleOf(latest));
    assert.deepEqual([moved.capacity, moved.verificationRequired], [80, true]);
    for (const call of form.openCalls(latest, moved)) {
      const response = await f.send(call.command, call.payload);
      assert.equal(response.status, 200, `${call.command} ${JSON.stringify(response.json)}`);
    }
    const { event, workspace } = await f.read();
    assert.equal(event.capacity, 80, '내가 고친 답은 저장된다');
    assert.equal(workspace.verificationRequired, true, '인증은 켜진 채다');
    assert.equal(workspace.registrationOpen, true);
  } finally { await h.close(); }
});

test('contact.save is a settings write: a settings-only operator can save the 문의처, a participants-only one cannot', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h);
    const denied = await f.send('contact.save', { participantContact: '02-123-4567' }, { as: 'participants' });
    assert.equal(denied.status, 403, 'the screen therefore gates the 문의처 on settings, not on the intake permission');
    const saved = await f.send('contact.save', { participantContact: '02-123-4567' }, { as: 'settings' });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    assert.equal((await f.read()).workspace.participantContact, '02-123-4567');
    // The opposite split on the same event: this settings-only operator cannot open or close intake.
    assert.equal((await f.send('form.close', {}, { as: 'settings' })).status, 403);
  } finally { await h.close(); }
});
