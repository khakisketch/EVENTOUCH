'use strict';
// Synthetic isolated data only. Network faults happen after real DB commits.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const before = process.argv.includes('--before');
let phase = 'setup';
async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, before ? 'intake-roster-before' : 'intake-roster-edit');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser, page;
  try {
    const db = fixture.harness.database;
    const read = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    const write = async (value) => db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(value)]);
    const run = async (command, payload) => fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, {
      cookie: fixture.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload },
    });
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = []; page.on('pageerror', (error) => errors.push(error.message)); page.on('dialog', (dialog) => dialog.accept());
    // V3.3 (2026-12-02): the intake screen is 참가자 › 참가 접수; 신청 항목 is the 행사 페이지 › 신청 양식 tab.
    const settings = `${fixture.baseUrl}/console/events/${fixture.eventId}/participants/registration`;
    const roster = `${fixture.baseUrl}/console/events/${fixture.eventId}/participants`;
    if (before) {
      phase = 'capture current intake and participant detail';
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(settings, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '온라인 참가 접수', exact: true }).waitFor();
      await page.screenshot({ path: path.join(out, 'intake-before-390.png'), fullPage: true });
      await page.goto(roster, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '감사 참가자 1 참가자 상세' }).click();
      await page.getByRole('heading', { name: '신청 정보' }).waitFor();
      await page.screenshot({ path: path.join(out, 'participant-before-390.png') });
      assert.equal(await page.getByRole('button', { name: '신청 정보 수정' }).count(), 0);
      fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'captured', isolated: true }, null, 2), { mode: 0o600 });
      return;
    }
    const seen = { field: [], edit: [], cancel: [] };
    const modes = { field: 'lost', edit: 'pass', cancel: 'pass' };
    await page.route('**/api/events/*/commands', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const body = route.request().postDataJSON();
      const kind = body.command === 'field.save' && ['급식 선택', '추가 메모'].includes(body.payload.label) ? 'field'
        : body.command === 'participant.update' ? 'edit'
        : body.command === 'participant.bulk-cancel' && body.payload.status === 'CANCELLED' && Array.isArray(body.payload.ids) ? 'cancel' : null;
      if (!kind) return route.continue();
      seen[kind].push(body);
      if (modes[kind] === 'lost') { modes[kind] = 'denied'; const response = await route.fetch(); assert.ok(response.ok()); return route.abort('failed'); }
      if (modes[kind] === 'partial') { modes[kind] = 'pass'; const response = await route.fetch(); const body = await response.json(); delete body.cancellationReview; return route.fulfill({ response, json: body }); }
      if (modes[kind] === 'denied') { modes[kind] = 'pass'; return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"권한 확인"}' }); }
      return route.continue();
    });
    phase = 'create field, lost response and denial';
    await page.goto(settings, { waitUntil: 'networkidle' });
    // The 신청 항목 row of 접수 설정 links to the form editor; the link's words are its saved state (formSummary), so find it by its address.
    await page.locator('main a[href$="/form"]').first().click();
    // The registration screen's own switch also has a 신청 양식 segment, so wait for the address, not just the name.
    await page.waitForURL(/\/form$/);
    await page.getByRole('tab', { name: '신청 양식' }).or(page.getByRole('link', { name: '신청 양식', exact: true })).first().waitFor();
    assert.ok(new URL(page.url()).pathname.endsWith('/form'), 'the form editor is the 신청 양식 tab');
    await page.getByRole('button', { name: '항목 추가' }).click();
    await page.getByRole('button', { name: '항목 저장' }).click();
    await page.getByRole('alert').getByText('입력 내용을 확인해 주세요.').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'field-label');
    await page.getByLabel('항목 이름').fill('급식 선택');
    await page.getByLabel('하나 선택').check();
    await page.getByLabel('선택지 · 한 줄에 하나씩').fill('일반\n채식');
    await page.getByRole('button', { name: '항목 저장' }).click();
    let recovery = page.getByRole('region', { name: '신청 항목 처리 확인 필요' });
    await recovery.waitFor();
    await recovery.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await recovery.getByRole('alert').waitFor();
    assert.deepEqual(seen.field[0], seen.field[1]);
    assert.equal((await read()).fields.filter((field) => field.label === '급식 선택').length, 1);
    assert.ok(!(await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '')).includes('급식 선택'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(out, 'field-recovery-390.png'), fullPage: true });
    await page.addScriptTag({ content: axeSource });
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)), []);
    await recovery.getByRole('button', { name: '서버 처리 확인' }).click();
    await recovery.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: '급식 선택 수정' }).waitFor();
    await page.setViewportSize({ width: 1280, height: 900 });
    let workspace = await read(); const meal = workspace.fields.find((field) => field.label === '급식 선택');
    workspace.participants[0].answers[meal.id] = '채식'; workspace.participants[0].answers.retired = '기존 답변 보존'; await write(workspace);
    phase = 'protect existing answers and reorder';
    await page.getByRole('button', { name: '급식 선택 수정' }).click();
    await page.getByLabel('선택지 · 한 줄에 하나씩').fill('일반\n기타');
    await page.getByRole('button', { name: '항목 저장' }).click();
    await page.getByText('기존 답변에 사용된 선택지는 제거할 수 없습니다', { exact: false }).waitFor();
    assert.equal((await read()).participants[0].answers[meal.id], '채식');
    await page.getByRole('button', { name: '취소', exact: true }).click();
    await page.getByRole('button', { name: '작성 취소' }).click();
    phase = 'field result after reload keeps the draft locked';
    modes.field = 'lost';
    await page.getByRole('button', { name: '항목 추가' }).click();
    await page.getByLabel('항목 이름').fill('추가 메모');
    await page.getByRole('button', { name: '항목 저장' }).click();
    await page.getByRole('region', { name: '신청 항목 처리 확인 필요' }).waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    let shared = page.getByRole('region', { name: '처리 결과 확인' });
    await shared.waitFor();
    assert.equal(await page.getByRole('button', { name: '항목 추가' }).isDisabled(), true);
    const fieldPosts = seen.field.length;
    await shared.getByRole('button', { name: '서버 처리 확인' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === '항목 추가' && !button.disabled));
    assert.equal(seen.field.length, fieldPosts);
    assert.equal((await read()).fields.filter((field) => field.label === '추가 메모').length, 1);
    phase = 'field conflict shows the current version before retry';
    modes.field = 'pass';
    await page.getByRole('button', { name: '추가 메모 수정' }).click();
    await page.getByLabel('항목 이름').fill('내가 작성한 메모');
    const memo = (await read()).fields.find((field) => field.label === '추가 메모');
    const otherField = await run('field.save', { id: memo.id, label: '다른 운영자 메모', type: 'text', required: false });
    assert.equal(otherField.status, 200);
    await page.getByRole('button', { name: '항목 저장' }).click();
    const conflict = page.getByRole('region', { name: '신청 항목이 변경됐습니다' });
    await conflict.getByText('현재 서버 항목: 다른 운영자 메모', { exact: false }).waitFor();
    assert.equal(await page.getByLabel('항목 이름').inputValue(), '내가 작성한 메모');
    assert.equal(await page.getByRole('button', { name: '항목 저장' }).isDisabled(), true);
    await conflict.getByRole('button', { name: '최신 변경 확인' }).click();
    await page.getByLabel('항목 이름').fill('추가 메모');
    await page.getByRole('button', { name: '항목 저장' }).click();
    await page.getByRole('button', { name: '추가 메모 수정' }).waitFor();
    await page.getByRole('button', { name: '급식 선택 위로 이동' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.getAttribute('aria-label') === '급식 선택 위로 이동' && !button.disabled));
    phase = 'publish and public form';
    // W11: 참가 접수 has no publish button; its band links to 신청 양식 with the change count, and the publish (with its confirm) is made there.
    // v1.2: 참가자 양식 설정 holds 신청 양식 | 참가 접수 as one switch, so the way back to the intake screen is its 참가 접수 segment.
    await page.locator('[data-console-view-switch]').getByRole('link', { name: '참가 접수', exact: true }).first().click();
    const formLink = page.getByRole('link', { name: /^신청 양식 \d+개 항목 · 변경 \d+건 \(게시 전\) ›$/ });
    await formLink.waitFor();
    assert.equal(await page.getByRole('button', { name: /^(양식 게시|양식 게시·접수 열기|양식 다시 게시|변경 게시)$/ }).count(), 0, '참가 접수 has no form publish button');
    await formLink.click();
    await page.waitForURL(/\/form$/);
    await page.getByRole('button', { name: /^(양식 게시|양식 게시·접수 열기|양식 다시 게시|변경 게시)$/ }).click();
    const askPublish = page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
    await askPublish.waitFor({ timeout: 5000 });
    await askPublish.getByRole('button', { name: /^(양식 게시|양식 게시·접수 열기|양식 다시 게시|변경 게시)$/ }).click();
    await page.getByText('양식을 게시했습니다.', { exact: false }).first().waitFor();
    await page.getByRole('link', { name: '접수 설정 ›' }).click();
    await page.getByRole('link', { name: /^신청 양식 \d+개 항목 · 게시본과 같음 ›$/ }).waitFor();
    const guest = await browser.newContext(); const guestPage = await guest.newPage();
    await guestPage.goto(`${fixture.baseUrl}/event/${fixture.slug}/register`, { waitUntil: 'networkidle' });
    await guestPage.getByLabel('이름 (필수)').fill('양식 검증 신청자');
    await guestPage.getByLabel('연락처 (필수)').fill('01055556666');
    await guestPage.getByLabel('급식 선택 (선택)').selectOption('채식');
    await guestPage.getByLabel('추가 메모 (선택)').fill('신청 답변');
    await guestPage.getByLabel('정보 수집 안내에 동의합니다 (필수)').check();
    await guestPage.getByRole('button', { name: '신청하기' }).click();
    await guestPage.waitForURL(/\/ticket/);
    const registered = (await read()).participants.find((person) => person.name === '양식 검증 신청자');
    assert.equal(registered.answers[meal.id], '채식');
    await guest.close();
    phase = 'participant edit lost response, denial and status check';
    await page.goto(roster, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '감사 참가자 1 참가자 상세' }).click();
    await page.getByRole('button', { name: '신청 정보 수정' }).click();
    let editor = page.getByRole('dialog', { name: '참가자 정보 수정' });
    await editor.getByLabel('이름', { exact: true }).fill('');
    await editor.getByRole('button', { name: '저장', exact: true }).click();
    await editor.getByRole('alert').getByText('입력 내용을 확인해 주세요.').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'edit-name');
    await editor.getByLabel('이름', { exact: true }).fill('수정된 합성 참가자');
    await editor.getByLabel('급식 선택').selectOption('일반');
    modes.edit = 'lost';
    await editor.getByRole('button', { name: '저장', exact: true }).click();
    recovery = editor.getByRole('region', { name: '참가자 수정 처리 확인 필요' });
    await recovery.waitFor();
    await recovery.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await recovery.getByRole('alert').waitFor();
    assert.deepEqual(seen.edit[0], seen.edit[1]);
    const rawPointer = await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '');
    assert.ok(!rawPointer.includes('수정된 합성 참가자') && !rawPointer.includes('일반'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(out, 'participant-recovery-390.png') });
    await page.addScriptTag({ content: axeSource });
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)), []);
    await recovery.getByRole('button', { name: '서버 처리 확인' }).click();
    await editor.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === '신청 정보');
    workspace = await read(); let first = workspace.participants.find((person) => person.name === '수정된 합성 참가자');
    assert.equal(first.answers[meal.id], '일반'); assert.equal(first.answers.retired, '기존 답변 보존');
    phase = 'concurrent edit and explicit merge';
    await page.setViewportSize({ width: 1280, height: 900 });
    // Details are a modal sheet now (2026-11-20): it is still open after the editor closed.
    const detailSheet = page.getByRole('dialog', { name: '수정된 합성 참가자' });
    await detailSheet.waitFor();
    // V3.3 U4 (2026-12-02): the drawer shows the published answer as label and value, never an answer whose field
    // is no longer published (the stored 'retired' answer), and 「메시지 작성」 hands the person over with ?to=<id>.
    await detailSheet.getByRole('heading', { name: '신청 정보', exact: true }).waitFor();
    await detailSheet.getByText('급식 선택', { exact: true }).waitFor();
    await detailSheet.getByText('일반', { exact: true }).first().waitFor();
    assert.equal(await detailSheet.getByText('기존 답변 보존').count(), 0, 'an unpublished field answer stays stored but unseen');
    assert.match(await detailSheet.getByRole('link', { name: '메시지 작성' }).getAttribute('href'), new RegExp(`/messages/compose\\?to=${first.id}(&|$)`));
    assert.equal(await detailSheet.getByRole('group', { name: '출입과 티켓' }).count(), 1);
    await page.getByRole('button', { name: '신청 정보 수정' }).click();
    editor = page.getByRole('dialog', { name: '참가자 정보 수정' });
    await editor.getByLabel('소속', { exact: true }).fill('내 입력 회사');
    const other = await run('participant.update', { id: first.id, company: '다른 운영자 회사' }); assert.equal(other.status, 200, JSON.stringify(other.json));
    await editor.getByRole('button', { name: '저장', exact: true }).click();
    await editor.getByText('참가자 정보가 변경되었습니다', { exact: false }).waitFor();
    assert.equal(await editor.getByLabel('소속', { exact: true }).inputValue(), '내 입력 회사');
    await editor.getByRole('button', { name: '최신 정보와 비교' }).click();
    await editor.getByText('소속: 다른 운영자 회사').waitFor();
    await editor.getByRole('button', { name: '최신 기준으로 내 입력 유지' }).click();
    await editor.getByRole('button', { name: '입력 유지', exact: true }).click();
    await editor.getByRole('button', { name: '저장', exact: true }).click();
    await editor.waitFor({ state: 'detached' });
    first = (await read()).participants.find((person) => person.id === first.id); assert.equal(first.company, '내 입력 회사');
    phase = 'participant result after reload and failed roster refresh';
    // The details sheet from the previous phase is still open and modal (2026-11-20).
    if (await page.getByRole('dialog').count()) await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).click();
    await page.getByRole('button', { name: '감사 참가자 3 참가자 상세' }).click();
    await page.getByRole('button', { name: '신청 정보 수정' }).click();
    editor = page.getByRole('dialog', { name: '참가자 정보 수정' });
    await editor.getByLabel('소속', { exact: true }).fill('비공개 합성 소속');
    modes.edit = 'lost';
    await editor.getByRole('button', { name: '저장', exact: true }).click();
    await editor.getByRole('region', { name: '참가자 수정 처리 확인 필요' }).waitFor();
    assert.ok(!(await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '')).includes('비공개 합성 소속'));
    await page.reload({ waitUntil: 'networkidle' });
    shared = page.getByRole('region', { name: '처리 결과 확인' }); await shared.waitFor();
    await page.getByRole('button', { name: '감사 참가자 3 참가자 상세' }).click();
    assert.equal(await page.getByRole('button', { name: '신청 정보 수정' }).isDisabled(), true);
    // The details sheet is modal (2026-11-20): close it to reach the page-level recovery panel, reopen to check the action.
    const detail3Name = '감사 참가자 3 참가자 상세';
    const closeDetail3 = () => page.getByRole('dialog', { name: '감사 참가자 3' }).getByRole('button', { name: '닫기', exact: true }).click();
    await closeDetail3();
    let failRefresh = true;
    await page.route('**/api/events/*/bootstrap', async (route) => {
      if (failRefresh) { failRefresh = false; return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }); }
      return route.continue();
    });
    const editPosts = seen.edit.length;
    await shared.getByRole('button', { name: '서버 처리 확인' }).click();
    await page.getByText('최신 참가자 목록을 불러온 뒤 수정할 수 있습니다.', { exact: false }).waitFor();
    await page.getByRole('button', { name: detail3Name }).click();
    assert.equal(await page.getByRole('button', { name: '신청 정보 수정' }).isDisabled(), true);
    await closeDetail3();
    // The lock notice owns the refresh that releases editing (UX-CONTRACT: 이미 보이는 화면을 최신으로 맞추기 = 새로고침).
    await page.getByText('최신 참가자 목록을 불러온 뒤 수정할 수 있습니다.', { exact: false }).getByRole('button', { name: '새로고침', exact: true }).click();
    await page.getByRole('button', { name: detail3Name }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.getAttribute('aria-label') === '신청 정보 수정' && !button.disabled));
    assert.equal(seen.edit.length, editPosts);
    await page.unroute('**/api/events/*/bootstrap');
    phase = 'bulk cancellation is atomic and retry is idempotent';
    workspace = await read(); const second = workspace.participants.find((person) => person.name === '감사 참가자 2');
    workspace.participants.find((person) => person.id === first.id).company = '합성 취소 대상';
    workspace.participants.find((person) => person.id === second.id).company = '합성 취소 대상';
    workspace.participants.find((person) => person.id === second.id).inside = true;
    workspace.payments.push({ id: 'synthetic-paid-one', participantId: first.id, status: 'PAID', amount: 1000 }); await write(workspace);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('checkbox', { name: '감사 참가자 3 선택' }).check();
    await page.getByRole('searchbox', { name: '이름·소속·연락처 검색' }).fill('합성 취소 대상');
    await page.getByRole('checkbox', { name: '수정된 합성 참가자 선택' }).check();
    await page.getByRole('checkbox', { name: '감사 참가자 2 선택' }).check();
    await page.locator('#roster-selection-count').getByText('필터 밖 1명', { exact: false }).waitFor();
    await page.route('**/api/events/*/bootstrap', async (route) => {
      const response = await route.fetch(); const body = await response.json();
      delete body.state.workspaces[fixture.eventId].payments;
      await route.fulfill({ response, json: body });
    }, { times: 1 });
    // Reopened 2026-11-20: 필터 밖 선택이 있으면 버튼·링크의 보이는 꼬리말('· 현재 필터 N명', '· 전체 N명')이 접근 가능한 이름에 들어간다(WCAG 2.5.3). 같은 동작을 꼬리말을 허용하는 이름으로 찾는다.
    await page.getByRole('button', { name: /^신청 취소(?: · .+)?$/ }).click();
    const cancel = page.getByRole('dialog', { name: '선택한 신청 취소' });
    await cancel.getByText('최신 참가자와 결제 내역을 확인하지 못했습니다.', { exact: false }).waitFor();
    assert.equal(await cancel.getByRole('button', { name: '신청 취소', exact: true }).isDisabled(), true);
    await cancel.getByRole('button', { name: '대상 다시 확인' }).click();
    await cancel.getByText('입장 중인 참가자가 있습니다.', { exact: false }).waitFor();
    await cancel.getByText('환불 요청으로 바뀔 결제 1건 (1명)', { exact: false }).waitFor();
    assert.equal(await cancel.getByRole('button', { name: '신청 취소', exact: true }).isDisabled(), true);
    assert.equal(seen.cancel.length, 0);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
      await cancel.getByRole('button', { name: '최신 명단 확인' }).focus();
      assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), '최신 명단 확인');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      await page.screenshot({ path: path.join(out, `bulk-cancel-review-${width}.png`) });
    }
    workspace = await read(); assert.notEqual(workspace.participants.find((p) => p.id === first.id).status, 'CANCELLED');
    workspace.participants.find((person) => person.id === second.id).inside = false; await write(workspace);
    await cancel.getByRole('button', { name: '최신 명단 확인' }).click();
    await cancel.getByText('입장 중 → 입장 중 아님', { exact: false }).waitFor();
    await cancel.getByRole('button', { name: '최신 상태로 다시 검토' }).click();
    // A second operator changes both status and actual PAID records after review.
    workspace = await read();
    workspace.participants.find((person) => person.id === first.id).status = first.status === 'PENDING' ? 'APPROVED' : 'PENDING';
    workspace.payments.push({ id: 'synthetic-paid-two', participantId: second.id, status: 'PAID', amount: 1000 }); await write(workspace);
    await cancel.getByRole('button', { name: '신청 취소', exact: true }).click();
    await cancel.getByRole('heading', { name: '선택한 참가자 정보가 변경됐습니다' }).waitFor();
    workspace = await read(); assert.notEqual(workspace.participants.find((p) => p.id === first.id).status, 'CANCELLED');
    assert.deepEqual(workspace.payments.map((payment) => payment.status), ['PAID', 'PAID']);
    await cancel.getByRole('button', { name: '최신 명단 확인' }).click();
    await cancel.getByText('환불 요청 대상 0건 → 1건', { exact: false }).waitFor();
    await cancel.getByText('환불 요청으로 바뀔 결제 2건 (2명)', { exact: false }).waitFor();
    await cancel.getByRole('button', { name: '최신 상태로 다시 검토' }).click();
    modes.cancel = 'lost';
    await cancel.getByRole('button', { name: '신청 취소', exact: true }).click();
    recovery = cancel.getByRole('region', { name: '신청 취소 처리 확인 필요' }); await recovery.waitFor();
    await recovery.getByRole('button', { name: '같은 요청 다시 시도' }).click(); await recovery.getByRole('alert').waitFor();
    assert.deepEqual(seen.cancel[1], seen.cancel[2]);
    await recovery.getByRole('button', { name: '서버 처리 확인' }).click();
    await recovery.getByText('같은 요청을 다시 시도해 원래 대상의 처리 결과를 확인하세요.', { exact: false }).waitFor();
    await recovery.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    assert.deepEqual(seen.cancel[1], seen.cancel[3]);
    await cancel.waitFor({ state: 'detached' });
    workspace = await read();
    for (const personId of [first.id, second.id]) { const person = workspace.participants.find((p) => p.id === personId); assert.equal(person.status, 'CANCELLED'); assert.equal(person.revoked, true); }
    assert.deepEqual(workspace.payments.map((payment) => payment.status), ['REFUND_REQUESTED', 'REFUND_REQUESTED']);
    await page.getByRole('searchbox', { name: '이름·소속·연락처 검색' }).fill('');
    assert.equal(await page.getByRole('checkbox', { name: '감사 참가자 3 선택' }).isChecked(), true);
    await page.getByRole('checkbox', { name: '감사 참가자 3 선택' }).uncheck();
    phase = 'bulk cancellation receipt survives same-tab reload';
    await page.getByRole('checkbox', { name: '감사 참가자 3 선택' }).check();
    await page.getByRole('button', { name: '신청 취소', exact: true }).click();
    const secondCancel = page.getByRole('dialog', { name: '선택한 신청 취소' });
    await secondCancel.getByText('취소 대상 1명', { exact: false }).waitFor();
    modes.cancel = 'partial';
    await secondCancel.getByRole('button', { name: '신청 취소', exact: true }).click();
    await secondCancel.getByRole('region', { name: '신청 취소 처리 확인 필요' }).waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    shared = page.getByRole('region', { name: '처리 결과 확인' }); await shared.waitFor();
    await shared.getByText('신청 일괄 취소', { exact: false }).waitFor();
    await page.getByRole('checkbox', { name: '감사 참가자 4 선택' }).check();
    assert.equal(await page.getByRole('button', { name: '신청 취소', exact: true }).isDisabled(), true);
    const pendingCancelId = seen.cancel.at(-1).commandId, postsBeforeStatusCheck = seen.cancel.length;
    await page.evaluate(() => { window.__cancelReceiptApplied = 0; window.addEventListener('eventouch:operator-receipt-applied', () => { window.__cancelReceiptApplied += 1; }); });
    await shared.getByRole('button', { name: '서버 처리 확인' }).click();
    await shared.getByText('원래 명단의 상태를 직접 확인한 뒤', { exact: false }).waitFor();
    assert.equal(seen.cancel.length, postsBeforeStatusCheck);
    assert.equal(await page.evaluate(() => window.__cancelReceiptApplied), 0);
    assert.ok((await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '')).includes(pendingCancelId));
    assert.equal(await page.getByRole('button', { name: '신청 취소', exact: true }).isDisabled(), true);
    await shared.getByRole('button', { name: '목록에서 지우기' }).click();
    await page.getByRole('dialog', { name: '처리 결과 확인에서 지우기' }).getByRole('button', { name: '목록에서 지우기' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === '신청 취소' && !button.disabled));
    await page.getByRole('checkbox', { name: '감사 참가자 4 선택' }).uncheck();
    phase = 'bulk selection explains server limit';
    workspace = await read();
    const template = workspace.participants.find((person) => person.status !== 'CANCELLED');
    for (let index = 0; index < 1001; index += 1) workspace.participants.push({ ...template, id: `limit-${index}`, name: `합성 대량 참가자 ${index}`, phone: `0107${String(index).padStart(7, '0')}` });
    await write(workspace); await page.reload({ waitUntil: 'networkidle' });
    // The filter-wide scope is offered beside an existing selection, so select the page first.
    await page.getByRole('checkbox', { name: '이 페이지 전체 선택', exact: true }).check();
    await page.getByRole('button', { name: /필터 결과 전체 .*명 선택/ }).click();
    await page.getByText('한 번에 1,000명까지 취소할 수 있습니다.', { exact: false }).waitFor();
    assert.equal(await page.getByRole('button', { name: '신청 취소', exact: true }).isDisabled(), true);
    phase = 'staff cannot mutate fields';
    const denied = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, {
      cookie: fixture.staff.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command: 'field.save', payload: { id: 'staff-test', label: '권한 밖', type: 'text' } },
    });
    assert.equal(denied.status, 403);
    const staffContext = await browser.newContext(); await staffContext.addCookies([{ ...cookieForContext(fixture, 'staff'), url: fixture.baseUrl }]);
    const staffPage = await staffContext.newPage();
    await staffPage.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/form`, { waitUntil: 'networkidle' });
    await staffPage.getByText('신청 항목을 바꾸려면 참가자 쓰기 권한이 필요합니다.', { exact: false }).waitFor();
    assert.equal(await staffPage.getByRole('button', { name: '항목 추가' }).isDisabled(), true); await staffContext.close();
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', isolated: true, fieldLost403: true, existingAnswersPreserved: true,
      publicForm: true, participantLost403: true, fieldConflict: true, concurrentConflict: true, reloadStatusOnly: true, failedRefreshLocked: true,
      selectedCancelAtomic: true, cancelPresenceRecheck: true, cancelStatusAndPaymentConflict: true, cancelReviewWidths: [320, 390, 1280], cancelLost403: true, cancelLimitExplained: true, staffDenied: true }, null, 2), { mode: 0o600 });
    console.log('Intake and roster: protected fields, edits and atomic cancellation verified');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally { if (browser) await browser.close(); await fixture.close(); }
}
main().catch((error) => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });
