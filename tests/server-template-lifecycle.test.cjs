'use strict';
// Real command transactions, old workspace rows, and scheduled snapshots.
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const h = require('./helpers/postgres-api-server.cjs');
const { BASIC_TEMPLATES, withBasicTemplates } = require('../apps/web/lib/basic-templates.cjs');
const test = h.databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);
const suffix = crypto.randomUUID();
const eventId = `template-event-${suffix}`;
const actorId = `template-manager-${suffix}`;
const readerId = `template-reader-${suffix}`;
let api, cookie, readerCookie;
const run = (command, payload, id = `template-${crypto.randomUUID()}`, auth = cookie, event = eventId) =>
  h.requestJson(api.baseUrl, `/api/events/${event}/commands`, { cookie: auth, method: 'POST', body: { commandId: id, command, payload } });
const workspace = async () => (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload;
const create = async () => {
  const result = await run('template.save', { name: '합성 안내', channel: 'ALIMTALK', body: '행사 안내입니다.', solapiTemplateId: 'SYNTHETIC_APPROVED_ID' });
  assert.equal(result.status, 200, JSON.stringify(result.json)); return result.json.template;
};
before(async () => {
  if (!h.databaseUrl) return;
  api = await h.startApiHarness();
  for (const id of [actorId, readerId]) await h.insertAccount(api.database, { orgId: h.LEGACY_ORG, id, role: 'MANAGER', name: '합성 운영자', email: `${id}@example.test` });
  await h.insertEvent(api.database, { orgId: h.LEGACY_ORG, id: eventId, slug: eventId,
    payload: { id: eventId, slug: eventId, name: '합성 템플릿 행사', stage: 'LIVE', features: [] },
    workspace: { participants: [{ id: 'synthetic-person', name: '합성 참가자', phone: '01000000000', status: 'APPROVED', paymentStatus: 'FREE' }], templates: [], messages: [] } });
  await h.insertMembership(api.database, actorId, eventId, ['messages']);
  await h.insertMembership(api.database, readerId, eventId, []);
  cookie = await h.sessionCookie(api, actorId); readerCookie = await h.sessionCookie(api, readerId);
});
after(async () => { if (api) await api.close(); });

test('legacy templates without lifecycle fields remain active and can be restored after archive', async () => {
  const legacy = { id: 'legacy-template', name: '이전 문자', body: '이전 문구' };
  await api.database.query("UPDATE event_workspaces SET payload=jsonb_set(payload,'{templates}',(payload->'templates') || $2::jsonb) WHERE event_id=$1", [eventId, JSON.stringify([legacy])]);
  const archived = await run('template.archive', { id: legacy.id, archived: true, expectedVersion: 0 });
  assert.equal(archived.status, 200, JSON.stringify(archived.json));
  assert.equal(archived.json.template.archived, true); assert.equal(archived.json.template.version, 1);
  const restored = await run('template.archive', { id: legacy.id, archived: false, expectedVersion: 1 });
  assert.equal(restored.status, 200); assert.equal(restored.json.template.body, legacy.body);
  assert.equal(restored.json.template.archived, false); assert.equal(restored.json.template.version, 2);
});
test('archive requires messages permission, valid version and a template in this event', async () => {
  const template = await create();
  const payload = { id: template.id, archived: true, expectedVersion: template.version };
  assert.equal((await run('template.archive', payload, undefined, readerCookie)).status, 403);
  assert.equal((await run('template.archive', { ...payload, id: 'other-event-template' })).status, 404);
  for (const patch of [{ archived: 'true' }, { expectedVersion: -1 }, { expectedVersion: '1' }]) {
    assert.equal((await run('template.archive', { ...payload, ...patch })).status, 400);
  }
  assert.equal((await workspace()).templates.find(t => t.id === template.id).archived, false);
});
test('a concurrent content edit invalidates the previous archive confirmation', async () => {
  const template = await create();
  const edited = await run('template.save', { ...template, body: '다른 운영자가 수정한 문구' });
  assert.equal(edited.status, 200); assert.equal(edited.json.template.version, template.version + 1);
  const stale = await run('template.archive', { id: template.id, archived: true, expectedVersion: template.version });
  assert.equal(stale.status, 409);
  const staleEdit = await run('template.save', { ...template, body: '덮어쓰면 안 되는 오래된 수정', expectedVersion: template.version });
  assert.equal(staleEdit.status, 409);
  const stored = (await workspace()).templates.find(t => t.id === template.id);
  assert.equal(stored.body, edited.json.template.body); assert.equal(stored.archived, false);
});
test('same archive receipt replays after permission change without changing the version twice', async () => {
  const template = await create(); const id = `receipt-${crypto.randomUUID()}`;
  const payload = { id: template.id, archived: true, expectedVersion: template.version };
  const first = await run('template.archive', payload, id); assert.equal(first.status, 200);
  await api.database.query("UPDATE memberships SET write_permissions='[]'::jsonb WHERE account_id=$1 AND event_id=$2", [actorId, eventId]);
  try {
    const replay = await run('template.archive', payload, id);
    assert.equal(replay.status, 200); assert.deepEqual(replay.json, first.json);
    assert.equal((await workspace()).templates.find(t => t.id === template.id).version, template.version + 1);
    assert.equal((await run('template.archive', { ...payload, archived: false, expectedVersion: template.version + 1 })).status, 403);
    assert.equal((await run('template.archive', payload, id, readerCookie)).status, 409, 'a different actor cannot reuse the receipt');
  } finally { await api.database.query("UPDATE memberships SET write_permissions='[\"messages\"]'::jsonb WHERE account_id=$1 AND event_id=$2", [actorId, eventId]); }
});
test('archiving blocks new use and editing while preserving a registered simulated reservation', async () => {
  const template = await create();
  const message = (await run('message.create', { ids: ['synthetic-person'], title: '합성 예약', channel: 'ALIMTALK', body: template.body, templateId: template.id, simulate: true, scheduled: new Date(Date.now() + 3600000).toISOString() })).json.message;
  assert.ok(message && message.status === 'SCHEDULED');
  assert.equal((await run('template.archive', { id: template.id, archived: true, expectedVersion: template.version })).status, 200);
  assert.equal((await run('template.save', { ...template, body: '보관 중 수정' })).status, 409);
  assert.equal((await run('message.create', { ids: ['synthetic-person'], title: '차단할 새 요청', channel: 'SMS', body: '문구', templateId: template.id, simulate: true })).status, 409);
  const stored = (await workspace()).messages.find(m => m.id === message.id);
  assert.deepEqual(stored, message);
  await api.database.query("UPDATE event_workspaces SET payload=jsonb_set(payload,'{messages}',(SELECT jsonb_agg(CASE WHEN m->>'id'=$2 THEN jsonb_set(m,'{scheduled}',to_jsonb($3::text)) ELSE m END) FROM jsonb_array_elements(payload->'messages') m)) WHERE event_id=$1", [eventId, message.id, new Date(Date.now() - 1000).toISOString()]);
  const executed = await run('message.retry', { id: message.id });
  assert.equal(executed.status, 200, JSON.stringify(executed.json));
  assert.equal(executed.json.message.status, 'SIMULATED'); assert.equal(executed.json.message.solapiTemplateId, template.solapiTemplateId);
  assert.equal(executed.json.message.body, template.body);
});
test('a basic message is stored only once it is changed, and turns off and on like any template (2026-12-25)', async () => {
  const stored = async id => (await workspace()).templates.find(t => t.id === id);
  assert.equal(await stored('basic-thanks'), undefined, 'nothing is seeded into the event');
  assert.equal((await run('template.archive', { id: 'basic-thanks', archived: true, expectedVersion: 1 })).status, 409, 'its version is 0 until the first change');
  const off = await run('template.archive', { id: 'basic-thanks', archived: true, expectedVersion: 0 });
  assert.equal(off.status, 200, JSON.stringify(off.json));
  const basic = BASIC_TEMPLATES.find(item => item.id === 'basic-thanks');
  assert.deepEqual([(await stored('basic-thanks')).archived, (await stored('basic-thanks')).version, (await stored('basic-thanks')).body], [true, 1, basic.body]);
  const use = { ids: ['synthetic-person'], title: '합성 감사', channel: 'SMS', body: basic.body, templateId: 'basic-thanks', simulate: true };
  assert.equal((await run('message.create', use)).status, 409, 'an off message is not usable');
  assert.equal((await run('template.archive', { id: 'basic-thanks', archived: false, expectedVersion: 1 })).status, 200);
  const edited = await run('template.save', { id: 'basic-entry', name: '입장 안내', channel: 'SMS', body: '우리 행사 입장 문구', expectedVersion: 0 });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  assert.deepEqual([edited.json.template.version, (await stored('basic-entry')).body], [1, '우리 행사 입장 문구']);
  assert.equal((await run('template.save', { id: 'basic-entry', name: '입장 안내', channel: 'SMS', body: '늦은 수정', expectedVersion: 0 })).status, 409);
  assert.equal((await workspace()).templates.filter(t => t.id === 'basic-entry').length, 1);
});
test('deleting takes a template out of the list for good, and only with permission, the seen version and once (2026-12-28)', async () => {
  const template = await create(); const id = `receipt-${crypto.randomUUID()}`;
  const payload = { id: template.id, expectedVersion: template.version };
  const kept = async () => (await workspace()).templates.find(item => item.id === template.id);
  assert.equal((await run('template.delete', payload, undefined, readerCookie)).status, 403);
  assert.equal((await run('template.delete', { ...payload, id: 'other-event-template' })).status, 404);
  for (const expectedVersion of [undefined, -1, '1']) assert.equal((await run('template.delete', { ...payload, expectedVersion })).status, 400);
  assert.equal((await run('template.delete', { ...payload, expectedVersion: template.version + 1 })).status, 409, 'someone changed it meanwhile');
  assert.equal((await kept()).deleted, undefined, 'a refused delete changes nothing');
  const first = await run('template.delete', payload, id);
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.deepEqual(first.json.template, { id: template.id, deleted: true, version: template.version + 1 }, 'the answer carries no wording');
  assert.deepEqual((await run('template.delete', payload, id)).json, first.json, 'the same request answers the same');
  assert.deepEqual([(await kept()).archived, (await kept()).version], [true, template.version + 1]);
  assert.ok(!withBasicTemplates((await workspace()).templates).some(item => item.id === template.id), 'it is not listed any more');
  const now = { id: template.id, expectedVersion: template.version + 1 };
  const use = { ids: ['synthetic-person'], title: '지운 문구', channel: 'ALIMTALK', body: template.body, templateId: template.id, simulate: true };
  const { version, ...wording } = template;
  for (const [command, input] of [['template.delete', now], ['template.archive', { ...now, archived: false }], ['template.save', { ...wording, ...now }], ['message.create', use]]) {
    const refused = await run(command, input);
    assert.equal(refused.status, 409, `${command}: ${JSON.stringify(refused.json)}`);
    assert.match(refused.json.error, /지운 템플릿/, command);
  }
});
test('deleting a template leaves a booked message as it was, and it still goes out (2026-12-28)', async () => {
  const template = await create();
  const message = (await run('message.create', { ids: ['synthetic-person'], title: '합성 예약', channel: 'ALIMTALK', body: template.body, templateId: template.id, simulate: true, scheduled: new Date(Date.now() + 3600000).toISOString() })).json.message;
  assert.equal((await run('template.delete', { id: template.id, expectedVersion: template.version })).status, 200);
  assert.deepEqual((await workspace()).messages.find(item => item.id === message.id), message);
  await api.database.query("UPDATE event_workspaces SET payload=jsonb_set(payload,'{messages}',(SELECT jsonb_agg(CASE WHEN m->>'id'=$2 THEN jsonb_set(m,'{scheduled}',to_jsonb($3::text)) ELSE m END) FROM jsonb_array_elements(payload->'messages') m)) WHERE event_id=$1", [eventId, message.id, new Date(Date.now() - 1000).toISOString()]);
  const executed = await run('message.retry', { id: message.id });
  assert.equal(executed.status, 200, JSON.stringify(executed.json));
  assert.deepEqual([executed.json.message.status, executed.json.message.body, executed.json.message.solapiTemplateId], ['SIMULATED', template.body, template.solapiTemplateId]);
});
test('a deleted basic message does not come back into the list (2026-12-28)', async () => {
  const names = async () => withBasicTemplates((await workspace()).templates).map(item => item.id);
  assert.ok((await names()).includes('basic-winner'));
  const removed = await run('template.delete', { id: 'basic-winner', expectedVersion: 0 });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.ok(!(await names()).includes('basic-winner'));
  assert.ok((await names()).includes('basic-change'), 'the others stay');
  assert.equal((await run('template.save', { id: 'basic-winner', name: '당첨 안내', channel: 'SMS', body: '다시 저장' })).status, 409);
});
nodeTest('every event lists its own templates first, then the five basic ones, each once', () => {
  const ids = BASIC_TEMPLATES.map(item => item.id);
  assert.deepEqual(withBasicTemplates(undefined).map(item => item.id), ids);
  const changed = { id: 'basic-entry', name: '입장 안내', body: '바꾼 문구', version: 2, archived: true };
  const rows = withBasicTemplates([changed, { id: 'own', name: '우리 문구' }]);
  assert.deepEqual(rows.map(item => item.id), ['own', ...ids]);
  assert.equal(rows.find(item => item.id === 'basic-entry'), changed, 'the changed version replaces the basic text');
  assert.ok(rows.filter(item => item.id !== 'own' && item !== changed).every(item => item.version === 0 && item.archived === false && item.body));
});
test('wording Kakao approved in one event is usable in the organization\'s other events, with its buttons and without a new review', async () => {
  const body = '승인된 행사 안내입니다.';
  const buttons = [{ name: '참여 플랫폼', target: 'HOME' }];
  const template = (id, status, extra = {}) => ({ id: `${id}-${suffix}`, name: id, channel: 'ALIMTALK', body, buttons, category: '004001', version: 4, archived: false,
    solapiTemplateId: status === 'APPROVED' ? `KA01TP-${id}-${suffix}` : null, review: { status, supplierName: id, supplierTemplateId: `KA01TP-${id}-${suffix}` }, ...extra });
  const add = (orgId, id, templates) => h.insertEvent(api.database, { orgId, id: `${id}-${suffix}`, slug: `${id}-${suffix}`,
    payload: { id: `${id}-${suffix}`, slug: `${id}-${suffix}`, name: id, stage: 'LIVE', features: [] }, workspace: { participants: [], templates, messages: [] } });
  const otherOrg = `org-other-${suffix}`;
  await api.database.query('INSERT INTO organizations (id, name) VALUES ($1, $1)', [otherOrg]);
  await add(h.LEGACY_ORG, 'source', [template('shared', 'APPROVED'), template('off-there', 'APPROVED', { archived: true }), template('waiting', 'INSPECTING'),
    { ...template('typed-id', 'APPROVED'), review: null }]);
  await add(otherOrg, 'foreign', [template('foreign', 'APPROVED')]);
  const listed = async () => {
    const response = await h.requestJson(api.baseUrl, `/api/events/${eventId}/bootstrap?messageRecipientReview=1`, { cookie });
    assert.equal(response.status, 200, JSON.stringify(response.json));
    return response.json.state.workspaces[eventId].templates.filter(item => item.id.endsWith(suffix));
  };
  const rows = await listed();
  assert.deepEqual(rows.map(item => item.name), ['shared', 'off-there'], 'only approved wording of the same organization');
  assert.ok(rows.every(item => item.version === 0 && item.archived === false), 'on or off is each event\'s own choice');
  assert.deepEqual(rows[0].buttons, buttons);
  const id = `shared-${suffix}`;
  const own = async () => (await workspace()).templates.filter(item => item.id === id);
  assert.equal((await own()).length, 0, 'listing stores nothing');
  assert.equal((await run('template.save', { ...rows[0], body: '바꾼 문구', expectedVersion: 0 })).status, 409, 'approved wording stays fixed');
  assert.equal((await own()).length, 0, 'a refused change stores nothing');
  const use = { ids: ['synthetic-person'], title: '합성 알림톡', channel: 'ALIMTALK', body, templateId: id, simulate: true };
  const sent = await run('message.create', use);
  assert.equal(sent.status, 201, JSON.stringify(sent.json));
  assert.deepEqual([sent.json.message.solapiTemplateId, sent.json.message.buttons], [`KA01TP-shared-${suffix}`, buttons]);
  assert.equal((await own()).length, 1);
  assert.equal((await run('template.archive', { id, archived: true, expectedVersion: 0 })).status, 200);
  assert.deepEqual((await listed()).filter(item => item.id === id).map(item => item.archived), [true], 'listed once, as this event keeps it');
  const source = (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [`source-${suffix}`])).rows[0].payload.templates;
  assert.deepEqual([source[0].archived, source[0].version], [false, 4], 'the event it came from is untouched');
  for (const name of ['foreign', 'waiting', 'typed-id']) {
    assert.equal((await run('template.archive', { id: `${name}-${suffix}`, archived: true, expectedVersion: 0 })).status, 404, name);
  }
  // 「삭제」 is each event's own choice too: gone here, still offered elsewhere, also when the event it came from deletes it.
  const removed = await run('template.delete', { id, expectedVersion: 1 });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.equal((await run('template.delete', { id: `off-there-${suffix}`, expectedVersion: 0 })).status, 200, 'one this event never stored');
  assert.deepEqual(await listed().then(items => items.filter(item => item.deleted !== true)), [], 'neither comes back');
  const { approvedElsewhere } = require('../server/approved-templates');
  const others = async () => (await approvedElsewhere(api.database, `third-${suffix}`, [])).map(item => item.name).sort();
  await add(h.LEGACY_ORG, 'third', []);
  assert.deepEqual(await others(), ['off-there', 'shared']);
  await api.database.query("UPDATE event_workspaces SET payload=jsonb_set(payload,'{templates,0}',(payload->'templates'->0) || '{\"deleted\":true,\"archived\":true}'::jsonb) WHERE event_id=$1", [`source-${suffix}`]);
  assert.deepEqual(await others(), ['off-there', 'shared']);
});
test('archived events reject template lifecycle changes', async () => {
  const template = await create();
  await api.database.query("UPDATE events SET payload=jsonb_set(payload,'{stage}','\"ARCHIVED\"'::jsonb) WHERE id=$1", [eventId]);
  try { assert.equal((await run('template.archive', { id: template.id, archived: true, expectedVersion: template.version })).status, 409); }
  finally { await api.database.query("UPDATE events SET payload=jsonb_set(payload,'{stage}','\"LIVE\"'::jsonb) WHERE id=$1", [eventId]); }
});
