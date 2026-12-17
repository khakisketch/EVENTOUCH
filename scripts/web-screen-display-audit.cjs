'use strict';

// 독립 스크린 페이지(/display/[token]) 감사: 실제 API·실제 빌드·실제 브라우저.
// 운영자는 로그인 세션으로 실제 screen.* 명령을 쓰고(주소는 screen.create 응답에서만 받는다), 스크린은 세션이 전혀 없는
// 별도 브라우저 컨텍스트에서 주소만으로 연다. 확인하는 것:
//   환영·입장 현황·타임테이블·행사 화면 따라가기(공지·퀴즈)가 그려지고, 운영자의 변경이 SSE로 1초 안팎에 반영되며 정상 중에는 폴링이 없다,
//   데스크 체크인 결과는 그 데스크의 스크린에만 보인다, 스트림이 끊기면 폴링으로 이어지다 복구되고, 주소 해제는 마지막 화면 없이
//   곧바로 해제 안내로 바뀌며, 행사 종료는 종료 안내로 바뀐다, 응답 머리글(no-referrer·no-store·noindex),
//   저장소·쿠키가 비어 있고 스크린이 보내는 요청은 공개 경로뿐이다, 가로(1920x1080)·세로(1080x1920) 화면 캡처.
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');

const LANDSCAPE = { width: 1920, height: 1080 };
const PORTRAIT = { width: 1080, height: 1920 };
// 운영자 변경이 스크린에 닿기까지의 허용치(명령 실행 시간 포함). 목표는 1초 안팎이고 측정값을 그대로 보고한다.
const REFLECT_MS = 2500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'screen-display'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const measured = {};
  const stray = [];
  try {
    const commands = `/api/events/${f.eventId}/commands`;
    const api = (route, options) => f.helpers.requestJson(f.harness.baseUrl, route, { cookie: f.manager.cookie, ...options });
    const run = async (command, payload, expectStatus = null) => {
      const response = await api(commands, { method: 'POST', body: { commandId: randomUUID(), command, payload } });
      if (expectStatus !== null) assert.equal(response.status, expectStatus, `${command}: ${response.status} ${JSON.stringify(response.json)}`);
      else assert.ok(response.status >= 200 && response.status < 300, `${command}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    const readWorkspace = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });

    // ── 준비: 행사 설정과 공개 콘텐츠, 데스크 둘, 참가자 이름 ──
    await run('event.features', { features: ['draw', 'poll', 'quiz', 'reward', 'screen', 'venue'] });
    await run('venue.save', { name: '감사 컨벤션홀 2층 그랜드볼룸', address: '서울특별시 감사구', published: true });
    const notice = (await run('notice.save', { title: '입장 안내: 동문으로 오세요', body: '행사장 입구는 동문입니다.\n명찰은 입장 데스크에서 받으세요.', published: true })).notice;
    const sessions = [
      ['등록 및 웰컴 커피', '09:00', '09:40', '1층 로비'], ['개회사와 올해의 성과 발표', '10:00', '10:40', '그랜드볼룸'],
      ['분야별 협력 사례 발표', '11:00', '12:00', '그랜드볼룸'], ['점심 및 네트워킹', '12:00', '13:30', '2층 라운지'],
    ];
    // 타임테이블 장면의 그림은 일정의 이미지다(2026-12-17): 실제 업로드와 실제 program.save를 거친다.
    // 행사 전체 타임테이블 그림도 저장해 두지만 이 장면은 더 이상 쓰지 않는다.
    const uploadImage = async (name, bytes) => {
      const response = await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/files?name=${name}&commandId=${randomUUID()}`, {
        method: 'POST', headers: { cookie: f.manager.cookie, 'content-type': 'image/png' }, body: bytes,
      });
      assert.equal(response.status, 201, `${name} upload: ${response.status}`);
      return (await response.json()).file;
    };
    const floorplan = require('../tests/helpers/floorplan-image.cjs').floorplanPng;
    const tableFile = await uploadImage('timetable.png', floorplan(640, 400));
    const sessionFile = await uploadImage('session.png', floorplan(640, 400));
    for (const [title, start, end, place] of sessions) {
      const image = title === '개회사와 올해의 성과 발표' ? { image: { fileId: sessionFile.fileId, alt: '개회식 무대 배치도' } } : {};
      await run('program.save', { title, date: '2027-01-16', start, end, place, description: '', published: true, ...image });
    }
    await run('timetable.save', { timetable: { image: { fileId: tableFile.fileId }, alt: '행사장 층별 시간표' }, expected: { fileId: '', alt: '' } });
    const deskB = (await run('desk.save', { name: '감사 입장 데스크 B', action: 'IN', mode: 'desk', open: true }, 201)).desk;
    const quiz = (await run('module.save', { type: 'quiz', title: '감사 퀴즈: 행사장 입구는 어느 문입니까?', options: ['동문', '서문'], answer: '동문' })).module;
    const pollModule = (await run('module.save', { type: 'poll', title: '다음 모임에서 가장 보고 싶은 주제는?', options: ['제품 소개', '현장 사례', '질의응답'] })).module;
    await run('module.status', { id: pollModule.id, status: 'OPEN' });
    const drawModule = (await run('module.save', { type: 'draw', title: '감사 추첨 무대' })).module;
    await run('module.status', { id: drawModule.id, status: 'OPEN' });
    const drawProgram = (await run('draw.program.save', {
      name: '감사 무대 럭키드로우', quota: 2, moduleId: drawModule.id, eligibility: 'PERSON',
      eligibleGroups: [], eligibleCompanies: [], overlap: 'NONE', prizeTiers: null, status: 'OPEN', published: true,
    })).program;
    {
      const state = await readWorkspace();
      state.participants[0].name = '홍길동';
      state.participants[1].name = '김철';
      await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(state)]);
    }
    const people = (await readWorkspace()).participants.filter((item) => item.status === 'APPROVED');
    assert.ok(people.length >= 4, 'fixture has approved participants');

    // 스크린 만들기: 주소는 create 응답에서만 나온다.
    async function createScreen(name, content) {
      const body = await run('screen.create', { name, ...(content ? { content } : {}) }, 201);
      assert.match(body.access.token, /^[A-Za-z0-9_-]{43}$/);
      return { id: body.screen.id, token: body.access.token, revision: body.screen.revision, generation: body.screen.generation, name };
    }
    const setContent = async (screen, content) => {
      const body = await run('screen.content.set', { targets: [screen.id], expected: { [screen.id]: screen.revision }, content });
      assert.equal(body.results[0].applied, true, JSON.stringify(body));
      screen.revision = body.results[0].revision;
    };
    const main = await createScreen('로비 화면');
    const deskAScreen = await createScreen('입구 A', { kind: 'checkins', deskId: f.deskId, showSeconds: 6 });
    const deskBScreen = await createScreen('입구 B', { kind: 'checkins', deskId: deskB.id, showSeconds: 6 });
    const endedScreen = await createScreen('종료 시험');

    // ── 브라우저: 스크린 쪽은 세션이 없는 컨텍스트 ──
    browser = await launchBrowser();
    const open = async (screen, viewport = LANDSCAPE) => {
      const context = await browser.newContext({ viewport, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      const log = { requests: [], errors: [], consoleErrors: [], documents: [], apiResponses: [], files: [] };
      page.on('pageerror', (error) => log.errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') log.consoleErrors.push({ text: message.text(), url: message.location().url || '' }); });
      page.on('request', (request) => log.requests.push({ url: new URL(request.url()), method: request.method(), type: request.resourceType() }));
      page.on('response', (response) => {
        const url = new URL(response.url());
        if (url.pathname === `/display/${screen.token}` && response.request().resourceType() === 'document') log.documents.push(response.headers());
        if (url.pathname.startsWith('/api/public/events/')) {
          response.request().headerValue('referer').then((referer) => log.files.push({ path: url.pathname, status: response.status(), type: response.request().resourceType(), referer })).catch(() => {});
        }
        if (url.pathname.startsWith('/api/public/screens/')) log.apiResponses.push({ path: url.pathname.split('/').slice(4).join('/') || 'snapshot', status: response.status(), headers: response.headers() });
      });
      const streamUp = page.waitForResponse((response) => response.url().endsWith('/stream') && response.status() === 200, { timeout: 30000 });
      await page.goto(`${f.baseUrl}/display/${screen.token}`);
      return { context, page, log, streamUp, token: screen.token };
    };
    const snapshotReads = (log) => log.requests.filter((request) => /^\/api\/public\/screens\/[^/]+$/.test(request.url.pathname)).length;
    const timed = async (label, action, ready) => {
      const started = Date.now();
      await action();
      await ready();
      measured[label] = Date.now() - started;
      assert.ok(measured[label] < REFLECT_MS, `${label}: ${measured[label]} ms`);
    };
    const bodyText = (page) => page.evaluate(() => document.body.innerText);

    // 화면 크기에서 읽을 수 있는지, 넘치거나 한글이 세로로 쪼개지지 않는지 본다.
    const probe = (page, strict) => page.evaluate((isStrict) => {
      const root = document.querySelector('[data-scene], .display-board, [data-state]');
      const issues = [];
      const vw = innerWidth;
      const vh = innerHeight;
      if (document.documentElement.scrollWidth > vw + 1) issues.push(`page scrolls horizontally (${document.documentElement.scrollWidth} > ${vw})`);
      if (!root) return { issues: ['no stage found'], smallest: null };
      let smallest = Infinity;
      for (const el of root.querySelectorAll('*')) {
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        if (rect.right > vw + 1 || rect.bottom > vh + 1 || rect.left < -1 || rect.top < -1) {
          issues.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} out of view [${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.right)},${Math.round(rect.bottom)}]`);
        }
        const own = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
        if (!own) continue;
        const size = parseFloat(style.fontSize);
        const inChrome = el.closest('.display-header, .display-footer');
        if (!inChrome) smallest = Math.min(smallest, size);
        // 글자 폭보다 좁은 칸은 한글이 세로로 쪼개진다.
        if (rect.width < size * 2 && el.textContent.trim().length > 2) issues.push(`narrow text box (${Math.round(rect.width)}px at ${size}px): ${el.textContent.trim().slice(0, 20)}`);
        if (isStrict && el.scrollWidth > el.clientWidth + 1 && style.overflow !== 'visible') issues.push(`clipped text: ${el.textContent.trim().slice(0, 20)}`);
      }
      return { issues, smallest: Number.isFinite(smallest) ? smallest : null };
    }, strict);
    const capture = async (page, name, { strict = true, minFont = 0 } = {}) => {
      const sizes = [['landscape', LANDSCAPE], ['portrait', PORTRAIT]];
      for (const [label, viewport] of sizes) {
        await page.setViewportSize(viewport);
        await sleep(450);
        const result = await probe(page, strict);
        if (strict) assert.deepEqual(result.issues, [], `${name} ${label}: ${result.issues.join(' | ')}`);
        else if (result.issues.length) stray.push(`${name} ${label}: ${result.issues.join(' | ')}`);
        if (minFont) assert.ok(result.smallest === null || result.smallest >= minFont, `${name} ${label}: smallest scene text ${result.smallest}px`);
        await shot(page, `${name}-${label}`);
      }
      await page.setViewportSize(LANDSCAPE);
      await sleep(250);
    };

    // ── 1. 환영 장면, 응답 머리글, 저장소, 정상 중 폴링 없음 ──
    const viewer = await open(main);
    const { page } = viewer;
    await viewer.streamUp;
    await page.locator('[data-scene="welcome"]').waitFor();
    await page.getByRole('heading', { name: '감사 검증 행사' }).waitFor();
    assert.match(await bodyText(page), /환영합니다/);
    assert.match(await bodyText(page), /감사 컨벤션홀/);
    await capture(page, 'welcome', { minFont: 20 });

    const document0 = viewer.log.documents[0];
    assert.ok(document0, 'the document response was seen');
    assert.equal(document0['referrer-policy'], 'no-referrer');
    assert.match(document0['cache-control'] || '', /no-store/);
    assert.match(document0['x-robots-tag'] || '', /noindex/);
    assert.match(await page.locator('meta[name="robots"]').getAttribute('content'), /noindex/);
    assert.equal(await page.locator('meta[name="referrer"]').getAttribute('content'), 'no-referrer');
    assert.equal(await page.title(), '스크린 · EVENTOUCH');
    for (const response of viewer.log.apiResponses) assert.match(response.headers['cache-control'] || '', /no-store/, `${response.path} is no-store`);
    const stream = viewer.log.apiResponses.find((item) => item.path.endsWith('/stream'));
    assert.match(stream.headers['cache-control'] || '', /no-transform/);

    // 정상(SSE live) 중에는 정기 폴링이 없다: 한 번의 처음 읽기 뒤 5초 주기를 넘겨도 조회가 늘지 않는다.
    const readsBefore = snapshotReads(viewer.log);
    assert.equal(readsBefore, 1, 'one initial snapshot read');
    await sleep(7000);
    assert.equal(snapshotReads(viewer.log), readsBefore, 'no periodic polling while the stream is live');

    // ── 2. 운영자 변경이 같은 주소에서 바로 바뀐다: 입장 현황·타임테이블 ──
    await timed('content switch welcome→attendance', () => setContent(main, { kind: 'attendance' }), () => page.locator('[data-scene="attendance"]').waitFor());
    assert.match(await bodyText(page), /현재 입장 인원/);
    await capture(page, 'attendance-empty', { minFont: 20 });

    await timed('content switch attendance→timetable', () => setContent(main, { kind: 'timetable' }), () => page.locator('.program-title', { hasText: '개회사와 올해의 성과 발표' }).waitFor());
    assert.match(await bodyText(page), /그랜드볼룸/);
    // 그림은 공개 파일 경로로 열리고(디코드까지) 출처(Referer)를 보내지 않는다.
    await page.waitForFunction(() => { const img = document.querySelector('[data-scene="timetable"] img'); return Boolean(img && img.complete && img.naturalWidth > 0); });
    await sleep(300);
    // 이 행사의 일정은 오늘이 아닌 날(2027-01-16)이라 진행 중·오늘 남은 이미지 일정이 없다 → 행사 전체 타임테이블 이미지가 대신 나온다.
    // (일정 이미지 선택과 시각 전환은 web-program-image-audit이 오늘 날짜 일정으로 확인한다.)
    const tableLoads = viewer.log.files.filter((file) => file.path === `/api/public/events/${f.slug}/files/${tableFile.fileId}`);
    assert.ok(tableLoads.length >= 1 && tableLoads.every((file) => file.status === 200 && file.type === 'image'), `fallback image loads from the public path: ${JSON.stringify(viewer.log.files)}`);
    assert.equal(viewer.log.files.filter((file) => file.path.endsWith(`/files/${sessionFile.fileId}`)).length, 0, 'a session image that is not live or today is not shown');
    assert.equal(await page.locator('[data-scene="timetable"] img').getAttribute('alt'), '행사장 층별 시간표');
    assert.ok(tableLoads.every((file) => file.referer === null || file.referer === undefined), `the image request sends no Referer: ${JSON.stringify(tableLoads)}`);
    assert.equal(await page.locator('[data-scene="timetable"] [class*="display-date"], [data-scene="timetable"] .display-date').count(), 1, 'the timetable carries the event date pill');
    await capture(page, 'timetable', { minFont: 18 });

    // ── 3. 행사 화면 따라가기: 공지와 퀴즈. 읽기 전용 키 확인 ──
    await timed('content switch timetable→follow', () => setContent(main, { kind: 'follow' }), () => page.locator('.display-board').first().waitFor());
    await timed('follow notice via display.set', () => run('display.set', { type: 'notice', noticeId: notice.id }), () => page.getByText('입장 안내: 동문으로 오세요').waitFor());
    await capture(page, 'follow-notice', { strict: false });
    await timed('follow quiz via module.status', () => run('module.status', { id: quiz.id, status: 'OPEN', showOnScreen: true }), () => page.getByText('감사 퀴즈: 행사장 입구는 어느 문입니까?').waitFor());
    await capture(page, 'follow-quiz', { strict: false });
    // 기존 /screen/[slug] 보드는 세로에서도 독립 스크린 전용 규칙(표면 표시 data-surface="display")을 받지 않는다:
    // 같은 퀴즈 장면에서 표시가 없고 글자가 독립 스크린보다 작게 남는다.
    {
      const legacy = await browser.newContext({ viewport: PORTRAIT, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
      const board = await legacy.newPage();
      await board.goto(`${f.baseUrl}/screen/${f.slug}`);
      await board.getByText('감사 퀴즈: 행사장 입구는 어느 문입니까?').waitFor();
      await page.setViewportSize(PORTRAIT);
      await sleep(450);
      const headingSize = (target) => target.locator('.display-content[data-quiz] .display-frame h2').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      assert.equal(await board.locator('[data-surface]').count(), 0, 'the legacy board carries no display-surface mark');
      assert.equal(await page.locator('[data-surface="display"]').count() > 0, true, 'the independent screen carries it');
      const legacySize = await headingSize(board);
      const displaySize = await headingSize(page);
      assert.ok(legacySize < displaySize, `portrait quiz heading: legacy ${legacySize}px stays below the /display ${displaySize}px`);
      console.log(`legacy portrait quiz heading ${legacySize}px, /display ${displaySize}px`);
      await shot(board, 'legacy-board-quiz-portrait');
      await legacy.close();
      await page.setViewportSize(LANDSCAPE);
      await sleep(250);
    }
    // 스크린 위의 키는 아무것도 보내지 않는다(읽기 전용).
    const requestsBeforeKeys = viewer.log.requests.length;
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await sleep(700);
    const afterKeys = viewer.log.requests.slice(requestsBeforeKeys).filter((request) => request.url.pathname.startsWith('/api/') && !request.url.pathname.startsWith('/api/public/screens/'));
    assert.deepEqual(afterKeys.map((request) => request.url.pathname), [], 'board keys send nothing from a screen');
    assert.equal(await page.getByText('운영자 로그인 창에서만 진행할 수 있습니다').count(), 0, 'no operator hint on a public screen');

    // 투표와 추첨 준비 장면도 세로·가로로 본다(follow가 같은 보드를 그린다).
    await timed('follow poll via display.set', () => run('display.set', { type: 'poll', moduleId: pollModule.id }), () => page.getByText(pollModule.title).waitFor());
    await capture(page, 'follow-poll', { strict: false });
    await timed('follow draw ready via display.set', () => run('display.set', { type: 'draw', moduleId: drawModule.id, ready: true, programId: drawProgram.id }), () => page.waitForFunction((title) => !document.body.innerText.includes(title), pollModule.title));
    await sleep(600);
    await capture(page, 'follow-draw', { strict: false });

    await run('display.set', { type: 'idle' });
    await timed('content switch follow→rotation', () => setContent(main, { kind: 'rotation' }), () => page.locator('.display-board').first().waitFor());
    await capture(page, 'rotation', { strict: false });

    // ── 4. 데스크별 체크인 결과: 그 데스크의 스크린에만 ──
    const a = await open(deskAScreen);
    const b = await open(deskBScreen);
    await Promise.all([a.streamUp, b.streamUp]);
    await a.page.getByText('입장 QR을 스캐너에 보여 주세요').waitFor();
    await b.page.getByText('입장 QR을 스캐너에 보여 주세요').waitFor();
    await capture(a.page, 'checkins-waiting', { minFont: 20 });

    const [first, second] = people;
    const scan = (desk, person) => run('check.scan', { deskId: desk, ticket: person.ticket, expectedAction: 'IN' });
    await timed('check.scan → desk A screen', () => scan(f.deskId, first), () => a.page.locator('[data-scene="checkins"] [role="status"]').waitFor());
    assert.match(await bodyText(a.page), /입장이 확인되었습니다/);
    assert.doesNotMatch(await bodyText(a.page), /홍길동|감사 업체/, 'default policy: no name on a public screen');
    await sleep(1500);
    assert.match(await bodyText(b.page), /입장 QR을 스캐너에 보여 주세요/, 'desk B screen is untouched by desk A');
    assert.equal(await b.page.locator('[data-scene="checkins"] [role="status"]').count(), 0);
    await capture(a.page, 'checkins-result-no-name', { minFont: 20 });
    // 표시 시간(6초)이 지나면 화면이 스스로 지운다.
    await a.page.getByText('입장 QR을 스캐너에 보여 주세요').waitFor({ timeout: 12000 });
    assert.doesNotMatch(await bodyText(a.page), /입장이 확인되었습니다/);

    // 공개 설정(가린 이름 + 소속)을 켜면 가린 이름만 나간다.
    await run('screen.publicFields', { name: 'masked', company: true, noticeConfirmed: true, expectedRevision: 0 });
    await timed('masked check-in at desk B', () => scan(deskB.id, second), () => b.page.locator('[data-scene="checkins"] [role="status"]').waitFor());
    const maskedText = await bodyText(b.page);
    assert.match(maskedText, /김\*님, 환영합니다/);
    assert.doesNotMatch(maskedText, /김철/, 'the real name never reaches a public screen');
    await sleep(1200);
    assert.doesNotMatch(await bodyText(a.page), /김\*|김철/, 'desk A screen never shows desk B people');
    await capture(b.page, 'checkins-result-masked', { minFont: 20 });
    await b.page.getByText('입장 QR을 스캐너에 보여 주세요').waitFor({ timeout: 12000 });

    // 입장 현황이 실제 입장 수를 따라간다.
    await setContent(main, { kind: 'attendance' });
    await page.locator('[data-scene="attendance"]').waitFor();
    await page.locator('[data-scene="attendance"] dd').first().waitFor();
    assert.equal((await page.locator('[data-scene="attendance"] dd').first().innerText()).replace(/\s|명/g, ''), '2');
    await capture(page, 'attendance', { minFont: 20 });

    // ── 5. 스트림이 끊기면 폴링으로 이어지고, 풀리면 SSE로 돌아와 폴링을 멈춘다 ──
    await setContent(main, { kind: 'welcome' });
    await page.locator('[data-scene="welcome"]').waitFor();
    await page.route(`**/api/public/screens/${main.token}/stream`, (route) => route.abort('connectionfailed'));
    // 같은 주소에 연결을 더 열면 서버가 가장 오래된 연결(이 화면)을 `bye {replaced}`로 닫는다. 화면은 폴링으로 버티며 60초 쉰 뒤에 SSE를 다시 연다.
    const extra = [];
    for (let i = 0; i < 3; i += 1) {
      extra.push(await new Promise((resolve, reject) => {
        const request = http.get(`${f.harness.baseUrl}/api/public/screens/${main.token}/stream`, { agent: false }, (response) => { response.resume(); resolve({ request, response }); });
        request.on('error', reject);
      }));
    }
    const readsAtKill = snapshotReads(viewer.log);
    // 폴링이 시작되고 5초마다 이어진다.
    await sleep(500);
    await setContent(main, { kind: 'attendance' });
    const fallbackStarted = Date.now();
    await page.locator('[data-scene="attendance"]').waitFor({ timeout: 9000 });
    measured['fallback polling picks up a change (ms)'] = Date.now() - fallbackStarted;
    await sleep(5600);
    const fallbackReads = snapshotReads(viewer.log) - readsAtKill;
    assert.ok(fallbackReads >= 2, `fallback polling at about 5 s (${fallbackReads} reads)`);
    for (const connection of extra) connection.request.destroy();
    await page.unroute(`**/api/public/screens/${main.token}/stream`);
    const recovered = Date.now();
    await page.waitForResponse((response) => response.url().endsWith(`/${main.token}/stream`) && response.status() === 200, { timeout: 100000 });
    measured['stream recovery after unblock (ms)'] = Date.now() - recovered;
    await sleep(1500);
    const readsAfterRecovery = snapshotReads(viewer.log);
    await sleep(7000);
    assert.equal(snapshotReads(viewer.log), readsAfterRecovery, 'polling stops once the stream is back');
    await timed('stream push after recovery', () => setContent(main, { kind: 'welcome' }), () => page.locator('[data-scene="welcome"]').waitFor());

    // ── 6. 주소 해제: 마지막 화면 없이 해제 안내로 ──
    const text0 = await bodyText(page);
    assert.match(text0, /환영합니다/);
    await timed('revoke → revoked stage', () => run('screen.revoke', { id: main.id, expectedGeneration: main.generation }), () => page.locator('[data-state="revoked"]').waitFor());
    const revokedText = await bodyText(page);
    assert.ok(revokedText.replace(/\s+/g, ' ').includes('이 화면 주소는 해제되었습니다. 관리자에게 새 주소를 받으세요.'));
    assert.equal(await page.locator('[data-scene]').count(), 0, 'no scene stays on a revoked screen');
    assert.doesNotMatch(revokedText, /감사 검증 행사|환영합니다/, 'no last frame');
    await capture(page, 'revoked', { minFont: 20 });
    const oldToken = await f.helpers.requestJson(f.harness.baseUrl, `/api/public/screens/${main.token}`);
    assert.equal(oldToken.status, 404);
    await page.reload();
    await page.locator('[data-state="revoked"]').waitFor();
    // 해제 뒤에는 폴링도 스트림도 다시 열지 않는다.
    const readsRevoked = viewer.log.requests.length;
    await sleep(6500);
    assert.equal(viewer.log.requests.slice(readsRevoked).filter((request) => request.url.pathname.startsWith('/api/')).length, 0, 'a revoked screen stops asking');

    // ── 7. 행사 종료: 종료 안내 ──
    const ended = await open(endedScreen);
    await ended.streamUp;
    await ended.page.locator('[data-scene="welcome"]').waitFor();
    await timed('event ended → ended stage', async () => {
      const row = (await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload;
      await f.harness.database.query('UPDATE events SET payload=$2::jsonb, revision = revision + 1 WHERE id=$1', [f.eventId, JSON.stringify({ ...row, stage: 'ENDED' })]);
    }, () => ended.page.locator('[data-state="ended"]').waitFor());
    assert.match(await bodyText(ended.page), /행사가 종료되었습니다/);
    assert.equal(await ended.page.locator('[data-scene]').count(), 0);
    await capture(ended.page, 'ended', { minFont: 20 });

    // ── 8. 스크린은 저장소·쿠키를 쓰지 않고 공개 경로만 부른다 ──
    for (const [label, view] of [['main', viewer], ['desk A', a], ['desk B', b], ['ended', ended]]) {
      const stored = await view.page.evaluate(async () => ({
        local: localStorage.length, session: sessionStorage.length, cookie: document.cookie,
        databases: indexedDB.databases ? (await indexedDB.databases()).length : 0,
        caches: window.caches ? (await caches.keys()).length : 0,
      }));
      assert.deepEqual(stored, { local: 0, session: 0, cookie: '', databases: 0, caches: 0 }, `${label}: nothing stored on the device`);
      assert.deepEqual(await view.context.cookies(), [], `${label}: no cookie at all`);
      const apis = view.log.requests.filter((request) => request.url.pathname.startsWith('/api/'));
      assert.ok(apis.length > 0);
      for (const request of apis) {
        assert.equal(request.method, 'GET', `${label}: reads only (${request.url.pathname.replace(/[A-Za-z0-9_-]{43}/, ':token')})`);
        assert.match(request.url.pathname, /^\/api\/public\/(screens\/[A-Za-z0-9_-]{43}(\/(stream|alive))?|events\/[^/]+\/files\/[^/]+)$/, `${label}: public paths only`);
      }
      // 일부러 만든 상황(스트림 초과 연결, 주소 해제, 행사 종료)에서 스크린 자신의 /api/public/screens/<token>(/stream|/alive)? 주소가 남기는
      // 404/410/429 자원 로드 로그만 뺀다. 그림·스크립트 조각 등 다른 주소의 오류와 스크립트 오류는 그대로 실패다.
      const ownScreen = new RegExp(`/api/public/screens/${view.token}(/stream|/alive)?$`);
      const expectedStatus = { main: /\b(404|429)\b/, ended: /\b(404|410)\b/ }[label];
      const unexpectedConsole = view.log.consoleErrors
        .filter((entry) => !(expectedStatus && /^Failed to load resource/.test(entry.text) && expectedStatus.test(entry.text) && ownScreen.test(new URL(entry.url || 'http://x/').pathname)))
        .map((entry) => `console: ${entry.text} @ ${entry.url}`);
      assert.deepEqual([...view.log.errors, ...unexpectedConsole], [], `${label}: no page errors`);
    }
    console.log(`screen display audit measurements (ms): ${JSON.stringify(measured)}`);
    if (stray.length) console.log(`layout notes on the existing board scenes (not failures):\n  ${stray.join('\n  ')}`);
    console.log('PASS: welcome, attendance, timetable, follow, rotation and desk check-ins render on a separate session-less browser; changes arrive over SSE with no live polling; desk A events stay off desk B; stream kill falls back to polling and recovers; revoke shows the revoked stage with no last frame; ended shows the ended stage; headers are no-referrer, no-store, noindex; nothing is stored; landscape and portrait captures taken');
  } finally {
    try { await browser?.close(); } finally { await f.close(); }
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
