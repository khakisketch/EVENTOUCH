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
const { atStep, openCampaignDetail, closeCampaignDetail, campaignDrawer } = require('./ui-journey-helpers.cjs');

(async () => {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private capture root');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-routing-details'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  try {
    const db = f.harness.database, cookie = f.manager.cookie;
    const read = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const command = (command, payload, commandId = crypto.randomUUID()) => f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { method: 'POST', cookie, body: { commandId, command, payload } });
    const initial = await read(), people = initial.participants.slice(0, 2);
    const imported = await command('participant.import', { rows: Array.from({ length: 12 }, (_, index) => ({ name: `합성 일괄 ${index + 1}`, phone: `0108888${String(index).padStart(4, '0')}`, company: '합성 조직', email: '' })) });
    assert.equal(imported.status, 200, 'synthetic participant import must succeed');
    const extra = imported.json.participants;
    const bootstrap = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1`, { cookie });
    const versions = bootstrap.json.state.recipientReviewVersions, ids = [];
    for (let i = 0; i < 2; i++) {
      const result = await command('message.create-charset-reviewed', { ids: [people[i].id], expectedRecipientVersions: [versions[people[i].id]], channel: 'SMS', title: i ? '합성 그룹 예약' : '합성 참가 상태 예약', body: '합성 예약 안내', simulate: false, scheduled: new Date(Date.now() + 3600000).toISOString(), scheduleMode: 'MANUAL' });
      assert.equal(result.status, 201, JSON.stringify(result.json)); ids.push(result.json.message.id);
    }
    const batch = await command('message.create-charset-reviewed', { ids: extra.map(person => person.id), expectedRecipientVersions: extra.map(person => versions[person.id]), channel: 'SMS', title: '합성 다수 예약', body: '합성 예약 안내', simulate: false, scheduled: new Date(Date.now() + 3600000).toISOString(), scheduleMode: 'MANUAL' });
    assert.equal(batch.status, 201, JSON.stringify(batch.json));
    assert.equal((await command('participant.status', { ids: [people[0].id], status: 'WAITLIST' })).status, 200);
    assert.equal((await command('participant.update', { id: people[0].id, name: '합성 변경 이름' })).status, 200);
    const batchStatus = await command('participant.status', { ids: extra.map(person => person.id), status: 'WAITLIST' });
    assert.equal(batchStatus.status, 200, JSON.stringify(batchStatus.json));
    const group = initial.groups.find(value => value !== people[1].group); assert.ok(group);
    assert.equal((await command('group.assign', { ids: [people[1].id], group })).status, 200);
    const ws = await read();
    for (const message of ws.messages.filter(item => ids.includes(item.id))) message.scheduled = new Date(Date.now() - 60000).toISOString();
    const old = structuredClone(ws.messages.find(item => item.id === ids[1]));
    old.id = 'synthetic-legacy-reservation'; old.title = '합성 이전 예약'; old.scheduled = new Date(Date.now() + 3600000).toISOString(); old.scheduleMode = 'AUTO'; old.autoScheduleIntent = 'confirmed-v1';
    delete old.recipientRoutingReviewVersion; delete old.recipientSnapshot[0].routingVersion; ws.messages.unshift(old);
    const hashOnly = structuredClone(ws.messages.find(item => item.id === ids[1]));
    hashOnly.id = 'synthetic-hash-only'; hashOnly.title = '합성 이전 비교 기록';
    delete hashOnly.recipientSnapshot[0].routingStatus; delete hashOnly.recipientSnapshot[0].routingGroup; ws.messages.unshift(hashOnly);
    const longId = 'a'.repeat(128), longRecord = structuredClone(hashOnly);
    longRecord.id = longId; longRecord.title = '합성 긴 식별 예약'; ws.messages.unshift(longRecord);
    await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(ws)]);
    const refreshed = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1`, { cookie });
    for (const id of ids) assert.equal(refreshed.json.state.messageSchedule.blocked.find(item => item.id === id)?.reason, 'RECIPIENT_CHANGED');
    assert.ok(!JSON.stringify(refreshed.json.state.messageSchedule.blocked).includes('changeDetails'), 'the initial message list does not preload per-person details');
    const detailed = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1&messageChangeId=${encodeURIComponent(ids[0])}`, { cookie });
    const statusDetails = detailed.json.state.messageChangeReview.details;
    assert.equal(statusDetails.available, true); assert.deepEqual(statusDetails.changes[0].reasons, ['status']);
    assert.equal(statusDetails.changes[0].beforeStatus, 'APPROVED'); assert.equal(statusDetails.changes[0].afterStatus, 'WAITLIST');
    assert.ok(!JSON.stringify(statusDetails).includes(people[0].phone), 'change details contain only masked contact information');
    const longDetail = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1&messageChangeId=${longId}`, { cookie });
    assert.equal(longDetail.json.state.messageChangeReview.status, 'changed', 'all valid 128-character command IDs remain reviewable');
    assert.deepEqual(await read(), ws, 'reading change details does not mutate the event');
    const summary = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageAttentionSummary=1`, { cookie });
    assert.equal(summary.json.state.messageAttentionSummary.blocked, true, 'the message menu shows that a reservation needs attention');
    assert.ok(!JSON.stringify(summary.json).includes('changeDetails'), 'menu summary does not expose individual change details');
    const staff = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1&messageChangeId=${encodeURIComponent(ids[0])}`, { cookie: f.staff.cookie });
    assert.equal(staff.json.state.messageChangeReview.status, 'unavailable', 'staff projection does not expose message recipient changes');
    const anonymous = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1&messageChangeId=${encodeURIComponent(ids[0])}`);
    assert.equal(anonymous.status, 401, 'anonymous requests cannot inspect changes');
    const outsiderId = `compare-outsider-${crypto.randomUUID()}`;
    await f.helpers.insertAccount(db, { id: outsiderId, role: 'MANAGER', name: '합성 외부 운영자', email: `${outsiderId}@example.test`, orgId: f.helpers.LEGACY_ORG });
    const outsiderCookie = await f.helpers.sessionCookie(f.harness, outsiderId);
    const outsider = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1&messageChangeId=${encodeURIComponent(ids[0])}`, { cookie: outsiderCookie });
    assert.equal(outsider.status, 404, 'an unassigned manager cannot inspect this event');
    const denied = await command('message.retry-charset-reviewed', { id: ids[0] });
    assert.equal(denied.status, 409); assert.equal(denied.json.field, 'recipientChange');
    browser = await launchBrowser(); const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    let faults = 2, detailRequests = 0;
    await context.route('**/api/events/*/bootstrap?*', async route => {
      const url = new URL(route.request().url());
      if (!url.searchParams.has('messageChangeId')) return route.continue();
      detailRequests++;
      if (url.searchParams.get('messageChangeId') === ids[0] && faults-- > 0) {
        if (faults === 1) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"synthetic"}' });
        const original = await route.fetch();
        return route.fulfill({ response: original, json: { state: {} } });
      }
      return route.continue();
    });
    // 목록은 1초마다 바뀐 것을 알아보고 스스로 따라간다. holdVersion이 켜진 동안에는 아직 알아보지 못한 순간에 머문다.
    let holdVersion = false, lastVersion = null;
    await context.route('**/api/events/*/version', async route => {
      const response = await route.fetch(), answer = { status: response.status(), headers: response.headers(), body: await response.text() };
      if (holdVersion) return route.fulfill(lastVersion);
      if (response.ok()) lastVersion = answer;
      return route.fulfill(answer);
    });
    const page = await context.newPage(); page.setDefaultTimeout(12000);
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/messages`);
    const statusRow = page.locator('[data-history-row]').filter({ hasText: '합성 참가 상태 예약' });
    const groupRow = page.locator('[data-history-row]').filter({ hasText: '합성 그룹 예약' });
    const oldRow = page.locator('[data-history-row]').filter({ hasText: '합성 이전 예약' });
    // 줄에는 상태 하나(「확인 필요」)만 있다. 멈춘 까닭과 바뀐 사람은 줄을 누르면 열리는 창에 있다. 멈춘 예약에는 「지금 보내기」가 없다.
    await statusRow.getByText('확인 필요', { exact: true }).waitFor(); await groupRow.getByText('확인 필요', { exact: true }).waitFor();
    assert.equal(detailRequests, 0, 'recipient details load only for an opened campaign');
    const detail = await openCampaignDetail(page, '합성 참가 상태 예약');
    await detail.getByText(/그사이 받는 사람의 이름·상태·그룹·연락처가 바뀌었거나 확인할 수 없습니다/).waitFor();
    for (let index = 0; index < 2; index++) {
      await detail.getByText('누가 바뀌었는지 불러오지 못했습니다. 그래도 메시지는 나가지 않습니다.').waitFor();
      assert.equal(await detail.getByRole('button', { name: '지금 보내기' }).count(), 0, 'a held reservation cannot be sent');
      const retry = await detail.getByRole('button', { name: '다시 불러오기', exact: true }).elementHandle();
      await retry.click();
      await retry.waitForElementState('hidden');
    }
    const changed = detail.getByRole('region', { name: '바뀐 사람' });
    await changed.getByText(people[0].name, { exact: true }).waitFor();
    await changed.getByText('지금 이름은 합성 변경 이름입니다.', { exact: true }).waitFor();
    await changed.getByText('상태가 바뀌었습니다: 참가 확정 → 대기 명단', { exact: true }).waitFor();
    await page.evaluate(axe);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);
      await statusRow.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(out, `blocked-${width}.png`), fullPage: true });
      if (width === 390) await detail.screenshot({ path: path.join(out, 'recipient-detail-390.png') });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const groupDetail = await openCampaignDetail(page, '합성 그룹 예약');
    await groupDetail.getByText(`그룹이 바뀌었습니다: ${people[1].group || '일반'} → ${group}`, { exact: true }).waitFor();
    const hashRow = page.locator('[data-history-row]').filter({ hasText: '합성 이전 비교 기록' });
    const hashDetail = await openCampaignDetail(page, '합성 이전 비교 기록');
    await hashDetail.getByRole('region', { name: '바뀐 사람' }).getByText(people[1].name, { exact: true }).waitFor();
    await hashDetail.getByText('상태나 그룹이 바뀌었습니다. 전에 무엇이었는지는 확인할 수 없습니다.', { exact: true }).waitFor();
    const batchRow = page.locator('[data-history-row]').filter({ hasText: '합성 다수 예약' });
    const batchDetail = await openCampaignDetail(page, '합성 다수 예약');
    const list = batchDetail.getByRole('region', { name: '바뀐 사람' });
    await list.waitFor();
    assert.equal(await list.getByRole('listitem').count(), 10);
    await batchDetail.getByRole('button', { name: '2명 더 보기', exact: true }).first().click();
    assert.equal(await list.getByRole('listitem').count(), 12, 'all changed people remain reachable');
    const oldDetail = await openCampaignDetail(page, '합성 이전 예약');
    await oldDetail.getByText(/예전에 만든 것이라 그사이 받는 사람이 바뀌었는지 확인할 수 없습니다. 정한 시각에 그대로 나가니 그 전에 명단을 확인해 주세요/).waitFor();
    assert.match(await oldDetail.getByRole('link', { name: '참가자 명단 보기' }).getAttribute('href'), /\/participants$/);
    assert.ok(lastVersion, 'the page watches for changes'); holdVersion = true;
    assert.equal((await command('participant.status', { ids: [people[0].id], status: 'APPROVED' })).status, 200);
    const reopened = await openCampaignDetail(page, '합성 참가 상태 예약');
    await reopened.getByText(/지금 명단에서는 바뀐 사람이 없습니다/).waitFor();
    await reopened.getByRole('button', { name: '새로 확인하기', exact: true }).click();
    // The row pill 「확인 필요」 also covers an overdue reservation, so the lifted hold is read from the drawer: the hold note goes away.
    await reopened.getByText(/그사이 받는 사람의 이름·상태·그룹·연락처가 바뀌었거나 확인할 수 없습니다/).waitFor({ state: 'hidden' });
    holdVersion = false;
    await closeCampaignDetail(page);
    assert.equal((await command('participant.status', { ids: [people[0].id], status: 'WAITLIST' })).status, 200);
    // 명단이 바뀌면 목록이 스스로 따라온다: 누를 것이 없다.
    await statusRow.getByText('확인 필요', { exact: true }).waitFor();
    const held = await openCampaignDetail(page, '합성 참가 상태 예약');
    await held.getByText(/그사이 받는 사람의 이름·상태·그룹·연락처가 바뀌었거나 확인할 수 없습니다/).waitFor();
    assert.equal(await held.getByRole('button', { name: '지금 보내기' }).count(), 0, 'the hold is back');
    await campaignDrawer(page).getByRole('button', { name: '예약 취소' }).click();
    const confirm = page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
    await confirm.getByRole('button', { name: '예약 취소', exact: true }).click();
    await campaignDrawer(page).getByRole('button', { name: '이 내용으로 새로 보내기' }).click();
    // 내용만 가져온다: 누구에게 보낼지부터 다시 묻고, 아무도 골라 두지 않는다.
    assert.equal(await (await atStep(page, 'who')).locator('[aria-pressed="true"]').count(), 0, 'nobody is chosen again by itself');
    const final = await read();
    assert.equal(final.messages.find(item => item.id === ids[0]).status, 'CANCELLED');
    assert.equal(final.messages.find(item => item.id === ids[1]).status, 'SCHEDULED');
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ synthetic: true, noExternalProvider: true, statusAndGroupChangesBlocked: true, oldReservationWarning: true, cancellationAndReview: true, lazyDetails: true, failureAndIncompleteRetry: true, maskedContacts: true, historicalValuesNotInvented: true, permissions: true, multiPersonPaging: true, restoredStateRefresh: true, widths: [320, 390, 1280], physicalDevices: false }, null, 2));
    console.log('message routing details: comparison, access, retry, paging and recovery passed');
  } finally { await browser?.close(); await f.close(); }
})().catch(error => { console.error(String(error?.stack || error).replace(/https?:\/\/[^\s]+/g, '[url redacted]')); process.exitCode = 1; });
