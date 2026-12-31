'use strict';
// PostgreSQL fails in the middle of an event: it restarts, or a connection is cut. Whatever was being asked at that moment, the answer
// says that the server failed. It never says that a permission, a ticket or an event is missing: an operator would look in the wrong
// place, and a phone that reads "no such ticket" throws its ticket away. And a press that is sent again is applied exactly once.
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');
const h = require('./helpers/postgres-api-server.cjs');
const { emptyWorkspace } = require('../server/state');
const { createAttendeeAccess, attendeeCookieName } = require('../server/attendees');

const test = h.databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);
const suffix = crypto.randomUUID().replace(/-/g, ''), later = '2099-01-01T00:00:00.000Z', at = '2026-12-30T00:00:00.000Z';
const commandId = () => `failure-${crypto.randomUUID()}`;
const owner = `owner-${suffix}`, manager = `manager-${suffix}`, staff = `staff-${suffix}`, joiner = `joiner-${suffix}`, id = `failure-${suffix}`, assignmentId = `assignment-${suffix}`;
let api, cookies;

const person = (n) => ({ id: `p${n}`, name: `합성 ${n}`, phone: `010${10000000 + n}`, email: '', company: '', group: '일반', status: 'APPROVED', inside: false, everIn: false, revoked: false,
  ticket: `ET:${id}:T-${String(n).padEnd(43, 'a')}`, ticketExpiresAt: later, paymentStatus: 'FREE', answers: {}, consent: null, createdAt: at });

before(async () => {
  if (!h.databaseUrl) return;
  api = await h.startApiHarness();
  await h.insertAccount(api.database, { id: owner, role: 'AGENCY', name: '합성 소유자', email: `${owner}@example.test`, orgId: h.LEGACY_ORG });
  await h.insertAccount(api.database, { id: manager, role: 'MANAGER', name: '합성 운영자', email: `${manager}@example.test`, orgId: h.LEGACY_ORG });
  await h.insertAccount(api.database, { id: staff, role: 'STAFF', name: '합성 스태프', email: `${staff}@example.test`, orgId: h.LEGACY_ORG });
  await api.database.query('INSERT INTO organizations (id, name) VALUES ($1, $2)', [`org-${suffix}`, '합성 다른 조직']);
  await h.insertAccount(api.database, { id: joiner, role: 'AGENCY', name: '합성 초대받은 사람', email: `${joiner}@example.test`, orgId: `org-${suffix}` });
  await h.insertEvent(api.database, { orgId: h.LEGACY_ORG, id, slug: id, payload: { id, slug: id, name: '합성 행사', stage: 'LIVE', date: '2026-12-30', features: ['poll', 'checkin', 'stamp', 'screen'] },
    workspace: { ...emptyWorkspace(), participants: Array.from({ length: 60 }, (_, n) => person(n)), registrationOpen: true,
      desks: [{ id: 'desk', name: '입구', action: 'IN', mode: 'desk', open: true }], modules: [{ id: 'poll', type: 'poll', title: '투표', status: 'OPEN', options: ['가', '나'], published: true }] } });
  await h.insertMembership(api.database, manager, id, ['all']);
  await h.insertAssignment(api.database, { id: assignmentId, accountId: staff, eventId: id, type: 'DESK', targetId: 'desk' });
  // A phone that came back without its ticket link: only the browser knows who it is.
  const phone = await createAttendeeAccess(api.database).grantAccess({ eventId: id, participantId: 'p3', phone: person(3).phone });
  cookies = { owner: await h.sessionCookie(api, owner), manager: await h.sessionCookie(api, manager), staff: await h.sessionCookie(api, staff), joiner: await h.sessionCookie(api, joiner),
    phone: `${attendeeCookieName(id)}=${encodeURIComponent(phone.token)}` };
});
after(async () => { if (api) await api.close(); });

const command = (name, payload, auth, more = {}) => ({ name, url: `/api/events/${id}/commands`, options: { method: 'POST', ...auth, body: { commandId: commandId(), command: name, payload, ...more } } });
const post = (name, url, auth, body = {}) => ({ name, url, options: { method: 'POST', ...auth, body: { commandId: commandId(), ...body } } });
const read = (name, url, auth = {}) => ({ name, url, options: { method: 'GET', ...auth } });
const ask = (one) => h.requestJson(api.baseUrl, one.url, one.options);
const workspace = async () => (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [id])).rows[0].payload;

// The nth question of one request fails; every other question is asked as usual.
async function withFailure(n, work) {
  const query = Client.prototype.query, state = { left: n, failed: false };
  Client.prototype.query = function (text, values, done) {
    if (!state.failed && !/^\s*ROLLBACK/iu.test(String(text?.text ?? text)) && (state.left -= 1) === 0) {
      state.failed = true;
      const error = Object.assign(new Error('terminating connection due to administrator command'), { severity: 'FATAL', code: '57P01' });
      const back = typeof values === 'function' ? values : done;
      if (typeof back === 'function') { process.nextTick(() => back(error)); return undefined; }
      return Promise.reject(error);
    }
    return query.call(this, text, values, done);
  };
  try { return { answer: await work(), failed: state.failed }; } finally { Client.prototype.query = query; }
}

test('whichever question fails, the answer is a failure of the server and the same request works afterwards', async () => {
  const operator = { cookie: cookies.manager }, agency = { cookie: cookies.owner }, guest = { bearer: person(1).ticket };
  const invitation = await ask(post('invite', '/api/auth/invitations', agency, { name: '합성 초대받은 사람', email: `${joiner}@example.test`, role: 'MANAGER' }));
  assert.equal(invitation.status, 201, JSON.stringify(invitation.json));
  const customer = await ask(post('customer', '/api/clients', agency, { name: '합성 고객사' }));
  assert.equal(customer.status, 201, JSON.stringify(customer.json));
  const requests = [
    command('participant.create', { name: '새 사람', phone: '01099990000', group: '일반' }, operator),
    command('notice.save', { title: '공지', body: '안내', published: true }, operator),
    command('booth.save', { name: '부스', zone: '1층', status: 'OPEN', capacity: 0, limit: 1 }, operator),
    command('screen.create', { name: '로비 TV' }, operator),
    command('check.scan', { deskId: 'desk', ticket: person(2).ticket, expectedAction: 'IN' }, { cookie: cookies.staff }, { assignmentId }),
    command('response.submit', { moduleId: 'poll', answer: '가' }, guest),
    read('bootstrap', '/api/bootstrap', operator), read('event', `/api/events/${id}/bootstrap`, operator),
    read('statistics', `/api/events/${id}/checkin-stats`, operator), read('screens', `/api/events/${id}/screens`, operator),
    read('arrivals', `/api/events/${id}/desks/desk/arrivals?assignmentId=${assignmentId}`, { cookie: cookies.staff }),
    read('visitor', `/api/public/events/${id}`), read('ticket', `/api/public/events/${id}/ticket`, guest),
    read('ticket by the browser session', `/api/public/events/${id}/ticket`, { cookie: cookies.phone }),
    post('copy of an event', `/api/events/${id}/duplicate`, agency, { name: '합성 복제', slug: `copy-${suffix}`, date: '2027-01-30' }),
    post('customer', '/api/clients', agency, { id: customer.json.client.id, name: '고친 고객사' }),
    post('event with a customer', '/api/events', agency, { name: '합성 새 행사', slug: `new-${suffix}`, date: '2027-01-30', start: '10:00', end: '18:00', capacity: 0, clientId: customer.json.client.id }),
    post('member', `/api/events/${id}/members`, agency, { accountId: staff, enabled: true, permissions: ['all'] }),
    post('invitation', '/api/auth/invitations', agency, { name: '새 구성원', email: `new-${suffix}@example.test`, role: 'MANAGER', eventId: id }),
    post('acceptance', `/api/auth/invitations/${invitation.json.token}/accept`, { cookie: cookies.joiner }),
  ];
  for (const one of requests) {
    let failures = 0, answer;
    for (let n = 1; n <= 40; n += 1) {
      const tried = await withFailure(n, () => ask(one));
      answer = tried.answer;
      if (!tried.failed) break;
      failures += 1;
      assert.ok(answer.status >= 500, `${one.name}, question ${n}: ${answer.status} ${JSON.stringify(answer.json)}`);
      assert.doesNotMatch(JSON.stringify(answer.json), /administrator command/u, `${one.name}: the database's own words stay inside`);
    }
    assert.ok(failures >= 1, `${one.name} asks the database`);
    assert.ok(answer.status >= 200 && answer.status < 300, `${one.name} afterwards: ${answer.status} ${JSON.stringify(answer.json)}`);
  }
  const state = await workspace();
  assert.deepEqual([state.participants.filter((one) => one.name === '새 사람').length, state.notices.length, state.booths.length, state.screens.length, state.checks.length, state.responses.length], [1, 1, 1, 1, 1, 1],
    'every request was sent many times and counted once');
});

test('the server survives PostgreSQL ending every connection while a room votes, and every vote counts once', async () => {
  await api.database.query("UPDATE event_workspaces SET payload = jsonb_set(payload, '{responses}', '[]') WHERE event_id = $1", [id]);
  const cutter = new Client({ connectionString: h.databaseUrl });
  await cutter.connect();
  let voting = true, cuts = 0;
  const cutting = (async () => {
    while (voting && cuts < 40) {
      // Only this server's own connections: other tests share the database.
      const pids = api.database.pool._clients.map((one) => one.processID).filter(Number.isInteger);
      const ended = await cutter.query('SELECT count(pg_terminate_backend(pid))::int AS n FROM pg_stat_activity WHERE pid = ANY($1::int[])', [pids]);
      cuts += ended.rows[0].n;
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  })();
  const seen = new Set();
  try {
    await Promise.all(Array.from({ length: 60 }, async (_, n) => {
      const vote = command('response.submit', { moduleId: 'poll', answer: '가' }, { bearer: person(n).ticket });
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const { status } = await ask(vote);
        seen.add(status);
        if (status < 500) return;
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      throw new Error('a vote never came through');
    }));
  } finally { voting = false; await cutting; await cutter.end(); }
  assert.ok(cuts > 0, 'connections were cut');
  assert.deepEqual([...seen].filter((status) => status < 500 && status >= 300), [], [...seen].join());
  const votes = (await workspace()).responses;
  assert.deepEqual([votes.length, new Set(votes.map((one) => one.participantId)).size], [60, 60]);
});
