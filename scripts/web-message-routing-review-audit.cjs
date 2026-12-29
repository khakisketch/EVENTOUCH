'use strict';
// Uses isolated event data and a disconnected provider. Never sends a message.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { source: axe } = require('axe-core');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { openCampaignDetail, closeCampaignDetail, campaignDrawer: campaignDrawerOf, openRecipientList } = require('./ui-journey-helpers.cjs');

(async () => {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private capture root');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-routing-review'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  try {
    const db = f.harness.database, cookie = f.manager.cookie;
    const read = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const command = (command, payload, commandId = crypto.randomUUID()) => f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { method: 'POST', cookie, body: { commandId, command, payload } });
    const initial = await read(), people = initial.participants.slice(0, 2);
    const bootstrap = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1`, { cookie });
    const versions = bootstrap.json.state.recipientReviewVersions, ids = [];
    for (let i = 0; i < 2; i++) {
      const result = await command('message.create-charset-reviewed', { ids: [people[i].id], expectedRecipientVersions: [versions[people[i].id]], channel: 'SMS', title: i ? '합성 그룹 예약' : '합성 참가 상태 예약', body: '합성 예약 안내', simulate: false, scheduled: new Date(Date.now() + 3600000).toISOString(), scheduleMode: 'MANUAL' });
      assert.equal(result.status, 201, JSON.stringify(result.json)); ids.push(result.json.message.id);
    }
    assert.equal((await command('participant.status', { ids: [people[0].id], status: 'WAITLIST' })).status, 200);
    const group = initial.groups.find(value => value !== people[1].group); assert.ok(group);
    assert.equal((await command('group.assign', { ids: [people[1].id], group })).status, 200);
    const ws = await read();
    for (const message of ws.messages.filter(item => ids.includes(item.id))) message.scheduled = new Date(Date.now() - 60000).toISOString();
    const old = structuredClone(ws.messages.find(item => item.id === ids[1]));
    old.id = 'synthetic-legacy-reservation'; old.title = '합성 이전 예약'; old.scheduled = new Date(Date.now() + 3600000).toISOString(); old.scheduleMode = 'AUTO'; old.autoScheduleIntent = 'confirmed-v1';
    delete old.recipientRoutingReviewVersion; delete old.recipientSnapshot[0].routingVersion; ws.messages.unshift(old);
    await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(ws)]);
    const refreshed = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1`, { cookie });
    for (const id of ids) assert.equal(refreshed.json.state.messageSchedule.blocked.find(item => item.id === id)?.reason, 'RECIPIENT_CHANGED');
    const summary = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageAttentionSummary=1`, { cookie });
    assert.equal(summary.json.state.messageAttentionSummary.blocked, true, 'the message menu shows that a reservation needs attention');
    const denied = await command('message.retry-charset-reviewed', { id: ids[0] });
    assert.equal(denied.status, 409); assert.equal(denied.json.field, 'recipientChange');
    browser = await launchBrowser(); const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(); page.setDefaultTimeout(12000);
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/messages`);
    const statusRow = page.locator('[data-history-row]').filter({ hasText: '합성 참가 상태 예약' });
    const groupRow = page.locator('[data-history-row]').filter({ hasText: '합성 그룹 예약' });
    const oldRow = page.locator('[data-history-row]').filter({ hasText: '합성 이전 예약' });
    // 줄에는 상태 하나(「확인 필요」)만 있다. 멈춘 까닭과 할 일은 줄의 「이유 보기」 창에 있다. 멈춘 예약에는 「지금 보내기」가 없다.
    await statusRow.getByText('확인 필요', { exact: true }).waitFor(); await groupRow.getByText('확인 필요', { exact: true }).waitFor();
    const detail = await openCampaignDetail(page, '합성 참가 상태 예약');
    await detail.getByText(/그사이 받는 사람의 이름·상태·그룹·연락처가 바뀌었거나 확인할 수 없습니다/).waitFor();
    assert.equal(await detail.getByRole('button', { name: '지금 보내기' }).count(), 0, 'a held reservation cannot be sent');
    await closeCampaignDetail(page);
    const groupDetail = await openCampaignDetail(page, '합성 그룹 예약');
    await groupDetail.getByText(/그사이 받는 사람의 이름·상태·그룹·연락처가 바뀌었거나 확인할 수 없습니다/).waitFor();
    assert.equal(await groupDetail.getByRole('button', { name: '지금 보내기' }).count(), 0, 'a held reservation cannot be sent');
    await closeCampaignDetail(page);
    await openCampaignDetail(page, '합성 참가 상태 예약');
    await page.evaluate(axe);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);
      await statusRow.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(out, `blocked-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const oldDetail = await openCampaignDetail(page, '합성 이전 예약');
    await oldDetail.getByText(/예전에 만든 것이라 그사이 받는 사람이 바뀌었는지 확인할 수 없습니다. 정한 시각에 그대로 나가니 그 전에 명단을 확인해 주세요/).waitFor();
    assert.match(await oldDetail.getByRole('link', { name: '참가자 명단 보기' }).getAttribute('href'), /\/participants$/);
    await openCampaignDetail(page, '합성 참가 상태 예약');
    await campaignDrawerOf(page).getByRole('button', { name: '예약 취소' }).click();
    const confirm = page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
    await confirm.getByRole('button', { name: '예약 취소', exact: true }).click();
    await campaignDrawerOf(page).getByRole('button', { name: '이 내용으로 새로 쓰기' }).waitFor();
    await campaignDrawerOf(page).getByRole('button', { name: '이 내용으로 새로 쓰기' }).click();
    // Reloading a reservation whose recipients changed now leaves the recipients empty (summary says so) instead of carrying the old selection over.
    await page.locator('#campaign-reload-summary').getByText(/내용을 불러왔습니다 · 받는 사람은 비워 두었습니다/).waitFor();
    // The compose route folds the checkbox list behind 「명단에서 직접 선택」; the reload summary above is always on screen, and the list opens for review.
    await openRecipientList(page);
    await page.locator('#campaign-recipients').waitFor({ state: 'visible' });
    const final = await read();
    assert.equal(final.messages.find(item => item.id === ids[0]).status, 'CANCELLED');
    assert.equal(final.messages.find(item => item.id === ids[1]).status, 'SCHEDULED');
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ synthetic: true, noExternalProvider: true, statusAndGroupChangesBlocked: true, oldReservationWarning: true, cancellationAndReview: true, widths: [320, 390, 1280], physicalDevices: false }, null, 2));
    console.log('message routing: status/group review, legacy warning and cancellation passed');
  } finally { await browser?.close(); await f.close(); }
})().catch(error => { console.error(String(error?.stack || error).replace(/https?:\/\/[^\s]+/g, '[url redacted]')); process.exitCode = 1; });
