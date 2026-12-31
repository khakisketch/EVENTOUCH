'use strict';

// 행사 홈의 「일정」과 「누적 입장」. 오늘 일정이 있으면 오늘, 없으면 다가오는 날, 그것도 없으면 마지막 날을 보인다. 지금 하는 것은 「진행 중」이고,
// 켜 둔 채로도 시간이 지나면 「끝남」이 된다. 출입 기록이나 명단을 읽지 못하면 0명이라 하지 않고 「확인 불가」라고 한다.
// 스태프 계정에는 행사 전체의 숫자 대신 일하는 자리로 가는 버튼 하나만 있다.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { source: axeSource } = require('axe-core');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, closeStep } = require('./ui-journey-helpers.cjs');
const { startAuditFixture, cookieForContext, dayFromToday } = require('./audit-fixture.cjs');

const pad = (n) => String(n).padStart(2, '0');
const ymd = (at) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
const after = (day, days) => { const at = new Date(`${day}T00:00:00`); at.setDate(at.getDate() + days); return ymd(at); };
const named = (day) => { const at = new Date(`${day}T00:00:00`); return `${at.getMonth() + 1}월 ${at.getDate()}일 (${'일월화수목금토'[at.getDay()]})`; };

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'overview-schedule'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture({ eventDate: dayFromToday(60) });
  let browser;
  const db = f.harness.database;
  const workspace = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const writeWorkspace = (value) => db.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(value)]);
  const setStage = (stage) => db.query("UPDATE events SET payload=jsonb_set(payload,'{stage}',to_jsonb($2::text)), revision=revision+1 WHERE id=$1", [f.eventId, stage]);
  const command = async (name, payload) => {
    const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { method: 'POST', cookie: f.manager.cookie, body: { commandId: randomUUID(), command: name, payload } });
    assert.ok(response.status < 300, `${name}: ${response.status} ${JSON.stringify(response.json)}`);
  };
  /** 일정을 이것만 남긴다: [날짜, 시작, 끝, 이름, 장소]. 시각이 빈 것은 예전 자료에만 있어 저장한 뒤에 지운다. */
  const setDays = async (list) => {
    const clean = await workspace(); clean.program = []; await writeWorkspace(clean);
    for (const [date, start, end, title, place = ''] of list) await command('program.save', { title, date, start: start || '15:00', end: end || '16:00', place, published: true });
    const seeded = await workspace();
    for (const [, start, , title] of list) if (!start) for (const words of [seeded.program.find((item) => item.title === title)].flatMap((item) => [item, item.draft ?? {}])) Object.assign(words, { start: '', end: '' });
    await writeWorkspace(seeded);
  };
  try {
    browser = await launchBrowser();
    const errors = [];
    // 자정 근처에 돌려도 날짜가 넘어가지 않게 브라우저 시계를 오늘 낮 12시로 고정한다(서버와 자료는 그대로). 홈이 시계를 보는 간격만 줄인다.
    const noon = new Date(); noon.setHours(12, 0, 0, 0);
    const today = ymd(noon);
    const start = async (who, size) => {
      const context = await browser.newContext({ viewport: size, locale: 'ko-KR', reducedMotion: 'reduce' });
      await context.addCookies([{ ...cookieForContext(f, who), url: f.baseUrl }]);
      const page = await context.newPage(); page.setDefaultTimeout(15000);
      await page.clock.setFixedTime(noon);
      // 고정한 시계가 타이머도 바꿔 두므로 간격은 그 뒤에 줄인다.
      await context.addInitScript(() => {
        const original = window.setInterval.bind(window);
        window.setInterval = (handler, delay, ...args) => original(handler, delay === 30000 ? 500 : delay, ...args);
      });
      page.on('pageerror', (error) => errors.push(`${who}: ${error.message}`));
      return page;
    };
    const page = await start('manager', { width: 1440, height: 900 });
    const unreadable = new Set();
    await page.route(/\/api\/events\/[^/]+\/bootstrap(\?.*)?$/, async (route) => {
      if (!unreadable.size) return route.continue();
      const response = await route.fetch(); const body = await response.json();
      const ws = body.state?.workspaces?.[f.eventId];
      if (ws) for (const part of unreadable) ws.reportSourceAvailability = { ...ws.reportSourceAvailability, [part]: false };
      await route.fulfill({ response, json: body });
    });
    const home = `${f.baseUrl}/console/events/${f.eventId}`;
    const day = page.locator('section[aria-labelledby="home-day"]');
    const tasks = page.locator('section[aria-labelledby="home-tasks"]');
    const entry = page.locator('section[aria-labelledby="home-entry"]');
    const open = async () => { await page.goto(home); await day.waitFor(); };
    const title = async (words) => assert.equal((await day.getByRole('heading', { level: 2 }).innerText()).trim(), words);
    /** 보이는 줄 그대로: [시각, 이름, 장소, 상태, 지금 줄인지]. */
    const lines = () => day.locator('li').evaluateAll((items) => items.map((item) => [
      item.querySelector('time').textContent.trim(), item.querySelector('b').textContent.trim(), item.querySelector('small')?.textContent.trim() ?? '',
      item.lastElementChild.textContent.trim(), item.getAttribute('aria-current') === 'time',
    ]));
    const look = async (name) => {
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${name}: no sideways scroll at ${width}`);
        const small = await page.locator('[data-event-home] :is(a, button):visible').evaluateAll((items) => items.map((item) => [item.textContent.trim(), Math.round(item.getBoundingClientRect().height)]).filter(([, height]) => height < 44));
        assert.deepEqual(small, [], `${name}: everything to press is at least 44px tall at ${width}`);
        await page.screenshot({ path: path.join(out, `${name}-${width}.png`), fullPage: true });
      }
      await page.addScriptTag({ content: axeSource });
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document)).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => [v.id, v.nodes.map((n) => n.target)])), [], `${name}: axe`);
      await page.setViewportSize({ width: 1440, height: 900 });
    };

    // 일정이 없으면 넣는 곳으로 보낸다.
    await setDays([]);
    await open();
    await title('행사 일정');
    await day.getByText('등록된 일정이 없습니다.', { exact: true }).waitFor();
    await look('none');
    await day.getByRole('link', { name: '일정 추가', exact: true }).click();
    await page.waitForURL(/\/settings\?open=schedule$|\/settings$/);
    await atStep(page, 'schedule');
    await closeStep(page);

    // 오늘 것이 없으면 다가오는 날: 날짜를 제목에 적고 모두 「예정」이다. 그다음 날 것은 섞지 않는다.
    const eventDay = (await db.query("SELECT payload->>'date' AS d FROM events WHERE id=$1", [f.eventId])).rows[0].d;
    assert.ok(eventDay > after(today, 1), 'the fixture event is in the future');
    await setDays([
      [after(eventDay, 1), '09:30', '10:30', '둘째 날 워크숍', '세미나실'], [eventDay, '12:00', '13:00', '점심'], [eventDay, '10:00', '11:00', '개회 및 기조 발표', '대강당'],
      [eventDay, '', '', '시간 미정 행사', '로비'], [after(today, -1), '10:00', '11:00', '어제 준비 모임'],
    ]);
    await open();
    await title(`${named(eventDay)} 일정`);
    const ahead = await lines();
    assert.deepEqual(ahead.filter(([time]) => time !== '미정'), [['10:00', '개회 및 기조 발표', '대강당', '예정', false], ['12:00', '점심', '', '예정', false]]);
    assert.deepEqual(ahead.filter(([time]) => time === '미정'), [['미정', '시간 미정 행사', '로비', '예정', false]]);
    assert.equal(await day.getByRole('link').count(), 0, 'a short day needs no link');
    await look('future');

    // 오늘: 끝난 것, 하고 있는 것, 남은 것. 새로 읽지 않아도 시간이 지나면 바뀐다.
    await setDays([
      [today, '09:00', '10:00', '참가 등록', '로비'], [today, '11:30', '12:30', '점심'], [today, '14:00', '15:00', '발표', '대강당'], [eventDay, '10:00', '11:00', '다른 날 행사'],
    ]);
    await open();
    await title('오늘의 일정');
    assert.deepEqual(await lines(), [['09:00', '참가 등록', '로비', '끝남', false], ['11:30', '점심', '', '진행 중', true], ['14:00', '발표', '대강당', '예정', false]]);
    await look('today');
    let reads = 0;
    page.on('request', (request) => { if (/\/bootstrap(\?.*)?$/.test(request.url()) && !request.url().includes('messageAttentionSummary')) reads += 1; });
    await page.clock.setFixedTime(new Date(noon.getTime() + 40 * 60_000));
    await day.locator('li').nth(1).getByText('끝남', { exact: true }).waitFor();
    assert.deepEqual((await lines()).map((line) => [line[3], line[4]]), [['끝남', false], ['끝남', false], ['예정', false]]);
    assert.equal(reads, 0, 'the home follows the clock without reading the event again');
    await page.clock.setFixedTime(noon);

    // 많으면 지금 있는 자리부터 여섯 줄이고, 나머지는 한 번 눌러 모두 본다. 이름이 길어도 줄이 깨지지 않는다.
    const long = '아주 긴 이름의 일정도 휴대폰에서 글자가 하나씩 떨어지지 않고 줄을 바꾸어 끝까지 보입니다';
    await setDays([['07:00', '07:30'], ['08:00', '08:30'], ['09:00', '09:30'], ['10:00', '10:30'], ['11:45', '12:15'], ['13:00', '13:30'], ['14:00', '14:30'], ['15:00', '15:30'], ['16:00', '16:30'], ['17:00', '17:30']]
      .map(([from, to], index) => [today, from, to, index === 5 ? long : `${index + 1}번째 일정`, index % 2 ? '행사장 2층 대회의실' : '']));
    await open();
    await title('오늘의 일정');
    assert.deepEqual((await lines()).map(([time, , , state]) => [time, state]), [['10:00', '끝남'], ['11:45', '진행 중'], ['13:00', '예정'], ['14:00', '예정'], ['15:00', '예정'], ['16:00', '예정']]);
    await look('many');
    await day.getByRole('link', { name: '일정 10개 모두 보기', exact: true }).click();
    assert.equal(await (await atStep(page, 'schedule')).getByText('번째 일정', { exact: false }).count() >= 9, true, 'the whole list is one press away');
    await closeStep(page);

    // 읽지 못한 것을 0명이나 「없습니다」로 말하지 않는다.
    unreadable.add('checks');
    await open();
    await entry.getByText('확인 불가', { exact: true }).waitFor();
    await entry.getByText('출입 기록을 읽지 못했습니다. 새로고침해도 그대로면 조직 관리자에게 알려 주세요.', { exact: true }).waitFor();
    assert.equal(await entry.getByRole('progressbar').count(), 0, 'no bar is drawn for entries that could not be read');
    await page.getByRole('list', { name: '참가자', exact: true }).getByRole('link', { name: /^참가 확정\s*8명/u }).waitFor();
    await look('entries-unreadable');
    unreadable.add('participants');
    await open();
    assert.equal(await page.getByRole('list', { name: '참가자', exact: true }).getByText('확인 불가', { exact: true }).count(), 4);
    await tasks.getByText(/^읽지 못한 자료가 있어 할 일이/u).waitFor();
    assert.equal(await tasks.getByText('지금 할 일이 없습니다.', { exact: true }).count(), 0);
    unreadable.clear();

    // 스태프는 행사 전체의 숫자를 받지 않는다.
    const staff = await start('staff', { width: 390, height: 844 });
    await staff.goto(home);
    await staff.getByText('입장·퇴장에서 참가자를 맞이하세요', { exact: true }).waitFor();
    await staff.getByText('행사 전체 숫자는 행사 운영자에게만 보입니다.', { exact: true }).waitFor();
    assert.equal(await staff.locator('[data-event-home]').count(), 0);
    assert.equal(await staff.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await staff.screenshot({ path: path.join(out, 'staff-390.png'), fullPage: true });
    const work = staff.locator('main').getByRole('link', { name: '입장·퇴장 열기', exact: true });
    assert.equal(await work.count(), 1);
    await work.click();
    await staff.waitForURL((url) => url.pathname.endsWith('/operations'));
    await staff.context().close();

    // 끝난 행사: 마지막 날의 일정이 「끝남」으로 남고, 다음 일은 결과 보고서다. 보관하면 할 일도 없다.
    await setDays([[after(today, -3), '10:00', '11:00', '첫째 날'], [after(today, -2), '10:00', '11:00', '둘째 날']]);
    await setStage('ENDED');
    await open();
    await title(`${named(after(today, -2))} 일정`);
    assert.deepEqual(await lines(), [['10:00', '둘째 날', '', '끝남', false]]);
    await entry.getByRole('link', { name: '결과 보고서 보기', exact: true }).waitFor();
    assert.equal(await entry.getByRole('link', { name: '입장·퇴장 열기', exact: true }).count(), 0);
    await look('ended');
    await setStage('ARCHIVED');
    await open();
    await page.getByText('보관한 행사라 볼 수만 있습니다.', { exact: true }).waitFor();
    assert.equal(await tasks.count(), 0, 'an archived event asks for nothing');
    await title(`${named(after(today, -2))} 일정`);

    assert.deepEqual(errors, []);
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
    console.log('Home schedule: the right day, the running clock, long lists, honest gaps, staff and finished events passed');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
