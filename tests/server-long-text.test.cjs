'use strict';

// The server is one process: while it reads one request's text, every TV, entrance and phone waits. An address pattern
// that looks at a very long text letter by letter, again and again, held it for minutes, and anybody can send one with a
// sign-in or a sign-up. The length is looked at first.
const { test: nodeTest } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { databaseUrl, startApiHarness, insertAccount, insertEvent, sessionCookie, requestJson, LEGACY_ORG } = require('./helpers/postgres-api-server.cjs');
const { emailLooksValid, isEmailAddress } = require('../apps/web/lib/contact-normalize.cjs');
const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);

const ENDLESS = `a@${'.'.repeat(120000)}@`; // the old pattern needs about half a minute for this
async function atOnce(work) {
  const began = Date.now();
  const answer = await work();
  assert.ok(Date.now() - began < 5000, `answered after ${Date.now() - began} ms`);
  return answer;
}

nodeTest('an address is checked at once, however long the text is', async () => {
  assert.equal(await atOnce(() => isEmailAddress(ENDLESS)), false);
  assert.equal(await atOnce(() => emailLooksValid(ENDLESS)), false);
  assert.equal(isEmailAddress('hong@example.test'), true);
  assert.equal(isEmailAddress(`${'a'.repeat(241)}@example.test`), true, '254 letters is an address');
  assert.equal(isEmailAddress(`${'a'.repeat(242)}@example.test`), false);
});

test('one request with a very long address does not hold the server', async () => {
  const h = await startApiHarness();
  try {
    await insertAccount(h.database, { id: 'long-owner', role: 'AGENCY', name: '합성', email: 'long-owner@example.test', orgId: LEGACY_ORG });
    const fields = [{ id: 'name', label: '이름', type: 'text', required: true }, { id: 'phone', label: '연락처', type: 'text', required: true },
      { id: 'work-mail', label: '회사 이메일', type: 'email', required: false }];
    await insertEvent(h.database, { id: 'long-text', slug: 'long-text', orgId: LEGACY_ORG,
      payload: { id: 'long-text', slug: 'long-text', name: '긴 글자', date: '2099-01-01', stage: 'READY', capacity: 20 },
      workspace: { participants: [], payments: [], registrationOpen: true, approvalRequired: false, formVersion: 1, publishedVersion: 1,
        fields, publishedFields: fields, consentText: '동의', consentVersion: 1, price: 0, verificationRequired: false } });
    const post = (url, body, cookie) => atOnce(() => requestJson(h.baseUrl, url, { method: 'POST', cookie, body }));

    assert.equal((await post('/api/auth/login', { email: ENDLESS, password: 'some-password' })).status, 401);
    assert.equal((await post('/api/auth/recovery/request', { email: ENDLESS })).status, 200);
    const signup = { commandId: crypto.randomUUID(), formVersion: 1, consent: true, name: '합성', phone: '01089004444' };
    const refused = await post('/api/events/long-text/signup', { ...signup, answers: { 'work-mail': ENDLESS } });
    assert.deepEqual([refused.status, refused.json.field], [400, 'work-mail']);
    assert.equal((await post('/api/events/long-text/signup', { ...signup, answers: { 'work-mail': 'hong@example.test' } })).status, 201);
    const customer = await post('/api/clients', { commandId: crypto.randomUUID(), name: '고객사', email: ENDLESS }, await sessionCookie(h, 'long-owner'));
    assert.deepEqual([customer.status, customer.json.field], [400, 'email']);

    // An address made of question marks: looking for one letter from each of them again took half a second a time.
    const marks = await atOnce(() => Promise.all(Array.from({ length: 20 }, () => requestJson(h.baseUrl, `/api/x${'?'.repeat(15000)}`))));
    assert.deepEqual([...new Set(marks.map((reply) => reply.status))], [404]);
  } finally { await h.close(); }
});

test('what none of our screens sends is refused, not a server error', async () => {
  const h = await startApiHarness();
  try {
    await insertAccount(h.database, { id: 'odd-owner', role: 'AGENCY', name: '합성', email: 'odd-owner@example.test', orgId: LEGACY_ORG });
    await insertEvent(h.database, { id: 'odd', slug: 'odd', orgId: LEGACY_ORG, payload: { id: 'odd', slug: 'odd', name: '이상한 값', date: '2099-01-01', stage: 'READY' }, workspace: { participants: [] } });
    const cookie = await sessionCookie(h, 'odd-owner');
    // A letter the database cannot hold, in the search words of an address.
    for (const url of ['/api/events/odd/checkin-stats?deskId=%00', '/api/events/odd/screens/a/view?ifVersion=1%00', '/api/public/events/odd?x=%00']) {
      assert.equal((await requestJson(h.baseUrl, url, { cookie })).status, 400, url);
    }
    // Names no field has: such an object cannot be read as text, or changes what another object is made of.
    for (const name of ['toString', 'valueOf', '__proto__', '\\u0074oString']) {
      const reply = await fetch(`${h.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: `{"email":{"${name}":null},"password":"some-password"}` });
      assert.deepEqual([reply.status, (await reply.json()).error], [400, '요청 형식을 확인하세요'], name);
    }
    const made = await requestJson(h.baseUrl, '/api/events', { method: 'POST', cookie, body: { commandId: crypto.randomUUID(), name: '빈칸 고객사', slug: 'blank-customer', date: '2099-01-01', start: '10:00', end: '18:00', capacity: 10, clientId: '  ' } });
    assert.equal(made.status, 201, JSON.stringify(made.json));
  } finally { await h.close(); }
});
