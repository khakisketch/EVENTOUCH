'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, closeStep, menuGroups, menuPath } = require('./ui-journey-helpers.cjs');
const { confirmInitialStaffDesk, typeTicket } = require('./audit-staff-direction.cjs');
const { startStalledResponseProxy } = require('./stalled-response-fixture.cjs');
const axeSource = require('axe-core').source;
const { rosterFilterValue, closeRosterFilters } = require('./roster-filter-helpers.cjs');

let phase = 'setup';
const fixtureDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function checkLiveOverviewRefresh(browser, fixture, participant, out, check) {
  const endpoint = `/api/events/${fixture.eventId}/bootstrap`;
  const full = await fixture.helpers.requestJson(fixture.harness.baseUrl, endpoint, { cookie: fixture.manager.cookie });
  assert.equal(full.status, 200);
  const version = full.json.state.refreshVersion;
  const conditional = endpoint + '?ifVersion=' + encodeURIComponent(version) + '&messageRecipientReview=1';
  const proxy = await startStalledResponseProxy(fixture.baseUrl, conditional);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const staffContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await staffContext.addCookies([{ ...cookieForContext(fixture, 'staff'), url: fixture.baseUrl }]);
    const staff = await staffContext.newPage();
    await staff.goto(`${fixture.baseUrl}/staff/events/${fixture.eventId}`);
    await confirmInitialStaffDesk(staff);
    await typeTicket(staff, participant.ticket);

    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: proxy.origin }]);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.clock.install();
    let overviewReads = 0;
    let managerWrites = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname === endpoint) overviewReads += 1;
      if (request.method() === 'POST' && request.url().endsWith('/commands')) managerWrites += 1;
    });
    await page.goto(`${proxy.origin}/console/events/${fixture.eventId}`);
    const progress = page.getByRole('region', { name: '누적 입장', exact: true }).getByRole('progressbar');
    const stale = page.getByRole('status').filter({ hasText: '최신 내용을 불러오지 못했습니다. 아래는 마지막으로 읽은 내용입니다.' });
    await progress.waitFor();
    const startValue = Number(await progress.getAttribute('aria-valuenow'));
    const headers = () => page.waitForResponse(response => response.url() === proxy.origin + conditional && response.status() === 200);
    const [probe] = await Promise.all([headers(), page.clock.fastForward(60000)]);
    const unchanged = await probe.json();
    check('an unchanged live check has no event workspace payload', unchanged.state.unchanged === true &&
      Object.keys(unchanged.state).sort().join(',') === 'messageReadObservedAt,refreshVersion,unchanged' &&
      Number.isFinite(Date.parse(unchanged.state.messageReadObservedAt)));
    check('an unchanged read leaves the home as it was', Number(await progress.getAttribute('aria-valuenow')) === startValue && await stale.count() === 0);

    proxy.setStalled(true);
    await Promise.all([headers(), page.clock.fastForward(60000)]);
    await page.clock.fastForward(8000);
    await stale.waitFor();
    await proxy.waitForClosed(0);
    check('a stalled live read keeps the last numbers and says they may be old', Number(await progress.getAttribute('aria-valuenow')) === startValue && await stale.getByRole('button', { name: '다시 불러오기', exact: true }).isVisible());
    await page.setViewportSize({ width: 390, height: 844 });
    check('stale live overview fits 390px', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: path.join(out, 'live-overview-stale-390.png') });
    await page.setViewportSize({ width: 1280, height: 900 });

    proxy.setStalled(false);
    // 바뀐 것이 없어도 다음에 읽을 때 옛 내용이라는 말이 저절로 사라진다.
    await page.clock.fastForward(60000);
    await stale.waitFor({ state: 'hidden' });
    check('the home recovers by itself at the next read', Number(await progress.getAttribute('aria-valuenow')) === startValue);
    await staff.getByRole('button', { name: '입장 처리', exact: true }).click();
    await staff.getByRole('region', { name: '스캔 결과 상세' }).waitFor();
    // 화면은 1초마다 「바뀌었는지」만 묻고, 바뀌면 그때 다시 읽는다.
    for (let turn = 0; turn < 20 && Number(await progress.getAttribute('aria-valuenow')) <= startValue; turn += 1) { await page.clock.fastForward(3000); await page.waitForTimeout(150); }
    check('the operator gets the staff entry without reloading or writing', managerWrites === 0 && Number(await progress.getAttribute('aria-valuenow')) > startValue && await stale.count() === 0);
    await page.screenshot({ path: path.join(out, 'live-overview-auto-1280.png') });

    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const beforeHidden = overviewReads;
    await page.clock.fastForward(60000);
    check('hidden overview starts no automatic read', overviewReads === beforeHidden);
  } finally {
    await staffContext.close();
    await context.close();
    await proxy.close();
  }
}

(async () => {
  const out = process.env.EVENTOUCH_CAPTURE_ROOT ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'participation-navigation') : defaultCaptureDir(`participation-navigation-${runStamp()}`);
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser, page;
  const checks = [], errors = [], writes = [];
  const call = async (command, payload, bearer) => {
    const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      ...(bearer ? { bearer } : { cookie: f.manager.cookie }), method: 'POST',
      body: { commandId: crypto.randomUUID(), command, payload },
    });
    assert.ok(response.status >= 200 && response.status < 300, `${command}: ${response.status} ${JSON.stringify(response.json)}`);
    return response.json;
  };
  const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  try {
    await call('event.update', { name: '파트너 데이', date: fixtureDate, start: '00:00', end: '23:59', capacity: 200 });
    await call('event.features', { features: ['qa', 'quiz', 'photo', 'board', 'venue', 'screen'] });
    await call('venue.save', { name: '서울 컨벤션홀', address: '서울 합성로 12', directions: '동문 입장', contact: '02-0000-0000', description: '' });
    await call('program.save', { title: '파트너 라운드테이블', date: fixtureDate, start: '00:01', end: '23:59', place: '그랜드홀', published: true });
    const ws = await read();
    for (const person of ws.participants.slice(0, 2)) {
      person.status = 'APPROVED'; person.revoked = false;
      person.ticket = crypto.randomBytes(32).toString('base64url');
      person.ticketExpiresAt = new Date(Date.now() + 86400000).toISOString();
    }
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(ws)]);
    const pendingParticipants = ws.participants.slice(-2).map(person => person.id);
    await call('participant.status', { ids: pendingParticipants, status: 'PENDING' });
    for (let index = 1; index <= 13; index++) await call('module.save', {
      type: 'quiz', title: `세션 퀴즈 ${String(index).padStart(2, '0')}`, options: ['A', 'B'], answer: 'A',
    });
    const qa = (await call('module.save', { type: 'qa', title: '파트너 라이브 Q&A' })).module;
    await call('module.status', { id: qa.id, status: 'OPEN' });
    const question = (await call('question.submit', { moduleId: qa.id, text: '내년 파트너 프로그램은 언제 시작하나요?' }, ws.participants[0].ticket)).question;
    await call('question.submit', { moduleId: qa.id, text: '세션 자료는 어디에서 확인하나요?' }, ws.participants[1].ticket);
    const board = (await call('module.save', { type: 'board', title: '참여 후기' })).module;
    await call('module.status', { id: board.id, status: 'OPEN' });
    await call('post.submit', { body: '라운드테이블이 유익했습니다.' }, ws.participants[0].ticket);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 960 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage(); page.setDefaultTimeout(12000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/commands')) writes.push(request.postDataJSON()); });
    const capture = async name => { await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(out, name + '.png') }); };
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    const check = (name, condition) => { assert.ok(condition, name); checks.push(name); };
    const assess = async name => {
      await page.evaluate(axeSource);
      const findings = await page.evaluate(async () => (await window.axe.run(document)).violations.filter(v => ['moderate', 'serious', 'critical'].includes(v.impact)).map(v => ({ id: v.id, targets: v.nodes.map(n => n.target).slice(0, 4) })));
      check(name + ': axe moderate or above = 0' + (findings.length ? ' ' + JSON.stringify(findings) : ''), findings.length === 0);
      check(name + ': no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    };
    const home = async () => { await page.goto(base, { waitUntil: 'networkidle' }); await page.locator('[data-event-home]').waitFor(); };
    const task = key => page.locator(`[data-task="${key}"]`);
    const entry = page.getByRole('region', { name: '누적 입장', exact: true });
    const progress = entry.getByRole('progressbar');

    phase = 'menu';
    await home();
    // The rail lists the menu module's sections in order; each is one link, with what is inside it in small letters.
    const proposed = menuGroups();
    const sections = await page.locator('#console-rail-nav a[data-menu-section]').evaluateAll(nodes => nodes.map(node => ({
      id: node.getAttribute('data-menu-section'), label: node.querySelector('.console-nav-label').textContent.trim(),
      hint: document.getElementById(node.getAttribute('aria-describedby'))?.textContent.trim() ?? '', height: node.getBoundingClientRect().height,
    })));
    check('the rail lists the menu module sections in their order ' + JSON.stringify(sections), JSON.stringify(sections.map(({ id, label }) => ({ id, label }))) === JSON.stringify(proposed.map(({ id, label }) => ({ id, label }))));
    check('every rail section says what is inside it', sections.every(section => section.hint.length > 0));
    check('결과 보고서 sits just before 행사 설정, and nothing is pinned below the sections', sections.at(-1).id === 'settings' && sections.at(-2).id === 'report' && await page.locator('[data-nav-pinned]').count() === 0);
    check('there is no menu for 대형 화면 and none for 참가자 화면', !sections.some(section => /대형 화면|참가자 화면/u.test(section.label + section.hint)));
    for (const group of proposed.filter(item => item.items.length > 1)) {
      await page.goto(f.baseUrl + menuPath(group.items[0].pageId, f.eventId), { waitUntil: 'networkidle' });
      const tabs = await page.locator('[data-section-tabs] a').evaluateAll(nodes => nodes.map(node => ({ label: node.textContent.trim().replace(/\s*\d+$/u, ''), now: node.getAttribute('aria-current') })));
      check(`${group.label}: its pages are the tabs, in order ${JSON.stringify(tabs)}`, JSON.stringify(tabs.map(tab => tab.label)) === JSON.stringify(group.items.map(item => item.label)) && tabs[0].now === 'page');
      check(`${group.label}: its rail section is the current one`, await page.locator(`#console-rail-nav a[data-menu-section="${group.id}"]`).getAttribute('aria-current') === 'page');
    }

    phase = 'home work queue';
    await home();
    await task('question').waitFor();
    check('home counts two unique questions', /2개/.test(await task('question').innerText()) && /아직 답하지 않은 질문/.test(await task('question').innerText()));
    check('home includes the pending board post', /1개/.test(await task('post').innerText()));
    check('home leads with the pending approval', /2명/.test(await task('pending').innerText()));
    const order = await page.locator('[data-task]').evaluateAll(nodes => nodes.map(node => node.dataset.task));
    check('people come before questions and posts ' + order.join(), order.indexOf('pending') >= 0 && order.indexOf('pending') < order.indexOf('question') && order.indexOf('question') < order.indexOf('post'));
    const [boardBox, tasksBox] = [await entry.boundingBox(), await page.getByRole('heading', { name: '지금 할 일', exact: true }).boundingBox()];
    check('the entry number leads and the work follows it on the first desktop screen', boardBox && tasksBox && boardBox.y + boardBox.height <= tasksBox.y && tasksBox.y < 960);
    check('the entry card says how many of the confirmed came, with one bar', /누적 입장/.test(await entry.innerText()) && /참가 확정 \d+명 중 \d+명 입장/.test(await entry.innerText()) && await progress.count() === 1);
    await assess('overview desktop');
    await capture('01-home-1280');
    const missing = page.getByRole('list', { name: '참가자', exact: true }).getByRole('link', { name: /^미입장/u });
    const missingCount = Number((await missing.innerText()).replace(/\D/gu, ''));
    await missing.click();
    await page.waitForURL(/\/participants\?/u);
    await page.locator('#roster-search').waitFor();
    check('미입장 opens the confirmed people who have not come', await rosterFilterValue(page, 'attendance') === 'NOT_ENTERED');
    await closeRosterFilters(page);
    check('the list holds as many people as the home said', new RegExp(`(?<!\\d)${missingCount}명`, 'u').test(await page.locator('[data-count-tabs] [data-tab="not-entered"][aria-pressed="true"]').innerText()) && await page.locator('[data-roster-detail]:visible').count() === missingCount);
    await home();
    await task('pending').getByRole('link').click();
    await page.locator('[data-count-tabs] [data-tab="pending"][aria-pressed="true"]').waitFor();
    check('the lead task opens the people waiting for approval without writing', writes.length === 0 && await page.getByRole('button', { name: '승인', exact: true }).count() >= 1);

    phase = 'home to the questions';
    await home();
    await task('question').getByRole('link').click();
    const run = page.locator(`[data-step-dialog][data-step="run-qa:${qa.id}"]`);
    await run.waitFor();
    check('the task opens that very Q&A on 이벤트 진행', new URL(page.url()).pathname.endsWith('/live-board') && await run.getByRole('heading', { name: '파트너 라이브 Q&A', exact: true }).count() + await run.getByText('질문을 받고 있습니다', { exact: false }).count() > 0);
    check('the address is clean again, so going back does not reopen it', !/[?&]item=/u.test(page.url()));
    check('opening it has not written anything', writes.length === 0);
    await run.getByRole('button', { name: '질문 고르기', exact: true }).click();
    let step = await atStep(page, 'questions');
    check('both questions can be chosen', await step.locator('button[aria-pressed="false"]').count() === 2);
    await capture('02-questions-1280');
    phase = 'choose and answer through UI';
    await step.getByRole('button', { name: new RegExp('^' + question.text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u') }).click();
    await run.getByRole('button', { name: '다른 질문 고르기', exact: true }).waitFor();
    check('choosing a question sends exactly one command', writes.length === 1 && writes[0].command === 'question.manage' && writes[0].payload.approved === true);
    await run.getByRole('button', { name: '다른 질문 고르기', exact: true }).click();
    step = await atStep(page, 'questions');
    await step.locator('button[aria-pressed="true"]').click();
    step = await atStep(page, `question-${question.id}`);
    await step.getByRole('button', { name: /^답변 쓰기/u }).click();
    step = await atStep(page, `answer-${question.id}`);
    const answer = '2027년 1월에 참가자에게 일정과 자료를 안내합니다.';
    await step.getByLabel('답변', { exact: true }).fill(answer);
    await step.getByRole('button', { name: '닫기', exact: true }).click();
    const quit = page.locator('[data-step-dialog][data-small="quit"]');
    await quit.getByRole('heading', { name: '그만 고칠까요?', exact: true }).waitFor();
    await quit.getByRole('button', { name: '계속 고치기', exact: true }).click();
    step = await atStep(page, `answer-${question.id}`);
    check('leaving asks first and staying preserves the unsaved answer', await step.getByLabel('답변', { exact: true }).inputValue() === answer && writes.length === 1);
    await step.getByRole('button', { name: '저장', exact: true }).click();
    await atStep(page, 'questions');
    const answered = (await read()).questions.find(row => row.id === question.id);
    check('the answer is saved and stays public', answered.approved === true && answered.answer === answer);
    check('exactly one more question command was sent', writes.length === 2 && writes[1].command === 'question.manage');
    const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Seoul' });
    await guestContext.addInitScript(({ slug, ticket }) => sessionStorage.setItem(`eventouch.ticket.${slug}`, ticket), { slug: f.slug, ticket: ws.participants[0].ticket });
    const guest = await guestContext.newPage(); guest.setDefaultTimeout(12000);
    // 2026-12-23: 참여 화면은 이벤트마다 따로 열린다.
    await guest.goto(`${f.baseUrl}/event/${f.slug}/engage?program=${qa.id}`, { waitUntil: 'networkidle' });
    await guest.getByText('답변: ' + answer, { exact: true }).waitFor();
    check('cookie-free participant screen shows the approved answer', await guest.getByText('답변: ' + answer, { exact: true }).isVisible());
    check('public context has no operator cookie', !(await guestContext.cookies()).some(cookie => cookie.name === 'etko_session'));
    await guest.screenshot({ path: path.join(out, '03-participant-answer-390.png') });
    await guestContext.close();
    await closeStep(page);
    await home();
    await task('question').waitFor();
    check('home counts only the question that is left', /1개/.test(await task('question').innerText()));

    phase = 'missing or old addresses';
    const quiet = writes.length;
    await page.goto(base + '/live-board?item=qa:missing-content', { waitUntil: 'networkidle' });
    await page.locator('[data-live-board]').waitFor();
    check('an event that is gone opens the list and nothing else', await page.locator('[data-step-dialog]').count() === 0 && !/[?&]item=/u.test(page.url()));
    check('the list shows every event once', new Set(await page.locator('[data-board-card]').evaluateAll(nodes => nodes.map(node => node.dataset.boardCard))).size === await page.locator('[data-board-card]').count() && await page.locator(`[data-board-card="qa:${qa.id}"]`).count() === 1);
    for (const old of ['/screens-status', '/content/program', '/booths/staff']) {
      await page.goto(base + old, { waitUntil: 'networkidle' });
      check(`an old address ${old} leads to a page of the menu`, !page.url().includes(old) && await page.locator('#console-rail-nav a[aria-current="page"]').count() === 1);
    }
    check('looking around wrote nothing', writes.length === quiet);

    phase = 'responsive home and keyboard';
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await home();
      await assess(`overview ${width}`); await capture(`04-home-${width}`);
      const rect = await task('question').getByRole('link').boundingBox();
      check(`home work action has a 44px target at ${width}`, rect && rect.height >= 44 && rect.width >= 44);
      const [entryBox, queueBox] = [await entry.boundingBox(), await page.getByRole('region', { name: '지금 할 일', exact: true }).boundingBox()];
      check(`entry precedes the task queue at ${width}`, entryBox && queueBox && entryBox.y + entryBox.height <= queueBox.y);
      await task('question').getByRole('link').focus();
      await page.keyboard.press('Enter');
      await run.waitFor();
      check(`the keyboard opens the same questions at ${width}`, await run.evaluate(dialog => dialog.contains(document.activeElement)));
      await run.getByRole('button', { name: /질문 고르기$/u }).click();
      await atStep(page, 'questions');
      await assess(`questions ${width}`); await capture(`05-questions-${width}`);
    }
    await page.setViewportSize({ width: 1280, height: 960 });

    phase = 'finish pending work and empty state';
    const pendingQuestion = (await read()).questions.find(row => row.id !== question.id);
    await call('question.manage', { id: pendingQuestion.id, answer: '행사 안내의 자료실에서 확인하실 수 있습니다.', approved: true });
    await call('participant.status', { ids: pendingParticipants, status: 'APPROVED' });
    const pendingPost = (await read()).posts[0];
    await home();
    await task('post').getByRole('link').click();
    const row = page.locator(`[data-posts="board"] [data-post="${pendingPost.id}"]`);
    await row.waitFor();
    check('the post task opens 게시글 waiting for approval', await page.locator('[data-count-tabs] [aria-pressed="true"]').innerText().then(text => /대기/u.test(text)) && /라운드테이블이 유익했습니다/u.test(await row.innerText()));
    await row.getByRole('button', { name: /게시글 승인$/u }).click();
    step = await atStep(page, `review-${pendingPost.id}`);
    check('post publication requires explicit confirmation', (await read()).posts.find(post => post.id === pendingPost.id).status === 'PENDING' && writes.length === quiet);
    await step.getByRole('button', { name: '승인', exact: true }).click();
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    check('explicit post approval reaches the workspace', (await read()).posts.find(post => post.id === pendingPost.id).status === 'APPROVED');
    await home();
    await page.getByText('지금 할 일이 없습니다.', { exact: true }).waitFor();
    check('handled questions and posts leave a quiet truthful home', await page.locator('[data-task]').count() === 0);
    check('the entry number stays visible with no tasks', await progress.isVisible() && /누적 입장/.test(await entry.innerText()));
    check('only explicit question and post operations generated commands', writes.length === quiet + 1 && writes.at(-1).command === 'post.moderate');
    phase = 'live overview automatic refresh and recovery';
    await checkLiveOverviewRefresh(browser, f, ws.participants[2], out, check);
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ build: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(), checks, writes: writes.length, errors, synthetic: true, fixtureDate, timezone: 'Asia/Seoul', fixtures: { questionId: question.id, qaId: qa.id } }, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ checks: checks.length, writes: writes.length, build: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(), output: out }));
  } catch (error) {
    if (page) fs.writeFileSync(path.join(out, 'failure-state.json'), JSON.stringify(await page.evaluate(() => ({ url: location.pathname + location.search + location.hash, focusId: document.activeElement?.id, focusTag: document.activeElement?.tagName }))), { mode: 0o600 });
    if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    console.error('PHASE', phase); throw error;
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
