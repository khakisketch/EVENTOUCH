'use strict';
// Browser regression for console navigation (2026-12-08, docs/design-decisions.md N1-N12), isolated fixture and synthetic data only:
//  - a pressed link keeps the previous screen (no generic skeleton, no route-level fallback) while its move is slow;
//  - the pending cue (a thin bar on the pressed link + one status sentence in the shell's live region) appears only after 150ms,
//    also with reduced motion, and never changes the link's name;
//  - tab segments and the event switcher carry the same cue, and the switcher stays open until the address changes;
//  - a confirmed draft leave freezes the screen being left (inert) until the address changes, asks once, and a declined
//    leave leaves the draft editable and untouched.
// Every check runs at 1440 and 390. Moves are slowed by holding the router's own RSC requests (not prefetches) for DELAY ms.
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { menuTitle, pageTitle } = require('./ui-journey-helpers.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

const DELAY = 900;
const VIEWPORTS = [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]];

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'nav-pending');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  const results = [];
  const check = (name, ok) => { results.push([name, Boolean(ok)]); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
  let browser;
  try {
    const otherId = `audit-nav-${fixture.suffix}`;
    await fixture.helpers.insertEvent(fixture.harness.database, {
      orgId: fixture.helpers.LEGACY_ORG, id: otherId, slug: `nav-${fixture.suffix}`,
      payload: { id: otherId, slug: `nav-${fixture.suffix}`, name: '이동 확인 포럼', stage: 'READY', date: '2027-03-05', start: '09:30', end: '17:00', capacity: 120, features: ['venue'] },
      workspace: fixture.helpers.emptyWorkspace(),
    });
    await fixture.helpers.insertMembership(fixture.harness.database, fixture.manager.id, otherId, ['all']);
    const base = `/console/events/${fixture.eventId}`;
    browser = await launchBrowser();

    // One context per run: `state.delay` holds the router's RSC fetches; the init script records when a link first shows its cue.
    const open = async (viewport, { reducedMotion = 'no-preference', pathName }) => {
      const context = await browser.newContext({ viewport, reducedMotion });
      await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
      const state = { delay: 0 };
      await context.route('**/*', async (route) => {
        const headers = route.request().headers();
        if (state.delay && headers.rsc === '1' && !headers['next-router-prefetch']) await new Promise((resolve) => setTimeout(resolve, state.delay));
        await route.continue().catch(() => {});
      });
      await context.addInitScript(() => {
        window.__nav = { click: 0, firstPending: 0, pendingSeen: 0 };
        document.addEventListener('click', () => { window.__nav.click = performance.now(); window.__nav.firstPending = 0; }, true);
        new MutationObserver((records) => {
          for (const record of records) {
            if (record.attributeName === 'data-pending' && record.target.getAttribute('data-pending') === 'true') {
              window.__nav.pendingSeen += 1;
              if (!window.__nav.firstPending) window.__nav.firstPending = performance.now();
            }
          }
        }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-pending'] });
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${fixture.baseUrl}${pathName}`, { waitUntil: 'networkidle' });
      return { context, page, state, errors };
    };
    const menuLink = async (page, label, href) => {
      if (label === 'mobile') {
        const target = page.locator(`#console-global-menu a[href="${href}"]`).first();
        const menu = page.getByRole('button', { name: '메뉴', exact: true });
        // The drawer may still be open from the press before: pressing the menu button again would close it.
        if (!(await target.isVisible().catch(() => false)) && await menu.isVisible().catch(() => false)) await menu.click();
        return target;
      }
      return page.locator(`.desktop-side-nav a[href="${href}"]`).first();
    };
    // The bar is absolutely placed: it is inside the pressed link only if the link anchors it (a link that does not would let
    // the bar land against some far ancestor). Measured, not read from the stylesheet.
    const insideLink = async (link) => {
      const box = await link.boundingBox();
      const bar = await link.locator('.nav-link-pending').first().boundingBox();
      return Boolean(box && bar && bar.width > 0 && bar.height > 0 && bar.x >= box.x - 1 && bar.y >= box.y - 1 &&
        bar.x + bar.width <= box.x + box.width + 1 && bar.y + bar.height <= box.y + box.height + 1);
    };
    const heading = (page) => page.locator('main h1').first().innerText();
    const status = (page) => page.locator('#console-nav-status').innerText();
    const pendingBars = (page) => page.locator('.nav-link-pending[data-pending="true"]').count();

    for (const [label, viewport] of VIEWPORTS) {
      // 1. Menu link: slow move keeps the previous screen; the cue waits 150ms; fast moves never show it.
      for (const [mode, reducedMotion, delay] of [['default speed', 'no-preference', 0], ['slow', 'no-preference', DELAY], ['slow, reduced motion', 'reduce', DELAY]]) {
        const { context, page, state, errors } = await open(viewport, { reducedMotion, pathName: base });
        const before = await heading(page);
        const target = `${base}/participants`;
        const link = await menuLink(page, label, target);
        const name = await link.innerText();
        state.delay = delay;
        await link.click();
        if (delay) {
          await page.waitForTimeout(450);
          const midHeading = await heading(page);
          const midText = await page.locator('main').innerText();
          check(`${label} ${mode}: the previous screen stays while the move is slow (no generic skeleton, URL unchanged)`,
            midHeading === before && !midText.includes('화면을 불러오고 있습니다') && page.url().endsWith(base));
          check(`${label} ${mode}: the shell announces the move once, and the link's name is unchanged`,
            (await status(page)) === '화면을 불러오는 중' && (label === 'mobile' || (await link.innerText()) === name));
          if (label === 'desktop') check(`${label} ${mode}: the pending bar sits inside the pressed menu link (measured)`, await insideLink(link));
          if (label === 'desktop') check(`${label} ${mode}: the pressed link draws its pending bar`, await link.locator('.nav-link-pending[data-pending="true"]').count() === 1);
          const lead = await page.evaluate(() => window.__nav.firstPending - window.__nav.click);
          check(`${label} ${mode}: the cue appeared no sooner than 150ms after the press (${Math.round(lead)}ms)`, lead >= 140 && lead < DELAY);
          await page.screenshot({ path: path.join(out, `pending-${label}-${mode.replace(/\W+/g, '-')}.png`) });
        }
        await page.waitForURL(new RegExp(`${target}$`), { timeout: 20000 });
        await page.locator('main h1').first().waitFor();
        await page.waitForTimeout(300);
        check(`${label} ${mode}: after the move the cue and the announcement are gone`, (await pendingBars(page)) === 0 && (await status(page)) === '');
        if (!delay) check(`${label} ${mode}: a move that finishes quickly shows no cue or shows it only briefly`, (await page.evaluate(() => window.__nav.pendingSeen)) <= 1);
        check(`${label} ${mode}: no page errors`, errors.length === 0);
        await context.close();
      }

      // 2. A tab segment carries the same cue.
      {
        const { context, page, state } = await open(viewport, { pathName: `${base}/form` });
        // v1.2: 참가 접수 is the second tab of 참가자 양식 설정 (신청 양식 | 참가 접수).
        const segment = page.locator(`nav[aria-label="${menuTitle('form')} 화면"] a`, { hasText: pageTitle('participantRegistration') });
        await segment.waitFor({ timeout: 15000 });
        const name = await segment.innerText();
        state.delay = DELAY;
        await segment.click();
        await page.waitForTimeout(450);
        check(`${label}: a tab segment's bar sits inside the pressed segment (measured)`, await insideLink(segment));
        check(`${label}: a tab segment shows the pending bar, keeps its name and the previous screen`,
          await segment.locator('.nav-link-pending[data-pending="true"]').count() === 1 && (await segment.innerText()) === name && page.url().endsWith('/form'));
        await page.waitForURL(/\/participants\/registration$/, { timeout: 20000 });
        await context.close();
      }

      // 3. Event switcher: the list stays open (with the cue on the chosen event) until the address changes, then closes.
      {
        const { context, page, state } = await open(viewport, { pathName: `${base}/participants` });
        const menu = page.getByRole('button', { name: '메뉴', exact: true });
        if (await menu.isVisible().catch(() => false)) await menu.click();
        await page.getByRole('button', { name: /행사 바꾸기/ }).first().click();
        const panel = page.getByRole('navigation', { name: '행사 바꾸기', exact: true });
        const item = panel.getByRole('link', { name: /이동 확인 포럼/ });
        await item.waitFor({ timeout: 15000 });
        if (label === 'mobile') {
          // P1-5: the phone drawer's list is unchanged by the desktop popover look (no edge, no shadow, no hairline, flat panel).
          const drawer = await panel.evaluate((nav) => {
            const style = getComputedStyle(nav);
            const row = nav.querySelector('a[href]:not([aria-current="true"])');
            const all = nav.querySelector('a[href="/console"]');
            return { position: style.position, border: style.borderTopWidth, shadow: style.boxShadow, radius: style.borderTopLeftRadius, allLine: getComputedStyle(all).borderTopWidth, rowEdge: getComputedStyle(row).borderTopColor, rowRadius: getComputedStyle(row).borderTopLeftRadius };
          });
          check(`mobile drawer list: flat inline panel, no edge, no shadow, no hairline above 전체 행사 목록, cards keep the --line edge (${JSON.stringify(drawer)})`,
            drawer.position === 'static' && drawer.border === '0px' && drawer.shadow === 'none' && drawer.radius === '0px' && drawer.allLine === '0px' && drawer.rowEdge === 'rgb(229, 229, 231)');
        }
        state.delay = DELAY;
        await item.click();
        await page.waitForTimeout(450);
        check(`${label}: the event switcher's bar sits inside the chosen event's row (measured)`, await insideLink(item));
        check(`${label}: the event switcher stays open with the cue on the chosen event while the move is slow`,
          await panel.count() === 1 && await item.locator('.nav-link-pending[data-pending="true"]').count() === 1 && page.url().includes(fixture.eventId));
        await page.waitForURL(new RegExp(`/console/events/${otherId}/participants`), { timeout: 20000 });
        await page.waitForTimeout(300);
        check(`${label}: the event switcher closes once the address has changed`, await panel.count() === 0);
        await context.close();
      }

      // 4. Draft guard: confirmed leave freezes the old screen and asks once; a declined leave changes nothing.
      // The message compose screen holds a plain inline field; its back link is the way out (a link inside the frozen screen).
      {
        const { context, page, state, errors } = await open(viewport, { pathName: `${base}/messages/compose` });
        const dialogs = [];
        let answer = 'dismiss';
        page.on('dialog', async (dialog) => { dialogs.push(dialog.message()); if (answer === 'accept') await dialog.accept(); else await dialog.dismiss(); });
        const field = page.locator('main textarea').first();
        await field.waitFor({ state: 'visible', timeout: 20000 });
        await field.click(); await field.type('초안 확인');
        const draftValue = await field.inputValue();
        // Desktop leaves by the screen's own back link (inside the screen that freezes); the phone hides it and leaves by the menu.
        const leave = () => label === 'desktop' ? page.locator(`main a[href="${base}/messages"]`).first() : menuLink(page, label, `${base}/participants`);
        await (await leave()).click();
        await page.waitForTimeout(300);
        check(`${label}: declining the leave keeps the screen editable and the draft untouched`,
          dialogs.length === 1 && page.url().endsWith('/messages/compose') && await page.locator('.console-route-content[inert]').count() === 0 &&
          (await field.inputValue()) === draftValue);
        await field.type('1');
        check(`${label}: ...and typing still works after declining`, (await field.inputValue()) === `${draftValue}1`);
        answer = 'accept';
        state.delay = DELAY + 600;
        await (await leave()).click();
        await page.waitForTimeout(500);
        const frozen = await page.evaluate(() => {
          const input = document.querySelector('main textarea');
          return { inert: document.querySelector('.console-route-content')?.hasAttribute('inert') === true, fieldFrozen: Boolean(input?.closest('[inert]')), value: input?.value };
        });
        check(`${label}: after a confirmed leave the screen being left is frozen, with its draft unchanged, while the move is slow`,
          dialogs.length === 2 && frozen.inert && frozen.fieldFrozen && page.url().endsWith('/messages/compose'));
        await page.keyboard.type('99');
        check(`${label}: typing during the freeze reaches nothing`, (await page.evaluate(() => document.querySelector('main textarea')?.value)) === frozen.value);
        await page.screenshot({ path: path.join(out, `frozen-${label}.png`) });
        const other = await menuLink(page, label, label === 'desktop' ? `${base}/participants` : `${base}/messages`);
        await other.click();
        await page.waitForTimeout(200);
        check(`${label}: a link pressed during the freeze is the newer target and asks nothing more`, dialogs.length === 2);
        await page.waitForURL((url) => !url.pathname.endsWith('/compose'), { timeout: 25000 });
        await page.waitForTimeout(800);
        check(`${label}: once the address has changed the new screen is live (not frozen)`, await page.locator('.console-route-content[inert]').count() === 0);
        check(`${label}: no page errors during the draft checks`, errors.length === 0);
        await context.close();
      }
    }

    // 5. Desktop popovers (docs/design-decisions.md P1, P2): edge and lift, keyboard, short screen, re-read on every opening.
    {
      for (let index = 1; index <= 7; index += 1) {
        const id = `audit-nav-many-${index}-${fixture.suffix}`;
        await fixture.helpers.insertEvent(fixture.harness.database, {
          orgId: fixture.helpers.LEGACY_ORG, id, slug: id,
          payload: { id, slug: id, name: `이동 확인 행사 ${index}`, stage: index % 2 ? 'READY' : 'ENDED', date: '2027-04-05', start: '09:30', end: '17:00', capacity: 50, features: ['venue'] },
          workspace: fixture.helpers.emptyWorkspace(),
        });
        await fixture.helpers.insertMembership(fixture.harness.database, fixture.manager.id, id, ['all']);
      }
      const { context, page, state, errors } = await open({ width: 1440, height: 900 }, { reducedMotion: 'reduce', pathName: `/console/events/${otherId}/participants` });
      const trigger = page.getByRole('button', { name: /행사 바꾸기/ }).first();
      const panel = page.getByRole('navigation', { name: '행사 바꾸기', exact: true });
      await trigger.waitFor({ timeout: 20000 });
      // Keyboard open: focus moves into the list (search field first, since there are more than six events); Escape returns it.
      await trigger.focus();
      await page.keyboard.press('Enter');
      await panel.locator('input[type=search]').waitFor({ timeout: 15000 });
      await page.waitForTimeout(200);
      check('desktop popover: opening by keyboard moves focus to the search field', await page.evaluate(() => document.activeElement?.matches('nav[aria-label="행사 바꾸기"] input[type=search]')));
      await page.keyboard.press('Escape');
      check('desktop popover: Escape closes it and returns focus to the card', await panel.count() === 0 && await trigger.evaluate((e) => e === document.activeElement));
      // Tab past the last row and Shift+Tab before the first hand focus back to the card (no trap).
      await page.keyboard.press('Enter');
      await panel.locator('input[type=search]').waitFor();
      await page.waitForTimeout(200);
      await panel.locator('a[href]').last().focus();
      await page.keyboard.press('Tab');
      check('desktop popover: Tab past the last link closes it and returns focus to the card', await panel.count() === 0 && await trigger.evaluate((e) => e === document.activeElement));
      await page.keyboard.press('Enter');
      await panel.locator('input[type=search]').waitFor();
      await page.waitForTimeout(200);
      await page.keyboard.press('Shift+Tab');
      check('desktop popover: Shift+Tab before the first field closes it and returns focus to the card', await panel.count() === 0 && await trigger.evaluate((e) => e === document.activeElement));
      // Mouse open: edge, lift, hairline above the directory link, hover on a card that is not the current one.
      await trigger.click();
      await panel.locator('a[href]').first().waitFor();
      const look = await page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="행사 바꾸기"]');
        const style = getComputedStyle(nav);
        const all = nav.querySelector('a[href="/console"]');
        return { border: style.borderTopColor, shadow: style.boxShadow, allLine: getComputedStyle(all).borderTopWidth, overflow: style.overflowY };
      });
      check(`desktop popover: its edge is stepped past --line (${look.border}) and it carries the raised shadow`, look.border !== 'rgb(229, 229, 231)' && look.shadow !== 'none' && look.allLine === '1px');
      const other = panel.locator('a[href]:not([aria-current="true"])').first();
      await other.hover();
      check('desktop popover: a card that is not the current event gets the stronger edge on hover', await other.evaluate((e) => getComputedStyle(e).borderTopColor) === 'rgb(138, 147, 159)');
      await page.screenshot({ path: path.join(out, 'popover-desktop-1440.png') });
      // Short screen: only the list scrolls; the search field and the directory link stay inside the window; the current event is in view.
      await page.setViewportSize({ width: 1440, height: 520 });
      await page.keyboard.press('Escape');
      await trigger.click();
      await panel.locator('a[href]').first().waitFor();
      const fit = await page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="행사 바꾸기"]');
        const list = nav.querySelector('div[class*="groups"]');
        const search = nav.querySelector('input[type=search]').getBoundingClientRect();
        const all = nav.querySelector('a[href="/console"]').getBoundingClientRect();
        const current = nav.querySelector('[aria-current="true"]').getBoundingClientRect();
        const box = list.getBoundingClientRect();
        return { listScrolls: list.scrollHeight > list.clientHeight + 1, search: search.top >= 0 && search.bottom <= innerHeight, all: all.top >= 0 && all.bottom <= innerHeight, current: current.top >= box.top - 1 && current.bottom <= box.bottom + 1, page: scrollY, panelScrolls: nav.scrollHeight > nav.clientHeight + 1 };
      });
      check('desktop popover on a 520px-high screen: the list scrolls, the search field and 전체 행사 목록 stay in view, the panel itself does not scroll', fit.listScrolls && fit.search && fit.all && !fit.panelScrolls);
      check('desktop popover: the current event is revealed inside the list and the page did not scroll', fit.current && fit.page === 0);
      await page.screenshot({ path: path.join(out, 'popover-desktop-520.png') });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.keyboard.press('Escape');
      // Opening again re-reads the directory, and the list already on screen stays while it is read.
      let held = 0;
      await page.route('**/api/console/directory', async (route) => { held += 1; await new Promise((resolve) => setTimeout(resolve, 1500)); await route.continue().catch(() => {}); });
      await trigger.click();
      await page.waitForTimeout(300);
      check('desktop popover: reopening keeps the list on screen while the directory is read again (no loading note)',
        held === 1 && await panel.locator('a[href]').count() > 3 && await panel.getByText('행사 목록을 불러오는 중입니다.').count() === 0);
      await page.keyboard.press('Escape');
      // A directory read that fails on reopen never clears the list.
      await page.unroute('**/api/console/directory');
      await page.route('**/api/console/directory', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' }));
      await trigger.click();
      await page.waitForTimeout(500);
      check('desktop popover: a failed re-read keeps the list (no error note)', await panel.locator('a[href]').count() > 3 && await panel.getByRole('alert').count() === 0);
      await page.keyboard.press('Escape');
      await page.unroute('**/api/console/directory');
      // Escape while an IME is composing in the search field ends the composition and leaves the popover open.
      await trigger.click();
      const search = panel.locator('input[type=search]');
      await search.waitFor();
      await search.focus();
      await search.evaluate((input) => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true })));
      check('desktop popover: Escape during IME composition does not close it', await panel.count() === 1);
      await page.keyboard.press('Escape');
      check('desktop popover: a plain Escape still closes it', await panel.count() === 0);
      // The account popover has the same edge and lift.
      await page.locator('button[aria-controls="operator-menu"]:visible').first().click();
      const menu = page.locator('.operator-menu').first();
      await menu.waitFor({ state: 'visible', timeout: 10000 });
      const account = await menu.evaluate((e) => { const style = getComputedStyle(e); return { border: style.borderTopColor, shadow: style.boxShadow }; });
      check(`desktop account popover: the same stepped edge (${account.border}) and raised shadow as the event popover`, account.border === look.border && account.shadow === look.shadow);
      await page.screenshot({ path: path.join(out, 'account-popover-desktop-1440.png') });
      check('desktop popovers: no page errors', errors.length === 0);
      await context.close();
      // A first read that fails: opened by keyboard, focus goes to 다시 시도 (not left on the card with an unread error).
      {
        const failing = await open({ width: 1440, height: 900 }, { reducedMotion: 'reduce', pathName: `/console/events/${otherId}/participants` });
        const failTrigger = failing.page.getByRole('button', { name: /행사 바꾸기/ }).first();
        await failTrigger.waitFor({ timeout: 20000 });
        await failing.page.route('**/api/console/directory', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' }));
        await failTrigger.focus();
        await failing.page.keyboard.press('Enter');
        await failing.page.getByRole('alert').filter({ hasText: '행사 목록을 불러오지 못했습니다' }).waitFor({ timeout: 10000 });
        await failing.page.waitForTimeout(200);
        check('desktop popover: after a failed first read opened by keyboard, focus is on 다시 시도', await failing.page.evaluate(() => document.activeElement?.textContent === '다시 시도'));
        await failing.context.close();
      }
    }
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
  const failed = results.filter(([, ok]) => !ok);
  console.log(`nav pending checks: ${results.length - failed.length}/${results.length} passed`);
  assert.equal(failed.length, 0, `failed: ${failed.map(([name]) => name).join('; ')}`);
}

main().catch((error) => { console.error(error); process.exit(1); });
