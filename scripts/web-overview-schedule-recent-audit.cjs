'use strict';

// 개요의 「일정」과 「최근 출입」(docs/design-decisions.md V19·V20, V3.3 2026-12-02), real browser, real build.
// 날짜 칩(4개 이하) + 짧은 시간순 목록 + 다음 한 행 강조, 현재 띠·진행 중 표시는 선택 날짜가 오늘일 때만, 「시간표」 버튼이
// 기존 시간 막대(오늘) 또는 날짜별 목록(오늘이 아닌 날)을 연다. 선택 날짜는 새로고침 뒤에도 유지된다.
// 관리자 보기에는 「최근 출입」이 없고(출입 읽기 실패는 누적 입장 카드의 「확인 불가」), 배정 데스크 보기만 「배정 데스크 최근 출입」을 유지한다.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'overview-schedule-recent'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const db = f.harness.database;
  const command = async (name, payload) => {
    const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      method: 'POST', cookie: f.manager.cookie, body: { commandId: randomUUID(), command: name, payload },
    });
    assert.ok(response.status < 300, `${name}: ${response.status} ${JSON.stringify(response.json)}`);
  };
  const workspace = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const writeWorkspace = async (value) => db.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(value)]);
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage();
    // 「오늘」 시나리오가 자정 근처에서 날짜를 넘기지 않게 브라우저 시계를 오늘 낮 12시로 고정한다(서버·데이터는 그대로).
    const noon = new Date(); noon.setHours(12, 0, 0, 0);
    await page.clock.setFixedTime(noon);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let checksUnavailable = false;
    await page.route('**/api/events/*/bootstrap**', async (route) => {
      const response = await route.fetch(); const body = await response.json();
      const ws = body.state?.workspaces?.[f.eventId];
      if (checksUnavailable && ws) ws.reportSourceAvailability = { ...(ws.reportSourceAvailability || {}), checks: false };
      await route.fulfill({ response, json: body });
    });
    const overview = `${f.baseUrl}/console/events/${f.eventId}`;
    const schedule = page.locator(':is(section,[role=region])[aria-labelledby="event-runbook-heading"]');
    const open = async (width = 1440, height = 900) => {
      await page.setViewportSize({ width, height });
      await page.goto(overview);
      await schedule.waitFor();
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `no horizontal overflow at ${width}`);
    };

    // ---- 1) not today: event day with two programs, another day with one timed and one untimed ----
    const eventDay = (await db.query("SELECT payload->>'date' AS d FROM events WHERE id=$1", [f.eventId])).rows[0].d;
    assert.ok(eventDay > ymd(noon), 'the fixture event is in the future');
    const other = ymd(new Date(new Date(`${eventDay}T00:00:00`).getTime() + 86400000));
    await command('program.save', { title: '개회 및 기조 발표', date: eventDay, start: '10:00', end: '11:00', place: '대강당', published: true });
    await command('program.save', { title: '점심', date: eventDay, start: '12:00', end: '13:00', place: '', published: true });
    await command('program.save', { title: '둘째 날 워크숍', date: other, start: '09:30', end: '10:30', place: '세미나실', published: true });
    // The command refuses a program without times, so an untimed one is seeded in the workspace (older data can have them).
    await command('program.save', { title: '시간 미정 행사', date: other, start: '15:00', end: '16:00', place: '로비', published: true });
    const seeded = await workspace();
    Object.assign(seeded.program.find((program) => program.title === '시간 미정 행사'), { start: '', end: '' });
    await writeWorkspace(seeded);
    const chips = () => schedule.locator('[role="radiogroup"] [role="radio"]');
    const tableButton = () => schedule.locator('button[aria-pressed]');
    const rowsOf = () => schedule.locator('ol[aria-label] > li');
    const probeSchedule = () => schedule.evaluate((root) => {
      const cs = (e) => getComputedStyle(e);
      const link = [...root.querySelectorAll('a')].find((a) => a.textContent.includes('안내 페이지'));
      const lr = link.getBoundingClientRect();
      const rows = [...root.querySelectorAll('ol[aria-label] > li')].map((li) => { const r = li.getBoundingClientRect(); return { text: li.innerText.replace(/\s+/g, ' ').trim(), next: li.hasAttribute('data-next'), status: li.dataset.status, h: Math.round(r.height) }; });
      return {
        chips: [...root.querySelectorAll('[role="radiogroup"] [role="radio"]')].map((b) => { const r = b.getBoundingClientRect(); return { text: b.innerText.replace(/\s+/g, ' ').trim(), pressed: b.getAttribute('aria-checked'), tab: b.getAttribute('tabindex'), h: Math.round(r.height) }; }),
        rows, caption: root.querySelector('p[class*="caption"]')?.textContent.trim() ?? null, band: !!root.querySelector('p[class*="band"]'), hasTrack: !!root.querySelector('[data-track]'),
        listHeads: [...root.querySelectorAll('h3')].map((h) => h.textContent.trim()), running: /진행 중/.test(root.innerText),
        link: { href: link.getAttribute('href'), h: Math.round(lr.height), color: cs(link).color, deco: cs(link).textDecorationLine, text: link.textContent.trim() },
        title: root.querySelector('h2').textContent,
      };
    });
    for (const width of [1440, 390]) {
      await open(width, width === 390 ? 844 : 900);
      const probe = await probeSchedule();
      assert.equal(probe.chips.length, 2, `a chip per program day @${width}`);
      assert.ok(probe.chips.every((chip) => chip.h >= 44), 'chips keep the 44px target');
      assert.match(probe.chips[0].text, new RegExp(`^${String(Number(eventDay.slice(5, 7))).padStart(2, '0')}\\.${eventDay.slice(8, 10)} `, 'u'));
      assert.deepEqual(probe.chips.map((chip) => chip.pressed), ['true', 'false'], 'the next program day is picked');
      assert.deepEqual(probe.chips.map((chip) => chip.tab), ['0', '-1'], 'roving tabindex: only the picked chip is a tab stop');
      assert.equal(probe.hasTrack, false, 'a distant date draws no time bar in the list view');
      assert.equal(probe.band || probe.running || probe.rows.some((row) => row.status === 'current'), false, 'no current band or 진행 중 mark on a day that is not today');
      assert.equal(probe.caption, null, 'W22: date chips replace the duplicate date and D-day caption');
      assert.equal(probe.rows.length, 2);
      assert.match(probe.rows[0].text, /^10:00 – 11:00 개회 및 기조 발표 대강당 다음$/u);
      assert.equal(probe.rows.filter((row) => row.next).length, 1, 'exactly one next row');
      assert.equal(probe.rows[0].next, true);
      assert.equal(probe.link.href, `/console/events/${f.eventId}/content/program`);
      assert.equal(probe.link.text, '안내 페이지›');
      assert.ok(probe.link.h >= 44 && probe.link.deco === 'none', JSON.stringify(probe.link));
      assert.equal(probe.link.color, 'rgb(142, 53, 31)', 'the link is brand text');
      // the second day: its timed row, then the untimed one as a row of its own (never dropped)
      await chips().nth(1).click();
      const second = await probeSchedule();
      assert.deepEqual(second.chips.map((chip) => chip.pressed), ['false', 'true']);
      assert.equal(second.caption, null, 'W22: changing the date does not reintroduce the caption');
      assert.equal(second.rows.length, 2);
      assert.match(second.rows[1].text, /^시간 미정 시간 미정 행사 로비 예정$/u);
      assert.equal(second.rows.some((row) => row.next), false, 'the next mark belongs to the first upcoming program only');
      // keyboard: ArrowLeft on the picked chip moves the pick (and the focus) to the first day
      await chips().nth(1).focus();
      await page.keyboard.press('ArrowLeft');
      assert.equal(await chips().nth(0).getAttribute('aria-checked'), 'true');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'radio', 'the focus follows the pick');
      await chips().nth(1).click();
      // 시간표 always draws bars (V19): even for days that are not today, one track per day, no now line, and no dated list
      await tableButton().click();
      const table = await probeSchedule();
      assert.equal(table.chips.length, 0, 'the chips give way to the time view');
      assert.equal(table.hasTrack, true, 'the 시간표 view draws bars for days that are not today');
      assert.equal(table.listHeads.length, 0, 'no dated list in the bar view');
      assert.equal(await schedule.locator('[data-track]').count(), 2, 'one bar track per program day');
      assert.equal(await schedule.locator('[class*="now"]:not([class*="nowLine"])').count(), 0, 'no now line on days that are not today');
      assert.match(await schedule.innerText(), /시간 미정 1개/u, 'the untimed program is told under the bars');
      assert.equal(await tableButton().getAttribute('aria-pressed'), 'true');
      await tableButton().click();
      assert.equal((await probeSchedule()).chips.length, 2);
      // a picked day survives a refresh
      await chips().nth(1).click();
      await page.getByRole('button', { name: '새로고침' }).first().click();
      await page.waitForTimeout(800);
      assert.equal(await chips().nth(1).getAttribute('aria-checked'), 'true', 'the picked day is kept after a refresh');
      await page.screenshot({ path: path.join(out, `schedule-list-${width}.png`), fullPage: true });
      console.log(`list@${width}`, JSON.stringify({ chips: probe.chips, rows: probe.rows, caption: probe.caption, link: probe.link }));
    }

    // ---- 2) today: one chip, the current band, the running mark; 시간표 opens the bar with its now line ----
    const today = ymd(noon);
    await db.query("UPDATE events SET payload=jsonb_set(payload,'{date}',to_jsonb($2::text)), revision=revision+1 WHERE id=$1", [f.eventId, today]);
    const at = (minutes) => { const d = new Date(noon.getTime() + minutes * 60000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const ws = await workspace(); ws.program = [];
    await writeWorkspace(ws);
    await command('program.save', { title: '지금 진행', date: today, start: at(-20), end: at(25), place: '본관', published: true });
    await command('program.save', { title: '이어지는 세션', date: today, start: at(60), end: at(100), place: '별관', published: true });
    for (const width of [1440, 390]) {
      await open(width, width === 390 ? 844 : 900);
      const probe = await probeSchedule();
      assert.equal(probe.title, '오늘의 일정');
      assert.equal(probe.chips.length, 1); assert.match(probe.chips[0].text, /오늘$/u);
      assert.equal(probe.band, true, 'the current band is drawn today');
      assert.equal(probe.rows[0].status, 'current'); assert.match(probe.rows[0].text, /지금 진행 본관 · 25분 남음 진행 중$/u);
      assert.equal(probe.rows[1].next, true);
      assert.equal(probe.hasTrack, false, 'the short list is the default view');
      await tableButton().click();
      const bar = await schedule.evaluate((root) => ({ track: !!root.querySelector('[data-track]'), now: !!root.querySelector('[class*="now"]:not([class*="nowLine"])') }));
      assert.equal(bar.track, true, `the 시간표 view keeps the time bar @${width}`);
      assert.ok(bar.now, 'the now line is drawn today');
      await page.screenshot({ path: path.join(out, `schedule-today-${width}.png`), fullPage: true });
      console.log(`today@${width}`, JSON.stringify({ probe, bar }));
    }

    // ---- 3) the manager overview lists no recent entries; an unreadable read shows on the entry card, not as an empty list ----
    const withCheck = await workspace();
    const person = withCheck.participants.find((p) => p.status === 'APPROVED');
    withCheck.checks = [{ id: 'audit-check-1', name: person.name, action: 'IN', at: new Date().toISOString(), deskId: (withCheck.desks || [])[0]?.id || '', participantId: person.id }];
    await writeWorkspace(withCheck);
    for (const checks of [[], withCheck.checks]) {
      withCheck.checks = checks; await writeWorkspace(withCheck);
      for (const width of [1440, 390]) {
        await open(width, width === 390 ? 844 : 900);
        assert.equal(await page.locator('#event-recent-heading').count(), 0, `no recent-entries block for managers (${checks.length} record) @${width}`);
        assert.equal(await page.getByText('최근 출입', { exact: true }).count(), 0);
        assert.equal(await page.getByText('아직 기록이 없습니다').count(), 0);
      }
    }
    checksUnavailable = true;
    await open(1440);
    await page.getByText('확인 불가', { exact: true }).first().waitFor();
    assert.equal(await page.getByText('아직 기록이 없습니다').count(), 0, 'unreadable records never read as empty');
    await page.screenshot({ path: path.join(out, 'entry-card-unreadable-1440.png'), fullPage: true });
    checksUnavailable = false;

    // ---- 4) assigned-desk view without permission: title only, no 현장 관리 link (G5) ----
    withCheck.checks = []; await writeWorkspace(withCheck);
    const staffContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await staffContext.addCookies([{ name: 'etko_session', value: decodeURIComponent(f.staff.cookie.slice('etko_session='.length)), url: f.baseUrl }]);
    const staffPage = await staffContext.newPage();
    staffPage.on('pageerror', (error) => errors.push(`staff: ${error.message}`));
    for (const width of [1440, 390]) {
      await staffPage.setViewportSize({ width, height: 900 });
      await staffPage.goto(overview);
      await staffPage.locator('#event-recent-heading').waitFor();
      const probe = await staffPage.evaluate(() => { const h = document.querySelector('#event-recent-heading'); const box = h.parentElement; return { title: h.textContent.trim(), text: box.innerText.replace(/\s+/g, ' ').trim(), links: box.querySelectorAll('a').length, h: Math.round(box.getBoundingClientRect().height), overflow: document.documentElement.scrollWidth > innerWidth + 1 }; });
      assert.equal(probe.title, '배정 데스크 최근 출입');
      assert.equal(probe.links, 0, 'no 현장 관리 link without permission');
      assert.match(probe.text, /^배정 데스크 최근 출입 · 아직 기록이 없습니다 · 마지막 갱신 \d\d:\d\d$/u);
      assert.equal(probe.overflow, false);
      await staffPage.screenshot({ path: path.join(out, `recent-staff-${width}.png`), fullPage: true });
      console.log(`recent-staff@${width}`, JSON.stringify(probe));
    }
    // ---- 5) a first record arriving by refresh swaps the thin line for the card: focus follows the button (assigned-desk view) ----
    {
      const staffWs = await workspace();
      await staffPage.setViewportSize({ width: 390, height: 900 });
      await staffPage.goto(overview);
      await staffPage.locator('#event-recent-heading').waitFor();
      assert.equal(await staffPage.locator('#event-recent-refresh').count(), 1);
      const desk = (staffWs.desks || [])[0];
      const person = staffWs.participants.find((p) => p.status === 'APPROVED');
      staffWs.checks = [{ id: 'audit-check-2', name: person.name, action: 'IN', at: new Date().toISOString(), deskId: desk ? desk.id : '', participantId: person.id }];
      await writeWorkspace(staffWs);
      await staffPage.locator('#event-recent-refresh').click();
      await staffPage.locator('#event-recent-heading ~ * li, [class*="regionRecent"] li').first().waitFor({ timeout: 10000 });
      const focused = await staffPage.evaluate(() => document.activeElement && document.activeElement.id);
      assert.equal(focused, 'event-recent-refresh', 'focus moves to the new refresh button instead of the body');
      console.log('focus handoff', focused);
      staffWs.checks = []; await writeWorkspace(staffWs);
    }

    // ---- 6) ended and archived managers: the close status card stays and there is no recent-entries block at all ----
    for (const stage of ['ENDED', 'ARCHIVED']) {
      await db.query("UPDATE events SET payload=jsonb_set(payload,'{stage}',to_jsonb($2::text)), revision=revision+1 WHERE id=$1", [f.eventId, stage]);
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.goto(overview);
        await page.locator('[aria-labelledby="event-close-status-heading"]').waitFor();
        await page.waitForTimeout(500);
        assert.equal(await page.locator('#event-recent-heading').count(), 0, `${stage}@${width}: no recent-entries block for managers`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
        await page.screenshot({ path: path.join(out, `done-${stage.toLowerCase()}-${width}.png`), fullPage: true });
      }
    }
    assert.deepEqual(errors, []);
    console.log('Overview schedule and recent entries: chips + short list, 시간표 view, no manager recent block, desk variant without link');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
