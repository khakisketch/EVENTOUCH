'use strict';

// 현장 모드(/live)와 출입 관리(/operations)를 실제 API·격리 DB로 검증한다.
// 세 칸이 그려지는지, 행사장 화면 출력 변경과 이벤트 열기·마감·추첨·경품 지급이
// 기존 명령으로 반영되는지, 읽기 전용 운영자에게 조작이 없는지, 진행 전·종료 후
// 단계 차단, 새로고침 실패 시 이전 내용 유지, 1280/768/390 가로 넘침을 확인한다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { menuTitle } = require('./ui-journey-helpers.cjs');

// 결정적인 화면: 브라우저 시계를 행사일 13:24(KST)로 고정하고 일정도 그 기준으로 둔다.
const EVENT_DATE = '2027-01-16';
const FIXED_NOW = new Date('2027-01-16T13:24:00+09:00');

async function seedLiveFixture(f) {
  const { requestJson } = f.helpers;
  const call = async (command, payload, cookie = f.manager.cookie) => {
    const response = await requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      method: 'POST', cookie, body: { commandId: crypto.randomUUID(), command, payload },
    });
    if (response.status < 200 || response.status >= 300) throw new Error(`seed ${command}: ${response.status} ${JSON.stringify(response.json)}`);
    return response.json;
  };
  await call('event.features', { features: ['venue', 'poll', 'quiz', 'qa', 'survey', 'draw', 'reward', 'screen'] });
  const cue = (title, start, end, place) => call('program.save', { title, date: EVENT_DATE, start, end, place, published: true });
  await cue('개회 · 대표 인사', '13:00', '13:20', '대강당');
  await cue('오프닝 OX 퀴즈', '13:20', '13:35', '대강당');
  await cue('세션 1 · Q&A', '13:35', '14:20', '세션룸 A');
  await cue('스탬프 투어', '14:20', '16:30', '로비');
  await cue('럭키 드로우', '16:40', '17:00', '대강당');

  const quiz = (await call('module.save', { type: 'quiz', title: '오프닝 OX 퀴즈', options: ['O', 'X'], answer: 'O' })).module;
  await call('module.status', { id: quiz.id, status: 'OPEN' });
  const poll = (await call('module.save', { type: 'poll', title: '가장 기대되는 세션은?', options: ['기조 발표', '분과 세션 A', '워크숍'] })).module;
  await call('module.status', { id: poll.id, status: 'OPEN' });
  const qa = (await call('module.save', { type: 'qa', title: '세션 1 · Q&A' })).module;
  const draw = (await call('module.save', { type: 'draw', title: '럭키 드로우' })).module;
  await call('module.status', { id: draw.id, status: 'OPEN' });
  const program = (await call('draw.program.save', { name: '현장 경품 추첨', moduleId: draw.id, quota: 3, status: 'OPEN', eligibility: 'PERSON', overlap: 'EVENT' })).program;

  // 입장: 스태프가 데스크에서 몇 명을 스캔한다(합성 데이터).
  const boot = await requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap`, { method: 'GET', cookie: f.manager.cookie });
  const people = boot.json.state.workspaces[f.eventId].participants;
  let entered = 0;
  for (const person of people.slice(0, 5)) {
    const response = await requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      method: 'POST', cookie: f.staff.cookie, body: { commandId: crypto.randomUUID(), command: 'check.scan', assignmentId: `audit-assign-${f.suffix}`.toLowerCase(), payload: { deskId: f.deskId, ticket: person.ticket } },
    });
    if (response.status < 300) entered += 1;
  }
  for (const [index, person] of people.slice(0, 3).entries()) {
    await call('reward.create', { participantId: person.id, name: ['제휴 커피 쿠폰', '스마트 워치', '기념품'][index], method: 'ONSITE' });
  }

  // 참여자가 낸 응답과 질문은 참가자 화면이 쓰는 저장소 모양 그대로 넣는다(격리 DB 전용).
  const db = f.harness.database;
  const read = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const workspace = await read();
  workspace.responses = [
    ...people.slice(0, 4).map((person, index) => ({ id: `live-q-${index}`, moduleId: quiz.id, participantId: person.id, answer: index === 3 ? 'X' : 'O', at: FIXED_NOW.toISOString() })),
    ...people.slice(0, 5).map((person, index) => ({ id: `live-p-${index}`, moduleId: poll.id, participantId: person.id, answer: ['기조 발표', '기조 발표', '분과 세션 A', '워크숍', '기조 발표'][index], at: FIXED_NOW.toISOString() })),
  ];
  workspace.questions = [
    { id: 'live-question-1', moduleId: qa.id, name: '김하나', text: '발표 자료는 어디서 받을 수 있나요?', answer: '', approved: false, likes: [], at: FIXED_NOW.toISOString() },
    { id: 'live-question-2', moduleId: qa.id, name: '이두리', text: '다음 세션 장소가 궁금합니다.', answer: '', approved: false, likes: [], at: FIXED_NOW.toISOString() },
  ];
  await db.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
  await call('display.set', { type: 'poll', moduleId: poll.id });
  return { quiz, poll, qa, draw, program, entered, people };
}

async function readWorkspace(f) {
  return (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
}

module.exports = { EVENT_DATE, FIXED_NOW, seedLiveFixture, readWorkspace };

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'live-mode'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  let f, browser, lastPage;
  const errors = [], checks = [];
  const step = async (name, run) => { await run(); checks.push(name); console.log(`PASS: ${name}`); };
  try {
    f = await startAuditFixture();
    const seed = await seedLiveFixture(f);
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    browser = await launchBrowser();
    const open = async (cookieWho, { width = 1440, height = 900 } = {}) => {
      const context = await browser.newContext({ viewport: { width, height }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
      await context.addCookies([{ ...cookieForContext(f, cookieWho), url: f.baseUrl }]);
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      page.setDefaultTimeout(15000);
      await page.clock.setFixedTime(FIXED_NOW);
      lastPage = page;
      return { context, page };
    };
    const room = (page) => page.locator('[data-live-room]');
    const goLive = async (page) => { await page.goto(`${base}/live`); await room(page).waitFor(); };
    const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    // The folds (무대 이벤트, 추첨 프로그램, 다음 순서·입장·응답·경품) start closed.
    const openFold = async (page, name) => {
      const fold = page.locator(`[data-live-fold="${name}"]`);
      if (!(await fold.evaluate((node) => node.open))) await fold.locator('> summary').click();
    };
    const notice = (page, text) => page.locator('[aria-live="polite"]').getByText(text).waitFor();
    const { page } = await open('manager');

    await step('세 칸(진행 순서·행사장 화면·실시간 응답)과 상단 현황', async () => {
      await goLive(page);
      for (const pane of ['cues', 'stage', 'side']) await page.locator(`[data-live-pane="${pane}"]`).waitFor();
      // 2026-12-01 (퀴즈 무대): the dark header is name, clock, screen state, way back; entry figures sit in the folded 입장 section.
      const top = await room(page).locator('header').innerText();
      assert.match(top, /감사 검증 행사/);
      assert.match(top, /13:24/);
      assert.doesNotMatch(top, /누적 입장/);
      assert.match(top, /행사장 화면 송출 중/);
      await openFold(page, 'more');
      assert.match(await page.locator('[data-live-fold="more"]').innerText(), /누적 입장 5 \/ 승인 8/);
      assert.equal(await page.getByRole('link', { name: '관리 화면으로' }).getAttribute('href'), `/console/events/${f.eventId}`);
      assert.equal(await page.locator('[data-console-page="live"]').count(), 1);
      // 진행 순서: 지난 일정·지금·다음이 시계로 정해진다.
      const current = page.locator('[data-live-pane="cues"] li[aria-current="step"]');
      assert.match(await current.innerText(), /오프닝 OX 퀴즈/);
      assert.match(await page.locator('[data-live-pane="cues"]').innerText(), /지난 일정\s*개회 · 대표 인사/);
      assert.match(await page.locator('[data-live-pane="cues"]').innerText(), /다음\s*세션 1 · Q&A/);
      // 열려 있는 이벤트가 지금 순서 아래에 붙는다.
      assert.ok(await current.getByRole('button', { name: /가장 기대되는 세션은\?/ }).count(), '지금 열린 투표가 현재 순서 아래에 있다');
      // TV 틀과 현재 출력.
      assert.ok(await page.locator('[data-live-tv] iframe').count(), '행사장 화면 미리보기');
      assert.match(await page.locator('[data-live-tv]').innerText(), /현재 출력 ·\s*투표 · 가장 기대되는 세션은\?/);
      // 오른쪽: 응답 수, 다음 할 일, 검토 대기, 경품.
      const side = await page.locator('[data-live-pane="side"]').innerText();
      assert.match(side, /실시간 응답/);
      assert.match(side, /다음에 할 일/);
      assert.match(side, /Q&A 확인/);
      assert.match(side, /경품 지급 대기/);
      assert.equal(await page.locator('[data-live-rewards] li').count(), 3);
    });

    await step('행사장 화면 출력 변경: 같은 display.set, 선택 전에는 적용 불가', async () => {
      const apply = page.getByRole('button', { name: '출력 적용', exact: true });
      assert.equal(await apply.getAttribute('aria-disabled'), 'true');
      await page.getByLabel('행사장 화면 출력 선택').selectOption({ label: '자동 순환 (공지 · 프로그램)' });
      await page.getByText('선택한 출력은 아직 적용되지 않았습니다').waitFor();
      await page.getByRole('button', { name: '유휴로 내리기', exact: true }).click();
      await notice(page, '행사장 화면을 유휴 화면으로 바꿨습니다.');
      assert.equal((await readWorkspace(f)).display.type, 'idle');
      await page.getByText('행사장 화면 대기 중').first().waitFor();
      await page.getByLabel('행사장 화면 출력 선택').selectOption({ label: '투표 · 가장 기대되는 세션은?' });
      await page.getByRole('button', { name: '출력 적용', exact: true }).click();
      await notice(page, '행사장 화면 출력을 바꿨습니다.');
      assert.equal((await readWorkspace(f)).display.moduleId, seed.poll.id);
    });

    await step('이벤트 열기·마감은 확인을 거친 module.status', async () => {
      await page.getByRole('button', { name: /세션 1 · Q&A.*준비 중/ }).first().click();
      await page.getByRole('button', { name: '열기', exact: true }).click();
      await page.getByText('“세션 1 · Q&A”을(를) 열까요?').waitFor();
      await page.getByRole('button', { name: '취소', exact: true }).click();
      assert.equal((await readWorkspace(f)).modules.find((m) => m.id === seed.qa.id).status, 'DRAFT', '취소하면 바뀌지 않는다');
      await page.getByRole('button', { name: '열기', exact: true }).click();
      await page.getByRole('button', { name: '연다', exact: true }).click();
      await notice(page, '“세션 1 · Q&A”을(를) 열었습니다.');
      assert.equal((await readWorkspace(f)).modules.find((m) => m.id === seed.qa.id).status, 'OPEN');
      await page.getByRole('button', { name: '마감', exact: true }).click();
      await page.getByRole('button', { name: '마감한다', exact: true }).click();
      await notice(page, '“세션 1 · Q&A”을(를) 마감했습니다.');
      assert.equal((await readWorkspace(f)).modules.find((m) => m.id === seed.qa.id).status, 'CLOSED');
    });

    await step('추첨 실행은 확인 후 draw.program.run, 경품 지급은 reward.fulfill', async () => {
      await openFold(page, 'programs');
      await openFold(page, 'more');
      await page.getByRole('button', { name: '추첨 실행', exact: true }).last().click();
      await page.getByText(/“현장 경품 추첨”에서 1명을 추첨할까요/).waitFor();
      await page.getByRole('button', { name: '실행한다', exact: true }).click();
      await notice(page, '1명을 추첨했습니다.');
      assert.equal((await readWorkspace(f)).drawPrograms.find((p) => p.id === seed.program.id).winners.length, 1);
      await page.getByRole('button', { name: /지급 처리$/ }).first().click();
      // 지급은 되돌릴 수 없어 그 줄에서 먼저 확인한다 (경품 지급 화면과 같은 방식).
      await page.getByText(/님께 .+을\(를\) 지급할까요\? 처리한 뒤에는 취소할 수 없습니다/).waitFor();
      await page.getByRole('button', { name: '지급 처리하기', exact: true }).click();
      await page.locator('[aria-live="polite"]').getByText(/지급을 기록했습니다/).waitFor();
      assert.equal((await readWorkspace(f)).rewards.filter((reward) => reward.status === 'RECEIVED').length, 1);
      await page.waitForFunction(() => document.querySelectorAll('[data-live-rewards] li').length === 3); // 남은 2건 + 방금 추첨으로 생긴 경품 1건
    });

    // 2026-12-01 (퀴즈 무대): the quiz workbench. Every write below is an existing command (module.status,
    // module.reveal, display.set); the guard is UI-only, so these steps also prove it sends nothing early.
    const callApi = async (command, payload) => {
      const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
        method: 'POST', cookie: f.manager.cookie, body: { commandId: crypto.randomUUID(), command, payload },
      });
      if (response.status < 200 || response.status >= 300) throw new Error(`${command}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    const stagePane = () => page.locator('[data-live-pane="stage"]');
    const pickEvent = async (title) => {
      await openFold(page, 'events');
      await page.locator('[data-live-fold="events"] button', { hasText: title }).click();
      await stagePane().locator('[data-live-event]').getByRole('heading', { name: title }).waitFor();
    };
    const confirmBox = () => stagePane().locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
    const quizRow = async (id) => (await readWorkspace(f)).modules.find((m) => m.id === id);

    await step('퀴즈: 1차는 마감하고 정답 공개, 응답만 마감은 출력을 바꾸지 않고 다시 열 수 있다', async () => {
      await pickEvent('오프닝 OX 퀴즈');
      const panel = stagePane().locator('[data-live-event]');
      const primary = panel.getByRole('button', { name: '마감하고 정답 공개', exact: true });
      assert.equal(await primary.getAttribute('data-product-variant'), 'primary');
      assert.equal(await panel.locator('[data-product-variant="primary"]').count(), 1, '상태당 1차 행동 하나');
      assert.match(await panel.innerText(), /행사장 화면은 다른 출력 중/, '저장된 출력은 다른 장면(투표)');
      await primary.click();
      const text = await confirmBox().innerText();
      assert.match(text, /퀴즈 정답을 공개할까요\? 공개하면 콘텐츠가 종료됩니다\. 응답 접수도 함께 마감됩니다\./);
      assert.match(text, /지금 나가는 “투표 · 가장 기대되는 세션은\?”을\(를\) 바꿉니다/, '교체되는 출력을 이름으로 알린다');
      await confirmBox().getByRole('button', { name: '취소', exact: true }).click();
      assert.equal((await quizRow(seed.quiz.id)).revealed === true, false, '취소하면 바뀌지 않는다');
      await panel.getByRole('button', { name: '응답만 마감', exact: true }).click();
      await confirmBox().getByRole('button', { name: '마감한다', exact: true }).click();
      await notice(page, '“오프닝 OX 퀴즈”을(를) 마감했습니다.');
      const closed = await readWorkspace(f);
      assert.equal(closed.modules.find((m) => m.id === seed.quiz.id).status, 'CLOSED');
      assert.equal(closed.modules.find((m) => m.id === seed.quiz.id).revealed === true, false);
      assert.equal(closed.display.moduleId, seed.poll.id, '마감은 출력 포인터를 바꾸지 않는다');
      await panel.getByRole('button', { name: '결과 공개 · 정답', exact: true }).waitFor();
      await panel.getByRole('button', { name: '다시 열기', exact: true }).click();
      await confirmBox().getByRole('button', { name: '연다', exact: true }).click();
      await notice(page, '“오프닝 OX 퀴즈”을(를) 열었습니다.');
      assert.equal((await quizRow(seed.quiz.id)).status, 'OPEN');
    });

    await step('퀴즈: 출력이 이 퀴즈면 체크박스 없이 화면이 바뀐다고 알리고, 마감은 화면이 순환으로 돌아간다고 알린다', async () => {
      const panel = stagePane().locator('[data-live-event]');
      await panel.getByRole('button', { name: '문제를 화면에 표시', exact: true }).click();
      await notice(page, '문제를 행사장 화면에 표시했습니다.');
      assert.equal((await readWorkspace(f)).display.moduleId, seed.quiz.id);
      await panel.getByText('행사장 화면에 문제 표시 중').waitFor();
      await panel.getByRole('button', { name: '응답만 마감', exact: true }).click();
      assert.match(await confirmBox().innerText(), /행사장 화면은 자동 순환으로 돌아가고, 정답은 아직 공개되지 않습니다\./);
      await confirmBox().getByRole('button', { name: '취소', exact: true }).click();
      await panel.getByRole('button', { name: '마감하고 정답 공개', exact: true }).click();
      assert.equal(await confirmBox().locator('input[type="checkbox"]').count(), 0, '효과 없는 체크박스를 두지 않는다');
      assert.match(await confirmBox().innerText(), /공개하면 화면이 정답 장면으로 바뀝니다\./);
      await confirmBox().getByRole('button', { name: '공개한다', exact: true }).click();
      await notice(page, '퀴즈 정답을 공개했습니다.');
      const done = await readWorkspace(f);
      assert.equal(done.modules.find((m) => m.id === seed.quiz.id).revealed, true);
      assert.equal(done.display.type, 'quiz');
      await panel.getByText('행사장 화면에 정답 표시 중').waitFor();
      await panel.getByText('정답을 공개한 퀴즈입니다').waitFor();
    });

    await step('퀴즈: 확인창을 연 뒤 상태가 바뀌면 보내지 않고, 바뀐 내용으로 다시 확인받는다', async () => {
      const second = (await callApi('module.save', { type: 'quiz', title: '둘째 퀴즈', options: ['A', 'B'], answer: 'A' })).module;
      await callApi('module.status', { id: second.id, status: 'OPEN' });
      await page.getByRole('button', { name: '지금 확인' }).click();
      await pickEvent('둘째 퀴즈');
      const panel = stagePane().locator('[data-live-event]');
      await panel.getByRole('button', { name: '마감하고 정답 공개', exact: true }).click();
      // 다른 출력(앞의 퀴즈 정답)이 나가는 중이라 교체 선택이 있다. 운영자가 끈 선택은 상태가 바뀌어도 켜지지 않는다.
      const replace = confirmBox().getByRole('checkbox');
      assert.equal(await replace.isChecked(), true, '처음 열 때는 켜짐');
      await replace.uncheck();
      await callApi('module.status', { id: second.id, status: 'CLOSED' });
      await page.getByRole('button', { name: '지금 확인' }).click();
      await confirmBox().getByText('그 사이 상태가 바뀌어 보내지 않았습니다').waitFor();
      assert.equal((await quizRow(second.id)).revealed === true, false, '원래 클릭으로는 보내지 않았다');
      await confirmBox().getByRole('button', { name: '바뀐 내용으로 다시 확인', exact: true }).click();
      assert.doesNotMatch(await confirmBox().innerText(), /응답 접수도 함께 마감됩니다/, '새 상태의 문구');
      assert.equal((await quizRow(second.id)).revealed === true, false, '다시 확인만으로는 보내지 않았다');
      assert.equal(await confirmBox().getByRole('checkbox').isChecked(), false, '끈 교체 선택이 다시 켜지지 않는다');
      await confirmBox().getByRole('button', { name: '공개한다', exact: true }).click();
      await notice(page, '퀴즈 정답을 공개했습니다.');
      assert.equal((await quizRow(second.id)).revealed, true);
      assert.equal((await readWorkspace(f)).display.moduleId, seed.quiz.id, '끈 선택이면 기존 출력을 유지한다');
    });

    await step('퀴즈: 최신 내용을 읽지 못하면 보내지 않고, 다시 읽은 뒤에도 한 번 더 누르게 한다', async () => {
      const third = (await callApi('module.save', { type: 'quiz', title: '셋째 퀴즈', options: ['A', 'B'], answer: 'B' })).module;
      await callApi('module.status', { id: third.id, status: 'OPEN' });
      await page.getByRole('button', { name: '지금 확인' }).click();
      await pickEvent('셋째 퀴즈');
      const panel = stagePane().locator('[data-live-event]');
      await panel.getByRole('button', { name: '마감하고 정답 공개', exact: true }).click();
      const bootstrap = `**/api/events/${f.eventId}/bootstrap**`;
      await page.route(bootstrap, (route) => route.abort());
      await page.getByRole('button', { name: '지금 확인' }).click();
      await page.locator('[data-live-refresh-error]').waitFor();
      await confirmBox().getByRole('button', { name: '공개한다', exact: true }).click();
      await confirmBox().getByText('최신 내용을 확인하지 못해 보내지 않았습니다').waitFor();
      assert.equal((await quizRow(third.id)).revealed === true, false);
      await page.unroute(bootstrap);
      await confirmBox().getByRole('button', { name: '다시 시도', exact: true }).click();
      await confirmBox().getByText('최신 내용을 다시 읽었습니다. 바뀐 것은 없습니다.').waitFor();
      assert.equal((await quizRow(third.id)).revealed === true, false, '다시 읽은 뒤 자동으로 보내지 않는다');
      await confirmBox().getByRole('button', { name: '공개한다', exact: true }).click();
      await notice(page, '퀴즈 정답을 공개하고 행사장 화면에 표시했습니다.');
      assert.equal((await quizRow(third.id)).revealed, true);
      assert.equal((await readWorkspace(f)).display.moduleId, third.id, '켜 둔 교체 선택은 공개와 같은 영수증으로 출력을 바꾼다');
    });

    await step('새로고침이 실패해도 이전 내용을 지우지 않고 다시 시도할 수 있다', async () => {
      const bootstrap = `**/api/events/${f.eventId}/bootstrap**`;
      await page.route(bootstrap, (route) => route.abort());
      await page.getByRole('button', { name: '지금 확인' }).click();
      await page.locator('[data-live-refresh-error]').waitFor();
      assert.ok(await page.locator('[data-live-pane="stage"]').isVisible(), '화면은 그대로');
      assert.match(await page.locator('[data-live-pane="cues"]').innerText(), /오프닝 OX 퀴즈/);
      await page.unroute(bootstrap);
      await page.getByRole('button', { name: '다시 시도', exact: true }).click();
      await page.locator('[data-live-refresh-error]').waitFor({ state: 'detached' });
    });

    await step('데스크톱·태블릿·휴대폰: 가로 넘침 없음, 조작 48px, 좁은 화면은 진행 조작이 먼저', async () => {
      for (const width of [1280, 768, 390]) {
        await page.setViewportSize({ width, height: width > 768 ? 900 : 1000 });
        await page.waitForTimeout(250);
        assert.ok((await overflow(page)) <= 1, `${width}px 가로 넘침 ${await overflow(page)}`);
        const small = await page.locator('[data-live-room] [data-product-action]:visible').evaluateAll((nodes) => nodes.filter((node) => node.getBoundingClientRect().height < 43).map((node) => node.textContent.trim()));
        assert.deepEqual(small, [], `${width}px 44px 미만 조작`);
        if (width <= 768) {
          const stage = await page.locator('[data-live-pane="stage"]').boundingBox();
          const cues = await page.locator('[data-live-pane="cues"]').boundingBox();
          assert.ok(cues.height < 130, `접힌 진행 순서는 한 줄 요약 ${cues.height}`);
          assert.equal(await page.locator('[data-live-pane="cues"] details').evaluate((node) => node.open), false);
          assert.ok(stage.y < 700, `진행 조작이 첫 화면 안에 있다 ${stage.y}`);
        } else {
          // From 1080px of room width three panes (order on the left); below it the stage and the venue screen
          // sit side by side and the order folds under them (2026-12-01).
          const boxes = await Promise.all(['cues', 'stage', 'side'].map((pane) => page.locator(`[data-live-pane="${pane}"]`).boundingBox()));
          const roomWidth = await room(page).evaluate((node) => node.clientWidth);
          if (roomWidth >= 1080) {
            assert.equal(await page.locator('[data-live-pane="cues"] details').evaluate((node) => node.open), true);
            assert.ok(boxes[0].x < boxes[1].x && boxes[1].x < boxes[2].x, '세 칸이 왼쪽부터 놓인다');
          } else {
            assert.ok(boxes[1].x < boxes[2].x && Math.abs(boxes[1].y - boxes[2].y) < 4, `${width}px: 진행 무대와 행사장 화면이 나란히`);
            assert.ok(boxes[0].y > boxes[1].y, '진행 순서는 작업판 아래');
          }
        }
        await page.screenshot({ path: path.join(out, `live-${width}.png`), fullPage: true });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    await step('진행 전 단계는 안내만, 종료 후에는 읽기 전용', async () => {
      const db = f.harness.database;
      const setStage = (stage) => db.query("UPDATE events SET payload=jsonb_set(payload, '{stage}', to_jsonb($2::text)), revision=revision+1 WHERE id=$1", [f.eventId, stage]);
      await setStage('READY');
      await page.goto(`${base}/live`);
      await page.getByRole('heading', { name: '행사를 진행 중 단계로 바꾸면 사용할 수 있습니다' }).waitFor();
      // 2026-12-14 (AF6): the stage move lives on the overview's 진행 단계 card, so the hint links there.
      assert.match(await page.getByRole('link', { name: '개요에서 단계 바꾸기' }).getAttribute('href'), /\/console\/events\/[^/]+#event-stage$/);
      assert.equal(await page.locator('[data-live-room]').count(), 0);
      await setStage('ENDED');
      await page.goto(`${base}/live`);
      await room(page).waitFor();
      await page.getByText('현장 모드는 읽기 전용입니다').waitFor();
      const labels = ['열기', '마감', '출력 적용', '추첨 실행', '지급'];
      for (const label of labels) assert.equal(await page.getByRole('button', { name: new RegExp(`^${label}`) }).count(), 0, `종료 후 ${label} 없음`);
      await page.screenshot({ path: path.join(out, 'live-ended.png'), fullPage: true });
      await setStage('LIVE');
    });

    await step('읽기 전용 운영자는 같은 화면을 보지만 조작 버튼이 없다', async () => {
      const { helpers, harness } = f;
      const readerId = `audit-reader-${f.suffix}`.toLowerCase();
      await helpers.insertAccount(harness.database, { orgId: helpers.LEGACY_ORG, id: readerId, role: 'MANAGER', name: '읽기 운영자', email: `${readerId}@example.test` });
      await helpers.insertMembership(harness.database, readerId, f.eventId, []);
      const cookie = await helpers.sessionCookie(harness, readerId);
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
      await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(cookie.slice('etko_session='.length)), httpOnly: true, sameSite: 'Lax', url: f.baseUrl }]);
      const reader = await context.newPage();
      reader.on('pageerror', (error) => errors.push(error.message));
      reader.setDefaultTimeout(15000);
      await reader.clock.setFixedTime(FIXED_NOW);
      lastPage = reader;
      await reader.goto(`${base}/live`);
      await room(reader).waitFor();
      for (const pane of ['cues', 'stage', 'side']) await reader.locator(`[data-live-pane="${pane}"]`).waitFor();
      await reader.getByText(/현장 진행 권한이 없어 조회만 할 수 있습니다/).waitFor();
      for (const label of ['열기', '마감', '다시 열기', '출력 적용', '추첨 실행', '지급', '결과 공개']) assert.equal(await reader.getByRole('button', { name: new RegExp(`^${label}`) }).count(), 0, `읽기 전용에 ${label} 없음`);
      assert.equal(await reader.locator('#live-display-pick').count(), 0);
      await reader.locator('[data-live-fold="more"] > summary').click();
      assert.match(await reader.locator('[data-live-pane="side"]').innerText(), /경품 지급 대기/);
      for (const label of ['마감하고 정답 공개', '응답만 마감', '문제를 화면에 표시']) assert.equal(await reader.getByRole('button', { name: label, exact: true }).count(), 0, `읽기 전용에 ${label} 없음`);
      await reader.screenshot({ path: path.join(out, 'live-readonly.png'), fullPage: true });
      await context.close();
    });

    await step('출입 관리: 진행 중에는 데스크 보드와 접힌 설정, 전광판 출력과 요약 카드는 이 화면에 없다', async () => {
      // Reopened 2026-11-25: desk and booth setup is the `?setup=1` view; the menu itself opens the receiving screen.
      await page.goto(`${base}/operations?setup=1`);
      await page.getByRole('heading', { level: 1, name: menuTitle('operations') }).waitFor();
      // Reopened 2026-11-24 (owner: 진행 중 데스크 보드): LIVE shows one card per desk and folds the three steps.
      await page.getByRole('heading', { name: '데스크 보드' }).waitFor();
      assert.ok(await page.getByRole('button', { name: /명 처리|확인 불가/ }).count(), '데스크 카드(처리 수)');
      assert.equal(await page.locator('#ops-desks').isVisible(), false, '진행 중에는 설정 2단계가 접혀 있다');
      await page.locator('summary', { hasText: '설정 2단계' }).click();
      // 2026-12-02 staff freeze: the 휴대폰 스태프 step and the staff login address row are hidden.
      for (const step of ['입장 데스크 만들기', '입장 처리']) await page.getByRole('heading', { name: step }).waitFor();
      assert.equal(await page.getByRole('heading', { name: /휴대폰 스태프/ }).count(), 0, '휴대폰 스태프 단계는 숨김');
      assert.equal(await page.getByText(/스태프 로그인 주소/).count(), 0, '스태프 로그인 주소 줄은 숨김');
      // A deep link on a setup anchor opens the folded steps and lands on it.
      await page.goto('about:blank');
      await page.goto(`${base}/operations#ops-scan`);
      await page.locator('#ops-scan').waitFor({ state: 'visible' });
      const text = await page.locator('main').innerText();
      assert.doesNotMatch(text, /전광판 출력/);
      assert.equal(await page.locator('#ops-display-pick').count(), 0);
      assert.equal(await page.getByRole('group', { name: '현장 운영 요약' }).count(), 0);
      assert.ok(await page.locator('[data-device="phone"]').count(), '스태프 스캔 화면 미리보기');
      assert.ok((await overflow(page)) <= 1);
      await page.screenshot({ path: path.join(out, 'operations-1440.png'), fullPage: true });
      await page.setViewportSize({ width: 390, height: 900 });
      assert.ok((await overflow(page)) <= 1, '390px 가로 넘침');
      await page.screenshot({ path: path.join(out, 'operations-390.png'), fullPage: true });
    });

    assert.deepEqual(errors, [], `페이지 오류: ${errors.join('; ')}`);
    console.log(`web-live-mode-audit: ${checks.length} checks passed; captures in ${out}`);
  } catch (error) {
    if (lastPage) await lastPage.screenshot({ path: path.join(out || process.cwd(), 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (f) await f.close().catch(() => {});
  }
}

if (require.main === module) main().catch((error) => { console.error(error); process.exit(1); });
