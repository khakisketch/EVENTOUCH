#!/usr/bin/env node
'use strict';

// Local-only demo data for walking through the console by hand.
//
// What it adds (org-legacy, additive only; nothing existing is touched):
//   3 clients, 4 demo events (slugs start with "demo-"), a roster, check-in
//   history, notices, schedule, polls/quiz/Q&A, rewards and simulated message
//   records, plus 2 managers and 2 on-site staff accounts.
//
// How: everything goes through the real HTTP API on a local server (commands,
// receipts, audit all apply). Command ids are deterministic, so running the
// script again replays the recorded receipts instead of creating duplicates.
// The only direct database writes are listed under "direct writes" below.
//
// Direct writes (this script's own synthetic rows only):
//   - backdate timestamps: the API stamps "now", so check-ins, audit rows,
//     poll answers, messages and sign-up times of the demo events are set to
//     the story times, plus events.created_at;
//   - refresh-dates: the same story times (demo- events only, only rows inside
//     each event's own story window) move by whole days to follow the new
//     event date; see "Refresh dates" below;
//   - nothing else. Accounts, invitations, assignments and memberships all
//     use the API.
//
// Refresh dates: the demo events are anchored to the day they were seeded, so
// a day later the "live" event is a past one. --refresh-dates re-anchors them
// to today (Asia/Seoul): A = today (09:00-23:30, one session running right now),
// B = today + 11 days, C = the 8th of next month, D = today - 17 days (ended).
// Stage is kept. Event dates and sessions change through the real commands
// (event.update, program.save); only the story timestamps that no command can
// set (check-ins, audit, answers, messages, sign-up times, event.created_at)
// are moved in the database, by the same whole-day shift as the event date.
// The shift is derived from each event's first demo participant, so running it
// twice, or after an interrupted run, moves nothing twice.
//
// Safety: refuses to run unless both DATABASE_URL and the API address point
// at this machine. Never sends a real message: every campaign is created with
// simulate:true (status SIMULATED / manual SCHEDULED).
//
// Usage:
//   DATABASE_URL=postgresql://... \
//   SEED_EMAIL=<org owner login> SEED_PASSWORD=<password> \
//   [SEED_API=http://127.0.0.1:8776] node scripts/seed-local-demo.cjs
//
//   Same environment, only move the existing demo events to today (run this
//   each morning, or whenever the "live" event looks stale):
//   node scripts/seed-local-demo.cjs --refresh-dates
//
//   SEED_TODAY=YYYY-MM-DD overrides "today" (testing). A full run ends with
//   the same refresh.
//
// The org owner must be an AGENCY member of org-legacy. The server should run
// with EVENTOUCH_SMS_MOCK=1.

const { Pool } = require('pg');

const LEGACY_ORG = 'org-legacy';
const API = (process.env.SEED_API || 'http://127.0.0.1:8776').replace(/\/+$/, '');
const DATABASE_URL = String(process.env.DATABASE_URL || '');
const SEED_EMAIL = String(process.env.SEED_EMAIL || '');
const SEED_PASSWORD = String(process.env.SEED_PASSWORD || '');
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

function refuse(message) {
  process.stderr.write(`seed-local-demo: ${message}\n`);
  process.exit(2);
}

function hostOf(url, label) {
  try {
    return new URL(url).hostname;
  } catch {
    return refuse(`${label} is missing or not a URL`);
  }
}

function assertLocalEnvironment() {
  if (!LOCAL_HOSTS.has(hostOf(DATABASE_URL, 'DATABASE_URL'))) refuse('DATABASE_URL must point at 127.0.0.1 or localhost');
  if (!LOCAL_HOSTS.has(hostOf(API, 'SEED_API'))) refuse('SEED_API must point at 127.0.0.1 or localhost');
  if (!SEED_EMAIL || !SEED_PASSWORD) refuse('set SEED_EMAIL and SEED_PASSWORD (an AGENCY member of org-legacy)');
}

// ---------------------------------------------------------------------------
// Time helpers. Everything is Korean local time; the API stamps "now", so the
// script keeps its own virtual clock per command id and applies it afterwards.
// ---------------------------------------------------------------------------

const TODAY = '2026-12-01';
const kst = (date, time = '12:00') => new Date(`${date}T${time.length === 5 ? `${time}:00` : time}+09:00`).toISOString();
const addMin = (iso, minutes) => new Date(Date.parse(iso) + minutes * 60000).toISOString();

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

class Session {
  constructor(label) { this.label = label; this.cookie = ''; }
  async login(email, password) {
    const res = await fetch(`${API}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, status: res.status, body };
    this.cookie = res.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ');
    this.user = body.user;
    return { ok: true, user: body.user };
  }
}

async function http(method, path, { session, body, bearer } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (session && session.cookie) headers.cookie = session.cookie;
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  const res = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  return { status: res.status, ok: res.ok, body: json };
}

const stats = { commands: 0 };
const clocks = new Map(); // eventId -> Map(commandId or entity id -> ISO time)
let currentTime = kst('2026-11-01', '09:00');

async function command(session, eventId, name, payload, { id, assignmentId, bearer, entity } = {}) {
  if (!id) throw new Error(`command ${name} needs a deterministic id`);
  const body = { commandId: id, command: name, payload: payload || {} };
  if (assignmentId) body.assignmentId = assignmentId;
  const res = await http('POST', `/api/events/${encodeURIComponent(eventId)}/commands`, { session, body, bearer });
  stats.commands += 1;
  if (!res.ok) {
    const detail = res.body && (res.body.error || res.body.raw) || JSON.stringify(res.body);
    throw new Error(`${name} (${id}) -> ${res.status} ${detail}`);
  }
  if (!clocks.has(eventId)) clocks.set(eventId, new Map());
  clocks.get(eventId).set(id, currentTime);
  if (entity) clocks.get(eventId).set(entity, currentTime);
  return res.body;
}

// ---------------------------------------------------------------------------
// Fictional people and companies
// ---------------------------------------------------------------------------

const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '류', '홍'];
const GIVEN = ['민준', '서연', '지우', '하준', '서윤', '도윤', '예린', '시우', '지호', '수아', '주원', '하윤', '건우', '지민', '현우', '지안', '유진', '은서', '준서', '소율',
  '태윤', '다은', '승현', '채원', '정민', '나연', '재원', '윤서', '동현', '보람', '세훈', '아린', '영호', '미소', '성민', '혜원', '진우', '가은', '상우', '유나'];
const COMPANIES = ['누리소프트', '다온시스템즈', '푸른솔네트웍스', '미래아이티', '하늘정보통신', '코어랩', '새빛데이터', '온누리테크', '라온웍스', '바른컨설팅',
  '아라클라우드', '가온로보틱스', '비전스퀘어', '해솔미디어', '미르시큐리티', '다솜커머스'];
const JOBS = ['개발', '기획', '디자인', '데이터', '운영·기타'];

function makePeople(count, seed, phoneBase, { groups = [], tag }) {
  const random = rng(seed);
  const used = new Set();
  const people = [];
  for (let i = 0; i < count; i += 1) {
    let name;
    do {
      name = SURNAMES[Math.floor(random() * SURNAMES.length)] + GIVEN[Math.floor(random() * GIVEN.length)];
    } while (used.has(name));
    used.add(name);
    const group = (groups.find((item) => i >= item.from && i < item.to) || {}).name || '일반';
    people.push({
      index: i,
      name,
      phone: `010-0000-${String(phoneBase + i).padStart(4, '0')}`,
      email: `${tag}${String(i + 1).padStart(3, '0')}@example.com`,
      company: COMPANIES[Math.floor(random() * COMPANIES.length)],
      group,
      answers: { job: JOBS[Math.floor(random() * JOBS.length)] },
    });
  }
  return people;
}

const digitsOf = (phone) => String(phone).replace(/\D/g, '');

// ---------------------------------------------------------------------------
// Direct database helpers (backdating only)
// ---------------------------------------------------------------------------

let pool;

async function applyClock(eventId, createdAtByPhone) {
  const clock = clocks.get(eventId) || new Map();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const row = (await client.query('SELECT payload FROM event_workspaces WHERE event_id = $1 FOR UPDATE', [eventId])).rows[0];
    if (!row) throw new Error(`workspace missing for ${eventId}`);
    const ws = row.payload;
    const set = (item, key, id) => { if (item && clock.has(id)) item[key] = clock.get(id); };
    for (const check of ws.checks || []) set(check, 'at', check.id);
    for (const entry of ws.audit || []) set(entry, 'at', entry.id);
    for (const item of ws.responses || []) set(item, 'at', item.id);
    for (const item of ws.questions || []) set(item, 'at', item.id);
    for (const item of ws.notices || []) set(item, 'at', item.id);
    for (const item of ws.rewards || []) {
      set(item, 'at', item.id);
      if (item.claim && clock.has(item.id)) item.claim.at = clock.get(item.id);
    }
    for (const item of ws.messages || []) {
      set(item, 'at', item.id);
      for (const delivery of item.deliveries || []) if (clock.has(item.id)) delivery.at = clock.get(item.id);
    }
    for (const item of ws.reports || []) {
      if (clock.has(item.id)) { item.createdAt = clock.get(item.id); if (item.publishedAt) item.publishedAt = addMin(clock.get(item.id), 20); }
    }
    for (const person of ws.participants || []) {
      const when = createdAtByPhone.get(digitsOf(person.phone));
      if (when) person.createdAt = when;
    }
    await client.query('UPDATE event_workspaces SET payload = $2::jsonb, revision = revision + 1, updated_at = now() WHERE event_id = $1', [eventId, JSON.stringify(ws)]);
    for (const check of ws.checks || []) {
      if (clock.has(check.id)) await client.query('UPDATE checkin_records SET at = $2 WHERE id = $1 AND event_id = $3', [check.id, clock.get(check.id), eventId]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function setEventCreatedAt(eventId, iso) {
  await pool.query('UPDATE events SET created_at = $2 WHERE id = $1', [eventId, iso]);
}

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

async function runOps(ops) {
  const ordered = ops.map((op, index) => ({ ...op, index })).sort((a, b) => Date.parse(a.t) - Date.parse(b.t) || a.index - b.index);
  for (const op of ordered) {
    currentTime = op.t;
    await op.fn();
  }
}

async function loadParticipants(session, eventId) {
  const res = await http('GET', `/api/events/${encodeURIComponent(eventId)}/bootstrap`, { session });
  if (!res.ok) throw new Error(`bootstrap ${eventId} -> ${res.status}`);
  const ws = res.body.state.workspaces[eventId];
  const byPhone = new Map();
  for (const person of ws.participants) byPhone.set(digitsOf(person.phone), person);
  return { ws, byPhone };
}

async function ensureAccount(owner, { email, name, role, password, eventId, tag }) {
  const probe = new Session(email);
  const first = await probe.login(email, password);
  if (first.ok) return { session: probe, created: false, id: probe.user.id };
  const invite = await http('POST', '/api/auth/invitations', {
    session: owner, body: { commandId: `demo-invite-${tag}`, name, email, role, ...(eventId ? { eventId } : {}) },
  });
  if (!invite.ok) throw new Error(`invitation ${email} -> ${invite.status} ${invite.body.error || ''} (an existing account with another password? remove nothing; fix SEED data or password)`);
  const accept = await http('POST', `/api/auth/invitations/${encodeURIComponent(invite.body.token)}/accept`, { body: { password } });
  if (!accept.ok) throw new Error(`accept ${email} -> ${accept.status} ${accept.body.error || ''}`);
  const second = new Session(email);
  const logged = await second.login(email, password);
  if (!logged.ok) throw new Error(`login ${email} after accept -> ${logged.status}`);
  return { session: second, created: true, id: second.user.id };
}

const PEOPLE_ACCOUNTS = [
  { tag: 'manager1', email: 'demo-manager1@example.com', name: '박지훈', role: 'MANAGER', password: 'Demo-mgr1-4821' },
  { tag: 'manager2', email: 'demo-manager2@example.com', name: '최예린', role: 'MANAGER', password: 'Demo-mgr2-7305' },
  { tag: 'staff1', email: 'demo-staff1@example.com', name: '이도현', role: 'STAFF', password: 'Demo-stf1-5139' },
  { tag: 'staff2', email: 'demo-staff2@example.com', name: '정수빈', role: 'STAFF', password: 'Demo-stf2-9267' },
];

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  assertLocalEnvironment();
  pool = new Pool({ connectionString: DATABASE_URL, max: 2 });
  const owner = new Session('owner');
  const login = await owner.login(SEED_EMAIL, SEED_PASSWORD);
  if (!login.ok) throw new Error(`login failed (${login.status}); check SEED_EMAIL / SEED_PASSWORD`);
  if (owner.user.organizationId !== LEGACY_ORG || owner.user.role !== 'AGENCY') {
    throw new Error(`the seed account must be an AGENCY member of ${LEGACY_ORG}`);
  }
  if (process.argv.includes('--refresh-dates')) {
    for (const line of await refreshDates(owner)) process.stdout.write(`${line}\n`);
    await pool.end();
    return;
  }
  const summary = [];

  // ---- clients -------------------------------------------------------------
  const clientDefs = [
    { key: 'hanbit', name: '한빛전자', contact: '김현준 팀장', email: 'hyunjun.kim@example.com' },
    { key: 'green', name: '그린에너지솔루션', contact: '이소영 매니저', email: 'soyoung.lee@example.com' },
    { key: 'seoul', name: '서울디자인재단', contact: '박진아 주임', email: 'jina.park@example.com' },
  ];
  const clients = {};
  for (const def of clientDefs) {
    const res = await http('POST', '/api/clients', { session: owner, body: { commandId: `demo-client-${def.key}`, name: def.name, contact: def.contact, email: def.email } });
    if (!res.ok) throw new Error(`client ${def.name} -> ${res.status} ${res.body.error || ''}`);
    clients[def.key] = res.body.client.id;
  }

  // ---- team accounts -------------------------------------------------------
  // Events are created first (managers/staff attach to them), accounts after.
  async function createEvent(def) {
    const res = await http('POST', '/api/events', { session: owner, body: { commandId: `demo-event-${def.key}`, ...def.basics, clientId: clients[def.client] } });
    if (!res.ok) throw new Error(`event ${def.key} -> ${res.status} ${res.body.error || ''}`);
    return res.body.event.id;
  }

  const defs = {
    a: { key: 'a', client: 'hanbit', basics: { name: '2026 겨울 개발자 컨퍼런스', slug: 'demo-winter-devcon', date: TODAY, start: '10:00', end: '22:00', capacity: 200, format: 'hybrid' } },
    b: { key: 'b', client: 'green', basics: { name: '신제품 런칭 쇼케이스', slug: 'demo-launch-showcase', date: '2026-12-12', start: '14:00', end: '18:00', capacity: 150, format: 'offline' } },
    c: { key: 'c', client: 'seoul', basics: { name: '2027 신년 하례회', slug: 'demo-newyear-2027', date: '2027-01-08', start: '11:00', end: '14:00', capacity: 80, format: 'offline' } },
    d: { key: 'd', client: 'green', basics: { name: '가을 파트너 데이', slug: 'demo-autumn-partner-day', date: '2026-11-14', start: '09:30', end: '18:00', capacity: 120, format: 'offline' } },
  };
  const ids = {};
  for (const key of Object.keys(defs)) ids[key] = await createEvent(defs[key]);
  await setEventCreatedAt(ids.d, kst('2026-10-20', '10:00'));
  await setEventCreatedAt(ids.a, kst('2026-11-10', '10:00'));
  await setEventCreatedAt(ids.b, kst('2026-11-20', '10:00'));
  await setEventCreatedAt(ids.c, kst('2026-11-28', '10:00'));

  const team = {};
  for (const account of PEOPLE_ACCOUNTS) {
    team[account.tag] = await ensureAccount(owner, { ...account, eventId: account.tag === 'manager1' ? ids.a : undefined });
  }
  const member = async (tag, eventKey, write) => {
    const res = await http('POST', `/api/events/${encodeURIComponent(ids[eventKey])}/members`, {
      session: owner, body: { commandId: `demo-member-${tag}-${eventKey}`, accountId: team[tag].id, ...(write ? { write } : {}) },
    });
    if (!res.ok) throw new Error(`member ${tag}/${eventKey} -> ${res.status} ${res.body.error || ''}`);
  };
  await member('manager1', 'b');
  await member('manager1', 'd');
  await member('manager2', 'b', ['participants', 'page', 'messages']);
  await member('manager2', 'c');

  summary.push(await seedEventA(owner, team, ids.a, clients));
  summary.push(await seedEventB(owner, ids.b));
  summary.push(await seedEventC(owner, ids.c));
  summary.push(await seedEventD(owner, ids.d));
  summary.push(...await refreshDates(owner));

  // ---- report ----------------------------------------------------------------
  process.stdout.write(`\nseed-local-demo finished: ${stats.commands} commands\n`);
  for (const line of summary) process.stdout.write(`${line}\n`);
  await pool.end();
}

// ---------------------------------------------------------------------------
// Event A: today's live conference
// ---------------------------------------------------------------------------

async function seedEventA(owner, team, eventId, clients) {
  const tag = 'a';
  const date = TODAY;
  const cid = (name) => `demo-${tag}-${name}`;
  const people = makePeople(120, 20261201, 1001, {
    tag: 'devcon', groups: [{ from: 0, to: 8, name: '연사' }, { from: 8, to: 20, name: 'VIP' }],
  });
  const pendingIdx = [95, 102, 111];
  const cancelledIdx = [99, 117];
  // Entrants: all speakers and VIPs, plus ordinary attendees; never pending/cancelled.
  const excluded = new Set([...pendingIdx, ...cancelledIdx]);
  const eligible = people.filter((p) => !excluded.has(p.index));
  const random = rng(77);
  const entrants = [...eligible.slice(0, 20), ...eligible.slice(20).sort(() => random() - 0.5).slice(0, 50)];
  const entrantTimes = [];
  const inRand = rng(4242);
  const between = (from, to) => addMin(kst(date, from), Math.floor(inRand() * ((Date.parse(kst(date, to)) - Date.parse(kst(date, from))) / 60000)));
  for (let i = 0; i < entrants.length; i += 1) {
    const slot = i < 40 ? ['09:35', '10:20'] : i < 54 ? ['10:20', '12:30'] : i < 64 ? ['13:15', '14:30'] : ['14:30', '19:30'];
    entrantTimes.push(between(slot[0], slot[1]));
  }
  const entries = entrants.map((person, i) => ({ person, t: entrantTimes[i] })).sort((x, y) => Date.parse(x.t) - Date.parse(y.t));
  // Lunch-out / re-entry and afternoon leavers, chosen among early entrants.
  const early = entries.slice(0, 40);
  const lunchOut = early.filter((_, i) => i % 6 === 2).slice(0, 6);
  const leavers = early.filter((_, i) => i % 9 === 4).slice(0, 4);
  const events = entries.map((entry, i) => ({ type: 'IN', person: entry.person, t: entry.t, seq: `in-${i}` }));
  lunchOut.forEach((entry, i) => {
    events.push({ type: 'OUT', person: entry.person, t: addMin(kst(date, '12:05'), i * 7), seq: `lunch-out-${i}` });
    if (i < 4) events.push({ type: 'IN', person: entry.person, t: addMin(kst(date, '13:00'), i * 9), seq: `lunch-in-${i}` });
  });
  leavers.forEach((entry, i) => events.push({ type: 'OUT', person: entry.person, t: addMin(kst(date, '16:40'), i * 55), seq: `leave-${i}` }));
  events.sort((x, y) => Date.parse(x.t) - Date.parse(y.t));

  const ops = [];
  const at = (t, fn) => ops.push({ t, fn });
  let setupClock = Date.parse(kst('2026-11-10', '10:30'));
  const setup = (fn) => { setupClock += 11 * 60000; at(new Date(setupClock).toISOString(), fn); };
  const desks = {};
  const assignments = {};
  const state = { byPhone: new Map() };
  const refresh = async () => { state.byPhone = (await loadParticipants(owner, eventId)).byPhone; };
  const person = (p) => state.byPhone.get(digitsOf(p.phone));

  setup(() => command(owner, eventId, 'event.features', { features: ['poll', 'quiz', 'qa', 'draw', 'survey', 'venue', 'screen', 'reward'] }, { id: cid('features') }));
  setup(() => command(owner, eventId, 'venue.save', {
    name: '모아 컨벤션홀 3층 그랜드홀', address: '서울특별시 성동구 데모로 123', directions: '지하철 2호선 가상역 3번 출구에서 도보 5분. 지하 주차장은 행사 등록 차량에 한해 3시간 무료입니다.',
    contact: '현장 운영팀 010-0000-0100', description: '메인 무대는 3층 그랜드홀, 세션 B 트랙은 2층 라운지에서 진행됩니다.',
  }, { id: cid('venue') }));
  setup(() => command(owner, eventId, 'contact.save', { participantContact: '현장 문의: 운영팀 010-0000-0100 · demo-ops@example.com' }, { id: cid('contact') }));
  setup(() => command(owner, eventId, 'group.save', { name: '연사' }, { id: cid('group-speaker') }).catch((error) => { if (!/이미 등록된 그룹/.test(error.message)) throw error; }));
  setup(() => command(owner, eventId, 'field.save', { id: 'job', label: '직군', type: 'select', options: JOBS, required: false }, { id: cid('field-job') }));
  const programs = [
    ['오프닝 & 키노트: 2026, 개발자가 마주한 변화', '10:30', '11:00', '3층 그랜드홀', '올해 개발 현장의 변화를 짚어 보는 오프닝 키노트입니다.'],
    ['AI 에이전트를 서비스에 붙일 때 겪는 일들', '11:10', '12:00', '3층 그랜드홀', '운영 중인 서비스에 에이전트를 붙이며 얻은 시행착오를 공유합니다.'],
    ['플랫폼 엔지니어링 도입기', '13:30', '14:20', '2층 라운지', '작은 팀이 내부 개발자 플랫폼을 만들며 정한 기준과 결과를 이야기합니다.'],
    ['웹 성능, 숫자로 말하기', '14:40', '15:30', '2층 라운지', '측정 지표를 팀의 공통 언어로 만든 사례를 소개합니다.'],
    ['커뮤니티 라이트닝 토크 & 데모', '18:30', '21:00', '3층 그랜드홀', '참가자 8팀이 5분씩 발표하는 오픈 무대입니다.'],
    ['네트워킹 파티', '21:00', '22:00', '1층 로비', '가벼운 음료와 함께 연사, 참가자와 자유롭게 이야기하세요.'],
  ];
  programs.forEach(([title, start, end, place, description], i) => setup(() => command(owner, eventId, 'program.save', {
    id: `demo-a-session-${i + 1}`, title, date, start, end, place, description, published: true,
  }, { id: cid(`program-${i + 1}`) })));
  const notices = [
    ['demo-a-notice-1', '입장 방법과 명찰 수령 안내', '행사장 1층 정문에서 신청 완료 문자(QR 티켓)를 보여주시면 명찰을 받을 수 있습니다. 오전 9시 30분부터 입장이 시작되며, 혼잡 시간대(10시 전후)에는 입장 데스크 두 곳을 모두 운영합니다.', true],
    ['demo-a-notice-2', '점심 및 식사 장소 안내', '점심은 12시부터 2층 라운지에서 제공됩니다. 식사 후 재입장은 명찰을 보여주시면 가능합니다. 저녁 네트워킹 파티는 21시에 1층 로비에서 시작합니다.', false],
  ];
  notices.forEach(([id, title, body, pinned], i) => setup(() => command(owner, eventId, 'notice.save', { id, title, body, pinned, published: true }, { id: cid(`notice-${i + 1}`), entity: id })));
  setup(() => command(owner, eventId, 'branding.save', { tagline: '개발자가 개발자에게 전하는 하루, 2026 겨울 개발자 컨퍼런스' }, { id: cid('branding') }));
  setup(() => command(owner, eventId, 'attendee.page.save', {
    accent: '#2563EB', intro: '개발자가 개발자에게 전하는 하루. 오늘 일정과 내 입장 티켓을 확인하세요.',
    showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: true,
  }, { id: cid('page-save') }));
  setup(() => command(owner, eventId, 'attendee.page.publish', {}, { id: cid('page-publish') }));

  // roster
  at(kst('2026-11-24', '14:00'), () => command(owner, eventId, 'participant.import', {
    rows: people.map((p) => ({ name: p.name, phone: p.phone, email: p.email, company: p.company, group: p.group, answers: p.answers })),
  }, { id: cid('import') }).then(refresh));
  at(kst('2026-11-24', '14:20'), () => command(owner, eventId, 'form.publish', {}, { id: cid('form-publish') }));
  at(kst('2026-11-26', '09:10'), async () => {
    await refresh();
    await command(owner, eventId, 'participant.status', { ids: pendingIdx.map((i) => person(people[i]).id), status: 'PENDING' }, { id: cid('pending') });
  });
  cancelledIdx.forEach((index, i) => at(kst('2026-11-2' + (7 + i), '16:30'), async () => {
    await refresh();
    await command(owner, eventId, 'participant.status', { ids: [person(people[index]).id], status: 'CANCELLED' }, { id: cid(`cancel-${i}`) });
  }));
  at(kst('2026-11-29', '10:00'), () => command(owner, eventId, 'event.stage', { stage: 'READY' }, { id: cid('stage-ready') }));

  // on-site setup
  at(kst('2026-11-30', '11:00'), async () => {
    const entry = await command(owner, eventId, 'desk.save', { name: '정문 입장 데스크 A', action: 'IN', mode: 'desk' }, { id: cid('desk-in-a') });
    desks.inA = entry.desk.id;
    const entryB = await command(owner, eventId, 'desk.save', { name: '정문 입장 데스크 B', action: 'IN', mode: 'tablet' }, { id: cid('desk-in-b') });
    desks.inB = entryB.desk.id;
    const exit = await command(owner, eventId, 'desk.save', { name: '퇴장 확인 데스크', action: 'OUT', mode: 'desk' }, { id: cid('desk-out') });
    desks.out = exit.desk.id;
    const give = async (tagName, key, desk) => {
      const res = await command(owner, eventId, 'staff.assign', { accountId: team[tagName].id, type: 'DESK', targetId: desk }, { id: cid(`assign-${key}`) });
      assignments[key] = res.assignment.id;
    };
    await give('staff1', 'staff1-in', desks.inA);
    await give('staff2', 'staff2-in', desks.inB);
    await give('staff2', 'staff2-out', desks.out);
  });
  at(kst('2026-11-30', '14:00'), async () => {
    await refresh();
    await command(owner, eventId, 'lucky.config.save', { min: 1, max: 300 }, { id: cid('lucky-config') });
    const lucky = eligible.slice(0, 100).map((p) => person(p).id);
    await command(owner, eventId, 'lucky.preassign', { participantIds: lucky }, { id: cid('lucky-preassign') });
  });
  at(kst(date, '09:20'), () => command(owner, eventId, 'event.stage', { stage: 'LIVE' }, { id: cid('stage-live') }));

  // engagement setup (before the first guests)
  const modules = {};
  at(kst(date, '09:25'), async () => {
    const poll = await command(owner, eventId, 'module.save', {
      id: 'demo-a-poll', type: 'poll', title: '다음 모임에서 가장 보고 싶은 주제는?',
      options: ['AI 에이전트 개발', '플랫폼 엔지니어링', '웹 성능 최적화', '보안과 개인정보'],
    }, { id: cid('poll-save') });
    modules.poll = poll.module.id;
    const quiz = await command(owner, eventId, 'module.save', {
      id: 'demo-a-quiz', type: 'quiz', title: 'HTTP/3가 기반으로 사용하는 전송 프로토콜은?', answer: 'QUIC',
    }, { id: cid('quiz-save') });
    modules.quiz = quiz.module.id;
    const qa = await command(owner, eventId, 'module.save', { id: 'demo-a-qa', type: 'qa', title: '연사에게 질문하기' }, { id: cid('qa-save') });
    modules.qa = qa.module.id;
    for (const [key, status] of [['poll', 'OPEN'], ['quiz', 'OPEN'], ['qa', 'OPEN']]) {
      await command(owner, eventId, 'module.status', { id: modules[key], status }, { id: cid(`${key}-status`) });
    }
  });

  // check-in stream
  let scanNo = 0;
  for (const item of events) {
    scanNo += 1;
    const n = scanNo;
    at(item.t, async () => {
      if (!state.byPhone.size) await refresh();
      const p = person(item.person);
      const useB = n % 2 === 0;
      const key = item.type === 'OUT' ? 'staff2-out' : useB ? 'staff2-in' : 'staff1-in';
      const session = key.startsWith('staff1') ? team.staff1.session : team.staff2.session;
      await command(session, eventId, 'check.scan', {
        deskId: item.type === 'OUT' ? desks.out : useB ? desks.inB : desks.inA, ticket: p.ticket,
      }, { id: cid(`scan-${String(n).padStart(3, '0')}`), assignmentId: assignments[key] });
    });
  }

  // poll / quiz / questions from people already inside by then
  const firstSeen = new Map(entries.map((entry) => [entry.person.index, entry.t]));
  const voters = entries.slice(0, 44);
  const pollOptions = ['AI 에이전트 개발', '플랫폼 엔지니어링', '웹 성능 최적화', '보안과 개인정보'];
  const voteRand = rng(909);
  voters.forEach((entry, i) => {
    const r = voteRand();
    const answer = r < 0.42 ? pollOptions[0] : r < 0.67 ? pollOptions[1] : r < 0.85 ? pollOptions[2] : pollOptions[3];
    const t = addMin(kst(date, '11:20'), Math.floor(voteRand() * 400));
    at(Date.parse(t) > Date.parse(firstSeen.get(entry.person.index)) ? t : addMin(firstSeen.get(entry.person.index), 5), async () => {
      const p = person(entry.person);
      await command(null, eventId, 'response.submit', { moduleId: modules.poll, answer }, { id: cid(`vote-${String(i + 1).padStart(2, '0')}`), bearer: p.ticket });
    });
  });
  const quizRand = rng(31);
  entries.slice(5, 29).forEach((entry, i) => {
    const answer = quizRand() < 0.58 ? 'QUIC' : ['UDP', 'TCP', 'SCTP', 'quic'][Math.floor(quizRand() * 4)];
    const t = addMin(kst(date, '14:05'), Math.floor(quizRand() * 25));
    at(t, async () => {
      const p = person(entry.person);
      await command(null, eventId, 'response.submit', { moduleId: modules.quiz, answer }, { id: cid(`quiz-${String(i + 1).padStart(2, '0')}`), bearer: p.ticket });
    });
  });
  const questions = [
    ['에이전트가 잘못된 답을 냈을 때 운영팀은 어떻게 대응하나요?', '11:42', true, '장애 유형을 세 단계로 나누고, 가장 가벼운 단계는 자동 롤백으로 처리합니다. 자세한 기준은 발표 자료 12쪽에 있습니다.'],
    ['플랫폼 팀 인원은 몇 명으로 시작하셨나요?', '13:58', true, '처음에는 세 명이었고, 지금은 여섯 명입니다.'],
    ['웹 성능 지표 중 가장 먼저 팀에 공유한 것은 무엇인가요?', '15:12', true, ''],
    ['발표 자료는 어디에서 받을 수 있나요?', '15:25', true, '행사 종료 후 참가자 페이지 공지에 올려 드립니다.'],
    ['스타트업에서도 같은 구조를 적용할 수 있을까요?', '19:05', false, ''],
    ['라이트닝 토크 신청은 지금도 가능한가요?', '19:32', false, ''],
  ];
  const qIds = [];
  questions.forEach(([text, time, approve, answer], i) => {
    const asker = entries[10 + i * 3].person;
    const qid = cid(`question-${i + 1}`);
    qIds.push(qid);
    at(kst(date, time), async () => {
      const p = person(asker);
      await command(null, eventId, 'question.submit', { moduleId: modules.qa, text }, { id: qid, bearer: p.ticket });
    });
    if (approve) {
      at(addMin(kst(date, time), 6), () => command(owner, eventId, 'question.manage', { id: qid, approved: true, answer }, { id: cid(`question-manage-${i + 1}`) }));
    }
  });

  // rewards and a simulated message
  const rewardNames = [['무선 이어폰', 'READY'], ['보조배터리', 'RECEIVED'], ['개발자 굿즈 세트', 'READY']];
  rewardNames.forEach(([name, status], i) => at(addMin(kst(date, '16:00'), i * 4), async () => {
    const winner = person(entries[22 + i].person);
    const created = await command(owner, eventId, 'reward.create', { participantId: winner.id, name, method: 'ONSITE' }, { id: cid(`reward-${i + 1}`) });
    if (status === 'RECEIVED') await command(owner, eventId, 'reward.fulfill', { id: created.reward.id }, { id: cid(`reward-fulfill-${i + 1}`) });
  }));
  at(kst('2026-11-30', '16:00'), async () => {
    await refresh();
    const recipients = eligible.slice(0, 100).map((p) => person(p).id);
    await command(owner, eventId, 'message.create', {
      ids: recipients, channel: 'SMS', title: '입장 안내 문자 (모의 발송)', simulate: true,
      body: '{{이름}}님, {{행사명}} 입장 안내입니다. 내일 오전 9시 30분부터 1층 정문 데스크에서 QR 티켓을 보여주세요.',
    }, { id: cid('message-1') });
  });

  await runOps(ops);
  await refresh();
  const createdAt = new Map();
  people.forEach((p, i) => createdAt.set(digitsOf(p.phone), addMin(kst('2026-11-12', '09:00'), Math.floor(i * (17 * 24 * 60) / people.length))));
  await applyClock(eventId, createdAt);
  return await describe(owner, eventId, 'A', '2026 겨울 개발자 컨퍼런스 (진행 중)');
}

// ---------------------------------------------------------------------------
// Event B: registration open, two weeks out
// ---------------------------------------------------------------------------

async function seedEventB(owner, eventId) {
  const cid = (name) => `demo-b-${name}`;
  const people = makePeople(50, 20261212, 2001, { tag: 'showcase', groups: [{ from: 0, to: 6, name: 'VIP' }, { from: 6, to: 12, name: '미디어' }] });
  const pendingIdx = [44, 46, 47, 48, 49];
  const ops = [];
  const at = (t, fn) => ops.push({ t, fn });
  let clock = Date.parse(kst('2026-11-20', '10:30'));
  const setup = (fn) => { clock += 13 * 60000; at(new Date(clock).toISOString(), fn); };
  const state = { byPhone: new Map() };
  const refresh = async () => { state.byPhone = (await loadParticipants(owner, eventId)).byPhone; };

  setup(() => command(owner, eventId, 'event.features', { features: ['venue', 'poll', 'screen'] }, { id: cid('features') }));
  setup(() => command(owner, eventId, 'event.update', {
    name: '신제품 런칭 쇼케이스', slug: 'demo-launch-showcase', date: '2026-12-12', start: '14:00', end: '18:00', capacity: 150, approvalRequired: true,
  }, { id: cid('settings') }));
  setup(() => command(owner, eventId, 'group.save', { name: '미디어' }, { id: cid('group-media') }).catch((error) => { if (!/이미 등록된 그룹/.test(error.message)) throw error; }));
  setup(() => command(owner, eventId, 'venue.save', {
    name: '그린 이노베이션 센터 1층 홀', address: '서울특별시 마포구 데모길 45', directions: '가상역 1번 출구에서 셔틀버스 5분 간격 운행. 주차는 건물 지하 2층을 이용하세요.',
    contact: '행사 문의 010-0000-0200', description: '쇼케이스 무대와 체험 존이 함께 있는 1층 홀입니다.',
  }, { id: cid('venue') }));
  setup(() => command(owner, eventId, 'contact.save', { participantContact: '문의: 쇼케이스 운영팀 010-0000-0200' }, { id: cid('contact') }));
  [['사전 등록 및 웰컴 드링크', '14:00', '14:30', '1층 로비'], ['신제품 발표', '14:30', '15:30', '1층 홀'], ['체험 존 & 질의응답', '15:40', '17:30', '체험 존']].forEach(([title, start, end, place], i) => setup(() => command(owner, eventId, 'program.save', {
    id: `demo-b-session-${i + 1}`, title, date: '2026-12-12', start, end, place, description: '', published: true,
  }, { id: cid(`program-${i + 1}`) })));
  setup(() => command(owner, eventId, 'notice.save', {
    id: 'demo-b-notice-1', title: '[초안] 쇼케이스 사전 안내문', body: '쇼케이스는 12월 12일 오후 2시에 시작합니다. 사전 등록 승인 후 QR 티켓을 문자로 보내 드립니다. 주차 가능 대수가 한정되어 대중교통을 권장합니다.', published: false, pinned: false,
  }, { id: cid('notice-draft'), entity: 'demo-b-notice-1' }));
  setup(() => command(owner, eventId, 'attendee.page.save', {
    accent: '#7C3AED', intro: '신제품을 가장 먼저 만나는 자리. 사전 등록 후 QR 티켓으로 입장하세요.',
    showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: true,
  }, { id: cid('page-save') }));
  setup(() => command(owner, eventId, 'attendee.page.publish', {}, { id: cid('page-publish') }));
  at(kst('2026-11-25', '10:00'), () => command(owner, eventId, 'participant.import', {
    rows: people.map((p) => ({ name: p.name, phone: p.phone, email: p.email, company: p.company, group: p.group, answers: p.answers })),
  }, { id: cid('import') }).then(refresh));
  at(kst('2026-11-25', '10:30'), () => command(owner, eventId, 'form.publish', {}, { id: cid('form-publish') }));
  at(kst('2026-11-30', '09:30'), async () => {
    await refresh();
    await command(owner, eventId, 'participant.status', { ids: pendingIdx.map((i) => state.byPhone.get(digitsOf(people[i].phone)).id), status: 'PENDING' }, { id: cid('pending') });
  });
  at(kst('2026-11-30', '10:00'), () => command(owner, eventId, 'event.stage', { stage: 'READY' }, { id: cid('stage-ready') }));
  at(kst('2026-11-30', '10:20'), () => command(owner, eventId, 'desk.save', { name: '정문 입장 데스크', action: 'IN', mode: 'desk' }, { id: cid('desk-in') }));
  at(kst('2026-11-30', '15:00'), async () => {
    await refresh();
    const approved = people.filter((_, i) => !pendingIdx.includes(i)).map((p) => state.byPhone.get(digitsOf(p.phone)).id);
    await command(owner, eventId, 'message.create', {
      ids: approved, channel: 'SMS', title: '사전 등록 확인 안내 (모의 발송)', simulate: true,
      body: '{{이름}}님, {{행사명}} 사전 등록이 확인되었습니다. 행사일은 {{행사일}}입니다.',
    }, { id: cid('message-confirm') });
    await command(owner, eventId, 'message.create', {
      ids: approved, channel: 'SMS', title: '쇼케이스 전날 일정 안내 (예약, 모의)', simulate: true,
      scheduled: '2026-12-11T10:00:00+09:00', scheduleMode: 'MANUAL',
      body: '{{이름}}님, 내일 {{행사명}}이 열립니다. 오후 2시부터 1층 정문에서 QR 티켓을 보여주세요.',
    }, { id: cid('message-scheduled') });
  });

  await runOps(ops);
  await refresh();
  const createdAt = new Map();
  people.forEach((p, i) => createdAt.set(digitsOf(p.phone), addMin(kst('2026-11-25', '10:00'), Math.floor(i * (6 * 24 * 60) / people.length))));
  await applyClock(eventId, createdAt);
  return await describe(owner, eventId, 'B', '신제품 런칭 쇼케이스 (접수 중)');
}

// ---------------------------------------------------------------------------
// Event C: planning stage
// ---------------------------------------------------------------------------

async function seedEventC(owner, eventId) {
  const people = makePeople(4, 20270108, 3001, { tag: 'newyear', groups: [{ from: 0, to: 1, name: 'VIP' }] });
  const ops = [{
    t: kst('2026-11-29', '11:00'),
    fn: async () => {
      await command(owner, eventId, 'participant.import', {
        rows: people.map((p) => ({ name: p.name, phone: p.phone, email: p.email, company: p.company, group: p.group, answers: {} })),
      }, { id: 'demo-c-import' });
    },
  }];
  await runOps(ops);
  const loaded = await loadParticipants(owner, eventId);
  const createdAt = new Map(people.map((p, i) => [digitsOf(p.phone), addMin(kst('2026-11-29', '11:00'), i)]));
  await applyClock(eventId, createdAt);
  return describe(owner, eventId, 'C', `2027 신년 하례회 (기획) - 참가자 ${loaded.ws.participants.length}명`);
}

// ---------------------------------------------------------------------------
// Event D: finished partner day
// ---------------------------------------------------------------------------

async function seedEventD(owner, eventId) {
  const date = '2026-11-14';
  const cid = (name) => `demo-d-${name}`;
  const people = makePeople(80, 20261114, 4001, { tag: 'partner', groups: [{ from: 0, to: 10, name: 'VIP' }, { from: 10, to: 40, name: '파트너사' }] });
  const cancelledIdx = [71, 75, 78];
  const excluded = new Set(cancelledIdx);
  const eligible = people.filter((p) => !excluded.has(p.index));
  const random = rng(5);
  const entrants = [...eligible.slice(0, 10), ...eligible.slice(10).sort(() => random() - 0.5).slice(0, 54)];
  const inRand = rng(1114);
  const entries = entrants.map((p, i) => {
    const slot = i < 44 ? ['08:55', '10:05'] : ['10:05', '13:30'];
    const from = Date.parse(kst(date, slot[0]));
    const to = Date.parse(kst(date, slot[1]));
    return { person: p, t: new Date(from + Math.floor(inRand() * (to - from))).toISOString() };
  }).sort((x, y) => Date.parse(x.t) - Date.parse(y.t));
  const stayed = new Set([entries[7].person.index, entries[19].person.index]); // never recorded as leaving
  const outs = entries.filter((entry) => !stayed.has(entry.person.index)).map((entry, i) => ({
    person: entry.person, t: addMin(kst(date, '15:30'), Math.floor(inRand() * 170)), seq: i,
  })).sort((x, y) => Date.parse(x.t) - Date.parse(y.t));

  const ops = [];
  const at = (t, fn) => ops.push({ t, fn });
  let clock = Date.parse(kst('2026-10-20', '10:30'));
  const setup = (fn) => { clock += 17 * 60000; at(new Date(clock).toISOString(), fn); };
  const state = { byPhone: new Map() };
  const refresh = async () => { state.byPhone = (await loadParticipants(owner, eventId)).byPhone; };
  const person = (p) => state.byPhone.get(digitsOf(p.phone));
  const desks = {};
  const modules = {};

  setup(() => command(owner, eventId, 'event.features', { features: ['survey', 'reward', 'venue'] }, { id: cid('features') }));
  setup(() => command(owner, eventId, 'group.save', { name: '파트너사' }, { id: cid('group-partner') }).catch((error) => { if (!/이미 등록된 그룹/.test(error.message)) throw error; }));
  setup(() => command(owner, eventId, 'venue.save', {
    name: '모아 컨벤션홀 2층 세미나실', address: '서울특별시 성동구 데모로 123', directions: '가상역 3번 출구에서 도보 5분', contact: '운영 문의 010-0000-0300', description: '',
  }, { id: cid('venue') }));
  [['파트너 환영사 및 올해의 성과', '10:00', '10:40'], ['분야별 협력 사례 발표', '11:00', '12:00'], ['파트너 라운드 테이블', '14:00', '15:30'], ['시상 및 폐회', '16:30', '17:30']].forEach(([title, start, end], i) => setup(() => command(owner, eventId, 'program.save', {
    id: `demo-d-session-${i + 1}`, title, date, start, end, place: '2층 세미나실', description: '', published: true,
  }, { id: cid(`program-${i + 1}`) })));
  setup(() => command(owner, eventId, 'notice.save', {
    id: 'demo-d-notice-1', title: '행사 당일 주차 및 입장 안내', body: '행사 당일에는 지하 1층 주차장을 이용해 주세요. 입장 데스크에서 QR 티켓을 보여주시고 명찰을 받아 입장하세요.', published: true, pinned: true,
  }, { id: cid('notice-1'), entity: 'demo-d-notice-1' }));
  at(kst('2026-10-30', '10:00'), () => command(owner, eventId, 'participant.import', {
    rows: people.map((p) => ({ name: p.name, phone: p.phone, email: p.email, company: p.company, group: p.group, answers: p.answers })),
  }, { id: cid('import') }).then(refresh));
  at(kst('2026-11-11', '09:00'), async () => {
    await refresh();
    for (const [i, index] of cancelledIdx.entries()) {
      await command(owner, eventId, 'participant.status', { ids: [person(people[index]).id], status: 'CANCELLED' }, { id: cid(`cancel-${i}`) });
    }
  });
  at(kst('2026-11-12', '10:00'), () => command(owner, eventId, 'event.stage', { stage: 'READY' }, { id: cid('stage-ready') }));
  at(kst('2026-11-13', '15:00'), async () => {
    const entry = await command(owner, eventId, 'desk.save', { name: '정문 입장 데스크', action: 'IN', mode: 'desk' }, { id: cid('desk-in') });
    desks.in = entry.desk.id;
    const exit = await command(owner, eventId, 'desk.save', { name: '퇴장 확인 데스크', action: 'OUT', mode: 'desk' }, { id: cid('desk-out') });
    desks.out = exit.desk.id;
    const survey = await command(owner, eventId, 'module.save', { id: 'demo-d-survey', type: 'survey', title: '파트너 데이 만족도 조사' }, { id: cid('survey-save') });
    modules.survey = survey.module.id;
  });
  at(kst(date, '08:45'), () => command(owner, eventId, 'event.stage', { stage: 'LIVE' }, { id: cid('stage-live') }));
  at(kst(date, '08:50'), () => command(owner, eventId, 'module.status', { id: 'demo-d-survey', status: 'OPEN' }, { id: cid('survey-open') }));

  entries.forEach((entry, i) => at(entry.t, async () => {
    if (!state.byPhone.size) await refresh();
    await command(owner, eventId, 'check.scan', { deskId: desks.in, ticket: person(entry.person).ticket }, { id: cid(`scan-in-${String(i + 1).padStart(3, '0')}`) });
  }));
  outs.forEach((out, i) => at(out.t, async () => {
    await command(owner, eventId, 'check.scan', { deskId: desks.out, ticket: person(out.person).ticket }, { id: cid(`scan-out-${String(i + 1).padStart(3, '0')}`) });
  }));

  const ratingRand = rng(808);
  entries.slice(0, 40).forEach((entry, i) => {
    const base = 3 + Math.floor(ratingRand() * 3);
    const ratings = {};
    ['전반적인 만족도', '프로그램 구성', '현장 운영', '행사장 편의성', '재참석 의향'].forEach((question) => {
      ratings[question] = Math.max(1, Math.min(5, base + (ratingRand() < 0.25 ? -1 : 0)));
    });
    const offset = Math.floor(ratingRand() * 150);
    if (offset > 140) return; // the survey closes at 18:20
    at(addMin(kst(date, '16:00'), offset), () => command(null, eventId, 'response.submit', {
      moduleId: modules.survey, ratings, comment: i % 7 === 0 ? '발표 구성이 알찼고 다음에도 참석하고 싶습니다.' : '',
    }, { id: cid(`survey-${String(i + 1).padStart(2, '0')}`), bearer: person(entry.person).ticket }));
  });

  const rewardPlan = [['커피 쿠폰 세트', true], ['무선 이어폰', true], ['보조배터리', true], ['파트너 기념 텀블러', false], ['감사 기념품 세트', false]];
  rewardPlan.forEach(([name, receive], i) => at(addMin(kst(date, '16:40'), i * 6), async () => {
    const created = await command(owner, eventId, 'reward.create', { participantId: person(entries[30 + i].person).id, name, method: 'ONSITE' }, { id: cid(`reward-${i + 1}`) });
    if (receive) await command(owner, eventId, 'reward.fulfill', { id: created.reward.id }, { id: cid(`reward-fulfill-${i + 1}`) });
  }));

  const messagePlan = [
    ['행사 참석 안내 (D-3, 모의 발송)', '{{이름}}님, {{행사명}}이 {{행사일}}에 열립니다. 참석 준비를 부탁드립니다.', kst('2026-11-11', '10:00'), 'all'],
    ['당일 입장 안내 (모의 발송)', '{{이름}}님, 오늘 {{행사명}}에 오신 것을 환영합니다. 정문 데스크에서 QR 티켓을 보여주세요.', kst('2026-11-14', '08:30'), 'all'],
    ['참석 감사 및 설문 안내 (모의 발송)', '{{이름}}님, {{행사명}}에 함께해 주셔서 감사합니다. 더 나은 행사를 위해 만족도 조사에 참여해 주세요.', kst('2026-11-14', '18:10'), 'entered'],
  ];
  messagePlan.forEach(([title, body, t, who], i) => at(t, async () => {
    await refresh();
    const list = (who === 'all' ? eligible : entries.map((entry) => entry.person)).map((p) => person(p).id);
    await command(owner, eventId, 'message.create', { ids: list, channel: 'SMS', title, body, simulate: true }, { id: cid(`message-${i + 1}`) });
  }));
  at(kst(date, '18:20'), () => command(owner, eventId, 'module.status', { id: 'demo-d-survey', status: 'CLOSED' }, { id: cid('survey-close') }));
  at(kst(date, '18:25'), () => command(owner, eventId, 'form.close', {}, { id: cid('form-close') }));
  at(kst(date, '18:30'), () => command(owner, eventId, 'event.stage', { stage: 'ENDED' }, { id: cid('stage-ended') }));
  at(kst('2026-11-16', '10:00'), async () => {
    const report = await command(owner, eventId, 'report.create', {
      title: '가을 파트너 데이 결과 보고서', subtitle: '2026년 11월 14일', coverNote: '파트너사와 함께한 하루의 참석·프로그램·만족도 결과를 정리했습니다.',
      summary: '사전 등록 80명 중 64명이 참석했고, 만족도 조사에 40명이 응답했습니다. 협력 사례 발표 세션의 호응이 가장 높았습니다.',
    }, { id: cid('report') });
    await command(owner, eventId, 'report.publish', { id: report.report.id }, { id: cid('report-publish') });
  });

  await runOps(ops);
  await refresh();
  const createdAt = new Map();
  people.forEach((p, i) => createdAt.set(digitsOf(p.phone), addMin(kst('2026-10-21', '09:00'), Math.floor(i * (22 * 24 * 60) / people.length))));
  await applyClock(eventId, createdAt);
  return await describe(owner, eventId, 'D', '가을 파트너 데이 (종료)');
}

// ---------------------------------------------------------------------------
// Refresh dates: move the demo events to today
// ---------------------------------------------------------------------------

const DAY_MS = 86400000;
const dayNumber = (date) => { const [y, m, d] = date.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY_MS; };
const addDays = (date, days) => new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
const diffDays = (to, from) => dayNumber(to) - dayNumber(from);
const isCalendarDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function seoulToday(now = new Date()) {
  const override = process.env.SEED_TODAY;
  if (override) {
    if (!isCalendarDate(override)) refuse('SEED_TODAY must be a calendar date like 2026-12-02');
    return override;
  }
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function seoulMinutes(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const part = (type) => Number(parts.find((item) => item.type === type).value);
  return part('hour') * 60 + part('minute');
}

// A = today, B = today + 11 days, C = the 8th of next month, D = today - 17 days.
function targetDates(today) {
  const [year, month] = today.split('-').map(Number);
  return { a: today, b: addDays(today, 11), c: new Date(Date.UTC(year, month, 8)).toISOString().slice(0, 10), d: addDays(today, -17) };
}

// What the seed first created, which every shift is measured from: the event
// date, the first demo participant's sign-up time (the shift marker), the
// created_at, and the window of days the story rows live in (end exclusive).
const DEMO_EVENTS = {
  a: { slug: 'demo-winter-devcon', date: '2026-12-01', anchorPhone: '010-0000-1001', anchorAt: kst('2026-11-12', '09:00'), createdAt: kst('2026-11-10', '10:00'), storyFrom: '2026-11-10', storyTo: '2026-12-02' },
  b: { slug: 'demo-launch-showcase', date: '2026-12-12', anchorPhone: '010-0000-2001', anchorAt: kst('2026-11-25', '10:00'), createdAt: kst('2026-11-20', '10:00'), storyFrom: '2026-11-20', storyTo: '2026-12-13' },
  c: { slug: 'demo-newyear-2027', date: '2027-01-08', anchorPhone: '010-0000-3001', anchorAt: kst('2026-11-29', '11:00'), createdAt: kst('2026-11-28', '10:00'), storyFrom: '2026-11-28', storyTo: '2026-11-30' },
  d: { slug: 'demo-autumn-partner-day', date: '2026-11-14', anchorPhone: '010-0000-4001', anchorAt: kst('2026-10-21', '09:00'), createdAt: kst('2026-10-20', '10:00'), storyFrom: '2026-10-20', storyTo: '2026-11-17' },
};

const LIVE_EVENT_START = '09:00';
const LIVE_EVENT_END = '23:30';
const LIVE_SESSION_MINUTES = [30, 50, 50, 50, 90, 60];
const LIVE_SESSION_GAP = 10;

// Six sessions laid out around "now" so that one is running: the live one
// started 15-19 minutes ago. Prefers the 3rd session, and moves to another one
// only when the day would not fit. Returns null when nothing fits (just after
// midnight or in the last minutes of the day). `window` is the event time the
// sessions sit in: the usual 09:00-23:30, widened to the half hour around the
// sessions when "now" is outside it (a refresh at 03:00 must not leave the
// schedule outside the event time).
function planLiveSessions(nowMinutes) {
  const offsets = [];
  let cursor = 0;
  for (const minutes of LIVE_SESSION_MINUTES) { offsets.push(cursor); cursor += minutes + LIVE_SESSION_GAP; }
  const total = cursor - LIVE_SESSION_GAP;
  const liveStart = Math.floor((nowMinutes - 15) / 5) * 5;
  for (const liveIndex of [2, 1, 3, 0, 4, 5]) {
    const first = liveStart - offsets[liveIndex];
    if (first < 0 || first + total > 1439) continue;
    const windowStart = Math.min(minutesOf(LIVE_EVENT_START), Math.floor(first / 30) * 30);
    const windowEnd = Math.min(Math.max(minutesOf(LIVE_EVENT_END), Math.ceil((first + total) / 30) * 30), 1439);
    return {
      liveIndex,
      slots: LIVE_SESSION_MINUTES.map((minutes, i) => ({ start: hhmm(first + offsets[i]), end: hhmm(first + offsets[i] + minutes) })),
      window: { start: hhmm(windowStart), end: hhmm(windowEnd) },
    };
  }
  return null;
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;

function shiftIso(text, ms) {
  const next = Date.parse(text) + ms;
  if (text.endsWith('+09:00')) return `${new Date(next + 9 * 3600000).toISOString().slice(0, 19)}+09:00`;
  return new Date(next).toISOString();
}

// Moves every timestamp that lies in [fromMs, toMs) by shiftMs, in place.
// Timestamps outside the window (tickets that expire next spring, anything an
// operator did on a later day) stay. Plain dates move only inside a report
// snapshot; the program list is the API's.
function shiftWorkspace(workspace, { shiftMs, fromMs, toMs }) {
  let moved = 0;
  const walk = (node, inSnapshot) => {
    for (const key of Array.isArray(node) ? node.keys() : Object.keys(node)) {
      const child = node[key];
      if (typeof child === 'string') {
        if (/expires/i.test(String(key))) continue;
        if (ISO_TIME.test(child)) {
          const time = Date.parse(child);
          if (time >= fromMs && time < toMs) { node[key] = shiftIso(child, shiftMs); moved += 1; }
        } else if (inSnapshot && PLAIN_DATE.test(child) && isCalendarDate(child)) {
          const time = Date.parse(`${child}T00:00:00+09:00`);
          if (time >= fromMs && time < toMs) { node[key] = addDays(child, shiftMs / DAY_MS); moved += 1; }
        }
      } else if (child && typeof child === 'object') {
        walk(child, inSnapshot || key === 'snapshot');
      }
    }
  };
  walk(workspace, false);
  return moved;
}

// A refresh only sends a command when the value really differs, so ids need not
// repeat: a replayed receipt would silently skip a date that moved back.
function refreshCommandId(key, name) {
  return `demo-refresh-${key}-${name}-${Date.now().toString(36)}`;
}

async function refreshEvent(owner, key, targetDate, nowMinutes) {
  const def = DEMO_EVENTS[key];
  const found = (await pool.query('SELECT id, payload FROM events WHERE slug = $1 AND org_id = $2', [def.slug, LEGACY_ORG])).rows[0];
  if (!found) return `[${key.toUpperCase()}] ${def.slug}: 없음 (건너뜀)`;
  const eventId = found.id;
  const event = found.payload;
  const workspace = (await pool.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [eventId])).rows[0].payload;
  const notes = [];

  // Whole days the story rows have already moved, read off the shift marker.
  const anchor = (workspace.participants || []).find((person) => digitsOf(person.phone) === digitsOf(def.anchorPhone));
  let currentShift = null;
  if (anchor) {
    const days = (Date.parse(anchor.createdAt) - Date.parse(def.anchorAt)) / DAY_MS;
    if (Math.abs(days - Math.round(days)) > 0.001) throw new Error(`${def.slug}: shift marker is not a whole number of days (${days}); refusing to guess`);
    currentShift = Math.round(days);
  }
  const targetShift = diffDays(targetDate, def.date);

  // 1) Real commands: event date/time and the schedule.
  const program = [...(workspace.program || [])].sort((x, y) => x.id.localeCompare(y.id));
  // A's event time holds the whole schedule: at least the usual 09:00-23:30, wider only when the sessions need it.
  let wantStart = key === 'a' ? (event.start < LIVE_EVENT_START ? event.start : LIVE_EVENT_START) : event.start;
  let wantEnd = key === 'a' ? (event.end > LIVE_EVENT_END ? event.end : LIVE_EVENT_END) : event.end;
  let plan = null;
  if (key === 'a') {
    const liveNow = program.some((item) => item.date === targetDate && item.start <= hhmm(nowMinutes) && hhmm(nowMinutes) < item.end);
    const insideEvent = program.every((item) => item.start >= wantStart && item.end <= wantEnd);
    if (!(liveNow && insideEvent && program.every((item) => item.date === targetDate))) plan = planLiveSessions(nowMinutes);
    if (plan) { wantStart = plan.window.start; wantEnd = plan.window.end; }
  }
  if (event.date !== targetDate || event.start !== wantStart || event.end !== wantEnd) {
    const payload = { name: event.name, slug: event.slug, date: targetDate, start: wantStart, end: wantEnd, capacity: event.capacity };
    await command(owner, eventId, 'event.update', payload, { id: refreshCommandId(key, 'event') });
    notes.push(`일정 ${event.date} ${event.start}-${event.end} → ${targetDate} ${wantStart}-${wantEnd}`);
  }
  const dayShift = diffDays(targetDate, event.date);
  for (const [i, item] of program.entries()) {
    const slot = plan && plan.slots[i];
    const date = plan ? targetDate : addDays(item.date, dayShift);
    const start = slot ? slot.start : item.start;
    const end = slot ? slot.end : item.end;
    if (date === item.date && start === item.start && end === item.end) continue;
    const payload = { id: item.id, title: item.title, date, start, end, place: item.place || '', description: item.description || '', published: item.published === true };
    await command(owner, eventId, 'program.save', payload, { id: refreshCommandId(key, `program-${i + 1}`) });
  }
  if (plan) notes.push(`세션 ${plan.slots.map((slot) => `${slot.start}-${slot.end}`).join(' ')} (진행 중: ${plan.liveIndex + 1}번째)`);

  // 2) Direct database writes: story timestamps no command can set.
  if (currentShift === null) {
    notes.push('기록 시각 기준 참가자가 없어 이동 안 함');
  } else {
    const deltaDays = targetShift - currentShift;
    const deltaMs = deltaDays * DAY_MS;
    const fromMs = Date.parse(kst(def.storyFrom, '00:00')) + currentShift * DAY_MS;
    const toMs = Date.parse(kst(def.storyTo, '00:00')) + currentShift * DAY_MS;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (deltaDays !== 0) {
        const row = (await client.query('SELECT payload FROM event_workspaces WHERE event_id = $1 FOR UPDATE', [eventId])).rows[0];
        const moved = shiftWorkspace(row.payload, { shiftMs: deltaMs, fromMs, toMs });
        await client.query('UPDATE event_workspaces SET payload = $2::jsonb, revision = revision + 1, updated_at = now() WHERE event_id = $1', [eventId, JSON.stringify(row.payload)]);
        const checks = await client.query(
          'UPDATE checkin_records SET at = at + make_interval(secs => $2::double precision) WHERE event_id = $1 AND at >= $3 AND at < $4',
          [eventId, deltaMs / 1000, new Date(fromMs).toISOString(), new Date(toMs).toISOString()]);
        notes.push(`기록 시각 ${deltaDays > 0 ? '+' : ''}${deltaDays}일 (${moved}건, 출입 ${checks.rowCount}건)`);
      }
      await client.query('UPDATE events SET created_at = $2 WHERE id = $1', [eventId, new Date(Date.parse(def.createdAt) + targetShift * DAY_MS).toISOString()]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  return `[${key.toUpperCase()}] ${def.slug} ${targetDate} ${event.stage}${notes.length ? `: ${notes.join(', ')}` : ': 이미 오늘 기준'}`;
}

async function refreshDates(owner) {
  const today = seoulToday();
  const dates = targetDates(today);
  const nowMinutes = seoulMinutes();
  const lines = [`refresh-dates: 오늘 ${today} (Asia/Seoul)`];
  for (const key of ['a', 'b', 'c', 'd']) lines.push(await refreshEvent(owner, key, dates[key], nowMinutes));
  return lines;
}

// ---------------------------------------------------------------------------
// Read back
// ---------------------------------------------------------------------------

async function describe(session, eventId, label, title) {
  const { ws } = await loadParticipants(session, eventId);
  const people = ws.participants;
  const count = (status) => people.filter((p) => p.status === status).length;
  const everIn = people.filter((p) => p.everIn).length;
  const inside = people.filter((p) => p.inside).length;
  return `[${label}] ${title}: 참가자 ${people.length} (승인 ${count('APPROVED')} / 대기 ${count('PENDING')} / 취소 ${count('CANCELLED')}), 입장한 사람 ${everIn}, 현재 입장 중 ${inside}, 출입 기록 ${ws.checks.length}, 공지 ${ws.notices.length}, 일정 ${ws.program.length}, 참여 콘텐츠 ${ws.modules.length}, 응답 ${ws.responses.length}, 질문 ${ws.questions.length}, 경품 ${ws.rewards.length}, 메시지 ${ws.messages.length}, 보고서 ${ws.reports.length}`;
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`seed-local-demo failed: ${error && error.stack || error}\n`);
    if (pool) pool.end().catch(() => {});
    process.exit(1);
  });
}

module.exports = { targetDates, planLiveSessions, shiftWorkspace, shiftIso, addDays, diffDays, seoulToday, seoulMinutes, DEMO_EVENTS };
