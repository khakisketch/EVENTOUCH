'use strict';

// V3.3 U5 (2026-12-02): the server contract behind 참가자 › 참가 접수 and 행사 페이지 › 신청 양식. The screens add no command:
// the policy is event.basics.save (settings permission, reviewed basics), opening intake is form.publish (draft + open,
// participants permission), closing is form.close. This file runs the payloads the web builders produce against the real API.
const { test: nodeTest } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { emptyWorkspace } = require('../server/state');
const { databaseUrl, startApiHarness, insertAccount, insertEvent, insertMembership, sessionCookie, requestJson, LEGACY_ORG } = require('./helpers/postgres-api-server.cjs');
const { readBasics, basicsSavePayload, intakePolicySavePayload, mergePolicyDraft, policyOf } = require('../apps/web/lib/event-basics-payload.ts');
const { countFormChanges, formPublishLabel } = require('../apps/web/lib/form-publish-label.ts');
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
    const payload = intakePolicySavePayload(saved, { capacity: '40', approvalRequired: true, allowReentry: false, verificationRequired: true });
    assert.equal(Object.hasOwn(payload, 'stage'), false);
    assert.equal((await f.send('event.basics.save', payload, { as: 'participants' })).status, 403, '참가 접수의 정책 저장은 settings 권한이다');
    const response = await f.send('event.basics.save', payload);
    assert.equal(response.status, 200, JSON.stringify(response.json));
    const { event, workspace } = await f.read();
    assert.equal(event.capacity, 40);
    assert.equal(workspace.approvalRequired, true);
    assert.equal(workspace.allowReentry, false);
    assert.equal(workspace.verificationRequired, true, '연락처 인증 survives a policy save');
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
    // 참가 접수 saves the policy first.
    const policy = await f.send('event.basics.save', intakePolicySavePayload(loadedByBoth, { capacity: '60', approvalRequired: true, allowReentry: true, verificationRequired: false }));
    assert.equal(policy.status, 200, JSON.stringify(policy.json));
    // 행사 설정 still holds the old baseline and saves a new name.
    const stale = await f.send('event.basics.save', basicsSavePayload({ ...loadedByBoth, name: '바뀐 행사명' }, loadedByBoth, 100));
    assert.equal(stale.status, 409);
    assert.equal(stale.json.code, 'EVENT_BASICS_CHANGED');
    assert.equal(stale.json.field, 'expectedBasics');
    assert.equal((await f.read()).event.name, '합성 접수 행사', 'nothing of the stale request applied');
    // After the re-read, the same edit succeeds and the policy saved on the other screen is intact.
    const latest = await baseline(f);
    assert.equal(latest.approvalRequired, true);
    const again = await f.send('event.basics.save', basicsSavePayload({ ...latest, name: '바뀐 행사명' }, latest, Number(latest.capacity)));
    assert.equal(again.status, 200, JSON.stringify(again.json));
    const { event, workspace } = await f.read();
    assert.equal(event.name, '바뀐 행사명'); assert.equal(event.capacity, 60); assert.equal(workspace.approvalRequired, true);
    // And the reverse order: the policy screen with an old baseline is refused the same way.
    const staleSecond = await f.send('event.basics.save', intakePolicySavePayload(latest, { capacity: '70', approvalRequired: false, allowReentry: true, verificationRequired: false }));
    assert.equal(staleSecond.status, 409); assert.equal(staleSecond.json.code, 'EVENT_BASICS_CHANGED');
  } finally { await h.close(); }
});

test('an unconfirmed policy save retried with the same command id applies once and replays the answer', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h);
    const loaded = await baseline(f);
    const payload = intakePolicySavePayload(loaded, { capacity: '25', approvalRequired: true, allowReentry: true, verificationRequired: false });
    const commandId = crypto.randomUUID();
    const first = await f.send('event.basics.save', payload, { commandId });
    assert.equal(first.status, 200, JSON.stringify(first.json));
    // Another change lands before the operator's retry (the response of the first was lost).
    const second = await f.send('event.basics.save', intakePolicySavePayload(await baseline(f), { capacity: '25', approvalRequired: false, allowReentry: true, verificationRequired: false }));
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
    const label = formPublishLabel({ stage: 'READY', registrationOpen: workspace.registrationOpen, hasChanges: changesBefore > 0 });
    assert.equal(label.label, '양식 게시·접수 열기');
    // participants permission opens intake; the screen sends the reviewed versions and no consent text.
    const publish = await f.send('form.publish', { expectedFormVersion: workspace.formVersion, expectedConsentVersion: workspace.consentVersion, expectedConsentText: workspace.consentText }, { as: 'participants' });
    assert.equal(publish.status, 200, JSON.stringify(publish.json));
    ({ workspace } = await f.read());
    assert.equal(workspace.registrationOpen, true, 'publishing opened intake');
    assert.ok(workspace.publishedVersion > before.version, 'the published version moved up');
    assert.equal(workspace.publishedVersion, workspace.formVersion);
    assert.ok(workspace.publishedFields.some((field) => field.id === 'field-meal'), 'the draft field is public now');
    assert.equal(countFormChanges(asList(workspace.fields), asList(workspace.publishedFields)), 0, 'nothing is left to publish');
    assert.equal(formPublishLabel({ stage: 'READY', registrationOpen: true, hasChanges: false }).label, '양식 다시 게시');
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
    assert.equal((await f.read()).workspace.registrationOpen, true, '양식 게시·접수 열기 opens a closed intake');
    assert.equal(formPublishLabel({ stage: 'READY', registrationOpen: false, hasChanges: false }).label, '양식 게시·접수 열기');
    assert.equal((await f.send('form.close', {}, { as: 'settings' })).status, 403, 'closing is a participants write too');
  } finally { await h.close(); }
});

test('ENDED: publishing is refused (the label says so), closing intake works, and then the event archives', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h, { stage: 'ENDED', workspace: { registrationOpen: true, publishedVersion: 1, formVersion: 1 } });
    const { workspace } = await f.read();
    const lock = formPublishLabel({ stage: 'ENDED', registrationOpen: true, hasChanges: true });
    assert.equal(lock.disabled, true);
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

test('stale policy draft: an untouched field another screen changed is not reverted (three-way merge), without a 409', async () => {
  const h = await startApiHarness();
  try {
    const f = await fixture(h, { workspace: { verificationRequired: false } });
    const base = await baseline(f);
    // The operator opens 참가 접수 and edits only the capacity.
    const draft = { ...policyOf(base), capacity: '80' };
    // Meanwhile another screen turns 연락처 인증 on.
    const other = await f.send('event.basics.save', intakePolicySavePayload(base, { ...policyOf(base), verificationRequired: true }));
    assert.equal(other.status, 200, JSON.stringify(other.json));
    const latest = await baseline(f);
    assert.equal(latest.verificationRequired, true);
    // Without the merge the stale draft would send verificationRequired=false against the latest baseline and revert it silently.
    const naive = intakePolicySavePayload(latest, draft);
    assert.equal(naive.verificationRequired, false, 'this is the revert the merge prevents');
    const { merged, conflicts, changedElsewhere } = mergePolicyDraft(policyOf(base), draft, policyOf(latest));
    assert.deepEqual(conflicts, []);
    assert.deepEqual(changedElsewhere, ['verificationRequired']);
    const saved = await f.send('event.basics.save', intakePolicySavePayload(latest, merged));
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    const { event, workspace } = await f.read();
    assert.equal(event.capacity, 80, 'the operator\'s own change is saved');
    assert.equal(workspace.verificationRequired, true, '인증 stays on');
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
