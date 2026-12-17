'use strict';

// Owner decision 2026-12-17 (docs/design-decisions.md DC1): every delete in the
// console confirms in a modal dialog, not in a strip under the form. This walks
// the notice, program, desk and event deletes at desktop and 390px: the dialog
// is titled, fits the viewport, keeps the 44px targets, starts on the safe
// choice, Escape cancels and returns focus to the delete button, and the
// confirming delete really removes the record. Fixture data only.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

const out = (process.env.CAPTURE_DIR || '').trim() || defaultCaptureDir(`delete-dialog-${runStamp()}`);

async function main() {
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const errors = [];
  const run = async (command, payload) => {
    const r = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload },
    });
    assert.ok(r.status >= 200 && r.status < 300, JSON.stringify(r));
    return r.json;
  };
  try {
    const ownerCookie = await f.helpers.sessionCookie(f.harness, `audit-owner-${f.suffix}`);
    await run('notice.save', { title: '삭제 확인 공지', body: '삭제 대화상자 감사용 공지입니다.', published: true });
    await run('program.save', { title: '삭제 확인 일정', date: '2027-01-16', start: '10:00', end: '11:00', place: '본관', description: '삭제 대화상자 감사용 일정입니다.', published: true });
    await run('desk.save', { name: '삭제 확인 데스크', action: 'IN', mode: 'desk', open: false });
    browser = await launchBrowser();
    const context = await browser.newContext();
    await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(ownerCookie.slice('etko_session='.length)), url: f.baseUrl }]);
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    const editorForm = () => page.locator('#content-panel form').filter({ has: page.getByRole('button', { name: '삭제', exact: true }) });
    const active = () => page.evaluate(() => document.activeElement?.textContent?.trim());

    // One shared check for the dialog shape; each flow then cancels with Escape and finally confirms.
    async function checkDialog(width, label, opener, expectedText, shotName) {
      await opener.focus();
      await opener.click();
      const dialog = page.getByRole('dialog', { name: '삭제 확인', exact: true });
      await dialog.waitFor();
      assert.match(await dialog.innerText(), expectedText, `${label}/${width}: summary copy`);
      assert.equal(await dialog.getAttribute('aria-modal'), 'true', `${label}/${width}: modal`);
      const describedBy = await dialog.getAttribute('aria-describedby');
      assert.ok(describedBy && (await page.locator(`[id="${describedBy}"]`).innerText()).length > 10, `${label}/${width}: summary is the dialog description`);
      const box = await dialog.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 0.5, `${label}/${width}: dialog fits the viewport ${JSON.stringify(box)}`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}/${width}: no horizontal overflow`);
      const buttons = await dialog.getByRole('button').evaluateAll(els => els.map(el => ({ name: el.textContent.trim(), h: el.getBoundingClientRect().height, w: el.getBoundingClientRect().width })));
      assert.ok(buttons.length >= 2 && buttons.every(b => b.h >= 43.5 && b.w >= 44), `${label}/${width}: targets >= 44px ${JSON.stringify(buttons)}`);
      assert.equal(await active(), '취소', `${label}/${width}: focus starts on the safe choice`);
      assert.equal(await dialog.locator('[role="group"][aria-label="실행 확인"]').count(), 0, `${label}/${width}: not the inline strip`);
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(out, `${shotName}-${width}.png`) });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await active(), await opener.evaluate(el => el.textContent.trim()), `${label}/${width}: focus returns to the delete button`);
      // Backdrop click cancels too.
      await opener.click();
      await dialog.waitFor();
      await page.mouse.click(2, 2);
      await dialog.waitFor({ state: 'hidden' });
      return dialog;
    }

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });

      // Notice delete: Escape cancels, the notice stays.
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/content`, { waitUntil: 'networkidle' });
      await page.locator('#content-panel').waitFor();
      await page.locator('li').filter({ hasText: '삭제 확인 공지' }).first().getByRole('button').first().click();
      const noticeForm = editorForm();
      await noticeForm.waitFor();
      await checkDialog(width, 'notice', noticeForm.getByRole('button', { name: '삭제', exact: true }), /공지를 삭제할까요\?/, 'notice-delete');

      // Program delete.
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/content#content-program`, { waitUntil: 'networkidle' });
      await page.locator('li').filter({ hasText: '삭제 확인 일정' }).first().getByRole('button').first().click();
      const programForm = editorForm();
      await programForm.waitFor();
      await checkDialog(width, 'program', programForm.getByRole('button', { name: '삭제', exact: true }), /일정을 삭제할까요\?/, 'program-delete');

      // Desk delete from the desk detail.
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/operations#ops-desks`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /삭제 확인 데스크/ }).first().click();
      const detail = page.getByRole('dialog').filter({ hasText: '삭제 확인 데스크' }).first();
      await detail.waitFor();
      await detail.getByRole('button', { name: '삭제', exact: true }).click();
      const deskDialog = page.getByRole('dialog', { name: '삭제 확인', exact: true });
      await deskDialog.waitFor();
      assert.match(await deskDialog.innerText(), /삭제 확인 데스크를 삭제할까요\?/, `desk/${width}: summary copy`);
      const deskBox = await deskDialog.boundingBox();
      assert.ok(deskBox && deskBox.x >= 0 && deskBox.x + deskBox.width <= width + 0.5, `desk/${width}: dialog fits`);
      assert.equal(await active(), '취소', `desk/${width}: safe choice first`);
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(out, `desk-delete-${width}.png`) });
      await page.keyboard.press('Escape');
      await deskDialog.waitFor({ state: 'hidden' });
      assert.ok(await page.getByRole('button', { name: /삭제 확인 데스크/ }).first().isVisible(), `desk/${width}: desk stays after cancel`);
    }

    // Confirm for real once each (desktop) so the delete itself still works through the dialog.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/content`, { waitUntil: 'networkidle' });
    await page.locator('li').filter({ hasText: '삭제 확인 공지' }).first().getByRole('button').first().click();
    await editorForm().getByRole('button', { name: '삭제', exact: true }).click();
    await page.getByRole('dialog', { name: '삭제 확인', exact: true }).getByRole('button', { name: '삭제하기', exact: true }).click();
    await page.getByText('공지를 삭제했습니다.').first().waitFor();
    await page.getByRole('dialog', { name: '삭제 확인', exact: true }).waitFor({ state: 'hidden' });
    await page.waitForFunction(() => ![...document.querySelectorAll('#content-panel li')].some(li => li.textContent.includes('삭제 확인 공지')), null, { timeout: 15000 });

    // Event delete: the typed-name gate stays on the page, the final confirm is a dialog; Escape keeps the event.
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/settings`, { waitUntil: 'networkidle' });
      await page.locator('[data-event-delete]').scrollIntoViewIfNeeded();
      await page.getByRole('button', { name: '행사 삭제하기', exact: true }).click();
      const eventName = await page.locator('label[for="event-delete-name"]').innerText();
      const typed = eventName.match(/「(.+)」/)[1];
      await page.locator('#event-delete-name').fill(typed);
      const opener = page.getByRole('button', { name: '행사 삭제', exact: true });
      await checkDialog(width, 'event', opener, /행사를 지웁니다/, 'event-delete');
      assert.equal(await page.locator('#event-delete-name').inputValue(), typed, `event/${width}: typed name survives cancel`);
    }
    await page.getByRole('button', { name: '행사 삭제', exact: true }).click();
    await page.getByRole('dialog', { name: '삭제 확인', exact: true }).getByRole('button', { name: '영구 삭제', exact: true }).click();
    await page.waitForURL(/\/console\/?$/);

    assert.deepEqual(errors, []);
    console.log('[delete-dialog] notice, program, desk and event deletes confirm in a dialog');
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
