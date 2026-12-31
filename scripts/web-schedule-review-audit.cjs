'use strict';
// Isolated synthetic event only: no messages are sent.
// 행사 날짜를 바꾸는 창(행사 설정 › 행사 이름·날짜): 저장된 것만 저장됐다고 말하고, 함께 바뀐 것과 직접 고쳐야 할 것을 알린다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { atStep, openSettingsBasics, pressStep } = require('./ui-journey-helpers.cjs');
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
    const event = async () => (await fixture.harness.database.query('SELECT payload FROM events WHERE id=$1', [fixture.eventId])).rows[0].payload;
    const program = await command('program.save', { title: '합성 개회식', date: '2027-01-16', start: '09:00', end: '10:00', place: '합성 A홀', mode: 'draft' });
    await command('program.publish', { id: program.program.id, expectedVersion: program.program.version, published: true });
    const notice = await command('notice.save', { title: '합성 일정 안내', body: '행사는 2027-01-16 합성 A홀에서 진행됩니다.', mode: 'draft' });
    await command('notice.publish', { id: notice.notice.id, expectedVersion: notice.notice.version, published: true });
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const page = await context.newPage();
    const errors = [], sent = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/commands')) sent.push(request.postDataJSON().command); });
    const inspect = async (target) => {
      await target.addScriptTag({ content: axeSource });
      return target.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id));
    };
    const moved = page.locator('[data-step="moved"]');
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`, { waitUntil: 'networkidle' });

    let ask = await openSettingsBasics(page, 'date');
    const field = page.getByLabel('행사 날짜');
    assert.equal(await field.inputValue(), '2027-01-16');
    await pressStep(page, 'basics-date', '바꾸기');
    await atStep(page, 'basics');
    assert.deepEqual(sent, [], 'an unchanged date sends nothing');

    ask = await openSettingsBasics(page, 'date');
    await field.fill('2027-02-16');
    assert.equal(await moved.count(), 0, 'editing alone is not presented as saved');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '계속 고치기', exact: true }).click();
    assert.equal(await field.inputValue(), '2027-02-16', 'staying keeps the date being typed');

    const rejectSave = async route => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: '합성 저장 오류', field: 'date' }) });
    await page.route('**/api/events/*/commands', rejectSave);
    await pressStep(page, 'basics-date', '바꾸기');
    await ask.getByText('합성 저장 오류').waitFor();
    assert.equal(await moved.count(), 0, 'a refused save does not claim a change');
    assert.equal(await field.inputValue(), '2027-02-16', 'a refused save keeps the draft');
    assert.equal((await event()).date, '2027-01-16');
    await page.unroute('**/api/events/*/commands', rejectSave);

    await pressStep(page, 'basics-date', '바꾸기');
    const result = await atStep(page, 'moved');
    await result.getByRole('list', { name: '함께 바뀐 것' }).getByText('일정 1개를 새 날짜로 옮겼습니다.').waitFor();
    await result.getByText('이미 올린 공지나 보낸 문자에 옛 날짜가 적혀 있으면 직접 고쳐 주세요.').waitFor();
    assert.equal((await event()).date, '2027-02-16');
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: path.join(out, `saved-${width}.png`) });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      assert.deepEqual(await inspect(page), []);
    }
    const done = result.getByRole('button', { name: '확인', exact: true });
    await done.focus();
    assert.equal(await done.evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('Enter');
    assert.match(await (await atStep(page, 'basics')).getByRole('button', { name: /^날짜/ }).innerText(), /2월 16일/);

    const guest = await browser.newPage();
    await guest.goto(`${fixture.baseUrl}/event/${fixture.slug}`, { waitUntil: 'networkidle' });
    const publicText = await guest.locator('body').innerText();
    // The guide writes dates in Korean; the machine-readable day is the <time datetime>.
    const publicDays = await guest.locator('time[datetime]').evaluateAll(nodes => nodes.map(node => node.getAttribute('datetime')));
    // 2026-12-16: 행사 날짜를 바꾸면 서버가 게시된 프로그램도 같은 날수만큼 옮긴다(followProgramDates).
    assert.ok(publicDays.includes('2027-02-16') && !publicDays.includes('2027-01-16') && publicText.includes('합성 개회식'), `public days: ${JSON.stringify(publicDays)}`);
    // 공지는 안내 화면이 아니라 참가자 홈의 공지사항 화면(?view=notice)에 있다.
    await guest.goto(`${fixture.baseUrl}/event/${fixture.slug}/home?view=notice`, { waitUntil: 'networkidle' });
    assert.ok((await guest.locator('body').innerText()).includes('합성 일정 안내'), 'saving the event does not publish or edit the old notice');
    await guest.screenshot({ path: path.join(out, 'public-unchanged.png'), fullPage: true });

    // 시간만 바꾸면 날짜가 옮겨졌다고 말하지 않는다. 공지에 적은 시간은 창에서 미리 알린다. 「행사 설정」 권한만 있어도 바꿀 수 있다.
    await fixture.harness.database.query('UPDATE memberships SET write_permissions=$3::jsonb WHERE account_id=$1 AND event_id=$2',
      [fixture.manager.id, fixture.eventId, JSON.stringify(['settings'])]);
    const limited = await context.newPage();
    await limited.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`, { waitUntil: 'networkidle' });
    ask = await openSettingsBasics(limited, 'time');
    await ask.getByText(/공지에 적어 둔 시간은 직접 고쳐 주세요/).waitFor();
    await ask.locator('input[type="time"]').first().fill('08:30');
    await pressStep(limited, 'basics-time', '바꾸기');
    assert.match(await (await atStep(limited, 'basics')).getByRole('button', { name: /^시간/ }).innerText(), /8:30/);
    assert.equal(await limited.locator('[data-step="moved"]').count(), 0);
    assert.deepEqual([(await event()).start, (await event()).date], ['08:30', '2027-02-16']);
    await limited.close();
    assert.deepEqual(errors, []);
    console.log('Schedule review: unchanged, rejected, saved, time-only, permissions, keyboard, narrow layout, axe, public content preserved.');
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
