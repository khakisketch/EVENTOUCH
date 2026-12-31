'use strict';

// 다른 노트북에서 바뀐 내용이 새로고침 없이 나오는지 본다(docs/design-decisions.md HD10). 실제 빌드·API·브라우저를 쓴다.
// 「노트북 2」가 한 화면씩 열어 두고 아무것도 누르지 않는다. 「노트북 1」의 스캔과 다른 기기의 명령(API)이 LIMIT_MS 안에 그 화면들에 나와야 한다.
// 입력 중이거나 팝업이 열린 화면은 움직이지 않고, 끝나면 그때 따라온다. 실제 스캐너·문자는 쓰지 않는다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, FIXTURE_PASSWORD } = require('./audit-fixture.cjs');
const { openAddPerson, atStep, pressStep, pickPlaces, noticeRow } = require('./ui-journey-helpers.cjs');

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
    const deskIn = (await command('desk.save', { name: '감사 실시간 데스크', action: 'IN', mode: 'desk', open: true })).desk.id;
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
    const screens = { entry: '/operations', roster: '/participants', home: '', booths: '/booths', notices: '/content', programs: '/live-board', setup: '/operations?setup=1' };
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
    /** 「최근 처리」에서 그 사람의 줄. */
    const line = (page) => page.getByRole('region', { name: '최근 처리', exact: true }).getByRole('listitem').filter({ has: page.getByText(person.name, { exact: true }) });
    await line(pages.get('entry')).waitFor();
    await pages.get('entry').getByText(/^입장 받는 중$/).first().waitFor();
    pass('a scan on laptop 1 changes the numbers, 최근 처리, the roster and the event home on laptop 2 by itself, and laptop 2 keeps waiting for its own scan');

    // 같은 사람이 QR을 다시 받아 다른 출입구로 나갔다 들어오면, 입장을 받는 노트북에는 입장이, 퇴장을 받는 노트북에는 퇴장이 한 줄씩 늘고
    // 이름을 누르면 기록이 모두 있다(HD12~HD14).
    const deskOut = (await command('desk.save', { name: '감사 실시간 출구', action: 'OUT', mode: 'desk', open: true })).desk.id;
    const laptop3 = await browser.newContext(size);
    await laptop3.addCookies(await laptop1.cookies());
    const exit = await open(laptop3, 'exit', '/operations');
    await exit.getByRole('group', { name: '찍으면 처리할 일' }).getByRole('button', { name: '퇴장', exact: true }).click();
    await exit.getByText(/^퇴장 받는 중$/).first().waitFor();
    await exit.getByText('아직 퇴장한 사람이 없습니다.', { exact: true }).waitFor();
    await exit.evaluate(() => { window.__neverReloaded = true; });
    await command('ticket.reissue', { id: person.id });
    const ticket = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.participants.find((item) => item.id === person.id).ticket;
    assert.notEqual(ticket, person.ticket, 'the ticket was issued again');
    const words = async (page) => (await line(page).allInnerTexts()).map((row) => /입장|퇴장/u.exec(row.replace(person.name, ''))[0]);
    await command('check.scan', { deskId: deskOut, expectedAction: 'OUT', ticket });
    await line(exit).waitFor({ timeout: LIMIT_MS });
    await appears('entry', (now) => inside(now) === inside(before.entry), 'the number inside after the 퇴장');
    for (const [page, listed] of [[exit, ['퇴장']], [pages.get('entry'), ['입장']], [one, ['입장']]]) assert.deepEqual(await words(page), listed, 'each screen lists its own side');
    await command('check.scan', { deskId: deskIn, expectedAction: 'IN', ticket });
    for (const page of [pages.get('entry'), one]) {
      await line(page).nth(1).waitFor({ timeout: LIMIT_MS });
      assert.deepEqual(await words(page), ['입장', '입장'], 'a line for each 입장, the newest first');
    }
    assert.deepEqual(await words(exit), ['퇴장']);
    await line(pages.get('entry')).first().getByRole('button').click();
    const records = pages.get('entry').getByRole('dialog').getByRole('region', { name: '입장·퇴장 기록', exact: true }).getByRole('listitem');
    await records.nth(2).waitFor();
    assert.deepEqual((await records.allInnerTexts()).map((text_) => text_.trim().slice(0, 2)), ['입장', '퇴장', '입장'], 'all three records, the newest first');
    await pages.get('entry').screenshot({ path: path.join(out, 'person-records-1366.png') });
    await pages.get('entry').getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).first().click();
    pass('someone whose ticket was issued again and who left and came back has a line for each on the screens of that side, and the name opens every record');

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
    const dialog = await openAddPerson(roster);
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

    // 4. 「라이브 화면」(소유자 2026-12-30: "2번으로 하자"): 새 창에 모든 TV에 지금 나오는 것이 있고, 띄운 것이 바뀌거나 TV가 끊기면 저절로 따라온다.
    // 그 창에서도 TV를 더하고 지우고, 만들어 둔 것을 띄우고 내린다(소유자 2026-12-31).
    const programs = pages.get('programs');
    const opener = programs.getByRole('link', { name: '라이브 화면 (새 창)', exact: true });
    const LOBBY = '실시간 로비 TV', HALL = '지하 2층 다목적 그랜드볼룸 입구 왼쪽 벽에 걸어 둔 큰 텔레비전';
    const [wall] = await Promise.all([programs.waitForEvent('popup'), opener.click()]);
    wall.setDefaultTimeout(15000);
    wall.on('pageerror', (error) => errors.push(`live wall: ${error.message}`));
    const press = (name) => wall.getByRole('button', { name, exact: true }).click();
    const popup = wall.getByRole('dialog').last();
    const asks = (words) => popup.getByRole('heading', { name: words, exact: true }).waitFor();
    const done = async () => { await popup.getByRole('button', { name: '닫기', exact: true }).click(); await popup.waitFor({ state: 'hidden' }); };
    const tile = (name) => wall.locator('li[data-tv]').filter({ has: wall.getByText(name, { exact: true }) });
    const inFrame = (name, words) => tile(name).frameLocator('iframe').getByText(words, { exact: true }).first();
    const openTvPage = async (name, address) => {
      const page = await (await browser.newContext(size)).newPage();
      page.on('pageerror', (error) => errors.push(`${name}: ${error.message}`));
      await page.goto(`${f.baseUrl}${address}`, { waitUntil: 'load' });
      return page;
    };
    // TV가 한 대도 없어도 이 창에서 첫 TV를 연결하고, 이어서 무엇을 띄울지 고른다.
    await wall.getByText('아직 연결한 TV가 없습니다.').waitFor();
    const lobby = await openTvPage(LOBBY, '/tv');
    await press('TV 추가');
    await press('열었습니다');
    await wall.getByLabel('TV에 나온 번호 6자리').fill((await lobby.locator('[data-tv-code]').innerText()).replace(/\D/g, ''));
    await wall.getByLabel('TV 이름').fill(LOBBY);
    await press('연결하기');
    await popup.getByText(`「${LOBBY}」를 연결했습니다.`, { exact: true }).waitFor();
    await popup.locator('[data-choice]').filter({ hasText: '실시간 설문' }).click();
    await asks(`「실시간 설문」을 ${LOBBY}에 띄울까요?`);
    await wall.screenshot({ path: path.join(out, 'live-wall-put.png') });
    await press('띄우기');
    await popup.getByText(`${LOBBY}와 참가자 휴대폰에 나오는 중`, { exact: true }).waitFor();
    await done();
    await Promise.all([lobby.getByText('실시간 설문').first().waitFor(), tile(LOBBY).getByText('실시간 설문', { exact: true }).waitFor(), wall.getByRole('button', { name: `${LOBBY} 계속 진행`, exact: true }).waitFor()]);
    pass('라이브 화면 connects a first TV by its number and puts an event that was already made on it, asking once');

    const guide = (await command('notice.save', { title: '실시간 점심 안내', body: '합성 안내', pinned: false, color: '', textColor: '', published: true })).notice.id;
    const hall = (await command('screen.create', { name: HALL, content: { kind: 'timetable' } }));
    const hallTv = await openTvPage(HALL, `/display/${hall.access.token}`);
    // 연결은 판을 바꾸지 않는 기록이라 목록을 다시 읽는 10초 안에 보인다.
    await wall.getByRole('status').getByText('TV 2대 연결됨', { exact: true }).waitFor();
    await wall.evaluate(() => { window.__neverReloaded = true; });
    await tile(HALL).getByText('일정표', { exact: true }).waitFor();
    const { screens: onList } = await (await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/screens`, { headers: { cookie: f.manager.cookie } })).json();
    const shown = onList.find((item) => item.name === LOBBY);
    const changed = Date.now();
    await command('screen.content.set', { targets: [shown.id], expected: { [shown.id]: shown.revision }, content: { kind: 'program', display: { type: 'notice', noticeId: guide } } });
    await Promise.all([tile(LOBBY).getByText('실시간 점심 안내', { exact: true }).waitFor({ timeout: LIMIT_MS }), inFrame(LOBBY, '실시간 점심 안내').waitFor({ timeout: LIMIT_MS })]);
    took.push(Date.now() - changed);
    // 이 창에서 내리면 늘 나오던 화면으로 돌아간다.
    await press(`${LOBBY} 내리기`);
    await asks(`「실시간 점심 안내」를 ${LOBBY}에서 내릴까요?`);
    await press('내리기');
    await popup.waitFor({ state: 'hidden' });
    await tile(LOBBY).getByText('환영 화면', { exact: true }).waitFor();
    await hallTv.context().close();
    await f.harness.database.query("UPDATE display_screen_tokens SET last_seen_at = now() - interval '5 minutes' WHERE event_id = $1 AND screen_id = $2", [f.eventId, hall.screen.id]);
    await wall.getByRole('status').getByText('TV 1대 끊김', { exact: true }).waitFor();
    await tile(HALL).getByText('TV가 꺼졌거나 인터넷이 끊겼습니다', { exact: true }).waitFor();
    assert.equal(await tile(HALL).locator('iframe').count(), 0, 'a lost TV shows why, not its last picture');
    const cut = (locator) => locator.evaluate((node) => node.scrollWidth > node.clientWidth);
    assert.equal(await cut(tile(HALL).getByText('연결 끊김', { exact: true })), false, 'a long TV name never cuts 연결 끊김');
    const over = (page) => page.evaluate(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth, document.documentElement.scrollHeight - document.documentElement.clientHeight]);
    assert.deepEqual(await over(wall), [0, 0], 'every TV fits in the window');
    const small44 = (page) => page.locator('main button').evaluateAll((items) => items.map((item) => [item.getAttribute('aria-label') || item.textContent, item.getBoundingClientRect()]).filter(([, box]) => box.width < 44 || box.height < 44).map(([name]) => name));
    assert.deepEqual(await small44(wall), [], 'every button can be pressed with a finger');
    assert.equal(await wall.evaluate(() => window.__neverReloaded), true, 'the window followed by itself');
    await wall.screenshot({ path: path.join(out, 'live-wall.png') });
    const windows = laptop2.pages().length;
    await opener.click();
    await wall.getByRole('status').getByText('TV 1대 끊김', { exact: true }).waitFor();
    assert.equal(laptop2.pages().length, windows, 'pressing again brings back the same window');
    // 휴대폰: 한 줄에 하나씩이고, 한 화면에 다 들어가지 않으면 끊긴 TV가 맨 위다(두 대로도 넘치게 낮은 창을 쓴다). 「이벤트 진행」 제목은 버튼 둘 옆에서도 잘리지 않는다.
    const phone = await browser.newContext({ ...size, viewport: { width: 390, height: 480 } });
    await phone.addCookies(await laptop1.cookies());
    const [small, narrow] = await Promise.all([open(phone, 'phone-wall', '/tvs'), open(phone, 'phone-programs', '/live-board')]);
    await small.getByRole('status').getByText('TV 1대 끊김', { exact: true }).waitFor();
    assert.match(await small.locator('li[data-tv]').evaluateAll((items) => items.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0].textContent), /연결 끊김/u, 'the lost TV comes first on a phone');
    assert.equal((await over(small))[0], 0, 'nothing sticks out sideways on a phone');
    assert.deepEqual(await small44(small), []);
    await narrow.getByRole('link', { name: '라이브 화면 (새 창)', exact: true }).waitFor();
    assert.equal(await cut(narrow.getByRole('heading', { level: 1 })), false, 'the title is whole next to both buttons');
    assert.equal((await over(narrow))[0], 0);
    await Promise.all([small.screenshot({ path: path.join(out, 'live-wall-390.png'), fullPage: true }), narrow.screenshot({ path: path.join(out, 'programs-390.png') })]);
    await phone.close();
    for (const key of ['phone-wall', 'phone-programs']) pages.delete(key);
    // 쓰지 않는 TV는 이 창에서 지운다: 다른 TV는 그대로다.
    await press(`${HALL} 더 보기`);
    await wall.getByRole('menuitem', { name: 'TV 지우기', exact: true }).click();
    await asks(`「${HALL}」을 지울까요?`);
    await press('지우기');
    await tile(HALL).waitFor({ state: 'detached' });
    await wall.getByRole('status').getByText('TV 1대 연결됨', { exact: true }).waitFor();
    await lobby.context().close();
    pass('라이브 화면 keeps every TV in one window, follows what a TV shows and a lost TV by itself, and takes things down and removes a TV');

    // 5. TV에서 여는 주소(/tv)는 언제나 번호부터 보여 준다(소유자 2026-12-30: 다른 TV로 바꾸려고 열었더니 전 화면으로 넘어가 번호를 볼 수 없었다).
    const tv = await (await browser.newContext(size)).newPage();
    tv.setDefaultTimeout(15000);
    tv.on('pageerror', (error) => errors.push(`tv: ${error.message}`));
    const openTv = async () => { await tv.goto(`${f.baseUrl}/tv`, { waitUntil: 'load' }); return (await tv.locator('[data-tv-code]').innerText()).trim(); };
    const showing = async () => { await tv.waitForURL(/\/display\//); return tv.url(); };
    const { screen: stage } = await command('screen.create', { name: '실시간 무대 TV', pairCode: await openTv() });
    const firstPlace = await showing();
    const again = await openTv();
    const goBack = tv.getByRole('button', { name: '「실시간 무대 TV」 화면으로 돌아가기', exact: true });
    await goBack.waitFor();
    await tv.waitForTimeout(3000);
    assert.deepEqual([new URL(tv.url()).pathname, (await tv.locator('[data-tv-code]').innerText()).trim()], ['/tv', again], 'a TV that was connected before stays on its number');
    await tv.screenshot({ path: path.join(out, 'tv-number.png') });
    await goBack.click();
    assert.equal(await showing(), firstPlace, 'one press goes back without a number');
    await command('screen.reissue', { id: stage.id, expectedGeneration: stage.generation, pairCode: await openTv() });
    assert.notEqual(await showing(), firstPlace, 'the number moves the TV to its new place');
    await tv.context().close();
    pass('the TV address always shows a number first, goes back with one press, and moves the TV when the number is used');

    // 6. 창 하나가 TV 한 대다(소유자 2026-12-30: "tv 여러대여야 해 그래야 추가를 원하는 만큼 할 수 잇지"). 한 컴퓨터에서 창을 여러 개 열어도 번호와 화면이 따로이고,
    // 띄우기와 내리기는 고른 TV만 바꾼다. 전에는 콘솔이 미리 골라 둔 TV까지 함께 바뀌었다.
    const room = await browser.newContext(size);
    const openWindow = async (name) => {
      const page = await room.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', (error) => errors.push(`${name}: ${error.message}`));
      await page.goto(`${f.baseUrl}/tv`, { waitUntil: 'load' });
      return { name, page, number: (await page.locator('[data-tv-code]').innerText()).trim() };
    };
    /** 다른 창에 나오는 화면으로 돌아가는 버튼이 없는지. 전에 나오던 화면이 아직 있는지 묻는 동안은 자리만 있다. */
    const offersNothing = async (page) => { await page.waitForTimeout(1500); return await page.locator('[data-tv-back]').count() === 0; };
    const rooms = [];
    for (const name of ['실시간 행사장 TV', '실시간 대형화면', '실시간 휴게실 TV']) rooms.push(await openWindow(name));
    assert.equal(new Set(rooms.map((item) => item.number)).size, rooms.length, 'every window has a number of its own');
    for (const item of rooms) {
      item.id = (await command('screen.create', { name: item.name, pairCode: item.number })).screen.id;
      await item.page.waitForURL(/\/display\//);
      item.place = item.page.url();
    }
    assert.equal(new Set(rooms.map((item) => item.place)).size, rooms.length, 'every TV has an address of its own');
    const spare = await openWindow('실시간 빈 창');
    assert.ok(await offersNothing(spare.page), 'a new window does not offer a screen another window is showing');
    const moved = '실시간 강연장 변경';
    const notices = pages.get('notices');
    await command('notice.save', { title: moved, body: '합성 안내', pinned: false, color: '', textColor: '', published: true });
    await noticeRow(notices, moved).getByRole('button', { name: `${moved} 화면에 띄우기`, exact: true }).click();
    const where = await atStep(notices, 'where');
    await where.locator(`[data-choice="screen:${rooms[2].id}"]`).waitFor();
    assert.equal(await where.locator('[data-choice^="screen:"][aria-pressed="true"]').count(), 0, 'with several TVs none is chosen beforehand');
    await notices.screenshot({ path: path.join(out, 'where-1366.png') });
    const shows = (item) => item.page.getByText(moved, { exact: true }).first();
    await (await pickPlaces(notices, [rooms[0].id, rooms[1].id])).click();
    await Promise.all([shows(rooms[0]).waitFor(), shows(rooms[1]).waitFor()]);
    await pressStep(notices, 'on', '내리기');
    const lower = await atStep(notices, 'lower');
    await lower.getByRole('heading', { name: '어디에서 내릴까요?', exact: true }).waitFor();
    await lower.locator(`[data-choice="screen:${rooms[0].id}"]`).click();
    await notices.screenshot({ path: path.join(out, 'lower-1366.png') });
    await pressStep(notices, 'lower', '1곳에서 내리기');
    await shows(rooms[0]).waitFor({ state: 'detached' });
    assert.deepEqual([await shows(rooms[1]).isVisible(), await shows(rooms[2]).count()], [true, 0], 'only the chosen TV changed, and the third never did');
    await pressStep(notices, 'on', '확인');
    const listed = await (await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/screens`, { headers: { cookie: f.manager.cookie } })).json();
    const { id: first, revision } = listed.screens.find((item) => item.id === rooms[0].id);
    await command('screen.delete', { ids: [first], expected: { [first]: revision } });
    await rooms[0].page.waitForURL(/\/tv$/);
    await rooms[0].page.locator('[data-tv-code]').waitFor();
    assert.ok(await offersNothing(rooms[0].page), 'a removed TV asks for a new number and does not turn into another TV');
    assert.deepEqual(rooms.slice(1).map((item) => item.page.url()), rooms.slice(1).map((item) => item.place), 'the others stay as they were');
    await room.close();
    pass('several windows on one computer are several TVs: each has its own number and address, and showing, lowering or removing changes only the TVs chosen');

    // 7. 어느 화면도 새로고침되지 않았고, 누르라는 안내도 없다.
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
