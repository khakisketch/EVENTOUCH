'use strict';

// 참가자 홈의 「추가 메뉴」 (2026-12-16, 기획안 p107·p112, 소유자 요청 7번):
// 운영자가 콘솔 명령과 콘솔 화면으로 기능을 켜고 끄고 메뉴를 숨기면 참가자 모바일 홈에 그대로 반영되는지,
// 네 칸(모바일 티켓·신청 정보·공지사항·프로그램)이 맞는 화면으로 가는지, 참여하기와 행사 안내가 보조 경로로 남는지 본다.
// 운영자 쪽은 실제 명령(event.features, module.save/status, team.save, venue.save, program.save, attendee.page.*)과
// 콘솔 「운영 기능」·「홈 메뉴」 화면으로만 바꾸고, 참가자 쪽은 별도 브라우저 문맥에서 티켓으로 연다. 상태를 직접 쓰지 않는다
// (사진 피드 화면의 승인 사진 한 장만 예외: 참가자 사진 업로드 흐름은 다른 감사의 몫이라 표시용 행을 넣는다).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { openSettingsFeatures } = require('./ui-journey-helpers.cjs');

let phase = 'setup';
const ALL_FEATURES = ['draw', 'poll', 'quiz', 'qa', 'survey', 'stamp', 'photo', 'board', 'venue', 'reward', 'screen'];
// The plan's extra menus (p107 ⑤~⑭) in the operator's default order; the hub is the last row.
const EXTRAS = ['럭키드로우', '투표/설문', '주관식 퀴즈', 'Q&A', '만족도 평가', '스탬프 투어', '포토 이벤트', '행사장 정보', '행사 게시판'];
const HUB = '참여 프로그램 모두 보기';
const without = (...gone) => [...EXTRAS.filter(label => !gone.includes(label)), HUB];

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
    const command = async (name, payload) => {
      const response = await request(`${endpoint}/commands`, { method: 'POST', body: { commandId: crypto.randomUUID(), command: name, payload } });
      assert.ok(response.status === 200 || response.status === 201, `${name}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    const features = async () => (await request(`${endpoint}/bootstrap`)).json.state.events.find(event => event.id === fixture.eventId).features;
    const setFeatures = async list => command('event.features', { features: list, expectedFeatures: await features() });
    const readWorkspace = async () => (await fixture.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    const pageFields = (over = {}) => ({ intro: '감사 행사 소개', accent: '#E76D26', showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: true, ...over });
    // The operator's published page, the way the console's 게시 does it: save the draft, then publish that draft version.
    const publishPage = async over => {
      const draft = (await readWorkspace()).pageExperience?.draft ?? {};
      await command('attendee.page.save', { ...pageFields(), ...(draft.homeMenus ? { homeMenus: draft.homeMenus } : {}), ...(draft.homeStyle ? { homeStyle: draft.homeStyle } : {}), ...over });
      await command('attendee.page.publish', { expectedDraftVersion: (await readWorkspace()).pageExperience.draftVersion });
    };

    phase = 'operator turns the features on';
    await setFeatures(ALL_FEATURES);
    // The ranked team vote needs teams; a published poll program is the other kind of vote. Both exist here.
    await command('team.save', { name: '감사 가팀' });
    await command('team.save', { name: '감사 나팀' });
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
    await command('notice.save', { id: 'audit-notice', title: '감사 공지', body: '공지 본문', published: true });
    await publishPage({});
    const person = (await readWorkspace()).participants[0];
    assert.ok(person && person.ticket, 'the seeded participant holds a ticket');
    const home = `${fixture.baseUrl}/event/${fixture.slug}/home?ticket=${encodeURIComponent(person.ticket)}`;
    const homeNoTicket = `${fixture.baseUrl}/event/${fixture.slug}/home`;

    browser = await launchBrowser();
    const newPage = async size => {
      const context = await browser.newContext({ viewport: size, locale: 'ko-KR' });
      const page = await context.newPage(); pages.push(page);
      page.on('pageerror', error => errors.push(error.message));
      return { context, page };
    };
    const tiles = page => page.getByRole('navigation', { name: '참가 메뉴' });
    const extras = page => page.locator('[data-home-extras]');
    // Every row of the extra menus, in page order, with whether it is locked.
    const rowsOf = async page => (await extras(page).locator('a, button').evaluateAll(nodes => nodes.filter(node => !node.closest('[data-home-ticket-panel]')).map(node => ({
      text: node.textContent.replace(/\s+/g, ' ').trim(), tag: node.tagName, href: node.getAttribute('href'), locked: node.hasAttribute('disabled'),
    })))).map(row => ({ ...row, label: [...EXTRAS, HUB].find(label => row.text.startsWith(label)) ?? row.text }));
    const labelsOf = async page => (await rowsOf(page)).map(row => row.label);
    // The offenders are named in the failure so an overflow is found, not guessed.
    const noOverflow = async (page, label) => assert.deepEqual(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1
      ? [...document.querySelectorAll('body *')].filter(node => node.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map(node => `${node.tagName}.${String(node.className).slice(0, 40)} ${Math.round(node.getBoundingClientRect().right)} ${(node.textContent || '').trim().slice(0, 30)}`)
      : []), [], `${label}: no horizontal overflow`);
    const load = async (page, url, label) => {
      await page.goto(url, { waitUntil: 'networkidle' });
      await tiles(page).waitFor();
      await noOverflow(page, label);
    };
    const reload = async (page, label) => { await page.reload({ waitUntil: 'networkidle' }); await tiles(page).waitFor(); await noOverflow(page, label); };

    for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const { context, page } = await newPage(size);
      const at = label => `${label}@${size.width}`;

      phase = `all features on @${size.width}`;
      await load(page, home, at('home'));
      // The four tiles of p107 in their order; 행사 안내 is no tile any more.
      assert.deepEqual(await tiles(page).locator('[data-home-tile]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-home-tile'))), ['qr', 'application', 'notice', 'program'], at('the four basic tiles'));
      assert.equal(await tiles(page).getByText('행사 안내', { exact: true }).count(), 0, at('no 행사 안내 tile'));
      assert.match(await tiles(page).locator('[data-home-tile="program"]').innerText(), /타임테이블 · 상세|상세 프로그램/, at('the program tile says what it opens'));
      // A poll program and the ranked team vote both exist, so 투표/설문 opens the list that holds both.
      const rows = await rowsOf(page);
      assert.deepEqual(rows.map(row => row.label), [...EXTRAS, HUB], at('the extra menus follow the operator\'s switches, hub last'));
      assert.equal(rows.filter(row => row.locked).length, 0, at('a ticket holder has no locked row'));
      const small = await extras(page).locator('a, button').evaluateAll(nodes => nodes.filter(node => { const r = node.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map(node => node.textContent));
      assert.deepEqual(small, [], at('every extra row is at least 44px'));
      assert.equal(await tiles(page).locator('[data-home-tile]').evaluateAll(nodes => nodes.filter(node => node.getBoundingClientRect().height < 44).length), 0, at('tiles are touch sized'));
      assert.equal(await page.locator('[data-home-guide-link] a').getAttribute('href'), `/event/${fixture.slug}`, at('the guide is one quiet link under the contact line'));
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
      await tiles(page).locator('[data-home-tile="application"]').click();
      await page.waitForURL(url => url.searchParams.get('view') === 'application');
      await page.getByRole('heading', { name: '신청 정보', exact: true, level: 1 }).waitFor();
      assert.equal(await page.locator('details summary', { hasText: '내 신청 정보' }).evaluate(summary => summary.parentElement.open), true, at('the application details are open'));
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기' }).click();
      await tiles(page).waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-home-tile') === 'application');

      phase = `extra menus open the right screens @${size.width}`;
      const openExtra = async label => { await extras(page).locator('a, button').filter({ hasText: new RegExp(`^${label}`) }).first().click(); };
      // The two home tabs: the header is the row's name, and ← returns focus to the row that opened it.
      for (const [label, view] of [['럭키드로우', 'lucky'], ['스탬프 투어', 'stamp']]) {
        await openExtra(label);
        await page.waitForURL(url => url.searchParams.get('view') === view);
        await page.getByRole('heading', { name: label, exact: true, level: 1 }).waitFor();
        await page.getByRole('button', { name: '참가자 홈으로 돌아가기' }).click();
        await extras(page).waitFor();
        await page.waitForFunction(text => document.activeElement?.textContent?.trim().startsWith(text), label);
      }
      // 투표/설문 with both a poll program and the team vote: the 참여하기 list holds both.
      await openExtra('투표/설문');
      await page.waitForURL(url => url.searchParams.get('view') === 'play');
      const hub = page.getByRole('region', { name: '참여할 수 있는 것' });
      const hubText = await hub.locator('a, button').allTextContents();
      for (const label of ['투표/설문', '럭키드로우', '룰렛 이벤트', '스탬프 투어', '감사 투표']) assert.ok(hubText.some(text => text.includes(label)), at(`the hub lists ${label}`));
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기' }).click();
      await extras(page).waitFor();
      // Polls and teams both exist, so the 투표/설문 row opened the list: focus returns to that row, not to the hub row.
      await page.waitForFunction(() => document.activeElement?.textContent?.trim().startsWith('투표/설문'));
      for (const [label, type, tab] of [['주관식 퀴즈', 'quiz', '퀴즈'], ['Q&A', 'qa', 'Q&A'], ['만족도 평가', 'survey', '만족도'], ['포토 이벤트', 'photo', '사진 공유'], ['행사 게시판', 'board', '게시판']]) {
        await openExtra(label);
        await page.waitForURL(url => url.pathname === `/event/${fixture.slug}/engage` && url.searchParams.get('type') === type);
        await page.locator('button[aria-pressed="true"]', { hasText: tab }).first().waitFor();
        await page.getByRole('link', { name: '참가자 홈으로 돌아가기' }).click();
        await extras(page).waitFor();
      }
      // 행사장 정보 opens the guide page's place, with its summary in view (not scrolled past).
      await openExtra('행사장 정보');
      await page.waitForURL(url => url.pathname === `/event/${fixture.slug}` && url.hash === '#public-venue');
      assert.equal(await page.locator('details#public-venue').evaluate(node => node.open), true, at('the guide page opens its place'));
      await page.waitForFunction(() => { const r = document.querySelector('#public-venue summary')?.getBoundingClientRect(); return Boolean(r) && r.top >= 0 && r.bottom <= innerHeight; }, undefined, { timeout: 5000 });
      await page.screenshot({ path: path.join(out, `venue-${size.width}.png`) });
      // The hub row is the secondary path for everything open at once; its arrow returns to the home.
      await page.goto(home, { waitUntil: 'networkidle' });
      await openExtra(HUB);
      await page.waitForURL(url => url.searchParams.get('view') === 'play');
      await page.getByRole('region', { name: '참여할 수 있는 것' }).waitFor();
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기' }).click();
      await extras(page).waitFor();
      // The guide page is public and reachable from the home's own link, whatever else is switched.
      await page.locator('[data-home-guide-link] a').click();
      await page.waitForURL(url => url.pathname === `/event/${fixture.slug}` && !url.hash);
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await context.close();
    }

    phase = 'a visitor without a ticket';
    for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const { context, page } = await newPage(size);
      await load(page, homeNoTicket, `no ticket@${size.width}`);
      assert.match(await tiles(page).locator('[data-home-tile="application"]').innerText(), /신청하기/, 'the application tile says apply while registration is open');
      // Usable rows first, then the one explanation with the hub's ticket actions, then the locked rows under their heading.
      const rows = await rowsOf(page);
      const firstLocked = rows.findIndex(row => row.locked);
      assert.deepEqual(rows.slice(0, firstLocked).map(row => row.label), ['행사장 정보', HUB], 'the usable rows come first');
      assert.deepEqual(rows.slice(firstLocked).map(row => row.label), EXTRAS.filter(label => label !== '행사장 정보'), 'exactly the eight rows that need a ticket are locked, in the plan\'s order');
      assert.equal(rows.slice(firstLocked).length, 8);
      assert.ok(rows.slice(firstLocked).every(row => row.locked && row.tag === 'BUTTON' && row.href === null && /티켓 필요/.test(row.text)), 'a locked row is a disabled button that names the ticket');
      const order = await extras(page).evaluate(root => ['[data-home-extras-open]', '[data-home-ticket-panel]', '[data-home-extras-locked]'].map(selector => root.querySelector(selector)?.getBoundingClientRect().top ?? -1));
      assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], 'usable rows, then the explanation, then the locked rows');
      // The ticket actions are the hub's own component: this harness mocks SMS, so ticket recovery is unavailable and only applying is offered.
      const panel = extras(page).locator('[data-home-ticket-panel]');
      await panel.getByText('참여하려면 티켓을 확인해 주세요.').waitFor();
      assert.equal(await panel.getByRole('link', { name: '처음 신청하기' }).count(), 1, 'the hub\'s ticket action: apply');
      assert.equal(await panel.getByRole('link', { name: '처음 신청하기' }).getAttribute('href'), `/event/${fixture.slug}/register`);
      await extras(page).getByRole('heading', { name: '티켓이 있으면 열려요' }).waitFor();
      await page.screenshot({ path: path.join(out, `home-no-ticket-${size.width}.png`), fullPage: true });
      if (size.width === 390) {
        // The venue row is public; the guide link is always there.
        assert.equal(await page.locator('[data-home-guide-link] a').count(), 1);
        await extras(page).getByRole('link', { name: /^행사장 정보/ }).click();
        await page.waitForURL(url => url.hash === '#public-venue');
      }
      await context.close();
    }

    phase = 'operator switches features off one by one';
    const { page: phone } = await newPage({ width: 390, height: 844 });
    await load(phone, home, 'home');
    assert.deepEqual(await labelsOf(phone), [...EXTRAS, HUB]);
    // 질문 (Q&A) through the real 운영 기능 screen of the console.
    const managerContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
    await managerContext.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const operator = await managerContext.newPage(); pages.push(operator);
    operator.on('pageerror', error => errors.push(error.message));
    await operator.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`, { waitUntil: 'networkidle' });
    await openSettingsFeatures(operator);
    await operator.locator('label[for="feature-qa"]').click();
    const [saved] = await Promise.all([
      operator.waitForResponse(response => response.url().endsWith('/commands') && response.request().postDataJSON()?.command === 'event.features'),
      operator.getByRole('button', { name: '운영 기능 저장' }).click(),
    ]);
    assert.equal(saved.status(), 200);
    assert.equal((await features()).includes('qa'), false, 'the console toggle is the stored switch');
    await reload(phone, 'qa off');
    assert.deepEqual(await labelsOf(phone), without('Q&A'), 'switching 질문 off in the console removes only Q&A');
    await setFeatures(ALL_FEATURES);
    // 추첨, 투표, 스탬프 and the rest, each on its own.
    for (const [feature, gone] of [['draw', ['럭키드로우']], ['poll', ['투표/설문']], ['stamp', ['스탬프 투어']], ['venue', ['행사장 정보']], ['quiz', ['주관식 퀴즈']], ['survey', ['만족도 평가']], ['photo', ['포토 이벤트']], ['board', ['행사 게시판']]]) {
      await setFeatures(ALL_FEATURES.filter(item => item !== feature));
      await reload(phone, `${feature} off`);
      assert.deepEqual(await labelsOf(phone), without(...gone), `switching ${feature} off removes ${gone.join(', ')} and nothing else`);
      if (feature === 'draw' || feature === 'poll' || feature === 'stamp') {
        // The 참여하기 list obeys the same switch.
        await extras(phone).getByRole('button', { name: new RegExp(`^${HUB}`) }).click();
        const hubText = (await phone.getByRole('region', { name: '참여할 수 있는 것' }).locator('a, button').allTextContents()).join(' | ');
        assert.equal(hubText.includes(feature === 'draw' ? '럭키드로우' : feature === 'poll' ? '투표/설문' : '스탬프 투어'), false, `the hub drops it too (${feature})`);
        await phone.getByRole('button', { name: '참가자 홈으로 돌아가기' }).click();
      }
      await setFeatures(ALL_FEATURES);
    }

    phase = 'operator unpublishes and closes a module';
    await command('module.status', { id: 'audit-quiz', status: 'DRAFT' });
    await reload(phone, 'quiz unpublished');
    assert.deepEqual(await labelsOf(phone), without('주관식 퀴즈'), 'an unpublished quiz leaves no row');
    await command('module.status', { id: 'audit-quiz', status: 'OPEN' });
    await command('module.status', { id: 'audit-survey', status: 'CLOSED' });
    await reload(phone, 'survey closed');
    const closed = (await rowsOf(phone)).find(row => row.label === '만족도 평가');
    assert.ok(closed && /종료/.test(closed.text), 'a closed program keeps its row and says 종료');
    await command('module.status', { id: 'audit-survey', status: 'OPEN' });
    // With the poll program unpublished only the ranked team vote is left: 투표/설문 opens its vote tab (not a dead end).
    await command('module.status', { id: 'audit-poll', status: 'DRAFT' });
    await reload(phone, 'poll unpublished');
    assert.deepEqual(await labelsOf(phone), [...EXTRAS, HUB], 'the team vote alone keeps the row');
    await extras(phone).getByRole('button', { name: /^투표\/설문/ }).click();
    await phone.waitForURL(url => url.searchParams.get('view') === 'vote');
    await phone.getByRole('heading', { name: '투표/설문', exact: true, level: 1 }).waitFor();
    // The vote screen opens (its state follows the vote settings); it is never the 「팀이 아직 등록되지 않았습니다」 dead end.
    await phone.locator('main').getByText(/투표/).first().waitFor();
    assert.equal(await phone.getByText('투표 대상 팀이 아직 등록되지 않았습니다.').count(), 0, 'the team vote has teams: no dead end');
    await phone.getByRole('button', { name: '참가자 홈으로 돌아가기' }).click();
    await command('module.status', { id: 'audit-poll', status: 'OPEN' });

    phase = 'operator hides menus in the console 홈 메뉴 screen';
    await operator.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/page`, { waitUntil: 'networkidle' });
    await operator.getByRole('button', { name: /^홈 메뉴/ }).click();
    const config = operator.locator('fieldset').filter({ has: operator.getByText('메뉴 표시와 순서', { exact: true }) });
    for (const label of EXTRAS) assert.equal(await config.getByRole('checkbox', { name: label, exact: true }).isChecked(), true, `console: ${label} is on by default`);
    assert.equal(await config.getByRole('button', { name: '공지사항 위로 이동' }).count(), 0, 'a group of one has no reorder buttons');
    await config.getByRole('checkbox', { name: '스탬프 투어', exact: true }).uncheck();
    await config.getByRole('checkbox', { name: '행사 게시판', exact: true }).uncheck();
    await operator.screenshot({ path: path.join(out, 'console-menus-1280.png'), fullPage: true });
    // The draft is private: the attendee home does not change until it is published.
    await operator.getByRole('button', { name: '초안 저장', exact: true }).click();
    await operator.getByText(/초안을 저장했습니다|저장했습니다/).first().waitFor();
    await reload(phone, 'draft');
    assert.deepEqual(await labelsOf(phone), [...EXTRAS, HUB], 'an unpublished draft does not change the home');
    await operator.getByRole('button', { name: '변경 사항 검토', exact: true }).click();
    const review = operator.getByRole('dialog', { name: '참가자 페이지 게시 검토', exact: true });
    const published = operator.waitForResponse(response => { try { return response.request().method() === 'POST' && response.request().postDataJSON().command === 'attendee.page.publish-reviewed'; } catch { return false; } });
    await review.getByRole('button', { name: '게시하기', exact: true }).click();
    assert.equal((await published).status(), 200);
    await reload(phone, 'menus hidden');
    assert.deepEqual(await labelsOf(phone), without('스탬프 투어', '행사 게시판'), 'the published menu setting hides exactly those rows');
    assert.deepEqual((await readWorkspace()).pageExperience.published.homeMenus.hidden.sort(), ['board', 'stamp'], 'the setting is the existing homeMenus.hidden');

    phase = 'operator switches the venue and the program page off';
    const menusNow = (await readWorkspace()).pageExperience.published.homeMenus;
    await publishPage({ homeMenus: menusNow, showVenue: false });
    await reload(phone, 'venue switch');
    assert.deepEqual(await labelsOf(phone), without('행사장 정보', '스탬프 투어', '행사 게시판'), 'the 장소 switch removes 행사장 정보');
    await publishPage({ homeMenus: menusNow, showVenue: false, showPrograms: false });
    await reload(phone, 'program switch');
    const rest = tiles(phone).locator('[data-home-tile="program"]');
    assert.equal(await rest.evaluate(node => node.tagName), 'DIV', 'the 프로그램 tile rests as a plain block when the program page is switched off');
    assert.equal(await rest.getAttribute('href'), null, 'and is no link');
    assert.match(await rest.innerText(), /공개 전/);
    assert.equal((await phone.request.get(`${fixture.baseUrl}/event/${fixture.slug}/program`)).status(), 404, 'the page itself stays absent');
    // The guide is reachable with the venue and programs both off.
    assert.equal(await phone.locator('[data-home-guide-link] a').count(), 1, 'the guide link remains with the venue row and the program page both off');
    await phone.screenshot({ path: path.join(out, 'home-program-off-390.png'), fullPage: true });
    await publishPage({ homeMenus: { order: menusNow.order, hidden: [], programs: [] }, showVenue: true, showPrograms: true });
    await reload(phone, 'all back');
    assert.deepEqual(await labelsOf(phone), [...EXTRAS, HUB]);
    assert.equal(await tiles(phone).locator('[data-home-tile="program"]').getAttribute('href'), `/event/${fixture.slug}/program?from=home`);

    phase = 'photo-first layout keeps the feed before the extras';
    const workspace = await readWorkspace();
    workspace.photos = [{ id: 'audit-photo-1', status: 'APPROVED', image: { fileId: 'audit-file-1', name: 'audit.png', type: 'image/png', size: 1000 }, caption: '현장 사진', name: '감사 참가자', at: '2026-12-16T01:00:00.000Z' }];
    await fixture.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(workspace)]);
    await publishPage({ homeStyle: { layout: 'instagram' } });
    for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const { context, page } = await newPage(size);
      await load(page, home, `instagram@${size.width}`);
      const feedTop = await page.locator('section[aria-label="현장 사진"]').evaluate(node => node.getBoundingClientRect().top);
      const extrasTop = await extras(page).evaluate(node => node.getBoundingClientRect().top);
      assert.ok(feedTop < extrasTop, `the photo feed comes before the extras card @${size.width}`);
      await page.screenshot({ path: path.join(out, `home-instagram-${size.width}.png`), fullPage: true });
      await context.close();
    }

    phase = 'no feature on: the home is the four tiles and the guide link';
    await setFeatures([]);
    for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const { context, page } = await newPage(size);
      await load(page, home, `none@${size.width}`);
      assert.equal(await extras(page).count(), 0, `no extra menu card when nothing is switched on @${size.width}`);
      assert.equal(await tiles(page).locator('[data-home-tile]').count(), 4);
      assert.equal(await page.locator('[data-home-guide-link] a').count(), 1);
      await page.screenshot({ path: path.join(out, `home-none-${size.width}.png`), fullPage: true });
      await context.close();
    }
    assert.deepEqual(errors, [], 'no page error');
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', operatorCommands: true, consoleFeatureToggle: true, extras: EXTRAS, viewports: [320, 390, 1440], syntheticDataOnly: true, screenshots: out }, null, 2), { mode: 0o600 });
    console.log('Home extra menus: tiles, extra menus, feature and menu switches, no-ticket layout, program page, hub and guide paths passed');
  } catch (error) {
    for (let index = 0; index < pages.length; index += 1) await pages[index].screenshot({ path: path.join(out, `failure-${index}.png`), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch(error => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });
