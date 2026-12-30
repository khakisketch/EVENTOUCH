'use strict';

// 같은 데스크를 두 화면에서 열었을 때(탭 둘, 노트북과 휴대폰) 한쪽이 입장/퇴장을 바꾸면 다른 쪽도 따라온다
// (docs/design-decisions.md HD8). 실제 빌드·API·브라우저로 본다.
// 접수 설정에서 데스크 방향을 바꾸면 열린 화면이 15초 안에 「바뀐 방향 확인」을 띄우고, 오래된 화면(조회를 끈 C·D)도 누르면 실제 상태로 맞춰진다.
// 화면의 입장/퇴장 전환은 그 노트북만 옮긴다(HD9): 노트북 1·2가 같은 데스크에 있어도 2의 전환·스캔이 1을 멈추지 않고, 「최근 처리」에는 두 노트북이 찍은 것 가운데 그 화면이 받는 쪽만 나온다(HD12, HD14). 실제 프린터·스캐너는 쓰지 않는다.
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
      // 조회를 끈 화면: 바뀐 판 확인(HD10)과 15초 주기와 focus/visibility 알림을 없애 "오래된 화면"을 만든다.
      if (!poll) await page.addInitScript(() => {
        const native = window.setInterval.bind(window);
        window.setInterval = (fn, ms, ...rest) => (ms === 15000 ? 0 : native(fn, ms, ...rest));
        const add = window.addEventListener.bind(window);
        window.addEventListener = (type, ...rest) => (type === 'focus' ? undefined : add(type, ...rest));
      });
      if (!poll) await page.route('**/api/events/*/version', (route) => route.abort());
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

    const edit = (action) => command('desk.save', { id: deskId, name: '감사 동기 데스크', action, mode: 'desk', open: true, confirmDirectionChange: true, keepOpen: true });
    // 접수 설정에서 입장으로 바꾸면 B는 몇 초 안에(15초 주기) 바뀐 방향 확인을 띄운다. 눌러 보지 않아도 따라온다.
    await edit('IN');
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
    assert.equal(await serverAction(deskId), 'IN', 'the shared desk keeps its direction');
    assert.notEqual(new URL(b.url()).searchParams.get('desk'), deskId, 'the screen moved to an exit desk');
    pass('after confirming, the toggle works on the second screen and leaves the shared desk alone');

    // 휴대폰 폭(390)에서도 같은 검토가 보인다: A(퇴장으로 열었던 화면)가 따라온다.
    await a.setViewportSize({ width: 390, height: 844 });
    await a.getByText(/이전에 확인한 방향은 퇴장입니다\. 현재 방향은 입장입니다\./).first().waitFor({ timeout: 22000 });
    await noOverflow(a, 'review 390');
    await a.screenshot({ path: path.join(out, 'a-review-390.png'), fullPage: true });
    pass('the review also shows on a 390px screen');

    await edit('OUT');
    // 오래된 화면 C(조회 끔): 서버는 지금 OUT, C는 OUT으로 열렸다가 서버가 IN이 된 상태를 만든다.
    const c = await open({ poll: false });
    const d = await open({ poll: false });
    await ready(c, '퇴장');
    await ready(d, '퇴장');
    await edit('IN');
    // C: 화면이 아는 방향(퇴장)과 같은 쪽을 누르면 요청 없이 끝나지 않고 실제 상태를 읽어 검토를 띄운다.
    await toggle(c, '퇴장').click();
    await c.getByText(/현재 방향은 입장입니다\./).first().waitFor();
    pass('pressing the direction the stale screen already shows re-reads the real state');
    // D: 반대쪽(입장)을 눌러도 데스크가 이미 입장이므로 아무것도 저장하지 않고 실제 상태를 확인하게 한다.
    await toggle(d, '입장').click();
    await d.getByText(/현재 방향은 입장입니다\./).first().waitFor();
    assert.equal(await serverAction(deskId), 'IN');
    await d.screenshot({ path: path.join(out, 'd-conflict-1280.png') });
    pass('a switch on a stale screen shows the real state and saves nothing');

    // HD9: 노트북 두 대(저장소가 서로 다른 두 컨텍스트)가 메뉴로 같은 화면을 연다.
    const people = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.participants.filter((person) => person.status === 'APPROVED' && !person.inside);
    const cookies = await context.cookies();
    const laptop = async () => {
      const own = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
      await own.addCookies(cookies);
      const page = await own.newPage();
      pages.push(page);
      page.setDefaultTimeout(15000);
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/operations`, { waitUntil: 'networkidle' });
      await ready(page, '입장');
      return page;
    };
    const scan = async (page, person, kicker) => {
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
      await page.keyboard.type(person.ticket);
      await page.keyboard.press('Enter');
      const result = page.getByRole('region', { name: '스캔 결과', exact: true });
      await result.getByText(kicker, { exact: true }).waitFor();
      await result.getByText(person.name, { exact: true }).first().waitFor();
    };
    const done = async (page, word) => {
      for (const name of ['인쇄 없이 다음', '다음 참가자']) { const button = page.getByRole('button', { name }); if (await button.count()) { await button.first().click(); break; } }
      await ready(page, word);
    };
    /** 「최근 처리」의 줄: 이름과 한 일. */
    const recent = (page) => page.getByRole('list', { name: '최근 처리 목록', exact: true }).getByRole('listitem').evaluateAll((rows) => rows.map((row) => `${row.querySelector('strong').textContent} ${row.querySelector('[data-recent-result]').textContent}`));
    const one = await laptop();
    const two = await laptop();
    const deskOf = (page) => new URL(page.url()).searchParams.get('desk');
    assert.equal(deskOf(one), deskOf(two), 'both start at the same entry desk');
    const shared = deskOf(one);
    await scan(two, people[0], '입장 처리됨');
    await done(two, '입장');
    await toggle(two, '퇴장').click();
    await ready(two, '퇴장');
    assert.equal(await serverAction(shared), 'IN');
    await scan(two, people[0], '퇴장 처리됨');
    await one.waitForTimeout(17000); // 노트북 1이 조용히 다시 읽을 때(15초)까지 기다린다.
    await ready(one, '입장');
    assert.equal(await one.getByText(/현재 방향은/).count(), 0, 'laptop 1 is asked nothing');
    // HD14: 입장을 받는 노트북에는 다른 노트북이 입장시킨 사람까지 입장만, 퇴장을 받는 노트북에는 퇴장만 나온다.
    assert.deepEqual(await recent(one), [`${people[0].name} 입장`], 'laptop 1 takes 입장 and lists the 입장 made on laptop 2');
    assert.deepEqual(await recent(two), [`${people[0].name} 퇴장`], 'laptop 2 takes 퇴장 and lists the 퇴장 only');
    await one.screenshot({ path: path.join(out, 'laptop-1-1366.png') });
    await two.screenshot({ path: path.join(out, 'laptop-2-1366.png') });
    await scan(one, people[1], '입장 처리됨');
    assert.ok(!(await two.getByRole('region', { name: '스캔 결과', exact: true }).innerText().catch(() => '')).includes(people[1].name), 'the result stays on the laptop that scanned');
    pass('a switch and scans on laptop 2 do not stop laptop 1, and laptop 1 keeps scanning');

    await done(two, '퇴장');
    await two.goto(`${f.baseUrl}/console/events/${f.eventId}/operations`, { waitUntil: 'networkidle' });
    await ready(two, '퇴장');
    assert.deepEqual(await recent(two), [`${people[0].name} 퇴장`]);
    await toggle(two, '입장').click();
    await ready(two, '입장');
    assert.equal(deskOf(two), shared);
    assert.deepEqual(await recent(two), [`${people[1].name} 입장`, `${people[0].name} 입장`], 'pressing 입장 shows the people who came in, from both laptops');
    pass('laptop 2 comes back to its own exit desk from the menu, and back to its entry desk with one press');

    assert.deepEqual(errors, [], 'no page errors');
    console.log(`Desk direction sync audit: ${count} checks passed`);
  } catch (error) {
    for (const [index, page] of pages.entries()) await page.screenshot({ path: path.join(out, `fail-${index}.png`) }).catch(() => {});
    throw error;
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
