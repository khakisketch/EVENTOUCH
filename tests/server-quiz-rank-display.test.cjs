'use strict';

// 2026-12-22 owner: 「순위는 퀴즈를 많이 맞춘 사람이 1순위」 — 대형 화면 「퀴즈 순위 공개」.
// 서버의 하나뿐인 순위 규칙(server/quiz-score.js)을 그대로 쓰고, 공개 투영에는 띄웠을 때만 상위 10명의
// 순위·이름·소속·정답 수만 싣는다(럭키드로우 당첨자 공개와 같은 이름 규칙). 지운·취소 참가자는 빠진다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startScreenHarness, createWorld, getScreen, requestJson, person } = require('./helpers/screen-harness.cjs');
const { databaseUrl } = require('./helpers/postgres-api-server.cjs');
const { publicWorkspace } = require('../server/public-events');

const test = databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const quiz = (id, answer) => ({ id, type: 'quiz', title: `문제 ${id}`, status: 'OPEN', published: true, answer, answers: [answer] });

nodeTest('projection: the rank is public only while it is on air and unmasked, with the minimum fields', () => {
  const people = [
    { id: 'a', name: '김가나', company: '가나상사', phone: '01011112222', email: 'a@x.test', ticket: 'T-a', status: 'APPROVED' },
    { id: 'b', name: '이다라', company: '', phone: '01033334444', status: 'APPROVED' },
    { id: 'c', name: '취소된 분', status: 'CANCELLED' },
    { id: 'd', name: '지운 분', erased: true, status: 'APPROVED' },
  ];
  const responses = [
    { moduleId: 'q1', participantId: 'a', answer: '서울', at: '2026-12-22T01:00:00.000Z' },
    { moduleId: 'q2', participantId: 'a', answer: '부산', at: '2026-12-22T01:01:00.000Z' },
    { moduleId: 'q1', participantId: 'b', answer: '서울', at: '2026-12-22T01:00:30.000Z' },
    { moduleId: 'q1', participantId: 'c', answer: '서울', at: '2026-12-22T00:59:00.000Z' },
    { moduleId: 'q2', participantId: 'd', answer: '부산', at: '2026-12-22T00:59:00.000Z' },
  ];
  const base = { modules: [quiz('q1', '서울'), quiz('q2', '부산')], participants: people, responses };
  const event = { features: ['screen', 'quiz'] };
  const off = publicWorkspace({ ...base, display: { type: 'idle' } }, event);
  assert.equal(off.quizRank, undefined, 'nothing while another scene is on air');
  const on = publicWorkspace({ ...base, display: { type: 'quizrank' } }, event);
  assert.equal(on.display.type, 'quizrank');
  assert.deepEqual(on.quizRank, {
    quizCount: 2,
    rows: [{ rank: 1, name: '김가나', company: '가나상사', score: 2 }, { rank: 2, name: '이다라', score: 1 }],
  });
  const text = JSON.stringify(on.quizRank);
  for (const secret of ['01011112222', 'a@x.test', 'T-a', 'participantId', '취소된 분', '지운 분', '2026-12-22T']) assert.equal(text.includes(secret), false, secret);
  assert.equal(publicWorkspace({ ...base, display: { type: 'quizrank', hidden: true } }, event).quizRank, null, 'a masked board carries no names');
  assert.equal(publicWorkspace({ ...base, display: { type: 'quizrank' } }, { features: ['screen'] }).quizRank, undefined, 'quiz switched off');
  const many = { ...base, participants: Array.from({ length: 14 }, (_, i) => ({ id: `p${i}`, name: `참가자${i}`, status: 'APPROVED' })),
    responses: Array.from({ length: 14 }, (_, i) => ({ moduleId: 'q1', participantId: `p${i}`, answer: '서울', at: `2026-12-22T01:00:${String(i).padStart(2, '0')}.000Z` })) };
  assert.equal(publicWorkspace({ ...many, display: { type: 'quizrank' } }, event).quizRank.rows.length, 10, 'top ten only');

  // 퀴즈 하나의 실행 팝업에서 띄운 순위: 그 퀴즈의 문제만, 그 이름으로.
  const sets = { ...base, quizSets: [{ id: 's1', title: '첫 퀴즈', moduleIds: ['q1'] }, { id: 's2', title: '둘째 퀴즈', moduleIds: ['q2'] }] };
  const second = publicWorkspace({ ...sets, display: { type: 'quizrank', setId: 's2' } }, event);
  assert.equal(second.display.setId, 's2');
  assert.deepEqual(second.quizRank, { title: '둘째 퀴즈', quizCount: 1, rows: [{ rank: 1, name: '김가나', company: '가나상사', score: 1 }] });
  assert.equal(publicWorkspace({ ...sets, display: { type: 'quizrank' } }, event).quizRank.title, undefined, 'the whole event has no quiz name');
  assert.equal(publicWorkspace({ ...sets, display: { type: 'quizrank', setId: 'gone' } }, event).quizRank, null, 'a removed quiz shows nothing, never another ranking');
});

let harness;
let world;
before(async () => {
  if (!databaseUrl) return;
  harness = await startScreenHarness({});
  world = createWorld(harness);
  await world.init();
});
after(async () => { if (harness) await harness.close(); });

test('display.set quizrank: real answers rank on the board; permission, other event, empty and switched-off refusals', async () => {
  const guest = (id) => person(id, '참가자');
  const gone = (id) => person(id, '지운 참가자', { erased: true });
  const event = await world.event({ features: ['screen', 'quiz'], people: [guest, guest, gone], extraWorkspace: { modules: [quiz('quiz-1', '서울'), quiz('quiz-2', '부산')] } });
  const other = await world.event({ features: ['screen', 'quiz'] });
  const show = (who = 'manager', target = event) => world.run(who, target, 'display.set', { type: 'quizrank' });

  const empty = await show();
  assert.equal(empty.status, 409, 'no ranking yet');
  assert.equal(empty.json.code, 'QUIZ_RANK_EMPTY');

  const submit = (who, moduleId, answer) => requestJson(harness.baseUrl, `/api/events/${event.id}/commands`, {
    method: 'POST', bearer: event.participants[who].ticket, body: { commandId: `sub-${who}-${crypto.randomUUID()}`, command: 'response.submit', payload: { moduleId, answer } },
  });
  assert.equal((await submit(0, 'quiz-1', '서울')).status, 201);
  assert.equal((await submit(0, 'quiz-2', '부산')).status, 201);
  assert.equal((await submit(1, 'quiz-1', '대전')).status, 201);
  // 지운 참가자는 표로 응답할 수 없어 저장된 응답으로 둔다: 순위에서 빠져야 한다.
  const stored = await world.workspace(event);
  await harness.database.query('UPDATE event_workspaces SET payload = $2 WHERE event_id = $1', [event.id,
    { ...stored, responses: [...stored.responses, { id: 'r-gone', moduleId: 'quiz-1', participantId: event.participants[2].id, answer: '서울', at: new Date().toISOString() }] }]);

  assert.equal((await show('staff')).status, 403, 'staff cannot change the venue screen');
  assert.equal((await show('settings')).status, 403, 'needs the programs key');
  assert.equal((await show('other')).status, 403, 'a manager of another event');
  assert.equal((await world.workspace(event)).display, undefined, 'refusals write nothing');
  assert.equal((await show('manager', other)).status, 409, 'the other event has no ranking of its own');

  const follow = await world.screen(event, '대형 미러', { kind: 'follow' });
  const shown = await show('programs');
  assert.equal(shown.status, 200, JSON.stringify(shown.json));
  assert.deepEqual(shown.json.display, { type: 'quizrank', moduleId: null, noticeId: null, at: shown.json.display.at });
  const board = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.equal(board.display.type, 'quizrank');
  assert.deepEqual(board.quizRank.rows.map((row) => [row.rank, row.name, row.score]), [[1, '참가자', 2], [2, '참가자', 0]]);
  assert.deepEqual(Object.keys(board.quizRank.rows[0]).sort(), ['company', 'name', 'rank', 'score']);
  assert.equal(JSON.stringify(board.quizRank).includes('지운 참가자'), false, 'erased participants never rank');
  assert.equal(JSON.stringify(board.quizRank).includes(event.participants[0].id), false, 'no participant id');
  assert.deepEqual((await getScreen(harness, follow.token)).json.board.workspace.quizRank, board.quizRank, 'a follow screen draws the same scene');
  const otherBoard = (await requestJson(harness.baseUrl, `/api/public/events/${other.slug}`)).json.workspace;
  assert.equal(otherBoard.quizRank, undefined, 'another event never sees this ranking');

  const masked = await world.run('manager', event, 'display.set', { hidden: true, expectedDisplay: (await world.workspace(event)).display });
  assert.equal(masked.status, 200);
  assert.equal((await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace.quizRank, null, 'masked: no names');

  // 퀴즈 하나의 순위: 없는 퀴즈·아직 답이 없는 퀴즈는 거절하고, 가렸다 다시 보여도 그 퀴즈의 순위로 남는다.
  const now = await world.workspace(event);
  await harness.database.query('UPDATE event_workspaces SET payload = $2 WHERE event_id = $1', [event.id,
    { ...now, modules: [...now.modules, quiz('quiz-3', '제주')], quizSets: [{ id: 'set-2', title: '둘째 퀴즈', moduleIds: ['quiz-2'] }, { id: 'set-3', title: '셋째 퀴즈', moduleIds: ['quiz-3'] }] }]);
  assert.equal((await world.run('manager', event, 'display.set', { type: 'quizrank', setId: 'nope' })).status, 404);
  const unanswered = await world.run('manager', event, 'display.set', { type: 'quizrank', setId: 'set-3' });
  assert.deepEqual([unanswered.status, unanswered.json.code], [409, 'QUIZ_RANK_EMPTY']);
  const own = await world.run('manager', event, 'display.set', { type: 'quizrank', setId: 'set-2' });
  assert.equal(own.status, 200, JSON.stringify(own.json));
  const hideOwn = await world.run('manager', event, 'display.set', { hidden: true, expectedDisplay: (await world.workspace(event)).display });
  assert.equal(hideOwn.status, 200);
  assert.equal((await world.run('manager', event, 'display.set', { hidden: false, expectedDisplay: (await world.workspace(event)).display })).status, 200);
  const ownBoard = (await requestJson(harness.baseUrl, `/api/public/events/${event.slug}`)).json.workspace;
  assert.deepEqual([ownBoard.quizRank.title, ownBoard.quizRank.quizCount, ownBoard.quizRank.rows.length], ['둘째 퀴즈', 1, 1]);
  assert.deepEqual((await getScreen(harness, follow.token)).json.board.workspace.quizRank, ownBoard.quizRank);

  assert.equal((await world.run('manager', event, 'event.features', { features: ['screen'] })).status < 300, true);
  assert.equal((await world.run('manager', event, 'display.set', { type: 'quizrank' })).status >= 400, true, 'quiz switched off');
});
