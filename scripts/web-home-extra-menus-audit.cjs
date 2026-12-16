'use strict';

// 참가자 홈의 「추가 메뉴」 (2026-12-16, 기획안 p107·p112, 소유자 요청 7번):
// 운영자가 콘솔 명령으로 기능을 켜고 끄고 메뉴를 숨기면 참가자 모바일 홈에 그대로 반영되는지,
// 네 칸(모바일 티켓·신청 정보·공지사항·프로그램)이 맞는 화면으로 가는지, 참여하기와 행사 안내가 보조 경로로 남는지 본다.
// 운영자 쪽은 실제 명령(event.features, module.save/status, venue.save, program.save, attendee.page.*)과
// 콘솔 「홈 메뉴」 화면으로만 바꾸고, 참가자 쪽은 별도 브라우저 문맥에서 티켓으로 연다. 상태를 직접 쓰지 않는다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

let phase = 'setup';
const ALL_FEATURES = ['draw', 'poll', 'quiz', 'qa', 'survey', 'stamp', 'photo', 'board', 'venue', 'reward', 'screen'];
// The plan's extra menus (p107 ⑤~⑭), in the order the operator's default gives them.
const EXTRAS = ['럭키드로우', '투표/설문', '주관식 퀴즈', 'Q&A', '만족도 평가', '스탬프 투어', '포토 이벤트', '행사장 정보', '행사 게시판'];
const HUB = '참여 프로그램 모두 보기';

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a new private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'home-extra-menus');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser;
  const errors = [];
  const pages = [];
  try {
    const endpoint = `/api/events/${fixture.eventId}`;
    const request = (url, options = {}) => fixture.helpers.requestJson(fixture.harness.baseUrl, url, { cookie: fixture.manager.cookie, ...options });
    const command = async (name, payload, expected = 200) => {
      const response = await request(`${endpoint}/commands`, { method: 'POST', body: { commandId: crypto.randomUUID(), command: name, payload } });
      assert.ok(response.status === expected || (expected === 200 && response.status === 201), `${name}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    const features = async () => (await request(`${endpoint}/bootstrap`)).json.state.events.find(event => event.id === fixture.eventId).features;
    const setFeatures = async list => command('event.features', { features: list, expectedFeatures: await features() });
    const readWorkspace = async () => (await fixture.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;

    phase = 'operator turns the features on';
    await setFeatures(ALL_FEATURES);
    const modules = [
      ['audit-poll', { type: 'poll', title: '감사 투표', options: ['가', '나'] }],
      ['audit-quiz', { type: 'quiz', title: '감사 퀴즈', answer: '정답' }],
      ['audit-qa', { type: 'qa', title: '감사 질문' }],
      ['audit-survey', { type: 'survey', title: '감사 만족도' }],
      ['audit-photo', { type: 'photo', title: '감사 사진' }],
      ['audit-board', { type: 'board', title: '감사 게시판' }],
    ];
    for (const [id, body] of modules) {
      await command('module.save', { id, ...body });
      await command('module.status', { id, status: 'OPEN' });
    }
    await command('venue.save', { name: '감사 컨벤션홀', address: '서울시 감사구 검증로 1', directions: '2번 출구에서 도보 3분', contact: '02-0000-0000', description: '1층 로비에서 접수합니다.' });
    await command('program.save', { id: 'audit-session-1', title: '개막 세션', date: '2027-01-16', start: '09:30', end: '10:30', place: '대강당', description: '개막', published: true });
    await command('program.save', { id: 'audit-session-2', title: '체험 존', date: '2027-01-16', start: '11:00', end: '12:00', place: '로비', description: '체험', published: true });
    // A published attendee page, the way an operator's first publication leaves it (every switch on, every menu shown).
    await command('attendee.page.save', { intro: '감사 행사 소개', accent: '#E76D26', showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: true });
    await command('attendee.page.publish', { expectedDraftVersion: (await readWorkspace()).pageExperience.draftVersion });
    const person = (await readWorkspace()).participants[0];
    assert.ok(person && person.ticket, 'the seeded participant holds a ticket');
    const home = `${fixture.baseUrl}/event/${fixture.slug}/home?ticket=${encodeURIComponent(person.ticket)}`;
    const homeNoTicket = `${fixture.baseUrl}/event/${fixture.slug}/home`;

    browser = await launchBrowser();
    const attendeeContext = size => browser.newContext({ viewport: size, locale: 'ko-KR' });
    const tiles = page => page.getByRole('navigation', { name: '참가 메뉴' });
    const extras = page => page.getByRole('navigation', { name: '추가 메뉴' });
    const extraNames = async page => (await extras(page).locator('a, button').allTextContents()).map(text => text.replace(/\s+/g, ' ').trim());
    const names = list => list.map(text => EXTRAS.concat([HUB]).find(label => text.startsWith(label)) ?? text);
    const noOverflow = async (page, label) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${label}: no horizontal overflow`);
    const open = async (page, url, size, label) => {
      await page.goto(url, { waitUntil: 'networkidle' });
      await tiles(page).waitFor();
      await noOverflow(page, `${label}@${size.width}`);
    };

    for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const context = await attendeeContext(size);
      const page = await context.newPage(); pages.push(page);
      page.on('pageerror', error => errors.push(error.message));
      const at = label => `${label}@${size.width}`;

      phase = `all features on @${size.width}`;
      await open(page, home, size, 'home');
      // The four tiles of p107 in their order; 행사 안내 is no tile any more.
      assert.deepEqual((await tiles(page).locator('[data-home-tile]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-home-tile')))), ['qr', 'application', 'notice', 'program'], at('the four basic tiles'));
      assert.equal(await tiles(page).getByText('행사 안내', { exact: true }).count(), 0, at('no 행사 안내 tile'));
      // Every extra menu the operator switched on, then the hub as the last row.
      assert.deepEqual(names(await extraNames(page)), [...EXTRAS, HUB], at('the extra menus follow the operator\'s switches, hub last'));
      // Touch targets and the Korean text of the rows.
      const small = await extras(page).locator('a, button').evaluateAll(nodes => nodes.filter(node => { const r = node.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map(node => node.textContent));
      assert.deepEqual(small, [], at('every extra row is at least 44px'));
      const tileSmall = await tiles(page).locator('[data-home-tile]').evaluateAll(nodes => nodes.filter(node => node.getBoundingClientRect().height < 44).length);
      assert.equal(tileSmall, 0, at('tiles are touch sized'));
      await page.screenshot({ path: path.join(out, `home-all-${size.width}.png`), fullPage: true });

      phase = `tiles open the right screens @${size.width}`;
      // ④ 프로그램 goes straight to the timetable and the detailed program list.
      await tiles(page).getByRole('link', { name: /^프로그램/ }).click();
      await page.waitForURL(url => url.pathname === `/event/${fixture.slug}/program` && url.searchParams.get('from') === 'home');
      await page.getByRole('heading', { name: '프로그램', exact: true, level: 1 }).waitFor();
      await page.getByRole('heading', { name: '상세 프로그램' }).waitFor();
      assert.ok(await page.getByText('개막 세션').count() > 0, at('the published programs are listed'));
      await noOverflow(page, at('program page'));
      await page.screenshot({ path: path.join(out, `program-${size.width}.png`), fullPage: true });
      // The guide page stays one quiet link away, and the arrow goes back to the home.
      assert.equal(await page.getByRole('link', { name: '행사 안내 보기' }).count(), 1, at('a quiet link to the guide'));
      await page.getByRole('link', { name: '참가자 홈으로 돌아가기' }).click();
      await tiles(page).waitFor();
      // ② 신청 정보 opens the existing application view (the folded 내 신청 정보 under the ticket, opened).
      await tiles(page).getByRole('button', { name: /^신청 정보/ }).click();
      await page.waitForURL(url => url.searchParams.get('view') === 'application');
      await page.getByRole('heading', { name: '신청 정보', exact: true, level: 1 }).waitFor();
      assert.equal(await page.locator('details summary', { hasText: '내 신청 정보' }).evaluate(summary => summary.parentElement.open), true, at('the application details are open'));
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기' }).click();
      await tiles(page).waitFor();

      phase = `extra menus open the right screens @${size.width}`;
      const openExtra = async label => { await extras(page).locator('a, button').filter({ hasText: new RegExp(`^${label}`) }).first().click(); };
      const backHome = async () => { await page.goto(home, { waitUntil: 'networkidle' }); await tiles(page).waitFor(); };
      for (const [label, view, heading] of [['럭키드로우', 'lucky', '럭키드로우 번호'], ['스탬프 투어', 'stamp', '부스 인증']]) {
        await openExtra(label);
        await page.waitForURL(url => url.searchParams.get('view') === view);
        await page.getByRole('heading', { name: heading, exact: true, level: 1 }).waitFor();
        await page.getByRole('button', { name: '참가자 홈으로 돌아가기' }).click();
        await extras(page).waitFor();
      }
      for (const [label, type, tab] of [['투표/설문', 'poll', '투표'], ['주관식 퀴즈', 'quiz', '퀴즈'], ['Q&A', 'qa', 'Q&A'], ['만족도 평가', 'survey', '만족도'], ['포토 이벤트', 'photo', '사진 공유'], ['행사 게시판', 'board', '게시판']]) {
        await openExtra(label);
        await page.waitForURL(url => url.pathname === `/event/${fixture.slug}/engage` && url.searchParams.get('type') === type);
        await page.locator('button[aria-pressed="true"]', { hasText: tab }).first().waitFor();
        await page.getByRole('link', { name: '참가자 홈으로 돌아가기' }).click();
        await extras(page).waitFor();
      }
      await openExtra('행사장 정보');
      await page.waitForURL(url => url.pathname === `/event/${fixture.slug}` && url.hash === '#public-venue');
      assert.equal(await page.locator('details#public-venue').evaluate(node => node.open), true, at('the guide page opens its place'));
      await page.screenshot({ path: path.join(out, `venue-${size.width}.png`) });
      // The hub is the secondary path for everything open at once; its arrow returns to the home.
      await backHome();
      await openExtra(HUB);
      await page.waitForURL(url => url.searchParams.get('view') === 'play');
      await page.getByRole('region', { name: '참여할 수 있는 것' }).waitFor();
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기' }).click();
      await extras(page).waitFor();
      // The guide page is public and reachable by its own address.
      await page.goto(`${fixture.baseUrl}/event/${fixture.slug}`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await context.close();
    }

    phase = 'a visitor without a ticket';
    {
      const size = { width: 390, height: 844 };
      const context = await attendeeContext(size);
      const page = await context.newPage(); pages.push(page);
      await open(page, homeNoTicket, size, 'no ticket');
      const rows = await extraNames(page);
      assert.ok(rows.filter(row => /티켓 필요/.test(row)).length >= 7, 'the rows that take part say they need the ticket');
      assert.ok(rows.some(row => row.startsWith('행사장 정보') && !/티켓 필요/.test(row)), 'the venue page is public');
      assert.equal(await extras(page).locator('button[disabled]').count(), rows.filter(row => /티켓 필요/.test(row)).length, 'a locked row is a disabled button, never a link');
      await page.screenshot({ path: path.join(out, 'home-no-ticket-390.png'), fullPage: true });
      await context.close();
    }

    phase = 'operator switches a feature off';
    const attendee = await attendeeContext({ width: 390, height: 844 });
    const phone = await attendee.newPage(); pages.push(phone);
    phone.on('pageerror', error => errors.push(error.message));
    await open(phone, home, { width: 390, height: 844 }, 'home');
    assert.ok(names(await extraNames(phone)).includes('Q&A'));
    await setFeatures(ALL_FEATURES.filter(feature => feature !== 'qa'));
    await phone.reload({ waitUntil: 'networkidle' });
    await tiles(phone).waitFor();
    let rows = names(await extraNames(phone));
    assert.deepEqual(rows, [...EXTRAS.filter(label => label !== 'Q&A'), HUB], 'switching 질문 off removes only Q&A from the home');
    await setFeatures(ALL_FEATURES.filter(feature => feature !== 'qa' && feature !== 'venue'));
    await phone.reload({ waitUntil: 'networkidle' });
    assert.equal(names(await extraNames(phone)).includes('행사장 정보'), false, 'switching 장소 안내 off removes 행사장 정보');
    await setFeatures(ALL_FEATURES);
    await phone.reload({ waitUntil: 'networkidle' });
    assert.deepEqual(names(await extraNames(phone)), [...EXTRAS, HUB], 'switching them back on restores the rows');

    phase = 'operator hides a menu in the console 홈 메뉴 screen';
    const managerContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
    await managerContext.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const editor = await managerContext.newPage(); pages.push(editor);
    editor.on('pageerror', error => errors.push(error.message));
    await editor.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/page`, { waitUntil: 'networkidle' });
    await editor.getByRole('button', { name: /^홈 메뉴/ }).click();
    const config = editor.locator('fieldset').filter({ has: editor.getByText('메뉴 표시와 순서', { exact: true }) });
    for (const label of ['럭키드로우', '투표/설문', '주관식 퀴즈', 'Q&A', '만족도 평가', '스탬프 투어', '포토 이벤트', '행사장 정보', '행사 게시판']) {
      assert.equal(await config.getByRole('checkbox', { name: label, exact: true }).isChecked(), true, `console: ${label} is on by default`);
    }
    await config.getByRole('checkbox', { name: '스탬프 투어', exact: true }).uncheck();
    await config.getByRole('checkbox', { name: '행사 게시판', exact: true }).uncheck();
    await editor.screenshot({ path: path.join(out, 'console-menus-1280.png'), fullPage: true });
    // The draft is private: the attendee home does not change until it is published.
    await editor.getByRole('button', { name: '초안 저장', exact: true }).click();
    await editor.getByText(/초안을 저장했습니다|저장했습니다/).first().waitFor();
    await phone.reload({ waitUntil: 'networkidle' });
    assert.deepEqual(names(await extraNames(phone)), [...EXTRAS, HUB], 'an unpublished draft does not change the home');
    await editor.getByRole('button', { name: '게시 검토', exact: true }).click();
    const review = editor.getByRole('dialog', { name: '참가자 페이지 게시 검토', exact: true });
    const published = editor.waitForResponse(response => { try { return response.request().method() === 'POST' && response.request().postDataJSON().command === 'attendee.page.publish-reviewed'; } catch { return false; } });
    await review.getByRole('button', { name: '게시하기', exact: true }).click();
    assert.equal((await published).status(), 200);
    await phone.reload({ waitUntil: 'networkidle' });
    await tiles(phone).waitFor();
    assert.deepEqual(names(await extraNames(phone)), [...EXTRAS.filter(label => label !== '스탬프 투어' && label !== '행사 게시판'), HUB], 'the published menu setting hides exactly those rows');
    assert.equal((await readWorkspace()).pageExperience.published.homeMenus.hidden.sort().join(), ['board', 'stamp'].join(), 'the setting is the existing homeMenus.hidden');

    phase = 'operator switches the program page off';
    const page0 = (await readWorkspace()).pageExperience.published;
    await command('attendee.page.save', { intro: page0.intro, accent: page0.accent, showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: false, homeMenus: page0.homeMenus });
    const saved = (await readWorkspace()).pageExperience;
    await command('attendee.page.publish', { expectedDraftVersion: saved.draftVersion });
    await phone.reload({ waitUntil: 'networkidle' });
    const rest = tiles(phone).locator('[data-home-tile="program"]');
    assert.equal(await rest.getAttribute('aria-disabled'), 'true', 'the 프로그램 tile rests when the program page is switched off');
    assert.equal(await rest.getAttribute('href'), null, 'and is no link');
    assert.match(await rest.innerText(), /공개 전/);
    const hidden = await phone.request.get(`${fixture.baseUrl}/event/${fixture.slug}/program`);
    assert.equal(hidden.status(), 404, 'the page itself stays absent');
    await phone.screenshot({ path: path.join(out, 'home-program-off-390.png'), fullPage: true });
    await command('attendee.page.save', { intro: page0.intro, accent: page0.accent, showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: true, homeMenus: page0.homeMenus });
    await command('attendee.page.publish', { expectedDraftVersion: (await readWorkspace()).pageExperience.draftVersion });
    await phone.reload({ waitUntil: 'networkidle' });
    assert.equal(await tiles(phone).locator('[data-home-tile="program"]').getAttribute('href'), '/event/' + fixture.slug + '/program?from=home');

    phase = 'no feature on: the home is the four tiles';
    for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      await setFeatures([]);
      const context = await attendeeContext(size);
      const page = await context.newPage(); pages.push(page);
      await open(page, home, size, 'none');
      assert.equal(await extras(page).count(), 0, `no extra menu card when nothing is switched on @${size.width}`);
      assert.equal(await tiles(page).locator('[data-home-tile]').count(), 4);
      await page.screenshot({ path: path.join(out, `home-none-${size.width}.png`), fullPage: true });
      await context.close();
    }
    assert.deepEqual(errors, [], 'no page error');
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', operatorCommands: true, extras: EXTRAS, viewports: [390, 1440], syntheticDataOnly: true, screenshots: out }, null, 2), { mode: 0o600 });
    console.log('Home extra menus: tiles, extra menus, feature and menu switches, program page, hub and guide paths passed');
  } catch (error) {
    for (let index = 0; index < pages.length; index += 1) await pages[index].screenshot({ path: path.join(out, `failure-${index}.png`), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch(error => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });
