'use strict';

// 문자·알림톡 연결 (2026-12-28 owner: 솔라피 API 키를 화면에서 입력). The supplier credentials typed in 「팀 › 연동 상태」 are kept
// encrypted in service_settings and win over the server's own SOLAPI_* values; without a saved connection those
// environment values apply as before. A change takes effect at once, without a restart.
//
// A saved connection that cannot be opened is not the same as none (2026-12-29): nothing is connected then. The server's own
// values belong to another account, so they take over only when the owner takes the saved connection away.
//
// Rules: the secret never leaves the server again (not in an answer, a log or an error); only the owner of the service
// organization may read or change the connection, because other organizations do not send through it; nothing is saved
// before the supplier accepted the key.

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const messaging = require('./messaging');
const solapi = require('./messaging-solapi');
const { LEGACY_ORG_ID, resolveActorOrg } = require('./tenancy');
const { sendJson, readJsonBody, failureMessage } = require('./http');

const SETTING = 'messaging';
const KEY_FILE = '.eventouch-secret-key';
// The other supplier the server can be set up with (messaging.js); it must not step in for an unreadable connection either.
const OTHER_SUPPLIER = ['EVENTOUCH_MESSAGING_ENDPOINT', 'EVENTOUCH_MESSAGING_TOKEN', 'EVENTOUCH_MESSAGING_SENDER'];
const FIELDS = { SOLAPI_API_KEY: 'apiKey', SOLAPI_API_SECRET: 'apiSecret', SOLAPI_SENDER: 'sender', SOLAPI_KAKAO_PFID: 'kakaoPfId' };

const fail = (status, message, field) => Object.assign(new Error(message), { status, ...(field ? { field } : {}) });

function createMessagingConnection(database, { env = process.env, storageDir } = {}) {
  let saved = null;
  let sealed = ''; // the stored value `saved` was opened from
  let savedAt = null;
  let savedBy = '';
  let unreadable = false;
  let cached = null;

  // The server's environment with the saved connection on top: every reader of SOLAPI_* sees one and the same connection.
  const liveEnv = new Proxy(env, {
    get(target, key) {
      const field = typeof key === 'string' && Object.hasOwn(FIELDS, key) ? FIELDS[key] : null;
      if (saved && field) return saved[field];
      return unreadable && (field || OTHER_SUPPLIER.includes(key)) ? '' : target[key];
    },
  });
  const active = () => {
    if (!cached || cached.saved !== saved || cached.unreadable !== unreadable) {
      cached = { saved, unreadable, provider: messaging.activeProvider(liveEnv) };
    }
    return cached.provider;
  };
  // Handed out once at start-up; it always speaks through the connection of this moment.
  const provider = new Proxy({}, { get: (_target, key) => active()[key], has: (_target, key) => key in active() });

  const keyPath = () => path.join(path.resolve(storageDir || env.STORAGE_DIR || path.join(__dirname, '../data/storage')), KEY_FILE);
  // The key that locks the saved secret lives beside the uploaded files, outside the database.
  async function secretKey({ create = false } = {}) {
    const file = keyPath();
    if (create) {
      await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await fs.writeFile(file, crypto.randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }).catch((error) => { if (error.code !== 'EEXIST') throw error; });
    }
    const key = Buffer.from((await fs.readFile(file, 'utf8')).trim(), 'hex');
    if (key.length !== 32) throw new Error('secret key file is not valid');
    return key;
  }
  function seal(key, record) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(SETTING));
    const data = Buffer.concat([cipher.update(JSON.stringify(record), 'utf8'), cipher.final()]);
    return { v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
  }
  function open(key, box) {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
    decipher.setAAD(Buffer.from(SETTING));
    decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8'));
  }

  // Reads the saved connection (at start-up, and now and then for a change made through another server). One read at a
  // time: a slow one that began before a change must not bring the old connection back.
  let reading = Promise.resolve();
  function load() {
    reading = reading.catch(() => undefined).then(read);
    return reading;
  }
  async function read() {
    const row = (await database.query(
      `SELECT s.value, s.updated_at, a.name FROM service_settings s LEFT JOIN accounts a ON a.id = s.updated_by WHERE s.key = $1`, [SETTING]
    )).rows[0];
    const stored = row ? JSON.stringify(row.value) : '';
    let next = null;
    let failed = false;
    if (row) {
      try {
        next = open(await secretKey(), row.value);
      } catch {
        // The key file is out of reach for a moment: the connection in use is still the stored one, so it stays.
        if (saved && stored === sealed) next = saved; else failed = true;
      }
    }
    if (JSON.stringify(next) !== JSON.stringify(saved)) saved = next;
    sealed = next ? stored : '';
    unreadable = failed;
    savedAt = row ? new Date(row.updated_at).toISOString() : null;
    savedBy = row ? String(row.name || '') : '';
  }

  function describe() {
    const config = solapi.providerConfig(liveEnv);
    return {
      source: saved ? 'SAVED' : unreadable ? 'UNREADABLE' : config.configured ? 'SERVER' : 'NONE',
      connected: config.configured,
      alimtalkReady: config.kakaoReady,
      apiKeyEnd: config.apiKey ? config.apiKey.slice(-4) : '',
      sender: config.sender,
      kakaoPfId: config.kakaoPfId,
      updatedAt: savedAt,
      updatedBy: savedBy,
      // Taking the saved connection away goes back to the server's own values, if it has any.
      serverFallback: solapi.providerConfig(env).configured,
    };
  }

  // Key and secret as typed; an empty pair keeps the ones in use (only the number or the channel changes then).
  function credentials(input) {
    const apiKey = String(input.apiKey || '').trim();
    const apiSecret = String(input.apiSecret || '').trim();
    if (!apiKey && !apiSecret) {
      const now = solapi.providerConfig(liveEnv);
      if (now.apiKey && now.apiSecret) return { apiKey: now.apiKey, apiSecret: now.apiSecret };
    }
    if (!/^[A-Za-z0-9]{8,100}$/.test(apiKey)) throw fail(400, 'API Key를 확인하세요. 솔라피에서 만든 영문·숫자 값입니다', 'apiKey');
    if (!/^[A-Za-z0-9]{8,200}$/.test(apiSecret)) throw fail(400, 'API Secret을 확인하세요. 솔라피에서 만든 영문·숫자 값입니다', 'apiSecret');
    return { apiKey, apiSecret };
  }

  // What the supplier knows of this account. Only reads; nothing is sent or changed there.
  async function inspect(pair) {
    const config = { ...pair, sender: '-', kakaoPfId: '', host: solapi.providerConfig(env).host, configured: true, kakaoReady: false };
    const supplier = solapi.createSolapiProvider(config);
    const signIn = await supplier.call('/messages/v4/list', { query: { limit: 1 } });
    if (!signIn.ok) {
      const code = String(signIn.payload?.errorCode || '');
      if (code === 'InvalidApiKey') throw fail(400, '솔라피에 없는 API Key입니다. 다시 복사해 넣으세요', 'apiKey');
      if (code === 'SignatureDoesNotMatch') throw fail(400, 'API Secret이 API Key와 맞지 않습니다. 다시 복사해 넣으세요', 'apiSecret');
      if (signIn.status === 401 || signIn.status === 403) throw fail(400, `솔라피가 이 API Key를 허용하지 않았습니다${signIn.payload?.errorMessage ? `: ${String(signIn.payload.errorMessage).slice(0, 200)}` : ''}`, 'apiKey');
      throw fail(502, '솔라피에 확인하지 못했습니다. 잠시 후 다시 시도하세요');
    }
    const [numbers, channels] = await Promise.all([supplier.call('/senderid/v1/numbers/active'), supplier.call('/kakao/v2/channels', { query: { limit: 100 } })]);
    const listed = numbers.ok ? (Array.isArray(numbers.payload) ? numbers.payload : Object.values(numbers.payload || {}).find(Array.isArray)) : null;
    const senders = Array.isArray(listed)
      ? [...new Set(listed.map((item) => solapi.normalizePhone(typeof item === 'string' ? item : item?.phoneNumber)).filter(Boolean))] : null;
    const found = channels.ok && Array.isArray(channels.payload?.channelList) ? channels.payload.channelList : null;
    return {
      // null: this key may not read the list, so the value is typed by hand.
      senders,
      channels: found ? found.filter((item) => item && typeof item.channelId === 'string').map((item) => ({ id: item.channelId, name: String(item.channelName || item.searchId || item.channelId) })) : null,
    };
  }

  async function save(actorId, input) {
    const pair = credentials(input);
    const sender = solapi.normalizePhone(input.sender);
    if (!/^\d{8,12}$/.test(sender)) throw fail(400, '발신번호를 숫자로 입력하세요', 'sender');
    const kakaoPfId = String(input.kakaoPfId || '').trim();
    if (kakaoPfId && !/^[A-Za-z0-9_-]{4,80}$/.test(kakaoPfId)) throw fail(400, '카카오 채널을 확인하세요', 'kakaoPfId');
    const account = await inspect(pair);
    if (account.senders && !account.senders.includes(sender)) throw fail(400, '솔라피에 등록된 발신번호가 아닙니다. 솔라피에서 먼저 등록하세요', 'sender');
    if (kakaoPfId && account.channels && !account.channels.some((item) => item.id === kakaoPfId)) throw fail(400, '이 솔라피 계정에 연결된 카카오 채널이 아닙니다', 'kakaoPfId');
    let box;
    try { box = seal(await secretKey({ create: true }), { ...pair, sender, kakaoPfId }); } catch { throw fail(503, '연결 정보를 안전하게 저장할 수 없습니다. 서버의 저장 공간을 확인하세요'); }
    await database.query(
      `INSERT INTO service_settings (key, value, updated_at, updated_by) VALUES ($1, $2::jsonb, now(), $3)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [SETTING, JSON.stringify(box), actorId]
    );
    await load();
    return describe();
  }

  async function remove() {
    await database.query('DELETE FROM service_settings WHERE key = $1', [SETTING]);
    await load();
    return describe();
  }

  // GET / PUT / DELETE /api/messaging-connection, POST /api/messaging-connection/options
  async function handle(req, res, urlPath, account) {
    res.setHeader('cache-control', 'no-store');
    try {
      if (!account) throw fail(401, '로그인이 필요합니다');
      const options = urlPath.endsWith('/options');
      const write = req.method !== 'GET';
      if (options ? req.method !== 'POST' : !['GET', 'PUT', 'DELETE'].includes(req.method)) throw fail(405, '지원하지 않는 요청입니다');
      const org = await database.transaction((client) => resolveActorOrg(client, account, { requireHeaders: write }));
      if (org.role !== 'AGENCY' || String(org.orgId) !== String(LEGACY_ORG_ID)) throw fail(403, '문자·알림톡 연결은 서비스 운영 조직의 소유자만 바꿀 수 있습니다');
      if (req.method === 'GET') { await load(); return sendJson(res, 200, { connection: describe() }); }
      if (req.method === 'DELETE') return sendJson(res, 200, { connection: await remove() });
      const input = await readJsonBody(req, 8 * 1024).catch(() => { throw fail(400, '요청 형식을 확인하세요'); });
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, '요청 형식을 확인하세요');
      return options
        ? sendJson(res, 200, await inspect(credentials(input)))
        : sendJson(res, 200, { connection: await save(account.id, input) });
    } catch (error) {
      if (!error.status) require('./request-observability.ts').reportUnexpectedError(req, error);
      return sendJson(res, error.status || 500, {
        error: failureMessage(error, '문자·알림톡 연결을 처리하지 못했습니다'),
        ...(error.field ? { field: error.field } : {}), ...(error.code ? { code: error.code } : {}),
      });
    }
  }

  return { env: liveEnv, provider, load, handle };
}

module.exports = { createMessagingConnection, KEY_FILE };
