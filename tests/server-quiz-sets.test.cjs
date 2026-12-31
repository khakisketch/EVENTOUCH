'use strict';
// 퀴즈 묶음과 진행 중 추가 문항: DB 없이 명령 계층(apply)과 공개 투영만 직접 확인한다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engagement = require('../server/commands/engagement');
const { publicWorkspace } = require('../server/public-events');

function world(features = ['quiz', 'poll', 'screen']) {
  const workspace = { modules: [], responses: [], quizSets: [], screens: [], display: { type: 'idle', moduleId: null } };
  let seq = 0;
  const fail = (status, message, field, code) => Object.assign(new Error(message), { status, field, code });
  const run = (command, input = {}) => {
    const ctx = {
      command, input, workspace, event: { id: 'e1', features, stage: 'LIVE' }, now: new Date(1700000000000 + (seq += 1)).toISOString(),
      makeId: (p) => `${p}-${seq}`, clean: (value, max) => String(value === undefined || value === null ? '' : value).trim().slice(0, max), fail,
    };
    return engagement.apply(ctx).then((result) => result.body || {});
  };
  const quiz = async (title) => (await run('module.save', { type: 'quiz', title, answer: 'a' })).module;
  const rev = () => (workspace.quizLive ? workspace.quizLive.revision : 0);
  const next = () => run('quiz.live.next', { expectedRevision: rev() });
  const stepsToReveal = async () => { await next(); await next(); await next(); };
  const rejects = (promise, status, code) => assert.rejects(promise, (error) => error.status === status && (!code || error.code === code));
  return { workspace, run, quiz, rev, next, stepsToReveal, rejects };
}

test('set save/update/delete validation', async () => {
  const w = world();
  const [a, b] = [await w.quiz('1'), await w.quiz('2')];
  const poll = (await w.run('module.save', { type: 'poll', title: 'p', options: ['x', 'y'] })).module;
  await w.rejects(w.run('quiz.set.save', { title: '', moduleIds: [a.id] }), 400);
  await w.rejects(w.run('quiz.set.save', { title: 'x'.repeat(41), moduleIds: [a.id] }), 400);
  await w.rejects(w.run('quiz.set.save', { title: 's', moduleIds: [] }), 400);
  await w.rejects(w.run('quiz.set.save', { title: 's', moduleIds: [a.id, a.id] }), 400);
  await w.rejects(w.run('quiz.set.save', { title: 's', moduleIds: ['nope'] }), 400);
  await w.rejects(w.run('quiz.set.save', { title: 's', moduleIds: [poll.id] }), 400);
  const { quizSet } = await w.run('quiz.set.save', { title: '입장 퀴즈', moduleIds: [b.id, a.id] });
  assert.deepEqual(w.workspace.quizSets, [{ id: quizSet.id, title: '입장 퀴즈', moduleIds: [b.id, a.id] }]);
  await w.run('quiz.set.save', { id: quizSet.id, title: '새 이름', moduleIds: [a.id] });
  assert.equal(w.workspace.quizSets[0].title, '새 이름');
  await w.rejects(w.run('quiz.set.save', { id: 'missing', title: 's', moduleIds: [a.id] }), 404);
  await w.run('quiz.set.delete', { id: quizSet.id });
  assert.deepEqual(w.workspace.quizSets, []);
  await w.rejects(w.run('quiz.set.delete', { id: quizSet.id }), 404);
  for (let i = 0; i < 20; i += 1) await w.run('quiz.set.save', { title: `s${i}`, moduleIds: [a.id] });
  await w.rejects(w.run('quiz.set.save', { title: 'over', moduleIds: [a.id] }), 409, 'QUIZ_SET_LIMIT');
  await assert.rejects(world(['screen']).run('quiz.set.save', { title: 's', moduleIds: [] }), (e) => e.status === 409);
});

test('deleting a quiz prunes it from sets; an empty set stays but cannot start', async () => {
  const w = world();
  const [a, b] = [await w.quiz('1'), await w.quiz('2')];
  const { quizSet } = await w.run('quiz.set.save', { title: 's', moduleIds: [a.id] });
  await w.run('module.delete', { ids: [a.id] });
  assert.deepEqual(w.workspace.quizSets[0].moduleIds, []);
  assert.equal(w.workspace.quizSets[0].id, quizSet.id);
  await w.rejects(w.run('quiz.live.start', { expectedRevision: 0, setId: quizSet.id }), 409, 'QUIZ_LIVE_EMPTY');
  assert.ok(b);
});

test('start with a setId runs only that set in its order; without it, all questions', async () => {
  const w = world();
  const [a, b, c] = [await w.quiz('1'), await w.quiz('2'), await w.quiz('3')];
  const { quizSet } = await w.run('quiz.set.save', { title: '입장 퀴즈', moduleIds: [c.id, a.id] });
  await w.rejects(w.run('quiz.live.start', { expectedRevision: 0, setId: 'missing' }), 404);
  const started = await w.run('quiz.live.start', { expectedRevision: 0, setId: quizSet.id });
  assert.deepEqual(started.quizLive.moduleIds, [c.id, a.id]);
  assert.equal(started.quizLive.setTitle, '입장 퀴즈');
  const pub = publicWorkspace(w.workspace, { features: ['quiz'] });
  assert.equal(pub.quizLive.setTitle, '입장 퀴즈');
  assert.equal(pub.quizLive.setId, quizSet.id);
  assert.equal(pub.quizLive.total, 2);
  assert.deepEqual(pub.modules, [], 'nothing is said about the questions still to come');
  // editing / deleting the running set is a 409; other sets are fine
  await w.rejects(w.run('quiz.set.save', { id: quizSet.id, title: 'x', moduleIds: [a.id] }), 409, 'QUIZ_SET_RUNNING');
  await w.rejects(w.run('quiz.set.delete', { id: quizSet.id }), 409, 'QUIZ_SET_RUNNING');
  await w.run('quiz.live.end', { expectedRevision: 1 });
  await w.run('quiz.set.delete', { id: quizSet.id });
  const all = await w.run('quiz.live.start', { expectedRevision: 2 });
  assert.deepEqual(all.quizLive.moduleIds, [a.id, b.id, c.id]);
  assert.equal(all.quizLive.setId, undefined);
});

test('a shown question says which quiz it belongs to; one kept in two quizzes belongs to the one being run', async () => {
  const w = world();
  const [a, b, c] = [await w.quiz('1'), await w.quiz('2'), await w.quiz('3')];
  const first = (await w.run('quiz.set.save', { title: '입장 퀴즈', moduleIds: [a.id, b.id] })).quizSet;
  const second = (await w.run('quiz.set.save', { title: '마무리 퀴즈', moduleIds: [a.id] })).quizSet;
  const shown = () => publicWorkspace(w.workspace, { features: ['quiz'] }).modules.map((item) => [item.id, item.quizSet]);
  await w.run('quiz.live.start', { expectedRevision: 0, setId: second.id });
  assert.deepEqual(shown(), []);
  await w.next();
  assert.deepEqual(shown(), [[a.id, { id: second.id, title: '마무리 퀴즈' }]], 'only the question on screen, under the quiz being run');
  await w.next(); await w.next();
  assert.equal(w.workspace.quizLive.phase, 'END');
  assert.deepEqual(shown(), [[a.id, { id: first.id, title: '입장 퀴즈' }]]);
  await w.run('module.status', { id: c.id, status: 'OPEN' });
  assert.equal(shown().find(([id]) => id === c.id)[1], undefined, 'a question outside any quiz says nothing');
});

test('the phone banner of a quiz goes with the quiz: the next one shows on phones only when it is sent there', async () => {
  for (const finish of ['next', 'end']) {
    const w = world();
    await w.quiz('1');
    await w.run('quiz.live.start', { expectedRevision: 0 });
    await w.run('attendee.spotlight.set', { kind: 'quiz' });
    await w.next(); await w.next();
    assert.equal(w.workspace.attendeeSpotlight.kind, 'quiz', 'it stays through the questions');
    if (finish === 'next') await w.next(); else await w.run('quiz.live.end', { expectedRevision: w.rev() });
    assert.equal(w.workspace.quizLive.phase, 'END');
    assert.equal(w.workspace.attendeeSpotlight, undefined, `${finish}: taken down with the quiz`);
  }
  const w = world();
  await w.quiz('1');
  const poll = (await w.run('module.save', { type: 'poll', title: 'p', options: ['x', 'y'] })).module;
  await w.run('module.status', { id: poll.id, status: 'OPEN' });
  await w.run('quiz.live.start', { expectedRevision: 0 });
  await w.run('attendee.spotlight.set', { kind: 'module', moduleId: poll.id });
  await w.next(); await w.next(); await w.next();
  assert.equal(w.workspace.attendeeSpotlight.moduleId, poll.id, 'another event on the phones stays');
});

test('a quiz added during a run is reached in order; total grows; END only when nothing is left', async () => {
  const w = world();
  const a = await w.quiz('1');
  await w.run('quiz.live.start', { expectedRevision: 0 });
  // added during INTRO counts
  const b = await w.quiz('2');
  assert.deepEqual(w.workspace.quizLive.moduleIds, [a.id, b.id]);
  assert.equal(w.workspace.quizLive.phase, 'INTRO');
  await w.next(); // a: QUESTION
  assert.equal(w.workspace.quizLive.moduleIds[w.workspace.quizLive.index], a.id);
  assert.notEqual(b.status, 'OPEN', 'never auto-opened');
  await w.next(); // a: REVEAL (intake closed and answer shown in one press)
  assert.equal(w.workspace.quizLive.phase, 'REVEAL');
  const c = await w.quiz('3');
  assert.equal(publicWorkspace(w.workspace, { features: ['quiz'] }).quizLive.total, 3);
  await w.next(); // b: QUESTION
  assert.equal(w.workspace.quizLive.moduleIds[w.workspace.quizLive.index], b.id);
  await w.next(); // b: REVEAL (the previously-last question)
  const d = await w.quiz('4');
  assert.equal(w.workspace.quizLive.moduleIds.length, 4);
  await w.next();
  assert.equal(w.workspace.quizLive.moduleIds[w.workspace.quizLive.index], c.id);
  assert.equal(w.workspace.quizLive.phase, 'QUESTION');
  await w.next(); await w.next();
  assert.equal(w.workspace.quizLive.moduleIds[w.workspace.quizLive.index], d.id);
  await w.next();
  assert.equal(w.workspace.quizLive.phase, 'REVEAL');
  await w.next();
  assert.equal(w.workspace.quizLive.phase, 'END');
  assert.equal(w.workspace.quizLive.active, false);
});

test('a question added in the same step as the last reveal is picked up (refresh at the REVEAL step too)', async () => {
  const w = world();
  const a = await w.quiz('1');
  await w.run('quiz.live.start', { expectedRevision: 0 });
  await w.next(); await w.next();
  assert.equal(w.workspace.quizLive.phase, 'REVEAL');
  // simulate a quiz that entered the pool without passing saveModule (e.g. edited into view)
  w.workspace.modules.push({ id: 'late', type: 'quiz', title: 'late', status: 'DRAFT', revealed: false, order: 99, answer: 'a', answers: ['a'] });
  const out = await w.next();
  assert.equal(out.quizLive.phase, 'QUESTION');
  assert.equal(out.quizLive.moduleIds.at(-1), 'late');
  assert.ok(a);
});

test('revision guard is still enforced; a set run ignores quizzes outside the set', async () => {
  const w = world();
  const [a, b] = [await w.quiz('1'), await w.quiz('2')];
  const { quizSet } = await w.run('quiz.set.save', { title: 's', moduleIds: [a.id] });
  await w.run('quiz.live.start', { expectedRevision: 0, setId: quizSet.id });
  await w.rejects(w.run('quiz.live.next', { expectedRevision: 0 }), 409, 'QUIZ_LIVE_CHANGED');
  await w.rejects(w.run('quiz.live.next', {}), 400);
  const c = await w.quiz('3');
  assert.deepEqual(w.workspace.quizLive.moduleIds, [a.id]);
  await w.next(); await w.next(); await w.next();
  assert.equal(w.workspace.quizLive.phase, 'END');
  assert.ok(b && c);
});

test('public projection carries no answer before reveal for the live quiz', async () => {
  const w = world();
  const a = await w.quiz('문제');
  await w.run('quiz.live.start', { expectedRevision: 0 });
  await w.next();
  const pub = publicWorkspace(w.workspace, { features: ['quiz'] });
  const text = JSON.stringify(pub);
  assert.ok(!/"answers?":\s*"?a"?/.test(JSON.stringify(pub.modules.find((m) => m.id === a.id))) || pub.modules.find((m) => m.id === a.id).answer === '');
  assert.ok(text.includes(a.id));
});

// ---- 독립 스크린 "퀴즈 진행" ----
const { evaluateScreen } = require('../server/screen-projection');

function screenRow(workspace, features = ['quiz', 'screen']) {
  const screens = [{ id: 'scr', name: '로비', content: { kind: 'quiz' } }];
  return {
    event_id: 'evt', slug: 'evt', screen_id: 'scr', stage: 'LIVE', er: 1, wr: 1, screens,
    event_payload: { id: 'evt', slug: 'evt', name: '행사', date: '2027-01-16', stage: 'LIVE', features },
    workspace_payload: { ...workspace, screens },
  };
}

test('quiz screen: standby without a run, live quiz scene during a run, never an answer before reveal', async () => {
  const w = world();
  const a = (await w.run('module.save', { type: 'quiz', title: '수도는?', answer: '서울', published: true })).module;
  const idle = evaluateScreen(screenRow(w.workspace)).envelope;
  assert.equal(idle.screen.kind, 'quiz');
  assert.equal(idle.status, 'ok');
  assert.equal(idle.board, undefined);
  assert.equal(idle.quizWait.eventName, '행사');
  await w.run('quiz.live.start', { expectedRevision: 0 });
  await w.next();
  const live = evaluateScreen(screenRow(w.workspace)).envelope;
  assert.equal(live.screen.kind, 'quiz');
  assert.equal(live.quizWait, undefined);
  assert.equal(live.board.workspace.quizLive.active, true);
  assert.equal(live.board.workspace.display.type, 'quiz');
  assert.equal(live.board.workspace.quizLive.moduleId, a.id);
  assert.ok(!JSON.stringify(live).includes('서울'), 'the answer is not on the wire before reveal');
  await w.next();
  assert.ok(JSON.stringify(evaluateScreen(screenRow(w.workspace)).envelope).includes('서울'), 'revealed');
  await w.next(); // END
  assert.equal(evaluateScreen(screenRow(w.workspace)).envelope.quizWait.eventName, '행사');
  assert.equal(evaluateScreen(screenRow(w.workspace, ['screen'])).envelope.quizWait.eventName, '행사', 'quiz feature off: standby');
});

test('screen.content.set accepts the quiz kind and labels it', async () => {
  const screens = require('../server/commands/screens');
  assert.ok(screens.COMMANDS.has('screen.content.set'));
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../server/commands/screens.js'), 'utf8');
  assert.match(src, /'checkins', 'quiz', 'base'\]/);
  assert.match(src, /quiz: '퀴즈 진행'/);
});

test('start with screens: main false leaves the main board alone; chosen screens become the quiz kind', async () => {
  const w = world();
  await w.quiz('1');
  w.workspace.screens = [
    { id: 's1', name: '로비', content: { kind: 'welcome' }, revision: 3, revokedAt: null },
    { id: 's2', name: '해제됨', content: { kind: 'welcome' }, revision: 1, revokedAt: '2027-01-01T00:00:00.000Z' },
    { id: 's3', name: '지움', content: { kind: 'welcome' }, revision: 1, revokedAt: null, deletedAt: '2027-01-01T00:00:00.000Z' },
  ];
  await w.rejects(w.run('quiz.live.start', { expectedRevision: 0, screens: { main: false, screenIds: ['other-event-screen'] } }), 404);
  await w.rejects(w.run('quiz.live.start', { expectedRevision: 0, screens: { main: false, screenIds: ['s2'] } }), 404);
  await w.rejects(w.run('quiz.live.start', { expectedRevision: 0, screens: { main: false, screenIds: ['s3'] } }), 404);
  await w.rejects(w.run('quiz.live.start', { expectedRevision: 0, screens: { main: 'no', screenIds: [] } }), 400);
  assert.equal(w.workspace.quizLive, undefined, 'a rejected start changes nothing');
  assert.equal(w.workspace.screens[0].revision, 3);
  const before = JSON.stringify(w.workspace.display);
  const started = await w.run('quiz.live.start', { expectedRevision: 0, screens: { main: false, screenIds: ['s1'] } });
  assert.equal(started.quizLive.showOnMain, false);
  assert.deepEqual(w.workspace.screens[0].content, { kind: 'quiz' });
  assert.equal(w.workspace.screens[0].revision, 4);
  await w.next(); await w.next();
  assert.equal(JSON.stringify(w.workspace.display), before, 'main board untouched through start and next steps');
  await w.run('quiz.live.end', { expectedRevision: w.rev() });
  assert.equal(JSON.stringify(w.workspace.display), before);
  assert.deepEqual(w.workspace.screens[0].content, { kind: 'welcome' }, 'the screen the run switched goes back after the run');
});

test('start without screens keeps today: the main board shows the quiz and no screen is touched', async () => {
  const w = world();
  await w.quiz('1');
  w.workspace.screens = [{ id: 's1', name: '로비', content: { kind: 'welcome' }, revision: 3, revokedAt: null }];
  const started = await w.run('quiz.live.start', { expectedRevision: 0 });
  assert.equal(started.quizLive.showOnMain, undefined);
  assert.equal(w.workspace.display.type, 'quiz');
  assert.deepEqual(w.workspace.screens[0].content, { kind: 'welcome' });
  assert.equal(w.workspace.screens[0].revision, 3);
  const both = world();
  await both.quiz('1');
  both.workspace.screens = [{ id: 's1', name: '로비', content: { kind: 'welcome' }, revision: 1, revokedAt: null }];
  await both.run('quiz.live.start', { expectedRevision: 0, screens: { main: true, screenIds: ['s1'] } });
  assert.equal(both.workspace.display.type, 'quiz');
  assert.deepEqual(both.workspace.screens[0].content, { kind: 'quiz' });
});

test('while a quiz runs, the main board is put up and taken down on its own like any TV, and the last choice holds', async () => {
  const w = world();
  const [a, b] = [await w.quiz('1'), await w.quiz('2')];
  const poll = (await w.run('module.save', { type: 'poll', title: 'p', options: ['x', 'y'] })).module;
  await w.run('module.status', { id: poll.id, status: 'OPEN' });
  w.workspace.screens = [{ id: 's1', name: '로비', content: { kind: 'welcome' }, revision: 1, revokedAt: null }];
  const put = (type, moduleId) => w.run('display.set', { type, ...(moduleId ? { moduleId } : {}) });
  const main = () => [w.workspace.display.type, w.workspace.display.moduleId];
  await w.rejects(put('quiz'), 404);
  await w.run('quiz.live.start', { expectedRevision: 0, screens: { main: false, screenIds: ['s1'] } });
  const revision = w.rev();
  await put('quiz');
  assert.deepEqual(main(), ['quiz', null], 'before the first question it says the quiz is about to begin');
  assert.equal(w.rev(), revision, 'the person running the quiz can still press 「다음」');
  await w.next();
  assert.deepEqual(main(), ['quiz', a.id], 'the questions come up here too');
  await put('idle'); await w.next();
  assert.deepEqual(main(), ['idle', null], 'taken down, it does not come back with the next step');
  assert.deepEqual([w.workspace.screens[0].content.kind, w.workspace.quizLive.active], ['quiz', true], 'the TV and the quiz go on');
  await put('quiz');
  assert.deepEqual(main(), ['quiz', a.id], 'put up again, it shows where the quiz is now');
  await put('poll', poll.id); await w.next();
  assert.deepEqual(main(), ['quiz', b.id], 'something shown over the quiz gives way at the next step');
  await put('poll', poll.id); await put('idle'); await w.next();
  assert.deepEqual(main(), ['quiz', b.id], 'taking that down is not taking down the quiz');
  await w.run('quiz.live.end', { expectedRevision: w.rev() });
  assert.deepEqual([main(), w.workspace.screens[0].content.kind], [['idle', null], 'welcome']);
});

test('a question of an earlier quiz put on the main board does not pull the running one onto it', async () => {
  const w = world();
  const [a, before] = [await w.quiz('1'), await w.quiz('2')];
  const [now, earlier] = [(await w.run('quiz.set.save', { title: '지금', moduleIds: [a.id] })).quizSet, (await w.run('quiz.set.save', { title: '먼저', moduleIds: [before.id] })).quizSet];
  w.workspace.screens = [{ id: 's1', name: '로비', content: { kind: 'welcome' }, revision: 1, revokedAt: null }];
  await w.run('quiz.live.start', { expectedRevision: 0, setId: earlier.id });
  await w.next(); await w.next(); await w.next();
  await w.run('quiz.live.start', { expectedRevision: w.rev(), setId: now.id, screens: { main: false, screenIds: ['s1'] } });
  await w.run('display.set', { type: 'quiz', moduleId: before.id });
  await w.next();
  assert.deepEqual([w.workspace.display.moduleId, w.workspace.quizLive.showOnMain], [before.id, false]);
});

test('리뷰 수정: 대형 화면을 뺀 시작은 지난 퀴즈 표시를 비우고, 고르지 않은 퀴즈 TV는 늘 나오던 화면으로 돌린다', async () => {
  const w = world();
  await w.quiz('1');
  w.workspace.display = { type: 'quiz', moduleId: 'old-run', noticeId: null, hidden: true };
  w.workspace.screens = [
    { id: 's1', name: '로비', content: { kind: 'quiz' }, contentBeforeQuiz: { kind: 'timetable' }, revision: 3, revokedAt: null },
    { id: 's2', name: '입구', content: { kind: 'quiz' }, revision: 5, revokedAt: null },
    { id: 's3', name: '고름', content: { kind: 'welcome' }, revision: 1, revokedAt: null },
  ];
  await w.run('quiz.live.start', { expectedRevision: 0, screens: { main: false, screenIds: ['s3'] } });
  assert.equal(w.workspace.display.type, 'idle', 'the main board is cleaned of the earlier quiz');
  assert.equal(w.workspace.display.hidden, true, 'the hidden mask stays');
  assert.deepEqual(w.workspace.screens[0].content, { kind: 'timetable' }, 'a run begun before this rule left its content in contentBeforeQuiz');
  assert.equal(w.workspace.screens[0].contentBeforeQuiz, undefined);
  assert.equal(w.workspace.screens[0].revision, 4);
  assert.deepEqual(w.workspace.screens[1].content, { kind: 'welcome' }, 'unknown previous content falls back to welcome');
  assert.equal(w.workspace.screens[1].revision, 6);
  assert.deepEqual(w.workspace.screens[2].content, { kind: 'quiz' });
});

test('리뷰 수정: 마지막 다음 단계가 이 진행이 차지한 대형 화면을 비운다', async () => {
  const w = world();
  await w.quiz('1');
  await w.run('quiz.live.start', { expectedRevision: 0 });
  for (let i = 0; i < 4 && w.workspace.quizLive.active; i += 1) await w.next();
  assert.equal(w.workspace.quizLive.active, false);
  assert.equal(w.workspace.display.type, 'idle');
});

test('리뷰 수정: 진행 패널에 정답·공개 여부를 넘기고 꾸미기 제목은 질문·공지를 덮지 않는다(구조)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
  const programs = read('apps/web/app/console/events/[id]/programs/ProgramsWorkspace.tsx');
  assert.match(programs, /order: module\.order, revealed: module\.revealed, answers: module\.answers/);
  const board = read('apps/web/app/screen/[slug]/DisplayBoard.tsx');
  assert.doesNotMatch(board, /if \(look\.title\) selected = \{ \.\.\.selected, title: look\.title \}/);
  assert.match(board, /data-live-title="true"/);
});

test('실제 점검: quiz.live.end도 대형 화면을 비우고 퀴즈가 나오던 TV는 늘 나오던 화면으로 돌린다', async () => {
  const w = world();
  await w.quiz('1');
  w.workspace.screens = [
    { id: 's1', name: '로비', content: { kind: 'program' }, baseContent: { kind: 'attendance' }, revision: 3, revokedAt: null },
    { id: 's2', name: '이미 퀴즈', content: { kind: 'quiz' }, revision: 7, revokedAt: null },
    { id: 's3', name: '타임테이블', content: { kind: 'timetable' }, revision: 1, revokedAt: null },
  ];
  await w.run('quiz.live.start', { expectedRevision: 0, screens: { main: true, screenIds: ['s1', 's2', 's3'] } });
  assert.deepEqual(w.workspace.screens[2].baseContent, { kind: 'timetable' });
  await w.next(); await w.next();
  assert.equal(w.workspace.display.type, 'quiz');
  await w.run('quiz.live.end', { expectedRevision: w.rev() });
  assert.equal(w.workspace.display.type, 'idle', 'end clears the answer scene on the main board');
  assert.deepEqual(w.workspace.screens[0].content, { kind: 'attendance' }, 'not the event it covered, but what the TV always shows');
  assert.equal(w.workspace.screens[0].revision, 5);
  assert.deepEqual(w.workspace.screens[1].content, { kind: 'welcome' }, 'a finished quiz never stays on a TV');
  assert.deepEqual(w.workspace.screens[2].content, { kind: 'timetable' });
  assert.equal(w.workspace.screens[2].baseContent, undefined);
});

test('실제 점검: 숨은 role=dialog는 키 진행을 막지 않는다(구조)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'apps/web/app/console/events/[id]/live-board/use-advance-keys.ts'), 'utf8');
  assert.match(src, /\[role=dialog\]:not\(\[hidden\]\)/);
  assert.doesNotMatch(src, /querySelector\("dialog\[open\], \[role=dialog\]"\)/);
  assert.match(src, /getClientRects\(\)\.length > 0/);
});
