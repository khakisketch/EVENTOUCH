'use strict';

// v1.2 (owner, 2026-12-17): the event menu is the proposal's p21 sidebar (7 groups, 24 rows). This audit opens every row of the
// sidebar at 1440px and of the phone menu at 390px by clicking it, and checks what a person would see: the screen opens (no error
// boundary, no 404), its h1 is the row name, the row is the active one (aria-current), the page does not overflow sideways, and no
// row is a dead link. Names, order and routes come from the menu module (ui-journey-helpers menuGroups), not from this file.
// Screenshots (sidebar, phone menu, a few screens) land under the capture root and are meant to be looked at.
// Posture: isolated fixture and mock messaging, nothing real is touched.

for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { menuGroups, menuTitle, menuPath } = require('./ui-journey-helpers.cjs');

const out = process.env.EVENTOUCH_CAPTURE_ROOT
  ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'menu-nav')
  : defaultCaptureDir(`menu-nav-${runStamp()}`);
const ALL_FEATURES = ['poll', 'quiz', 'qa', 'draw', 'survey', 'stamp', 'photo', 'board', 'venue', 'screen', 'reward'];
const SHOT_ROWS = new Set(['overview', 'participantOnsite', 'operations', 'programsDraw', 'messageTemplates', 'boothsStaff', 'contentProgram', 'attendeePage', 'photos']);

async function main() {
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const errors = [];
  const checked = [];
  try {
    const command = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command: 'event.features', payload: { features: ALL_FEATURES } },
    });
    assert.ok(command.status >= 200 && command.status < 300, JSON.stringify(command));
    const ownerCookie = await f.helpers.sessionCookie(f.harness, `audit-owner-${f.suffix}`);
    browser = await launchBrowser();
    const context = await browser.newContext();
    await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(ownerCookie.slice('etko_session='.length)), url: f.baseUrl }]);
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    const groups = menuGroups();
    const rows = groups.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label, groupId: group.id })));
    assert.equal(rows.length, 24, 'the menu module holds 24 rows');

    for (const phone of [false, true]) {
      const width = phone ? 390 : 1440;
      await page.setViewportSize({ width, height: phone ? 844 : 900 });
      await page.goto(`${f.baseUrl}${menuPath('overview', f.eventId)}`, { waitUntil: 'networkidle' });
      const container = phone ? '#console-global-menu' : '#console-rail-nav';
      const openMenu = async () => {
        if (!phone) return;
        const trigger = page.getByRole('button', { name: '메뉴', exact: true });
        if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
        await page.locator(`${container} [data-menu-group]`).first().waitFor({ state: 'visible' });
      };
      await openMenu();
      // The menu draws exactly the module's groups and rows, in order, with the group names as labelled groups.
      const drawn = await page.locator(`${container} [data-menu-group]`).evaluateAll((els) => els.map((el) => ({
        label: (el.querySelector('.nav-section-label, .console-menu-hub')?.textContent || '').trim(),
        rows: [...el.querySelectorAll('a')].map((a) => ({ text: a.textContent.trim().replace(/\s+/gu, ' '), href: a.getAttribute('href') })),
      })));
      try {
        assert.deepEqual(drawn.map((group) => group.label), groups.map((group) => group.label), `${width}: group names`);
        for (const [index, group] of groups.entries()) {
          assert.equal(drawn[index].rows.length, group.items.length, `${width}: ${group.label} row count`);
          group.items.forEach((item, at) => {
            const row = drawn[index].rows[at];
            assert.ok(row.text.includes(item.label), `${width}: ${group.label} row ${at} is ${item.label} (saw ${row.text})`);
            assert.equal(row.href.split('#')[0].split('?')[0], menuPath(item.pageId, f.eventId), `${width}: ${item.label} href`);
          });
        }
      } catch (error) { errors.push(error.message); }
      await page.screenshot({ path: path.join(out, phone ? 'menu-phone-390.png' : 'menu-sidebar-1440.png'), fullPage: false });

      for (const row of rows) {
        const id = `${width}/${row.label}`;
        try {
          await page.goto(`${f.baseUrl}${menuPath('overview', f.eventId)}`, { waitUntil: 'networkidle' });
          await openMenu();
          const link = page.locator(`${container} [data-menu-group="${row.groupId}"] a`).filter({ hasText: row.label }).first();
          await link.waitFor({ state: 'visible' });
          const expected = menuPath(row.pageId, f.eventId);
          if (row.pageId === 'overview') await link.click(); else await Promise.all([page.waitForURL((url) => url.pathname === expected, { timeout: 30000 }), link.click()]);
          await page.waitForLoadState('networkidle');
          const h1 = page.locator('main h1').first();
          await h1.waitFor({ state: 'visible', timeout: 30000 });
          const title = (await h1.textContent()).trim();
          // The dashboard's h1 is the event name (its row is 참가자 현황, shown as the active row and the 현황 tab).
          if (row.pageId === 'overview') assert.ok(await page.getByRole('link', { name: phone ? '기간 분석 열기' : '기간 분석', exact: true }).first().isVisible(), `${id}: 현황 | 기간 분석 switch (a body link on phones)`);
          else assert.equal(title, menuTitle(row.pageId), `${id}: h1`);
          const body = await page.locator('main').innerText();
          assert.ok(!/찾을 수 없|문제가 생겼|다시 시도해 주세요|404/u.test(body.slice(0, 400)), `${id}: error screen: ${body.slice(0, 120)}`);
          // 참가자 등록(현장 등록) opens its add form as a modal (the page behind is inert): close it first, as a person would.
          if (row.pageId === 'participantOnsite') { await page.waitForTimeout(800); await page.screenshot({ path: path.join(out, `${row.pageId}-${width}-form.png`) }); await page.keyboard.press('Escape'); await page.waitForTimeout(600); }
          await openMenu();
          const active = await page.locator(`${container} a[aria-current="page"]`).evaluateAll((els) => els.map((el) => el.textContent.trim().replace(/\s+/gu, ' ')));
          assert.equal(active.length, 1, `${id}: one active row (saw ${JSON.stringify(active)})`);
          assert.ok(active[0].includes(row.label), `${id}: the active row is itself (saw ${active[0]})`);
          if (phone) await page.keyboard.press('Escape');
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${id}: sideways overflow`);
          if (SHOT_ROWS.has(row.pageId)) await page.screenshot({ path: path.join(out, `${row.pageId}-${width}.png`), fullPage: false });
          checked.push(id);
        } catch (error) { errors.push(`${id}: ${error.message.split('\n').slice(0, 8).join(' | ')}`); }
      }
    }
    if (errors.length) throw new Error(errors.join('\n'));
    console.log(`web-menu-nav-audit: ${checked.length} row visits ok (24 rows x 1440 and 390); captures in ${out}`);
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
