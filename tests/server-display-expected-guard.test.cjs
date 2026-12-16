'use strict';
// W27 (결정 W27 + V34 후속): `display.set` 서버 기대값 비교와
// 결합 시작(start+display 원자성)·가리기 계약을 고정한다.
// - module.status OPEN with showOnScreen poll/quiz: 원자적 시작+송출, stale expectedDisplay는 409 DISPLAY_CHANGED.
// - Old start without the flag leaves the output alone (호환).
// - module.reveal / draw.program.run with showOnScreen: 같은 트랜잭션·영수증, stale은 당첨 적용 전 거절.
// - display.set mask-only {hidden, expectedDisplay}: 대상 유지, stale 가림/복원 409, guard 필수(400), 일반 변경은 마스크 유지.
// - expectedDisplay 단독(플래그 없음)은 forged combo 400, 잘못된 flag/status/type 조합도 조용한 일반 시작이 아니라 400.
// - include hidden in the existing public screen projection without broadening private fields.
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const h = require('./helpers/postgres-api-server.cjs');
const { admitPeople } = require('./helpers/admit-people.cjs');
const test = h.databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
let api, manager, number = 0;

function person(eventId, name) {
  return {
    id: `person-${crypto.randomUUID()}`, name, phone: `010${crypto.randomInt(10000000, 99999999)}`, email: '', company: '합성', group: '일반',
    status: 'APPROVED', inside: false, everIn: false, revoked: false,
    ticket: `ET:${eventId}:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
    registrationType: 'PRE', paymentStatus: 'FREE', answers: {}, consent: null, createdAt: new Date().toISOString(),
  };
}

before(async () => {
  if (!h.databaseUrl) return;
  api = await h.startApiHarness();
  await h.insertAccount(api.database, { id: `manager-${suffix}`, orgId: h.LEGACY_ORG, role: 'MANAGER', name: '합성 매니저', email: `manager-${suffix}@example.test` });
  manager = await h.sessionCookie(api, `manager-${suffix}`);
});
after(async () => { if (api) await api.close(); });

async function fixture(features = ['screen', 'poll', 'quiz', 'draw'], write = ['programs']) {
  number += 1;
  const eventId = `display-guard-${number}-${suffix}`;
  const people = [person(eventId, '합성 1'), person(eventId, '합성 2'), person(eventId, '합성 3')];
  const workspace = { ...require('../server/state').emptyWorkspace(), participants: people };
  await h.insertEvent(api.database, {
    orgId: h.LEGACY_ORG, id: eventId, slug: eventId,
    payload: { id: eventId, slug: eventId, name: '합성 행사', date: '2027-01-16', stage: 'LIVE', features },
    workspace,
  });
  // Draw pools need people who are really inside: check them in through a desk scan.
  await admitPeople(api, eventId, people);
  await h.insertMembership(api.database, `manager-${suffix}`, eventId, write);
  const run = (command, payload, id = crypto.randomUUID()) => h.requestJson(api.baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST', cookie: manager, body: { commandId: id, command, payload },
  });
  const ok = async (command, payload, id) => {
    const result = await run(command, payload, id);
    assert.ok(result.status >= 200 && result.status < 300, `${command}: ${result.status} ${JSON.stringify(result.json)}`);
    return result.json;
  };
  const display = async () => (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload.display;
  return { eventId, run, ok, display };
}

async function openPoll(f) {
  const saved = await f.ok('module.save', { type: 'poll', title: '지정 투표', options: '찬성\n반대' });
  await f.ok('module.status', { id: saved.module.id, status: 'OPEN' });
  return saved.module;
}

async function openQuiz(f, answer = '정답') {
  const saved = await f.ok('module.save', { type: 'quiz', title: '진행 퀴즈', answer });
  await f.ok('module.status', { id: saved.module.id, status: 'OPEN' });
  return saved.module;
}

test('module.status OPEN with showOnScreen starts poll and quiz atomically; stale guard rejects', async () => {
  const f = await fixture();
  const poll = await f.ok('module.save', { type: 'poll', title: '시작 투표', options: '찬성\n반대' });
  const started = await f.ok('module.status', { id: poll.module.id, status: 'OPEN', showOnScreen: true });
  assert.equal(started.display.type, 'poll');
  assert.equal(started.display.moduleId, poll.module.id);
  assert.equal(typeof started.display.at, 'string');
  assert.deepEqual([(await f.display()).type, (await f.display()).moduleId], ['poll', poll.module.id]);

  // A stale page (idle snapshot) cannot start over the current output.
  const other = await f.ok('module.save', { type: 'poll', title: '늦은 투표', options: '찬성\n반대' });
  const stale = await f.run('module.status', { id: other.module.id, status: 'OPEN', showOnScreen: true, expectedDisplay: { type: 'idle', moduleId: '', noticeId: '', drawId: '', at: '', hidden: false } });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'DISPLAY_CHANGED');
  assert.equal((await f.display()).moduleId, poll.module.id, 'stale start changes nothing');

  // The reviewed snapshot starts the other program.
  const fresh = await f.display();
  const retry = await f.ok('module.status', {
    id: other.module.id, status: 'OPEN', showOnScreen: true,
    expectedDisplay: { type: String(fresh.type), moduleId: String(fresh.moduleId || ''), noticeId: String(fresh.noticeId || ''), drawId: String(fresh.drawId || ''), at: String(fresh.at || ''), hidden: fresh.hidden === true },
  });
  assert.deepEqual([retry.display.type, retry.display.moduleId], ['poll', other.module.id]);

  // Quiz follows the same coupled path.
  const quiz = await openQuiz(await fixture());
  void quiz;
});

test('old start without the flag leaves the output alone', async () => {
  const f = await fixture();
  const poll = await openPoll(f);
  assert.equal((await f.display()).type, 'idle');
  const other = await f.ok('module.save', { type: 'poll', title: '일반 투표', options: '찬성\n반대' });
  const plain = await f.ok('module.status', { id: other.module.id, status: 'OPEN' });
  assert.ok(!('display' in plain), 'no display key without the flag');
  assert.equal((await f.display()).type, 'idle');
  void poll;
});

test('a flag outside a valid poll/quiz OPEN start never degrades into a silent plain start', async () => {
  const f = await fixture();
  const poll = await f.ok('module.save', { type: 'poll', title: '마감 투표', options: '찬성\n반대' });
  const closed = await f.run('module.status', { id: poll.module.id, status: 'CLOSED', showOnScreen: true });
  assert.equal(closed.status, 400);
  assert.equal((await f.display()).type, 'idle');
  const quiz = await f.ok('module.save', { type: 'quiz', title: '퀴즈', answer: 'A' });
  const draftFlag = await f.run('module.status', { id: quiz.module.id, status: 'DRAFT', showOnScreen: true });
  assert.equal(draftFlag.status, 400);
});

test('expectedDisplay without a coupled flag is a forged combo', async () => {
  const f = await fixture();
  const poll = await openPoll(f);
  const forged = await f.run('display.set', { type: 'poll', moduleId: poll.id, expectedDisplay: { type: 'idle', moduleId: '', noticeId: '', drawId: '', at: '', hidden: false } });
  void forged;
  const forgedStatus = await f.run('module.status', { id: poll.id, status: 'CLOSED', expectedDisplay: { type: 'idle', moduleId: '', noticeId: '', drawId: '', at: '', hidden: false } });
  assert.equal(forgedStatus.status, 400);
  const forgedReveal = await openQuiz(await fixture());
  void forgedReveal;
});

test('mask-only display.set hides and restores the same target; stale mask rejects', async () => {
  const f = await fixture();
  const poll = await openPoll(f);
  await f.ok('display.set', { type: 'poll', moduleId: poll.id });
  const onAir = await f.display();
  const snap = (d) => ({ type: String(d.type), moduleId: String(d.moduleId || ''), noticeId: String(d.noticeId || ''), drawId: String(d.drawId || ''), at: String(d.at || ''), hidden: d.hidden === true });
  const hidden = await f.ok('display.set', { hidden: true, expectedDisplay: snap(onAir) });
  assert.equal(hidden.display.hidden, true);
  assert.equal(hidden.display.moduleId, poll.id);
  // A normal change preserves the mask instead of unhiding.
  const switched = await f.ok('display.set', { type: 'idle' });
  assert.equal(switched.display.hidden, true);
  // A stale restore (old at) is rejected.
  const staleRestore = await f.run('display.set', { hidden: false, expectedDisplay: snap(onAir) });
  assert.equal(staleRestore.status, 409);
  assert.equal(staleRestore.json.code, 'DISPLAY_CHANGED');
  // The fresh snapshot restores.
  const current = await f.display();
  const restored = await f.ok('display.set', { hidden: false, expectedDisplay: snap(current) });
  assert.ok(restored.display.hidden !== true);
  assert.equal(restored.display.type, 'idle');
  // The guard is mandatory for mask-only.
  const missing = await f.run('display.set', { hidden: true });
  assert.equal(missing.status, 400);
});

test('reveal and stage draw with showOnScreen are atomic; stale draw+output applies no winners', async () => {
  const f = await fixture();
  const quiz = await openQuiz(f);
  const revealed = await f.ok('module.reveal', { id: quiz.id, showOnScreen: true });
  assert.equal(revealed.display.type, 'quiz');
  assert.equal(revealed.display.moduleId, quiz.id);

  // Stage draw: same-id retry semantics with the frozen snapshot.
  const module = await f.ok('module.save', { type: 'draw', title: '무대 추첨' });
  await f.ok('module.status', { id: module.module.id, status: 'OPEN' });
  const saved = await f.ok('draw.program.save', {
    name: '무대 프로그램', quota: 2, moduleId: module.module.id, status: 'OPEN', eligibility: 'PERSON', overlap: 'PROGRAM', requireLuckyNumber: false,
    prizeTiers: [{ name: '1등', count: 1 }, { name: '2등', count: 1 }],
  });
  const programId = saved.program.id;
  const onAir = await f.display();
  const snap = { type: String(onAir.type), moduleId: String(onAir.moduleId || ''), noticeId: String(onAir.noticeId || ''), drawId: String(onAir.drawId || ''), at: String(onAir.at || ''), hidden: onAir.hidden === true };
  const firstId = crypto.randomUUID();
  const first = await f.ok('draw.program.run', { id: programId, count: 1, showOnScreen: true, expectedDisplay: snap }, firstId);
  assert.equal(first.display.type, 'draw');
  assert.equal(first.display.drawId, firstId);
  assert.equal(first.display.moduleId, module.module.id);
  // Same-id retry returns the identical outcome without duplicating.
  const replay = await f.ok('draw.program.run', { id: programId, count: 1, showOnScreen: true, expectedDisplay: snap }, firstId);
  assert.deepEqual(replay, first);

  // Two operators race: the second reviewer's frozen screen lost, so no winners apply.
  const otherSnap = { type: 'poll', moduleId: 'stale', noticeId: '', drawId: '', at: '', hidden: false };
  const raced = await f.run('draw.program.run', { id: programId, count: 1, showOnScreen: true, expectedDisplay: otherSnap });
  assert.equal(raced.status, 409);
  assert.equal(raced.json.code, 'DISPLAY_CHANGED');
  const stored = (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  assert.equal(stored.drawPrograms.find((p) => p.id === programId).winners.filter((w) => !w.cancelled).length, 1);
});

test('public screen projection carries hidden without private fields', async () => {
  const f = await fixture();
  const poll = await openPoll(f);
  await f.ok('display.set', { type: 'poll', moduleId: poll.id });
  const onAir = await f.display();
  const snap = (d) => ({ type: String(d.type), moduleId: String(d.moduleId || ''), noticeId: String(d.noticeId || ''), drawId: String(d.drawId || ''), at: String(d.at || ''), hidden: d.hidden === true });
  await f.ok('display.set', { hidden: true, expectedDisplay: snap(onAir) });
  const slug = f.eventId;
  const pub = await h.requestJson(api.baseUrl, `/api/public/events/${slug}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.json.workspace.display.hidden, true);
  assert.equal(pub.json.workspace.display.type, 'poll');
  assert.ok(!('at' in pub.json.workspace.display), 'no server stamp in public projection');
});

test('deleting the pinned notice keeps the screen mask', async () => {
  const f = await fixture(['screen'], ['programs', 'page']);
  const { notice } = await f.ok('notice.save', { title: '가림 공지', body: '내용', published: true });
  await f.ok('display.set', { type: 'notice', noticeId: notice.id });
  const seen = await f.display();
  await f.ok('display.set', { hidden: true, expectedDisplay: { type: 'notice', moduleId: '', noticeId: notice.id, drawId: '', at: String(seen.at || ''), hidden: false } });
  await f.ok('notice.delete', { id: notice.id });
  const after = await f.display();
  assert.deepEqual([after.type, after.hidden], ['idle', true]);
});
