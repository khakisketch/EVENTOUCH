'use strict';

// W06 럭키드로우: 추첨 대상은 "추첨 시점에 현재 입장 중인" 참가자다.
// 모든 상태는 실제 명령(등록 -> 입장/퇴장 스캔 -> 추첨 -> 당첨 취소)으로 만든다.
// 파생 상태(inside/everIn)를 fixture로 직접 주입하지 않는다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const {
  databaseUrl,
  startApiHarness,
  insertAccount,
  insertEvent,
  insertMembership,
  insertAssignment,
  sessionCookie,
  requestJson,
  LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');
const { floorplanPng } = require('./helpers/floorplan-image.cjs');
const { autoIssueLuckyNumber, luckyDigits } = require('../server/lucky-numbers.js');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
const accounts = { manager: `ld-manager-${suffix}`, staff: `ld-staff-${suffix}` };
let harness;
const cookies = {};
let counter = 0;

const cid = () => `ld-${crypto.randomUUID()}`;

function workspaceBase(overrides = {}) {
  const fields = [
    { id: 'name', label: '이름', type: 'text', required: true, options: [] },
    { id: 'phone', label: '연락처', type: 'text', required: true, options: [] },
    { id: 'company', label: '소속', type: 'text', required: false, options: [] },
  ];
  return {
    participants: [], fields, publishedFields: fields, formVersion: 1, publishedVersion: 3,
    registrationOpen: true, approvalRequired: false, consentText: '', consentVersion: 1,
    notices: [], program: [], venue: { name: '', address: '', directions: '', contact: '', description: '' },
    groups: ['일반'], desks: [], booths: [], assignments: [], checks: [], visits: [], modules: [], responses: [],
    questions: [], photos: [], posts: [], messages: [], reports: [], payments: [], rewards: [], audit: [],
    display: { type: 'idle', moduleId: null }, branding: { tagline: '', logo: null, keyvisual: null },
    stampMode: 'STAFF', allowReentry: true, price: 0, luckyNumbers: [], rouletteResults: [], teams: [], votes: [],
    voteConfig: null, rouletteConfig: null, luckyConfig: { min: 1, max: 900 }, drawPrograms: [],
    ...overrides,
  };
}

async function createEvent({ features = ['draw', 'screen'], workspace = {} } = {}) {
  counter += 1;
  const id = `ld-${counter}-${suffix}`;
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id, slug: id,
    payload: { id, slug: id, name: '럭키드로우 검증', date: '2026-12-01', start: '09:00', end: '17:00', capacity: 500, stage: 'LIVE', features },
    workspace: workspaceBase(workspace),
  });
  await insertMembership(harness.database, accounts.manager, id, ['all']);
  return { id, slug: id };
}

const operator = (event, command, payload, id = cid()) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
  method: 'POST', cookie: cookies.manager, body: { commandId: id, command, payload },
});

const staffCall = (event, command, payload, assignmentId) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
  method: 'POST', cookie: cookies.staff, body: { commandId: cid(), command, assignmentId, payload },
});

async function readWorkspace(eventId) {
  return (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [eventId])).rows[0].payload;
}

async function seedDesk(event, action) {
  const saved = await operator(event, 'desk.save', { name: action === 'IN' ? '입구' : '출구', action, mode: 'desk', open: true });
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  const assignmentId = `assignment-${crypto.randomUUID()}`;
  await insertAssignment(harness.database, { id: assignmentId, accountId: accounts.staff, eventId: event.id, type: 'DESK', targetId: saved.json.desk.id });
  return { id: saved.json.desk.id, assignmentId };
}

async function register(event, name, extra = {}) {
  const created = await operator(event, 'participant.create', {
    name, phone: `010${String(crypto.randomInt(10000000, 99999999))}`, company: extra.company || '한울', ...extra,
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  return created.json.participant;
}

async function scan(event, desk, person) {
  return staffCall(event, 'check.scan', { deskId: desk.id, ticket: person.ticket }, desk.assignmentId);
}

async function scanOk(event, desk, person) {
  const result = await scan(event, desk, person);
  assert.equal(result.status, 200, JSON.stringify(result.json));
}

async function seedProgram(event, { quota, overlap = 'EVENT', ...rest } = {}) {
  const module = await operator(event, 'module.save', { type: 'draw', title: '무대 추첨', options: '' });
  assert.ok([200, 201].includes(module.status), JSON.stringify(module.json));
  const opened = await operator(event, 'module.status', { id: module.json.module.id, status: 'OPEN' });
  assert.equal(opened.status, 200);
  const program = await operator(event, 'draw.program.save', { name: '추첨', quota, moduleId: module.json.module.id, status: 'OPEN', overlap, ...rest });
  assert.equal(program.status, 200, JSON.stringify(program.json));
  return { module: opened.json.module, program: program.json.program };
}

async function eligibleCount(event, programId) {
  const boot = await requestJson(harness.baseUrl, '/api/bootstrap', { cookie: cookies.manager });
  assert.equal(boot.status, 200);
  return boot.json.state.workspaces[event.id].drawPrograms.find((item) => item.id === programId).eligibleCount;
}

async function atClock(offsetMs, read) {
  const real = Date.now;
  Date.now = () => real() + offsetMs;
  try { return await read(); } finally { Date.now = real; }
}

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  for (const [key, role, name] of [['manager', 'MANAGER', '행사 매니저'], ['staff', 'STAFF', '현장 스태프']]) {
    await insertAccount(harness.database, { orgId: LEGACY_ORG, id: accounts[key], role, name, email: `${accounts[key]}@example.test` });
    cookies[key] = await sessionCookie(harness, accounts[key]);
  }
});
after(async () => { if (harness) await harness.close(); });

test('draw-pool-follows-current-presence-through-real-check-ins', async () => {
  const event = await createEvent();
  const deskIn = await seedDesk(event, 'IN');
  const deskOut = await seedDesk(event, 'OUT');
  const people = [];
  for (let i = 0; i < 10; i += 1) people.push(await register(event, `참가${i}`));
  // 7 enter, 2 of them leave, 1 of those re-enters: inside = 0,2,3,4,5,6.
  for (const p of people.slice(0, 7)) await scanOk(event, deskIn, p);
  await scanOk(event, deskOut, people[0]);
  await scanOk(event, deskOut, people[1]);
  await scanOk(event, deskIn, people[0]);
  const inside = new Set([0, 2, 3, 4, 5, 6].map((i) => people[i].id));

  const first = await seedProgram(event, { quota: 1 });
  const second = await seedProgram(event, { quota: 5, overlap: 'EVENT' });
  assert.equal(await eligibleCount(event, second.program.id), 6);
  const prior = await operator(event, 'draw.program.run', { id: first.program.id, count: 1 });
  assert.equal(prior.status, 200, JSON.stringify(prior.json));
  const priorWinner = prior.json.winners[0].id;
  assert.ok(inside.has(priorWinner));
  assert.equal(await eligibleCount(event, second.program.id), 5, 'current inside minus the existing winner');

  const seen = new Set([priorWinner]);
  for (let i = 0; i < 5; i += 1) {
    const run = await operator(event, 'draw.program.run', { id: second.program.id, count: 1 });
    assert.equal(run.status, 200, JSON.stringify(run.json));
    const winner = run.json.winners[0].id;
    assert.ok(inside.has(winner), 'only currently inside people can win');
    assert.ok(!seen.has(winner), 'nobody wins twice');
    seen.add(winner);
  }
  assert.equal(seen.size, 6);
  // Nothing is left: a further run is refused, and the program is complete anyway.
  assert.equal(await eligibleCount(event, second.program.id), 0);
});

test('left-and-never-entered-people-are-never-drawn-and-re-entry-returns-them', async () => {
  const event = await createEvent();
  const deskIn = await seedDesk(event, 'IN');
  const deskOut = await seedDesk(event, 'OUT');
  const [a, b, c] = [await register(event, 'A'), await register(event, 'B'), await register(event, 'C')];
  await scanOk(event, deskIn, a);
  await scanOk(event, deskIn, b);
  await scanOk(event, deskOut, b);
  const { program } = await seedProgram(event, { quota: 1 });
  assert.equal(await eligibleCount(event, program.id), 1, 'B left, C never entered');
  await scanOk(event, deskIn, b);
  assert.equal(await eligibleCount(event, program.id), 2, 'a permitted re-entry returns B');
  await scanOk(event, deskOut, a);
  await scanOk(event, deskOut, b);
  const empty = await operator(event, 'draw.program.run', { id: program.id, count: 1 });
  assert.equal(empty.status, 409, JSON.stringify(empty.json));
  void c;
});

test('cancelled-winner-returns-only-while-currently-inside', async () => {
  const event = await createEvent();
  const deskIn = await seedDesk(event, 'IN');
  const deskOut = await seedDesk(event, 'OUT');
  const people = [await register(event, 'X'), await register(event, 'Y')];
  for (const p of people) await scanOk(event, deskIn, p);
  const { program } = await seedProgram(event, { quota: 1 });
  const run = await operator(event, 'draw.program.run', { id: program.id, count: 1 });
  assert.equal(run.status, 200);
  const winner = people.find((p) => p.id === run.json.winners[0].id);
  const other = people.find((p) => p !== winner);
  assert.equal(await eligibleCount(event, program.id), 1, 'the other person only, winner excluded');
  const cancelled = await operator(event, 'draw.program.cancel-winner', { id: program.id, winnerIndex: 0, expectedRevision: run.json.program.revision });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  assert.equal(await eligibleCount(event, program.id), 2, 'a void win returns the winner to the pool while inside');
  await scanOk(event, deskOut, winner);
  assert.equal(await eligibleCount(event, program.id), 1, 'but not once they have left');
  const redraw = await operator(event, 'draw.program.run', { id: program.id, count: 1 });
  assert.equal(redraw.status, 200, JSON.stringify(redraw.json));
  assert.equal(redraw.json.winners[0].id, other.id);
});

test('deleting-a-finished-draw-does-not-let-its-winner-win-again-while-the-prize-is-kept', async () => {
  const event = await createEvent();
  const deskIn = await seedDesk(event, 'IN');
  const people = [await register(event, 'P'), await register(event, 'Q')];
  for (const p of people) await scanOk(event, deskIn, p);
  const first = await seedProgram(event, { quota: 1 });
  const again = await seedProgram(event, { quota: 1, overlap: 'NONE' });
  const next = await seedProgram(event, { quota: 1 });
  const run = await operator(event, 'draw.program.run', { id: first.program.id, count: 1 });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  assert.equal(await eligibleCount(event, next.program.id), 1);
  assert.equal((await operator(event, 'draw.program.delete', { id: first.program.id })).status, 200);
  assert.equal(await eligibleCount(event, next.program.id), 1, 'the winner still has the prize of the deleted draw');
  assert.equal(await eligibleCount(event, again.program.id), 2, 'a draw that allows it takes everyone');
  const reward = (await readWorkspace(event.id)).rewards.find((item) => item.source.programId === first.program.id);
  assert.equal(reward.participantId, run.json.winners[0].id);
  assert.equal((await operator(event, 'reward.cancel', { id: reward.id, reason: '연습' })).status, 200);
  assert.equal(await eligibleCount(event, next.program.id), 2, 'with the prize taken back they may win');
});

test('cancelled-and-unapproved-people-are-never-candidates', async () => {
  const event = await createEvent();
  const deskIn = await seedDesk(event, 'IN');
  const deskOut = await seedDesk(event, 'OUT');
  const [ok, gone] = [await register(event, '정상'), await register(event, '취소')];
  await scanOk(event, deskIn, ok);
  await scanOk(event, deskIn, gone);
  await scanOk(event, deskOut, gone);
  const cancelled = await operator(event, 'participant.status', { id: gone.id, status: 'CANCELLED' });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  const pending = await register(event, '대기');
  assert.equal((await operator(event, 'participant.status', { id: pending.id, status: 'PENDING' })).status, 200);
  const blocked = await scan(event, deskIn, pending);
  assert.notEqual(blocked.status, 200, 'a pending person cannot enter, so is never inside');
  const { program } = await seedProgram(event, { quota: 3 });
  assert.equal(await eligibleCount(event, program.id), 1);
  const run = await operator(event, 'draw.program.run', { id: program.id, count: 2 });
  assert.equal(run.status, 409, JSON.stringify(run.json));
});

test('same-command-retry-replays-and-parallel-draws-pick-distinct-winners', async () => {
  const event = await createEvent();
  const deskIn = await seedDesk(event, 'IN');
  for (let i = 0; i < 4; i += 1) await scanOk(event, deskIn, await register(event, `P${i}`));
  const { program } = await seedProgram(event, { quota: 4 });
  const same = cid();
  const first = await operator(event, 'draw.program.run', { id: program.id, count: 1 }, same);
  const replay = await operator(event, 'draw.program.run', { id: program.id, count: 1 }, same);
  assert.equal(first.status, 200);
  assert.deepEqual(replay.json.winners, first.json.winners);
  assert.equal((await readWorkspace(event.id)).drawPrograms[0].winners.length, 1, 'no duplicate save');
  const [x, y, z] = await Promise.all([1, 2, 3].map(() => operator(event, 'draw.program.run', { id: program.id, count: 1 })));
  const ids = [x, y, z].filter((r) => r.status === 200).map((r) => r.json.winners[0].id);
  const all = (await readWorkspace(event.id)).drawPrograms[0].winners.map((w) => w.id);
  assert.equal(new Set(all).size, all.length, 'no one is saved as a winner twice');
  assert.equal(ids.length, 3, 'quota 4 with 4 people inside: the 3 parallel runs all succeed, each with its own winner');
  assert.equal(all.length, 1 + ids.length);
});

test('identity-is-hidden-from-the-public-projection-for-three-seconds', async () => {
  const event = await createEvent();
  const deskIn = await seedDesk(event, 'IN');
  const me = await register(event, '공개이름');
  await scanOk(event, deskIn, me);
  const { program, module } = await seedProgram(event, { quota: 1, overlap: 'EVENT' });
  const run = await operator(event, 'draw.program.run', { id: program.id, count: 1 });
  assert.equal(run.status, 200);
  assert.equal(run.json.winners[0].name, '공개이름', 'the operator console sees everything at once');
  const read = () => requestJson(harness.baseUrl, `/api/public/events/${event.slug}/ticket`, { bearer: me.ticket });
  const early = (await read()).json.workspace;
  const earlyWinner = early.modules.find((m) => m.id === module.id).drawHistory[0].winners[0];
  assert.equal(earlyWinner.name, '');
  assert.equal(earlyWinner.company, '');
  assert.equal(earlyWinner.identityHidden, true);
  assert.equal(early.drawPrograms[0].winners[0].name, '');
  assert.equal(typeof earlyWinner.luckyNumber, 'number', 'the number is already public');
  const late = (await atClock(3500, read)).json.workspace;
  assert.equal(late.modules.find((m) => m.id === module.id).drawHistory[0].winners[0].name, '공개이름');
});

test('lucky-number-is-issued-when-a-participant-becomes-approved', async () => {
  const event = await createEvent({ workspace: { approvalRequired: true } });
  // operator create
  const created = await register(event, '운영등록');
  // bulk import
  const imported = await operator(event, 'participant.import', { rows: [{ name: '가져오기', phone: '01011112222', company: '회사' }] });
  assert.equal(imported.status, 200, JSON.stringify(imported.json));
  // public sign-up with approval required -> PENDING first
  const signup = await requestJson(harness.baseUrl, `/api/events/${event.slug}/signup`, {
    method: 'POST', body: { commandId: cid(), formVersion: 3, name: '공개신청', phone: '01033334444', company: '' },
  });
  assert.equal(signup.status, 201, JSON.stringify(signup.json));
  const pendingId = signup.json.participant.id;
  let ws = await readWorkspace(event.id);
  const numberOf = (id) => (ws.luckyNumbers.find((item) => item.participantId === id) || {}).number;
  assert.equal(ws.participants.find((p) => p.id === pendingId).status, 'PENDING');
  assert.equal(numberOf(pendingId), undefined, 'a pending applicant has no number yet');
  assert.ok(Number.isInteger(numberOf(created.id)));
  assert.ok(Number.isInteger(numberOf(imported.json.participants[0].id)));
  const approved = await operator(event, 'participant.status', { id: pendingId, status: 'APPROVED' });
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  ws = await readWorkspace(event.id);
  const issued = numberOf(pendingId);
  assert.ok(Number.isInteger(issued), 'approval issues the number in the same transaction');
  // immutable on a status round trip, unique within the event
  assert.equal((await operator(event, 'participant.status', { id: pendingId, status: 'PENDING' })).status, 200);
  assert.equal((await operator(event, 'participant.status', { id: pendingId, status: 'APPROVED' })).status, 200);
  ws = await readWorkspace(event.id);
  assert.equal(numberOf(pendingId), issued);
  const numbers = ws.luckyNumbers.map((item) => item.number);
  assert.equal(new Set(numbers).size, numbers.length);
  assert.equal(ws.luckyNumbers.filter((item) => item.participantId === pendingId).length, 1);
});

test('lucky-number-exhaustion-never-blocks-registration-and-draw-feature-gates-issuing', async () => {
  const event = await createEvent({ workspace: { luckyConfig: { min: 1, max: 2 } } });
  const people = [await register(event, '하나'), await register(event, '둘'), await register(event, '셋')];
  assert.equal(people.length, 3, 'registration succeeds even though the range is exhausted');
  const ws = await readWorkspace(event.id);
  assert.equal(ws.luckyNumbers.length, 2);
  assert.ok(ws.audit.some((item) => item.type === 'lucky.autoissue-skipped'));
  const off = await createEvent({ features: ['screen'] });
  await register(off, '기능꺼짐');
  assert.deepEqual((await readWorkspace(off.id)).luckyNumbers, []);
  const legacy = await createEvent({ workspace: { luckyConfig: null } });
  await register(legacy, '미설정');
  assert.deepEqual((await readWorkspace(legacy.id)).luckyNumbers, []);
});

test('lucky-digits-follow-the-participant-count', () => {
  const sized = (count, luckyNumbers = []) => ({ participants: Array.from({ length: count }, () => ({ status: 'APPROVED' })), luckyNumbers });
  assert.equal(luckyDigits(sized(1)), 2);
  assert.equal(luckyDigits(sized(99)), 2);
  assert.equal(luckyDigits(sized(100)), 3);
  assert.equal(luckyDigits(sized(999)), 3);
  assert.equal(luckyDigits(sized(1000)), 4);
  assert.equal(luckyDigits(sized(9999)), 4);
  assert.equal(luckyDigits(sized(10000, [{ number: 123456 }])), 6);
  const ws = { luckyConfig: { min: 1, max: 5 }, participants: [], luckyNumbers: [] };
  const person = { id: 'p1', status: 'PENDING' };
  assert.equal(autoIssueLuckyNumber({ features: ['draw'] }, ws, person, 'now'), null);
  person.status = 'APPROVED';
  const number = autoIssueLuckyNumber({ features: ['draw'] }, ws, person, 'now');
  assert.ok(number >= 1 && number <= 5);
  assert.equal(autoIssueLuckyNumber({ features: ['draw'] }, ws, person, 'later'), number);
});

function noisePng(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const rowBytes = width * 3 + 1;
  const pixels = crypto.randomBytes(rowBytes * height);
  for (let y = 0; y < height; y += 1) pixels[y * rowBytes] = 0;
  const crcTable = (() => { const t = []; for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4); sum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([length, body, sum]);
  };
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(pixels, { level: 0 })), chunk('IEND', Buffer.alloc(0))]);
}

async function upload(event, bytes, type = 'image/png') {
  const response = await fetch(`${harness.baseUrl}/api/events/${event.id}/files?name=bg.png&commandId=${cid()}`, {
    method: 'POST', headers: { cookie: cookies.manager, 'content-type': type }, body: bytes,
  });
  return { status: response.status, json: await response.json().catch(() => ({})) };
}

test('draw-style-accepts-a-small-own-image-and-rejects-big-or-foreign-files', async () => {
  const event = await createEvent();
  const other = await createEvent();
  const small = await upload(event, floorplanPng());
  assert.equal(small.status, 201, JSON.stringify(small.json));
  const saved = await operator(event, 'draw.style.save', { textColor: '#FFFFFF', bgColor: '#102030', bgImage: { fileId: small.json.file.fileId } });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.drawStyle.bgImageFileId, small.json.file.fileId);
  assert.equal(saved.json.drawStyle.textColor, '#ffffff');
  const pub = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.equal(pub.drawStyle.bgColor, '#102030');
  assert.equal(pub.drawStyle.bgImage.fileId, small.json.file.fileId);
  assert.equal((await fetch(`${harness.baseUrl}/api/public/events/${event.slug}/files/${small.json.file.fileId}`)).status, 200);

  assert.equal((await operator(event, 'draw.style.save', { textColor: 'red' })).status, 400);
  const foreign = await upload(other, floorplanPng());
  assert.equal((await operator(event, 'draw.style.save', { bgImage: { fileId: foreign.json.file.fileId } })).status, 404, 'another event file');
  const big = await upload(event, noisePng(430, 400));
  assert.equal(big.status, 201, JSON.stringify(big.json));
  assert.ok(big.json.file.size >= 500000, `fixture must be 500KB+ (${big.json.file.size})`);
  assert.equal((await operator(event, 'draw.style.save', { bgImage: { fileId: big.json.file.fileId } })).status, 400);
  assert.equal((await operator(event, 'draw.style.save', { bgImage: null, bgColor: '' })).status, 200);
  const cleared = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.equal(cleared.drawStyle.bgImage, null);
  const noFeature = await createEvent({ features: ['screen'] });
  assert.equal((await operator(noFeature, 'draw.style.save', { textColor: '#000000' })).status, 409);
});

test('number-call-program-skips-people-without-a-lucky-number', async () => {
  const event = await createEvent({ workspace: { luckyConfig: { min: 1, max: 1 } } });
  const deskIn = await seedDesk(event, 'IN');
  const withNumber = await register(event, '번호있음');
  const without = await register(event, '번호없음'); // range of one number is exhausted
  await scanOk(event, deskIn, withNumber);
  await scanOk(event, deskIn, without);
  const { program } = await seedProgram(event, { quota: 1, requireLuckyNumber: true });
  assert.equal(await eligibleCount(event, program.id), 1);
  const run = await operator(event, 'draw.program.run', { id: program.id, count: 1 });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  assert.equal(run.json.winners[0].id, withNumber.id);
  assert.equal(typeof run.json.winners[0].luckyNumber, 'number');
});
