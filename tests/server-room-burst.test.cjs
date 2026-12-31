'use strict';
// A whole room presses in the same moment. 2026-12-30: 300 answers at once lost 119 of them to server errors and stopped
// another event's page, because each one waited for its turn on a database connection.
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const h = require('./helpers/postgres-api-server.cjs');
const { emptyWorkspace } = require('../server/state');
const { createBatchQueue } = require('../server/event-queue');
const { failure, clean } = require('../server/commands/shared.ts');

const test = h.databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);
const suffix = crypto.randomUUID().replace(/-/g, '');
let api, manager, number = 0;

before(async () => {
  if (!h.databaseUrl) return;
  api = await h.startApiHarness();
  await h.insertAccount(api.database, { id: `m-${suffix}`, orgId: h.LEGACY_ORG, role: 'MANAGER', name: '합성 담당', email: `m-${suffix}@example.test` });
  manager = await h.sessionCookie(api, `m-${suffix}`);
});
after(async () => { if (api) await api.close(); });

const until = new Date(Date.now() + 30 * 86400000).toISOString();
const quiz = (more = {}) => ({ id: 'quiz', type: 'quiz', title: '문제', status: 'OPEN', published: true, visible: true, quizKind: 'text', answer: '가', answers: ['가'], ...more });

async function room(count, workspace = {}, features = ['quiz', 'draw', 'poll', 'screen']) {
  number += 1;
  const eventId = `burst-${number}-${suffix}`;
  const people = Array.from({ length: count }, (_, i) => ({
    id: `p${i}-${eventId}`, name: `참가자 ${i}`, phone: `010${String(10000000 + i)}`, email: '', company: '합성', group: '일반',
    status: 'APPROVED', inside: true, everIn: true, revoked: false, ticket: `ET:${eventId}:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: until, registrationType: 'PRE', paymentStatus: 'FREE', answers: {}, consent: null, createdAt: until,
  }));
  await h.insertEvent(api.database, {
    orgId: h.LEGACY_ORG, id: eventId, slug: eventId, payload: { id: eventId, slug: eventId, name: '합성 행사', date: '2027-01-16', stage: 'LIVE', features },
    workspace: { ...emptyWorkspace(), participants: people, ...workspace },
  });
  await h.insertMembership(api.database, `m-${suffix}`, eventId, ['all']);
  const press = (ticket, command, payload, id = crypto.randomUUID()) => h.requestJson(api.baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST', bearer: ticket, body: { commandId: id, command, payload },
  });
  const stored = async () => (await api.database.query('SELECT payload, revision FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0];
  return { eventId, people, press, stored };
}

test('everyone answers at once: every answer is saved once, in the order it arrived, and nobody else has to wait', async () => {
  const one = await room(60, { modules: [quiz()] }), other = await room(3);
  const before = await one.stored(), again = crypto.randomUUID();
  const extra = [
    one.press(one.people[0].ticket, 'response.submit', { moduleId: 'quiz', answer: '가' }, again),
    one.press(one.people[0].ticket, 'response.submit', { moduleId: 'quiz', answer: '가' }, again),
  ];
  const answers = one.people.slice(1).map((person) => one.press(person.ticket, 'response.submit', { moduleId: 'quiz', answer: `답 ${person.name}` }));
  const wrong = [
    one.press(one.people[1].ticket, 'response.submit', { moduleId: 'quiz', answer: '두 번째 답' }),
    one.press(`ET:${one.eventId}:T-${'x'.repeat(43)}`, 'response.submit', { moduleId: 'quiz', answer: '가' }),
    one.press(one.people[2].ticket, 'response.submit', { moduleId: '없는 문제', answer: '가' }),
  ];
  const page = h.requestJson(api.baseUrl, `/api/public/events/${other.eventId}`);
  const operator = h.requestJson(api.baseUrl, `/api/events/${one.eventId}/commands`, {
    method: 'POST', cookie: manager, body: { commandId: crypto.randomUUID(), command: 'module.save', payload: { type: 'survey', title: '만족도', questions: ['전체'] } },
  });
  const [twice, replies, refused, seen, made] = [await Promise.all(extra), await Promise.all(answers), await Promise.all(wrong), await page, await operator];

  assert.deepEqual(twice.map((reply) => reply.status).sort(), [200, 201], 'the same press sent twice is one answer');
  assert.equal(twice[0].json.response.id, twice[1].json.response.id);
  assert.deepEqual([...new Set(replies.map((reply) => reply.status))], [201]);
  replies.forEach((reply, i) => assert.deepEqual([reply.json.response.participantId, reply.json.response.answer], [one.people[i + 1].id, `답 참가자 ${i + 1}`], 'each phone gets its own answer back'));
  assert.deepEqual(refused.map((reply) => reply.status), [409, 404, 404], 'a refusal inside the crowd stays with the one it belongs to');
  assert.equal(seen.status, 200);
  assert.equal(made.status < 300, true, JSON.stringify(made.json));

  const { payload, revision } = await one.stored();
  assert.equal(payload.responses.length, 60);
  assert.equal(new Set(payload.responses.map((response) => response.participantId)).size, 60);
  assert.deepEqual(payload.responses.map((response) => response.at), payload.responses.map((response) => response.at).sort(), 'the ranking goes by who answered first');
  assert.equal(payload.audit.filter((entry) => entry.type === 'response.submit').length, 60);
  assert.ok(payload.modules.some((module) => module.title === '만족도'), 'the operator’s change is kept');
  assert.ok(Number(revision) - Number(before.revision) < 30, `saved together, not one by one (${revision - before.revision} saves)`);
  const receipts = await api.database.query("SELECT count(*)::int AS n FROM command_receipts WHERE event_id=$1 AND result->>'command'='response.submit'", [one.eventId]);
  assert.equal(receipts.rows[0].n, 60);
});

test('forty operators at once all get through, and another event does not wait for them', async () => {
  const busy = await room(3), other = await room(3);
  const save = (event, title) => h.requestJson(api.baseUrl, `/api/events/${event.eventId}/commands`, {
    method: 'POST', cookie: manager, body: { commandId: crypto.randomUUID(), command: 'module.save', payload: { type: 'survey', title, questions: ['전체'] } },
  });
  // Somebody holds the event's row, so whoever wants to save there has to wait. Waiting must not take the connections.
  let letGo, ready;
  const free = new Promise((resolve) => { letGo = resolve; }), taken = new Promise((resolve) => { ready = resolve; });
  const holder = api.database.transaction(async (client) => {
    await client.query('SELECT 1 FROM event_workspaces WHERE event_id=$1 FOR UPDATE', [busy.eventId]);
    ready();
    await free;
  });
  await taken;
  const waiting = Array.from({ length: 40 }, (_, i) => save(busy, `설문 ${i}`));
  await new Promise((resolve) => setTimeout(resolve, 300));
  const elsewhere = await save(other, '다른 행사의 설문');
  letGo();
  await holder;
  assert.equal(elsewhere.status, 201, `another event is saved while forty wait here: ${JSON.stringify(elsewhere.json)}`);
  assert.deepEqual([...new Set((await Promise.all(waiting)).map((reply) => reply.status))], [201]);
  assert.equal((await busy.stored()).payload.modules.length, 40);
});

test('a prize with one left goes to one person, and lucky numbers never repeat, however many press at once', async () => {
  const prizes = [{ id: 'one', label: '하나뿐인 경품', quantity: 1, weight: null }, { id: 'none', label: '꽝', quantity: null, weight: 5, noReward: true }];
  const it = await room(40, { rouletteConfig: { status: 'OPEN', prizes }, luckyConfig: { min: 1, max: 30 } });
  const spins = await Promise.all(it.people.map((person) => it.press(person.ticket, 'roulette.spin', {})));
  assert.deepEqual([...new Set(spins.map((reply) => reply.status))], [200], JSON.stringify(spins.find((reply) => reply.status !== 200)?.json));
  assert.ok(spins.filter((reply) => reply.json.roulette.label === '하나뿐인 경품').length <= 1);
  const numbers = await Promise.all(it.people.map((person) => it.press(person.ticket, 'lucky.assign', {})));
  const given = numbers.filter((reply) => reply.status < 300).map((reply) => reply.json.lucky.number);
  assert.equal(new Set(given).size, given.length);
  const { payload } = await it.stored();
  assert.equal(payload.rouletteResults.length, 40);
  assert.equal(payload.luckyNumbers.length, given.length);
  assert.equal(payload.rewards.length, payload.rouletteResults.filter((item) => item.rewardId).length);
});

test('one phone that sends nonsense fails alone: the others in the same moment keep their answers', async () => {
  const it = await room(30, { modules: [quiz()] });
  const nonsense = [3, 17].map((i) => it.press(it.people[i].ticket, 'response.submit', { moduleId: 'quiz', answer: { toString: 1, valueOf: 1 } }));
  const answers = it.people.map((person) => it.press(person.ticket, 'response.submit', { moduleId: 'quiz', answer: '가' }));
  assert.deepEqual([...new Set((await Promise.all(answers)).map((reply) => reply.status))], [201]);
  assert.deepEqual((await Promise.all(nonsense)).map((reply) => reply.status >= 400), [true, true]);
  const { payload } = await it.stored();
  assert.equal(payload.responses.length, 30);
  assert.equal(payload.audit.filter((entry) => entry.type === 'response.submit').length, 30);
});

nodeTest('a batch that one item breaks is halved until that item fails alone; what is everybody’s problem is not tried again', async () => {
  const saved = [], runs = [];
  const queue = createBatchQueue(async (key, items) => {
    runs.push(items.length);
    if (items.includes('broken')) throw new TypeError('broken');
    if (items.includes('no database')) throw Object.assign(new Error('down'), { code: '08006' });
    saved.push(...items);
    return items.map((value) => ({ value }));
  });
  const settle = async (items) => (await Promise.allSettled(items.map((item) => queue('event', item)))).map((outcome) => outcome.value || 'failed');
  assert.deepEqual(await settle(['a', 'b', 'broken', 'c', 'd']), ['a', 'b', 'failed', 'c', 'd']);
  assert.deepEqual(saved.sort(), ['a', 'b', 'c', 'd']);
  runs.length = 0;
  assert.deepEqual(await settle(['e', 'no database', 'f']), ['failed', 'failed', 'failed']);
  assert.deepEqual(runs, [3]);
});

// A refusal inside a batch is not rolled back, so it may not have touched anything: on a frozen event it still refuses.
nodeTest('what a room presses together refuses before it changes anything', async () => {
  const deepFreeze = (value) => { if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(deepFreeze); } return value; };
  const me = { id: 'me', name: '나', status: 'APPROVED' };
  const attempt = async (command, input, workspace, { features = ['quiz', 'draw', 'poll', 'survey'], person = me } = {}) => {
    const handler = ['response.submit', 'draw.enter'].includes(command) ? require('../server/commands/engagement') : require('../server/commands/attendee-experience');
    const ctx = deepFreeze({ command, input, event: { id: 'e', stage: 'LIVE', features }, workspace: { ...emptyWorkspace(), participants: [me], ...workspace }, participant: person, commandId: 'c1', now: '2027-01-16T03:00:00.000Z', guest: true, actor: person, rawWorkspace: workspace });
    const live = Object.assign(Object.create(ctx), { clean, fail: failure, makeId: (kind) => `${kind}-1` });
    await assert.rejects(async () => handler.apply(live), (error) => {
      assert.ok(error.status >= 400 && error.status < 500, `${command}: ${error.stack}`);
      return true;
    });
  };
  const poll = { id: 'poll', type: 'poll', title: '투표', status: 'OPEN', published: true, options: ['A', 'B'] };
  const survey = { id: 'survey', type: 'survey', title: '만족도', status: 'OPEN', published: true, questions: ['전체'] };
  const draw = { id: 'draw', type: 'draw', title: '응모', entryMode: 'ENTRY', status: 'OPEN', published: true };
  await attempt('response.submit', { moduleId: 'quiz', answer: '가' }, { modules: [quiz({ status: 'CLOSED' })] });
  await attempt('response.submit', { moduleId: 'quiz', answer: '가' }, { modules: [quiz()], responses: [{ moduleId: 'quiz', participantId: 'me' }] });
  await attempt('response.submit', { moduleId: 'quiz', answer: '' }, { modules: [quiz()] });
  await attempt('response.submit', { moduleId: 'quiz', answer: '다' }, { modules: [quiz({ quizKind: 'choice', options: ['가', '나'] })] });
  await attempt('response.submit', { moduleId: 'poll', answer: 'C' }, { modules: [poll] });
  await attempt('response.submit', { moduleId: 'survey', ratings: { 전체: 9 } }, { modules: [survey] });
  await attempt('response.submit', { moduleId: 'quiz', answer: '가' }, { modules: [quiz()] }, { person: { ...me, status: 'PENDING' } });
  await attempt('draw.enter', { moduleId: 'draw' }, { modules: [{ ...draw, status: 'CLOSED' }] });
  await attempt('draw.enter', { moduleId: 'draw' }, { modules: [draw], drawEntries: [{ moduleId: 'draw', participantId: 'me' }] });
  await attempt('lucky.assign', {}, { luckyConfig: { min: 1, max: 1 }, luckyNumbers: [{ participantId: 'you', number: 1 }] });
  await attempt('lucky.assign', {}, {}, { features: [] });
  await attempt('roulette.spin', {}, { rouletteConfig: { status: 'CLOSED', prizes: [{ id: 'a', label: '가', quantity: 1, weight: null }] } });
  await attempt('roulette.spin', {}, { rouletteConfig: { status: 'OPEN', prizes: [{ id: 'a', label: '가', quantity: 1, weight: null }] }, rouletteResults: [{ participantId: 'you', prizeId: 'a' }] });
  await attempt('roulette.spin', { rouletteId: '없음' }, {});
  const teams = [{ id: 't1', name: '하나', order: 1 }, { id: 't2', name: '둘', order: 2 }];
  await attempt('vote.ranked', { picks: [{ teamId: 't1', rank: 1 }] }, { teams, voteConfig: { status: 'CLOSED', pickCount: 1 } });
  await attempt('vote.ranked', { picks: [{ teamId: 'x', rank: 1 }] }, { teams, voteConfig: { status: 'OPEN', pickCount: 1 } });
  await attempt('vote.ranked', { picks: [{ teamId: 't1', rank: 1 }] }, { teams, voteConfig: { status: 'OPEN', pickCount: 1 }, votes: [{ participantId: 'me' }] });
});
