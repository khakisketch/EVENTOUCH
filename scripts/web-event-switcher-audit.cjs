'use strict';
// Browser check for the 행사 바꾸기 switcher (rail card / drawer card) and its unsaved-draft guard, plus
// the rail C1 behaviours around it (2026-12-01): waiting-approval badges, the rail menu search, and the
// permission-shaped organization list (행사 · 고객사 · 팀·권한; event screens carry none). Synthetic fixture data only: the audit fixture event, a second
// event with approvals waiting and an ended one whose leftovers must not count.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { menuGroups, consoleNav } = require('./ui-journey-helpers.cjs');

// v1.2: 7 groups and 24 rows do not fit one laptop screen, so the rail scrolls inside itself. What must hold is not a scroll budget but
// that nothing is lost: the foot (참가자 페이지·대형 화면·계정) stays on screen, the row of the current screen is in view after the
// navigation, and no row's name is clipped. Rows are 40px with a mouse (44px for coarse pointers).
async function railUsable(page) {
  return page.evaluate(() => {
    const scroller = document.querySelector('.console-rail-scroll');
    const foot = document.querySelector('.desktop-side-nav .console-rail-foot');
    const box = scroller.getBoundingClientRect();
    const active = scroller.querySelector('a[aria-current="page"]');
    if (active) active.scrollIntoView({ block: 'nearest' });
    const activeBox = active && active.getBoundingClientRect();
    const rows = [...scroller.querySelectorAll('[data-menu-group] a')];
    const footBox = foot && foot.getBoundingClientRect();
    return {
      footVisible: Boolean(footBox && footBox.height > 0 && footBox.bottom <= innerHeight + 1),
      activeVisible: Boolean(activeBox && activeBox.top >= box.top - 1 && activeBox.bottom <= box.bottom + 1),
      clipped: rows.filter((a) => a.scrollWidth > a.clientWidth + 1).map((a) => a.textContent.trim()),
      rowHeight: rows.length ? Math.round(Math.min(...rows.map((a) => a.getBoundingClientRect().height))) : 0,
    };
  });
}

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'event-switcher');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  const results = [];
  const waitingWorkspace = (id, count) => ({
    ...fixture.helpers.emptyWorkspace(),
    participants: Array.from({ length: count }, (_, index) => ({ id: `${id}-waiting-${index}`, name: `대기 신청 ${index + 1}`, status: 'PENDING' })),
  });
  const check = (name, ok) => { results.push([name, Boolean(ok)]); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
  let browser;
  try {
    const otherId = `audit-switch-${fixture.suffix}`;
    await fixture.helpers.insertEvent(fixture.harness.database, {
      orgId: fixture.helpers.LEGACY_ORG, id: otherId, slug: `switch-${fixture.suffix}`,
      payload: { id: otherId, slug: `switch-${fixture.suffix}`, name: '두 번째 시연 포럼', stage: 'READY', date: '2027-03-05', start: '09:30', end: '17:00', capacity: 120, features: ['venue'] },
      workspace: waitingWorkspace(otherId, 2),
    });
    await fixture.helpers.insertMembership(fixture.harness.database, fixture.manager.id, otherId, ['all']);
    const endedId = `audit-ended-${fixture.suffix}`;
    await fixture.helpers.insertEvent(fixture.harness.database, {
      orgId: fixture.helpers.LEGACY_ORG, id: endedId, slug: `ended-${fixture.suffix}`,
      payload: { id: endedId, slug: `ended-${fixture.suffix}`, name: '지난 시연 워크숍', stage: 'ENDED', date: '2026-03-05', start: '09:30', end: '17:00', features: [] },
      workspace: waitingWorkspace(endedId, 5),
    });
    await fixture.helpers.insertMembership(fixture.harness.database, fixture.manager.id, endedId, ['all']);
    const panelName = { name: '행사 바꾸기', exact: true };
    // Reopened 2026-11-21: the control is the current-event card in the rail (desktop) or the drawer (phone).
    const trigger = (page) => page.getByRole('button', { name: /행사 바꾸기/ }).first();
    const openMenu = async (page) => { const menu = page.getByRole('button', { name: '메뉴', exact: true }); if (await menu.isVisible().catch(() => false)) await menu.click(); };
    browser = await launchBrowser();

    for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
      const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
      await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/participants`, { waitUntil: 'networkidle' });
      await openMenu(page);
      await trigger(page).waitFor({ timeout: 15000 });
      check(`${label}: trigger visible and page does not overflow`, await trigger(page).isVisible() &&
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      check(`${label}: the card counts approvals waiting in other events, without the ended one`,
        await trigger(page).getByRole('img', { name: '다른 행사 승인 대기 2건', exact: true }).isVisible());
      await trigger(page).click();
      const panel = page.getByRole('navigation', panelName);
      const otherLink = panel.getByRole('link', { name: /두 번째 시연 포럼/ });
      await otherLink.waitFor({ timeout: 15000 });
      check(`${label}: lists both events and marks the current one`, await otherLink.count() === 1 && await panel.locator('a[aria-current="true"]').count() === 1);
      check(`${label}: only the open event with approvals waiting carries the badge`, (await otherLink.innerText()).includes('승인 대기 2') &&
        await panel.getByRole('link', { name: /지난 시연 워크숍/ }).count() === 1 && await panel.getByText(/^승인 대기 \d+$/).count() === 1);
      check(`${label}: open panel does not overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({ path: path.join(out, `switch-open-${label}.png`) });
      if (label === 'mobile') {
        // W13 (2026-12-02): with the list open the drawer folds the search, the page tiles and the new-tab links away.
        const folded = () => page.evaluate(() => {
          const gone = (selector) => { const el = document.querySelector(selector); return !el || el.getClientRects().length === 0; };
          const nav = document.querySelector('#console-global-menu').getBoundingClientRect();
          return { search: gone('.console-menu-event search'), tiles: gone('.console-menu-hubs'), foot: gone('.console-rail-foot'), bottom: nav.bottom <= innerHeight, card: document.querySelector('.console-menu-event button[aria-controls]').getBoundingClientRect().height >= 76 };
        });
        const open = await folded();
        check('mobile: the open list folds away the menu search, the page tiles and the new-tab links', open.search && open.tiles && open.foot);
        check('mobile: the open drawer ends inside the screen and the current-event card is at least 76px tall', open.bottom && open.card);
        await page.keyboard.press('Escape');
        const closed = await folded();
        check('mobile: Escape brings the tiles back and focus returns to the card', !closed.search && !closed.tiles && !closed.foot &&
          await trigger(page).evaluate((e) => e === document.activeElement) && await panel.count() === 0);
        await trigger(page).click();
        await trigger(page).click();
        check('mobile: pressing the card again also closes the list and shows the tiles', await panel.count() === 0 && !(await folded()).tiles);
        await trigger(page).click();
        await otherLink.waitFor();
      }
      if (label === 'desktop') {
        await page.keyboard.press('Escape');
        check('desktop: Escape closes the panel and returns focus to the trigger', await panel.count() === 0 &&
          await page.evaluate(() => document.activeElement?.textContent?.includes('행사 바꾸기')));
        await trigger(page).click();
      }
      await otherLink.click();
      await page.waitForURL(new RegExp(`/console/events/${otherId}/participants`), { timeout: 15000 });
      check(`${label}: opens the same menu page of the chosen event`, page.url().includes(`/console/events/${otherId}/participants`));
      check(`${label}: no page errors`, errors.length === 0);
      await context.close();
    }

    // Rail menu search: opens focused from the magnifier, Escape closes it and returns focus there.
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 800 }, reducedMotion: 'reduce' });
      await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
      const page = await context.newPage();
      await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}`, { waitUntil: 'networkidle' });
      const magnifier = page.getByRole('button', { name: '메뉴 찾기', exact: true });
      const field = page.getByRole('searchbox', { name: '행사 메뉴 찾기', exact: true });
      await magnifier.waitFor({ timeout: 15000 });
      check('rail search: the field is closed until asked for', await field.count() === 0 && await magnifier.getAttribute('aria-expanded') === 'false');
      await magnifier.click();
      await field.waitFor();
      check('rail search: opening focuses the field', await field.evaluate((e) => e === document.activeElement) && await magnifier.getAttribute('aria-expanded') === 'true');
      await field.fill('문자');
      const wanted = consoleNav.EVENT_RAIL_PAGE_IDS.filter((id) => consoleNav.matchesEventMenu(id, '문자')).map(consoleNav.railLabel);
      const found = (await page.locator('#rail-event-menu-results a').allInnerTexts()).map((text) => text.trim());
      check(`rail search: results narrow to the matching rows (${wanted.join(' | ')})`, wanted.length >= 3 && wanted.every((label) => found.includes(label)) && found.length < consoleNav.EVENT_RAIL_PAGE_IDS.length);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Escape');
      check('rail search: Escape clears, closes and returns focus to the magnifier', await field.count() === 0 &&
        await magnifier.evaluate((e) => e === document.activeElement) && await page.locator('#rail-event-menu-results a').count() > 1);
      await magnifier.click();
      await page.keyboard.press('Escape');
      check('rail search: Escape closes an empty field too', await field.count() === 0 && await magnifier.evaluate((e) => e === document.activeElement));
      await context.close();
    }

    // Reopened 2026-12-02 (V3.3 V13): an event screen carries no 고객사 / 팀·권한 foot at all (the account popover keeps 팀·권한); an
    // organization screen lists 행사 · 고객사 · 팀·권한 as one vertical list, each permitted link a full row.
    for (const [who, permissions, expected] of [
      ['both', ['clients.manage', 'team.manage'], ['고객사', '팀·권한']],
      ['clients', ['clients.manage'], ['고객사']],
      ['team', ['team.manage'], ['팀·권한']],
      ['none', [], []],
    ]) {
      const id = `audit-org-${who}-${fixture.suffix}`;
      await fixture.helpers.insertAccount(fixture.harness.database, { orgId: fixture.helpers.LEGACY_ORG, id, role: 'MANAGER', name: `권한 ${who}`, email: `${id}@example.test`, orgPermissions: permissions });
      await fixture.helpers.insertMembership(fixture.harness.database, id, fixture.eventId, ['all']);
      const cookie = await fixture.helpers.sessionCookie(fixture.harness, id);
      for (const [label, viewport, root] of [['desktop', { width: 1440, height: 900 }, '.desktop-side-nav'], ['mobile', { width: 390, height: 844 }, '#console-global-menu']]) {
        const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
        // AF1 opens the sole running event on the first console visit of a tab; this check needs the directory page's organization menu.
        await context.addInitScript(() => { try { sessionStorage.setItem('eventouch:console-auto-entry', '1'); } catch { /* storage blocked */ } });
        await context.addCookies([{ ...cookieForContext(fixture, 'manager'), value: decodeURIComponent(cookie.slice('etko_session='.length)), url: fixture.baseUrl }]);
        const page = await context.newPage();
        // The directory currently reports organization permissions on the viewer's account row only
        // for the owner, so the one- and two-link shapes are driven by rewriting that row.
        await page.route('**/api/console/directory', async (route) => {
          const response = await route.fetch();
          const body = await response.json();
          for (const account of body.directory?.accounts ?? []) if (account.id === id) account.orgPermissions = permissions;
          await route.fulfill({ response, json: body });
        });
        await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}`, { waitUntil: 'networkidle' });
        await openMenu(page);
        await trigger(page).waitFor({ timeout: 15000 });
        const onEvent = await page.evaluate((selector) => ({
          org: document.querySelector(`${selector} .console-rail-org`) !== null,
          orgLinks: [...document.querySelectorAll(`${selector} a`)].filter((a) => ['고객사', '팀·권한'].includes(a.textContent.trim())).length,
        }), root);
        check(`${label}: no 고객사 / 팀·권한 foot on an event screen for ${who} permission`, !onEvent.org && onEvent.orgLinks === 0);
        await page.goto(`${fixture.baseUrl}/console`, { waitUntil: 'networkidle' });
        await openMenu(page);
        await page.waitForFunction((selector) => document.querySelector(`${selector} .console-rail-org`) !== null, root, { timeout: 15000 });
        const list = await page.evaluate((selector) => {
          const org = document.querySelector(`${selector} .console-rail-org`);
          const links = [...org.querySelectorAll('a')].map((a) => ({ text: a.textContent.trim(), top: a.getBoundingClientRect().top, width: a.getBoundingClientRect().width }));
          return { width: org.getBoundingClientRect().width, links };
        }, root);
        const names = list.links.map((link) => link.text);
        const vertical = list.links.every((link, index) => index === 0 || link.top > list.links[index - 1].top);
        const full = list.links.every((link) => Math.abs(link.width - list.width) <= 1);
        check(`${label}: organization list for ${who} permission is 행사 then the permitted links, one per row`,
          names.join('|') === ['행사', ...expected].join('|') && vertical && full);
        await context.close();
      }
    }

    // V3.3 shell (2026-12-02): the rail's new-tab links, the rail's inner scroll, the visible header and the one tab rule.
    {
      const mk = async (suffix, stage, features) => {
        const id = `audit-shell-${suffix}-${fixture.suffix}`;
        await fixture.helpers.insertEvent(fixture.harness.database, {
          orgId: fixture.helpers.LEGACY_ORG, id, slug: `shell-${suffix}-${fixture.suffix}`,
          payload: { id, slug: `shell-${suffix}-${fixture.suffix}`, name: `셸 확인 ${suffix}`, stage, date: '2027-04-05', start: '09:30', end: '17:00', capacity: 100, features },
          workspace: fixture.helpers.emptyWorkspace(),
        });
        await fixture.helpers.insertMembership(fixture.harness.database, fixture.manager.id, id, ['all']);
        return { id, slug: `shell-${suffix}-${fixture.suffix}` };
      };
      const full = await mk('full', 'READY', ['venue', 'screen', 'reward', 'poll', 'draw']);
      const noScreen = await mk('noscreen', 'READY', ['venue', 'reward']);
      const draft = await mk('draft', 'DRAFT', ['venue', 'screen', 'reward']);
      const open = async (viewport, pathName) => {
        const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
        await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
        const page = await context.newPage();
        await page.goto(`${fixture.baseUrl}${pathName}`, { waitUntil: 'networkidle' });
        return { page, context };
      };
      const rail = (page) => page.locator('.desktop-side-nav .console-rail-foot');
      {
        const { page, context } = await open({ width: 1440, height: 800 }, `/console/events/${full.id}/participants`);
        await page.locator('.desktop-side-nav .console-rail-foot').waitFor({ timeout: 15000 });
        const attendee = rail(page).getByRole('link', { name: '참가자 페이지 열기 (새 탭)', exact: true });
        // W38 (2026-12-04): one 대형 화면 entry in the foot is a button that opens the control drawer; the named audience window
        // is opened from the drawer, never from a link in the rail.
        const screen = rail(page).getByRole('button', { name: '대형 화면', exact: true });
        check('rail foot: 참가자 페이지 열기 opens a new tab at the public page', await attendee.count() === 1 && await attendee.getAttribute('target') === '_blank' && (await attendee.getAttribute('href')) === `/event/${full.slug}`);
        check('rail foot: 대형 화면 is one button that opens a dialog, not a link, and the rail has no 대형 화면 열기 link', await screen.count() === 1 && await screen.getAttribute('aria-haspopup') === 'dialog' &&
          await screen.getAttribute('href') === null && await rail(page).getByRole('link', { name: /대형 화면/ }).count() === 0);
        await screen.click();
        const drawer = page.getByRole('dialog', { name: '대형 화면' });
        await drawer.waitFor({ timeout: 15000 });
        const viewer = drawer.getByRole('link', { name: /대형 화면 창 열기/ });
        await viewer.waitFor({ timeout: 15000 });
        check('rail foot: the 대형 화면 drawer reuses the named audience window for the screen address', await viewer.getAttribute('target') === `eventouch-screen-${encodeURIComponent(full.slug)}` && (await viewer.getAttribute('href')) === `/screen/${full.slug}`);
        await drawer.getByRole('button', { name: '닫기', exact: true }).click();
        check('rail foot: closing the 대형 화면 drawer sends nothing and leaves the page where it was', await drawer.count() === 0 && page.url().endsWith(`/console/events/${full.id}/participants`));
        check('rail: no 고객사 / 팀·권한 link on an event screen', await page.locator('.desktop-side-nav').getByRole('link', { name: /^(고객사|팀·권한)$/ }).count() === 0);
        const lastGroup = menuGroups().at(-1);
        check(`rail: ${lastGroup.items.at(-1).label} is the last menu row`, (await page.locator('.desktop-side-nav [aria-label="행사 메뉴"] [data-menu-group] a').last().textContent()).trim() === lastGroup.items.at(-1).label);
        for (const [width, height] of [[1440, 800], [1366, 700]]) {
          await page.setViewportSize({ width, height });
          const usable = await railUsable(page);
          check(`rail: at ${width}x${height} the foot is on screen, the current row is in view, no row name is clipped (${JSON.stringify(usable)})`, usable.footVisible && usable.activeVisible && usable.clipped.length === 0);
          check(`rail: rows are 40px with a mouse (${usable.rowHeight}px)`, usable.rowHeight >= 40 && usable.rowHeight <= 41);
        }
        await context.close();
      }
      {
        const { page, context } = await open({ width: 1440, height: 800 }, `/console/events/${noScreen.id}/participants`);
        await page.locator('.desktop-side-nav .console-rail-foot').waitFor({ timeout: 15000 });
        check('rail foot: 대형 화면 기능이 꺼진 행사에는 대형 화면 항목이 없다', await rail(page).getByRole('button', { name: '대형 화면', exact: true }).count() === 0 && await rail(page).getByRole('link', { name: /대형 화면/ }).count() === 0 && await rail(page).getByRole('link', { name: /참가자 페이지 열기/ }).count() === 1);
        await context.close();
      }
      {
        const { page, context } = await open({ width: 1440, height: 800 }, `/console/events/${draft.id}/participants`);
        await page.locator('.desktop-side-nav .console-rail-foot').waitFor({ timeout: 15000 });
        const rows = rail(page).locator('[aria-disabled="true"]');
        // The attendee page does not exist before READY: that row is disabled with its reason (no link). The 대형 화면 entry (W38) only
        // opens the control drawer, so it stays available while the event is a draft.
        check('rail foot: a DRAFT event disables 참가자 페이지 열기 with the reason and no link, and the foot holds no link', await rows.count() === 1 && await rail(page).getByRole('link').count() === 0 &&
          (await rows.first().textContent()).includes('행사 준비를 마친 뒤 열 수 있습니다.') && await rows.first().getAttribute('href') === null && (await rows.first().textContent()).includes('참가자 페이지 열기'));
        const draftScreen = rail(page).getByRole('button', { name: '대형 화면', exact: true });
        check('rail foot: a DRAFT event keeps the 대형 화면 entry enabled (it only opens the drawer)', await draftScreen.count() === 1 && await draftScreen.getAttribute('aria-disabled') === null);
        await context.close();
      }
      // The visible header and the one tab rule, desktop and phone.
      for (const [label, viewport] of [['desktop', { width: 1440, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
        const geometry = async (pathName) => {
          const { page, context } = await open(viewport, `/console/events/${full.id}${pathName}`);
          await page.locator('main h1').first().waitFor({ timeout: 15000 });
          // 행사 페이지 (content, page) has the body index instead of a tab row (ConsoleRouteTabs); the other screens keep the tab row.
          await page.locator('[data-console-view-switch], nav[aria-label="편집할 페이지"]').first().waitFor({ timeout: 15000 });
          const result = await page.evaluate(() => {
            const rect = (node) => { if (!node) return null; const box = node.getBoundingClientRect(); return { x: Math.round(box.x), y: Math.round(box.y), w: box.width, h: box.height }; };
            const h1 = document.querySelector('main h1');
            const header = h1.closest('header');
            const tabs = header.querySelector('[data-console-view-switch]') ?? document.querySelector('nav[aria-label="편집할 페이지"]');
            const first = tabs.querySelector('a, button');
            const selected = tabs.querySelector('[data-selected="true"], [aria-selected="true"], [aria-current="page"]');
            const style = selected ? getComputedStyle(selected) : null;
            return {
              h1: rect(h1), h1Visible: getComputedStyle(h1).clipPath === 'none' && h1.getBoundingClientRect().height > 8,
              name: rect(header.querySelector('[class*="pageMeta"]')), description: rect(header.querySelector('[class*="pageDescription"]')),
              primary: rect(header.querySelector('[class*="pageActions"] button, [class*="pageActions"] a')), tabs: rect(tabs), firstTab: rect(first),
              selected: style && { radius: style.borderBottomLeftRadius, width: style.borderBottomWidth, height: selected.getBoundingClientRect().height },
              line: parseFloat(getComputedStyle(h1).lineHeight), size: parseFloat(getComputedStyle(h1).fontSize), titleHeight: h1.getBoundingClientRect().height,
              doc: document.documentElement.scrollWidth - innerWidth,
            };
          });
          await context.close();
          return result;
        };
        const intake = await geometry('/form');
        const registration = await geometry('/participants/registration');
        check(`${label}: 참가자 양식 설정 tabs keep one x and y across 신청 양식 / 참가 접수`, intake.firstTab.x === registration.firstTab.x && intake.firstTab.y === registration.firstTab.y);
        check(`${label}: the h1 is visible and the page does not overflow`, intake.h1Visible && registration.h1Visible && intake.doc <= 0 && registration.doc <= 0);
        check(`${label}: the description line sits under the title`, intake.description && intake.description.y > intake.h1.y);
        if (label === 'mobile') {
          const tops = [intake.name, intake.h1, intake.description, intake.primary].filter(Boolean).map((box) => box.y);
          check('mobile: event name, title, description, primary run top to bottom', intake.name && intake.description && tops.every((y, index) => index === 0 || y > tops[index - 1]));
          check('mobile: the title stays on one line', intake.titleHeight <= intake.line * 1.2);
        }
        const ops = await geometry('/draws');
        const rewards = await geometry('/rewards');
        check(`${label}: 럭키드로우 tabs keep one x and y across 무대 진행 / 경품 지급`, ops.firstTab.x === rewards.firstTab.x && ops.firstTab.y === rewards.firstTab.y);
        check(`${label}: 럭키드로우 shows the title and tabs (36px wide, 44px on phones)`, ops.h1Visible && rewards.h1Visible && ops.selected.height >= (label === 'mobile' ? 44 : 36));
        // The one tab rule (kept from the pre-W38 audit, now asserted where the tab row exists): the selected tab is a 2px underline cell, no radius.
        check(`${label}: the selected tab is a 2px underline cell with no radius, below the title`, ops.selected.width === '2px' && ops.selected.radius === '0px' && ops.tabs.y > ops.h1.y);
        console.log(`INFO ${label}: 럭키드로우 tab row y=${ops.firstTab.y}, title y=${ops.h1.y}`);
      }
    }

    // Unsaved draft: the shell's leave guard must ask before the switch.
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const page = await context.newPage();
    const dialogs = [];
    let answer = 'dismiss';
    page.on('dialog', async (dialog) => {
      dialogs.push(dialog.message());
      if (answer === 'accept') await dialog.accept(); else await dialog.dismiss();
    });
    // The shell's leave guard needs a screen with an inline draft: the message compose screen's text field (참가 접수's capacity now
    // edits inside a drawer, which is modal and keeps the rail out of reach). Switching from compose lands on the other event's list.
    const composePath = `/console/events/${fixture.eventId}/messages/compose`;
    await page.goto(`${fixture.baseUrl}${composePath}`, { waitUntil: 'networkidle' });
    const field = page.locator('main textarea').first();
    await field.waitFor({ state: 'visible', timeout: 20000 });
    await field.click();
    await field.type('초안 확인');
    await trigger(page).click();
    await page.getByRole('navigation', panelName).getByRole('link', { name: /두 번째 시연 포럼/ }).click();
    await page.waitForTimeout(1500);
    check('unsaved draft: leaving by the switcher asks first', dialogs.length === 1);
    check('unsaved draft: cancel keeps the current event and the draft', page.url().includes(composePath) && page.url().includes(fixture.eventId) && (await field.inputValue()) === '초안 확인');
    answer = 'accept';
    const panelNow = page.getByRole('navigation', panelName);
    if (!(await panelNow.isVisible())) await trigger(page).click();
    await panelNow.getByRole('link', { name: /두 번째 시연 포럼/ }).click();
    await page.waitForURL(new RegExp(`/console/events/${otherId}/messages$`), { timeout: 15000 }).catch(() => {});
    check('unsaved draft: confirming opens the chosen event (compose lands on its message list)', page.url().includes(`/console/events/${otherId}/messages`) && !page.url().includes('/compose'));
    await context.close();

    // W13 review fixes (2026-12-02): rail budget with a two-line name, and the phone drawer's list state.
    {
      const mkEvent = async (id, name) => {
        await fixture.helpers.insertEvent(fixture.harness.database, {
          orgId: fixture.helpers.LEGACY_ORG, id, slug: id,
          payload: { id, slug: id, name, stage: 'LIVE', date: '2027-02-10', start: '09:30', end: '17:00', capacity: 100, features: ['venue', 'screen', 'reward', 'poll', 'draw'] },
          workspace: { ...fixture.helpers.emptyWorkspace(), venue: { name: '모아 컨벤션홀 3층 그랜드홀', address: '', directions: '', contact: '', description: '' } },
        });
        await fixture.helpers.insertMembership(fixture.harness.database, fixture.manager.id, id, ['all']);
      };
      const twoLineId = `audit-twoline-${fixture.suffix}`;
      await mkEvent(twoLineId, '삼성전자 2027 신제품 발표회');
      const longId = `audit-longname-${fixture.suffix}`;
      await mkEvent(longId, '2027 대한민국 개발자 컨퍼런스 겸 신제품 발표회 및 파트너 초청 네트워킹 행사');
      for (let index = 1; index <= 8; index += 1) await mkEvent(`audit-many-${index}-${fixture.suffix}`, `시연 행사 ${index} 긴 이름으로 두 줄이 되는 행사 제목`);
      const fresh = async (viewport, pathName) => {
        const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
        await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
        const page = await context.newPage();
        await page.goto(`${fixture.baseUrl}${pathName}`, { waitUntil: 'networkidle' });
        return { page, context };
      };

      // M2 + option B (2026-12-02): the rail budget holds with one-line, two-line and clamped names, the card is a box of at least 76px
      // with the stage and date on one line, the venue only in a tooltip, and 12px sit between the card and the first menu row.
      for (const [name, id, lines] of [['one-line name', fixture.eventId, 1], ['two-line name', twoLineId, 2], ['name clamped at two lines', longId, 2]]) {
        const { page, context } = await fresh({ width: 1440, height: 900 }, `/console/events/${id}/participants`);
        await page.locator('.nav-event-card button').waitFor({ timeout: 15000 });
        const card = await page.evaluate(() => {
          const button = document.querySelector('.nav-event-card button'); const box = button.getBoundingClientRect();
          const n = button.querySelector('.console-event-name'); const stage = button.querySelector('.console-event-stage').getBoundingClientRect(); const meta = button.querySelector('.nav-event-meta').getBoundingClientRect();
          const first = document.querySelector('.console-rail-scroll .console-nav-group a').getBoundingClientRect();
          const root = document.querySelector('.desktop-side-nav > .console-nav-root-item, .desktop-side-nav > a').getBoundingClientRect();
          return { lines: Math.round(n.getBoundingClientRect().height / parseFloat(getComputedStyle(n).lineHeight)), height: box.height, text: button.textContent,
            sameLine: Math.abs(stage.top - meta.top) < 3, below: first.top - box.bottom, above: box.top - root.bottom, facts: button.querySelector('.console-event-facts').getAttribute('title') };
        });
        check(`rail ${name}: the event name takes ${lines} line(s) and the card is at least 76px`, card.lines === lines && card.height >= 75.5);
        check(`rail ${name}: stage and date are one line, the venue is not in the card text`, card.sameLine && !card.text.includes('컨벤션홀'));
        if (id === twoLineId) check('rail: the venue is the tooltip of the stage line', (card.facts ?? '').includes('모아 컨벤션홀 3층 그랜드홀'));
        check(`rail ${name}: 12px or more between the card and the first menu row (${card.below}px), 8px above (${card.above}px)`, card.below >= 12 && card.above >= 7.5);
        if (id === fixture.eventId) {
          const dot = await page.evaluate(() => {
            const button = document.querySelector('.nav-event-card button'); const box = button.getBoundingClientRect();
            const count = button.querySelector('.console-event-count'); if (!count) return null; const d = count.getBoundingClientRect();
            const clash = (el) => { const r = el.getBoundingClientRect(); return !(d.right <= r.left || d.left >= r.right || d.bottom <= r.top || d.top >= r.bottom); };
            return { w: Math.round(d.width), h: Math.round(d.height), corner: d.top - box.top <= 12 && box.right - d.right <= 12, clash: clash(button.querySelector('.console-event-name')) || clash(button.querySelector('span[aria-hidden="true"]:last-child')),
              name: count.getAttribute('aria-label'), title: count.getAttribute('title'), digit: getComputedStyle(count).fontSize };
          });
          check('rail: the other-events approvals are a 9px dot at the card corner, clear of the name and chevron, named 다른 행사 승인 대기 N건', dot && dot.w === 9 && dot.h === 9 && dot.corner && !dot.clash && dot.name === '다른 행사 승인 대기 2건' && dot.title === dot.name && dot.digit === '0px');
        }
        for (const [width, height] of [[1440, 900], [1440, 800], [1366, 700]]) {
          await page.setViewportSize({ width, height });
          const usable = await railUsable(page);
          check(`rail ${name}: at ${width}x${height} the foot is on screen, the current row is in view, no row name is clipped (${JSON.stringify(usable)})`, usable.footVisible && usable.activeVisible && usable.clipped.length === 0);
        }
        await context.close();
      }

      // M1 + L5: the open list and the closing paths, 390x844 and 320x640, with ten or more events.
      const listState = (page) => page.evaluate(() => {
        const gone = (selector) => { const el = document.querySelector(selector); return !el || el.getClientRects().length === 0; };
        const nav = document.querySelector('#console-global-menu');
        const groups = [...nav.querySelectorAll('nav[aria-label="행사 바꾸기"] div')].find((node) => node.className.includes('groups'));
        return {
          menuHidden: nav.hidden, tilesGone: gone('.console-menu-hubs'), searchGone: gone('.console-menu-event search'), footGone: gone('.console-rail-foot'),
          panel: nav.querySelector('nav[aria-label="행사 바꾸기"]') !== null, bottom: nav.getBoundingClientRect().bottom, vh: innerHeight,
          groups: groups ? [groups.scrollHeight, groups.clientHeight] : null, events: nav.querySelectorAll('nav[aria-label="행사 바꾸기"] li').length,
          cardTop: Math.round(document.querySelector('.console-menu-event button[aria-controls]')?.getBoundingClientRect().top ?? -1),
        };
      });
      const menuButton = (page) => page.getByRole('button', { name: '메뉴', exact: true });
      const cardOf = (page) => page.locator('.console-menu-event button[aria-controls]');
      const openList = async (page) => { await cardOf(page).click(); await page.locator('nav[aria-label="행사 바꾸기"] li').first().waitFor(); await page.waitForTimeout(250); };
      const assertFreshOpen = async (page, label) => {
        await menuButton(page).click();
        await cardOf(page).waitFor();
        const state = await listState(page);
        check(`${label}: reopening the drawer shows the page tiles with the list closed`, !state.menuHidden && !state.tilesGone && !state.searchGone && !state.footGone && !state.panel);
      };
      for (const [width, height] of [[390, 844], [320, 640]]) {
        const tag = `${width}x${height}`;
        const path0 = `/console/events/${fixture.eventId}/participants`;
        const { page, context } = await fresh({ width, height }, path0);
        await menuButton(page).click();
        await cardOf(page).waitFor({ timeout: 15000 });
        const closedState = await listState(page);
        const rhythm = await page.evaluate(() => {
          const card = document.querySelector('.console-menu-event button[aria-controls]').getBoundingClientRect();
          const search = document.querySelector('.console-menu-event search').getBoundingClientRect();
          // v1.2: the menu is seven labelled groups, so the first block under the search is the first group (its label), not the first link.
          const tile = document.querySelector('.console-menu-hubs').firstElementChild.getBoundingClientRect();
          return { cardToSearch: search.top - card.bottom, searchToTile: tile.top - search.bottom };
        });
        check(`${tag}: 12px from the card to the menu search and 8px or more from the search to the first menu group (${rhythm.cardToSearch}px, ${rhythm.searchToTile}px)`, rhythm.cardToSearch === 12 && rhythm.searchToTile >= 8);
        await openList(page);
        const open = await listState(page);
        check(`${tag}: ten or more events scroll inside the list and the drawer ends inside the screen`,
          open.events >= 10 && open.groups && open.groups[0] > open.groups[1] && open.bottom <= open.vh);
        check(`${tag}: the card stays where it was when the list opens (no jump)`, open.cardTop === closedState.cardTop);

        // Closing paths: each ends with the drawer closed, and the next opening starts from the tiles.
        // (a) Escape from the 전체 행사 row, outside the list.
        await page.locator('#workspace-events-link-global').focus();
        await page.keyboard.press('Escape');
        check(`${tag}: Escape outside the list closes the drawer`, (await listState(page)).menuHidden);
        await assertFreshOpen(page, `${tag} Escape outside the list`);
        // (b) Tab out of the last link of the list.
        await openList(page);
        await page.locator('nav[aria-label="행사 바꾸기"] a').last().focus();
        await page.keyboard.press('Tab');
        await page.waitForTimeout(150);
        check(`${tag}: Tab out of the last link closes the drawer`, (await listState(page)).menuHidden);
        await assertFreshOpen(page, `${tag} Tab out of the list`);
        // (c) The menu button with Enter and Space.
        for (const key of ['Enter', 'Space']) {
          await openList(page);
          await menuButton(page).focus();
          await page.keyboard.press(key);
          check(`${tag}: ${key} on the menu button closes the drawer`, (await listState(page)).menuHidden);
          await assertFreshOpen(page, `${tag} ${key} on the menu button`);
        }
        // (d) Browser Back after choosing another event.
        await openList(page);
        await page.locator('nav[aria-label="행사 바꾸기"] a', { hasText: '시연 행사 3' }).first().click();
        await page.waitForURL(/audit-many-3-/, { timeout: 15000 });
        await page.goBack();
        await page.waitForURL(new RegExp(fixture.eventId), { timeout: 15000 });
        await menuButton(page).waitFor();
        if (await page.locator('#console-global-menu').isVisible()) await menuButton(page).click();
        await assertFreshOpen(page, `${tag} browser Back`);
        // The card also takes focus when it opens the list, so Escape closes the list and not the drawer.
        await page.locator('.console-menu-event search input').focus();
        await cardOf(page).evaluate((node) => node.click());
        await page.locator('nav[aria-label="행사 바꾸기"] li').first().waitFor();
        await page.keyboard.press('Escape');
        const afterEsc = await listState(page);
        check(`${tag}: focus was in the folded search; the card takes it, so Escape closes the list only`, !afterEsc.menuHidden && !afterEsc.panel && !afterEsc.tilesGone);
        await context.close();
      }

      // L5: loading and failed lists fold the drawer without breaking it.
      for (const mode of ['loading', 'failed']) {
        const { page, context } = await fresh({ width: 320, height: 640 }, `/console/events/${longId}/participants`);
        await menuButton(page).click();
        await cardOf(page).waitFor({ timeout: 15000 });
        let release;
        const gate = new Promise((resolve) => { release = resolve; });
        await page.route('**/api/console/directory', async (route) => {
          if (mode === 'loading') { await gate; await route.continue(); } else await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' });
        });
        await cardOf(page).click();
        await page.locator(mode === 'loading' ? 'nav[aria-label="행사 바꾸기"] [role="status"]' : 'nav[aria-label="행사 바꾸기"] [role="alert"]').waitFor();
        const note = await page.evaluate(() => {
          const nav = document.querySelector('#console-global-menu'); const card = document.querySelector('.console-menu-event button[aria-controls]').getBoundingClientRect();
          return { bottom: nav.getBoundingClientRect().bottom, vh: innerHeight, cardHeight: card.height, cardInside: card.top >= 0 && card.bottom <= innerHeight, retry: !!nav.querySelector('nav[aria-label="행사 바꾸기"] button') };
        });
        check(`320x640 ${mode} list: the drawer stays inside the screen with the card (two-line name) whole`, note.bottom <= note.vh && note.cardInside && note.cardHeight >= 76);
        if (mode === 'failed') check('320x640 failed list: 다시 시도 is reachable', note.retry);
        await cardOf(page).click();
        check(`320x640 ${mode} list: pressing the card brings the tiles back`, (await listState(page)).panel === false && !(await listState(page)).tilesGone);
        release();
        await context.close();
      }
    }
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
  const failed = results.filter(([, ok]) => !ok);
  console.log(`event switcher checks: ${results.length - failed.length}/${results.length} passed`);
  assert.equal(failed.length, 0, `failed: ${failed.map(([name]) => name).join('; ')}`);
}

main().catch((error) => { console.error(error); process.exit(1); });
