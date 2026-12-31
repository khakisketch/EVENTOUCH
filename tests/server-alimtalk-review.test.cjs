'use strict';
// Kakao review of a template written in the product, against a local stand-in for Solapi. Nothing leaves the machine.
const { test: nodeTest, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const h = require('./helpers/postgres-api-server.cjs');
const { createSolapiProvider, providerConfig } = require('../server/messaging-solapi');
const { checkPendingReviews, runTemplateReview } = require('../server/alimtalk-review');
const test = h.databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);

const suffix = crypto.randomUUID();
const eventId = `review-event-${suffix}`, managerId = `review-manager-${suffix}`, readerId = `review-reader-${suffix}`;
let api, fake, env, cookie, readerCookie, supplier, requests, fail;

const run = (command, payload, id = crypto.randomUUID(), auth = cookie) =>
  h.requestJson(api.baseUrl, `/api/events/${eventId}/commands`, { cookie: auth, method: 'POST', body: { commandId: id, command, payload } });
const stored = async (id) => (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload.templates.find((t) => t.id === id);
const draft = async (extra = {}) => {
  const saved = await run('template.save', { name: '참가 확정 안내', channel: 'ALIMTALK', body: '[{{행사명}}] {{이름}}님, 참가가 확정되었습니다.', solapiTemplateId: '', category: '003001', ...extra });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  return saved.json.template;
};
const request = (template, id) => run('template.review-request', { id: template.id, expectedVersion: template.version }, id);
const writes = () => requests.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.path.replace(/KA01TP\d+/, ':id')}`);

before(async () => {
  if (!h.databaseUrl) return;
  fake = http.createServer((req, res) => {
    let raw = ''; req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const url = new URL(req.url, 'http://x'), body = raw ? JSON.parse(raw) : null;
      requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body });
      const answer = (status, value) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(value)); };
      const refused = fail && fail(req.method, url.pathname);
      if (refused && !refused.after) return answer(refused.status, refused.body || {});
      const [, , , , id, action] = url.pathname.split('/');
      let result;
      const inChannel = url.searchParams.get('channelId');
      if (req.method === 'GET' && !id) return answer(200, { templateList: supplier.filter((t) => !inChannel || t.channelId === inChannel), nextKey: null });
      if (req.method === 'POST') { result = { ...body, templateId: `KA01TP${supplier.length + 1}`, status: 'PENDING', comments: [] }; supplier.push(result); }
      else {
        result = supplier.find((t) => t.templateId === id);
        if (!result) return answer(404, { errorCode: 'NotFound', errorMessage: '없음' });
        if (action === 'inspection') result.status = 'INSPECTING';
        else if (req.method === 'PUT') Object.assign(result, body);
      }
      return refused ? answer(refused.status, {}) : answer(200, result);
    });
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  env = { SOLAPI_API_KEY: 'synthetic', SOLAPI_API_SECRET: 'synthetic', SOLAPI_SENDER: '01011112222', SOLAPI_KAKAO_PFID: 'synthetic-channel', SOLAPI_API_HOST: `http://127.0.0.1:${fake.address().port}` };
  api = await h.startApiHarness({ env });
  for (const id of [managerId, readerId]) await h.insertAccount(api.database, { orgId: h.LEGACY_ORG, id, role: 'MANAGER', name: '합성 운영자', email: `${id}@example.test` });
  await h.insertEvent(api.database, { orgId: h.LEGACY_ORG, id: eventId, slug: eventId, payload: { id: eventId, slug: eventId, name: '합성 행사', stage: 'LIVE', features: [] },
    workspace: { participants: [{ id: 'person', name: '합성 참가자', phone: '01000000000', status: 'APPROVED', paymentStatus: 'FREE' }], templates: [], messages: [] } });
  await h.insertMembership(api.database, managerId, eventId, ['messages']);
  await h.insertMembership(api.database, readerId, eventId, []);
  cookie = await h.sessionCookie(api, managerId); readerCookie = await h.sessionCookie(api, readerId);
});
beforeEach(() => { supplier = []; requests = []; fail = null; });
after(async () => { if (api) await api.close(); if (fake) await new Promise((resolve) => fake.close(resolve)); });

test('written here, reviewed by Kakao, then usable for sending', async () => {
  const template = await draft();
  assert.equal(template.solapiTemplateId, null);
  assert.equal(requests.length, 0, 'saving alone tells the supplier nothing');
  const message = { ids: ['person'], channel: 'ALIMTALK', templateId: template.id, title: '안내', body: template.body, smsFallback: true, simulate: true };
  assert.equal((await run('message.create', message)).json.field, 'templateId', 'an unapproved template cannot be sent');

  const sent = await request(template);
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  assert.equal(sent.json.template.review.status, 'INSPECTING');
  assert.equal(sent.json.template.solapiTemplateId, null, 'under review is not approved');
  assert.deepEqual(writes(), ['POST /kakao/v2/templates', 'PUT /kakao/v2/templates/:id/inspection']);
  assert.equal(supplier[0].content, '[#{행사명}] #{이름}님, 참가가 확정되었습니다.');
  assert.equal(supplier[0].categoryCode, '003001'); assert.equal(supplier[0].channelId, 'synthetic-channel');
  assert.equal((await run('message.create', message)).json.field, 'templateId');

  assert.equal((await run('template.review-check', { id: template.id })).json.template.review.status, 'INSPECTING');
  supplier[0].status = 'APPROVED';
  const approved = await run('template.review-check', { id: template.id });
  assert.equal(approved.json.template.solapiTemplateId, 'KA01TP1');
  assert.equal((await stored(template.id)).solapiTemplateId, 'KA01TP1');
  assert.equal((await run('message.create', message)).status, 201);
  assert.equal((await request(approved.json.template)).status, 409, 'approved once is enough');
});

test('the wording is held while Kakao reads it and after approval, and opens again after a rejection', async () => {
  const template = await draft();
  const { template: sent } = (await request(template)).json;
  const edit = (current, body) => run('template.save', { ...current, expectedVersion: current.version, body });
  assert.equal((await edit(sent, '바꾼 문구')).status, 409);
  assert.equal((await run('template.save', { ...sent, expectedVersion: sent.version, channel: 'SMS' })).status, 409);
  Object.assign(supplier[0], { status: 'REJECTED', comments: [{ isAdmin: true, content: '광고 문구가 있습니다', dateCreated: '2026-12-23T00:00:00Z' }, { isAdmin: true, content: '이전 의견', dateCreated: '2026-12-22T00:00:00Z' }] });
  const rejected = (await run('template.review-check', { id: template.id })).json.template;
  assert.deepEqual([rejected.review.status, rejected.review.reason, rejected.solapiTemplateId], ['REJECTED', '광고 문구가 있습니다', null]);
  const fixed = await edit(rejected, '{{이름}}님 안내입니다.');
  assert.equal(fixed.status, 200, JSON.stringify(fixed.json));
  requests = [];
  assert.equal((await request(fixed.json.template)).json.template.review.status, 'INSPECTING');
  assert.equal(supplier.length, 1, 'the rejected one is corrected, not duplicated');
  assert.equal(supplier[0].content, '#{이름}님 안내입니다.');
  supplier[0].status = 'APPROVED';
  const approved = (await run('template.review-check', { id: template.id })).json.template;
  assert.equal((await edit(approved, '승인 뒤 바꾼 문구')).status, 409);
});

test('a lost answer never registers the template twice', async () => {
  const template = await draft();
  // The supplier stores the template but the answer is lost.
  fail = (method, path) => (method === 'POST' && path.endsWith('/templates') ? { status: 502, after: true } : null);
  const lost = (await request(template)).json.template;
  assert.equal(lost.review.status, 'UNCONFIRMED'); assert.equal(supplier.length, 1);
  assert.equal((await run('template.save', { ...lost, expectedVersion: lost.version, body: '바꾼 문구' })).status, 409);
  fail = null;
  const again = await request(lost);
  assert.equal(again.json.template.review.status, 'INSPECTING');
  assert.equal(supplier.length, 1);
  // The same click delivered twice replays its receipt and calls nobody.
  const other = await draft(), id = crypto.randomUUID();
  await request(other, id); const before = requests.length;
  assert.equal((await request(other, id)).status, 200);
  assert.equal(requests.length, before); assert.equal(supplier.length, 2);
});

test('only a plain not-under-review answer reopens the wording', async () => {
  const template = await draft(); await request(template);
  supplier[0].status = 'SOMETHING_NEW';
  assert.equal((await run('template.review-check', { id: template.id })).json.template.review.status, 'UNCONFIRMED');
  supplier[0].status = 'PENDING';
  assert.equal((await run('template.review-check', { id: template.id })).json.template.review.status, 'FAILED');
});

test('refusals are reported, and people without the messages permission cannot ask', async () => {
  const template = await draft();
  assert.equal((await run('template.review-request', { id: template.id, expectedVersion: template.version }, undefined, readerCookie)).status, 403);
  assert.equal((await request({ ...template, version: template.version - 1 })).status, 409);
  assert.equal((await run('template.review-check', { id: template.id })).status, 409, 'nothing was requested yet');
  const text = await draft({ channel: 'SMS' });
  assert.equal((await request(text)).status, 400);
  const odd = await draft({ body: '{{모르는 칸}} 안내' });
  assert.equal((await request(odd)).json.field, 'body');
  assert.equal(writes().length, 0);
  fail = (method) => (method === 'POST' ? { status: 400, body: { errorCode: 'ValidationError', errorMessage: '이름이 너무 깁니다' } } : null);
  const refused = (await request(template)).json.template;
  assert.deepEqual([refused.review.status, refused.review.reason], ['FAILED', '이름이 너무 깁니다']);
  assert.equal((await run('template.save', { ...refused, expectedVersion: refused.version, body: '고친 문구' })).status, 200);
});

test('the background check records an approval, and a stale answer is dropped', async () => {
  const template = await draft(); await request(template);
  supplier[0].status = 'APPROVED'; requests = [];
  await api.database.query("UPDATE event_workspaces SET payload = replace(payload::text, '\"requestedAt\": \"2', '\"requestedAt\": \"1')::jsonb WHERE event_id=$1", [eventId]);
  const provider = createSolapiProvider(providerConfig(env));
  await checkPendingReviews(api.database, provider, { now: Date.now() + 3600000 });
  assert.equal((await stored(template.id)).solapiTemplateId, supplier[0].templateId);
  assert.equal(writes().length, 0, 'the background check only reads');
  assert.equal(await checkPendingReviews(api.database, provider, { now: Date.now() + 3600000 }), 0, 'not more often than every two minutes');

  const other = await draft(); await request(other);
  const slow = { ...provider, findTemplate: async (query) => {
    const found = await provider.findTemplate(query);
    const current = await stored(other.id);
    await run('template.archive', { id: other.id, archived: true, expectedVersion: current.version });
    return { ...found, template: { ...found.template, status: 'APPROVED' } };
  } };
  assert.equal(await runTemplateReview(api.database, slow, { eventId, templateId: other.id, submit: false }), null);
  assert.equal((await stored(other.id)).solapiTemplateId, null);
});

test('an approved wording is changed through a second one that takes its place once approved', async () => {
  const original = await draft(); await request(original); supplier[0].status = 'APPROVED';
  const approved = (await run('template.review-check', { id: original.id })).json.template;
  assert.ok(approved.review.decidedAt);
  const change = { name: approved.name, channel: 'ALIMTALK', category: approved.category, body: '{{이름}}님, {{준비물}}을 챙겨 주세요.', replaces: approved.id };
  assert.equal((await run('template.save', { ...change, body: approved.body })).json.field, 'body', 'the same wording needs no second review');
  assert.equal((await run('template.save', { ...change, replaces: 'nobody' })).status, 409);
  const renamed = (await run('template.save', { ...approved, name: '이름만 바꿈', expectedVersion: approved.version })).json.template;
  assert.equal(renamed.review.status, 'APPROVED', 'the answer to a save carries the review state');
  approved.version = renamed.version;
  const revision = (await run('template.save', change)).json.template;
  assert.deepEqual([revision.replaces, revision.solapiTemplateId], [approved.id, null]);
  assert.equal((await run('template.save', change)).status, 409, 'one change at a time');
  const sent = (await request(revision)).json.template;
  assert.equal(sent.review.status, 'INSPECTING');
  assert.equal(supplier.length, 2, 'the approved one at Kakao is left alone');
  assert.equal(supplier[1].content, '#{이름}님, #{준비물}을 챙겨 주세요.');
  assert.equal((await stored(approved.id)).archived, false, 'the approved wording stays in use meanwhile');
  supplier[1].status = 'REJECTED';
  await run('template.review-check', { id: revision.id });
  assert.equal((await stored(approved.id)).archived, false, 'a refusal changes nothing');
  const again = await stored(revision.id);
  await request(again); supplier[1].status = 'APPROVED';
  const done = (await run('template.review-check', { id: revision.id })).json.template;
  assert.equal(done.solapiTemplateId, supplier[1].templateId);
  const old = await stored(approved.id);
  assert.deepEqual([old.archived, old.version, old.solapiTemplateId], [true, approved.version + 1, approved.solapiTemplateId], 'switched off, not deleted');
  assert.equal((await run('template.archive', { id: old.id, archived: false, expectedVersion: old.version })).status, 200, 'and can be switched on again');
  await run('template.review-check', { id: revision.id });
  assert.equal((await stored(approved.id)).archived, false, 'a later look does not switch it off a second time');
});

test('with another KakaoTalk channel connected, an approval is asked for again there and what was booked follows it (2026-12-30)', async () => {
  const ownerId = `review-owner-${suffix}`, otherId = `review-other-${suffix}`;
  await h.insertAccount(api.database, { orgId: h.LEGACY_ORG, id: ownerId, role: 'AGENCY', name: '합성 소유자', email: `${ownerId}@example.test` });
  const owner = await h.sessionCookie(api, ownerId);
  const connect = (method, body) => h.requestJson(api.baseUrl, '/api/messaging-connection', { cookie: owner, method, body });
  const seen = async (id, event = eventId) => {
    const { state } = (await h.requestJson(api.baseUrl, `/api/events/${event}/bootstrap?messageRecipientReview=1`, { cookie: owner })).json;
    return { template: state.workspaces[event].templates.find((t) => t.id === id), blocked: state.messageSchedule.blocked };
  };
  const template = await draft(); await request(template); supplier[0].status = 'APPROVED';
  await run('template.review-check', { id: template.id });
  const message = { ids: ['person'], channel: 'ALIMTALK', templateId: template.id, title: '안내', body: template.body, smsFallback: false };
  const booked = await run('message.create', { ...message, scheduled: new Date(Date.now() + 86400000).toISOString() });
  assert.equal(booked.status, 201, JSON.stringify(booked.json));
  // Approved and booked before the channel was kept with them, and copied into another event.
  await api.database.query(`UPDATE event_workspaces SET payload = replace(payload::text, '"kakaoChannel"', '"earlier"')::jsonb WHERE event_id = $1`, [eventId]);
  const copy = await stored(template.id);
  await h.insertEvent(api.database, { orgId: h.LEGACY_ORG, id: otherId, slug: otherId, payload: { id: otherId, slug: otherId, name: '다른 행사', stage: 'LIVE', features: [] }, workspace: { participants: [], templates: [copy], messages: [] } });
  assert.equal((await seen(template.id)).template.solapiTemplateId, 'KA01TP1');

  const typed = { apiKey: 'OTHERACCOUNT0001', apiSecret: 'OTHERSECRET00001', sender: '0299998888', kakaoPfId: 'PF-other' };
  const changed = await connect('PUT', typed);
  assert.equal(changed.status, 200, JSON.stringify(changed.json));
  try {
    const now = await seen(template.id);
    assert.deepEqual([now.template.solapiTemplateId, now.template.review.status], [null, 'CHANNEL_CHANGED']);
    assert.deepEqual(now.blocked.map((row) => [row.id, row.reason]), [[booked.json.message.id, 'ALIMTALK_CHANNEL_CHANGED']]);
    const refused = await run('message.create', message);
    assert.deepEqual([refused.status, refused.json.code, refused.json.field], [409, 'ALIMTALK_CHANNEL_CHANGED', 'templateId']);

    assert.equal((await request(now.template)).json.template.review.status, 'INSPECTING');
    assert.deepEqual(supplier.map((t) => t.channelId), ['synthetic-channel', 'PF-other'], 'registered on the channel that is connected now');
    supplier[1].status = 'APPROVED';
    assert.equal((await run('template.review-check', { id: template.id })).json.template.solapiTemplateId, 'KA01TP2');
    const after = await seen(template.id);
    assert.deepEqual([after.template.solapiTemplateId, after.blocked], ['KA01TP2', []], 'the booked message goes out with the new approval');
    const waiting = (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload.messages.find((m) => m.id === booked.json.message.id);
    assert.equal(waiting.solapiTemplateId, 'KA01TP2');

    // The copy in the other event finds the same registration; a copy that was changed does not.
    const there = (await seen(template.id, otherId)).template;
    assert.equal(there.review.status, 'CHANNEL_CHANGED');
    const elsewhere = (command, payload) => h.requestJson(api.baseUrl, `/api/events/${otherId}/commands`, { cookie: owner, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload } });
    const found = await elsewhere('template.review-request', { id: there.id, expectedVersion: there.version });
    assert.equal(found.json.template.solapiTemplateId, 'KA01TP2', JSON.stringify(found.json));
    assert.equal(supplier.length, 2);
  } finally {
    assert.equal((await connect('DELETE')).status, 200);
  }
  // Back on the first channel the wording is still registered there, so asking finds it.
  const back = (await seen(template.id)).template;
  assert.equal(back.review.status, 'CHANNEL_CHANGED');
  const edited = await run('template.save', { ...back, body: '{{이름}}님, 바뀐 안내입니다.', solapiTemplateId: '', expectedVersion: back.version });
  assert.equal(edited.status, 200, 'and it may be changed first');
  assert.equal((await request(edited.json.template)).json.template.review.status, 'INSPECTING');
  assert.equal(supplier.length, 3, 'changed wording is never taken for the approved one');
  assert.equal((await seen(template.id, otherId)).template.review.status, 'CHANNEL_CHANGED');

  const log = (await api.database.query("SELECT value FROM service_settings WHERE key = 'messaging-log'")).rows[0].value;
  assert.deepEqual(log.map((row) => [row.action, row.by, row.apiKeyEnd, row.senderEnd]), [['remove', ownerId, 'etic', '2222'], ['save', ownerId, '0001', '8888']]);
  assert.doesNotMatch(JSON.stringify(log), /OTHERSECRET|OTHERACCOUNT|0299998888|PF-other/, 'who and when, never the values');
});

test('a field the operator names is asked for on every send and cannot stand for a person or a link', async () => {
  const template = await draft({ body: '{{이름}}님, 준비물: {{준비물}} / 주차: {{주차안내}}' });
  await request(template); supplier[0].status = 'APPROVED'; await run('template.review-check', { id: template.id });
  const message = { ids: ['person'], channel: 'ALIMTALK', templateId: template.id, title: '안내', body: template.body, smsFallback: false, simulate: true };
  const missing = await run('message.create', { ...message, campaignVariables: { 준비물: '신분증' } });
  assert.deepEqual([missing.status, missing.json.field], [400, 'campaignVariables']); assert.match(missing.json.error, /주차안내/u);
  assert.equal((await run('message.create', { ...message, campaignVariables: { 준비물: '신분증', 주차안내: 'B1', 다른칸: 'x' } })).json.field, 'campaignVariables');
  const sent = await run('message.create', { ...message, campaignVariables: { 준비물: '신분증', 주차안내: 'B1' } });
  assert.deepEqual(sent.json.message.campaignVariables, { 준비물: '신분증', 주차안내: 'B1' });
  const { buildMessageDispatch } = require('../server/commands/content-results');
  const { payload } = (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0];
  const values = { ...sent.json.message.campaignVariables, 이름: '바꿔치기', 모바일티켓주소: 'evil.example' };
  const { variables } = buildMessageDispatch({ id: eventId, name: '합성 행사', slug: eventId }, payload, { ...sent.json.message, campaignVariables: values }).recipients[0];
  assert.deepEqual([variables.준비물, variables.주차안내, variables.이름, variables.모바일티켓주소], ['신분증', 'B1', '합성 참가자', undefined]);
  for (const body of ['{{모바일티켓주소}} 안내', '{{열두글자를넘는아주긴칸이름}} 안내', Array.from({ length: 11 }, (_, i) => `{{칸${i}}}`).join(' ')]) assert.equal((await request(await draft({ body }))).json.field, 'body', body);
  assert.equal((await run('message.create', { ...message, channel: 'SMS', templateId: null, body: '{{준비물}} 안내' })).json.field, 'body', 'a text message keeps the known names');
});

test('link buttons are registered for review, held with the wording, and filled per person when sent', async () => {
  const buttons = [{ name: '입장 QR코드', target: 'TICKET' }, { name: '행사 안내', target: 'GUIDE' }, { name: '홈페이지', target: 'URL', url: 'https://example.com/a?b=1' }];
  for (const bad of [[{ name: '', target: 'TICKET' }], [{ name: '{{이름}}', target: 'TICKET' }], [{ name: '열다섯글자가넘는아주긴버튼이름', target: 'HOME' }], [{ name: '안내', target: 'ELSE' }],
    [{ name: '안내', target: 'URL', url: 'http://example.com' }], [{ name: '안내', target: 'URL', url: 'javascript:alert(1)' }], Array(6).fill(buttons[0]), 'x']) {
    assert.equal((await run('template.save', { name: '버튼', channel: 'ALIMTALK', body: '안내', buttons: bad })).json.field, 'buttons', JSON.stringify(bad));
  }
  const template = await draft({ buttons });
  assert.deepEqual(template.buttons, buttons);
  const { buttons: _omitted, ...withoutButtons } = template;
  const kept = (await run('template.save', { ...withoutButtons, expectedVersion: template.version })).json.template;
  assert.deepEqual(kept.buttons, buttons, 'an older screen that does not know buttons keeps them');
  const sent = (await request(kept)).json.template;
  assert.deepEqual(supplier[0].buttons, [
    { buttonType: 'WL', buttonName: '입장 QR코드', linkMo: 'https://#{모바일티켓주소}', linkPc: 'https://#{모바일티켓주소}' },
    { buttonType: 'WL', buttonName: '행사 안내', linkMo: 'https://#{행사안내주소}', linkPc: 'https://#{행사안내주소}' },
    { buttonType: 'WL', buttonName: '홈페이지', linkMo: 'https://example.com/a?b=1', linkPc: 'https://example.com/a?b=1' },
  ]);
  assert.equal((await run('template.save', { ...sent, expectedVersion: sent.version, buttons: [] })).status, 409, 'buttons are part of what Kakao reads');
  assert.equal((await run('template.save', { ...sent, expectedVersion: sent.version, name: '이름만 바꿈' })).status, 200, 'the same buttons read back from storage are not a change');

  const { buildMessageDispatch, dueScheduleGuards } = require('../server/commands/content-results');
  const { publicOrigin } = require('../server/public-origin');
  const previous = process.env.EVENTOUCH_PUBLIC_URL;
  const message = { id: 'm', channel: 'ALIMTALK', body: '{{이름}}님 {{행사일}} 안내', title: '안내', solapiTemplateId: 'KA01TP1', smsFallback: false, buttons,
    recipientIds: ['p'], recipientSnapshot: [{ id: 'p', name: '가', phone: '01000000000' }], deliveries: [{ participantId: 'p' }] };
  const event = { id: 'e', slug: 'spring', name: '행사', date: '2026-06-13' }, workspace = { participants: [{ id: 'p', name: '가', phone: '01000000000', status: 'APPROVED', ticket: 'tk+1' }] };
  try {
    for (const origin of ['', 'http://example.com']) {
      process.env.EVENTOUCH_PUBLIC_URL = origin;
      assert.throws(() => buildMessageDispatch(event, workspace, message), /https/);
      assert.equal(dueScheduleGuards({ ...message, buttons: [buttons[1]] }, workspace, { event }).reason, 'NO_PUBLIC_ORIGIN');
    }
    process.env.EVENTOUCH_PUBLIC_URL = 'https://example.com:8443';
    assert.equal(publicOrigin(), 'https://example.com:8443');
    assert.equal(dueScheduleGuards(message, { participants: [{ ...workspace.participants[0], ticket: '' }] }, { event }).reason, 'TICKET_UNAVAILABLE', 'a ticket button needs a usable ticket');
    const dispatch = buildMessageDispatch(event, workspace, message), person = dispatch.recipients[0];
    const built = createSolapiProvider(providerConfig(env)).buildMessage({ channel: 'ALIMTALK', to: person.phone, text: dispatch.text, variables: person.variables, templateId: dispatch.templateId, smsFallback: false, buttons: dispatch.buttons });
    assert.deepEqual(built.message.kakaoOptions.variables, { '#{이름}': '가', '#{행사일}': '2026년 6월 13일(토)',
      '#{모바일티켓주소}': 'example.com:8443/event/spring/ticket?ticket=tk%2B1', '#{행사안내주소}': 'example.com:8443/event/spring' });
    const text = buildMessageDispatch(event, workspace, { ...message, channel: 'SMS', buttons: undefined });
    assert.equal(text.recipients[0].variables.행사일, '2026년 6월 13일(토)', 'a text message reads the same date');
  } finally { if (previous === undefined) delete process.env.EVENTOUCH_PUBLIC_URL; else process.env.EVENTOUCH_PUBLIC_URL = previous; }
});
