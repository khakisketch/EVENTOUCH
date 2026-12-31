'use strict';
// W05 quiz: multiple answers, server auto-grade, ordering/deletion, live
// one-question-at-a-time progression, and answer-leak negatives.
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const h = require('./helpers/postgres-api-server.cjs');
const { normalizeQuizAnswer, gradeQuizAnswer, parseQuizAnswers, contrastRatio } = require('../server/quiz-answer');

const test = h.databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);
const suffix = crypto.randomUUID().replace(/-/g, '');
let api, manager, staff, other, number = 0;

function person(eventId, name) {
  return {
    id: `person-${crypto.randomUUID()}`, name, phone: `010${crypto.randomInt(10000000, 99999999)}`, email: '', company: '합성', group: '일반',
    status: 'APPROVED', inside: false, everIn: true, revoked: false,
    ticket: `ET:${eventId}:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
    registrationType: 'PRE', paymentStatus: 'FREE', answers: {}, consent: null, createdAt: new Date().toISOString(),
  };
}

before(async () => {
  if (!h.databaseUrl) return;
  api = await h.startApiHarness();
  for (const [key, role] of [['m', 'MANAGER'], ['s', 'STAFF'], ['o', 'MANAGER']]) {
    await h.insertAccount(api.database, { id: `${key}-${suffix}`, orgId: h.LEGACY_ORG, role, name: `합성 ${key}`, email: `${key}-${suffix}@example.test` });
  }
  manager = await h.sessionCookie(api, `m-${suffix}`);
  staff = await h.sessionCookie(api, `s-${suffix}`);
  other = await h.sessionCookie(api, `o-${suffix}`);
});
after(async () => { if (api) await api.close(); });

async function fixture(features = ['quiz', 'screen']) {
  number += 1;
  const eventId = `quiz-live-${number}-${suffix}`;
  const people = [person(eventId, 'A'), person(eventId, 'B'), person(eventId, 'C')];
  const workspace = { ...require('../server/state').emptyWorkspace(), participants: people };
  await h.insertEvent(api.database, {
    orgId: h.LEGACY_ORG, id: eventId, slug: eventId,
    payload: { id: eventId, slug: eventId, name: '합성 행사', date: '2027-01-16', stage: 'LIVE', features },
    workspace,
  });
  await h.insertMembership(api.database, `m-${suffix}`, eventId, ['all']);
  await h.insertMembership(api.database, `s-${suffix}`, eventId, ['onsite']);
  const op = (command, payload, id = crypto.randomUUID(), cookie = manager) => h.requestJson(api.baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST', cookie, body: { commandId: id, command, payload },
  });
  const ok = async (command, payload, id) => {
    const r = await op(command, payload, id);
    assert.ok(r.status >= 200 && r.status < 300, `${command}: ${r.status} ${JSON.stringify(r.json)}`);
    return r.json;
  };
  const submit = (p, moduleId, answer) => h.requestJson(api.baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST', bearer: p.ticket, body: { commandId: crypto.randomUUID(), command: 'response.submit', payload: { moduleId, answer } },
  });
  const pub = async () => (await h.requestJson(api.baseUrl, `/api/public/events/${eventId}`)).json;
  const mine = async (p) => (await h.requestJson(api.baseUrl, `/api/public/events/${eventId}/ticket`, { bearer: p.ticket })).json;
  const ws = async () => (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload;
  return { eventId, people, op, ok, submit, pub, mine, ws };
}

test('normalization: NFKC, lower case, all whitespace removed, punctuation kept', () => {
  assert.equal(normalizeQuizAnswer('Republic of Korea'), 'republicofkorea');
  assert.equal(normalizeQuizAnswer('대한 민국'), normalizeQuizAnswer('대한민국'));
  assert.equal(normalizeQuizAnswer('ＡＢＣ １２３'), 'abc123');
  assert.notEqual(normalizeQuizAnswer('a-b'), normalizeQuizAnswer('ab'));
  assert.equal(gradeQuizAnswer({ answer: 'EventOuch' }, ' event ouch '), true);
  assert.equal(gradeQuizAnswer({ answers: ['A', 'B'], answer: 'A' }, 'b'), true);
  assert.equal(gradeQuizAnswer({ answers: ['A'] }, ''), false);
  assert.deepEqual(parseQuizAnswers({ answers: ['Seoul', 'se oul', ' 서울 '] }).answers, ['Seoul', '서울']);
  assert.ok(parseQuizAnswers({ answers: ['x'.repeat(101)] }).error);
  assert.ok(parseQuizAnswers({ answers: Array.from({ length: 21 }, (_, i) => `a${i}`) }).error);
  assert.ok(parseQuizAnswers({ answers: ['  '] }).error);
  assert.ok(contrastRatio('#000000', '#ffffff') > 20);
  // client mirror stays identical
  const fs = require('node:fs');
  assert.match(fs.readFileSync(require('node:path').join(__dirname, '../apps/web/lib/quiz-answer.ts'), 'utf8'), /normalize\('NFKC'\)/);
});

test('live quiz journey: answers hidden before reveal, auto-grade stored, stale/replay/permission negatives', async () => {
  const f = await fixture();
  const [A, B, C] = f.people;
  const q1 = (await f.ok('module.save', { type: 'quiz', title: '1번', answers: ['Republic of Korea', '한국'] })).module;
  const q2 = (await f.ok('module.save', { type: 'quiz', title: '2번', answer: 'Seoul' })).module;
  assert.deepEqual(q1.answers, ['Republic of Korea', '한국']);
  assert.equal(q1.answer, 'Republic of Korea');
  assert.deepEqual(q2.answers, ['Seoul']);
  assert.equal(q2.answer, 'Seoul');

  // negatives before start
  assert.equal((await f.op('quiz.live.start', { expectedRevision: 0 }, undefined, staff)).status, 403);
  assert.equal((await f.op('quiz.live.start', { expectedRevision: 0 }, undefined, other)).status >= 400, true);
  assert.equal((await f.op('quiz.live.next', { expectedRevision: 0 })).status, 409);

  const startId = crypto.randomUUID();
  const started = await f.ok('quiz.live.start', { expectedRevision: 0 }, startId);
  assert.equal(started.quizLive.phase, 'INTRO');
  // replay with same command id and same payload -> single effect
  const replay = await f.op('quiz.live.start', { expectedRevision: 0 }, startId);
  assert.equal(replay.status, 200);
  assert.equal((await f.ws()).quizLive.revision, 1);
  // same command id, different payload -> 409
  assert.equal((await f.op('quiz.live.start', { expectedRevision: 5 }, startId)).status, 409);
  // second start refused
  assert.equal((await f.op('quiz.live.start', { expectedRevision: 1 })).status, 409);
  // live mode blocks individual open
  assert.equal((await f.op('module.status', { id: q1.id, status: 'OPEN' })).status, 409);
  // INTRO: submissions not accepted, nothing public about questions
  assert.equal((await f.submit(A, q1.id, '한국')).status, 409);
  assert.equal((await f.pub()).workspace.quizLive.phase, 'INTRO');

  // next -> Q1 QUESTION; stale revision rejected
  const nextId = crypto.randomUUID();
  const n1 = await f.ok('quiz.live.next', { expectedRevision: 1 }, nextId);
  assert.equal(n1.quizLive.phase, 'QUESTION');
  assert.equal((await f.op('quiz.live.next', { expectedRevision: 1 })).status, 409, 'stale revision (two windows / double press)');
  assert.equal((await f.op('quiz.live.next', { expectedRevision: 1 }, nextId)).status, 200, 'receipt replay');
  assert.equal((await f.ws()).quizLive.revision, 2);
  assert.equal((await f.ws()).display.moduleId, q1.id);

  const a1 = await f.submit(A, q1.id, ' REPUBLIC of korea ');
  assert.equal(a1.status, 201, JSON.stringify(a1.json));
  assert.equal((await f.submit(B, q1.id, '일본')).status, 201);
  assert.equal((await f.submit(A, q1.id, '한국')).status, 409, 'duplicate submit');

  // leak checks while open
  const publicOpen = JSON.stringify(await f.pub());
  const own = await f.mine(A);
  const aOpen = JSON.stringify(own);
  for (const needle of ['autoGrade', 'manualGrade', 'Republic of Korea']) {
    assert.ok(!publicOpen.includes(needle), `public leaks ${needle}`);
    assert.ok(!aOpen.includes(needle), `own projection leaks ${needle}`);
  }
  assert.ok(own.workspace.modules.every((m) => m.answers === undefined && m.answer === undefined), 'no answer on any module');
  assert.ok((await f.pub()).workspace.modules.every((m) => m.answers === undefined && m.answer === undefined));
  assert.ok(!JSON.stringify(a1.json).includes('autoGrade'), 'submit reply');
  assert.ok(!JSON.stringify(a1.json).includes('result'), 'submit reply has no result');
  assert.ok(!aOpen.includes('"result"'), 'own projection carries no result before reveal');
  assert.equal((await f.pub()).workspace.modules.find((m) => m.id === q1.id).count, 2);

  // stored grades are exact before anything is revealed
  const stored = (await f.ws()).responses;
  assert.equal(stored.find((r) => r.participantId === A.id).autoGrade, true);
  assert.equal(stored.find((r) => r.participantId === B.id).autoGrade, false);

  // one press: intake closes AND the answer is shown (two steps per question)
  const revealStep = await f.ok('quiz.live.next', { expectedRevision: 2 });
  assert.equal(revealStep.quizLive.phase, 'REVEAL');
  assert.equal((await f.submit(C, q1.id, '한국')).status, 409, 'after the reveal submissions are refused');
  assert.equal((await f.ws()).modules.find((m) => m.id === q1.id).status, 'CLOSED');
  const publicRev = await f.pub();
  const mod = publicRev.workspace.modules.find((m) => m.id === q1.id);
  assert.deepEqual(mod.answers, ['Republic of Korea', '한국']);
  assert.equal((await f.mine(A)).workspace.responses[0].result, 'CORRECT');
  assert.equal((await f.mine(B)).workspace.responses[0].result, 'INCORRECT');
  assert.ok(!JSON.stringify(await f.mine(A)).includes('autoGrade'));
  // manual grading wins over auto
  const rid = stored.find((r) => r.participantId === B.id).id;
  await f.ok('response.grade', { moduleId: q1.id, responseId: rid, grade: 'CORRECT', expectedGradeVersion: 0 });
  assert.equal((await f.mine(B)).workspace.responses[0].result, 'CORRECT');
  // revealed quiz cannot be revoked via individual commands during live
  assert.equal((await f.op('module.reveal', { id: q1.id })).status, 409);

  // Q2
  await f.ok('quiz.live.next', { expectedRevision: 3 });
  const live2 = (await f.pub()).workspace.quizLive;
  assert.deepEqual([live2.phase, live2.index, live2.total, live2.moduleId], ['QUESTION', 1, 2, q2.id]);
  assert.equal((await f.submit(A, q2.id, 'SEOUL')).status, 201);
  // Q1 data preserved
  assert.equal((await f.ws()).responses.filter((r) => r.moduleId === q1.id).length, 2);
  // delete refused for answered / live questions
  assert.equal((await f.op('module.delete', { ids: [q1.id] })).status, 409);
  // end mid-way
  const ended = await f.ok('quiz.live.end', { expectedRevision: 4 });
  assert.equal(ended.quizLive.active, false);
  assert.equal((await f.ws()).modules.find((m) => m.id === q2.id).status, 'CLOSED');
  assert.equal((await f.pub()).workspace.quizLive, null);
  assert.equal((await f.op('quiz.live.next', { expectedRevision: 5 })).status, 409);
});

test('a run begun before the one-press flow (stored CLOSED phase) still reaches REVEAL', async () => {
  const f = await fixture();
  const q = (await f.ok('module.save', { type: 'quiz', title: '옛 진행', answer: 'a' })).module;
  await f.ok('quiz.live.start', { expectedRevision: 0 });
  await f.ok('quiz.live.next', { expectedRevision: 1 });
  const raw = await f.ws();
  raw.quizLive.phase = 'CLOSED';
  raw.modules.find((m) => m.id === q.id).status = 'CLOSED';
  await api.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(raw)]);
  const out = await f.ok('quiz.live.next', { expectedRevision: 2 });
  assert.equal(out.quizLive.phase, 'REVEAL');
  assert.equal((await f.ws()).modules.find((m) => m.id === q.id).revealed, true);
  const done = await f.ok('quiz.live.next', { expectedRevision: 3 });
  assert.equal(done.quizLive.active, false);
});

test('a different event and an unrelated operator cannot drive the quiz', async () => {
  const f = await fixture();
  const g = await fixture();
  await f.ok('module.save', { type: 'quiz', title: 'Q', answer: 'a' });
  const foreign = await h.requestJson(api.baseUrl, `/api/events/${f.eventId}/commands`, {
    method: 'POST', cookie: other, body: { commandId: crypto.randomUUID(), command: 'quiz.live.start', payload: { expectedRevision: 0 } },
  });
  assert.ok([403, 404].includes(foreign.status), String(foreign.status));
  assert.equal((await g.op('quiz.live.start', { expectedRevision: 0 })).status, 409, 'no quiz in the other event');
  assert.equal((await g.ws()).quizLive, undefined);
});

test('ordering, selection delete and quiz settings', async () => {
  const f = await fixture();
  const a = (await f.ok('module.save', { type: 'quiz', title: 'a', answer: '1' })).module;
  const b = (await f.ok('module.save', { type: 'quiz', title: 'b', answer: '2' })).module;
  const c = (await f.ok('module.save', { type: 'quiz', title: 'c', answer: '3' })).module;
  await f.ok('module.reorder', { ids: [c.id, a.id, b.id] });
  assert.equal((await f.op('module.reorder', { ids: [c.id, a.id] })).status, 409, 'must list all quizzes');
  await f.ok('module.status', { id: b.id, status: 'OPEN' });
  assert.equal((await f.submit(f.people[0], b.id, '2')).status, 201);
  assert.equal((await f.op('module.delete', { ids: [a.id, b.id] })).status, 409, 'all-or-nothing');
  assert.equal((await f.ws()).modules.length, 3);
  const del = await f.ok('module.delete', { ids: [a.id, c.id] });
  assert.deepEqual(del.deleted, [a.id, c.id]);
  // order applied to live snapshot
  const g = await fixture();
  const x = (await g.ok('module.save', { type: 'quiz', title: 'x', answer: '1' })).module;
  const y = (await g.ok('module.save', { type: 'quiz', title: 'y', answer: '2' })).module;
  await g.ok('module.reorder', { ids: [y.id, x.id] });
  assert.deepEqual((await g.ok('quiz.live.start', { expectedRevision: 0 })).quizLive.moduleIds, [y.id, x.id]);
  // config
  const cfg = await f.ok('quiz.config.save', { menuTitle: '퀴즈 타임', textColor: '#111111', bgColor: '#222222' });
  assert.equal(cfg.lowContrast, true);
  assert.equal((await f.op('quiz.config.save', { menuTitle: 'x', textColor: 'red', bgColor: '' })).status, 400);
  assert.equal((await f.pub()).workspace.quizConfig.menuTitle, '퀴즈 타임');
});

test('legacy single-answer quiz grades through the same path', async () => {
  const f = await fixture(['quiz']);
  const q = (await f.ok('module.save', { type: 'quiz', title: 'L', answer: 'EVENTOUCH' })).module;
  await f.ok('module.status', { id: q.id, status: 'OPEN' });
  // simulate a module stored before `answers` existed
  const raw = await f.ws();
  delete raw.modules[0].answers;
  await api.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(raw)]);
  const sent = await f.submit(f.people[0], q.id, 'event ouch');
  assert.equal(sent.status, 201, JSON.stringify(sent.json));
  assert.equal((await f.ws()).responses[0].autoGrade, true);
  // legacy stored module without `answers`
  const pubModule = (await f.pub()).workspace.modules[0];
  assert.equal(pubModule.answer, undefined);
});

test('the client report counts quiz correct answers with the same rule as the console and phones', async () => {
  const f = await fixture(['quiz']);
  const [A, B, C] = f.people;
  const q = (await f.ok('module.save', { type: 'quiz', title: 'R', answers: ['Republic of Korea', '한국'] })).module;
  await f.ok('module.status', { id: q.id, status: 'OPEN' });
  assert.equal((await f.submit(A, q.id, 'republic of korea')).status, 201);
  assert.equal((await f.submit(B, q.id, ' 한 국 ')).status, 201);
  assert.equal((await f.submit(C, q.id, '일본')).status, 201);
  await f.ok('module.status', { id: q.id, status: 'CLOSED' });
  // a manual grade still wins over the stored auto grade
  const stored = (await f.ws()).responses;
  await f.ok('response.grade', { moduleId: q.id, responseId: stored.find((r) => r.participantId === C.id).id, grade: 'CORRECT', expectedGradeVersion: 0 });
  await f.ok('event.stage', { stage: 'ENDED' });
  const report = await f.ok('report.create', { title: '결과' });
  assert.equal(report.report.snapshot.programs.find((row) => row.name === 'R').correct, 3);
});

test('one press grades everyone who wrote the same answer: all of them change, or none does', async () => {
  const f = await fixture();
  const [A, B, C] = f.people;
  const q = (await f.ok('module.save', { type: 'quiz', title: '본사는?', answers: ['서울'] })).module;
  const other = (await f.ok('module.save', { type: 'quiz', title: '다른 문제', answers: ['1'] })).module;
  await f.ok('module.status', { id: q.id, status: 'OPEN' });
  await f.ok('module.status', { id: other.id, status: 'OPEN' });
  for (const [person, answer] of [[A, '서울특별시'], [B, '서울특별시'], [C, '부산']]) assert.equal((await f.submit(person, q.id, answer)).status, 201);
  assert.equal((await f.submit(A, other.id, '2')).status, 201);
  const row = async (person, module = q) => (await f.ws()).responses.find((item) => item.moduleId === module.id && item.participantId === person.id);
  const [a, b, stray] = [await row(A), await row(B), await row(A, other)];
  const same = [{ responseId: a.id, expectedGradeVersion: 0 }, { responseId: b.id, expectedGradeVersion: 0 }];
  const done = await f.ok('response.grade', { moduleId: q.id, grade: 'CORRECT', responses: same });
  assert.deepEqual(done.responses.map((item) => [item.responseId, item.manualGrade, item.gradeVersion]), [[a.id, 'CORRECT', 1], [b.id, 'CORRECT', 1]]);
  assert.equal((await row(C)).manualGrade, undefined, 'another answer is left alone');

  // One of them changed meanwhile, or belongs to another question: nobody is touched.
  await f.ok('response.grade', { moduleId: q.id, responseId: a.id, grade: 'INCORRECT', expectedGradeVersion: 1 });
  const stale = await f.op('response.grade', { moduleId: q.id, grade: 'AUTO', responses: [{ responseId: b.id, expectedGradeVersion: 1 }, { responseId: a.id, expectedGradeVersion: 1 }] });
  assert.deepEqual([stale.status, stale.json.code], [409, 'GRADE_CHANGED']);
  assert.equal((await f.op('response.grade', { moduleId: q.id, grade: 'AUTO', responses: [{ responseId: b.id, expectedGradeVersion: 1 }, { responseId: stray.id, expectedGradeVersion: 0 }] })).status, 404);
  assert.deepEqual([(await row(B)).manualGrade, (await row(B)).gradeVersion], ['CORRECT', 1]);

  for (const responses of [[], [same[0], same[0]], [null], 'x', Array.from({ length: 1001 }, (_, index) => ({ responseId: `r${index}`, expectedGradeVersion: 0 }))]) {
    assert.equal((await f.op('response.grade', { moduleId: q.id, grade: 'CORRECT', responses })).status, 400);
  }
});

test('quiz answers: non-string items are rejected, legacy long answers can be re-saved, deleted/ended boards keep their mask', async () => {
  const f = await fixture();
  assert.equal((await f.op('module.save', { type: 'quiz', title: 'x', answers: ['ok', 5] })).status, 400);
  assert.equal((await f.op('module.save', { type: 'quiz', title: 'x', answers: 'ok' })).status, 400);
  assert.equal((await f.op('module.save', { type: 'quiz', title: 'x', answers: [{ a: 1 }] })).status, 400);
  const q = (await f.ok('module.save', { type: 'quiz', title: 'L', answer: 'a' })).module;
  const long = 'x'.repeat(300);
  const raw = await f.ws();
  Object.assign(raw.modules[0], { answer: long }); delete raw.modules[0].answers;
  await api.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(raw)]);
  assert.equal((await f.op('module.save', { id: q.id, type: 'quiz', title: 'L2', answer: long })).status, 200, 'grandfathered');
  assert.equal((await f.op('module.save', { id: q.id, type: 'quiz', title: 'L2', answers: [long, 'y'.repeat(101)] })).status, 400, 'new long text is refused');
  // end keeps the mask; ending works with the feature off
  const g = await fixture();
  await g.ok('module.save', { type: 'quiz', title: 'M', answer: 'a' });
  await g.ok('quiz.live.start', { expectedRevision: 0 });
  const w = await g.ws();
  w.display = { ...w.display, hidden: true };
  await api.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [g.eventId, JSON.stringify(w)]);
  await api.database.query(`UPDATE events SET payload = jsonb_set(payload, '{features}', '["screen"]') WHERE id=$1`, [g.eventId]);
  await g.ok('quiz.live.end', { expectedRevision: 1 });
  const after = await g.ws();
  assert.equal(after.display.type, 'idle');
  assert.equal(after.display.hidden, true, 'mask survives the reset');
});

test('an event cannot end or archive while a quiz is live, and the public list shows only reached questions', async () => {
  const f = await fixture();
  const q1 = (await f.ok('module.save', { type: 'quiz', title: '1', answer: 'a' })).module;
  const q2 = (await f.ok('module.save', { type: 'quiz', title: '2', answer: 'b' })).module;
  await f.ok('quiz.live.start', { expectedRevision: 0 });
  assert.deepEqual((await f.pub()).workspace.quizLive.moduleIds, []);
  const blocked = await f.op('event.stage', { stage: 'ENDED' });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json.code, 'QUIZ_LIVE_ACTIVE');
  await f.ok('quiz.live.next', { expectedRevision: 1 });
  const reached = (await f.pub()).workspace.quizLive;
  assert.deepEqual(reached.moduleIds, [q1.id]);
  assert.ok(!JSON.stringify(await f.pub()).includes(q2.id), 'the next question id is not public');
  await f.ok('quiz.live.end', { expectedRevision: 2 });
  assert.equal((await f.op('event.stage', { stage: 'ENDED' })).status, 200);
});

test('board source contract: ended quizzes are not revived, command id is a per-tab nonce', () => {
  const fs = require('node:fs');
  const dir = require('node:path').join(__dirname, '../apps/web/app/screen/[slug]');
  const keys = fs.readFileSync(require('node:path').join(dir, 'quiz-board-keys.ts'), 'utf8');
  const scene = fs.readFileSync(require('node:path').join(dir, 'quiz-board-scene.tsx'), 'utf8');
  assert.match(keys, /live\.active !== true/, 'an inactive quiz is not a stand-in');
  assert.match(keys, /const live = !publicLive \? null :/, 'no public quiz, nothing to revive');
  assert.match(keys, /publicLive\.revision >= override\.revision/, 'the stand-in is dropped once the public read catches up');
  assert.match(scene, /\["INTRO", "QUESTION", "CLOSED", "REVEAL"\]\.includes\(live\.phase\)\) return null/, 'only four scenes');
  assert.match(keys, /quizCommandId\(tabNonce\.current, current\.revision\)/);
  const idFn = /export function quizCommandId\([^)]*\): string \{\r?\n([\s\S]*?)\r?\n\}/.exec(keys);
  assert.ok(idFn && !/eventId|slug/.test(idFn[1]), 'the id never derives from public event fields');
  assert.doesNotMatch(keys, /fixedCommandId/);
});
