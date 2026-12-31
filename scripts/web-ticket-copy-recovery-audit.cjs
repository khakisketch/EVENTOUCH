'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { source: axeSource } = require('axe-core');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { openSheetManage, atStep, pressStep } = require('./ui-journey-helpers.cjs');
const { personButton } = require('./roster-filter-helpers.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const mode = process.argv[2] || 'direct';
  assert.ok(['direct', 'lost', 'storage', 'removed'].includes(mode));
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, `ticket-copy-recovery-${mode}`));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  const read = async () => (await f.harness.database.query('SELECT payload,revision FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0];
  try {
    const initial = await read(), person = initial.payload.participants.find(p => p.status === 'APPROVED');
    assert.ok(person);
    const maskedPhone = `010-****-${person.phone.slice(-4)}`;
    const initialTicketRevision = Number.isSafeInteger(person.ticketRevision) ? person.ticketRevision : 0;
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    // 복사가 막힌 브라우저: 클립보드도, 고른 글을 복사하는 예비 방식도 안 된다. `allowCopy`를 켜면 예비 방식만 된다.
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('clipboard denied'); } } });
      const copy = document.execCommand.bind(document);
      document.execCommand = (name, ...rest) => (window.allowCopy ? copy(name, ...rest) : false);
    });
    const page = await context.newPage(), attempts = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await page.route('**/api/events/*/commands', async route => {
      const body = route.request().postDataJSON();
      if (body.command !== 'ticket.reissue-reviewed') return route.continue();
      attempts.push(body);
      if (mode === 'lost' && attempts.length === 1) {
        assert.equal((await route.fetch()).status(), 200);
        return route.abort('failed');
      }
      return route.continue();
    });
    const openRecovery = async () => {
      const panel = page.getByRole('region', { name: '처리 결과 확인' });
      await panel.getByRole('button', { name: '서버 처리 확인', exact: true }).click();
      await panel.getByText(person.name, { exact: false }).waitFor();
      const targetCard = panel.getByText(person.name, { exact: false }).locator('xpath=..');
      const targetText = await targetCard.innerText();
      assert.ok(targetText.includes(person.company), 'verified receipt recovery keeps the company in its target card');
      assert.ok(targetText.includes(maskedPhone), 'verified receipt recovery keeps the masked contact in its target card');
      await panel.getByRole('button', { name: '발급된 링크 확인', exact: true }).click();
      const applied = await atStep(page, 'applied');
      const recoveryText = await applied.innerText();
      assert.equal(recoveryText.includes(person.company), false, 'receipt recovery does not add company details to its dialog by default');
      assert.equal(recoveryText.includes(maskedPhone), false, 'receipt recovery does not add contact details to its dialog by default');
      await applied.getByRole('button', { name: '링크 받기', exact: true }).click();
      return atStep(page, 'issued');
    };
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/participants`);
    if (mode === 'storage') await page.evaluate(() => {
      Storage.prototype.setItem = () => { throw new Error('storage denied'); };
      Storage.prototype.removeItem = () => { throw new Error('storage denied'); };
    });
    await personButton(page, person.name).click();
    await openSheetManage(page);
    await page.getByRole('button', { name: '티켓 재발급', exact: true }).click();
    let dialog = await atStep(page, 'confirm');
    const review = await dialog.innerText();
    assert.ok(review.includes(person.name), 'the review identifies the participant');
    assert.ok(review.includes(person.company), 'the review distinguishes the participant by company');
    assert.ok(review.includes(maskedPhone), 'the review distinguishes the participant by masked contact');
    assert.equal(review.includes(person.phone), false, 'the review never shows the full contact number');
    assert.match(review, /지금 티켓의 링크와 QR은 쓸 수 없게 됩니다/, 'the review says what stops working');
    // 창이 열리면 초점은 질문에 있다: 무심코 누른 Enter가 티켓을 새로 발급하지 않는다.
    await page.waitForFunction(() => /^H[1-6]$/.test(document.activeElement?.tagName ?? '') && document.activeElement.closest('[data-step-dialog]'));
    await page.keyboard.press('Enter');
    assert.equal(attempts.length, 0, 'activating the focused question never reissues a ticket');
    await pressStep(page, 'confirm', '새 티켓 발급');
    if (mode === 'lost') {
      await atStep(page, 'pending');
      await page.reload();
      dialog = await openRecovery();
    } else dialog = await atStep(page, 'issued');
    const issued = await read();
    const token = issued.payload.participants.find(p => p.id === person.id).ticket;
    assert.equal(issued.payload.participants.find(p => p.id === person.id).ticketRevision, initialTicketRevision + 1);
    await page.screenshot({ path: path.join(out, 'issued-before-reload.png'), fullPage: true });
    /** 링크를 복사하지 않고 닫으려 하면 다시 볼 수 없다고 먼저 묻는다. 답을 주지 않으면 창은 그대로다. */
    const askedBeforeClosing = async () => {
      await dialog.getByRole('button', { name: '닫기', exact: true }).first().click();
      const quit = page.locator('[data-step-dialog][data-small="quit"]').or(page.getByRole('alertdialog')).last();
      await quit.getByText(/닫으면 이 링크와 QR을 다시 볼 수 없습니다/).waitFor();
      return quit;
    };
    if (mode === 'removed') {
      const other = await context.newPage();
      await other.goto(`${f.baseUrl}/console/events/${f.eventId}/participants`);
      await other.getByRole('region', { name: '처리 결과 확인' }).getByRole('button', { name: '목록에서 지우기' }).click();
      const removal = other.getByRole('alertdialog', { name: '확인할 목록에서 지울까요?' });
      await removal.getByRole('button', { name: '지우기', exact: true }).click();
      await askedBeforeClosing();
      return;
    }
    if (mode === 'storage') {
      await askedBeforeClosing();
      assert.equal((await read()).payload.participants.find(p => p.id === person.id).ticketRevision, initialTicketRevision + 1);
      return;
    }
    const storage = async () => page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    assert.equal((await storage()).includes(attempts[0].commandId), true, 'keep the original receipt until the operator finishes with the link');
    assert.equal((await storage()).includes(token), false, 'never persist bearer ticket');
    assert.equal((await storage()).includes(person.name), false, 'never persist participant name');
    await page.reload();
    dialog = await openRecovery();
    // 링크를 받아 두지 못한 채 화면이 다시 열려도 같은 요청으로 또 받을 수 있다.
    await page.reload();
    dialog = await openRecovery();
    assert.deepEqual(attempts[attempts.length - 1], attempts[0], 'a repeated recovery uses the exact original request');
    assert.equal((await read()).revision, issued.revision, 'recovery does not issue a second ticket');
    await dialog.getByRole('button', { name: '링크 복사', exact: true }).click();
    await dialog.getByText(/복사하지 못했습니다. 주소를 직접 골라 복사해 주세요/).waitFor();
    assert.ok((await dialog.innerText()).includes(encodeURIComponent(token)), 'the whole address stays on screen to copy by hand');
    await page.screenshot({ path: path.join(out, 'manual-copy-1280.png'), fullPage: true });
    await page.setViewportSize({ width: 320, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: path.join(out, 'manual-copy-320.png'), fullPage: true });
    await page.addScriptTag({ content: axeSource });
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact))), []);
    const quit = await askedBeforeClosing();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact))), []);
    assert.equal((await storage()).includes(attempts[0].commandId), true, 'the question does not clear the recoverable request');
    await page.screenshot({ path: path.join(out, 'finish-confirmation-320.png'), fullPage: true });
    await quit.getByRole('button', { name: '돌아가기', exact: true }).click();
    assert.equal((await storage()).includes(attempts[0].commandId), true, 'going back preserves recovery');
    // 복사가 되면 더 묻지 않고 닫고, 그때 확인할 일도 사라진다.
    await page.evaluate(() => { window.allowCopy = true; });
    await dialog.getByRole('button', { name: '링크 복사', exact: true }).click();
    await dialog.getByRole('button', { name: '복사했습니다', exact: true }).waitFor();
    await dialog.getByRole('button', { name: '닫기', exact: true }).first().click();
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    assert.equal((await storage()).includes(attempts[0].commandId), false, 'explicit completion clears the receipt');
    await page.reload();
    assert.equal(await page.getByRole('region', { name: '처리 결과 확인' }).count(), 0);
    await personButton(page, person.name).click();
    await openSheetManage(page);
    assert.equal(await page.getByRole('button', { name: '티켓 재발급', exact: true }).isEnabled(), true, 'completion releases the ticket workflow');
    assert.deepEqual(errors, []);
    console.log(`ticket copy recovery ${mode}: passed`);
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
