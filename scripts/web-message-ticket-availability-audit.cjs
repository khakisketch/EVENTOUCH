'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, openCampaignDetail, setPractice, walkSend } = require('./ui-journey-helpers.cjs');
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
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(); page.setDefaultTimeout(12000); page.on('dialog', dialog => dialog.accept());
    let creates = 0;
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/commands')) { try { if (['message.create', 'message.create-reviewed', 'message.create-charset-reviewed'].includes(request.postDataJSON().command)) creates++; } catch {} } });
    stage = 'blocked review';
    // 연결이 없으면 「지금」은 연습만 되므로, 연습을 끈 예약으로 본다. 만들지는 않는다.
    const [expired, fine] = ws.participants;
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/messages?send=1&to=${encodeURIComponent(expired.id)},${encodeURIComponent(fine.id)}`, { waitUntil: 'networkidle' });
    await walkSend(page, { body: '입장 안내 [티켓 링크]', when: 'date', date: '2099-01-16', time: '10:00' });
    const review = await atStep(page, 'ok'), reserve = review.getByRole('button', { name: '예약하기', exact: true });
    const warning = review.getByRole('alert').filter({ hasText: '티켓을 쓸 수 없는 사람이 1명 있습니다. 참가자 명단에서 티켓을 확인하거나 빼고 보내 주세요.' });
    assert.equal(await review.getByRole('alert').count(), 0, 'a practice goes to nobody, so nothing stops it');
    await setPractice(page, false); await warning.waitFor();
    assert.equal(await reserve.isDisabled(), true, 'a real send with an unusable ticket cannot be pressed');
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.addScriptTag({ content: axeSource });
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await page.screenshot({ path: path.join(out, `ticket-review-${width}.png`) });
    }
    // 두 번 눌러도 빼기만 한다: 휴대폰에서는 이 버튼이 사라진 자리로 「예약하기」가 내려온다.
    await page.setViewportSize({ width: 390, height: 844 });
    await review.getByRole('button', { name: '1명 빼기', exact: true }).dblclick(); await warning.waitFor({ state: 'detached' });
    await page.waitForTimeout(700); await atStep(page, 'ok');
    assert.equal(await reserve.isEnabled(), true); assert.ok((await review.innerText()).includes(fine.name)); assert.equal((await review.innerText()).includes(expired.name), false);
    assert.match(await review.locator('[data-message-look]').innerText(), /입장 안내/); assert.equal(creates, 0);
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
    const checks = [];
    await historyPage.route('**/api/events/*/commands', async route => {
      const body = route.request().postDataJSON();
      if (['message.create', 'message.create-reviewed', 'message.create-charset-reviewed'].includes(body?.command)) throw new Error('unexpected message send');
      if (body?.command === 'message.record-provider-check') {
        checks.push(body);
        // 처리는 됐지만 답을 두 번 놓친다: 화면이 스스로 한 번 더 보낸 것까지.
        if (checks.length < 3) { if (checks.length === 1) await route.fetch(); await route.abort('failed'); return; }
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
    assert.equal(checks.length, 0, 'nothing is recorded before the question is answered');
    await askWrite.getByRole('button', { name: '적기', exact: true }).click();
    await form.getByText('적었는지 확인하지 못했습니다. 「같은 요청 다시 시도」를 눌러 주세요.').waitFor();
    assert.equal(checks.length, 2, 'a lost answer is asked for once more by itself, and never called done');
    await form.getByRole('button', { name: '같은 요청 다시 시도', exact: true }).click();
    await historyPage.getByText('업체에서 확인한 결과를 적었습니다.', { exact: false }).first().waitFor();
    assert.equal(checks.length, 3); assert.equal(new Set(checks.map(body => JSON.stringify(body))).size, 1, 'always the very same request');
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
    await legacy.locator('[data-sent-people]').click(); // 실패한 사람은 바로 보이고, 나머지는 누르면 나온다.
    // 예전 기록에는 통신사가 알려 준 결과가 없다: 도착했다고 말하지 않는다.
    await legacy.locator(`[data-sent-person="${ws.participants[0].id}"]`).getByText('도착 확인 안 됨', { exact: true }).waitFor();
    assert.equal(await legacy.locator(`[data-sent-person="${ws.participants[0].id}"]`).getByText('도착', { exact: true }).count(), 0);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ passed: true, expiredTicketWarning: true, noSend: creates === 0, draftPreserved: true, recipientLink: true, manualReview: true, responseLossSameRequest: checks.length === 3, emptyPartialAndUnknown: true, legacyMixedDeliveryNotAssumed: true, viewports: [320,390,1280] }, null, 2), { mode: 0o600 });
  } catch (error) { for (const [index, open] of (browser?.contexts()[0]?.pages() ?? []).entries()) await open.screenshot({ path: path.join(out, `failure-${index}.png`) }).catch(() => {}); throw error; }
  finally { if (browser) await browser.close(); await f.close(); }
})().catch(error => { console.error(`Stage ${stage}: ${String(error?.message || error).split('\n')[0]}`); process.exitCode = 1; });
