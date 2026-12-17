'use strict';

// 같은 데스크를 두 화면에서 열었을 때(탭 둘, 노트북과 휴대폰) 한쪽이 입장/퇴장을 바꾸면 다른 쪽도 따라온다
// (docs/design-decisions.md HD8). 실제 빌드·API·브라우저로 본다.
// A에서 퇴장→입장으로 바꾸면 B가 15초 안에 「바뀐 방향 확인」을 띄우고, 확인한 뒤 B의 토글도 먹는다.
// 오래된 화면(조회를 끈 C·D)에서 누르면 서버의 사유가 보이고 실제 상태로 맞춰진다. 실제 프린터·스캐너는 쓰지 않는다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, FIXTURE_PASSWORD } = require('./audit-fixture.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'desk-direction-sync'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const pages = [];
  const errors = [];
  let count = 0;
  const pass = (name) => { count += 1; console.log(`ok ${count} ${name}`); };
  try {
    const command = async (name, payload) => {
      const response = await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/commands`, {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: f.manager.cookie, origin: f.harness.baseUrl },
        body: JSON.stringify({ commandId: `sync-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, command: name, payload }),
      });
      const json = await response.json();
      assert.ok(response.status < 300, `${name}: ${response.status} ${JSON.stringify(json)}`);
      return json;
    };
    const serverAction = async (id) => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.desks.find((desk) => desk.id === id).action;
    const deskId = (await command('desk.save', { name: '감사 동기 데스크', action: 'OUT', mode: 'desk', open: true })).desk.id;
    const address = `${f.baseUrl}/console/events/${f.eventId}/operations?desk=${encodeURIComponent(deskId)}&as=OUT`;
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    const open = async ({ poll = true, width = 1280 } = {}) => {
      const page = await context.newPage();
      pages.push(page);
      page.setDefaultTimeout(15000);
      page.on('pageerror', (error) => errors.push(error.message));
      // 조회를 끈 화면: 15초 주기와 focus/visibility 알림을 없애 "오래된 화면"을 만든다.
      if (!poll) await page.addInitScript(() => {
        const native = window.setInterval.bind(window);
        window.setInterval = (fn, ms, ...rest) => (ms === 15000 ? 0 : native(fn, ms, ...rest));
        const add = window.addEventListener.bind(window);
        window.addEventListener = (type, ...rest) => (type === 'focus' ? undefined : add(type, ...rest));
      });
      await page.setViewportSize({ width, height: 800 });
      await page.goto(address, { waitUntil: 'networkidle' });
      return page;
    };
    // 노트북에서는 버튼 이름에 단축키(F3)가 붙으므로 data-value로 찾는다.
    const toggle = (page, word) => page.locator(`[data-value="${word === '입장' ? 'IN' : 'OUT'}"]`);
    const pressed = (page, name) => toggle(page, name).getAttribute('aria-pressed');
    const ready = (page, word) => page.getByText(new RegExp(`^${word} 받는 중$`)).first().waitFor();
    const noOverflow = async (page, label) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `horizontal overflow: ${label}`);

    // 로그인은 한 번: 같은 컨텍스트의 두 화면이 세션을 나눠 쓴다.
    const a = await open();
    await a.waitForURL(/\/login/);
    await a.locator('#login-email').fill(f.manager.email);
    await a.locator('#login-password').fill(FIXTURE_PASSWORD);
    await a.getByRole('button', { name: '로그인', exact: true }).click();
    await a.waitForURL(/\/console\/events\/[^/]+\/operations\?.*desk=/);
    await ready(a, '퇴장');
    const b = await open();
    await ready(b, '퇴장');
    assert.equal(await pressed(b, '퇴장'), 'true');
    pass('two screens open the same exit desk');

    // A가 입장으로 바꾸면 B는 몇 초 안에(15초 주기) 바뀐 방향 확인을 띄운다. 눌러 보지 않아도 따라온다.
    await toggle(a, '입장').click();
    await a.waitForFunction(() => document.querySelector('[data-value="IN"]')?.getAttribute('aria-pressed') === 'true');
    assert.equal(await serverAction(deskId), 'IN');
    const started = Date.now();
    await b.getByText(/이전에 확인한 방향은 퇴장입니다\. 현재 방향은 입장입니다\./).first().waitFor({ timeout: 22000 });
    assert.ok(Date.now() - started < 22000);
    assert.equal(await toggle(b, '퇴장').count(), 0, 'the toggle is hidden while the review is open');
    await noOverflow(b, 'review 1280');
    await b.screenshot({ path: path.join(out, 'b-review-1280.png') });
    pass('the other screen shows the direction review on its own after the desk was switched');

    // 확인하면 B의 토글이 다시 먹는다: 입장→퇴장.
    await b.getByRole('button', { name: /^입장 업무 확인/ }).click();
    await toggle(b, '퇴장').waitFor();
    assert.equal(await pressed(b, '입장'), 'true');
    await toggle(b, '퇴장').click();
    await b.waitForFunction(() => document.querySelector('[data-value="OUT"]')?.getAttribute('aria-pressed') === 'true');
    assert.equal(await serverAction(deskId), 'OUT');
    pass('after confirming, the toggle works on the second screen');

    // 휴대폰 폭(390)에서도 같은 검토가 보인다: A(지금 입장 화면은 오래됨)가 따라온다.
    await a.setViewportSize({ width: 390, height: 844 });
    await a.getByText(/이전에 확인한 방향은 입장입니다\. 현재 방향은 퇴장입니다\./).first().waitFor({ timeout: 22000 });
    await noOverflow(a, 'review 390');
    await a.screenshot({ path: path.join(out, 'a-review-390.png'), fullPage: true });
    pass('the review also shows on a 390px screen');

    // 오래된 화면 C(조회 끔): 서버는 지금 OUT, C는 OUT으로 열렸다가 서버가 IN이 된 상태를 만든다.
    const c = await open({ poll: false });
    const d = await open({ poll: false });
    await ready(c, '퇴장');
    await ready(d, '퇴장');
    await command('desk.save', { id: deskId, name: '감사 동기 데스크', action: 'IN', mode: 'desk', open: true, confirmDirectionChange: true, keepOpen: true });
    // C: 화면이 아는 방향(퇴장)과 같은 쪽을 누르면 요청 없이 끝나지 않고 실제 상태를 읽어 검토를 띄운다.
    await toggle(c, '퇴장').click();
    await c.getByText(/현재 방향은 입장입니다\./).first().waitFor();
    pass('pressing the direction the stale screen already shows re-reads the real state');
    // D: 반대쪽(입장)을 누르면 서버가 거절(409)하고 사유가 보이며 실제 상태로 맞춰진다.
    await toggle(d, '입장').click();
    await d.getByText('데스크 정보가 변경되었습니다. 최신 내용을 확인한 뒤 다시 진행하세요.').first().waitFor();
    await d.getByText(/현재 방향은 입장입니다\./).first().waitFor();
    assert.equal(await serverAction(deskId), 'IN');
    await d.screenshot({ path: path.join(out, 'd-conflict-1280.png') });
    pass('a conflicting switch shows the server message and the real state');

    assert.deepEqual(errors, [], 'no page errors');
    console.log(`Desk direction sync audit: ${count} checks passed`);
  } catch (error) {
    for (const [index, page] of pages.entries()) await page.screenshot({ path: path.join(out, `fail-${index}.png`) }).catch(() => {});
    throw error;
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
