'use strict';
// Browser regression for the booth screens (v1.2 menu: 부스 이용 인증형 /booths and 스탭 인증형 /booths/staff, the booth half of the old
// 행사 운영 setup, docs/design-decisions.md X1-X5, X8). Isolated fixture, synthetic data only, never a real provider. At 1440 and 390 it checks:
//  - the menu rows per feature mix: the booth rows are in the rail (phone: the 메뉴 drawer) only while the 부스 feature is on;
//  - old setup addresses (#ops-booths, #ops-booth-mode, #ops-stamp-goal, #ops-booth-map, with other queries) land on the booth
//    screen keeping their hash and queries; desk anchors stay on the reception setup; neither view duplicates the other's sections;
//  - the booth screen with its feature off reads a safe notice under its own row;
//  - an unsaved desk edit still asks before an old booth address replaces the setup view, and a declined leave stays put;
//  - no horizontal overflow on any screen.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { menuTitle } = require('./ui-journey-helpers.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

const VIEWPORTS = [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]];
const BOOTH_ROWS = [menuTitle('booths'), menuTitle('boothsStaff')];

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'operations-booths');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  const results = [];
  const check = (name, ok, detail) => { results.push([name, Boolean(ok)]); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`); };
  let browser;
  try {
    const { helpers, harness } = fixture;
    const command = async (eventId, name, payload) => {
      const response = await helpers.requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, {
        method: 'POST', cookie: fixture.manager.cookie, body: { commandId: `booths-${crypto.randomUUID()}`, command: name, payload },
      });
      assert.ok(response.status >= 200 && response.status < 300, `${name}: ${JSON.stringify(response.json)}`);
      return response.json;
    };
    // The fixture event is the "both" event: booth + reward + program features, one booth, STAFF verification (the default).
    await command(fixture.eventId, 'event.features', { features: ['poll', 'draw', 'reward', 'stamp', 'screen', 'venue'] });
    await command(fixture.eventId, 'booth.save', { name: '감사 전시 부스', zone: '1층', status: 'OPEN', capacity: 0, limit: 1 });
    const events = { both: fixture.eventId };
    for (const [key, features, name] of [
      ['boothOnly', ['stamp', 'venue'], '부스만 행사'],
      ['rewardOnly', ['reward', 'venue'], '경품만 행사'],
      ['neither', ['venue'], '기능 없는 행사'],
      ['programsOnly', ['poll', 'quiz', 'venue'], '프로그램만 행사'],
    ]) {
      const id = `audit-${key.toLowerCase()}-${fixture.suffix}`.toLowerCase();
      await helpers.insertEvent(harness.database, {
        orgId: helpers.LEGACY_ORG, id, slug: id,
        payload: { id, slug: id, name, stage: 'READY', date: '2027-03-05', start: '09:30', end: '17:00', capacity: 120, features },
        workspace: helpers.emptyWorkspace(),
      });
      await helpers.insertMembership(harness.database, fixture.manager.id, id, ['all']);
      events[key] = id;
    }
    const baseOf = (id) => `/console/events/${id}`;
    // Two restricted operators on the "both" event: one may write booths only, the other desks (onsite) only.
    const restricted = {};
    for (const [key, scope] of [['boothOnly', 'booth'], ['onsiteOnly', 'onsite']]) {
      const id = `audit-${key.toLowerCase()}-op-${fixture.suffix}`.toLowerCase();
      await helpers.insertAccount(harness.database, { id, role: 'MANAGER', name: `제한 운영자 ${key}`, email: `${id}@example.test`, orgId: helpers.LEGACY_ORG });
      await helpers.insertMembership(harness.database, id, events.both, [scope]);
      const [name, ...value] = (await helpers.sessionCookie(harness, id)).split('=');
      restricted[key] = { name, value: value.join('=') };
    }
    browser = await launchBrowser();

    const open = async (viewport, pathName) => {
      const context = await browser.newContext({ viewport });
      await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
      const state = { delay: 0 };
      await context.route('**/*', async (route) => {
        const headers = route.request().headers();
        if (state.delay && headers.rsc === '1' && !headers['next-router-prefetch']) await new Promise((resolve) => setTimeout(resolve, state.delay));
        await route.continue().catch(() => {});
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      if (pathName) await page.goto(`${fixture.baseUrl}${pathName}`, { waitUntil: 'networkidle' });
      return { context, page, state, errors };
    };
    // The menu rows (desktop: the rail; phone: the 메뉴 drawer). The shell reads the event's features after the first paint, so wait until
    // the booth rows settle on the expected state, then confirm it stays.
    const menuRows = async (page) => {
      const menu = page.locator('#console-rail-nav').first();
      if (await page.getByRole('button', { name: '메뉴', exact: true }).isVisible().catch(() => false)) {
        if (!(await page.locator('#console-global-menu').isVisible().catch(() => false))) await page.getByRole('button', { name: '메뉴', exact: true }).click();
        return page.evaluate(() => [...document.querySelectorAll('#console-global-menu a')].map((a) => a.textContent.trim()));
      }
      return menu.evaluate((nav) => [...nav.querySelectorAll('a')].map((a) => a.textContent.trim()));
    };
    const boothRowsShown = async (page, expectOn) => {
      let last = [];
      for (let attempt = 0; attempt < 60; attempt += 1) {
        last = (await menuRows(page)).filter((text) => BOOTH_ROWS.some((row) => text.startsWith(row)));
        if ((last.length === BOOTH_ROWS.length) === expectOn && (last.length === 0 || expectOn)) { await page.waitForTimeout(500); return (await menuRows(page)).filter((text) => BOOTH_ROWS.some((row) => text.startsWith(row))); }
        await page.waitForTimeout(250);
      }
      return last;
    };
    const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const ready = async (page) => { await page.locator('main h1').first().waitFor({ timeout: 20000 }); await page.waitForTimeout(400); };

    for (const [label, viewport] of VIEWPORTS) {
      // 1. Menu rows per feature mix: the two booth rows are listed only while the 부스 feature (stamp) is on.
      for (const [key, expectOn] of [['both', true], ['boothOnly', true], ['rewardOnly', false], ['neither', false], ['programsOnly', false]]) {
        const { context, page, errors } = await open(viewport, `${baseOf(events[key])}/operations`);
        await ready(page);
        const shown = await boothRowsShown(page, expectOn);
        check(`${label} ${key}: the menu ${expectOn ? `lists ${BOOTH_ROWS.join(' and ')}` : 'lists no booth row'}`, expectOn ? shown.length === BOOTH_ROWS.length : shown.length === 0, shown);
        check(`${label} ${key}: the reception screen is titled ${menuTitle('operations')}, no horizontal overflow`, (await page.locator('main h1').first().innerText()).includes(menuTitle('operations')) && (await overflow(page)) <= 0, await overflow(page));
        if (key === 'boothOnly' || key === 'neither') await page.screenshot({ path: path.join(out, `${label}-${key}-operations.png`) });
        check(`${label} ${key}: no page errors`, errors.length === 0, errors);
        await context.close();
      }

      // 2. A feature that is off still reads a safe notice under its own tab when the address is opened directly.
      {
        const { context, page, errors } = await open(viewport, `${baseOf(events.neither)}/booths`);
        await ready(page);
        await page.waitForTimeout(800);
        const text = await page.locator('main').innerText();
        check(`${label} neither /booths: a safe notice under ${menuTitle('booths')}, no desk or booth section`,
          text.includes('부스 인증이 필요한 행사는') && (await page.locator('main h1').first().innerText()).includes(menuTitle('booths'))
          && await page.locator('[data-workspace-section="ops-desks"], [data-workspace-section="ops-booths"]').count() === 0);
        check(`${label} neither /booths: no horizontal overflow, no page errors`, (await overflow(page)) <= 0 && errors.length === 0, errors);
        await page.screenshot({ path: path.join(out, `${label}-neither-booths-direct.png`) });
        await context.close();
      }

      // 3. The booth tab: its sections are there, the desk sections are not, and STAFF mode points to the reception screen.
      const boothSections = ['ops-booths', 'ops-booth-mode', 'ops-stamp-goal', 'ops-booth-map'];
      const section = (page, id) => page.locator(`[data-workspace-section="${id}"]`).count();
      {
        const { context, page, errors } = await open(viewport, `${baseOf(events.both)}/booths`);
        await ready(page);
        await page.locator('[data-workspace-section="ops-booths"]').waitFor({ timeout: 20000 });
        const counts = await Promise.all([...boothSections, 'ops-desks', 'ops-scan', 'ops-board'].map((id) => section(page, id)));
        check(`${label} booth tab: booth sections present, desk sections absent`, counts.slice(0, 4).every((n) => n === 1) && counts.slice(4).every((n) => n === 0), counts);
        check(`${label} booth tab: the title is ${menuTitle('booths')} and the booth row is listed`, (await page.locator('main h1').first().innerText()).includes(menuTitle('booths')) && (await page.getByText('감사 전시 부스').count()) > 0);
        const staffLink = page.getByRole('link', { name: `${menuTitle('operations')}에서 처리` });
        check(`${label} booth tab: STAFF mode keeps the desk path (link to /operations)`, await staffLink.count() === 1 && (await staffLink.getAttribute('href')) === `${baseOf(events.both)}/operations`);
        const size = await staffLink.boundingBox();
        check(`${label} booth tab: that link is a 44px target`, size && size.height >= 44, size);
        check(`${label} booth tab: no horizontal overflow, no page errors`, (await overflow(page)) <= 0 && errors.length === 0, errors);
        await page.screenshot({ path: path.join(out, `${label}-booths-sections.png`), fullPage: true });
        await context.close();
      }

      // 4. Old setup addresses land on the booth tab (hash and other queries kept); desk addresses stay on the setup view.
      for (const [from, expectHash] of [
        ['/operations?setup=1&keep=1#ops-booths', '#ops-booths'],
        ['/operations?setup=1&keep=1#ops-booth-mode', '#ops-booth-mode'],
        ['/operations?setup=1&keep=1#ops-stamp-goal', '#ops-stamp-goal'],
        ['/operations?setup=1&keep=1#ops-booth-map', '#ops-booth-map'],
        ['/operations#ops-stamp-goal', '#ops-stamp-goal'],
      ]) {
        const { context, page, errors } = await open(viewport, `${baseOf(events.both)}${from}`);
        await page.waitForURL(/\/booths(\?|#)/, { timeout: 20000 });
        await ready(page);
        await page.locator(`[data-workspace-section="${expectHash.slice(1)}"]`).waitFor({ timeout: 20000 });
        await page.waitForTimeout(700);
        const url = new URL(page.url());
        const keep = from.includes('keep=1');
        const top = await page.locator(`[data-workspace-section="${expectHash.slice(1)}"]`).evaluate((node) => Math.round(node.getBoundingClientRect().top));
        check(`${label} ${from}: lands on the booth screen with ${expectHash}${keep ? ' and ?keep=1 (setup dropped)' : ''}`,
          url.pathname === `${baseOf(events.both)}/booths` && url.hash === expectHash && (keep ? url.search === '?keep=1' : url.search === ''), page.url());
        check(`${label} ${from}: the section is in view (top ${top}px)`, top < viewport.height, top);
        check(`${label} ${from}: nothing errors`, errors.length === 0, errors);
        await context.close();
      }
      {
        const closeReturn = `${baseOf(events.both)}/reports#event-close`;
        const { context, page } = await open(viewport, `${baseOf(events.both)}/operations?setup=1&closeReturn=${encodeURIComponent(closeReturn)}#ops-booths`);
        await page.waitForURL(/\/booths\?/, { timeout: 20000 });
        const url = new URL(page.url());
        check(`${label}: a close-flow return query survives the move to the booth tab`, url.searchParams.get('closeReturn') === closeReturn && !url.searchParams.has('setup'), page.url());
        await context.close();
      }
      {
        const { context, page } = await open(viewport, `${baseOf(events.both)}/operations?setup=1#ops-desks`);
        await ready(page);
        await page.locator('[data-workspace-section="ops-desks"]').waitFor({ timeout: 20000 });
        await page.waitForTimeout(500);
        const counts = await Promise.all([...boothSections].map((id) => section(page, id)));
        check(`${label} setup view: #ops-desks stays on the reception setup and carries no booth section`,
          new URL(page.url()).pathname === `${baseOf(events.both)}/operations` && counts.every((n) => n === 0), { url: page.url(), counts });
        check(`${label} setup view: no horizontal overflow`, (await overflow(page)) <= 0, await overflow(page));
        await page.screenshot({ path: path.join(out, `${label}-setup-desks.png`), fullPage: true });
        await context.close();
      }

      // 5. Draft guard: an unsaved desk edit is asked about before the booth address replaces the setup view.
      {
        const { context, page } = await open(viewport, `${baseOf(events.both)}/operations?setup=1#ops-desks`);
        await ready(page);
        await page.getByRole('button', { name: '데스크 추가' }).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.waitFor({ timeout: 10000 });
        await dialog.locator('#desk-name').fill('임시 데스크');
        await page.waitForTimeout(400); // the draft guard registers in an effect after the edit renders
        let asked = 0;
        page.once('dialog', async (native) => { asked += 1; await native.dismiss(); });
        await page.evaluate(() => { window.location.hash = '#ops-booths'; });
        await page.waitForTimeout(1200);
        check(`${label} draft guard: a declined leave stays on the setup view with the edit open`,
          asked === 1 && new URL(page.url()).pathname === `${baseOf(events.both)}/operations` && await dialog.count() === 1, { asked, url: page.url() });
        page.once('dialog', async (native) => { asked += 1; await native.accept(); });
        await page.evaluate(() => { window.location.hash = '#ops-booth-mode'; });
        await page.waitForURL(/\/booths/, { timeout: 20000 });
        check(`${label} draft guard: a confirmed leave moves to the booth tab`, asked === 2 && new URL(page.url()).hash === '#ops-booth-mode', page.url());
        await context.close();
      }

      // 5b. Permission warnings are view-aware; a booth-only operator on the desk view is pointed to the 부스 tab (no dead end).
      for (const [who, scope] of [['boothOnly', 'booth'], ['onsiteOnly', 'onsite']]) {
        for (const [view, route] of [['desk setup', 'operations?setup=1#ops-desks'], ['booth tab', 'booths']]) {
          const context = await browser.newContext({ viewport });
          await context.addCookies([{ ...restricted[who], url: fixture.baseUrl }]);
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.goto(`${fixture.baseUrl}${baseOf(events.both)}/${route}`, { waitUntil: 'networkidle' });
          await page.locator(view === 'booth tab' ? '[data-workspace-section="ops-booths"]' : '[data-workspace-section="ops-desks"]').waitFor({ timeout: 20000 });
          await page.waitForTimeout(500);
          const main = await page.locator('main').innerText();
          const deskWarning = main.includes('데스크 변경은 현장 운영 권한이 없습니다');
          const boothWarning = main.includes('부스·스탬프 지도 변경은 부스 권한이 없습니다');
          const jump = page.locator('main').getByRole('link', { name: menuTitle('booths'), exact: true });
          const expectDesk = scope === 'booth' && view === 'desk setup';
          const expectBooth = scope === 'onsite' && view === 'booth tab';
          check(`${label} ${who} on the ${view}: only the warning for this view shows (desk ${expectDesk}, booth ${expectBooth})`, deskWarning === expectDesk && boothWarning === expectBooth, { deskWarning, boothWarning });
          check(`${label} ${who} on the ${view}: no untrue 「다른 구역은 그대로 변경할 수 있습니다」`, !main.includes('다른 구역은 그대로'));
          if (expectDesk) {
            check(`${label} ${who} on the desk setup: a link leads to the booth tab`, await jump.count() === 1 && (await jump.getAttribute('href')) === `${baseOf(events.both)}/booths`);
            const box = await jump.boundingBox();
            check(`${label} ${who} on the desk setup: that link is a 44px target`, box && box.height >= 44, box);
          }
          check(`${label} ${who} on the ${view}: no page errors`, errors.length === 0, errors);
          await context.close();
        }
      }
    }
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
  const failed = results.filter(([, ok]) => !ok);
  console.log(`operations booths checks: ${results.length - failed.length}/${results.length} passed`);
  assert.equal(failed.length, 0, `failed: ${failed.map(([name]) => name).join('; ')}`);
}

main().catch((error) => { console.error(error); process.exit(1); });
