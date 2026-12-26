'use strict';

// Real participant commands and isolated PostgreSQL; no production service or
// synthetic API successes. --before captures the incumbent production build.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const path = require('node:path');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const axe = require('axe-core').source;
const { confirmAction, openSheetManage, menuTitle } = require('./ui-journey-helpers.cjs');
const { rosterFilterPillName, rosterFilterBadge, rosterFilterValue, rosterFilterRadio, rosterFilterGroup, chooseRosterFilter } = require('./roster-filter-helpers.cjs');
const before = process.argv.includes('--before');
const OUT = path.join(process.env.EVENTOUCH_CAPTURE_ROOT || defaultCaptureDir(`participant-workbench-20261027-${runStamp()}`), before ? 'before' : 'after');

async function main() {
  prepareCaptureDir(OUT);
  process.env.TMPDIR = ensureRunTmpDir(OUT);
  const buildId = fs.readFileSync(path.join(__dirname, '../apps/web/.next/BUILD_ID'), 'utf8').trim();
  const checks = [], errors = [];
  const check = (name, condition, detail = null) => { checks.push({ name, ok: Boolean(condition), detail }); assert.ok(condition, `${name}: ${JSON.stringify(detail)}`); };
  let fixture, browser, completed = false;
  try {
    fixture = await startAuditFixture({ loseFirstResponseFor: before ? null : ['participant.status', 'group.assign'] });
    const f = fixture, route = `/console/events/${f.eventId}/participants`, base = `${f.baseUrl}${route}`;
    const request = (url, options = {}) => f.helpers.requestJson(f.harness.baseUrl, url, { cookie: f.manager.cookie, ...options });
    const command = async (command, payload) => {
      const r = await request(`/api/events/${f.eventId}/commands`, { method: 'POST', body: { commandId: crypto.randomUUID(), command, payload } });
      assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json;
    };
    const workspace = async () => (await request('/api/bootstrap')).json.state.workspaces[f.eventId];
    await command('participant.import', { rows: ['김하늘', '이지훈', '박서연', '정민수', '신예린', '배준서'].map((name, i) => ({ name, company: ['모먼트랩', '스튜디오 온', '리프컴퍼니'][i % 3], phone: `0105555${String(i + 1).padStart(4, '0')}` })) });
    let people = (await workspace()).participants;
    const pending = people.slice(-6, -2), waiting = people.slice(-2);
    await command('participant.status', { ids: pending.map(p => p.id), status: 'PENDING' });
    await command('participant.status', { ids: waiting.map(p => p.id), status: 'WAITLIST' });
    browser = await launchBrowser();
    const context = await browser.newContext({ reducedMotion: 'reduce', timezoneId: 'Asia/Seoul' });
    await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(f.manager.cookie.slice('etko_session='.length)), domain: '127.0.0.1', path: '/' }]);
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    const loaded = async (url = base) => { await page.goto(url, { waitUntil: 'networkidle' }); await page.locator('#roster-search').waitFor(); };
    const shot = async (name, width, scan = true) => {
      await page.evaluate(() => document.fonts.ready); await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: path.join(OUT, `${name}-${width}-viewport.png`) });
      await page.screenshot({ path: path.join(OUT, `${name}-${width}.png`), fullPage: true });
      check(`${name}@${width}: no document overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if (scan) { await page.evaluate(axe); const v = await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['moderate', 'serious', 'critical'].includes(v.impact)).map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) }))); check(`${name}@${width}: axe moderate+`, v.length === 0, v); }
    };

    for (const width of [1440, 1280, 390, 320]) {
      await page.setViewportSize({ width, height: width > 768 ? 900 : 844 }); await loaded();
      if (!before) {
        // V3.3 V1·V6·V13a (2026-12-02): every width draws the visible title (h1) in the header; the rail card + lit item still name the event and page on
        // wide screens, and phones (rail collapsed) add the plain event name (no link, no breadcrumb) ABOVE the title.
        const header = await page.locator('main header').first().evaluate(el => {
          const box = node => { if (!node) return null; const rect = node.getBoundingClientRect(); return { top: rect.top, width: rect.width, height: rect.height }; };
          const title = el.querySelector('h1');
          const eventName = el.querySelector('[class*="pageMeta"]');
          const side = document.querySelector('.console-sidebar');
          const lit = side?.querySelector('a[aria-current="page"]');
          const eventLink = [...(side?.querySelectorAll('a') ?? [])].find(link => /\/console\/events\/[^/]+$/.test(link.getAttribute('href') ?? ''));
          return {
            title: title?.textContent.trim(), titleBox: box(title), eventBox: box(eventName), eventLinkInHeader: [...el.querySelectorAll('a')].some(link => /\/console\/events\/[^/]+\/?$/.test(link.getAttribute('href') ?? '')),
            // V3.3: the 명단 | 참가 접수 switch is made of links; only a link back to the event overview would be a breadcrumb.
            railVisible: Boolean(side && side.getBoundingClientRect().width > 0 && getComputedStyle(side).visibility !== 'hidden'),
            railLit: lit?.textContent.trim() ?? null, railEventHref: eventLink?.getAttribute('href') ?? null,
          };
        });
        const titleDrawn = header.titleBox.width > 0 && header.titleBox.height > 0;
        check(`header@${width}: the visible title names the page on every width; wide screens keep the rail card and lit item, phones put the event name above the title`, header.title === menuTitle('participants') && !header.eventLinkInHeader && titleDrawn && (width > 768
          ? header.railVisible && header.railLit?.includes(menuTitle('participants')) && header.railEventHref?.includes('/console/events/')
          : header.eventBox?.width > 0 && header.eventBox.height > 0 && header.eventBox.top < header.titleBox.top), header);
        const table = page.getByRole('table', { name: /참가자 목록/ });
        check(`roster@${width}: correct responsive data surface`, width > 768 ? await table.isVisible() : await page.locator('li[class*="participantRow"]').first().isVisible());
        check(`roster@${width}: no permanent inspector`, await page.locator('[class*="rosterInspector"]').count() === 0);
        if (width > 768) check(`roster@${width}: table owns width`, await table.evaluate(el => el.getBoundingClientRect().width / el.closest('main').getBoundingClientRect().width > .85));
        // Reopened 2026-12-01: the standing count line is gone; a result count ("N명 / 전체 M명") appears only while a
        // filter is active, so the always-present live region is empty on the unfiltered roster. The refresh icon sits in
        // the toolbar (44px, accessible name 새로고침; the check time is only its tooltip) on wide screens; on phones the
        // toolbar slot is hidden and 새로고침 is an item inside the ⋯ menu.
        check(`roster@${width}: no standing count text on the unfiltered roster`, (await page.locator('.participant-count').innerText()).trim() === '');
        if (width > 768) {
          const refreshBox = await page.getByRole('button', { name: '새로고침', exact: true }).first().boundingBox();
          check(`roster@${width}: refresh icon is a touch-sized toolbar button`, !!refreshBox && refreshBox.width >= 40 && refreshBox.height >= 40, refreshBox);
        } else {
          check(`roster@${width}: toolbar refresh slot is hidden on phones`, !(await page.locator('[class*="refreshSlot"]').first().isVisible()));
          await page.locator('summary[aria-label="새로고침·내보내기·가져오기"]').click();
          const menuRefresh = page.locator('[class*="utilityMenu"]').getByRole('button', { name: '새로고침', exact: true });
          const menuRefreshBox = await menuRefresh.boundingBox();
          check(`roster@${width}: ⋯ menu shows a touch-sized 새로고침 item`, await menuRefresh.isVisible() && menuRefreshBox?.height >= 44, menuRefreshBox);
          await page.locator('summary[aria-label="새로고침·내보내기·가져오기"]').click();
        }
        if (width <= 768) {
          const scope = await page.getByText('여러 명 선택', { exact: true }).isVisible()
            ? page.getByText('여러 명 선택', { exact: true })
            : page.getByRole('button', { name: /^전체 \d+명 선택$/ });
          const bounds = await scope.boundingBox();
          check(`roster@${width}: the applicable scope action is visible and touch-sized`, await scope.isVisible() && bounds?.height >= 44, bounds);
        }
      }
      await shot('roster', width);
    }
    if (before) { completed = true; return; }
    // W12 (2026-12-02): 「필터」는 아래 UI를 밀지 않고 눌린 알약에서 겹쳐 뜨는 카드다. 실제 렌더에서 약속을 잰다.
    const filterCardCase = async (width, height, { readOnly = false } = {}) => {
      const label = `${readOnly ? 'read-only ' : ''}${width}x${height}`;
      await page.setViewportSize({ width, height }); await loaded();
      const toggle = page.locator('#roster-filter-toggle'), card = page.locator('#roster-advanced-filters'), done = page.locator('#roster-filter-done');
      const measure = () => page.evaluate(() => {
        const rect = el => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
        const shown = el => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
        const first = sel => [...document.querySelectorAll(sel)].find(shown);
        const rail = document.querySelector('.console-sidebar');
        const rows = [...document.querySelectorAll('tbody tr, li[class*="participantRow"]')].filter(el => shown(el) && el.getBoundingClientRect().width > 0);
        return { toggle: rect(document.querySelector('#roster-filter-toggle')), search: rect(document.querySelector('#roster-search')), bar: rect(document.querySelector('[data-console-toolbar="main"]')),
          refresh: rect(first('button[aria-label="새로고침"]')), export: rect(first('summary[aria-label="새로고침·내보내기·가져오기"]')), imp: rect(first('[class*="toolbarImport"]')),
          row: rect(rows[0]), rows: rows.length, tabs: rect(document.querySelector('[data-count-tabs]')),
          card: shown(document.querySelector('#roster-advanced-filters')) ? rect(document.querySelector('#roster-advanced-filters')) : null, railR: rail ? rail.getBoundingClientRect().right : 0, vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth };
      });
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const near = (a, b, d = 0.6) => Math.abs(a - b) <= d;
      const closed = await measure();
      // 같은 줄의 검색·알약·액션은 y와 높이(44)가 같다. 769~1024는 액션 묶음이 아래 줄로 내려가므로 묶음끼리만 같다.
      const actions = [closed.refresh, closed.export, closed.imp].filter(Boolean);
      check(`toolbar@${label}: search, pill and actions are 44px tall and share one y per row`, [closed.search, closed.toggle, ...actions].every(r => near(r.h, 44))
        && near(closed.toggle.y, closed.search.y) && actions.every(r => near(r.y, actions[0].y)) && (width > 768 && width < 1025 ? true : near(actions[0].y, closed.search.y)), closed);
      if (width > 768 && width < 1025) check(`toolbar@${label}: only the action group wraps, the pill stays beside the search`, closed.toggle.y < actions[0].y && near(closed.toggle.y, closed.search.y));
      await toggle.click(); await card.waitFor({ state: 'visible' });
      const open = await measure();
      // 낮은 화면(가로 휴대폰)은 열릴 때 카드를 화면 안으로 한 번 스크롤한다: 그때는 알약 기준 상대 위치로 비교한다.
      const scrolled = !near(open.toggle.y, closed.toggle.y, 0.5);
      const rel = (m, k) => m[k] ? m[k].y - m.toggle.y : null;
      check(`filter-card@${label}: opening moves nothing below it${scrolled ? ' (relative to the pill; the page scrolled once to show the card)' : ''}`, scrolled
        ? height < 500 && ['row', 'tabs', 'bar', 'search'].every(k => near(rel(open, k), rel(closed, k), 0.5) || rel(closed, k) === null)
        : same(open.row, closed.row) && same(open.tabs, closed.tabs) && same(open.bar, closed.bar) && same(open.toggle, closed.toggle) && same(open.search, closed.search), { closed, open });
      // 카드는 눌린 알약에서 시작한다: 데스크톱은 알약 왼쪽 끝(툴바 상자 밖으로 나가면 오른쪽 끝)에 맞춰 바로 아래 8px, 휴대폰은 알약 줄 바로 아래 콘텐츠 폭 전체.
      check(`filter-card@${label}: the card starts at the pressed pill`, width > 768
        ? (near(open.card.x, open.toggle.x, 1) || near(open.card.r, open.toggle.r, 1)) && near(open.card.y - open.toggle.b, 8, 1.5)
        : open.card.y - open.toggle.b >= 0 && open.card.y - open.toggle.b <= 24 && open.card.x >= 0 && open.card.r <= open.vw, open);
      check(`filter-card@${label}: the card is inside the viewport and clear of the rail, no horizontal overflow`, open.card.x >= (width > 768 ? open.railR : 0) && open.card.r <= open.vw && open.card.b <= open.vh + 1 && open.docW <= open.vw + 1, open);
      check(`filter-card@${label}: 「N명 보기」 stays on screen`, await done.evaluate(el => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight + 1; }));
      check(`filter-card@${label}: a pressed chip's accessible name carries no check mark`, await page.getByRole('radio', { name: '전체 출입', exact: true }).count() === 1);
      // 선택은 즉시 적용되고 「N명 보기」 숫자는 보이는 목록 수와 같다(결과가 있는 칩과 0명인 칩 둘 다). 알약·검색·툴바·카드는 적용 전후 같은 자리·폭이다.
      const countOf = async () => Number((await done.innerText()).match(/^(\d+)명 보기$/)?.[1]);
      await chooseRosterFilter(page, 'attendance', 'NOT_ENTERED', { keepOpen: true });
      const some = await measure(), nSome = await countOf();
      check(`filter-card@${label}: 「N명 보기」 equals the visible list for a chip with results (${nSome})`, nSome >= 1 && some.rows === nSome, { nSome, rows: some.rows });
      check(`filter-card@${label}: applying a filter keeps the pill, the search, the toolbar and the card where they were`, scrolled
        // 낮은 화면은 목록이 짧아지며 스크롤 위치가 줄 수 있으니 폭·높이와 알약 기준 상대 위치로 비교한다.
        ? ['toggle', 'search', 'bar', 'card'].every(k => near(some[k].w, open[k].w, 0.5) && near(some[k].h, open[k].h, 0.5)) && ['search', 'bar'].every(k => near(rel(some, k), rel(open, k), 0.5)) && near(some.card.x, open.card.x, 0.5)
        : same(some.toggle, open.toggle) && same(some.search, open.search) && same(some.bar, open.bar) && same(some.card, open.card), { open, some });
      check(`filter-card@${label}: the pill shows a count badge, names the filter for assistive tech and the chip is pressed`, (await rosterFilterPillName(page)).includes('1개 적용 중') && (await rosterFilterBadge(page)) === '1' && await rosterFilterRadio(page, 'attendance', 'NOT_ENTERED').isChecked());
      await chooseRosterFilter(page, 'attendance', 'INSIDE', { keepOpen: true });
      const none = await measure(), nNone = await countOf();
      check(`filter-card@${label}: a chip with no results says 0명 and the list is empty, and the list changed at once`, nNone === 0 && none.rows === 0 && some.rows !== none.rows, { nNone, rows: none.rows });
      // 닫기: Esc(포커스가 칩에 있을 때와 body에 있을 때), 바깥 누름, Tab 이탈, 토글. 닫히면 포커스는 알약으로 돌아온다.
      await rosterFilterRadio(page, 'attendance', 'INSIDE').focus(); await page.keyboard.press('Escape');
      check(`filter-card@${label}: Escape closes and returns focus to the pill`, await card.isHidden() && await page.evaluate(() => document.activeElement?.id) === 'roster-filter-toggle');
      await toggle.click(); await card.waitFor({ state: 'visible' }); await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Escape');
      check(`filter-card@${label}: Escape also closes when focus is on the page body`, await card.isHidden() && await page.evaluate(() => document.activeElement?.id) === 'roster-filter-toggle');
      await toggle.click(); await card.waitFor({ state: 'visible' }); await page.locator('#roster-search').click();
      check(`filter-card@${label}: a press outside closes it`, await card.isHidden());
      await toggle.click(); await card.waitFor({ state: 'visible' }); await done.focus(); await page.keyboard.press('Tab');
      check(`filter-card@${label}: Tab out of the card closes it`, await card.isHidden());
      await toggle.click(); await card.waitFor({ state: 'visible' }); await page.locator('#roster-filter-reset').click();
      check(`filter-card@${label}: after the reset focus is on the pill, not lost`, await page.evaluate(() => document.activeElement?.id) === 'roster-filter-toggle' && (await rosterFilterValue(page, 'attendance')) === '');
      await toggle.click(); // the card is still open after the reset
      check(`filter-card@${label}: the pill toggles it closed`, await card.isHidden());
    };
    for (const [width, height] of [[1280, 900], [1200, 900], [1100, 900], [820, 900], [390, 844], [320, 700], [844, 390]]) await filterCardCase(width, height);
    // 읽기 전용(행사 종료라 「명단 가져오기」가 없다): 알약이 검색과 같은 줄이라 카드가 툴바 상자를 넘기기 쉬운 1025~1058px.
    {
      const stored = (await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload;
      const setStage = (payload) => f.harness.database.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [f.eventId, JSON.stringify(payload)]);
      await setStage({ ...stored, stage: 'ENDED' });
      try { for (const width of [1025, 1040, 1058]) await filterCardCase(width, 900, { readOnly: true }); } finally { await setStage(stored); }
    }
    // 필터가 담긴 주소: 카드는 열리지 않고, 공백이 붙은 그룹은 같은 칩이며, 목록에 없는(삭제된) 그룹은 눌린 칩으로 보인다.
    assert.equal((await request(`/api/events/${f.eventId}/commands`, { method: 'POST', body: { commandId: crypto.randomUUID(), command: 'group.save', payload: { name: '감사 그룹' } } })).status, 201); await command('group.assign', { group: '감사 그룹', ids: [people[0].id] });
    await page.setViewportSize({ width: 1280, height: 900 });
    const groupChips = () => rosterFilterGroup(page, 'group').locator('input[type="radio"]').evaluateAll(els => els.map(el => ({ value: el.value, checked: el.checked })));
    await loaded(`${base}?group=${encodeURIComponent(' 감사 그룹 ')}`);
    check('deep link: the card stays closed and the pill names the filter', await page.locator('#roster-advanced-filters').isHidden() && (await rosterFilterPillName(page)).includes('1개 적용 중'));
    let chips = await groupChips();
    check('deep link: a group with stray spaces is the ordinary chip, pressed, with no twin', chips.filter(c => c.value === '감사 그룹').length === 1 && chips.find(c => c.checked)?.value === '감사 그룹' && new Set(chips.map(c => c.value)).size === chips.length, chips);
    await loaded(`${base}?group=${encodeURIComponent('없어진 그룹')}`);
    chips = await groupChips();
    check('deep link: a group that is not in the list shows as one pressed chip next to the others', chips.filter(c => c.value === '없어진 그룹' && c.checked).length === 1 && chips.some(c => c.value === '감사 그룹' && !c.checked) && new Set(chips.map(c => c.value)).size === chips.length, chips);
    check('deep link: the empty result is an empty list', (await page.locator('tbody tr').count()) === 0 || await page.locator('tbody tr').first().isHidden());
    await page.setViewportSize({ width: 1280, height: 900 }); await loaded();
    await page.getByRole('checkbox', { name: `${pending[0].name} 선택`, exact: true }).check();
    await page.getByRole('checkbox', { name: `${pending[1].name} 선택`, exact: true }).check();
    await page.locator('#roster-search').fill(pending[1].name);
    check('hidden selection named', (await page.locator('#roster-selection-count').innerText()).includes('필터 밖 1명'));
    const handoff = page.locator('#roster-send-message');
    check('message handoff preserves full exact selection', new URL(await handoff.getAttribute('href'), base).searchParams.get('to').split(',').sort().join(',') === pending.slice(0, 2).map(p => p.id).sort().join(','));
    await shot('selected-scope', 1280);
    await page.locator('#roster-filter-toggle').click();
    await page.locator('#roster-filter-reset').click();
    check('reset retains selection', (await page.locator('#roster-selection-count').innerText()).includes('선택 2명'));
    await page.locator('#roster-search').fill(pending[1].name);
    // Reopened 2026-11-20: 필터 밖 선택이 있으면 버튼의 보이는 글자 '그룹 변경 · 현재 필터 N명'이 그대로 접근 가능한 이름이다(레이블이 이름에 포함, WCAG 2.5.3).
    await page.getByRole('button', { name: /^그룹 변경/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('그룹', { exact: true }).selectOption('VIP');
    await dialog.getByRole('button', { name: '지정', exact: true }).click();
    await f.gateway.waitForResponseLoss('group.assign');
    await dialog.getByText(/같은 요청으로 다시 시도|같은 내용으로 다시 시도/).waitFor();
    await dialog.getByRole('button', { name: '같은 요청 다시 시도', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    const groupRequests = f.gateway.commands.filter(c => c.command === 'group.assign');
    check('group response loss reuses receipt', groupRequests.length === 2 && groupRequests[0].commandId === groupRequests[1].commandId);
    people = (await workspace()).participants;
    check('group assignment excludes hidden selection', people.find(p => p.id === pending[1].id).group === 'VIP' && people.find(p => p.id === pending[0].id).group !== 'VIP');
    check('group success clears only the processed selection and retains the hidden selection', (await page.locator('#roster-selection-count').innerText()).includes('필터 밖 1명'));
    await loaded();
    const approveRow = page.getByRole('row').filter({ has: page.getByRole('checkbox', { name: `${pending[0].name} 선택`, exact: true }) });
    await approveRow.getByRole('button', { name: '승인', exact: true }).click();
    await confirmAction(page, '참가 승인');
    await f.gateway.waitForResponseLoss('participant.status');
    await page.getByRole('button', { name: '같은 요청으로 다시 시도', exact: true }).click();
    await page.getByText(`${pending[0].name} 상태를 ‘참가 확정’`, { exact: false }).first().waitFor();
    const statusRequests = f.gateway.commands.filter(c => c.command === 'participant.status');
    check('single approval reuses lost-response receipt', statusRequests.length === 2 && statusRequests[0].commandId === statusRequests[1].commandId);
    check('approval persisted', (await workspace()).participants.find(p => p.id === pending[0].id).status === 'APPROVED');
    await page.reload(); await page.locator('#roster-search').waitFor();
    check('approval survives reload', !await page.getByRole('row').filter({ has: page.getByRole('checkbox', { name: `${pending[0].name} 선택`, exact: true }) }).getByRole('button', { name: '승인', exact: true }).count());
    const detailButton = page.getByRole('button', { name: `${pending[1].name} 참가자 상세`, exact: true });
    await detailButton.click(); await dialog.getByRole('heading', { name: pending[1].name, exact: true }).waitFor();
    await shot('detail', 1280);
    await openSheetManage(dialog);
    await dialog.getByLabel(`${pending[1].name} 상태 변경`, { exact: true }).selectOption('CANCELLED');
    check('cancellation requires explicit confirm', (await workspace()).participants.find(p => p.id === pending[1].id).status === 'PENDING');
    await dialog.getByRole('button', { name: '돌아가기', exact: true }).click();
    const desktopStatus = dialog.getByLabel(`${pending[1].name} 상태 변경`, { exact: true });
    await page.waitForFunction(el => el === document.activeElement, await desktopStatus.elementHandle());
    check('cancelling the confirmation restores focus to participant status', await desktopStatus.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Escape');
    // The inspector restores focus on the next animation frame after unmount.
    await page.waitForFunction(el => el === document.activeElement, await detailButton.elementHandle());
    check('detail Escape restores trigger focus', await detailButton.evaluate(el => el === document.activeElement));
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileDetailButton = page.getByRole('button', { name: `${pending[1].name} 참가자 상세`, exact: true });
    await mobileDetailButton.click();
    await openSheetManage(dialog);
    const mobileStatus = dialog.getByLabel(`${pending[1].name} 상태 변경`, { exact: true });
    await mobileStatus.selectOption('CANCELLED');
    await dialog.getByRole('button', { name: '돌아가기', exact: true }).click();
    const mobileRestoredStatus = dialog.getByLabel(`${pending[1].name} 상태 변경`, { exact: true });
    await page.waitForFunction(el => el === document.activeElement, await mobileRestoredStatus.elementHandle());
    check('mobile cancellation restores focus to participant status', await mobileRestoredStatus.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Escape');
    await page.waitForFunction(el => el === document.activeElement, await mobileDetailButton.elementHandle());
    check('mobile detail Escape restores trigger focus', await mobileDetailButton.evaluate(el => el === document.activeElement));
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: /참가자.*이름순 정렬/ }).click();
    check('table sort reports ascending', await page.locator('th[aria-sort="ascending"]').count() === 1);
    await page.locator('summary[aria-label="새로고침·내보내기·가져오기"]').click();
    const download = page.waitForEvent('download'); await page.getByRole('button', { name: /CSV 내보내기/ }).click();
    const csvName = (await download).suggestedFilename();
    // Reopened 2026-11-24: 내보내기 파일명이 `{행사명}_참가자명단_{YYYYMMDD}.csv`로 바뀌었다. 여전히 실제 CSV 다운로드인지 확인한다.
    check('CSV download remains real', /^.+_참가자명단_\d{8}\.csv$/.test(csvName), csvName);

    // Initial failure and slow loading are transport faults, not fake API
    // success. Retrying reads the same real fixture and keeps route readiness.
    const scopedBootstrap = `**/api/events/${f.eventId}/bootstrap`;
    await page.route(scopedBootstrap, r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: '검수용 연결 실패' }) }));
    await page.reload(); await page.getByRole('button', { name: '다시 불러오기', exact: true }).waitFor(); await shot('load-error', 1280);
    await page.unroute(scopedBootstrap); await page.getByRole('button', { name: '다시 불러오기', exact: true }).click(); await page.locator('#roster-search').waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#roster-search').fill('없는참가자999'); await shot('no-match', 390);
    check('empty search keeps reset reachable', await page.getByRole('button', { name: '검색·필터 초기화', exact: true }).isVisible());
    const emptyId = `${f.eventId}-empty`;
    await f.helpers.insertEvent(f.harness.database, { orgId: f.helpers.LEGACY_ORG, id: emptyId, slug: emptyId,
      payload: { id: emptyId, slug: emptyId, name: '빈 명단 검수 행사', stage: 'LIVE' }, workspace: f.helpers.emptyWorkspace() });
    await f.helpers.insertMembership(f.harness.database, f.manager.id, emptyId, ['all']);
    await loaded(`${f.baseUrl}/console/events/${emptyId}/participants`);
    await page.getByRole('heading', { name: '아직 등록된 참가자가 없습니다.', exact: true }).waitFor();
    check('empty roster has one reachable create action', await page.getByRole('button', { name: '참가자 추가', exact: true }).count() === 1);
    await shot('empty', 390);
    check('runtime errors', errors.length === 0, errors);
    check('same build throughout', fs.readFileSync(path.join(__dirname, '../apps/web/.next/BUILD_ID'), 'utf8').trim() === buildId);
    completed = true;
  } finally {
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ buildId, before, completed, checks, errors, disclosures: ['isolated API/PostgreSQL synthetic fixture', 'Chromium; not real-device or screen-reader listening', 'no external delivery, no production modification'] }, null, 2), { mode: 0o600 });
    if (browser) await browser.close();
    if (fixture) await fixture.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
