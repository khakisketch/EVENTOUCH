'use strict';

// 다른 노트북에서 바뀐 내용이 새로고침 없이 나오는지 본다(docs/design-decisions.md HD10). 실제 빌드·API·브라우저를 쓴다.
// 「노트북 2」가 한 화면씩 열어 두고 아무것도 누르지 않는다. 「노트북 1」의 스캔과 다른 기기의 명령(API)이 LIMIT_MS 안에 그 화면들에 나와야 한다.
// 입력 중이거나 팝업이 열린 화면은 움직이지 않고, 끝나면 그때 따라온다. 실제 스캐너·문자는 쓰지 않는다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, FIXTURE_PASSWORD } = require('./audit-fixture.cjs');

const LIMIT_MS = 6000;

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'live-sync'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const pages = new Map();
  const errors = [];
  let count = 0;
  const pass = (name) => { count += 1; console.log(`ok ${count} ${name}`); };
  try {
    const command = async (name, payload) => {
      const response = await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/commands`, {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: f.manager.cookie, origin: f.harness.baseUrl },
        body: JSON.stringify({ commandId: `live-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, command: name, payload }),
      });
      const json = await response.json();
      assert.ok(response.status < 300, `${name}: ${response.status} ${JSON.stringify(json)}`);
      return json;
    };
    await f.harness.database.query(`UPDATE events SET payload=jsonb_set(payload,'{features}',(payload->'features')||'["stamp","survey"]'::jsonb), revision=revision+1 WHERE id=$1`, [f.eventId]);
    await command('desk.save', { name: '감사 실시간 데스크', action: 'IN', mode: 'desk', open: true });
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    browser = await launchBrowser();
    const size = { viewport: { width: 1366, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' };
    const laptop1 = await browser.newContext(size);
    const laptop2 = await browser.newContext(size);
    const open = async (context, key, address) => {
      const page = await context.newPage();
      pages.set(key, page);
      page.setDefaultTimeout(15000);
      page.on('pageerror', (error) => errors.push(`${key}: ${error.message}`));
      await page.goto(`${base}${address}`, { waitUntil: 'networkidle' });
      return page;
    };
    const one = await open(laptop1, 'one', '/operations');
    await one.waitForURL(/\/login/);
    await one.locator('#login-email').fill(f.manager.email);
    await one.locator('#login-password').fill(FIXTURE_PASSWORD);
    await one.getByRole('button', { name: '로그인', exact: true }).click();
    await one.getByText(/^입장 받는 중$/).first().waitFor();
    await laptop2.addCookies(await laptop1.cookies());

    // 노트북 2: 화면을 열어 두기만 한다.
    const screens = { entry: '/operations', roster: '/participants', home: '', booths: '/booths', notices: '/content', programs: '/programs?view=all', setup: '/operations?setup=1' };
    await Promise.all(Object.entries(screens).map(([key, address]) => open(laptop2, key, address)));
    await pages.get('entry').getByText(/^입장 받는 중$/).first().waitFor();
    for (const page of pages.values()) await page.evaluate(() => { window.__neverReloaded = true; });
    const text = (key) => pages.get(key).locator('main').innerText();
    /** Waits until the untouched screen shows (or stops showing) something; answers how long it took. */
    const appears = async (key, test, label) => {
      const started = Date.now();
      while (!test(await text(key))) {
        assert.ok(Date.now() - started < LIMIT_MS, `${key}: ${label} did not show within ${LIMIT_MS} ms`);
        await pages.get(key).waitForTimeout(100);
      }
      return Date.now() - started;
    };
    const took = [];

    // 1. 노트북 1의 스캔 → 노트북 2의 입장 화면·명단·행사 홈.
    const inside = (value) => Number(/(\d+)\s*명이 지금 행사장 안에/u.exec(value)?.[1] ?? NaN);
    const before = { entry: await text('entry'), roster: await text('roster'), home: await text('home') };
    const person = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.participants.find((item) => item.status === 'APPROVED' && !item.inside);
    await one.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
    await one.keyboard.type(person.ticket);
    await one.keyboard.press('Enter');
    await one.getByRole('region', { name: '스캔 결과', exact: true }).getByText('입장 처리됨', { exact: true }).waitFor();
    took.push(...await Promise.all([
      appears('entry', (now) => inside(now) === inside(before.entry) + 1, 'the number inside'),
      appears('roster', (now) => now !== before.roster, 'the entry in the roster'),
      appears('home', (now) => /참가 확정\s*\d+명 중 1명 입장/u.test(now), 'the number admitted'),
    ]));
    assert.ok(!(await pages.get('entry').getByRole('region', { name: '데스크 현황' }).first().innerText()).includes(person.name), 'laptop 2 still lists only its own scans');
    await pages.get('entry').getByText(/^입장 받는 중$/).first().waitFor();
    pass('a scan on laptop 1 changes the numbers, the roster and the event home on laptop 2 by itself');

    // 2. 다른 기기에서 만든 부스·공지·프로그램·데스크·참가자.
    await Promise.all([
      command('booth.save', { name: '실시간 부스', status: 'OPEN', capacity: 0, limit: 1 }).then(() => command('notice.save', { title: '실시간 공지', body: '합성 안내', mode: 'draft' }))
        .then(() => command('module.save', { type: 'survey', title: '실시간 설문', questions: '합성 문항' })).then(() => command('desk.save', { name: '실시간 퇴장 데스크', action: 'OUT', mode: 'desk', open: true }))
        .then(() => command('participant.create', { name: '실시간참가자', company: '합성 소속', phone: '01094860001' })),
      appears('booths', (now) => now.includes('실시간 부스'), 'the new booth').then((ms) => took.push(ms)),
      appears('notices', (now) => now.includes('실시간 공지'), 'the new notice').then((ms) => took.push(ms)),
      appears('programs', (now) => now.includes('실시간 설문'), 'the new program').then((ms) => took.push(ms)),
      appears('setup', (now) => now.includes('실시간 퇴장 데스크'), 'the new desk').then((ms) => took.push(ms)),
      appears('roster', (now) => now.includes('실시간참가자'), 'the new participant').then((ms) => took.push(ms)),
    ]);
    pass('a booth, notice, program, desk and participant made elsewhere show up on the open screens by themselves');

    // 3. 팝업이 열린 화면은 그대로 두고, 닫으면 따라온다.
    const roster = pages.get('roster');
    await roster.getByRole('button', { name: /참가자 추가/ }).first().click();
    const dialog = roster.locator('[aria-modal="true"]').first();
    await dialog.waitFor();
    const field = dialog.locator('input:visible').first();
    await field.fill('작성 중인 이름');
    await command('participant.create', { name: '팝업뒤참가자', company: '합성 소속', phone: '01094860002' });
    await roster.waitForTimeout(3500);
    assert.equal(await field.inputValue(), '작성 중인 이름', 'typed input stays');
    assert.ok(!(await text('roster')).includes('팝업뒤참가자'), 'the list does not move behind an open popup');
    await field.fill('');
    await roster.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    took.push(await appears('roster', (now) => now.includes('팝업뒤참가자'), 'the change held back by the popup'));
    pass('an open popup and typed input are left alone, and the change shows once the popup is closed');

    // 4. 어느 화면도 새로고침되지 않았고, 누르라는 안내도 없다.
    for (const [key, page] of pages) {
      assert.equal(await page.evaluate(() => window.__neverReloaded), true, `${key} was never reloaded`);
      assert.equal(await page.getByText('다른 작업의 변경이 있을 수 있습니다', { exact: false }).count(), 0, `${key} asks for no press`);
    }
    await Promise.all(['entry', 'roster', 'home', 'booths'].map((key) => pages.get(key).screenshot({ path: path.join(out, `${key}-1366.png`) })));
    pass('no screen was reloaded and none asks the operator to press for the latest content');

    assert.deepEqual(errors, [], 'no page errors');
    console.log(`slowest ${Math.max(...took)} ms, all ${took.map(Math.round).join(', ')}`);
    console.log(`Live sync audit: ${count} checks passed`);
  } catch (error) {
    for (const [key, page] of pages) await page.screenshot({ path: path.join(out, `fail-${key}.png`) }).catch(() => {});
    throw error;
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
