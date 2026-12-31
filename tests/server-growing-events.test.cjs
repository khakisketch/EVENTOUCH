'use strict';
// Events grow with every press and past events stay: what the server reads again and again must not grow with them.
const { test: nodeTest } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const h = require('./helpers/postgres-api-server.cjs');
const { Client } = require('pg');
const { emptyWorkspace, normalizeWorkspace } = require('../server/state');
const { sharedRowsOf } = require('../server/shared-row');

const test = h.databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);

// The activity log became half of a big event. Whoever only looks does not get it: phones and screens none of it, the
// console the newest twenty lines. Whoever saves always has all of it.
test('a look at the event carries at most twenty log lines, and a save keeps every one', async () => {
  const api = await h.startApiHarness();
  try {
    const eventId = 'long-log';
    await h.insertAccount(api.database, { id: 'log-owner', orgId: h.LEGACY_ORG, role: 'AGENCY', name: '합성', email: 'log-owner@example.test' });
    const log = Array.from({ length: 50 }, (_, i) => ({ id: `line-${50 - i}`, type: 'visit.record', actor: 'someone', at: new Date(1800000000000 - i * 1000).toISOString(), detail: `${50 - i}번째`, eventId }));
    await h.insertEvent(api.database, { id: eventId, slug: eventId, orgId: h.LEGACY_ORG,
      payload: { id: eventId, slug: eventId, name: '기록이 긴 행사', date: '2099-01-01', stage: 'LIVE', features: ['screen'] },
      workspace: { ...emptyWorkspace(), notices: [{ id: 'n1', title: '공지', body: '본문', published: true }], audit: log } });
    const cookie = await h.sessionCookie(api, 'log-owner');
    const stored = async () => (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload;
    const newest = log.slice(0, 20).map((line) => line.id);

    for (const url of [`/api/events/${eventId}/bootstrap`, '/api/bootstrap']) {
      const { json } = await h.requestJson(api.baseUrl, url, { cookie });
      const workspace = json.state.workspaces[eventId];
      assert.deepEqual([workspace.audit.map((line) => line.id), workspace.auditAvailable], [newest, true], url);
      assert.equal(workspace.notices.length, 1);
    }
    const { audit: _log, ...rest } = await stored();
    assert.deepEqual((await sharedRowsOf(api.database).read(eventId)).workspace_payload, rest, 'phones and venue screens: everything but the log');

    const saved = await h.requestJson(api.baseUrl, `/api/events/${eventId}/commands`, { method: 'POST', cookie, body: {
      commandId: crypto.randomUUID(), command: 'module.save', payload: { type: 'survey', title: '만족도', questions: ['전체'] } } });
    assert.equal(saved.status, 201);
    const after = await stored();
    assert.deepEqual(after.audit.slice(1), log);

    // A log that is not a list is a damaged event: the console must still be able to see that.
    await api.database.query(`UPDATE event_workspaces SET payload = jsonb_set(payload, '{audit}', '"damaged"'), revision = revision + 1 WHERE event_id=$1`, [eventId]);
    const damaged = (await h.requestJson(api.baseUrl, `/api/events/${eventId}/bootstrap`, { cookie })).json.state.workspaces[eventId];
    assert.equal(damaged.auditAvailable, false);
  } finally { await api.close(); }
});

nodeTest('a query that locks an event to save it never leaves the log out', () => {
  const root = path.join(__dirname, '..', 'server');
  const files = fs.readdirSync(root, { recursive: true }).map(String).filter((file) => /\.(js|ts|mts)$/.test(file));
  const short = files.flatMap((file) => [...fs.readFileSync(path.join(root, file), 'utf8').matchAll(/`[^`]*\$\{(?:WITHOUT_LOG|WITH_RECENT_LOG)\}[^`]*`/g)].map(([sql]) => ({ file, sql })));
  assert.ok(short.length >= 8, `${short.length} queries`);
  assert.deepEqual(short.filter(({ sql }) => /FOR\s+(UPDATE|NO KEY UPDATE|SHARE)/i.test(sql)).map(({ file }) => file), []);
});

nodeTest('normalizing copies the event once and never hands out the stored lists themselves', () => {
  const stored = { ...emptyWorkspace(), notices: [{ id: 'n1', title: '공지' }], checks: null, audit: [{ id: 'a' }] };
  const workspace = normalizeWorkspace(stored);
  workspace.notices[0].title = '바뀐 제목';
  workspace.audit.unshift({ id: 'b' });
  assert.deepEqual([stored.notices[0].title, stored.audit.length, workspace.checks], ['공지', 1, []]);
});

const eventRow = (id, more = {}, workspace = {}) => ({ id, slug: id, orgId: h.LEGACY_ORG,
  payload: { id, slug: id, name: `행사 ${id}`, date: '2099-01-01', stage: 'LIVE', features: ['qa', 'board', 'photo'], ...more }, workspace: { ...emptyWorkspace(), ...workspace } });
const pending = (id) => ({ id, name: '합성', phone: '01000000000', status: 'PENDING', ticket: `ET:x:${id}` });

test('the list of events unpacks only what changed, is never older than the question, and shows everybody their own', async () => {
  const api = await h.startApiHarness();
  const { query } = Client.prototype;
  const unpacked = [];
  Client.prototype.query = function (sql, values, ...rest) {
    if (String(sql?.text || sql).includes('AS scheduled_times')) unpacked.push([...(sql?.values || values)[0]].sort());
    return query.call(this, sql, values, ...rest);
  };
  try {
    await h.insertAccount(api.database, { id: 'list-owner', orgId: h.LEGACY_ORG, role: 'AGENCY', name: '합성', email: 'list-owner@example.test' });
    await h.insertAccount(api.database, { id: 'list-manager', orgId: h.LEGACY_ORG, role: 'MANAGER', name: '합성', email: 'list-manager@example.test' });
    for (const id of ['one', 'two', 'three']) await h.insertEvent(api.database, eventRow(id));
    await h.insertMembership(api.database, 'list-manager', 'two', ['all']);
    const owner = await h.sessionCookie(api, 'list-owner'), manager = await h.sessionCookie(api, 'list-manager');
    const list = async (cookie) => {
      const { json } = await h.requestJson(api.baseUrl, '/api/console/directory', { cookie });
      return Object.fromEntries(json.directory.events.map((event) => [event.id, [event.name, event.pending]]));
    };
    const all = { one: ['행사 one', 0], two: ['행사 two', 0], three: ['행사 three', 0] };
    assert.deepEqual(await list(owner), all);
    assert.deepEqual(unpacked.splice(0), [['one', 'three', 'two']]);
    assert.deepEqual([await list(owner), await list(manager)], [all, { two: all.two }], 'what another account read never widens this one');
    assert.deepEqual(unpacked.splice(0), []);

    // Also without a revision number: whoever wrote it, the next question sees it.
    await api.database.query(`UPDATE event_workspaces SET payload = jsonb_set(payload, '{participants}', $1::jsonb) WHERE event_id='two'`, [JSON.stringify([pending('p1'), pending('p2')])]);
    await api.database.query(`UPDATE events SET payload = jsonb_set(payload, '{name}', '"새 이름"') WHERE id='three'`);
    assert.deepEqual(await list(manager), { two: ['행사 two', 2] });
    assert.deepEqual(await list(owner), { one: ['행사 one', 0], two: ['행사 two', 2], three: ['새 이름', 0] });
    assert.deepEqual(unpacked.splice(0), [['two'], ['three']]);

    await api.database.query("DELETE FROM memberships WHERE account_id='list-manager'");
    assert.deepEqual(await list(manager), {}, 'a membership that ended ends here too');
  } finally {
    Client.prototype.query = query;
    await api.close();
  }
});

test('one attendee cannot fill the event: after sixty of a kind in ten minutes it stops, for that person only', async () => {
  const api = await h.startApiHarness();
  try {
    const people = ['a', 'b'].map((name) => ({ id: name, name, phone: '', email: '', status: 'APPROVED', paymentStatus: 'FREE', revoked: false, inside: true, everIn: true,
      ticket: `ET:full:T-${crypto.randomBytes(32).toString('base64url')}`, ticketExpiresAt: new Date(Date.now() + 86400000).toISOString() }));
    const now = Date.now(), at = (minutes) => new Date(now - minutes * 60_000).toISOString();
    const written = (count, minutes, kind) => Array.from({ length: count }, (_, i) => ({ id: `${kind}-${minutes}-${i}`, moduleId: 'qa', participantId: 'a', name: 'a', text: '질문', body: '글', approved: false, status: 'PENDING', likes: [], at: at(minutes) }));
    await h.insertEvent(api.database, eventRow('full', {}, { participants: people, modules: [{ id: 'qa', type: 'qa', title: '질문', status: 'OPEN', published: true, visible: true }],
      questions: [...written(59, 5, 'q'), ...written(30, 11, 'q')], posts: written(60, 5, 'p') }));
    const send = (person, command, payload) => h.requestJson(api.baseUrl, '/api/events/full/commands', { method: 'POST', bearer: person.ticket, body: { commandId: crypto.randomUUID(), command, payload } });
    const sixtieth = await send(people[0], 'question.submit', { moduleId: 'qa', text: '예순 번째' });
    assert.equal(sixtieth.status, 201, `what is older than ten minutes does not count: ${JSON.stringify(sixtieth.json)}`);
    for (const [command, payload] of [['question.submit', { moduleId: 'qa', text: '예순한 번째' }], ['post.submit', { body: '글' }]]) {
      const refused = await send(people[0], command, payload);
      assert.deepEqual([refused.status, refused.json.code], [409, 'TOO_MANY_AT_ONCE'], command);
      assert.equal((await send(people[1], command, payload)).status, 201, `${command}: others go on`);
    }

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const upload = async (person, id = crypto.randomUUID()) => (await fetch(`${api.baseUrl}/api/public/events/full/files?name=a.png&commandId=${id}`, { method: 'POST', headers: { 'content-type': 'image/png', authorization: `Bearer ${person.ticket}` }, body: png })).status;
    const answers = [], ids = Array.from({ length: 101 }, () => crypto.randomUUID());
    for (const id of ids) answers.push(await upload(people[0], id));
    assert.deepEqual([answers.slice(0, 100).every((status) => status === 201), answers[100], await upload(people[1])], [true, 429, 201], answers.join(' '));
    assert.equal(await upload(people[0], ids[99]), 200, 'a photo that is stored already is answered as stored, however many came after it');
  } finally { await api.close(); }
});
