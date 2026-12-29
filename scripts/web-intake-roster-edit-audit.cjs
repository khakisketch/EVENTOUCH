'use strict';
// 받을 항목(양식 설정), 참가자 정보 고치기, 여러 명 신청 취소를 응답이 끊기거나 다른 운영자와 겹친 때까지 확인한다.
// 합성 자료만 쓰고, 끊김은 DB에 실제로 저장된 뒤에 만든다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { fillApplication, sendApplication } = require('./audit-apply.cjs');
const { atStep, closeStep, pickMenu, pressStep, settleAnimations } = require('./ui-journey-helpers.cjs');
const { openPerson, personSheet } = require('./roster-filter-helpers.cjs');
const RECEIPTS = 'eventouch.receipts.operator';
const UNREADABLE = '명단과 결제 내역을 확인하지 못했습니다.';
let phase = 'setup';

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'intake-roster-edit');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser, page;
  try {
    const db = fixture.harness.database;
    const read = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    const write = async (value) => db.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [fixture.eventId, JSON.stringify(value)]);
    const run = async (command, payload) => fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, {
      cookie: fixture.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload },
    });
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = []; page.on('pageerror', (error) => errors.push(error.message)); page.on('dialog', (dialog) => dialog.accept());
    const form = `${fixture.baseUrl}/console/events/${fixture.eventId}/form`;
    const roster = `${fixture.baseUrl}/console/events/${fixture.eventId}/participants`;
    const receipts = () => page.evaluate((key) => sessionStorage.getItem(key) || '', RECEIPTS);
    const accessible = async (label) => {
      await settleAnimations(page);
      await page.addScriptTag({ content: axeSource });
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => item.id)), [], label);
    };

    // lost = 저장은 됐는데 응답이 끊긴다. 그다음 같은 요청은 권한 오류로 돌아온다(그래도 저장된 일을 「안 됐다」고 하면 안 된다).
    const seen = { field: [], edit: [], cancel: [] };
    const modes = { field: 'pass', edit: 'pass', cancel: 'pass' };
    await page.route('**/api/events/*/commands', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const body = route.request().postDataJSON();
      const kind = { 'field.save': 'field', 'participant.update': 'edit', 'participant.bulk-cancel': 'cancel' }[body.command];
      if (!kind) return route.continue();
      seen[kind].push(body);
      if (modes[kind] === 'lost') { modes[kind] = 'denied'; const response = await route.fetch(); assert.ok(response.ok(), `${body.command} is stored before the answer is lost`); return route.abort('failed'); }
      if (modes[kind] === 'partial') { modes[kind] = 'pass'; const response = await route.fetch(); const answer = await response.json(); delete answer.cancellationReview; return route.fulfill({ response, json: answer }); }
      if (modes[kind] === 'denied') { modes[kind] = 'pass'; return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"권한 확인"}' }); }
      return route.continue();
    });
    const questionRow = (label) => page.locator('[data-form-home] [data-row]').filter({ has: page.getByRole('heading', { name: label, exact: true }) });
    const labels = async () => page.locator('[data-form-home] ul').first().getByRole('heading', { level: 3 }).allInnerTexts();
    /** 더하는 창을 「이대로 추가할까요?」까지. */
    const ask = async (label, options = []) => {
      await page.locator('[data-question-add]').click();
      await (await atStep(page, 'label')).getByLabel('항목 이름', { exact: true }).fill(label);
      await pressStep(page, 'label', '다음');
      await (await atStep(page, 'way')).locator(`[data-choice="${options.length ? 'select' : 'text'}"]`).click();
      if (options.length) {
        const step = await atStep(page, 'options');
        for (const [index, option] of options.entries()) await step.getByLabel(`${index + 1}번 보기`, { exact: true }).fill(option);
        await pressStep(page, 'options', '다음');
      }
      await (await atStep(page, 'required')).locator('[data-choice="optional"]').click();
      return atStep(page, 'all');
    };

    phase = 'adding a question: the answer is lost and the resend is refused, still one question';
    await page.goto(form, { waitUntil: 'networkidle' });
    await page.locator('[data-question-add]').click();
    assert.equal(await (await atStep(page, 'label')).getByRole('button', { name: '다음', exact: true }).isDisabled(), true, 'a question needs words');
    await closeStep(page);
    modes.field = 'lost';
    let step = await ask('급식 선택', ['일반', '채식']);
    await step.getByRole('button', { name: '추가하기', exact: true }).click();
    await step.getByRole('alert').getByText('처리됐는지 확인하지 못했습니다. 권한 확인', { exact: true }).waitFor();
    assert.equal(seen.field.length, 2, 'the window sends the same request once more by itself');
    assert.deepEqual(seen.field[0], seen.field[1]);
    assert.equal((await read()).fields.filter((field) => field.label === '급식 선택').length, 1);
    assert.ok(!(await receipts()).includes('급식 선택'), 'the kept receipt holds no words of the form');
    await page.setViewportSize({ width: 390, height: 844 });
    await accessible('the window after a lost answer');
    await page.screenshot({ path: path.join(out, 'field-recovery-390.png') });
    await step.getByRole('button', { name: '추가하기', exact: true }).click();
    await page.locator('[data-console-notice]').getByText('「급식 선택」을 추가했습니다.', { exact: true }).waitFor();
    assert.equal(seen.field.length, 2, 'the question that is already there is not sent again');
    await questionRow('급식 선택').waitFor();
    assert.deepEqual(JSON.parse(await receipts() || '[]').filter?.((item) => item.command === 'field.save') ?? [], [], 'nothing is left to check');
    await page.setViewportSize({ width: 1280, height: 900 });

    phase = 'an option somebody already chose cannot be taken away';
    let workspace = await read(); const meal = workspace.fields.find((field) => field.label === '급식 선택');
    workspace.participants[0].answers[meal.id] = '채식'; workspace.participants[0].answers.retired = '기존 답변 보존'; await write(workspace);
    await pickMenu(questionRow('급식 선택'), '고치기');
    await (await atStep(page, 'all')).getByRole('button', { name: /^보기/ }).click();
    step = await atStep(page, 'options');
    await step.getByLabel('2번 보기', { exact: true }).fill('기타');
    await step.getByRole('button', { name: '바꾸기', exact: true }).click();
    await step.getByRole('alert').getByText('기존 답변에 사용된 선택지는 제거할 수 없습니다', { exact: false }).waitFor();
    workspace = await read();
    assert.equal(workspace.participants[0].answers[meal.id], '채식');
    assert.deepEqual(workspace.fields.find((field) => field.id === meal.id).options, ['일반', '채식']);
    await step.getByRole('button', { name: '닫기', exact: true }).first().click();
    await page.locator('[data-small="quit"]').getByRole('button', { name: '그만 고치기', exact: true }).click();
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });

    phase = 'a lost answer is still there to check after a reload';
    modes.field = 'lost';
    step = await ask('추가 메모');
    await step.getByRole('button', { name: '추가하기', exact: true }).click();
    await step.getByRole('alert').getByText('처리됐는지 확인하지 못했습니다.', { exact: false }).waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    let shared = page.getByRole('region', { name: '처리 결과 확인' });
    await shared.waitFor();
    await questionRow('추가 메모').waitFor();
    const fieldPosts = seen.field.length;
    await shared.getByRole('button', { name: '서버 처리 확인' }).click();
    await shared.getByRole('button', { name: '서버 처리 확인' }).waitFor({ state: 'detached' });
    assert.equal(seen.field.length, fieldPosts, 'checking never sends the request again');
    assert.equal((await read()).fields.filter((field) => field.label === '추가 메모').length, 1);

    phase = 'another operator changed the same question first';
    modes.field = 'pass';
    const memo = (await read()).fields.find((field) => field.label === '추가 메모');
    await pickMenu(questionRow('추가 메모'), '고치기');
    await (await atStep(page, 'all')).getByRole('button', { name: /^묻는 말/ }).click();
    step = await atStep(page, 'label');
    await step.getByLabel('항목 이름', { exact: true }).fill('내가 적은 메모');
    assert.equal((await run('field.save', { id: memo.id, label: '다른 운영자 메모', type: 'text', required: false })).status, 200);
    await step.getByRole('button', { name: '바꾸기', exact: true }).click();
    await step.getByRole('alert').getByText('그사이 다른 곳에서 「다른 운영자 메모」로 바꿨습니다. 그래도 바꾸려면 한 번 더 눌러 주세요.', { exact: true }).waitFor();
    assert.equal(await step.getByLabel('항목 이름', { exact: true }).inputValue(), '내가 적은 메모', 'what was typed stays');
    assert.equal((await read()).fields.find((field) => field.id === memo.id).label, '다른 운영자 메모', 'nothing is overwritten silently');
    await step.getByRole('button', { name: '바꾸기', exact: true }).click();
    await (await atStep(page, 'all')).getByText('내가 적은 메모', { exact: true }).first().waitFor();
    assert.equal((await read()).fields.find((field) => field.id === memo.id).label, '내가 적은 메모');
    await closeStep(page);

    phase = 'moving a question';
    const orderBefore = await labels();
    assert.deepEqual(orderBefore.slice(-2), ['급식 선택', '내가 적은 메모']);
    await pickMenu(questionRow('내가 적은 메모'), '위로');
    await page.waitForFunction((want) => [...document.querySelectorAll('[data-form-home] ul')][0]?.querySelectorAll('h3')[want.at]?.textContent === want.label, { at: orderBefore.length - 2, label: '내가 적은 메모' });
    assert.deepEqual((await read()).fields.slice(-2).map((field) => field.label), ['내가 적은 메모', '급식 선택']);

    phase = 'the application screen shows every change at once';
    // 옮긴 뒤 신청 화면에도 올리는 저장이 이어진다. 운영자가 따로 누를 것은 없다.
    for (let turn = 0; turn < 50; turn += 1) {
      workspace = await read();
      if (workspace.publishedVersion === workspace.formVersion) break;
      await page.waitForTimeout(100);
    }
    assert.deepEqual(workspace.publishedFields.map((field) => field.label), workspace.fields.map((field) => field.label), 'nobody has to publish the form again');
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 } }); const guestPage = await guest.newPage();
    await guestPage.goto(`${fixture.baseUrl}/event/${fixture.slug}/register`, { waitUntil: 'networkidle' });
    await fillApplication(guestPage, { name: '양식 검증 신청자', phone: '01055556666', [meal.id]: '채식', [memo.id]: '신청 답변' });
    await sendApplication(guestPage);
    await guestPage.waitForURL(/\/ticket/);
    const registered = (await read()).participants.find((person) => person.name === '양식 검증 신청자');
    assert.equal(registered.answers[meal.id], '채식'); assert.equal(registered.answers[memo.id], '신청 답변');
    await guest.close();

    phase = 'editing a participant: the answer is lost and the resend is refused';
    await page.goto(roster, { waitUntil: 'networkidle' });
    let sheet = await openPerson(page, '감사 참가자 1');
    await sheet.getByRole('button', { name: '신청 정보 고치기', exact: true }).click();
    let editor = page.getByRole('dialog', { name: '정보 고치기', exact: true });
    await editor.locator('#edit-name').fill('');
    await editor.getByRole('button', { name: '저장', exact: true }).click();
    await editor.getByRole('alert').getByText('입력 내용을 확인해 주세요.').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'edit-name');
    await editor.locator('#edit-name').fill('수정된 합성 참가자');
    await editor.getByLabel('급식 선택').selectOption('일반');
    modes.edit = 'lost';
    await editor.getByRole('button', { name: '저장', exact: true }).click();
    let recovery = editor.getByRole('region', { name: '참가자 수정 처리 확인 필요' });
    await recovery.waitFor();
    await recovery.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await recovery.getByRole('alert').waitFor();
    assert.deepEqual(seen.edit[0], seen.edit[1]);
    const rawPointer = await receipts();
    assert.ok(!rawPointer.includes('수정된 합성 참가자') && !rawPointer.includes('일반'));
    await page.setViewportSize({ width: 390, height: 844 });
    await accessible('the edit window after a lost answer');
    await page.screenshot({ path: path.join(out, 'participant-recovery-390.png') });
    await recovery.getByRole('button', { name: '서버 처리 확인' }).click();
    await editor.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === '신청 정보');
    workspace = await read(); let first = workspace.participants.find((person) => person.name === '수정된 합성 참가자');
    assert.equal(first.answers[meal.id], '일반'); assert.equal(first.answers.retired, '기존 답변 보존');

    phase = 'another operator changed the same participant first';
    await page.setViewportSize({ width: 1280, height: 900 });
    // 상세 창은 고친 뒤에도 열려 있고, 양식에 있는 답만 보여 준다(예전 답은 남아 있어도 보이지 않는다).
    sheet = personSheet(page, '수정된 합성 참가자');
    await sheet.waitFor();
    await sheet.getByRole('heading', { name: '신청 정보', exact: true }).waitFor();
    await sheet.getByText('급식 선택', { exact: true }).waitFor();
    await sheet.getByText('일반', { exact: true }).first().waitFor();
    assert.equal(await sheet.getByText('기존 답변 보존').count(), 0, 'an answer whose question is gone stays stored but unseen');
    assert.match(await sheet.getByRole('link', { name: '메시지 보내기' }).getAttribute('href'), new RegExp(`/messages/compose\\?to=${first.id}(&|$)`));
    await sheet.getByRole('button', { name: '신청 정보 고치기', exact: true }).click();
    editor = page.getByRole('dialog', { name: '정보 고치기', exact: true });
    await editor.locator('#edit-company').fill('내 입력 회사');
    const other = await run('participant.update', { id: first.id, company: '다른 운영자 회사' }); assert.equal(other.status, 200, JSON.stringify(other.json));
    await editor.getByRole('button', { name: '저장', exact: true }).click();
    await editor.getByText('참가자 정보가 변경되었습니다', { exact: false }).waitFor();
    assert.equal(await editor.locator('#edit-company').inputValue(), '내 입력 회사');
    await editor.getByRole('button', { name: '최신 정보와 비교' }).click();
    await editor.getByText('소속: 다른 운영자 회사').waitFor();
    await editor.getByRole('button', { name: '최신 기준으로 내 입력 유지' }).click();
    await page.getByRole('alertdialog', { name: '적은 내용을 그대로 둘까요?' }).getByRole('button', { name: '그대로 두기', exact: true }).click();
    await editor.getByRole('button', { name: '저장', exact: true }).click();
    await editor.waitFor({ state: 'detached' });
    first = (await read()).participants.find((person) => person.id === first.id); assert.equal(first.company, '내 입력 회사');
    await sheet.getByRole('button', { name: '닫기', exact: true }).click();

    phase = 'a participant change checked after a reload, with a roster that cannot be read';
    sheet = await openPerson(page, '감사 참가자 3');
    await sheet.getByRole('button', { name: '신청 정보 고치기', exact: true }).click();
    editor = page.getByRole('dialog', { name: '정보 고치기', exact: true });
    await editor.locator('#edit-company').fill('비공개 합성 소속');
    modes.edit = 'lost';
    await editor.getByRole('button', { name: '저장', exact: true }).click();
    await editor.getByRole('region', { name: '참가자 수정 처리 확인 필요' }).waitFor();
    assert.ok(!(await receipts()).includes('비공개 합성 소속'));
    await page.reload({ waitUntil: 'networkidle' });
    shared = page.getByRole('region', { name: '처리 결과 확인' }); await shared.waitFor();
    const editLocked = async (locked) => {
      const now = await openPerson(page, '감사 참가자 3');
      const button = now.getByRole('button', { name: '신청 정보 고치기', exact: true });
      if (locked) assert.equal(await button.isDisabled(), true); else await page.waitForFunction((element) => !element.disabled, await button.elementHandle());
      await now.getByRole('button', { name: '닫기', exact: true }).click();
      await now.waitFor({ state: 'detached' });
    };
    await editLocked(true);
    let failReads = true;
    await page.route(/\/api\/events\/[^/]+\/bootstrap(\?.*)?$/, (route) => (failReads ? route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }) : route.continue()));
    const editPosts = seen.edit.length;
    await shared.getByRole('button', { name: '서버 처리 확인' }).click();
    const waiting = page.locator('[data-console-notice]').filter({ hasText: '최신 명단을 불러온 뒤 고칠 수 있습니다.' });
    await waiting.waitFor();
    await editLocked(true);
    failReads = false;
    await waiting.getByRole('button', { name: '다시 불러오기', exact: true }).click();
    await waiting.waitFor({ state: 'detached' });
    await editLocked(false);
    assert.equal(seen.edit.length, editPosts, 'checking never sends the request again');
    await page.unroute(/\/api\/events\/[^/]+\/bootstrap(\?.*)?$/);

    phase = 'cancelling several people: everything is read again first';
    workspace = await read(); const second = workspace.participants.find((person) => person.name === '감사 참가자 2');
    workspace.participants.find((person) => person.id === first.id).company = '합성 취소 대상';
    workspace.participants.find((person) => person.id === second.id).company = '합성 취소 대상';
    workspace.participants.find((person) => person.id === second.id).inside = true;
    workspace.payments.push({ id: 'synthetic-paid-one', participantId: first.id, status: 'PAID', amount: 1000 }); await write(workspace);
    await page.reload({ waitUntil: 'networkidle' });
    const pick = (name) => page.getByRole('checkbox', { name: `${name} 고르기`, exact: true });
    await pick('감사 참가자 3').check();
    await page.locator('#roster-search').fill('합성 취소 대상');
    await pick('수정된 합성 참가자').check();
    await pick('감사 참가자 2').check();
    await page.locator('#roster-selection-count').getByText('보기 밖 1명', { exact: false }).waitFor();
    // 취소 창이 읽는 첫 응답에 결제 내역이 빠져 있다.
    let hidePayments = true;
    await page.route(/\/api\/events\/[^/]+\/bootstrap$/, async (route) => {
      const response = await route.fetch(); const body = await response.json();
      if (hidePayments && body.state?.workspaces?.[fixture.eventId]) delete body.state.workspaces[fixture.eventId].payments;
      await route.fulfill({ response, json: body });
    });
    const cancelSelected = page.locator('#roster-cancel-selected');
    await cancelSelected.click();
    let cancel = await atStep(page, 'ask');
    await cancel.getByRole('heading', { name: '2명의 신청을 취소할까요?', exact: true }).waitFor();
    await cancel.getByText(UNREADABLE, { exact: false }).waitFor();
    assert.equal(await cancel.getByRole('button', { name: '신청 취소', exact: true }).count(), 0, 'nothing can be cancelled before everything is read');
    hidePayments = false;
    await cancel.getByRole('button', { name: '다시 확인하기', exact: true }).click();
    await cancel.getByText('안에 있는 사람이 있습니다. 먼저 퇴장 처리한 뒤 다시 확인해 주세요.', { exact: true }).waitFor();
    await cancel.getByText('결제한 1건은 환불 요청으로 바뀝니다.', { exact: false }).waitFor();
    assert.equal(await cancel.getByRole('button', { name: '신청 취소', exact: true }).count(), 0);
    assert.equal(seen.cancel.length, 0);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
      await cancel.getByRole('button', { name: '다시 확인하기', exact: true }).focus();
      assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), '다시 확인하기');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      await accessible(`the cancel window at ${width}px`);
      await page.screenshot({ path: path.join(out, `bulk-cancel-review-${width}.png`) });
    }
    workspace = await read(); assert.notEqual(workspace.participants.find((person) => person.id === first.id).status, 'CANCELLED');
    workspace.participants.find((person) => person.id === second.id).inside = false; await write(workspace);
    await cancel.getByRole('button', { name: '다시 확인하기', exact: true }).click();
    cancel = await atStep(page, 'changed');
    await cancel.getByRole('list', { name: '바뀐 내용' }).getByText('퇴장했습니다', { exact: false }).waitFor();
    await cancel.getByRole('button', { name: '이어서 하기', exact: true }).click();
    cancel = await atStep(page, 'ask');

    phase = 'cancelling several people: changes made after the review stop it as a whole';
    workspace = await read();
    workspace.participants.find((person) => person.id === first.id).status = first.status === 'PENDING' ? 'APPROVED' : 'PENDING';
    workspace.payments.push({ id: 'synthetic-paid-two', participantId: second.id, status: 'PAID', amount: 1000 }); await write(workspace);
    await cancel.getByRole('button', { name: '신청 취소', exact: true }).click();
    cancel = await atStep(page, 'changed');
    await cancel.getByRole('heading', { name: '고른 사람의 정보가 그사이 바뀌었습니다', exact: true }).waitFor();
    workspace = await read(); assert.notEqual(workspace.participants.find((person) => person.id === first.id).status, 'CANCELLED');
    assert.deepEqual(workspace.payments.map((payment) => payment.status), ['PAID', 'PAID']);
    await cancel.getByRole('button', { name: '바뀐 내용 보기', exact: true }).click();
    const changes = cancel.getByRole('list', { name: '바뀐 내용' });
    await changes.getByText('참가 확정 → 승인 대기', { exact: false }).waitFor();
    await changes.getByText('결제 0건 → 1건', { exact: false }).waitFor();
    await cancel.getByRole('button', { name: '이어서 하기', exact: true }).click();
    cancel = await atStep(page, 'ask');
    await cancel.getByText('결제한 2건은 환불 요청으로 바뀝니다.', { exact: false }).waitFor();

    phase = 'cancelling several people: the answer is lost and the resend is refused';
    modes.cancel = 'lost';
    await cancel.getByRole('button', { name: '신청 취소', exact: true }).click();
    cancel = await atStep(page, 'unsure');
    await cancel.getByRole('button', { name: '다시 보내기', exact: true }).click();
    await page.waitForFunction(() => { const button = [...document.querySelectorAll('[data-step="unsure"] button')].find((item) => item.textContent.trim() === '다시 보내기'); return button && !button.disabled && button.getAttribute('aria-disabled') !== 'true'; });
    assert.equal(seen.cancel.length, 3); assert.deepEqual(seen.cancel[1], seen.cancel[2]);
    await cancel.getByRole('button', { name: '처리됐는지 확인', exact: true }).click();
    await cancel.getByRole('alert').getByText('서버에 기록이 있습니다. 「다시 보내기」를 눌러 결과를 확인해 주세요.', { exact: true }).waitFor();
    await cancel.getByRole('button', { name: '다시 보내기', exact: true }).click();
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    assert.deepEqual(seen.cancel[1], seen.cancel[3]);
    workspace = await read();
    for (const personId of [first.id, second.id]) { const person = workspace.participants.find((item) => item.id === personId); assert.equal(person.status, 'CANCELLED'); assert.equal(person.revoked, true); }
    assert.deepEqual(workspace.payments.map((payment) => payment.status), ['REFUND_REQUESTED', 'REFUND_REQUESTED']);
    await page.locator('#roster-search').fill('');
    assert.equal(await pick('감사 참가자 3').isChecked(), true, 'people outside the view stay chosen');

    phase = 'an unproven cancellation stays to be checked after a reload';
    await cancelSelected.click();
    cancel = await atStep(page, 'ask');
    await cancel.getByRole('heading', { name: '1명의 신청을 취소할까요?', exact: true }).waitFor();
    modes.cancel = 'partial';
    await cancel.getByRole('button', { name: '신청 취소', exact: true }).click();
    await atStep(page, 'unsure');
    await page.reload({ waitUntil: 'networkidle' });
    shared = page.getByRole('region', { name: '처리 결과 확인' }); await shared.waitFor();
    await shared.getByText('신청 여러 건 취소', { exact: false }).waitFor();
    await pick('감사 참가자 4').check();
    assert.equal(await cancelSelected.isDisabled(), true);
    const pendingCancelId = seen.cancel.at(-1).commandId, postsBeforeStatusCheck = seen.cancel.length;
    await page.evaluate(() => { window.__cancelReceiptApplied = 0; window.addEventListener('eventouch:operator-receipt-applied', () => { window.__cancelReceiptApplied += 1; }); });
    await shared.getByRole('button', { name: '서버 처리 확인' }).click();
    await shared.getByText('원래 명단의 상태를 직접 확인한 뒤', { exact: false }).waitFor();
    assert.equal(seen.cancel.length, postsBeforeStatusCheck);
    assert.equal(await page.evaluate(() => window.__cancelReceiptApplied), 0);
    assert.ok((await receipts()).includes(pendingCancelId));
    assert.equal(await cancelSelected.isDisabled(), true);
    await shared.getByRole('button', { name: '목록에서 지우기' }).click();
    await page.getByRole('alertdialog', { name: '확인할 목록에서 지울까요?' }).getByRole('button', { name: '지우기', exact: true }).click();
    await page.waitForFunction(() => { const button = document.querySelector('#roster-cancel-selected'); return button && !button.disabled; });
    await pick('감사 참가자 4').uncheck();

    phase = 'more than a thousand people at once';
    workspace = await read();
    const template = workspace.participants.find((person) => person.status !== 'CANCELLED');
    for (let index = 0; index < 1001; index += 1) workspace.participants.push({ ...template, id: `limit-${index}`, name: `합성 대량 참가자 ${index}`, phone: `0107${String(index).padStart(7, '0')}` });
    await write(workspace); await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('checkbox', { name: '이 쪽 모두 고르기', exact: true }).check();
    await page.locator('[data-selection-bar]').getByRole('button', { name: /^1,\d{3}명 모두 고르기$/ }).click();
    await page.locator('[data-selection-bar]').getByText('신청 취소는 한 번에 1,000명까지 할 수 있습니다. 필터로 나눠 고르세요.', { exact: true }).waitFor();
    assert.equal(await cancelSelected.isDisabled(), true);

    phase = 'an account without permission';
    const denied = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, {
      cookie: fixture.staff.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command: 'field.save', payload: { id: 'staff-test', label: '권한 밖', type: 'text' } },
    });
    assert.equal(denied.status, 403);
    const staffContext = await browser.newContext(); await staffContext.addCookies([{ ...cookieForContext(fixture, 'staff'), url: fixture.baseUrl }]);
    const staffPage = await staffContext.newPage();
    await staffPage.goto(form, { waitUntil: 'networkidle' });
    await staffPage.getByText('이 계정은 볼 수만 있습니다. 양식을 바꾸려면 담당 운영자에게 권한을 요청하세요.', { exact: true }).waitFor();
    // 신청 링크와 QR은 볼 수 있지만, 항목을 넣거나 고치거나 신청을 여닫는 버튼은 없다.
    assert.equal(await staffPage.locator('[data-question-add], [data-intake="open"], [data-form-home] [data-row-menu]').count(), 0); await staffContext.close();
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', isolated: true, fieldLost403: true, existingAnswersPreserved: true,
      publicForm: true, participantLost403: true, fieldConflict: true, concurrentConflict: true, reloadStatusOnly: true, failedRefreshLocked: true,
      selectedCancelAtomic: true, cancelPresenceRecheck: true, cancelStatusAndPaymentConflict: true, cancelReviewWidths: [320, 390, 1280], cancelLost403: true, cancelLimitExplained: true, staffDenied: true }, null, 2), { mode: 0o600 });
    console.log('Intake and roster: protected questions, edits and atomic cancellation verified');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally { if (browser) await browser.close(); await fixture.close(); }
}
main().catch((error) => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });
