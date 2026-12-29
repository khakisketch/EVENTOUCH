'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { setMessageTitle, messageStep, chooseScheduleDate, openCampaignDetail } = require('./ui-journey-helpers.cjs');
const axeSource = require('axe-core').source;
let stage = 'setup';
(async () => {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a new private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-ticket-availability');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  try {
    const row = await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId]);
    const ws = row.rows[0].payload;
    ws.participants[0].ticketExpiresAt = '2020-01-01T00:00:00.000Z';
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(ws)]);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(); page.setDefaultTimeout(12000);
    let creates = 0;
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/commands')) { try { if (['message.create', 'message.create-reviewed', 'message.create-charset-reviewed'].includes(request.postDataJSON().command)) creates++; } catch {} } });
    stage = 'compose';
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/messages?to=${encodeURIComponent(ws.participants[0].id)}`, { waitUntil: 'networkidle' });
    await messageStep(page, 2);
    await page.locator('#campaign-body').fill('입장 안내 {{티켓링크}}');
    await setMessageTitle(page, '합성 티켓 안내');
    // 2026-12-23 (owner 시안): 연습 칸은 보내기 전 확인 팝업에 있고, 예약 시각이 있어야 끌 수 있다.
    // V3.3 결정 2: without a connection a real send is a reservation (an immediate real send is not offered), so the real path is a future reservation.
    await (await chooseScheduleDate(page)).fill('2099-01-16T10:00');
    // Reopened 2026-11-23: the review zone is always on screen; the checklist link only moves there.
    await messageStep(page, 3);
    await page.getByRole('heading', { name: '보내기 전 요약' }).waitFor();
    if (process.argv.includes('--before')) {
      assert.equal(await page.getByText(/티켓을 확인해야 하는 사람/).count(), 0);
      await page.locator('#campaign-review-heading').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(out, 'before-390.png') });
      fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ before: true, expiredTicketWarning: false }, null, 2), { mode: 0o600 });
      return;
    }
    stage = 'blocked review';
    const warning = page.getByText(/티켓을 확인해야 하는 사람 1명/);
    await warning.waitFor();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await warning.scrollIntoViewIfNeeded();
      await page.addScriptTag({ content: axeSource });
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await page.screenshot({ path: path.join(out, `ticket-review-${width}.png`) });
    }
    await page.locator('#campaign-submit').click();
    const confirmDialog = page.getByRole('dialog');
    await confirmDialog.getByText(/티켓을 사용할 수 없거나 상태를 확인할 수 없는 사람이 1명/).waitFor();
    // Turning the practice choice off asks for a real send: the popup closes and the composer names the reason.
    await confirmDialog.locator('#campaign-simulate').click();
    await confirmDialog.waitFor({ state: 'hidden' });
    const refused = page.getByRole('alert').filter({ hasText: '티켓을 쓸 수 없거나' }).first();
    await refused.waitFor();
    await page.locator('#campaign-submit').click();
    await refused.waitFor();
    assert.equal(await confirmDialog.count(), 0, 'a real send with an unusable ticket never reaches the confirmation');
    assert.equal(creates, 0);
    assert.equal(await page.locator('#campaign-body').inputValue(), '입장 안내 {{티켓링크}}');
    assert.equal(await warning.locator('a').getAttribute('href'), `/console/events/${encodeURIComponent(f.eventId)}/participants?ticket=review`);
    await page.locator('#campaign-submit').focus();
    assert.equal(await page.locator('#campaign-submit').evaluate(node => node === document.activeElement), true);
    stage = 'manual provider review';
    const current = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const id = `synthetic-provider-${crypto.randomUUID()}`, submissionId = `submission-${crypto.randomUUID()}`;
    current.messages.unshift({ id, title: '합성 접수 미확인', body: '합성 안내', channel: 'SMS', recipientIds: [ws.participants[0].id],
      status: 'SENDING', genericTransport: true, genericAttemptActive: false, genericSubmissionUnconfirmed: true, deliveryUnconfirmed: true,
      providerSubmission: { id: submissionId, kind: 'HTTP' }, recipientSnapshot: [{ id: ws.participants[0].id, name: ws.participants[0].name, phone: ws.participants[0].phone }],
      deliveries: [{ participantId: ws.participants[0].id, name: ws.participants[0].name, status: 'SENDING', at: new Date().toISOString() }], at: new Date().toISOString() });
    const partialId = `synthetic-partial-${crypto.randomUUID()}`;
    current.messages.unshift({ id: partialId, title: '합성 부분 접수', body: '합성 안내', channel: 'SMS', recipientIds: [ws.participants[0].id, ws.participants[1].id],
      status: 'ACCEPTED', genericTransport: true, genericAttemptActive: false, genericSubmissionUnconfirmed: false, deliveryUnconfirmed: true,
      acceptedCount: 1, deliveries: [{ participantId: ws.participants[0].id, name: ws.participants[0].name, status: 'ACCEPTED', at: new Date().toISOString() },
        { participantId: ws.participants[1].id, name: ws.participants[1].name, status: 'FAILED', at: new Date().toISOString() }], at: new Date().toISOString() });
    const legacyId = `synthetic-legacy-${crypto.randomUUID()}`;
    current.messages.unshift({ id: legacyId, title: '합성 이전 부분 발송', body: '합성 안내', channel: 'SMS', recipientIds: [ws.participants[0].id, ws.participants[1].id],
      status: 'PARTIAL', deliveries: [{ participantId: ws.participants[0].id, name: ws.participants[0].name, status: 'SENT', at: new Date().toISOString() },
        { participantId: ws.participants[1].id, name: ws.participants[1].name, status: 'FAILED', at: new Date().toISOString() }], at: new Date().toISOString() });
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(current)]);
    const historyPage = await context.newPage(); historyPage.setDefaultTimeout(12000);
    let checks = 0, lost = false;
    await historyPage.route('**/api/events/*/commands', async route => {
      const body = route.request().postDataJSON();
      if (['message.create', 'message.create-reviewed', 'message.create-charset-reviewed'].includes(body?.command)) throw new Error('unexpected message send');
      if (body?.command === 'message.record-provider-check') {
        checks++;
        if (!lost) { lost = true; await route.fetch(); await route.abort('failed'); return; }
      }
      await route.continue();
    });
    await historyPage.goto(`${f.baseUrl}/console/events/${f.eventId}/messages`, { waitUntil: 'networkidle' });
    const manualDetail = await openCampaignDetail(historyPage, '합성 접수 미확인');
    await manualDetail.getByText('발송 업체가 받았는지 확인하지 못했습니다. 이미 나갔을 수 있으니 같은 안내를 다시 보내지 말고 발송 업체의 발송 내역에서 확인해 주세요.').waitFor();
    await manualDetail.locator(`[data-sent-person="${ws.participants[0].id}"]`).getByText('확인 필요', { exact: true }).waitFor();
    const openCheck = manualDetail.locator(`#provider-check-trigger-${id}-${ws.participants[0].id}`);
    await openCheck.click();
    const form = manualDetail.getByRole('region', { name: '업체에서 확인한 결과 적기' });
    await historyPage.waitForFunction(() => document.activeElement?.id === 'provider-check-heading');
    assert.equal(await openCheck.count(), 0, 'the open action is not repeated in the form');
    await form.getByRole('button', { name: '나중에 적기', exact: true }).click();
    await historyPage.waitForFunction((triggerId) => document.activeElement?.id === triggerId, `provider-check-trigger-${id}-${ws.participants[0].id}`);
    await openCheck.click();
    await historyPage.waitForFunction(() => document.activeElement?.id === 'provider-check-heading');
    for (const width of [320, 390, 1280]) {
      await historyPage.setViewportSize({ width, height: 844 });
      await form.scrollIntoViewIfNeeded();
      assert.equal(await historyPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await historyPage.addScriptTag({ content: axeSource });
      assert.deepEqual(await historyPage.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);
      const choice = form.getByLabel('업체가 받았음', { exact: true });
      await choice.focus();
      assert.equal(await choice.evaluate(node => node === document.activeElement), true);
      await historyPage.keyboard.press('Space');
      assert.equal(await choice.isChecked(), true);
      await historyPage.keyboard.press('ArrowRight');
      assert.equal(await form.getByLabel('업체가 받지 않았음', { exact: true }).isChecked(), true);
      await historyPage.screenshot({ path: path.join(out, `provider-check-${width}.png`) });
    }
    await form.getByLabel('업체가 받지 않았음', { exact: true }).check();
    await form.getByRole('button', { name: '결과 적기', exact: true }).click();
    const askWrite = historyPage.getByRole('alertdialog');
    await askWrite.getByText('휴대폰에 도착했다는 뜻은 아닙니다', { exact: false }).waitFor();
    assert.equal(checks, 0, 'nothing is recorded before the question is answered');
    await askWrite.getByRole('button', { name: '적기', exact: true }).click();
    await form.getByText('적었는지 확인하지 못했습니다. 「같은 요청 다시 시도」를 눌러 주세요.').waitFor();
    assert.equal(checks, 1);
    await form.getByRole('button', { name: '같은 요청 다시 시도', exact: true }).click();
    await historyPage.getByText('업체에서 확인한 결과를 적었습니다.', { exact: false }).first().waitFor();
    assert.equal(checks, 2);
    const stored = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.messages.find(message => message.id === id);
    assert.equal(stored.deliveries[0].manualProviderReview.outcome, 'NOT_ACCEPTED');
    assert.equal(stored.status, 'FAILED');
    assert.equal(creates, 0);
    await historyPage.setViewportSize({ width: 390, height: 844 });
    await historyPage.screenshot({ path: path.join(out, 'provider-review-390.png') });
    const partial = await openCampaignDetail(historyPage, '합성 부분 접수');
    const summary = partial.getByText('1명 접수, 1명 미접수. 이 연결에서는 실제로 도착했는지 알 수 없습니다.', { exact: false });
    await summary.waitFor();
    await partial.getByText('접수 안 됨', { exact: true }).waitFor();
    await summary.scrollIntoViewIfNeeded();
    await historyPage.screenshot({ path: path.join(out, 'partial-acceptance-390.png') });
    const legacy = await openCampaignDetail(historyPage, '합성 이전 부분 발송');
    // 예전 기록에는 통신사가 알려 준 결과가 없다: 도착했다고 말하지 않는다.
    await legacy.locator(`[data-sent-person="${ws.participants[0].id}"]`).getByText('도착 확인 안 됨', { exact: true }).waitFor();
    assert.equal(await legacy.locator(`[data-sent-person="${ws.participants[0].id}"]`).getByText('도착', { exact: true }).count(), 0);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ passed: true, expiredTicketWarning: true, noSend: creates === 0, draftPreserved: true, recipientLink: true, manualReview: true, responseLossSameRequest: checks === 2, emptyPartialAndUnknown: true, legacyMixedDeliveryNotAssumed: true, viewports: [320,390,1280] }, null, 2), { mode: 0o600 });
  } finally { if (browser) await browser.close(); await f.close(); }
})().catch(error => { console.error(`Stage ${stage}: ${String(error?.message || error).split('\n')[0]}`); process.exitCode = 1; });
