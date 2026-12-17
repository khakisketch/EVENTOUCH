'use strict';
// Isolated synthetic event only: no messages are sent.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { openSettingsBasics } = require('./ui-journey-helpers.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

(async () => {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private capture root');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'schedule-review');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser;
  try {
    async function command(name, payload) {
      const response = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, {
        method: 'POST', cookie: fixture.manager.cookie, body: { commandId: crypto.randomUUID(), command: name, payload },
      });
      assert.ok(response.status >= 200 && response.status < 300, `${name}: ${JSON.stringify(response.json)}`);
      return response.json;
    }
    const program = await command('program.save', { title: '합성 개회식', date: '2027-01-16', start: '09:00', end: '10:00', place: '합성 A홀', mode: 'draft' });
    await command('program.publish', { id: program.program.id, expectedVersion: program.program.version, published: true });
    const notice = await command('notice.save', { title: '합성 일정 안내', body: '행사는 2027-01-16 합성 A홀에서 진행됩니다.', mode: 'draft' });
    await command('notice.publish', { id: notice.notice.id, expectedVersion: notice.notice.version, published: true });
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Seoul' });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`, { waitUntil: 'networkidle' });
    const review = page.getByRole('region', { name: '참가자에게 보이는 안내도 확인해 주세요' });
    assert.equal(await review.count(), 0, 'initial page does not claim a change');
    await openSettingsBasics(page);
    await page.getByRole('button', { name: '기본 정보 저장', exact: true }).click();
    await page.getByText('기본 정보를 저장했습니다.', { exact: false }).first().waitFor();
    assert.equal(await review.count(), 0, 'unchanged save does not create a review');
    await openSettingsBasics(page);
    await page.locator('#set-date').fill('2027-02-16');
    assert.equal(await review.count(), 0, 'editing alone is not presented as saved');
    const rejectSave = async route => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: '합성 저장 오류', field: 'date' }) });
    await page.route('**/api/events/*/commands', rejectSave);
    await openSettingsBasics(page);
    await page.getByRole('button', { name: '기본 정보 저장', exact: true }).click();
    await page.getByText('합성 저장 오류', { exact: false }).first().waitFor();
    assert.equal(await review.count(), 0, 'rejected save does not claim a change');
    await openSettingsBasics(page);
    assert.equal(await page.locator('#set-date').inputValue(), '2027-02-16', 'rejected save preserves the draft');
    await page.unroute('**/api/events/*/commands', rejectSave);
    await openSettingsBasics(page);
    await page.getByRole('button', { name: '기본 정보 저장', exact: true }).click();
    await review.waitFor();
    // 2026-12-16: 서버가 프로그램을 새 날짜로 옮기므로 안내문도 「프로그램 일정은 새 날짜로 옮겨졌지만, 이미 게시한 공지·장소 안내 글은 그대로」로 바뀌었다(옛 문구는 옮겨지지 않았을 때만 나온다).
    await review.getByText(/이미 게시한 공지·장소 안내 글은 그대로/).waitFor();
    await review.getByText(/날짜가 적힌 글이 있으면 확인하고 필요한 경우에만 수정·게시하세요/).waitFor(); // 옛 문구 「여러 날짜에 진행하는 일정일 수 있으니…」는 프로그램이 옮겨지지 않았을 때만 나온다
    // The old section anchors now pick the matching content tab.
    const targets = [['프로그램 일정 확인', '/content/program', 'program'], ['공지 확인', '/content', 'notice'], ['장소 안내 확인', '/content/venue', 'venue']];
    for (const [label, anchor, tabId] of targets) {
      const link = review.getByRole('link', { name: label });
      assert.equal(await link.getAttribute('href'), `/console/events/${fixture.eventId}${anchor}`);
      const destination = await context.newPage();
      await destination.goto(new URL(await link.getAttribute('href'), fixture.baseUrl).href, { waitUntil: 'networkidle' });
      await destination.locator(`#content-panel[aria-labelledby="content-tab-${tabId}"]`).waitFor({ state: 'attached' });
      await destination.close();
    }
    assert.equal(await review.getByText('프로그램 일정은 새 날짜로 옮겨졌지만', { exact: false }).count(), 1, 'the review panel says the programs moved with the event date (2026-12-16: 서버가 프로그램을 따라 옮긴다)');
    await review.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, 'saved-1280.png'), fullPage: true });
    await page.setViewportSize({ width: 320, height: 900 });
    await review.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, 'saved-320.png'), fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.addScriptTag({ content: axeSource });
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);
    const programLink = review.getByRole('link', { name: '프로그램 일정 확인' });
    await programLink.focus();
    assert.equal(await programLink.evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => url.pathname.endsWith('/content/program'));
    await page.locator('#content-panel[aria-labelledby="content-tab-program"]').waitFor({ state: 'attached' });
    const guest = await browser.newPage();
    await guest.goto(`${fixture.baseUrl}/event/${fixture.slug}`, { waitUntil: 'networkidle' });
    const publicText = await guest.locator('body').innerText();
    // The guide writes dates in Korean; the machine-readable day is the <time datetime>.
    const publicDays = await guest.locator('time[datetime]').evaluateAll(nodes => nodes.map(node => node.getAttribute('datetime')));
    // 2026-12-16: 안내 화면의 프로그램은 날짜 선택 단추로 하루씩 보여 선택한 하루만 <time datetime>에 있다. 예전에 게시한 1월 16일은 선택 단추나 본문 글에 남아 있어야 한다.
    const pickerDays = await guest.getByRole('group', { name: '프로그램 날짜 선택' }).getByRole('button').allTextContents().catch(() => []);
    // 2026-12-16: 행사 날짜를 바꾸면 서버가 게시된 프로그램도 같은 날수만큼 옮긴다(followProgramDates). 옛 단언(1월 16일 프로그램이 그대로 남음)을 바꿔, 프로그램은 새 날짜 2월 16일로 따라가고 1월 16일은 더 이상 프로그램 날짜가 아님을 단언한다. 공지 글은 옮겨지지 않고 그대로 남는다(아래 단언).
    assert.ok(publicDays.includes('2027-02-16') && !publicDays.includes('2027-01-16') && publicText.includes('합성 개회식'), `public days: ${JSON.stringify(publicDays)} picker: ${JSON.stringify(pickerDays)}`);
    // 공지는 안내 화면이 아니라 참가자 홈의 공지사항 화면(?view=notice)에 있다.
    await guest.goto(`${fixture.baseUrl}/event/${fixture.slug}/home?view=notice`, { waitUntil: 'networkidle' });
    assert.ok((await guest.locator('body').innerText()).includes('합성 일정 안내'), 'saving the event does not publish or edit the old notice');
    await guest.screenshot({ path: path.join(out, 'public-unchanged.png'), fullPage: true });
    const timeOnly = await context.newPage();
    await timeOnly.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`, { waitUntil: 'networkidle' });
    await openSettingsBasics(timeOnly);
    await timeOnly.locator('#set-start').fill('08:45');
    await openSettingsBasics(timeOnly);
    await timeOnly.getByRole('button', { name: '기본 정보 저장', exact: true }).click();
    await timeOnly.getByRole('region', { name: '참가자에게 보이는 안내도 확인해 주세요' }).waitFor();
    await timeOnly.close();
    await fixture.harness.database.query('UPDATE memberships SET write_permissions=$3::jsonb WHERE account_id=$1 AND event_id=$2',
      [fixture.manager.id, fixture.eventId, JSON.stringify(['settings'])]);
    const limited = await context.newPage();
    await limited.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`, { waitUntil: 'networkidle' });
    await openSettingsBasics(limited);
    await limited.locator('#set-start').fill('08:30');
    await openSettingsBasics(limited);
    await limited.getByRole('button', { name: '기본 정보 저장', exact: true }).click();
    const limitedReview = limited.getByRole('region', { name: '참가자에게 보이는 안내도 확인해 주세요' });
    await limitedReview.getByText(/담당 운영자에게 검토를 요청/).waitFor();
    assert.equal(await limitedReview.getByRole('link').count(), 0, 'restricted manager is not sent to unavailable editors');
    await limited.close();
    assert.deepEqual(errors, []);
    console.log('Schedule review: unchanged, rejected, saved, time-only, links, permissions, keyboard, narrow layout, axe, public content preserved.');
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
