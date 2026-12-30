'use strict';
// 2026-12-28 owner: 솔라피 API 키를 화면에서 입력한다. Against a local stand-in for Solapi; nothing leaves the machine.
const { test: nodeTest, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('./helpers/postgres-api-server.cjs');
const { createMessagingConnection, KEY_FILE } = require('../server/messaging-connection');
const { createSolapiProvider } = require('../server/messaging-solapi');
const { emptyWorkspace } = require('../server/state');
const test = h.databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);

const KEY = 'TYPEDKEY00000001', SECRET = 'TYPEDSECRET000000000000000000001';
const suffix = crypto.randomUUID();
const ids = { owner: `conn-owner-${suffix}`, manager: `conn-manager-${suffix}`, other: `conn-other-${suffix}` };
const OTHER_ORG = `conn-org-${suffix}`.slice(0, 60);
let api, fake, env, storageDir, cookies, requests, numbers, channels;

const call = (method, body, { cookie = cookies.owner, path: tail = '', headers } = {}) =>
  h.requestJson(api.baseUrl, `/api/messaging-connection${tail}`, { method, cookie, body, headers });
const input = (extra = {}) => ({ apiKey: KEY, apiSecret: SECRET, sender: '010-1111-2222', kakaoPfId: 'PFchannel1', ...extra });
// What the screen gets from a connection that is not behind the test server.
const answerOf = async (connection) => {
  const sent = {};
  const res = { setHeader() {}, writeHead(status) { sent.status = status; return res; }, end(body) { sent.body = String(body); }, set statusCode(value) { sent.status = value; } };
  const account = (await api.database.query('SELECT * FROM accounts WHERE id = $1', [ids.owner])).rows[0];
  await connection.handle({ method: 'GET', headers: {} }, res, '/api/messaging-connection', { ...account, orgId: account.org_id });
  return JSON.parse(sent.body);
};
const directory = async () => (await h.requestJson(api.baseUrl, '/api/console/directory', { cookie: cookies.owner })).json.directory.integrations;

before(async () => {
  if (!h.databaseUrl) return;
  fake = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const auth = String(req.headers.authorization);
    const [, key, date, salt, signature] = /apiKey=([^,]+), date=([^,]+), salt=([^,]+), signature=(.+)$/i.exec(auth) || [];
    requests.push({ method: req.method, path: url.pathname, key });
    const answer = (status, value) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(value)); };
    if (key !== KEY) return answer(400, { errorCode: 'InvalidApiKey', errorMessage: 'apiKey정보가 올바르지 않습니다' });
    if (signature !== crypto.createHmac('sha256', SECRET).update(date + salt).digest('hex')) return answer(400, { errorCode: 'SignatureDoesNotMatch', errorMessage: '생성한 signature를 확인하세요.' });
    if (url.pathname === '/messages/v4/list') return answer(200, { messageList: {} });
    if (url.pathname === '/senderid/v1/numbers/active') return numbers ? answer(200, numbers) : answer(403, { errorCode: 'Forbidden', errorMessage: '권한이 없습니다' });
    if (url.pathname === '/kakao/v2/channels') return answer(200, { channelList: channels });
    return answer(404, {});
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eventouch-conn-'));
  env = { SOLAPI_API_HOST: `http://127.0.0.1:${fake.address().port}` };
  api = await h.startApiHarness({ env, storageDir });
  await api.database.query('INSERT INTO organizations (id, name) VALUES ($1, $2)', [OTHER_ORG, '다른 조직']);
  await h.insertAccount(api.database, { orgId: h.LEGACY_ORG, id: ids.owner, role: 'AGENCY', name: '합성 소유자', email: `${ids.owner}@example.test` });
  await h.insertAccount(api.database, { orgId: h.LEGACY_ORG, id: ids.manager, role: 'MANAGER', name: '합성 운영자', email: `${ids.manager}@example.test` });
  await h.insertAccount(api.database, { orgId: OTHER_ORG, id: ids.other, role: 'AGENCY', name: '다른 소유자', email: `${ids.other}@example.test` });
  cookies = Object.fromEntries(await Promise.all(Object.entries(ids).map(async ([name, id]) => [name, await h.sessionCookie(api, id)])));
});
beforeEach(() => { requests = []; numbers = null; channels = [{ channelId: 'PFchannel1', channelName: '합성 채널', searchId: '@synthetic' }]; });
after(async () => {
  if (api) await api.close();
  if (fake) await new Promise((resolve) => fake.close(resolve));
  if (storageDir) fs.rmSync(storageDir, { recursive: true, force: true });
});

test('only the owner of the service organization reads or changes the connection', async () => {
  for (const [method, tail] of [['GET', ''], ['PUT', ''], ['DELETE', ''], ['POST', '/options']]) {
    const body = method === 'GET' || method === 'DELETE' ? undefined : input();
    assert.equal((await call(method, body, { cookie: '', path: tail })).status, 401);
    for (const cookie of [cookies.manager, cookies.other]) assert.equal((await call(method, body, { cookie, path: tail })).status, 403, `${method} ${tail}`);
  }
  assert.equal((await call('PUT', input(), { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal(requests.length, 0, 'a refused person never makes the server ask the supplier');
  assert.equal((await api.database.query('SELECT count(*)::int AS n FROM service_settings')).rows[0].n, 0);
});

test('a wrong key, secret, number or channel is refused with its field and nothing is kept', async () => {
  numbers = ['01011112222'];
  for (const [extra, field] of [[{ apiKey: 'WRONGKEY00000001' }, 'apiKey'], [{ apiKey: '키' }, 'apiKey'], [{ apiSecret: 'WRONGSECRET00001' }, 'apiSecret'], [{ apiSecret: '' }, 'apiSecret'],
    [{ sender: '12' }, 'sender'], [{ sender: '01099998888' }, 'sender'], [{ kakaoPfId: 'PFnotmine' }, 'kakaoPfId']]) {
    const refused = await call('PUT', input(extra));
    assert.equal(refused.status, 400, JSON.stringify([extra, refused.json]));
    assert.equal(refused.json.field, field);
    assert.doesNotMatch(JSON.stringify(refused.json), /TYPEDSECRET|WRONGSECRET/);
  }
  assert.equal((await call('GET')).json.connection.source, 'NONE');
  assert.equal((await directory()).connected, false);
});

test('typed in, checked, kept encrypted and used at once; a restart reads it again; taking it away disconnects', async () => {
  const options = await call('POST', { apiKey: KEY, apiSecret: SECRET }, { path: '/options' });
  assert.deepEqual(options.json, { senders: null, channels: [{ id: 'PFchannel1', name: '합성 채널' }] });
  numbers = [{ phoneNumber: '010-1111-2222' }, '0212345678'];
  assert.deepEqual((await call('POST', { apiKey: KEY, apiSecret: SECRET }, { path: '/options' })).json.senders, ['01011112222', '0212345678']);

  const saved = await call('PUT', input());
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.connection.source, 'SAVED');
  assert.equal(saved.json.connection.sender, '01011112222');
  assert.equal(saved.json.connection.apiKeyEnd, '0001');
  assert.equal(saved.json.connection.updatedBy, '합성 소유자');
  const answers = JSON.stringify([saved.json, (await call('GET')).json]);
  assert.ok(!answers.includes(SECRET) && !answers.includes(KEY));
  const row = JSON.stringify((await api.database.query('SELECT * FROM service_settings')).rows);
  for (const hidden of [SECRET, KEY, '01011112222', 'PFchannel1']) assert.ok(!row.includes(hidden), 'the database holds no readable value');
  assert.ok(fs.existsSync(path.join(storageDir, KEY_FILE)));

  // Every reader sees it without a restart.
  const now = await directory();
  assert.deepEqual([now.connected, now.sender, now.alimtalkReady, now.provider], [true, '01011112222', true, 'solapi']);
  const health = await h.requestJson(api.baseUrl, '/api/health');
  assert.equal(health.json.messaging, true); assert.equal(health.json.verification, 'solapi');

  // Only the number changes: the key in use stays.
  const number = await call('PUT', input({ apiKey: '', apiSecret: '', sender: '0212345678', kakaoPfId: '' }));
  assert.equal(number.status, 200, JSON.stringify(number.json));
  assert.deepEqual([number.json.connection.sender, number.json.connection.alimtalkReady, number.json.connection.apiKeyEnd], ['0212345678', false, '0001']);

  // Another server process, over its own environment values.
  const restarted = createMessagingConnection(api.database, { env: { ...env, SOLAPI_API_KEY: 'ENVKEY', SOLAPI_API_SECRET: 'ENVSECRET', SOLAPI_SENDER: '0299999999' }, storageDir });
  assert.equal(restarted.provider.state.sender, '0299999999');
  await restarted.load();
  assert.equal(restarted.provider.state.sender, '0212345678');
  assert.equal(typeof restarted.provider.sendBatch, 'function');
  assert.equal((await restarted.provider.call('/messages/v4/list')).ok, true);

  // Without the key file the saved connection cannot be opened. Nothing is connected then: the server's own values are
  // another account's, and messages must never go out through it unasked.
  const own = { ...env, SOLAPI_API_KEY: 'ENVKEY', SOLAPI_API_SECRET: 'ENVSECRET', SOLAPI_SENDER: '0299999999',
    EVENTOUCH_MESSAGING_ENDPOINT: 'http://127.0.0.1:1/send', EVENTOUCH_MESSAGING_TOKEN: 'ENVTOKEN' };
  const lost = createMessagingConnection(api.database, { env: own, storageDir: path.join(storageDir, 'elsewhere') });
  await lost.load();
  assert.equal(lost.provider.state.connected, false);
  assert.deepEqual([lost.env.SOLAPI_API_KEY, lost.env.SOLAPI_SENDER, lost.env.EVENTOUCH_MESSAGING_TOKEN], ['', '', '']);
  assert.equal(lost.env.SOLAPI_API_HOST, env.SOLAPI_API_HOST, 'only the account is held back');
  const asked = await answerOf(lost);
  assert.equal(asked.connection.source, 'UNREADABLE');
  assert.equal(asked.connection.connected, false, 'the screen asks for the key again');
  assert.equal(asked.connection.serverFallback, true, 'and going back to the server file is a choice of its own');

  // A running server keeps the connection it already opened while the key file is out of reach, but not for a changed one.
  const keyFile = path.join(storageDir, KEY_FILE);
  fs.renameSync(keyFile, `${keyFile}.away`);
  try {
    await restarted.load();
    assert.equal(restarted.provider.state.sender, '0212345678');
    await api.database.query(`UPDATE service_settings SET value = value || '{"v":2}'::jsonb`);
    await restarted.load();
    assert.equal(restarted.provider.state.connected, false, 'changed meanwhile and not readable: nothing is connected');
    assert.equal(restarted.env.SOLAPI_API_KEY, '');
  } finally {
    fs.renameSync(`${keyFile}.away`, keyFile);
  }
  await restarted.load();
  assert.equal(restarted.provider.state.sender, '0212345678', 'readable again: back in use');

  const gone = await call('DELETE');
  assert.equal(gone.json.connection.source, 'NONE');
  assert.equal((await directory()).connected, false);
  assert.equal((await h.requestJson(api.baseUrl, '/api/health')).json.messaging, false);
  await restarted.load();
  assert.equal(restarted.provider.state.sender, '0299999999', 'back to the server file');
});

test('a channel typed in after the saved connection became unreadable still leaves the old channel’s approvals behind', async () => {
  channels = ['PFchannel1', 'PFchannel2'].map((channelId) => ({ channelId, channelName: channelId, searchId: '@synthetic' }));
  assert.equal((await call('PUT', input())).status, 200);
  const eventId = `conn-event-${suffix}`, keyFile = path.join(storageDir, KEY_FILE);
  await h.insertEvent(api.database, { orgId: h.LEGACY_ORG, id: eventId, slug: eventId, payload: { id: eventId, slug: eventId, name: '합성 행사', date: '2099-01-01', stage: 'READY', features: [] },
    workspace: { ...emptyWorkspace(), templates: [{ id: 't1', name: '입장 안내', channel: 'ALIMTALK', body: '본문', solapiTemplateId: 'KA01', review: { status: 'APPROVED' }, version: 1 }] } });
  const seen = async () => (await h.requestJson(api.baseUrl, `/api/events/${eventId}/bootstrap?messageRecipientReview=1`, { cookie: cookies.owner })).json.state.workspaces[eventId].templates[0].review.status;
  assert.equal(await seen(), 'APPROVED');

  // The key file is lost, and the stored value is not the one this server opened.
  fs.renameSync(keyFile, `${keyFile}.lost`);
  await api.database.query(`UPDATE service_settings SET value = value || '{"v":2}'::jsonb WHERE jsonb_typeof(value) = 'object'`);
  assert.equal((await call('GET')).json.connection.source, 'UNREADABLE');
  assert.deepEqual([(await call('PUT', input({ kakaoPfId: 'PFchannel2' }))).status, await seen()], [200, 'CHANNEL_CHANGED']);
  assert.deepEqual([(await call('PUT', input())).status, await seen()], [200, 'APPROVED'], 'back on the first channel its approval counts again');
  assert.equal((await call('DELETE')).status, 200);
});

test('the supplier not answering is not a wrong key', async () => {
  const connection = createSolapiProvider({ configured: true, apiKey: 'x', apiSecret: 'y', host: 'http://127.0.0.1:1' });
  assert.equal((await connection.call('/messages/v4/list')).reason, 'TRANSPORT');
});
