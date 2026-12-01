'use strict';

// A non-owner member holding organisation permissions must see exactly those
// grants in the console directory, and nothing more. The console rail reads
// them to decide whether to show 고객사 / 팀·권한. Writes stay owner-only on
// the server; this only pins what the read path reports.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {
  databaseUrl,
  startApiHarness,
  insertAccount,
  insertEvent,
  insertMembership,
  sessionCookie,
  requestJson,
  deleteFixtureRows,
  LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
const ids = {
  owner: `perm-owner-${suffix}`,
  clients: `perm-clients-${suffix}`,
  plain: `perm-plain-${suffix}`,
};
const eventId = `perm-event-${suffix}`;
let harness;

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: ids.owner, role: 'AGENCY', name: '소유자', email: `${ids.owner}@example.test` });
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: ids.clients, role: 'MANAGER', name: '고객사 담당', email: `${ids.clients}@example.test`, orgPermissions: ['clients.manage'] });
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: ids.plain, role: 'MANAGER', name: '권한 없음', email: `${ids.plain}@example.test` });
  // Both managers share one event so each appears in the other's directory;
  // otherwise the "never learns other members' grants" check would be vacuous.
  await insertEvent(harness.database, { id: eventId, slug: eventId, orgId: LEGACY_ORG,
    payload: { name: '권한 노출 점검', date: '2026-12-20', start: '09:00', end: '18:00', capacity: 10, stage: 'DRAFT' }, workspace: { participants: [], payments: [] } });
  await insertMembership(harness.database, ids.clients, eventId);
  await insertMembership(harness.database, ids.plain, eventId);
});

after(async () => {
  if (!harness) return;
  await deleteFixtureRows(harness.database, { eventIds: [eventId], accountIds: Object.values(ids) });
  await harness.close();
});

async function directoryFor(accountId) {
  const cookie = await sessionCookie(harness, accountId);
  const response = await requestJson(harness.baseUrl, '/api/console/directory', { cookie });
  assert.equal(response.status, 200);
  return response.json.directory;
}

test('a member sees their own granted organisation permissions on both viewer and account row', async () => {
  const directory = await directoryFor(ids.clients);
  assert.deepEqual(directory.viewer.orgPermissions, ['clients.manage']);
  const mine = directory.accounts.find((account) => account.id === ids.clients);
  assert.ok(mine, 'own account row is listed');
  assert.deepEqual(mine.orgPermissions, ['clients.manage']);
  assert.notEqual(mine.orgOwner, true);
});

test('a member without grants sees none, and never learns other members\' grants', async () => {
  const directory = await directoryFor(ids.plain);
  assert.deepEqual(directory.viewer.orgPermissions, []);
  const peer = directory.accounts.find((account) => account.id === ids.clients);
  assert.ok(peer, 'the granted peer shares an event, so its row is listed and the check below is meaningful');
  assert.deepEqual(peer.orgPermissions, [], 'a peer\'s grants stay hidden from a non-owner');
  for (const account of directory.accounts) assert.deepEqual(account.orgPermissions, [], `${account.id} grants stay hidden`);
});

test('the owner still sees every member\'s grants', async () => {
  const directory = await directoryFor(ids.owner);
  const granted = directory.accounts.find((account) => account.id === ids.clients);
  assert.ok(granted);
  assert.deepEqual(granted.orgPermissions, ['clients.manage']);
});

test('a granted manager still cannot write organisation records (grants only open the read-only menu)', async () => {
  const cookie = await sessionCookie(harness, ids.clients);
  const response = await requestJson(harness.baseUrl, '/api/clients', {
    method: 'POST', cookie, body: { name: '권한 점검 고객사', contact: '', email: '', commandId: `perm-deny-${suffix}` },
  });
  assert.equal(response.status, 403);
});

nodeTest('the console rail reads the viewer grants first so an empty account row cannot hide a granted menu', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/ConsoleShell.tsx'), 'utf8');
  assert.doesNotMatch(source, /account\?\.orgPermissions \?\? user\.orgPermissions/);
  assert.match(source, /Array\.isArray\(user\.orgPermissions\) \? user\.orgPermissions : account\?\.orgPermissions/);
});
