'use strict';

// 당첨된 사람의 휴대폰에 나가는 것(owner 2026-12-29): 어느 추첨, 몇 등, 무슨 상품. 이름이 공개된 뒤에만, 본인에게만 나간다.
// 상태는 실제 명령으로 만든다(등록 → 입장 스캔 → 추첨 → 공개 → 취소·수령자 지정).

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  databaseUrl, startApiHarness, insertAccount, insertEvent, insertMembership, insertAssignment, sessionCookie, requestJson, LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');
const { publicWorkspace } = require('../server/public-events.js');
const { tierLabel, tierParts } = require('../server/prize-tiers.js');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
const accounts = { manager: `dw-manager-${suffix}`, staff: `dw-staff-${suffix}` };
const cookies = {};
let harness;
let counter = 0;
const cid = () => `dw-${crypto.randomUUID()}`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 행사 하나와 입장한 사람들. people: [이름, 소속] */
async function eventWith(people) {
  counter += 1;
  const id = `dw-${counter}-${suffix}`;
  const fields = [
    { id: 'name', label: '이름', type: 'text', required: true, options: [] },
    { id: 'phone', label: '연락처', type: 'text', required: true, options: [] },
    { id: 'company', label: '소속', type: 'text', required: false, options: [] },
  ];
  await insertEvent(harness.database, {
    orgId: LEGACY_ORG, id, slug: id,
    payload: { id, slug: id, name: '당첨 알림', date: '2026-12-29', start: '09:00', end: '17:00', capacity: 500, stage: 'LIVE', features: ['draw', 'screen', 'reward'] },
    workspace: {
      participants: [], fields, publishedFields: fields, formVersion: 1, publishedVersion: 1, registrationOpen: true, approvalRequired: false,
      consentText: '', consentVersion: 1, notices: [], program: [], venue: { name: '', address: '', directions: '', contact: '', description: '' },
      groups: ['일반'], desks: [], booths: [], assignments: [], checks: [], visits: [], modules: [], responses: [], questions: [], photos: [], posts: [],
      messages: [], reports: [], payments: [], rewards: [], audit: [], display: { type: 'idle', moduleId: null }, branding: { tagline: '', logo: null, keyvisual: null },
      stampMode: 'STAFF', allowReentry: true, price: 0, luckyNumbers: [], rouletteResults: [], teams: [], votes: [], voteConfig: null, rouletteConfig: null,
      luckyConfig: null, drawPrograms: [],
    },
  });
  await insertMembership(harness.database, accounts.manager, id, ['all']);
  const run = async (command, payload, expected = [200, 201]) => {
    const result = await requestJson(harness.baseUrl, `/api/events/${id}/commands`, { method: 'POST', cookie: cookies.manager, body: { commandId: cid(), command, payload } });
    assert.ok(expected.includes(result.status), `${command}: ${JSON.stringify(result.json)}`);
    return result.json;
  };
  const { desk } = await run('desk.save', { name: '입구', action: 'IN', mode: 'desk', open: true });
  const assignmentId = `assignment-${crypto.randomUUID()}`;
  await insertAssignment(harness.database, { id: assignmentId, accountId: accounts.staff, eventId: id, type: 'DESK', targetId: desk.id });
  const persons = [];
  for (const [name, company] of people) {
    const { participant } = await run('participant.create', { name, phone: `010${crypto.randomInt(10000000, 99999999)}`, company });
    const scanned = await requestJson(harness.baseUrl, `/api/events/${id}/commands`, {
      method: 'POST', cookie: cookies.staff, body: { commandId: cid(), command: 'check.scan', assignmentId, payload: { deskId: desk.id, ticket: participant.ticket } },
    });
    assert.equal(scanned.status, 200, JSON.stringify(scanned.json));
    persons.push(participant);
  }
  const program = async (extra) => {
    const { module } = await run('module.save', { type: 'draw', title: '무대 추첨', options: '' });
    await run('module.status', { id: module.id, status: 'OPEN' });
    return (await run('draw.program.save', { name: '경품 추첨', moduleId: module.id, status: 'OPEN', overlap: 'NONE', ...extra })).program;
  };
  const read = async (person) => {
    const result = await requestJson(harness.baseUrl, `/api/public/events/${id}${person ? '/ticket' : ''}`, person ? { bearer: person.ticket } : {});
    assert.equal(result.status, 200, JSON.stringify(result.json));
    return result.json.workspace;
  };
  return { run, persons, program, read };
}

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  for (const [key, role] of [['manager', 'MANAGER'], ['staff', 'STAFF']]) {
    await insertAccount(harness.database, { orgId: LEGACY_ORG, id: accounts[key], role, name: key, email: `${accounts[key]}@example.test` });
    cookies[key] = await sessionCookie(harness, accounts[key]);
  }
});
after(async () => { if (harness) await harness.close(); });

test('only the winner is told which draw, which place and which prize, and only once the name is out', async () => {
  const { run, persons, program, read } = await eventWith([['가온', '한울'], ['나래', '한울']]);
  const { id } = await program({ quota: 1, prizeTiers: [{ name: '1등', count: 1, prize: '노트북' }] });
  await run('draw.program.run', { id, count: 1 });

  // 공개 전: 번호만 부르는 동안에는 누구에게도 나가지 않는다.
  for (const person of persons) assert.deepEqual((await read(person)).rewards, [], 'nobody is told before the name');
  assert.equal((await read()).drawPrograms[0].winners[0].identityHidden, true);

  await wait(3200);
  const all = await read();
  const winner = persons.find((person) => person.name === all.drawPrograms[0].winners[0].name);
  const other = persons.find((person) => person !== winner);
  const [reward] = (await read(winner)).rewards;
  assert.equal(reward.status, 'READY');
  assert.equal(reward.name, '1등 노트북', 'the desk and the lists keep the one line');
  assert.deepEqual({ ...reward.draw, at: typeof reward.draw.at }, { name: '경품 추첨', place: '1등', prize: '노트북', at: 'string' });
  assert.deepEqual((await read(other)).rewards, [], 'nobody else is told');
  assert.deepEqual(all.rewards, [], 'a phone without a ticket is told nothing');

  // 참가자에게 내린 추첨의 이름은 나가지 않고, 취소한 당첨은 받을 수 있는 것이 아니다.
  await run('draw.program.save', { id, name: '경품 추첨', published: false });
  assert.equal((await read(winner)).rewards[0].draw.name, '');
  await run('draw.program.cancel-winner', { id, winnerIndex: 0 });
  assert.equal((await read(winner)).rewards[0].status, 'CANCELLED');
});

test('a company that won is nobody on a phone until the operator names who receives it', async () => {
  const { run, persons, program, read } = await eventWith([['다솜', '새림'], ['라온', '새림']]);
  const { id } = await program({ quota: 1, eligibility: 'COMPANY', prizeTiers: [{ name: '참가상', count: 1, prize: '' }] });
  await run('draw.program.run', { id, count: 1 });
  await wait(3200);
  for (const person of persons) assert.deepEqual((await read(person)).rewards, [], 'a colleague is not the winner');

  const before = Date.now();
  const { reward } = await run('reward.assign', { id: `drawreward-${id}-c0`, participantId: persons[1].id });
  const [own] = (await read(persons[1])).rewards;
  assert.equal(own.id, reward.id);
  assert.deepEqual({ ...own.draw, at: '' }, { name: '경품 추첨', place: '참가상', prize: '', at: '' });
  assert.ok(Date.parse(own.draw.at) >= before - 1000, 'it became this person\'s when the operator named them, not when it was drawn');
  assert.deepEqual((await read(persons[0])).rewards, []);
});

nodeTest('a place and a prize come back out of the one line they are kept in', () => {
  const tiers = [{ name: '1등', count: 1, prize: '노트북' }, { name: '2등', count: 3, prize: '' }, { name: '특별상', count: 1, prize: '긴'.repeat(90) }];
  for (const tier of tiers) assert.deepEqual(tierParts(tiers, tierLabel(tier)), { place: tier.name, prize: tier.prize });
  assert.deepEqual(tierParts(tiers, '없어진 등수'), { place: '', prize: '없어진 등수' }, 'a line that fits no place is said as it is');
  assert.deepEqual(tierParts(null, ''), { place: '', prize: '' });
});

nodeTest('other prizes keep their shape: no draw is claimed for a roulette, a stamp tour or a hand-out', () => {
  const at = new Date(Date.now() - 60000).toISOString();
  const own = (source) => publicWorkspace({
    participants: [{ id: 'me', status: 'APPROVED' }], modules: [], luckyNumbers: [],
    drawPrograms: [{ id: 'p', name: '추첨', quota: 1, moduleId: 'm', status: 'OPEN', published: true, winners: [{ id: 'me', name: '나', kind: 'PERSON', identityRevealAt: at }] }],
    rewards: [{ id: 'r', participantId: 'me', name: '상품', status: 'READY', at, ...(source ? { source } : {}) }],
  }, { id: 'e', slug: 'e', features: ['draw'] }, { id: 'me' }).rewards[0];
  for (const source of [undefined, { kind: 'roulette', prizeId: 'x' }, { kind: 'stamp', count: 3 }]) assert.deepEqual(own(source), { id: 'r', participantId: 'me', name: '상품', status: 'READY', at });
  assert.deepEqual(own({ kind: 'draw', programId: 'p', winnerIndex: 0 }).draw, { name: '추첨', place: '', prize: '', at }, 'a draw without prizes says only that it was won');
});
