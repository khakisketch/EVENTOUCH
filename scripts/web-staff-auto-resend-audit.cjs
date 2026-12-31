'use strict';
// 끊긴 스캔이 아무것도 누르지 않아도 같은 요청 번호로 이어지는지 확인한다 (docs/design-decisions.md HD11).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { source: axeSource } = require('axe-core');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { confirmInitialStaffDesk, typeTicket } = require('./audit-staff-direction.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

(async () => {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'staff-auto-resend'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const checksOf = async (person) => (await read()).checks.filter((check) => check.participantId === person.id);
  try {
    const people = (await read()).participants.slice(0, 6);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'staff'), url: f.baseUrl }]);
    const page = await context.newPage(), sent = [], errors = [];
    page.setDefaultTimeout(20000);
    page.on('pageerror', (error) => errors.push(error.message));
    let fault = async (route) => route.continue();
    await page.route('**/api/events/*/commands', async (route) => {
      const body = route.request().postDataJSON();
      if (body.command !== 'check.scan') return route.continue();
      sent.push(body);
      return fault(route, sent.length);
    });
    await page.goto(`${f.baseUrl}/staff/events/${f.eventId}`);
    await confirmInitialStaffDesk(page);
    const resending = page.getByRole('region', { name: '스캔 결과 미확인', exact: true });
    const done = page.getByRole('region', { name: '스캔 결과 상세', exact: true });
    const scan = async (person) => { sent.length = 0; await typeTicket(page, person.ticket); await page.getByRole('button', { name: '입장 처리', exact: true }).click(); };
    const next = async () => { await done.getByRole('button', { name: /^(다음 참가자|인쇄 없이 다음)$/ }).first().click(); };

    // 1. 서버에 닿기 전에 두 번 끊긴다: 세 번째에 저절로 들어간다.
    fault = async (route, count) => (count <= 2 ? route.abort('failed') : route.continue());
    await scan(people[0]);
    await resending.getByText('연결이 끊겨 다시 보내고 있습니다').waitFor();
    await resending.getByText('연결되면 저절로 이어집니다.').waitFor();
    await done.getByText(people[0].name, { exact: false }).waitFor();
    assert.equal(sent.length, 3, 'two lost sends and the one that arrived');
    assert.deepEqual(sent[1], sent[0]); assert.deepEqual(sent[2], sent[0]);
    assert.equal((await checksOf(people[0])).length, 1);
    await next();

    // 2. 서버는 입장시켰는데 답만 사라진다: 다시 보내도 한 번만 입장한다.
    fault = async (route, count) => { if (count > 1) return route.continue(); assert.equal((await route.fetch()).status(), 200); return route.fulfill({ status: 502, contentType: 'application/json', body: '{}' }); };
    await scan(people[1]);
    await done.getByText(people[1].name, { exact: false }).waitFor();
    assert.equal(sent.length, 2); assert.deepEqual(sent[1], sent[0]);
    assert.equal((await checksOf(people[1])).length, 1, 'a committed scan is never repeated');
    await next();

    // 3. 끊긴 사이 다른 노트북이 그 사람을 입장시켰다: 「이미 입장」으로 끝나고 잠기지 않는다.
    fault = async (route, count) => {
      if (count > 1) return route.continue();
      const other = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { method: 'POST', cookie: f.manager.cookie,
        body: { commandId: crypto.randomUUID(), command: 'check.scan', payload: { deskId: f.deskId, ticket: people[2].ticket, expectedAction: 'IN' } } });
      assert.equal(other.status, 200);
      return route.abort('failed');
    };
    await scan(people[2]);
    await page.getByRole('region', { name: '스캔 실패', exact: true }).getByText('이미 입장했습니다', { exact: true }).waitFor();
    assert.equal(sent.length, 2);
    assert.equal((await checksOf(people[2])).length, 1);
    fault = async (route) => route.continue();
    await page.getByRole('region', { name: '스캔 실패', exact: true }).getByRole('button', { name: '다음 참가자', exact: true }).click();

    // 4. 와이파이가 끊겼다 돌아온다. 끊긴 동안 화면을 읽고, 돌아오면 바로 이어진다.
    await context.setOffline(true);
    await scan(people[3]);
    await resending.waitFor();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await resending.getByText('누르지 않아도 됩니다.', { exact: false }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.evaluate(axeSource);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document)).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)), []);
      await page.evaluate(() => window.scrollTo(0, 0));
      assert.equal(await resending.getByRole('heading').first().evaluate((node) => { const box = node.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; }), true, `the notice is on screen at ${width}`);
      await page.screenshot({ path: path.join(out, `resending-${width}.png`) });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal((await checksOf(people[3])).length, 0);
    await context.setOffline(false);
    const back = Date.now();
    await done.getByText(people[3].name, { exact: false }).waitFor();
    const recovered = Date.now() - back;
    assert.equal((await checksOf(people[3])).length, 1);
    await next();

    // 5. 거절은 다시 보내지 않는다. 다음 사람은 평소처럼 바로 들어간다.
    await scan(people[4]);
    await done.getByText(people[4].name, { exact: false }).waitFor();
    assert.equal(sent.length, 1);
    await next();
    await scan(people[4]);
    await page.getByRole('region', { name: '스캔 실패', exact: true }).getByText('이미 입장했습니다', { exact: true }).waitFor();
    await page.waitForTimeout(3000);
    assert.equal(sent.length, 1, 'a refusal is final');

    // 6. 콘솔의 입장 화면(노트북)에서 USB 스캐너로 찍을 때 끊겨도 안내가 화면 안에 보이고 저절로 이어진다.
    const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await desk.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const laptop = await desk.newPage(); laptop.setDefaultTimeout(20000);
    laptop.on('pageerror', (error) => errors.push(error.message));
    await laptop.goto(`${f.baseUrl}/console/events/${f.eventId}/operations?desk=${f.deskId}&as=IN`, { waitUntil: 'networkidle' });
    await desk.setOffline(true);
    await laptop.evaluate(() => document.activeElement?.blur());
    await laptop.keyboard.type(people[5].ticket); await laptop.keyboard.press('Enter');
    const notice = laptop.getByRole('region', { name: '스캔 결과 미확인', exact: true }).getByText('연결이 끊겨 다시 보내고 있습니다');
    await notice.waitFor();
    await laptop.screenshot({ path: path.join(out, 'console-resending-1280.png') });
    assert.equal(await notice.evaluate((node) => { const box = node.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; }), true, 'the console notice is on screen');
    await desk.setOffline(false);
    await laptop.getByRole('region', { name: '스캔 결과 상세', exact: true }).getByText(people[5].name, { exact: false }).first().waitFor();
    assert.equal((await checksOf(people[5])).length, 1);
    assert.deepEqual(errors, []);
    console.log(`staff auto resend: passed (back online -> done ${recovered}ms)`);
  } finally { if (browser) await browser.close(); await f.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
