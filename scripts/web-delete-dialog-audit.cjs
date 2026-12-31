'use strict';

// Owner decision 2026-12-17 (docs/design-decisions.md DC1): every delete in the
// console confirms in a modal dialog, not in a strip under the form. This walks
// the notice, program, desk (LIVE board card), quiz, timetable image, form field,
// client file and event deletes at desktop and 390px: the alertdialog is titled, fits
// the viewport, keeps the 44px targets, starts on the safe choice, Escape and a backdrop
// click cancel and return focus, and the confirming delete really removes the record.
// One stale delete shows its error on the page after the dialog closed. Fixture data only.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { contentEditor } = require('./ui-journey-helpers.cjs');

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
    await run('event.features', { features: ['quiz'] });
    const desk = (await run('desk.save', { name: '삭제 확인 데스크', action: 'IN', mode: 'desk', open: false })).desk;
    await run('module.save', { type: 'quiz', title: '삭제 확인 퀴즈 1', answer: '정답' });
    await run('module.save', { type: 'quiz', title: '삭제 확인 퀴즈 2', answer: '정답' });
    const db = f.harness.database;
    const formVersion = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.formVersion;
    await run('field.save', { id: 'field-delete-check', label: '삭제 확인 항목', type: 'text', expectedFormVersion: await formVersion() });
    const png = require('../tests/helpers/floorplan-image.cjs').floorplanPng(640, 400);
    const upload = await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/files?name=timetable.png&commandId=${crypto.randomUUID()}`, {
      method: 'POST', headers: { cookie: f.manager.cookie, 'content-type': 'image/png' }, body: png,
    });
    assert.equal(upload.status, 201, `timetable upload ${upload.status}`);
    await run('timetable.save', { timetable: { image: { fileId: (await upload.json()).file.fileId }, alt: '삭제 확인 시간표' }, expected: { fileId: '', alt: '' } });
    const clientResponse = await f.helpers.requestJson(f.harness.baseUrl, '/api/clients', {
      method: 'POST', cookie: ownerCookie, body: { commandId: crypto.randomUUID(), name: '삭제 확인 고객사', contact: '담당자' },
    });
    assert.ok(clientResponse.status >= 200 && clientResponse.status < 300, JSON.stringify(clientResponse));
    browser = await launchBrowser();
    const context = await browser.newContext();
    await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(ownerCookie.slice('etko_session='.length)), url: f.baseUrl }]);
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    const editorForm = () => contentEditor(page);
    const active = () => page.evaluate(() => document.activeElement?.textContent?.trim());

    // One shared check for the dialog shape; each flow then cancels with Escape and finally confirms.
    async function checkDialog(width, label, opener, expectedText, shotName, title = '삭제 확인') {
      await opener.focus();
      await opener.click();
      const dialog = page.getByRole('alertdialog', { name: title, exact: true });
      await dialog.waitFor();
      await page.waitForTimeout(500); // let the open animation settle before measuring
      assert.match(await dialog.innerText(), expectedText, `${label}/${width}: summary copy`);
      assert.equal(await dialog.getAttribute('aria-modal'), 'true', `${label}/${width}: modal`);
      const describedBy = await dialog.getAttribute('aria-describedby');
      assert.ok(describedBy && (await page.locator(`[id="${describedBy}"]`).innerText()).length > 10, `${label}/${width}: summary is the dialog description`);
      const box = await dialog.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 0.5, `${label}/${width}: dialog fits the viewport ${JSON.stringify(box)}`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}/${width}: no horizontal overflow`);
      const buttons = await dialog.getByRole('button').evaluateAll(els => els.map(el => ({ name: el.textContent.trim(), h: el.getBoundingClientRect().height, w: el.getBoundingClientRect().width })));
      assert.ok(buttons.length >= 2 && buttons.every(b => b.h >= 43.9 && b.w >= 44), `${label}/${width}: targets >= 44px ${JSON.stringify(buttons)}`);
      assert.equal(await active(), '취소', `${label}/${width}: focus starts on the safe choice`);
      assert.equal(await dialog.getByRole('button').first().innerText(), '취소', `${label}/${width}: the way out comes first`);
      assert.equal(await dialog.locator('[role="group"][aria-label="실행 확인"]').count(), 0, `${label}/${width}: not the inline strip`);
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(out, `${shotName}-${width}.png`) });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await active(), await opener.evaluate(el => el.textContent.trim()), `${label}/${width}: focus returns to the delete button`);
      // Backdrop click cancels too, and focus returns the same way.
      await opener.click();
      await dialog.waitFor();
      await page.mouse.click(2, 2);
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await active(), await opener.evaluate(el => el.textContent.trim()), `${label}/${width}: focus returns after a backdrop click`);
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
      await checkDialog(width, 'notice', noticeForm.getByRole('button', { name: '삭제', exact: true }), /공지를 삭제할까요\?/, 'notice-delete', '삭제하기');

      // Program delete.
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/content#content-program`, { waitUntil: 'networkidle' });
      await page.locator('li').filter({ hasText: '삭제 확인 일정' }).first().getByRole('button').first().click();
      const programForm = editorForm();
      await programForm.waitFor();
      await checkDialog(width, 'program', programForm.getByRole('button', { name: '삭제', exact: true }), /일정을 삭제할까요\?/, 'program-delete', '삭제하기');

      // Desk delete from a LIVE board card: the setup fold is closed, the dialog must still be visible and focusable.
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/operations?setup=1`, { waitUntil: 'networkidle' });
      await page.screenshot({ path: path.join(out, `desk-board-${width}.png`) });
      await page.getByRole('button', { name: /삭제 확인 데스크/ }).first().waitFor({ timeout: 15000 }).catch(async (error) => { throw new Error(`desk card not found; page text: ${(await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 600)} :: ${error.message}`); });
      assert.ok(await page.locator('details:not([open])').count() > 0, `desk/${width}: the setup fold is closed on a live event`);
      await page.getByRole('button', { name: /삭제 확인 데스크/ }).first().click();
      const detail = page.getByRole('dialog').filter({ hasText: '삭제 확인 데스크' }).first();
      await detail.waitFor();
      await detail.getByRole('button', { name: '삭제', exact: true }).click();
      const deskDialog = page.getByRole('alertdialog', { name: '삭제 확인', exact: true });
      await deskDialog.waitFor();
      assert.ok(await deskDialog.isVisible() && (await deskDialog.boundingBox()).height > 50, `desk/${width}: dialog is visible on the live board`);
      assert.match(await deskDialog.innerText(), /삭제 확인 데스크를 삭제할까요\?/, `desk/${width}: summary copy`);
      const deskBox = await deskDialog.boundingBox();
      assert.ok(deskBox && deskBox.x >= 0 && deskBox.x + deskBox.width <= width + 0.5, `desk/${width}: dialog fits`);
      assert.equal(await active(), '취소', `desk/${width}: safe choice first`);
      await page.keyboard.press('Tab');
      assert.equal(await active(), '삭제', `desk/${width}: Tab reaches the next control inside the dialog`);
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(out, `desk-delete-${width}.png`) });
      await page.keyboard.press('Escape');
      await deskDialog.waitFor({ state: 'hidden' });
      assert.ok(await page.getByRole('button', { name: /삭제 확인 데스크/ }).first().isVisible(), `desk/${width}: desk stays after cancel`);
      assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden', `desk/${width}: page scroll is unlocked after cancel`);

      // Quiz: select a question, then the bulk delete confirm.
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/programs`, { waitUntil: 'networkidle' });
      await page.getByText('문항 순서·선택 삭제').first().click();
      await page.locator('label').filter({ hasText: '삭제 확인 퀴즈 1' }).locator('input[type="checkbox"]').check();
      await checkDialog(width, 'quiz', page.getByRole('button', { name: '선택 삭제', exact: true }), /선택한 문항 1개를 삭제할까요\?/, 'quiz-delete');

      // Timetable image (일정 tab).
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/content#content-program`, { waitUntil: 'networkidle' });
      await checkDialog(width, 'timetable', page.getByRole('button', { name: '이미지 제거', exact: true }), /타임테이블 이미지를 제거할까요\?/, 'timetable-remove', '제거 확인');

      // Form field.
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/form`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /삭제 확인 항목/ }).first().click();
      await checkDialog(width, 'field', page.getByRole('button', { name: '이 항목 제외', exact: true }), /초안에서 제외할까요\?/, 'field-remove', '제외 확인');
    }

    // Confirm for real (desktop): notice, a stale desk delete (error stays on the page), the desk, quiz, timetable,
    // form field and the client file in its drawer. Program and event are confirmed for real below / are covered by the
    // dialog checks above (program) and the final event delete.
    await page.setViewportSize({ width: 1280, height: 900 });
    const alertDialog = (name = '삭제 확인') => page.getByRole('alertdialog', { name, exact: true });
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/content`, { waitUntil: 'networkidle' });
    await page.locator('li').filter({ hasText: '삭제 확인 공지' }).first().getByRole('button').first().click();
    await editorForm().getByRole('button', { name: '삭제', exact: true }).click();
    await alertDialog('삭제하기').getByRole('button', { name: '삭제하기', exact: true }).click();
    await page.getByText('공지를 삭제했습니다.').first().waitFor();
    await alertDialog('삭제하기').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => ![...document.querySelectorAll('#content-panel li')].some(li => li.textContent.includes('삭제 확인 공지')), null, { timeout: 15000 });

    // Program: confirm for real.
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/content#content-program`, { waitUntil: 'networkidle' });
    await page.locator('li').filter({ hasText: '삭제 확인 일정' }).first().getByRole('button').first().click();
    await editorForm().getByRole('button', { name: '삭제', exact: true }).click();
    await alertDialog('삭제하기').getByRole('button', { name: '삭제하기', exact: true }).click();
    await page.getByText('일정을 삭제했습니다.').first().waitFor();

    // Desk: a stale delete closes the dialog and the error shows on the page; the retry deletes.
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/operations?setup=1`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /삭제 확인 데스크/ }).first().click();
    await page.getByRole('dialog').filter({ hasText: '삭제 확인 데스크' }).first().getByRole('button', { name: '삭제', exact: true }).click();
    await alertDialog().waitFor();
    await run('desk.save', { id: desk.id, name: '삭제 확인 데스크', action: 'IN', mode: 'desk', open: true });
    await alertDialog().getByRole('button', { name: '삭제', exact: true }).click();
    await alertDialog().waitFor({ state: 'hidden' });
    const failure = page.locator('[role="alert"]').filter({ hasText: /\S/ }).first();
    await failure.waitFor();
    console.log('[delete-dialog] stale desk delete error on the page:', (await failure.innerText()).replace(/\s+/g, ' ').slice(0, 120));
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/operations?setup=1`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /삭제 확인 데스크/ }).first().click();
    await page.getByRole('dialog').filter({ hasText: '삭제 확인 데스크' }).first().getByRole('button', { name: '삭제', exact: true }).click();
    await alertDialog().getByRole('button', { name: '삭제', exact: true }).click();
    await page.getByText('삭제 확인 데스크를 삭제했습니다.').first().waitFor();

    // Quiz.
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/programs`, { waitUntil: 'networkidle' });
    await page.getByText('문항 순서·선택 삭제').first().click();
    await page.locator('label').filter({ hasText: '삭제 확인 퀴즈 1' }).locator('input[type="checkbox"]').check();
    await page.getByRole('button', { name: '선택 삭제', exact: true }).click();
    await alertDialog().getByRole('button', { name: '1개 삭제', exact: true }).click();
    await page.getByText('선택한 문항을 삭제했습니다.').first().waitFor();

    // Timetable image.
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/content#content-program`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '이미지 제거', exact: true }).click();
    await alertDialog('제거 확인').getByRole('button', { name: '제거하기', exact: true }).click();
    await page.getByRole('button', { name: '이미지 제거', exact: true }).waitFor({ state: 'detached' });

    // Form field.
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/form`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /삭제 확인 항목/ }).first().click();
    await page.getByRole('button', { name: '이 항목 제외', exact: true }).click();
    await alertDialog('제외 확인').getByRole('button', { name: '항목 제외', exact: true }).click();
    await alertDialog('제외 확인').waitFor({ state: 'hidden' });

    // Client file inside its drawer: cancel returns to 제거; confirm closes both and focus lands on a live control, not <body>.
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(`${f.baseUrl}/console/clients`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /삭제 확인 고객사/ }).first().click();
      const logoGroup = page.getByRole('group', { name: '삭제 확인 고객사 로고 관리' });
      if (width === 1280 || await logoGroup.getByRole('button', { name: '제거', exact: true }).count() === 0) {
        await page.locator('input[type="file"][accept^="image"]').first().setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png });
        // The upload closes the drawer (the result shows on the page); reopen until the stored logo shows 제거.
        for (let attempt = 0; attempt < 15; attempt += 1) {
          await page.waitForTimeout(1000);
          await page.getByRole('button', { name: /삭제 확인 고객사/ }).first().click();
          if (await logoGroup.getByRole('button', { name: '제거', exact: true }).count()) break;
          await page.keyboard.press('Escape');
        }
        await logoGroup.getByRole('button', { name: '제거', exact: true }).waitFor({ timeout: 5000 });
      }
      await checkDialog(width, 'client-file', logoGroup.getByRole('button', { name: '제거', exact: true }), /제거할까요\?/, 'client-file-remove', '제거 확인');
      if (width === 1280) {
        await logoGroup.getByRole('button', { name: '제거', exact: true }).click();
        // The drawer and its confirm close in one commit: record where focus goes the moment they leave. The list
        // behind may re-render afterwards (that is the page's own reload), so the check is on the restore itself.
        await page.evaluate(() => {
          window.__focusLog = [];
          document.addEventListener('focusin', (event) => window.__focusLog.push(event.target.tagName + ':' + (event.target.textContent || '').trim().slice(0, 20)));
        });
        await alertDialog('제거 확인').getByRole('button', { name: '제거한다', exact: true }).click();
        await alertDialog('제거 확인').waitFor({ state: 'hidden' });
        const log = await page.evaluate(() => window.__focusLog);
        assert.ok(log.length > 0 && !log[log.length - 1].startsWith('BODY'), `client-file: focus is restored to a control after confirming ${JSON.stringify(log)}`);
      }
    }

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
    await page.getByRole('alertdialog', { name: '삭제 확인', exact: true }).getByRole('button', { name: '영구 삭제', exact: true }).click();
    await page.waitForURL(/\/console\/?$/);

    assert.deepEqual(errors, []);
    console.log('[delete-dialog] notice, program, desk and event deletes confirm in a dialog');
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
