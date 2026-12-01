'use strict';

// 개요의 「행사 일정」과 「최근 출입」(docs/design-decisions.md G1~G6), real browser, real build.
// 오늘이 아닌 날짜는 날짜별 목록(막대·시각선 없음, 다음 한 행만 진하게), 오늘은 기존 시간표,
// 기록 0건은 얇은 한 줄(권한 없는 배정 데스크 변형은 링크 없음), 확인 불가는 빈 상태와 다르다.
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

    // ---- 1) not today: event day with two programs, another day with one (G1, G3, G4) ----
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
    const md = (date) => `${Number(date.slice(5, 7))}.${Number(date.slice(8, 10))}`;
    for (const width of [1440, 390]) {
      await open(width, width === 390 ? 844 : 900);
      const probe = await schedule.evaluate((root, args) => {
        const cs = (e) => getComputedStyle(e);
        const heads = [...root.querySelectorAll('h3')].map((h) => h.textContent.trim());
        const rows = [...root.querySelectorAll('li')].map((li) => { const r = li.getBoundingClientRect(); const title = li.querySelector('strong'); return { text: li.innerText.replace(/\s+/g, ' ').trim(), next: li.hasAttribute('data-next'), weight: cs(title).fontWeight, h: Math.round(r.height), w: Math.round(r.width) }; });
        const lists = [...root.querySelectorAll('ol')].map((ol) => ol.getAttribute('aria-label'));
        const link = [...root.querySelectorAll('a')].find((a) => a.textContent.includes('일정 관리'));
        const lr = link.getBoundingClientRect(); const go = link.querySelector('[class*="rosterGo"]');
        const nextLine = [...root.querySelectorAll('p')].find((p) => p.textContent.trim().startsWith('다음'));
        return {
          heads, rows, lists, hasTrack: !!root.querySelector('[data-track]'), hasNowLine: /이후 일정 없음/.test(root.innerText), text: root.innerText,
          link: { href: link.getAttribute('href'), h: Math.round(lr.height), color: cs(go).color, weight: cs(go).fontWeight, deco: cs(go).textDecorationLine, text: link.textContent.trim(), name: link.innerText.trim() },
          nextLine: nextLine && { text: nextLine.textContent.trim(), bg: cs(nextLine).backgroundColor },
          chip: !!root.querySelector('[class*="nowLine"]'),
        };
      });
      const dayRe = (date) => new RegExp(`^${md(date)} [일월화수목금토] · D-\\d+$`, 'u');
      assert.equal(probe.hasTrack, false, `a distant date draws no time bar @${width}`);
      assert.equal(probe.hasNowLine, false, 'no "이후 일정 없음" in a picture');
      assert.equal(probe.heads.length, 2);
      assert.match(probe.heads[0], dayRe(eventDay)); assert.match(probe.heads[1], dayRe(other));
      assert.equal(probe.rows.length, 4, 'every registered program is a row');
      assert.match(probe.rows[0].text, /^10:00–11:00 개회 및 기조 발표 대강당$/u);
      assert.match(probe.rows[3].text, /^시간 미정 시간 미정 행사 로비$/u);
      assert.equal(probe.rows.filter((r) => r.next).length, 1, 'exactly one next row');
      assert.equal(probe.rows[0].next, true);
      assert.ok(Number(probe.rows[0].weight) >= 700 && probe.rows.slice(1).every((r) => Number(r.weight) < 700), `only the next row is heavy: ${JSON.stringify(probe.rows.map((r) => r.weight))}`);
      assert.deepEqual(probe.lists, [`${md(eventDay)} 일정 2개`, `${md(other)} 일정 2개`]);
      assert.equal(probe.chip, false, 'no gray next chip');
      assert.equal(probe.nextLine.text, `다음 · ${md(eventDay)} 10:00 개회 및 기조 발표 · 대강당`);
      assert.equal(probe.nextLine.bg, 'rgba(0, 0, 0, 0)');
      assert.equal(probe.link.href, `/console/events/${f.eventId}/content`);
      assert.equal(probe.link.text, '일정 관리›');
      assert.ok(probe.link.h >= 44 && probe.link.deco === 'none' && Number(probe.link.weight) >= 600, JSON.stringify(probe.link));
      assert.equal(probe.link.color, 'rgb(142, 53, 31)', 'D3 link is brand text');
      await page.screenshot({ path: path.join(out, `schedule-list-${width}.png`), fullPage: true });
      console.log(`list@${width}`, JSON.stringify({ heads: probe.heads, rows: probe.rows, link: probe.link, nextLine: probe.nextLine }));
    }

    // ---- 2) today keeps the bar, the now line and the running summary (G2) ----
    const today = ymd(noon);
    await db.query("UPDATE events SET payload=jsonb_set(payload,'{date}',to_jsonb($2::text)), revision=revision+1 WHERE id=$1", [f.eventId, today]);
    const at = (minutes) => { const d = new Date(noon.getTime() + minutes * 60000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const ws = await workspace(); ws.program = [];
    await writeWorkspace(ws);
    await command('program.save', { title: '지금 진행', date: today, start: at(-20), end: at(25), place: '본관', published: true });
    await command('program.save', { title: '이어지는 세션', date: today, start: at(60), end: at(100), place: '별관', published: true });
    for (const width of [1440, 390]) {
      await open(width, width === 390 ? 844 : 900);
      const probe = await schedule.evaluate((root) => ({
        track: !!root.querySelector('[data-track]'), lists: root.querySelectorAll('h3').length,
        nowMarker: !!root.querySelector('[class*="now"]:not([class*="nowLine"])'), running: [...root.querySelectorAll('[class*="nowLine"]')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()),
        title: root.querySelector('h2').textContent,
      }));
      assert.equal(probe.title, '오늘의 일정');
      assert.equal(probe.track, true, `today keeps the time bar @${width}`);
      assert.equal(probe.lists, 0, 'no dated list today');
      assert.ok(probe.nowMarker, 'the now line is drawn');
      assert.match(probe.running[0] ?? '', /^진행 중 지금 진행 본관 · 25분 남음$/u);
      await page.screenshot({ path: path.join(out, `schedule-today-${width}.png`), fullPage: true });
      console.log(`today@${width}`, JSON.stringify(probe));
    }

    // ---- 3) recent entries: zero records is one thin line; one record is the card (G5) ----
    const recent = page.locator('#event-recent-heading');
    for (const width of [1440, 390]) {
      await open(width, width === 390 ? 844 : 900);
      const probe = await page.evaluate(() => {
        const h = document.querySelector('#event-recent-heading'); const box = h.parentElement; const r = box.getBoundingClientRect();
        const link = [...box.querySelectorAll('a')].map((a) => ({ text: a.textContent.trim(), href: a.getAttribute('href'), h: Math.round(a.getBoundingClientRect().height), color: getComputedStyle(a.querySelector('[class*="rosterGo"]')).color }));
        const refresh = box.querySelector('button[aria-label="출입 기록 새로고침"]');
        const sched = document.querySelector('[aria-labelledby="event-runbook-heading"]').getBoundingClientRect();
        return { tag: h.tagName, title: h.textContent.trim(), text: box.innerText.replace(/\s+/g, ' ').trim(), h: Math.round(r.height), w: Math.round(r.width), x: Math.round(r.x), link, refresh: refresh ? getComputedStyle(refresh).display : 'missing', below: r.top >= sched.bottom - 1, schedW: Math.round(sched.width) };
      });
      assert.equal(probe.title, '최근 출입');
      assert.match(probe.text, /^최근 출입 · 아직 기록이 없습니다 현장 관리 ›$/u);
      assert.ok(!/입장을 받으면/.test(probe.text), 'no sentence repeating 현장 관리');
      assert.equal(probe.link.length, 1); assert.equal(probe.link[0].href, `/console/events/${f.eventId}/operations`);
      assert.ok(probe.link[0].h >= 44 && probe.link[0].color === 'rgb(142, 53, 31)');
      assert.ok(probe.h <= 90, `one thin line, not a card: ${probe.h}px`);
      assert.notEqual(probe.refresh, 'missing', 'the refresh button keeps its accessible name');
      assert.ok(probe.below, 'the thin line sits below the schedule');
      await page.screenshot({ path: path.join(out, `recent-thin-${width}.png`), fullPage: true });
      console.log(`recent-thin@${width}`, JSON.stringify(probe));
    }
    // unavailable is not empty
    checksUnavailable = true;
    await open(1440);
    await page.getByText('출입 기록을 확인할 수 없습니다', { exact: true }).waitFor();
    assert.equal(await page.getByText('아직 기록이 없습니다').count(), 0, 'unreadable records never read as empty');
    checksUnavailable = false;
    // one record: the list card stays as it was
    const withCheck = await workspace();
    const person = withCheck.participants.find((p) => p.status === 'APPROVED');
    withCheck.checks = [{ id: 'audit-check-1', name: person.name, action: 'IN', at: new Date().toISOString(), deskId: (withCheck.desks || [])[0]?.id || '', participantId: person.id }];
    await writeWorkspace(withCheck);
    for (const width of [1440, 390]) {
      await open(width, width === 390 ? 844 : 900);
      const probe = await page.evaluate(() => {
        const h = document.querySelector('#event-recent-heading'); const box = h.closest('[class*="regionRecent"]'); const r = box.getBoundingClientRect();
        return { rows: box.querySelectorAll('li').length, h: Math.round(r.height), border: getComputedStyle(box).borderTopWidth, link: [...box.querySelectorAll('a')].map((a) => a.textContent.trim()) };
      });
      assert.equal(probe.rows, 1); assert.deepEqual(probe.link, ['현장 관리']); assert.ok(probe.h > 90, `with a record it is the card: ${probe.h}`);
      await page.screenshot({ path: path.join(out, `recent-card-${width}.png`), fullPage: true });
      console.log(`recent-card@${width}`, JSON.stringify(probe));
    }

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

    // ---- 6) ended and archived: the thin line stays in its named area, below the status card (not at the top of the page) ----
    for (const stage of ['ENDED', 'ARCHIVED']) {
      await db.query("UPDATE events SET payload=jsonb_set(payload,'{stage}',to_jsonb($2::text)), revision=revision+1 WHERE id=$1", [f.eventId, stage]);
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.goto(overview);
        await page.locator('#event-recent-heading').waitFor();
        await page.waitForTimeout(500);
        const boxes = await page.evaluate(() => {
          const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY), left: Math.round(r.left), width: Math.round(r.width) }; };
          const recent = document.querySelector('#event-recent-heading').parentElement;
          return { recent: box(recent), status: box(document.querySelector('[aria-labelledby="event-close-status-heading"]')), runbook: box(document.querySelector('[aria-labelledby="event-runbook-heading"]')), main: box(document.querySelector('main')), thin: recent.className.includes('recentCompact') };
        });
        console.log(`done-stage ${stage}@${width}`, JSON.stringify(boxes));
        assert.ok(boxes.thin && boxes.status && boxes.runbook, 'the stage shows its status card, schedule and the thin line');
        assert.ok(boxes.recent.top >= boxes.status.bottom - 1, `${stage}@${width}: the thin line is below the status card, not at the top`);
        assert.ok(boxes.recent.top >= boxes.runbook.bottom - 1, `${stage}@${width}: and below the schedule`);
        assert.ok(boxes.recent.top > boxes.main.top + 100, `${stage}@${width}: not the first thing on the page`);
        assert.ok(boxes.recent.height === undefined || boxes.recent.bottom - boxes.recent.top <= 100, 'still one thin line');
        await page.screenshot({ path: path.join(out, `recent-${stage.toLowerCase()}-${width}.png`), fullPage: true });
      }
    }
    assert.deepEqual(errors, []);
    console.log('Overview schedule and recent entries: list when not today, bar today, thin line when empty, desk variant without link');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
