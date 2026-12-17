'use strict';

// 독립 스크린 시험이 함께 쓰는 도우미: 허브 설정을 줄인 하네스, 행사·참가자 기본 상태, 실제 명령 호출, SSE 수신기.
// 기본 상태(행사·참가자·계정)는 다른 PG 시험처럼 처음 한 번만 넣고, 그 뒤의 모든 상태 변화는 실제 명령으로 일으킨다.

const crypto = require('node:crypto');
const http = require('node:http');
const {
  startApiHarness, insertAccount, insertEvent, insertMembership, insertAssignment, sessionCookie, requestJson, LEGACY_ORG,
} = require('./postgres-api-server.cjs');

// 시험 기본: 속도 제한과 통신 기록 스로틀을 끈다(각 시험이 필요할 때만 되살린다). 디바운스는 운영 값 그대로.
const QUIET_HUB = Object.freeze({ rateLimit: false, presenceThrottleMs: 0, boardThrottleMs: 0 });

function startScreenHarness(screenHub = {}) {
  return startApiHarness({ screenHub: { ...QUIET_HUB, ...screenHub } });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const randomId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);
// 조건이 참이 될 때까지 짧게 반복해 확인한다(고정 sleep 대신). 끝내 안 되면 마지막 값을 담아 실패한다.
async function until(read, accept = Boolean, { timeoutMs = 5000, stepMs = 25, label = 'condition' } = {}) {
  const startedAt = Date.now();
  let value;
  for (;;) {
    value = await read();
    if (accept(value)) return value;
    if (Date.now() - startedAt > timeoutMs) throw new Error(`timeout waiting for ${label}; last value ${JSON.stringify(value)}`);
    await sleep(stepMs);
  }
}
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

// 체크인 행의 key: 명령 id(영수증 키)를 그대로 내보내지 않도록 서버가 해시한다.
const checkKey = (checkId) => sha256(String(checkId)).slice(0, 16);

function person(eventId, name, extra = {}) {
  const seed = randomId();
  return {
    id: `person-${seed}`, name, phone: `010${String(Math.floor(10000000 + Math.random() * 89999999))}`,
    email: `p-${seed}@private-mail.test`, company: `${name}컴퍼니`, group: '일반', status: 'APPROVED',
    inside: false, everIn: false, revoked: false,
    ticket: `ET:${eventId}:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: new Date(Date.now() + 10 * 86400000).toISOString(), paymentStatus: 'FREE',
    answers: { secretnote: `비밀답-${seed}` }, consent: null, createdAt: new Date().toISOString(), ...extra,
  };
}

// 한 시험 파일 안에서 행사를 여러 개 만든다. 계정은 파일이 한 번 만들어 둔다.
function createWorld(harness) {
  const suffix = randomId();
  const ids = { owner: `sc-owner-${suffix}`, manager: `sc-manager-${suffix}`, programs: `sc-programs-${suffix}`, settings: `sc-settings-${suffix}`,
    staff: `sc-staff-${suffix}`, other: `sc-other-${suffix}` };
  const cookies = {};
  let counter = 0;
  const world = {
    ids, cookies, suffix,
    async init() {
      for (const [key, role] of [['owner', 'AGENCY'], ['manager', 'MANAGER'], ['programs', 'MANAGER'], ['settings', 'MANAGER'], ['staff', 'STAFF'], ['other', 'MANAGER']]) {
        await insertAccount(harness.database, { orgId: LEGACY_ORG, id: ids[key], role, name: key, email: `${ids[key]}@example.test` });
        cookies[key] = await sessionCookie(harness, ids[key]);
      }
    },
    // 행사 하나: 입장 데스크 둘과 퇴장 데스크 하나는 desk.save 명령으로 만든다.
    async event({ stage = 'LIVE', features = ['screen'], people = [], name = '스크린 시험 행사', desks = true, grant = true, extraWorkspace = {} } = {}) {
      counter += 1;
      const id = `sc-${counter}-${suffix}`;
      const participants = people.map((item) => (typeof item === 'function' ? item(id) : item));
      await insertEvent(harness.database, {
        orgId: LEGACY_ORG, id, slug: id,
        payload: { id, slug: id, name, date: '2026-12-20', start: '09:00', end: '17:00', capacity: 100, stage, features },
        workspace: { participants, desks: [], booths: [], assignments: [], checks: [], visits: [], audit: [], ...extraWorkspace },
      });
      if (grant) {
        await insertMembership(harness.database, ids.manager, id, ['all']);
        await insertMembership(harness.database, ids.programs, id, ['programs']);
        await insertMembership(harness.database, ids.settings, id, ['settings']);
      }
      const event = { id, slug: id, participants, desks: {} };
      if (desks) {
        for (const [key, body] of [['in1', { name: '입구 A', action: 'IN' }], ['in2', { name: '입구 B', action: 'IN' }], ['out', { name: '퇴장', action: 'OUT' }]]) {
          const saved = await world.run('manager', event, 'desk.save', { ...body, mode: 'desk', open: true });
          if (saved.status !== 201) throw new Error(`desk.save ${saved.status} ${JSON.stringify(saved.json)}`);
          event.desks[key] = saved.json.desk.id;
        }
      }
      return event;
    },
    // 실제 명령 한 번. 같은 commandId로 다시 보내면 재전송이다.
    run(actor, event, command, payload = {}, { id = `cmd-${crypto.randomUUID()}` } = {}) {
      return requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
        method: 'POST', cookie: cookies[actor], body: { commandId: id, command, payload },
      });
    },
    async scan(event, deskKey, participant, actor = 'manager') {
      const result = await world.run(actor, event, 'check.scan', { deskId: event.desks[deskKey], ticket: participant.ticket });
      if (result.status !== 200) throw new Error(`check.scan ${result.status} ${JSON.stringify(result.json)}`);
      return result;
    },
    // 스크린을 만들고 { screen, token }을 돌려준다.
    async screen(event, name, content, actor = 'manager') {
      const created = await world.run(actor, event, 'screen.create', { name, ...(content ? { content } : {}) });
      if (created.status !== 201) throw new Error(`screen.create ${created.status} ${JSON.stringify(created.json)}`);
      return { screen: created.json.screen, token: created.json.access.token, body: created.json };
    },
    async readScreens(event, actor = 'manager') {
      return requestJson(harness.baseUrl, `/api/events/${event.id}/screens`, { cookie: cookies[actor] });
    },
    async workspace(event) {
      const found = await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [event.id]);
      return found.rows[0].payload;
    },
  };
  return world;
}

function getScreen(harness, token, suffix = '') {
  return requestJson(harness.baseUrl, `/api/public/screens/${token}${suffix}`);
}

// 서버 쪽 응답 본문을 받지 않고 상태·머리글만 필요할 때.
async function rawGet(harness, path, headers = {}) {
  const response = await fetch(`${harness.baseUrl}${path}`, { headers: { connection: 'close', ...headers } });
  const text = await response.text();
  return { status: response.status, headers: response.headers, text };
}

// SSE 수신기. frames: [{ id, event, data, retry }]
function openStream(harness, token, { extraPath = '/stream' } = {}) {
  const url = new URL(`${harness.baseUrl}/api/public/screens/${token}${extraPath}`);
  return new Promise((resolve, reject) => {
    const request = http.get(url, { agent: false, headers: { accept: 'text/event-stream' } }, (response) => {
      const stream = {
        status: response.statusCode, headers: response.headers, frames: [], raw: '', ended: false, body: '', request, response,
        waiters: [],
        // 지금까지 + 앞으로 오는 프레임 중 조건에 맞는 첫 것. from은 이미 본 프레임 수.
        waitFor(predicate, timeoutMs = 3000, from = 0) {
          return new Promise((done, fail) => {
            const check = () => {
              const found = stream.frames.slice(from).find(predicate);
              if (found) { done(found); return true; }
              return false;
            };
            if (check()) return;
            const timer = setTimeout(() => {
              stream.waiters = stream.waiters.filter((item) => item !== waiter);
              fail(new Error(`timeout waiting for frame; got ${JSON.stringify(stream.frames.slice(from).map((frame) => frame.event || 'retry'))}`));
            }, timeoutMs);
            const waiter = () => { if (check()) { clearTimeout(timer); stream.waiters = stream.waiters.filter((item) => item !== waiter); } };
            stream.waiters.push(waiter);
          });
        },
        // 앞으로 ms 동안 조건에 맞는 프레임이 없어야 한다(있으면 그 프레임을 돌려준다).
        async expectNone(predicate, ms, from = stream.frames.length) {
          await sleep(ms);
          return stream.frames.slice(from).find(predicate) || null;
        },
        waitEnd(timeoutMs = 3000) {
          return new Promise((done, fail) => {
            if (stream.ended) return done(true);
            const timer = setTimeout(() => fail(new Error('stream did not end')), timeoutMs);
            stream.waiters.push(() => { if (stream.ended) { clearTimeout(timer); done(true); } });
          });
        },
        close() { request.destroy(); },
      };
      const notify = () => { for (const waiter of [...stream.waiters]) waiter(); };
      if (response.statusCode !== 200) {
        response.setEncoding('utf8');
        response.on('data', (chunk) => { stream.body += chunk; });
        response.on('end', () => { stream.ended = true; try { stream.json = JSON.parse(stream.body); } catch { stream.json = null; } resolve(stream); });
        return;
      }
      response.setEncoding('utf8');
      let buffer = '';
      response.on('data', (chunk) => {
        stream.raw += chunk;
        buffer += chunk;
        let split;
        while ((split = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          const frame = { receivedAt: Date.now() };
          for (const line of block.split('\n')) {
            if (line.startsWith('id: ')) frame.id = line.slice(4);
            else if (line.startsWith('event: ')) frame.event = line.slice(7);
            else if (line.startsWith('retry: ')) frame.retry = Number(line.slice(7));
            else if (line.startsWith('data: ')) { try { frame.data = JSON.parse(line.slice(6)); } catch { frame.data = line.slice(6); } }
          }
          stream.frames.push(frame);
        }
        notify();
      });
      const finish = () => { stream.ended = true; notify(); };
      response.on('end', finish);
      response.on('close', finish);
      response.on('error', finish);
      resolve(stream);
    });
    request.on('error', (error) => { if (error.code !== 'ECONNRESET') reject(error); });
  });
}

// 계약 모양: 키 집합과 값의 종류만 본다(값 자체는 시험마다 다르다). 배열은 첫 원소 모양.
function shapeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.length ? [shapeOf(value[0])] : [];
  if (typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, shapeOf(value[key])]));
  return typeof value;
}

// 값에서 문자열·키를 모두 모은다(개인정보 전수 검사용).
function everyString(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => everyString(item, out));
  else if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) { out.push(key); everyString(value[key], out); }
  }
  return out;
}

module.exports = {
  LEGACY_ORG, QUIET_HUB, until, checkKey, sleep, randomId, sha256, person, createWorld, startScreenHarness, getScreen, rawGet, openStream,
  shapeOf, everyString, insertAssignment, requestJson,
};
