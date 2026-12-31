'use strict';

// 행사 홈의 「문자 확인」: 보내지 못했거나 시간이 지났거나 받는 사람이 바뀐 문자를 한 줄로 세고, 누르면 같은 건수만 추린 보낸 내역이 열린다.
// 다 읽지 못했으면 모른다고 말하고 전체 내역으로 보낸다. 메뉴의 표시와도 같은 것을 센다. 실제로 보내지 않는다.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { source: axeSource } = require('axe-core');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext, dayFromToday } = require('./audit-fixture.cjs');
const { openCampaignDetail, closeCampaignDetail } = require('./ui-journey-helpers.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'overview-message-attention'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture({ eventDate: dayFromToday(60) }); let browser;
  const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const write = async workspace => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
  const setStage = stage => f.harness.database.query("UPDATE events SET payload=jsonb_set(payload, '{stage}', to_jsonb($2::text)), revision=revision+1 WHERE id=$1", [f.eventId, stage]);
  const command = (name, payload) => f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
    method: 'POST', cookie: f.manager.cookie, body: { commandId: randomUUID(), command: name, payload },
  });
  try {
    const initial = await read(), person = initial.participants.find(item => item.status === 'APPROVED'); assert.ok(person);
    const reservation = await command('message.create', { ids: [person.id], title: '연락처 변경 예약', channel: 'SMS', body: '합성 예약 안내', scheduled: '2999-01-01T00:00:00Z', scheduleMode: 'AUTO' });
    assert.equal(reservation.status, 201, JSON.stringify(reservation.json));
    assert.equal((await command('participant.update', { id: person.id, phone: '01099990000' })).status, 200);
    const workspace = await read();
    const base = { channel: 'SMS', body: '합성 안내', at: '2026-11-01T00:00:00Z', recipientIds: [person.id], deliveries: [], simulate: false };
    workspace.messages.unshift(
      { ...base, id: 'failed-attention', title: '합성 발송 실패', status: 'FAILED' },
      { ...base, id: 'unknown-attention', title: '합성 접수 미확인', status: 'SENDING', providerSubmission: { id: 'synthetic-reference' } },
      { ...base, id: 'overdue-attention', title: '합성 지난 예약', status: 'SCHEDULED', scheduled: '2020-01-01T00:00:00Z', simulate: true },
      { ...base, id: 'invalid-attention', title: '합성 시각 미확인', status: 'SCHEDULED', scheduled: '2020-01-01T09:00' },
      { ...base, id: 'sent-normal', title: '합성 발송 완료', status: 'SENT' },
      { ...base, id: 'future-normal', title: '합성 정상 예약', status: 'SCHEDULED', scheduled: '2999-01-01T00:00:00Z' },
    );
    await write(workspace);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    const home = `${f.baseUrl}/console/events/${f.eventId}`;
    const openHome = async (target = page) => { await target.goto(home); await target.getByRole('heading', { name: '지금 할 일', exact: true }).waitFor(); };
    const taskOn = target => target.locator('[data-task="message"]');
    const task = taskOn(page), row = task.getByRole('link', { name: /^문자 확인/u });
    const much = text => task.getByText(text, { exact: true }).waitFor();
    const badge = '보내기를 기다리는 예약이 있습니다';
    await openHome();
    await much('5건');
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `no sideways scroll at ${width}`);
      if (width === 320) {
        // 휴대폰 메뉴에도 같은 표시가 붙고, 이름은 한 줄에 다 보인다.
        await page.locator('.console-global-trigger').click();
        const menu = page.locator('a[data-menu-section="messages"]:visible').first();
        await menu.getByRole('img', { name: badge, exact: true }).waitFor();
        const label = menu.locator('.console-nav-label');
        assert.equal(await label.evaluate(element => { const range = document.createRange(); range.selectNodeContents(element); return range.getClientRects().length; }), 1);
        await page.keyboard.press('Escape');
      }
      await page.screenshot({ path: path.join(out, `overview-${width}.png`), fullPage: true });
    }
    assert.equal(await page.locator('[data-task]').count(), 1, 'every message problem is one row, not one row each');
    assert.equal(await task.getByText('보내지 못했거나 시간이 지난 문자', { exact: true }).isVisible(), true);

    // 다른 곳에서 해결되면 스스로 줄어들고, 받는 사람이 바뀐 예약은 계속 센다.
    const changed = await read(); changed.messages.find(item => item.id === 'failed-attention').status = 'SENT'; await write(changed);
    await much('4건');
    assert.equal(await row.getAttribute('href'), `/console/events/${f.eventId}/messages?attention=1`, 'the automatic read still knows about the changed recipient');
    changed.messages.find(item => item.id === 'failed-attention').status = 'FAILED'; await write(changed);
    await much('5건');
    assert.equal(await row.evaluate(element => element.getBoundingClientRect().height >= 44), true, 'the whole row is a 44px target');
    const rail = page.locator('#console-rail-nav a[data-menu-section="messages"]');
    await rail.getByRole('img', { name: badge, exact: true }).waitFor();
    const directory = await f.helpers.requestJson(f.harness.baseUrl, '/api/console/directory', { cookie: f.manager.cookie });
    assert.equal(directory.json.directory.events.find(event => event.id === f.eventId).manualDue, 1, 'invalid time is not presented as an overdue reservation');

    // 누르면 보낸 내역이 그 다섯 건만 추려서 보인다.
    await row.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/messages\?attention=1/);
    const rows = page.locator('[data-history-row]');
    await page.getByText('합성 발송 실패', { exact: true }).waitFor();
    assert.equal(await rows.count(), 5);
    for (const name of ['합성 발송 실패', '합성 접수 미확인', '합성 지난 예약', '합성 시각 미확인', '연락처 변경 예약']) await page.getByText(name, { exact: true }).waitFor();
    for (const name of ['합성 발송 완료', '합성 정상 예약']) assert.equal(await page.getByText(name, { exact: true }).count(), 0);
    await page.addScriptTag({ content: axeSource });
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact))), []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: path.join(out, 'attention-list-1280.png'), fullPage: true });

    // 볼 수만 있는 담당자도 같은 건수를 보고 내역까지 가지만, 보내는 버튼은 없다.
    const readOnlyId = `overview-reader-${randomUUID()}`;
    await f.helpers.insertAccount(f.harness.database, { id: readOnlyId, role: 'MANAGER', name: '합성 담당자', email: `${readOnlyId}@example.test`, orgId: f.helpers.LEGACY_ORG });
    await f.helpers.insertMembership(f.harness.database, readOnlyId, f.eventId, ['onsite']);
    const readerCookie = (await f.helpers.sessionCookie(f.harness, readOnlyId)).split('=');
    const reader = await browser.newContext({ viewport: { width: 390, height: 900 }, locale: 'ko-KR' });
    await reader.addCookies([{ name: readerCookie[0], value: readerCookie.slice(1).join('='), url: f.baseUrl }]);
    const readerPage = await reader.newPage();
    await openHome(readerPage);
    await taskOn(readerPage).getByText('5건', { exact: true }).waitFor();
    await taskOn(readerPage).getByRole('link', { name: /^문자 확인/u }).click();
    await readerPage.getByText('합성 발송 실패', { exact: true }).waitFor();
    assert.equal(await readerPage.getByRole('button', { name: /(보내기|지금 보내기|다시 보내기|예약 취소)$/ }).and(readerPage.locator(':not([disabled])')).count(), 0, 'read-only manager can review but not send');
    await reader.close();

    // 예약 상태를 다 읽지 못했으면 아는 만큼만 말하고, 거르지 않은 내역으로 보낸다.
    let projectionMode = 'old';
    await page.route(/\/api\/events\/[^/]+\/bootstrap(\?.*)?$/, async route => {
      const response = await route.fetch(), body = await response.json();
      if (!body.state?.unchanged && body.state?.workspaces?.[f.eventId]) {
        if (projectionMode === 'old') {
          delete body.state.recipientReviewVersions;
          if (body.state.messageSchedule) body.state.messageSchedule.blocked = [];
        } else body.state.messageSchedule.blocked.push({ id: 'future-normal', reason: 'NEW_SERVER_REASON' });
      }
      await route.fulfill({ response, json: body });
    });
    await openHome();
    await much('4건');
    await task.getByText('예약한 문자의 상태를 다 읽지 못했습니다', { exact: true }).waitFor();
    assert.equal(await row.getAttribute('href'), `/console/events/${f.eventId}/messages`);
    await page.screenshot({ path: path.join(out, 'incomplete-review-1280.png'), fullPage: true });
    await row.click();
    await page.waitForURL(url => url.pathname.endsWith('/messages') && !url.search);
    await page.getByText('합성 발송 완료', { exact: true }).waitFor();
    assert.equal(await rows.count(), 7, 'an incomplete review opens the whole history');

    // 서버가 새 까닭으로 막아 둔 예약도 빠뜨리지 않는다.
    projectionMode = 'new';
    await openHome();
    await much('6건');
    await row.click();
    await page.waitForURL(/messages\?attention=1/);
    const futureBlock = await openCampaignDetail(page, '합성 정상 예약');
    await futureBlock.getByText('보내기 전에 확인할 것이 있습니다. 담당 운영자에게 알려 주세요.', { exact: false }).waitFor();
    await closeCampaignDetail(page);
    assert.equal(await rows.count(), 6, 'unknown future blocker is visible instead of omitted');
    await page.unroute(/\/api\/events\/[^/]+\/bootstrap(\?.*)?$/);

    // 준비 단계에서도 센다. 보내지 못한 문자가 행사 시작을 막지는 않는다.
    const readyWorkspace = await read();
    readyWorkspace.messages = [{ ...base, id: 'ready-failed', title: '준비 중 발송 실패', status: 'FAILED' }];
    await write(readyWorkspace); await setStage('READY');
    await openHome();
    await much('1건');
    assert.equal(await page.locator('[data-stage-next="LIVE"]').isEnabled(), true);
    await setStage('LIVE');

    // 보고 있는 사이 예약 시각이 지나면 나타난다.
    const timed = await read();
    timed.messages = [{ ...base, id: 'soon-due', title: '곧 실행 시각이 되는 예약', status: 'SCHEDULED', simulate: true, scheduled: new Date(Date.now() + 8000).toISOString() }];
    await write(timed);
    await openHome();
    assert.equal(await task.count(), 0, 'future reservation is initially not overdue');
    await task.getByText('1건', { exact: true }).waitFor({ timeout: 90000 });
    await rail.getByRole('img', { name: badge, exact: true }).waitFor({ timeout: 60000 });
    assert.deepEqual(errors, []);
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
    console.log('Home and attention-filtered message history show the same five actionable campaigns');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
