'use strict';

// Real browser, real build, real API, synthetic camera stream (no physical camera):
// 1. a plain success over a running camera is a band and the camera keeps reading,
// 2. the first-visit direction check and the camera start are one button,
// 3. a name search row finishes with one tap on 「입장」.
const assert = require('node:assert/strict');
const path = require('node:path');
const { source: axeSource } = require('axe-core');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { startButton } = require('./audit-staff-direction.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'staff-flow-improve'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  try {
    const state = await read();
    const people = state.participants.filter((item) => item.status === 'APPROVED' && item.company).slice(0, 4);
    assert.equal(people.length, 4, 'the fixture has four approved participants with a company');
    for (const person of people) Object.assign(person, { inside: false, everIn: false });
    state.checks = [];
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(state)]);
    const [first, second, third, fourth] = people;
    const entries = async (person) => (await read()).checks.filter((check) => check.participantId === person.id && check.action === 'IN').length;

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'staff'), url: f.baseUrl }]);
    await context.addInitScript(() => {
      window.__cameraCalls = 0;
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: () => {
        window.__cameraCalls++;
        const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 120;
        canvas.getContext('2d').fillRect(0, 0, 160, 120);
        return Promise.resolve(canvas.captureStream(8));
      } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    const scans = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/commands') && request.postDataJSON()?.command === 'check.scan') scans.push(request.postDataJSON()); });
    const overflow = (label) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1).then((over) => assert.equal(over, false, `no horizontal overflow: ${label}`));

    // 2) one start button: direction named, no separate warning box, one tap opens the camera.
    await page.goto(`${f.baseUrl}/staff/events/${f.eventId}`, { waitUntil: 'networkidle' });
    await page.locator('#staff-desk').waitFor();
    const start = startButton(page, '입장');
    await start.waitFor();
    assert.equal(await start.innerText(), '입장 받기 시작 · 카메라 켜기');
    assert.equal(await page.getByRole('region', { name: '데스크 업무 방향을 확인해 주세요' }).count(), 0, 'no warning box');
    assert.equal(await page.getByRole('button', { name: /업무 확인$/ }).count(), 0, 'no separate confirm button');
    assert.match(await page.locator('#staff-direction-start-hint').innerText(), /이 방향이 맞으면 눌러 주세요/);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await overflow(`first visit ${width}`);
      const box = await start.boundingBox();
      assert.ok(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= width, `the start button fits ${width}px`);
      await page.screenshot({ path: path.join(out, `start-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(scans.length, 0);
    await start.click();
    const camera = page.getByRole('region', { name: '카메라 스캔', exact: true });
    await camera.waitFor();
    await page.waitForFunction(() => window.__cameraCalls === 1);
    assert.equal(await startButton(page).count(), 0, 'the start button is gone once started');
    assert.equal(scans.length, 0, 'confirming the direction never submits a scan');
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await startButton(page).count(), 0, 'a reload remembers the confirmed direction in this tab address');
    await page.getByRole('button', { name: '카메라 켜기', exact: true }).click();
    await camera.waitFor();

    // 1) a plain success is a band; the camera keeps reading; a new ticket replaces it.
    const band = page.locator('[data-band]');
    const typeScan = async (ticket) => { await page.keyboard.type(ticket, { delay: 0 }); await page.keyboard.press('Enter'); };
    await typeScan(first.ticket);
    await band.waitFor();
    assert.equal(await entries(first), 1);
    assert.equal(await band.getByText(first.name, { exact: false }).count() > 0, true, 'the band names the person');
    const bandBox = await band.boundingBox();
    const stageTop = (await camera.boundingBox()).y;
    assert.ok(bandBox && Math.abs(bandBox.y - stageTop) <= 1 && bandBox.height <= 150, `the band is a strip, not the whole stage (${bandBox && bandBox.height}px)`);
    const video = await camera.locator('video').boundingBox();
    assert.ok(video && video.height > bandBox.height * 2, 'the camera stays visible under the band');
    assert.match(await camera.innerText(), /QR을 사각형 안에 맞춰 주세요/, 'the camera is not paused behind a plain success');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await overflow(`band ${width}`);
      const narrow = await band.boundingBox();
      assert.ok(narrow && narrow.x >= 0 && narrow.x + narrow.width <= width + 1, `the band fits ${width}px`);
      await page.screenshot({ path: path.join(out, `band-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await typeScan(second.ticket);
    await page.waitForFunction((name) => document.querySelector('[data-band]')?.textContent?.includes(name), second.name);
    assert.equal(await entries(second), 1, 'the next ticket is read at once, no tap and no wait');
    await band.waitFor({ state: 'detached', timeout: 6000 });
    assert.equal(await camera.isVisible(), true, 'the camera is still on after the band went away');
    // A result that needs a look takes the whole stage and pauses the camera, as before.
    await typeScan('ET:NOT-A-REAL-TICKET-0000');
    const failed = page.getByRole('region', { name: '스캔 실패와 복구', exact: true });
    await failed.waitFor();
    assert.equal(await page.locator('[data-band]').count(), 0);
    assert.match(await camera.innerText(), /처리 중입니다/, 'a failure still pauses the camera');
    await failed.getByRole('button', { name: '확인', exact: true }).click();

    // 3) a name search row: one tap on 「입장」.
    await page.getByRole('button', { name: '명단 찾기', exact: true }).click();
    await page.locator('#staff-manual-search').fill(third.name);
    assert.equal(await page.getByLabel('이름·소속을 직접 확인했습니다').count(), 0);
    const row = page.getByRole('button', { name: `${third.name} ${third.company} 입장 처리`, exact: true });
    await row.waitFor();
    assert.equal(await row.innerText(), '입장');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await overflow(`roster ${width}`);
      const box = await row.boundingBox();
      assert.ok(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= width, `the row button fits ${width}px`);
      await page.screenshot({ path: path.join(out, `roster-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(axeSource);
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => item.id)), []);
    const before = scans.length;
    const [response] = await Promise.all([
      page.waitForResponse((res) => res.request().method() === 'POST' && res.request().postDataJSON()?.command === 'check.scan'),
      row.click(),
    ]);
    assert.equal(response.status(), 200);
    assert.equal(scans.length, before + 1, 'exactly one request for one tap');
    assert.equal(scans.at(-1).payload.participantId, third.id);
    assert.equal(await entries(third), 1);
    assert.deepEqual(errors, []);
    console.log('PASS: staff flow improvements (start button, success band, one-tap name search)');
  } finally {
    await browser?.close();
    await f.close?.();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
