'use strict';

// 행사 마감 한 번에: 행사 홈의 「종료」에서 시작해 승인 대기 → 열린 이벤트 → 만족도 평가 → 종료 → 결과 보고서를 한 창에서 하나씩 답하고,
// 결과 안내를 연습으로 남긴 뒤, 결과 보고서의 ⋯에서 보관한다(owner 2026-12-28: 버튼마다 다른 화면에 나갔다 오지 않는다).
// 격리된 서버(무작위 PostgreSQL schema, 실제 API, 운영 빌드)의 화면을 눌러 확인하고, 마지막에는 DB에 남은 줄을 직접 읽는다.
//
// 순서가 뜻이 있다: ARCHIVED rejects every command write(server/commands/domain.js). 그래서 결과 안내가 보관보다 먼저다.
// 문자는 나가지 않는다(never a send): 업체 키를 지우고 EVENTOUCH_SMS_MOCK=1, simulate=true로만 남긴다.
// 그다음은 여정과 따로 만든 행사에서 본다: 끊긴 응답, 다른 사람이 먼저 끝낸 행사, 자리가 없는 대기자, 진행 중인 퀴즈, 꺼 둔 기능의 이벤트, 불러오지 못한 창.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID', 'SOLAPI_API_HOST']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, FIXTURE_PASSWORD } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, confirmMessageSend, goMenuPage, openEventClose, openMessageMore, openRecipientList, pressStep, settleAnimations, waitForStep } = require('./ui-journey-helpers.cjs');

const out = process.env.EVENTOUCH_CAPTURE_ROOT
  ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'close', 'after')
  : defaultCaptureDir(`round-close/linear-${runStamp()}`);

// 행사 홈의 「종료」부터 「행사를 마감했습니다」까지 누르는 횟수. 만족도 평가가 있는 이 행사에서 하나씩 묻는 창의 예산이다: 늘리지 않는다.
const PRESS_BUDGET = 8;
const PENDING_NAME = '마감 대기 신청자';
const MSG_BODY = '행사 마감 결과를 연습으로 안내합니다. 실제 전달 없음.';
const WIDTHS = [[1280, 900], [390, 844], [320, 640]];

async function main() {
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  const { harness, helpers, baseUrl, eventId, suffix } = fixture;
  const ownerId = `audit-owner-${suffix}`.toLowerCase();
  let browser, page, phase = 'setup';
  const errors = [], proven = [];
  try {
    // 이 비밀번호는 끝나면 지워지는 격리 schema에만 있다.
    await harness.database.query('UPDATE accounts SET password_hash=$1 WHERE id=$2', [helpers.hashPassword(FIXTURE_PASSWORD), ownerId]);
    const ownerCookie = await helpers.sessionCookie(harness, ownerId);
    const run = async (command, payload, id = eventId) => {
      const response = await helpers.requestJson(harness.baseUrl, `/api/events/${id}/commands`, { cookie: ownerCookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload } });
      assert.ok(response.status >= 200 && response.status < 300, `setup ${command}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    const stored = async (id = eventId) => {
      const event = (await harness.database.query('SELECT payload FROM events WHERE id=$1', [id])).rows[0].payload;
      const workspace = (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [id])).rows[0].payload;
      return { event, workspace };
    };
    const waitingPerson = async (name, phone, id) => {
      const { participant } = await run('participant.create', { name, phone, company: '마감 검증사' }, id);
      await run('participant.status', { id: participant.id, status: 'PENDING' }, id);
      return participant.id;
    };
    const openEvent = async (payload, id) => {
      const { module } = await run('module.save', payload, id);
      await run('module.status', { id: module.id, status: 'OPEN' }, id);
      return module.id;
    };
    const variant = async (name, payload = {}) => {
      const id = `close-${crypto.randomUUID()}`;
      await helpers.insertEvent(harness.database, {
        orgId: helpers.LEGACY_ORG, id, slug: id, workspace: helpers.emptyWorkspace(),
        payload: { id, slug: id, name, stage: 'LIVE', date: '2027-01-16', start: '09:00', end: '17:00', capacity: 200, features: ['poll', 'quiz'], ...payload },
      });
      return id;
    };

    // 진행 중인 행사: 승인 대기 1명, 열린 투표 1개, 열린 만족도 평가 1개, 신청 받는 중, 보고서 없음.
    const pendingId = await waitingPerson(PENDING_NAME, '01099998888');
    const pollId = await openEvent({ type: 'poll', title: '마감 전 투표', options: ['좋았어요', '아쉬워요'] });
    const surveyId = await openEvent({ type: 'survey', title: '행사 만족도 평가' });
    {
      const { event, workspace } = await stored();
      assert.equal(event.stage, 'LIVE', 'the journey starts at LIVE');
      assert.equal(workspace.registrationOpen, true, 'applications start open (seed form.publish)');
      assert.equal((workspace.reports || []).length, 0, 'reports start at 0');
    }

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => errors.push(`pageerror: ${String(error?.message || error).split('\n')[0]}`));
    // 화면이 보낸 명령. 같은 일을 두 번 보내지 않는지, 다시 보낼 때 같은 commandId인지 여기서 본다.
    const sent = [];
    page.on('request', (request) => { if (request.method() === 'POST' && /\/api\/events\/[^/]+\/commands$/.test(request.url())) sent.push(request.postDataJSON()); });
    const paths = [];
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) { const now = new URL(frame.url()).pathname; if (paths.at(-1) !== now) paths.push(now); } });
    const sentSince = (from) => sent.slice(from).map((body) => body.command);

    const axe = async (label) => {
      await page.evaluate(axeSource);
      const found = await page.evaluate(async () => (await window.axe.run({ exclude: [['[data-slide-frame]']] }, { resultTypes: ['violations'] })).violations
        .filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => `${item.id}: ${item.nodes.map((node) => node.target.join(' ')).join(', ')}`));
      assert.deepEqual(found, [], `${label}: axe`);
    };
    /** 지금 창을 세 너비에서 본다: 옆으로 넘치지 않고, 창 안의 버튼이 모두 화면 안에 있고 44px 이상이며, axe 심각 0. */
    const look = async (name, scope = '[data-step-dialog]') => {
      for (const [width, height] of WIDTHS) {
        await page.setViewportSize({ width, height });
        await settleAnimations(page);
        const seen = await page.evaluate((selector) => {
          const box = [...document.querySelectorAll(selector)].at(-1);
          const buttons = [...(box?.querySelectorAll('button, a[href]') ?? [])].map((item) => ({ words: (item.getAttribute('aria-label') || item.textContent || '').trim().slice(0, 40), rect: item.getBoundingClientRect() }));
          return {
            wide: document.documentElement.scrollWidth - window.innerWidth, count: buttons.length,
            small: buttons.filter(({ rect }) => rect.height < 43.5 || rect.width < 43.5).map(({ words, rect }) => `${words} ${Math.round(rect.width)}x${Math.round(rect.height)}`),
            away: buttons.filter(({ rect }) => rect.left < 0 || rect.right > window.innerWidth + 1).map(({ words }) => words),
          };
        }, scope);
        assert.ok(seen.count > 0, `${name}@${width}: nothing to press`);
        assert.ok(seen.wide <= 0, `${name}@${width}: horizontal overflow ${seen.wide}px`);
        assert.deepEqual(seen.small, [], `${name}@${width}: touch targets under 44px`);
        assert.deepEqual(seen.away, [], `${name}@${width}: buttons outside the screen`);
        await axe(`${name}@${width}`);
        await page.screenshot({ path: path.join(out, `${name}-${width}.png`) });
      }
      await page.setViewportSize({ width: 1280, height: 900 });
    };
    const go = async (rest, id = eventId) => { await page.goto(`${baseUrl}/console/events/${id}${rest}`, { waitUntil: 'networkidle' }); };
    const choose = async (step, key) => { await (await atStep(page, step)).locator(`[data-choice="${key}"]`).click(); };
    let presses = 0;
    const press = async (work) => { presses += 1; await work(); };

    // ---- 로그인: 진행 중인 행사가 하나뿐이면 바로 그 행사 홈이 열린다 ----
    phase = 'signing in';
    await page.goto(`${baseUrl}/login`);
    await page.locator('#login-email').fill(`${ownerId}@example.test`);
    await page.locator('#login-password').fill(FIXTURE_PASSWORD);
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await page.locator('[data-event-home]').waitFor({ timeout: 20000 });
    assert.equal(new URL(page.url()).pathname, `/console/events/${eventId}`, 'the only running event opens straight from the sign-in');

    // ---- 1. 승인 대기 → 열린 이벤트 → 만족도 → 종료 → 보고서: 화면을 옮기지 않고 창 하나에서 ----
    phase = 'the waiting applicant';
    await page.locator('[data-task="pending"]').waitFor();
    await look('01-home', '[data-event-home]');
    paths.length = 0;
    await press(() => page.locator('[data-stage-next="ENDED"]').click());
    let step = await atStep(page, 'pending');
    await step.getByRole('heading', { name: '승인을 기다리는 사람이 1명 있습니다. 어떻게 할까요?', exact: true }).waitFor();
    assert.equal(await step.getByRole('button', { name: '다음', exact: true }).isDisabled(), true, 'nothing is chosen for the operator');
    assert.equal(await step.locator('[data-choice][aria-pressed="true"]').count(), 0);
    await look('02-pending');
    await press(() => choose('pending', 'approve'));
    await press(() => pressStep(page, 'pending', '1명 승인하기'));

    phase = 'the open poll';
    step = await atStep(page, 'events');
    await step.getByRole('list', { name: '열린 이벤트' }).getByText('마감 전 투표').waitFor();
    assert.equal(await step.getByText('행사 만족도 평가').count(), 0, 'the survey is asked by itself');
    assert.equal((await stored()).workspace.participants.find((person) => person.id === pendingId).status, 'APPROVED');
    await look('03-events');
    await press(() => pressStep(page, 'events', '이벤트 닫기'));

    phase = 'the survey may stay open';
    step = await atStep(page, 'survey');
    assert.equal((await stored()).workspace.modules.find((item) => item.id === pollId).status, 'CLOSED');
    await look('04-survey');
    await press(() => choose('survey', 'keep'));

    phase = 'ending the event';
    step = await atStep(page, 'end');
    // 아직 아무것도 보내지 않은 답은 되돌아가 바꿀 수 있다.
    const beforeBack = sent.length;
    await step.getByRole('button', { name: '이전 질문', exact: true }).click();
    await choose('survey', 'keep');
    step = await atStep(page, 'end');
    assert.equal(sent.length, beforeBack, 'going back and forth writes nothing');
    const changes = step.getByRole('list', { name: '종료하면 달라지는 것' });
    for (const line of ['참가 신청을 그만 받습니다', '참가자를 더 넣거나 바꿀 수 없습니다', '입장·퇴장을 더 기록할 수 없습니다']) await changes.getByText(line, { exact: true }).waitFor();
    assert.equal((await stored()).event.stage, 'LIVE', 'nothing ends before the last press');
    await look('05-end');
    await press(() => pressStep(page, 'end', '행사 종료하기'));

    phase = 'the closing report';
    step = await atStep(page, 'report', 20000);
    {
      const { event, workspace } = await stored();
      assert.equal(event.stage, 'ENDED', 'the ENDED intermediate is real, not skipped');
      assert.equal(workspace.registrationOpen, false, 'applications end with the event');
      assert.equal(workspace.modules.find((item) => item.id === surveyId).status, 'OPEN', 'the survey keeps taking answers');
    }
    await look('06-report');
    await press(() => pressStep(page, 'report', '보고서 만들기'));
    step = await atStep(page, 'done', 20000);
    const reportId = (await stored()).workspace.reports[0].id;
    assert.equal((await stored()).workspace.reports.length, 1, 'one press makes one report');
    await look('07-done');
    assert.ok(presses <= PRESS_BUDGET, `${presses} presses from 행사 홈 to the end exceed the budget of ${PRESS_BUDGET}`);
    assert.deepEqual(paths, [], 'closing never leaves the page it started on');
    proven.push(`closing in one window: ${presses} presses, 0 page changes`);

    // ---- 2. 결과 안내(연습 기록) ----
    phase = 'result-notify';
    await choose('done', 'message');
    await page.locator('#campaign-body').waitFor({ state: 'attached' });
    assert.equal(new URL(page.url()).pathname, `/console/events/${eventId}/messages/compose`);
    await openRecipientList(page);
    await page.getByRole('checkbox', { name: /보이는 \d+명 모두 고르기/ }).check();
    await page.locator('#recipient-pick-done').click();
    await page.locator('#campaign-body').fill(MSG_BODY);
    await openMessageMore(page);
    await page.locator('#campaign-title').fill('마감 결과 안내');
    await page.locator('#campaign-simulate').check();
    assert.ok(await page.locator('#campaign-simulate').isChecked(), 'simulate must stay checked: real send is forbidden');
    await confirmMessageSend(page, '연습 기록 남기기');
    await page.getByText('연습 기록을 남겼습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
    const campaign = (await stored()).workspace.messages[0];
    assert.equal(campaign.status, 'SIMULATED'); assert.equal(campaign.simulate, true);
    proven.push('an ended event can still tell its people the result');

    // ---- 3. 보관은 나중에, 결과 보고서의 ⋯에서 ----
    phase = 'archive';
    await goMenuPage(page, 'reports');
    await page.locator('#report-detail').waitFor({ state: 'attached' });
    await openEventClose(page);
    assert.equal(await waitForStep(page, ['events', 'archive']), 'events', 'the survey left open is asked again before archiving');
    step = await atStep(page, 'events');
    await step.getByText('열어 둔 채로는 보관할 수 없습니다.', { exact: false }).waitFor();
    assert.equal(await step.getByRole('button', { name: '그대로 두기', exact: true }).count(), 0, 'archiving cannot leave anything open');
    await pressStep(page, 'events', '이벤트 닫기');
    step = await atStep(page, 'archive');
    await step.getByRole('list', { name: '보관하면 달라지는 것' }).getByText('참가자 페이지와 티켓이 닫힙니다', { exact: true }).waitFor();
    await look('08-archive');
    await pressStep(page, 'archive', '보관하기');
    await pressStep(page, 'archived', '확인', 20000);
    await page.getByText('보관한 행사입니다. 보고서는 보고 저장할 수만 있습니다.', { exact: true }).waitFor();
    await look('09-archived', '[data-report-bar]');

    // ---- 여정이 DB에 남긴 줄 ----
    {
      const { event, workspace } = await stored();
      assert.equal(event.stage, 'ARCHIVED');
      assert.deepEqual(workspace.modules.map((item) => item.status), workspace.modules.map(() => 'CLOSED'));
      assert.deepEqual(workspace.reports.map((report) => [report.id, report.title, report.status]), [[reportId, `${event.name} 결과 보고서`, 'DRAFT']], 'the closing report is kept, with no lock record');
      assert.deepEqual(workspace.messages.map((message) => [message.status, message.simulate]), [['SIMULATED', true]]);
    }
    const refused = await helpers.requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, { cookie: ownerCookie, method: 'POST', body: { commandId: crypto.randomUUID(), command: 'report.create', payload: { title: '보관 뒤 보고서' } } });
    assert.equal(refused.status, 409, 'the archived event accepts no write');

    // ---- 4. 끊긴 응답: 저장됐는데 답을 못 받은 보관 ----
    phase = 'the archive answer is lost, then refused';
    const lostId = await variant('보관 응답이 끊긴 행사', { stage: 'ENDED' });
    const attempts = [];
    const reads = /\/api\/events\/[^/]+\/bootstrap(\?.*)?$/;
    let offline = false;
    const cutReads = (route) => (offline ? route.abort('connectionreset') : route.continue());
    await page.route(reads, cutReads);
    const lose = async (route) => {
      const body = route.request().postDataJSON();
      if (body?.command !== 'event.stage' || body.payload?.stage !== 'ARCHIVED') return route.continue();
      attempts.push(body.commandId);
      if (attempts.length === 1) { const real = await route.fetch(); assert.ok(real.ok(), 'the answer is lost only after the archive is stored'); offline = true; return route.abort('connectionreset'); }
      if (attempts.length === 2) return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"접근을 확인하세요"}' });
      return route.continue();
    };
    await page.route(`**/api/events/${lostId}/commands`, lose);
    await go('/reports', lostId);
    // 누르고 있는 Enter가 창을 열고 그대로 「보관하기」까지 눌러서는 안 된다.
    const opener = page.getByRole('button', { name: '행사 보관', exact: true }).first();
    await opener.waitFor(); await opener.focus();
    await page.keyboard.down('Enter');
    step = await atStep(page, 'archive');
    for (let held = 0; held < 4; held += 1) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    assert.deepEqual(attempts, [], 'a held Enter never confirms the archive');
    await pressStep(page, 'archive', '보관하기');
    await step.getByRole('alert').getByText('처리됐는지 확인하지 못했습니다.', { exact: false }).waitFor();
    assert.equal(attempts.length, 2, 'the lost request is asked again by itself, once');
    assert.equal(new Set(attempts).size, 1, 'and it is the very same request');
    assert.equal((await stored(lostId)).event.stage, 'ARCHIVED');
    await look('10-archive-unsure');
    // 닫으려고 하면 「저장되지 않는다」고 하지 않고, 이미 됐을 수 있다고 말한다.
    await step.getByRole('button', { name: '취소', exact: true }).click();
    const quit = page.locator('[data-step-dialog]').last();
    await quit.getByRole('heading', { name: '확인하지 않고 닫을까요?', exact: true }).waitFor();
    await quit.getByText('이미 저장됐을 수 있습니다.', { exact: false }).waitFor();
    await quit.getByRole('button', { name: '계속 확인하기', exact: true }).click();
    offline = false;
    await pressStep(page, 'archive', '보관하기');
    await pressStep(page, 'archived', '확인', 20000);
    assert.equal(attempts.length, 2, 'checking again reads the event and writes nothing');
    await page.unroute(`**/api/events/${lostId}/commands`, lose);
    await page.unroute(reads, cutReads);
    proven.push('a lost archive answer: same request once more, honest closing question, no second archive');

    // ---- 5. 자리가 없는 대기자와 이전 보고서: 키보드만으로 ----
    phase = 'a full event, an older report, keyboard only';
    const fullId = await variant('정원이 찬 행사', { capacity: 1 });
    await run('participant.create', { name: '확정된 참가자', phone: '01099990001' }, fullId);
    const leftOver = (await run('participant.create', { name: '자리 없는 대기자', phone: '01099990002' }, await (async () => { await harness.database.query("UPDATE events SET payload = jsonb_set(payload, '{capacity}', '2') WHERE id=$1", [fullId]); return fullId; })())).participant.id;
    await run('participant.status', { id: leftOver, status: 'PENDING' }, fullId);
    await harness.database.query("UPDATE events SET payload = jsonb_set(payload, '{capacity}', '1') WHERE id=$1", [fullId]);
    const older = (await run('report.create', { title: '이전에 만든 보고서' }, fullId)).report;
    await go('', fullId);
    const tabTo = async (words, most = 14) => {
      for (let turn = 0; turn < most; turn += 1) {
        await page.keyboard.press('Tab');
        if (await page.evaluate((want) => (document.activeElement?.textContent || '').trim().startsWith(want), words)) return;
      }
      throw new Error(`「${words}」 cannot be reached with Tab`);
    };
    await page.locator('[data-stage-next="ENDED"]').focus();
    await page.keyboard.press('Enter');
    step = await atStep(page, 'pending');
    await step.getByText('정원이 0자리 남아 모두 승인할 수 없습니다. 명단에서 골라 주세요', { exact: true }).waitFor();
    assert.equal(await step.locator('[data-choice="approve"]').isDisabled(), true, 'approving more people than there are seats is not offered');
    await tabTo('그대로 두기'); await page.keyboard.press('Space');
    await tabTo('다음'); await page.keyboard.press('Enter');
    step = await atStep(page, 'end');
    await step.getByText('승인 대기 1명은 그대로 남습니다.', { exact: true }).waitFor();
    await tabTo('행사 종료하기'); await page.keyboard.press('Enter');
    step = await atStep(page, 'report', 20000);
    await step.getByRole('heading', { name: '지금 숫자로 보고서를 새로 만들까요?', exact: true }).waitFor();
    await tabTo('만들어 둔 보고서 쓰기'); await page.keyboard.press('Enter');
    await atStep(page, 'done');
    assert.deepEqual((await stored(fullId)).workspace.reports.map((report) => report.id), [older.id], 'an older report is kept and nothing is made without asking');
    assert.equal((await stored(fullId)).workspace.participants.find((person) => person.id === leftOver).status, 'PENDING');
    await pressStep(page, 'done', '확인');
    await page.locator('[data-task="report"], #home-tasks').first().waitFor({ state: 'attached' });
    assert.equal(await page.locator('[data-task="pending"]').count(), 0, 'an ended event no longer asks for approvals that the server would refuse');
    proven.push('a full event: approving all is not offered, leaving people is said plainly; the whole closing works from the keyboard');

    // ---- 6. 진행 중인 퀴즈는 끝내야 종료된다 ----
    phase = 'a running quiz';
    const quizId = await variant('퀴즈가 진행 중인 행사');
    await run('quiz.bulk.save', { setTitle: '마감 퀴즈', questions: [{ title: '수도는?', quizKind: 'text', answers: ['서울'] }] }, quizId);
    await run('quiz.live.start', { setId: (await stored(quizId)).workspace.quizSets[0].id, expectedRevision: 0 }, quizId);
    await go('', quizId);
    await page.locator('[data-stage-next="ENDED"]').click();
    step = await atStep(page, 'events');
    await step.getByText('진행 중인 퀴즈를 끝내야 행사를 종료할 수 있습니다.', { exact: false }).waitFor();
    assert.equal(await step.getByRole('button', { name: '그대로 두기', exact: true }).count(), 0);
    await pressStep(page, 'events', '이벤트 닫기');
    await atStep(page, 'end');
    assert.equal((await stored(quizId)).workspace.quizLive?.active === true, false);
    // 그사이 다른 사람이 먼저 종료했으면, 누를 때 다시 읽고 아무것도 더 보내지 않는다.
    await run('event.stage', { stage: 'ENDED' }, quizId);
    const beforeSecondEnd = sent.length;
    await pressStep(page, 'end', '행사 종료하기').catch(() => {});
    await atStep(page, 'report', 20000);
    assert.equal(sentSince(beforeSecondEnd).includes('event.stage'), false, 'an event somebody else has ended is not ended twice');
    await page.locator('[data-step-dialog]').getByRole('button', { name: '닫기', exact: true }).first().click();
    proven.push('a running quiz has to end first; somebody else ending the event is noticed');

    // ---- 7. 꺼 둔 기능의 이벤트가 열려 있어도 보관까지 갈 수 있다 ----
    phase = 'an open event whose feature was switched off';
    const offId = await variant('기능을 꺼 둔 행사');
    const stuck = await openEvent({ type: 'poll', title: '닫아야 할 투표', options: ['A', 'B'] }, offId);
    await run('event.features', { features: [] }, offId);
    await run('event.stage', { stage: 'ENDED' }, offId);
    // 처음에는 불러오지 못한다: 옛 숫자로 묻지 않고 다시 불러오게 한다.
    await go('/reports', offId);
    await page.getByRole('button', { name: '행사 보관', exact: true }).first().waitFor();
    await page.route(reads, (route) => route.abort('connectionreset'));
    await page.getByRole('button', { name: '행사 보관', exact: true }).first().click();
    step = await atStep(page, 'failed');
    await step.getByRole('heading', { name: '행사 정보를 불러오지 못했습니다', exact: true }).waitFor();
    await look('11-window-not-read');
    await page.unroute(reads);
    await step.getByRole('button', { name: '다시 불러오기', exact: true }).click();
    step = await atStep(page, 'events');
    await step.getByText('닫아야 할 투표').waitFor();
    await pressStep(page, 'events', '이벤트 닫기');
    await atStep(page, 'archive');
    assert.equal((await stored(offId)).workspace.modules.find((item) => item.id === stuck).status, 'CLOSED');
    await pressStep(page, 'archive', '보관하기');
    await pressStep(page, 'archived', '확인', 20000);
    assert.equal((await stored(offId)).event.stage, 'ARCHIVED');
    proven.push('an unreadable window offers only to read again; an open event of a switched-off feature can still be closed and archived');

    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'journey-results.json'), JSON.stringify({ outcome: 'passed', isolated: true, presses, budget: PRESS_BUDGET, proven, errors }, null, 2), { mode: 0o600 });
    console.log(`Event close: ${proven.length} journeys verified (${presses} presses in one window)`);
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, `failure-${phase.replace(/[^a-z0-9]+/gi, '-')}.png`), fullPage: true }).catch(() => {});
    console.error(`Failed phase: ${phase}`);
    throw error;
  } finally {
    if (browser) await browser.close().catch(() => {});
    await fixture.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
