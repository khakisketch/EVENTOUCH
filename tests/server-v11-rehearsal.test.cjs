'use strict';

// v1.1 통합 리허설 (기획서 §10.2): 행사 하나를 실제 명령/HTTP 경로만으로 끝까지 진행한다.
// inside/everIn/잔액/autoGrade/당첨자 같은 파생 상태는 어디에도 주입하지 않는다.
// 계정(운영사)만 다른 테스트와 같은 방식으로 심고, 행사 생성부터 개인정보 삭제까지 명령으로 간다.

const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  databaseUrl, startApiHarness, insertAccount, sessionCookie, requestJson, LEGACY_ORG,
} = require('./helpers/postgres-api-server.cjs');

const test = databaseUrl
  ? nodeTest
  : (name, fn) => nodeTest(name, { skip: 'set EVENTOUCH_TEST_DATABASE_URL to an isolated PostgreSQL test database' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
const agencyId = `rh-agency-${suffix}`;
let harness;
let agencyCookie;

const cid = () => `rh-${crypto.randomUUID()}`;
// 행사일은 오늘(한국 시간)이다. 가져오기 파일의 과거 시각이 "행사일 하루 안"에 들어간다.
const KST_NOW = new Date(Date.now() + 9 * 3600000);
const eventDay = KST_NOW.toISOString().slice(0, 10);
const fileDay = eventDay.replace(/-/g, '/');

before(async () => {
  if (!databaseUrl) return;
  harness = await startApiHarness();
  await insertAccount(harness.database, { orgId: LEGACY_ORG, id: agencyId, role: 'AGENCY', name: '리허설 운영사', email: `${agencyId}@example.test` });
  agencyCookie = await sessionCookie(harness, agencyId);
});
after(async () => { if (harness) await harness.close(); });

const api = (route, options = {}) => requestJson(harness.baseUrl, route, options);

async function createEvent(name) {
  const slug = `rehearsal-${crypto.randomUUID().slice(0, 8)}-${suffix}`;
  const made = await api('/api/events', {
    method: 'POST', cookie: agencyCookie,
    body: { commandId: cid(), name, slug, date: eventDay, start: '09:00', end: '18:00', capacity: 100 },
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  return made.json.event;
}

// 실제 흐름의 한 단계. 실패하면 한국어 단계 이름이 메시지 앞에 붙는다.
const passed = [];
async function step(label, body) {
  try {
    await body();
    passed.push(label);
  } catch (error) {
    error.message = `[${label}] ${error.message}`;
    throw error;
  }
}

test('v1.1 행사 리허설: 등록 → 입장 → 부스 이용권 → 퀴즈 → 추첨 → 기록 가져오기 → 데스크 정리 → 내보내기 → 삭제', async () => {
  const event = await createEvent('v1.1 리허설 행사');
  const other = await createEvent('다른 행사');
  const E = event.id;

  const command = (target, name, payload, { cookie = agencyCookie, bearer, id = cid() } = {}) => api(`/api/events/${target}/commands`, {
    method: 'POST', cookie, bearer, body: { commandId: id, command: name, payload },
  });
  const ok = async (name, payload, options) => {
    const result = await command(E, name, payload, options);
    assert.ok(result.status >= 200 && result.status < 300, `${name}: ${result.status} ${JSON.stringify(result.json)}`);
    return result.json;
  };
  const stored = async () => (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id = $1', [E])).rows[0].payload;
  const operatorView = async () => {
    const boot = await api(`/api/events/${E}/bootstrap`, { cookie: agencyCookie });
    assert.equal(boot.status, 200, JSON.stringify(boot.json));
    return boot.json.state.workspaces[E];
  };
  const stats = async () => {
    const result = await api(`/api/events/${E}/checkin-stats`, { cookie: agencyCookie });
    assert.equal(result.status, 200, JSON.stringify(result.json));
    return result.json;
  };
  const history = async () => {
    const result = await api(`/api/events/${E}/checkin-history`, { cookie: agencyCookie });
    assert.equal(result.status, 200, JSON.stringify(result.json));
    return result.json;
  };
  const ticketView = async (person) => {
    const result = await api(`/api/public/events/${event.slug}/ticket`, { bearer: person.ticket });
    assert.equal(result.status, 200, JSON.stringify(result.json));
    return result.json;
  };
  const publicView = async () => (await api(`/api/public/events/${event.slug}`)).json;
  const participantByName = async (name) => {
    const found = (await operatorView()).participants.find((p) => p.name === name);
    assert.ok(found, `${name} 참가자가 운영자 화면에 없다`);
    return found;
  };
  const scan = (desk, person, options) => command(E, 'check.scan', { deskId: desk, ticket: person.ticket }, options);

  const names = { p1: '리허설갑', p2: '리허설을', p3: '리허설병', p4: '리허설정', p5: '리허설무', p6: '리허설기', p7: '리허설경' };
  const phone = (n) => `0105550${String(1000 + n)}`;
  let fieldJob; let fieldTeam; let desks = {}; let people = {};

  // ---- 1. 행사 준비 ------------------------------------------------------------------
  await step('1. 행사 준비: 데스크 입/퇴장, 신청 항목 2개, 접수 공개, 기능·이용권 설정', async () => {
    assert.equal(event.stage, 'DRAFT');
    const inDesk = await ok('desk.save', { name: '정문 입장', action: 'IN', mode: 'desk', open: true });
    const outDesk = await ok('desk.save', { name: '정문 퇴장', action: 'OUT', mode: 'desk', open: true });
    desks = { in: inDesk.desk.id, out: outDesk.desk.id };

    fieldJob = (await ok('field.save', { id: 'field-job', label: '직급', type: 'text', showAtDesk: true })).field;
    fieldTeam = (await ok('field.save', { id: 'field-team', label: '소속팀', type: 'text' })).field;
    const published = await ok('form.publish', { consentText: '정보 수집에 동의합니다.' });
    assert.ok(published);
    let ws = await stored();
    assert.equal(ws.publishedFields.find((f) => f.id === 'field-job').showAtDesk, true);
    assert.equal(ws.publishedFields.find((f) => f.id === 'field-team').showAtDesk, false);
    assert.equal(ws.registrationOpen, true);

    await ok('event.features', { features: ['stamp', 'quiz', 'draw', 'screen'] });
    await ok('stamp.goal.save', { ticketInitial: 0 });
    ws = await stored();
    assert.equal(ws.stampMode, 'SELF');
    assert.ok(!ws.ticketInitial, 'ticketInitial 0');
    // 행사 시작: READY -> LIVE
    await ok('event.stage', { stage: 'READY' });
    await ok('event.stage', { stage: 'LIVE' });
    const boot = await api(`/api/events/${E}/bootstrap`, { cookie: agencyCookie });
    assert.equal(boot.json.state.events.find((e) => e.id === E).stage, 'LIVE');
  });

  // ---- 2. 세 가지 등록 경로 ------------------------------------------------------------
  await step('2. 등록 3경로(공개 신청·운영자 생성·가져오기) 7명, 모두 승인 + 행운번호 + 항목 응답', async () => {
    const version = (await stored()).publishedVersion;
    const signup = async (name, n) => {
      const res = await api(`/api/events/${event.slug}/signup`, { method: 'POST', body: {
        commandId: cid(), formVersion: version, consent: true, name, phone: phone(n), email: '', company: '합성',
        'field-job': `직급${n}`, 'field-team': `팀${n}`,
      } });
      assert.equal(res.status, 201, JSON.stringify(res.json));
    };
    await signup(names.p1, 1);
    await signup(names.p4, 4);
    await signup(names.p5, 5);
    for (const [key, n] of [['p2', 2], ['p3', 3]]) {
      const created = await command(E, 'participant.create', {
        name: names[key], phone: phone(n), company: '합성', answers: { 'field-job': `직급${n}`, 'field-team': `팀${n}` },
      });
      assert.equal(created.status, 201, JSON.stringify(created.json));
    }
    const imported = await command(E, 'participant.import', { rows: [6, 7].map((n) => ({
      name: names[`p${n}`], phone: phone(n), company: '합성', line: n, answers: { 'field-job': `직급${n}`, 'field-team': `팀${n}` },
    })) });
    assert.equal(imported.status, 200, JSON.stringify(imported.json));

    const view = await operatorView();
    assert.equal(view.participants.length, 7);
    const numbers = new Set();
    for (const [key, name] of Object.entries(names)) {
      const n = Number(key.slice(1));
      const person = view.participants.find((p) => p.name === name);
      assert.ok(person, name);
      assert.equal(person.status, 'APPROVED', name);
      assert.deepEqual(person.answers, { 'field-job': `직급${n}`, 'field-team': `팀${n}` }, `${name} 응답은 항목 id 아래 저장된다`);
      const lucky = view.luckyNumbers.find((item) => item.participantId === person.id);
      assert.ok(lucky && Number.isInteger(lucky.number), `${name} 행운번호 자동 발급(REG-08)`);
      numbers.add(lucky.number);
      people[key] = person;
    }
    assert.equal(numbers.size, 7, '행운번호는 행사 안에서 중복되지 않는다');
  });

  // ---- 3. 입장 ---------------------------------------------------------------------------
  await step('3. 5명 입장 스캔, 통계(전체/누적/현재/미입장), 중복 스캔은 실패 시도로 기록', async () => {
    for (const key of ['p1', 'p2', 'p3', 'p4', 'p5']) {
      const res = await scan(desks.in, people[key]);
      assert.equal(res.status, 200, `${key}: ${JSON.stringify(res.json)}`);
    }
    const dupId = cid();
    const dup = await scan(desks.in, people.p1, { id: dupId });
    assert.deepEqual([dup.status, dup.json.code], [409, 'ALREADY_CHECKED_IN']);
    await scan(desks.in, people.p1, { id: dupId }); // 같은 commandId 재전송은 새 시도가 아니다
    const s = await stats();
    assert.deepEqual([s.total, s.cumulative, s.inside, s.notEntered], [7, 5, 5, 2]);
    assert.deepEqual([s.inCount, s.outCount], [5, 0]);
    assert.equal(s.failures.total, 1);
    assert.equal(s.failures.byCode.find((c) => c.code === 'ALREADY_CHECKED_IN').count, 1);
    const flags = (await operatorView()).participants;
    for (const key of ['p1', 'p2', 'p3', 'p4', 'p5']) assert.deepEqual([flags.find((p) => p.id === people[key].id).inside, flags.find((p) => p.id === people[key].id).everIn], [true, true], key);
    for (const key of ['p6', 'p7']) assert.equal(flags.find((p) => p.id === people[key].id).inside, false, key);
  });

  // ---- 4. 부스 이용권 --------------------------------------------------------------------
  await step('4. 부스 A +2 / B +1 / 가챠 -1: 잔액 3 → 가챠 3회 → 0, 4번째는 409 TICKET_INSUFFICIENT', async () => {
    const save = async (fields) => (await ok('booth.save', { zone: '', status: 'OPEN', capacity: 0, limit: 1, startsAt: '', endsAt: '', ...fields })).booth;
    const boothA = await save({ name: '체험 A', ticketKind: 'INCREASE', ticketQty: 2 });
    const boothB = await save({ name: '체험 B', ticketKind: 'INCREASE', ticketQty: 1 });
    const gacha = await save({ name: '가챠', ticketKind: 'DECREASE', ticketQty: 1 });
    const visit = (booth, who = people.p1, id = cid()) => command(E, 'booth.visit', { code: `ET:BOOTH:${E}:${booth.id}` }, { bearer: who.ticket, id });
    const a = await visit(boothA);
    assert.equal(a.status, 201, JSON.stringify(a.json));
    assert.deepEqual([a.json.delta, a.json.balanceAfter], [2, 2]);
    const b = await visit(boothB);
    assert.deepEqual([b.status, b.json.delta, b.json.balanceAfter], [201, 1, 3]);
    assert.equal((await ticketView(people.p1)).workspace.ticketBalance, 3);
    for (const left of [2, 1, 0]) {
      const spent = await visit(gacha);
      assert.deepEqual([spent.status, spent.json.delta, spent.json.balanceAfter], [201, -1, left]);
    }
    const before = await stored();
    const refused = await visit(gacha);
    assert.deepEqual([refused.status, refused.json.code], [409, 'TICKET_INSUFFICIENT']);
    const after = await stored();
    assert.equal(after.visits.length, before.visits.length, '거절된 이용은 기록을 남기지 않는다');
    assert.deepEqual(after.booths, before.booths, '부스 사용 횟수도 그대로');

    const mine = await ticketView(people.p1);
    const theirs = await ticketView(people.p2);
    assert.equal(mine.workspace.ticketBalance, 0);
    assert.equal(theirs.workspace.ticketBalance, 0, '다른 사람의 잔액은 이 사람의 이용으로 변하지 않는다');
    assert.ok(mine.workspace.visits.every((v) => v.participantId === people.p1.id), '내 이용 기록만 보인다');
    for (const text of [JSON.stringify(mine), JSON.stringify(await publicView())]) {
      assert.ok(!text.includes(names.p2) && !text.includes(people.p2.ticket), '다른 참가자의 이름·티켓이 노출되지 않는다');
    }
  });

  // ---- 5. 퀴즈 ---------------------------------------------------------------------------
  let q1;
  await step('5. 퀴즈 2문항 복수 정답, 실시간 진행, 공개 전 정답·채점 비노출, 공개 후 정오답, 리포트 정답 1건', async () => {
    q1 = (await ok('module.save', { type: 'quiz', title: '1번 문제', answers: ['Republic of Korea', '한국'] })).module;
    await ok('module.save', { type: 'quiz', title: '2번 문제', answers: ['서울'] });
    const started = await ok('quiz.live.start', { expectedRevision: 0 });
    assert.equal(started.quizLive.phase, 'INTRO');
    const next = await ok('quiz.live.next', { expectedRevision: 1 });
    assert.equal(next.quizLive.phase, 'QUESTION');

    const submit = (who, answer) => command(E, 'response.submit', { moduleId: q1.id, answer }, { bearer: who.ticket });
    assert.equal((await submit(people.p1, ' REPUBLIC of korea ')).status, 201, '띄어쓰기·대소문자 변형 답');
    assert.equal((await submit(people.p2, '일본')).status, 201);
    for (const text of [JSON.stringify(await publicView()), JSON.stringify(await ticketView(people.p1)), JSON.stringify(await ticketView(people.p2))]) {
      assert.ok(!text.includes('autoGrade') && !text.includes('manualGrade') && !text.includes('Republic of Korea') && !text.includes('"result"'), '공개 전에는 정답·채점이 어디에도 없다');
    }
    await ok('quiz.live.next', { expectedRevision: 2 }); // CLOSED
    await ok('quiz.live.next', { expectedRevision: 3 }); // REVEAL
    const revealed = (await publicView()).workspace.modules.find((m) => m.id === q1.id);
    assert.deepEqual(revealed.answers, ['Republic of Korea', '한국']);
    assert.equal((await ticketView(people.p1)).workspace.responses[0].result, 'CORRECT');
    assert.equal((await ticketView(people.p2)).workspace.responses[0].result, 'INCORRECT');
    const ended = await ok('quiz.live.end', { expectedRevision: 4 });
    assert.equal(ended.quizLive.active, false);
    // 고객 리포트 집계: 위의 같은 응답에서 정답 1건
    const report = await ok('report.create', { title: '리허설 결과' });
    assert.equal(report.report.snapshot.programs.find((row) => row.name === '1번 문제').correct, 1);
  });

  // ---- 6. 퇴장·재입장·추첨 -----------------------------------------------------------
  let program;
  await step('6. 2명 퇴장(P2 포함) 후 1명 재입장, 추첨은 현재 입장 중인 사람만, 소진 시 409, 당첨 취소 시 풀 복귀', async () => {
    for (const key of ['p2', 'p3']) assert.equal((await scan(desks.out, people[key])).status, 200, key);
    assert.equal((await scan(desks.in, people.p3)).status, 200, '재입장(allowReentry 기본)');
    const inside = new Set([people.p1.id, people.p3.id, people.p4.id, people.p5.id]);
    let s = await stats();
    assert.deepEqual([s.inside, s.exited, s.cumulative, s.reentry], [4, 1, 5, 1]);

    const module = (await ok('module.save', { type: 'draw', title: '무대 추첨', options: '' })).module;
    await ok('module.status', { id: module.id, status: 'OPEN' });
    program = (await ok('draw.program.save', { name: '경품 추첨', quota: 5, moduleId: module.id, status: 'OPEN', overlap: 'EVENT' })).program;
    const eligible = async () => (await operatorView()).drawPrograms.find((p) => p.id === program.id).eligibleCount;
    assert.equal(await eligible(), 4, 'P2는 퇴장했으므로 후보가 아니다');

    const first = await ok('draw.program.run', { id: program.id, count: 1 });
    const firstWinner = first.winners[0].id;
    assert.ok(inside.has(firstWinner));
    assert.equal(await eligible(), 3);
    const cancelled = await ok('draw.program.cancel-winner', { id: program.id, winnerIndex: 0, expectedRevision: first.program.revision });
    assert.ok(cancelled);
    assert.equal(await eligible(), 4, '아직 입장 중인 당첨자는 취소하면 풀로 돌아온다');

    const winners = [];
    for (let i = 0; i < 3; i += 1) {
      const run = await ok('draw.program.run', { id: program.id, count: 1 });
      winners.push(run.winners[0].id);
    }
    assert.equal(await eligible(), 1);
    const before = JSON.stringify((await stored()).drawPrograms);
    const tooMany = await command(E, 'draw.program.run', { id: program.id, count: 2 });
    assert.equal(tooMany.status, 409, JSON.stringify(tooMany.json));
    assert.equal(JSON.stringify((await stored()).drawPrograms), before, '후보보다 많이 뽑으면 일부도 저장되지 않는다');
    const last = await ok('draw.program.run', { id: program.id, count: 1 });
    winners.push(last.winners[0].id);
    assert.equal(new Set(winners).size, 4, '같은 사람이 두 번 당첨되지 않는다');
    assert.ok(winners.every((id) => inside.has(id)) && !winners.includes(people.p2.id), '퇴장자(P2)는 절대 뽑히지 않는다');
    assert.equal(await eligible(), 0);
    const exhausted = await command(E, 'draw.program.run', { id: program.id, count: 1 });
    assert.equal(exhausted.status, 409, JSON.stringify(exhausted.json));
    assert.equal((await stored()).drawPrograms[0].winners.length, 5, '소진 후 거절은 아무것도 쓰지 않는다(취소 1 + 유효 4)');
    const activeWinners = (await operatorView()).drawPrograms.find((p) => p.id === program.id).winners.filter((w) => !w.cancelled && !w.voided);
    assert.equal(activeWinners.length, 4);
    s = await stats();
    assert.equal(s.inside, 4);
  });

  // ---- 7. 출입 기록 가져오기 ---------------------------------------------------------
  await step('7. 기록 가져오기: 미리보기는 아무것도 쓰지 않고, 적용은 OK 행만, 새 명령 id 재적용은 0건', async () => {
    const foreignPerson = (await command(other.id, 'participant.create', { name: '타행사 참가자', phone: phone(99) }));
    assert.equal(foreignPerson.status, 201, JSON.stringify(foreignPerson.json));
    const foreign = foreignPerson.json.participant;
    const counts = async () => ({
      records: (await harness.database.query('SELECT count(*)::int AS n FROM checkin_records WHERE event_id = $1', [E])).rows[0].n,
      receipts: (await harness.database.query('SELECT count(*)::int AS n FROM command_receipts WHERE event_id = $1', [E])).rows[0].n,
      ws: JSON.stringify(await stored()),
    });
    const at = `${fileDay} 00:00:30`;
    const rows = [
      { line: 1, qr: people.p6.ticket, at },
      { line: 2, qr: people.p6.ticket, at },
      { line: 3, qr: foreign.ticket, at },
      { line: 4, qr: people.p7.ticket, at: `${fileDay} 25:00:00` },
    ];
    const snapshot = await counts();
    const seen = await command(E, 'check.import-preview', { deskId: desks.in, action: 'IN', rows });
    assert.equal(seen.status, 200, JSON.stringify(seen.json));
    assert.deepEqual(seen.json.rows.map((r) => r.status), ['OK', 'DUPLICATE_IN_FILE', 'OTHER_EVENT', 'BAD_TIME']);
    assert.ok(!JSON.stringify(seen.json).includes('ET:'), '미리보기가 티켓 값을 되돌려주지 않는다');
    assert.deepEqual(await counts(), snapshot, '미리보기는 아무것도 쓰지 않는다');

    const applied = await command(E, 'check.import-apply', { deskId: desks.in, action: 'IN', rows, batchHash: seen.json.batchHash });
    assert.equal(applied.status, 200, JSON.stringify(applied.json));
    assert.equal(applied.json.applied, 1);
    let view = (await operatorView()).participants;
    assert.deepEqual([view.find((p) => p.id === people.p6.id).inside, view.find((p) => p.id === people.p6.id).everIn], [true, true]);
    assert.deepEqual([view.find((p) => p.id === people.p7.id).inside, view.find((p) => p.id === people.p7.id).everIn], [false, false], '잘못된 시각 행은 적용되지 않는다');
    const before = (await stored()).checks.length;
    const again = await command(E, 'check.import-apply', { deskId: desks.in, action: 'IN', rows, batchHash: seen.json.batchHash });
    assert.equal(again.status, 200, JSON.stringify(again.json));
    assert.equal(again.json.applied, 0, '같은 파일을 새 명령 id로 다시 적용하면 0건');
    assert.equal((await stored()).checks.length, before);
    const s = await stats();
    assert.deepEqual([s.cumulative, s.inside, s.notEntered], [6, 5, 1]);
  });

  // ---- 8. 데스크 복제·삭제 -------------------------------------------------------------
  await step('8. 데스크 복제 후 복제본 삭제, 사용한 퇴장 데스크 삭제: 기록의 deskName 유지, 참가자 상태 불변, 삭제 데스크 스캔 409 DESK_DELETED', async () => {
    const dup = await ok('desk.duplicate', { id: desks.in });
    const copyId = dup.desk.id;
    assert.notEqual(copyId, desks.in);
    assert.equal(dup.desk.open, false);
    const baseline = await stored();
    await ok('desk.delete', { ids: [copyId] });
    await ok('desk.delete', { ids: [desks.out] });
    const after = await stored();
    assert.deepEqual(after.checks, baseline.checks, '삭제는 기록을 건드리지 않는다');
    assert.deepEqual(after.participants.map((p) => [p.id, p.inside, p.everIn]), baseline.participants.map((p) => [p.id, p.inside, p.everIn]), '참가자 상태 불변');
    assert.ok(after.desks.find((d) => d.id === desks.out).deletedAt);
    for (const row of after.checks.filter((c) => c.deskId === desks.out)) assert.equal(row.deskName, '정문 퇴장');
    const goneOut = await scan(desks.out, people.p1);
    assert.deepEqual([goneOut.status, goneOut.json.code], [409, 'DESK_DELETED']);
    const goneCopy = await scan(copyId, people.p7);
    assert.deepEqual([goneCopy.status, goneCopy.json.code], [409, 'DESK_DELETED']);
    assert.equal((await scan(desks.in, people.p7)).status, 200, '남은 입장 데스크는 정상 동작(P7 입장)');
  });

  // ---- 9. 출입 기록 내보내기 -----------------------------------------------------------
  await step('9. checkin-history: 동작별 건수, deskName, 티켓 원문 없음', async () => {
    const result = await history();
    const rows = result.rows;
    const success = rows.filter((r) => r.result === 'SUCCESS');
    const count = (action) => success.filter((r) => r.action === action).length;
    // IN: P1~P5 5건 + P3 재입장 1 + P6 가져오기 1 + P7 1 = 8, OUT: P2·P3 = 2
    assert.equal(count('IN'), 8);
    assert.equal(count('OUT'), 2);
    assert.ok(rows.some((r) => r.result === 'FAILED' && r.resultCode === 'ALREADY_CHECKED_IN'));
    assert.ok(success.every((r) => typeof r.deskName === 'string' && r.deskName), '성공 행은 모두 데스크 이름을 갖는다');
    assert.deepEqual([...new Set(success.map((r) => r.deskName))].sort(), ['정문 입장', '정문 퇴장'].sort());
    const text = JSON.stringify(result);
    for (const person of Object.values(people)) assert.ok(!text.includes(person.ticket), '티켓 원문은 내보내기에 없다');
    assert.ok(!/ET:[^"]*:T-/.test(text));
    assert.ok(rows.some((r) => r.name === names.p2));
  });

  // ---- 10. 행사 종료 후 개인정보 삭제 --------------------------------------------------
  await step('10. 행사 종료 후 P2 삭제: 영수증과 출입 기록 어디에도 이름이 남지 않는다', async () => {
    await ok('event.stage', { stage: 'ENDED' });
    const receiptsText = async () => (await harness.database.query('SELECT result::text AS text FROM command_receipts WHERE event_id = $1', [E])).rows.map((r) => r.text);
    assert.ok((await receiptsText()).some((text) => text.includes(names.p2)), '삭제 전에는 이름이 영수증에 있었다(검사가 헛돌지 않는다)');
    const erased = await ok('participant.erase', { id: people.p2.id });
    assert.equal(erased.participant.erased, true);
    assert.ok((await receiptsText()).every((text) => !text.includes(names.p2)), '삭제된 이름은 어떤 영수증 결과에도 없다');
    const rows = (await history()).rows;
    assert.ok(rows.every((r) => r.name !== names.p2), '출입 기록에 삭제된 이름이 없다');
    assert.ok(!JSON.stringify(await history()).includes(names.p2));
    assert.ok(!JSON.stringify(await operatorView()).includes(names.p2), '운영자 화면에도 없다');
    assert.ok(rows.filter((r) => r.result === 'SUCCESS').length >= 10, '삭제해도 출입 건수 자체는 남는다');
  });

  assert.equal(passed.length, 10, passed.join('\n'));
});
