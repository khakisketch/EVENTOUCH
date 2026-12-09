'use strict';

// 참여 프로그램의 "대형 화면에 띄우기 / 화면에서 내리기"를 실제 API·격리 DB로 검증한다 (2026-12-01).
// 목록에서 고른 프로그램의 「‘제목’ 화면으로 교체/띄우기」 버튼과 「대형 화면 조작」 묶음(기본 안내로 전환)이 확인 창을 거쳐 같은 픽스처의
// /screen/<slug>를 바꾸고 기본 안내로 돌리는지, 같은 display.set 본문이 저장되는지, 읽기 전용 운영자에게는 버튼이 없는지,
// 1440/390 가로 넘침을 본다 (2026-12-08: W61·W62·W65·W66 작업 공간 구성에 맞춤).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { seedLiveFixture, readWorkspace } = require('./web-live-mode-audit.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, process.env.EVENTOUCH_CAPTURE_NAME || 'programs-screen'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  let f, browser, lastPage;
  const errors = [], checks = [];
  const step = async (name, run) => { await run(); checks.push(name); console.log(`PASS: ${name}`); };
  try {
    f = await startAuditFixture();
    const seed = await seedLiveFixture(f);
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    const call = async (command, payload) => {
      const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
        method: 'POST', cookie: f.manager.cookie, body: { commandId: crypto.randomUUID(), command, payload },
      });
      if (response.status < 200 || response.status >= 300) throw new Error(`${command}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    browser = await launchBrowser();
    const open = async (cookie, { width = 1440, height = 900 } = {}) => {
      const context = await browser.newContext({ viewport: { width, height }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
      await context.addCookies([cookie]);
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      page.setDefaultTimeout(20000);
      lastPage = page;
      return { context, page };
    };
    const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const row = (page, title) => page.locator('li').filter({ has: page.getByRole('heading', { name: title, exact: true }) }).first();
    const notice = (page, text) => page.locator('[role="status"], [aria-live="polite"]').getByText(text).first().waitFor();
    const { page } = await open({ ...cookieForContext(f, 'manager'), url: f.baseUrl });
    // The venue screen the audience sees, in its own window like the real thing.
    const tv = await open({ ...cookieForContext(f, 'manager'), url: f.baseUrl }, { width: 1280, height: 720 });
    await tv.page.goto(`${f.baseUrl}/screen/${encodeURIComponent(f.slug)}`);

    // 2026-12-09 (AA7·AA9): the program list only selects. The selected program's board is its name line, the 「현재 송출 · …」 line with
    // 대형 화면 열기, the preview, one action line (the program's own 「‘제목’ 화면으로 교체/띄우기」, 시작/종료) and the separate
    // 「대형 화면 조작」 group (화면 가리기, 기본 안내로 전환). Every screen change is confirmed in 「대형 화면 확인」 first.
    // The board is the selected program's card: only it holds the status line.
    const board = (page) => page.locator('li[data-status]').filter({ has: page.locator('#program-screen-status') });
    // Measurements are viewport-relative, so start from the top of the page and of any inner scroller.
    const toTop = (page) => page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('*').forEach((el) => { if (el.scrollTop > 0) el.scrollTop = 0; }); });
    const putUp = (title, replacing) => `‘${title}’ 화면${replacing ? '으로 교체' : ' 띄우기'}`;
    const esc = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const listButton = (page, title, pressed) => page.getByRole('button', { name: new RegExp(`^${esc(title)}`), ...(pressed === undefined ? {} : { pressed }) });
    // A non-selected row is hidden, so open the row through the list first (selecting never sends anything).
    const pick = async (page, title) => {
      await listButton(page, title).click();
      await listButton(page, title, true).waitFor();
      return row(page, title);
    };
    const confirmScreen = async (page) => {
      const dialog = page.getByRole('dialog', { name: '대형 화면 확인', exact: true });
      await dialog.waitFor();
      await dialog.getByRole('button', { name: '확인', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
    };
    const POLL = '가장 기대되는 세션은?';
    const QUIZ = '오프닝 OX 퀴즈';
    // A program's own put-up button (named by the program) versus the utility group; a read-only account sees neither.
    const PUT_UP = /’ 화면(으로 교체| 띄우기)$|^화면에서 내리기$/;
    const SCREEN_BUTTONS = /’ 화면(으로 교체| 띄우기)$|^화면에서 내리기$|^(화면 가리기|다시 보이기|기본 안내로 전환)$/;

    await step('현재 송출 줄은 떠 있는 것을 말하고 대형 화면 열기가 새 창 링크다', async () => {
      await page.goto(`${base}/programs`);
      await pick(page, POLL);
      await board(page).waitFor();
      const status = board(page).locator('#program-screen-status');
      assert.match(await status.innerText(), /^현재 송출\s*·\s*투표 · 가장 기대되는 세션은\?/);
      const link = board(page).getByRole('link', { name: '대형 화면 열기' });
      assert.equal(await board(page).getByRole('link', { name: '대형 화면 열기' }).count(), 1, '열기 링크는 한 곳에만 있다');
      assert.equal(await link.getAttribute('href'), `/screen/${encodeURIComponent(f.slug)}`);
      assert.equal(await link.getAttribute('target'), `eventouch-screen-${encodeURIComponent(f.slug)}`);
      // 현장 모드로 가는 링크는 없다.
      assert.equal(await page.locator('a[href$="/live"]').count(), 0);
      assert.equal(await page.getByRole('button', { name: '프로그램 추가', exact: true }).count(), 1);
      await page.screenshot({ path: path.join(out, 'programs-1440.png'), fullPage: true });
    });

    await step('선택한 프로그램에만 올리기가 있고, 지금 나가는 프로그램에는 없고 대형 화면 조작이 있다', async () => {
      const poll = await pick(page, POLL);
      assert.equal(await poll.getByRole('button', { name: PUT_UP }).count(), 0, '지금 나가는 프로그램 행에는 띄우기·교체가 없다');
      assert.match(await listButton(page, POLL, true).innerText(), /화면 표시 중/);
      const controls = board(page).getByRole('group', { name: '대형 화면 조작', exact: true });
      assert.equal(await controls.count(), 1);
      assert.equal(await controls.getByRole('button', { name: '기본 안내로 전환', exact: true }).count(), 1);
      assert.equal(await controls.getByRole('button', { name: '화면 가리기', exact: true }).count(), 1);
      const quiz = await pick(page, QUIZ);
      const replace = quiz.getByRole('button', { name: putUp(QUIZ, true), exact: true });
      assert.equal(await replace.count(), 1, '다른 것이 나가는 중이면 교체');
      assert.equal(await quiz.getByRole('button', { name: '프로그램 종료', exact: true }).count(), 1, '진행 중이면 종료가 같은 줄에 있다');
      // E layout, in this order down the board: 현재 송출 줄, 미리보기, 조작 줄, 대형 화면 조작 묶음; the preview is centred on the board.
      await toTop(page);
      const y = async (locator) => (await locator.boundingBox()).y;
      const status = board(page).locator('#program-screen-status');
      const preview = board(page).locator('iframe[title="대형 화면 미리보기"]');
      const [statusY, previewY, replaceY, controlsY] = [await y(status), await y(preview), await y(replace), await y(board(page).getByRole('group', { name: '대형 화면 조작', exact: true }))];
      assert.ok(statusY < previewY && previewY < replaceY && replaceY < controlsY, `배치 순서 ${[statusY, previewY, replaceY, controlsY]}`);
      const frame = await preview.boundingBox();
      const stageBox = await status.locator('xpath=../..').boundingBox();
      assert.ok(Math.abs((frame.x + frame.width / 2) - (stageBox.x + stageBox.width / 2)) <= 2, '미리보기는 작업판 가운데에 있다');
      // 1440x900: the primary and the end button are on the first screen; touch targets are 44px.
      for (const button of [replace, quiz.getByRole('button', { name: '프로그램 종료', exact: true }), controls.getByRole('button', { name: '화면 가리기', exact: true })]) {
        const box = await button.boundingBox();
        assert.ok(box.height >= 43.5 && box.width >= 43.5, `터치 대상 ${box.width}x${box.height}`);
      }
      const replaceBox = await replace.boundingBox();
      assert.ok(replaceBox.y >= 0 && replaceBox.y + replaceBox.height <= 900, `1440x900 첫 화면 안에 주 버튼이 있다 (${replaceBox.y + replaceBox.height})`);
      await preview.contentFrame().locator('.display-poll').waitFor();
      await page.screenshot({ path: path.join(out, 'programs-replace-1440.png') });
      // 열려 있지 않은 Q&A(승인된 질문 없음)와 결과 없는 추첨에는 올리기 버튼이 없다.
      assert.equal(await (await pick(page, '세션 1 · Q&A')).getByRole('button', { name: PUT_UP }).count(), 0);
      assert.equal(await (await pick(page, '럭키 드로우')).getByRole('button', { name: PUT_UP }).count(), 0);
    });

    await step('퀴즈를 확인 뒤 교체하면 같은 display.set이 저장되고 /screen이 그 퀴즈를 보여 준다', async () => {
      const quiz = await pick(page, QUIZ);
      await quiz.getByRole('button', { name: putUp(QUIZ, true), exact: true }).click();
      assert.equal((await readWorkspace(f)).display.type, 'poll', '확인 전에는 아무것도 보내지 않는다');
      const confirmText = await page.getByRole('dialog', { name: '대형 화면 확인', exact: true }).innerText();
      assert.ok(confirmText.includes(`‘${QUIZ}’ 화면으로 바꿀까요?`) && confirmText.includes('지금 대형 화면: 투표 · 가장 기대되는 세션은?'), `확인 창이 올릴 것과 지금 화면을 함께 적는다: ${confirmText}`);
      await confirmScreen(page);
      await notice(page, '‘오프닝 OX 퀴즈’을(를) 대형 화면에 띄웠습니다.');
      const display = (await readWorkspace(f)).display;
      assert.equal(display.type, 'quiz');
      assert.equal(display.moduleId, seed.quiz.id);
      await board(page).locator('#program-screen-status').getByText(/퀴즈 문제 · 오프닝 OX 퀴즈/).waitFor();
      assert.equal(await quiz.getByRole('button', { name: PUT_UP }).count(), 0, '나가는 행에는 띄우기가 없다');
      assert.match(await listButton(page, QUIZ).innerText(), /화면 표시 중/);
      assert.equal(await (await pick(page, POLL)).getByRole('button', { name: putUp(POLL, true), exact: true }).count(), 1, '이전에 나가던 프로그램은 다시 띄울 수 있다');
      await tv.page.getByText('오프닝 OX 퀴즈').first().waitFor({ timeout: 30000 });
      await tv.page.screenshot({ path: path.join(out, 'screen-quiz.png') });
    });

    await step('투표로 교체하면 /screen이 투표로 바뀐다', async () => {
      const poll = await pick(page, POLL);
      await poll.getByRole('button', { name: putUp(POLL, true), exact: true }).click();
      await confirmScreen(page);
      await notice(page, '‘가장 기대되는 세션은?’을(를) 대형 화면에 띄웠습니다.');
      assert.deepEqual({ type: (await readWorkspace(f)).display.type, id: (await readWorkspace(f)).display.moduleId }, { type: 'poll', id: seed.poll.id });
      await tv.page.getByText('가장 기대되는 세션은?').first().waitFor({ timeout: 30000 });
      await tv.page.screenshot({ path: path.join(out, 'screen-poll.png') });
    });

    await step('기본 안내로 전환은 기본 안내(idle)로 돌리고 /screen이 투표를 내린다', async () => {
      await board(page).getByRole('button', { name: '기본 안내로 전환', exact: true }).click();
      assert.equal((await readWorkspace(f)).display.type, 'poll', '확인 전에는 내리지 않는다');
      await confirmScreen(page);
      await notice(page, '대형 화면을 기본 안내로 전환했습니다.');
      assert.equal((await readWorkspace(f)).display.type, 'idle');
      await board(page).locator('#program-screen-status', { hasText: /^현재 송출\s*·\s*기본 안내$/ }).waitFor();
      assert.equal(await board(page).getByRole('button', { name: '기본 안내로 전환', exact: true }).count(), 0, '이미 기본 안내면 전환 버튼이 없다');
      // A guide frame can mention the same title in its schedule; wait for the actual guide or idle layout instead.
      await tv.page.locator('.display-board.display-idle, .display-board .display-frame').first().waitFor({ timeout: 30000 });
      await tv.page.screenshot({ path: path.join(out, 'screen-idle.png') });
    });

    await step('그사이 다른 곳에서 화면이 바뀌었으면 아무것도 보내지 않고 알린다, 끝난 뒤에는 초점이 상태 줄에 있다', async () => {
      const CONFLICT = '대형 화면이 그사이 바뀌었습니다';
      const conflict = page.getByText(CONFLICT);
      const askScreen = async (button) => {
        await button.click();
        // The dialog records the screen as it was when it opened; only a change after that is the "그사이" case.
        await page.getByRole('dialog', { name: '대형 화면 확인', exact: true }).waitFor();
      };
      assert.equal(await conflict.count(), 0, '앞 단계의 안내가 남아 있지 않다');
      const poll = await pick(page, POLL);
      await askScreen(poll.getByRole('button', { name: putUp(POLL, false), exact: true }));
      assert.equal((await readWorkspace(f)).display.type, 'idle', '확인 창이 뜬 뒤에 읽은 화면은 아직 기본 안내다');
      // Another window puts the quiz on while this dialog (read while the screen was idle) is open.
      await call('display.set', { type: 'quiz', moduleId: seed.quiz.id });
      await confirmScreen(page);
      await conflict.first().waitFor();
      assert.equal(await conflict.count(), 1, '새 안내는 하나다');
      assert.equal(await page.getByText(`‘${POLL}’을(를) 대형 화면에 띄웠습니다.`).count(), 0, '성공 안내는 나오지 않는다');
      const afterFirst = await readWorkspace(f);
      assert.equal(afterFirst.display.type, 'quiz', '보내지 않았으니 다른 창에서 띄운 퀴즈가 그대로다');
      assert.equal(afterFirst.display.moduleId, seed.quiz.id);
      await board(page).locator('#program-screen-status').getByText(/퀴즈 문제 · 오프닝 OX 퀴즈/).waitFor();
      // A real change clears the old notice (it is not a leftover): the take-down below starts from a clean line.
      await board(page).getByRole('button', { name: '기본 안내로 전환', exact: true }).click();
      await confirmScreen(page);
      await notice(page, '대형 화면을 기본 안내로 전환했습니다.');
      assert.equal(await conflict.count(), 0, '성공한 변경이 이전 충돌 안내를 지운다');
      assert.equal((await readWorkspace(f)).display.type, 'idle');
      await board(page).locator('#program-screen-status').getByText(/기본 안내$/).waitFor();
      // The take-down asks the same: the screen is taken off in another window after the dialog read the poll.
      await (await pick(page, POLL)).getByRole('button', { name: putUp(POLL, false), exact: true }).click();
      await confirmScreen(page);
      await notice(page, `‘${POLL}’을(를) 대형 화면에 띄웠습니다.`);
      assert.equal((await readWorkspace(f)).display.type, 'poll');
      await askScreen(board(page).getByRole('button', { name: '기본 안내로 전환', exact: true }));
      assert.equal((await readWorkspace(f)).display.type, 'poll', '확인 창이 뜬 뒤에 읽은 화면은 아직 투표다');
      await call('display.set', { type: 'idle' });
      await confirmScreen(page);
      await conflict.first().waitFor();
      assert.equal(await conflict.count(), 1, '내리기 충돌 안내도 하나다');
      assert.equal((await readWorkspace(f)).display.type, 'idle', '이미 내려간 화면에 다시 보내지 않았다');
      await board(page).locator('#program-screen-status').getByText(/기본 안내$/).waitFor();
      assert.equal(await board(page).getByRole('button', { name: '기본 안내로 전환', exact: true }).count(), 0, '표시가 최신 상태로 갱신됐다');
      // A fresh press sees the screen as it is now and puts the poll on; its pressed button is gone, focus is on the status line.
      await pick(page, POLL);
      await row(page, POLL).getByRole('button', { name: putUp(POLL, false), exact: true }).click();
      await confirmScreen(page);
      await notice(page, `‘${POLL}’을(를) 대형 화면에 띄웠습니다.`);
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'program-screen-status');
      await board(page).getByRole('button', { name: '기본 안내로 전환', exact: true }).click();
      await confirmScreen(page);
      await notice(page, '대형 화면을 기본 안내로 전환했습니다.');
      assert.equal((await readWorkspace(f)).display.type, 'idle');
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'program-screen-status');
    });

    await step('무대 추첨은 결과가 생기면 자기 결과를 띄운다 (draw|module|drawId)', async () => {
      const program = (await readWorkspace(f)).drawPrograms.find((item) => item.id === seed.program.id);
      await call('draw.program.run', { id: program.id, count: 1, expectedRevision: program.revision });
      await page.reload();
      const stage = await pick(page, '현장 경품 추첨');
      assert.equal(await stage.getByRole('link', { name: '무대에서 추첨 실행', exact: true }).count(), 1, '당일 무대 열기 대신 진행자의 말(열린 행 맨 위 버튼 하나)');
      assert.equal(await page.getByText('당일 무대 열기').count(), 0);
      await stage.getByRole('button', { name: putUp('현장 경품 추첨', false), exact: true }).click();
      await confirmScreen(page);
      await notice(page, '‘현장 경품 추첨’을(를) 대형 화면에 띄웠습니다.');
      const display = (await readWorkspace(f)).display;
      assert.equal(display.type, 'draw');
      assert.equal(display.moduleId, seed.draw.id);
      assert.ok(display.drawId, '같은 본문: 결과 id까지 보낸다');
      await board(page).locator('#program-screen-status').getByText(/추첨/).first().waitFor(); // the page has re-read the screen
      assert.equal(await stage.getByRole('button', { name: PUT_UP }).count(), 0, '나가는 무대 행에는 띄우기·교체가 없다');
      assert.equal(await board(page).getByRole('button', { name: '기본 안내로 전환', exact: true }).count(), 1, '내리는 길은 대형 화면 조작의 기본 안내로 전환 하나다');
      await tv.page.waitForFunction(() => /추첨|당첨/.test(document.body.innerText), null, { timeout: 30000 });
      await tv.page.screenshot({ path: path.join(out, 'screen-draw.png') });
      await board(page).getByRole('button', { name: '기본 안내로 전환', exact: true }).click();
      await confirmScreen(page);
      await notice(page, '대형 화면을 기본 안내로 전환했습니다.');
      assert.equal((await readWorkspace(f)).display.type, 'idle');
    });

    await step('읽기 전용 운영자에게는 화면 조작 버튼과 묶음이 없고 상태 줄과 링크만 있다', async () => {
      const { helpers, harness } = f;
      const readerId = `audit-reader-${f.suffix}`.toLowerCase();
      await helpers.insertAccount(harness.database, { orgId: helpers.LEGACY_ORG, id: readerId, role: 'MANAGER', name: '읽기 운영자', email: `${readerId}@example.test` });
      await helpers.insertMembership(harness.database, readerId, f.eventId, []);
      const cookie = await helpers.sessionCookie(harness, readerId);
      const { page: reader, context } = await open({ name: 'etko_session', value: decodeURIComponent(cookie.slice('etko_session='.length)), httpOnly: true, sameSite: 'Lax', url: f.baseUrl });
      await reader.goto(`${base}/programs?program=${encodeURIComponent(seed.quiz.id)}`);
      await reader.getByRole('heading', { name: QUIZ, exact: true }).waitFor();
      await board(reader).locator('#program-screen-status').waitFor();
      assert.equal(await reader.getByRole('button', { name: SCREEN_BUTTONS }).count(), 0);
      assert.equal(await reader.getByRole('group', { name: '대형 화면 조작', exact: true }).count(), 0, '쓸 수 없으면 빈 묶음도 없다');
      // Scoped to the board: the rail's foot has its own 대형 화면 열기 link (V3.3 V13).
      assert.equal(await board(reader).getByRole('link', { name: /대형 화면 열기/ }).count(), 1);
      await reader.screenshot({ path: path.join(out, 'programs-readonly.png'), fullPage: true });
      await context.close();
    });

    await step('대형 화면 기능이 꺼져 있으면 버튼 대신 행사 설정 안내', async () => {
      await call('event.features', { features: ['venue', 'poll', 'quiz', 'qa', 'survey', 'draw', 'reward'] });
      await page.goto(`${base}/programs?program=${encodeURIComponent(seed.quiz.id)}`);
      await page.getByRole('heading', { name: QUIZ, exact: true }).waitFor();
      const off = page.locator('[data-screen-line="off"]');
      assert.match(await off.innerText(), /대형 화면 꺼짐/);
      assert.match(await off.getByRole('link', { name: '행사 설정에서 켜기' }).getAttribute('href'), /\/settings#settings-features$/);
      assert.equal(await page.locator('#program-screen-status').count(), 0, '꺼져 있으면 현재 송출 줄이 없다');
      assert.equal(await page.getByRole('button', { name: SCREEN_BUTTONS }).count(), 0);
      assert.equal(await page.getByRole('group', { name: '대형 화면 조작', exact: true }).count(), 0);
      await call('event.features', { features: ['venue', 'poll', 'quiz', 'qa', 'survey', 'draw', 'reward', 'screen'] });
    });

    await step('390px 휴대폰에서 가로 넘침 없이 같은 버튼, 주 버튼은 첫 화면 안', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      // A fresh address: no ?program=, so the phone opens on the list and one tap opens the program's own view.
      await page.goto(`${base}/programs`);
      await listButton(page, QUIZ).click();
      const primary = page.getByRole('button', { name: putUp(QUIZ, false), exact: true });
      await primary.waitFor();
      await toTop(page);
      const mobileOverflow = await overflow(page);
      if (mobileOverflow > 1) {
        const wide = await page.evaluate(() => [...document.querySelectorAll('body *')].flatMap((el) => {
          const box = el.getBoundingClientRect();
          return box.width && box.right > window.innerWidth + 1 ? [{ tag: el.tagName, class: el.getAttribute('class') || '', right: Math.round(box.right) }] : [];
        }).sort((a, b) => b.right - a.right).slice(0, 8));
        assert.fail(`390px 가로 넘침 ${mobileOverflow}: ${JSON.stringify(wide)}`);
      }
      const box = await primary.boundingBox();
      assert.ok(box.height >= 43.5, `390px 주 버튼 높이 ${box.height}`);
      assert.ok(box.y >= 0 && box.y + box.height <= 844, `390x844 첫 화면 안에 주 버튼이 있다 (${box.y + box.height})`);
      for (const name of ['화면 가리기', '프로그램 종료']) {
        const small = await page.getByRole('button', { name, exact: true }).boundingBox();
        assert.ok(small.height >= 43.5, `390px ${name} 높이 ${small.height}`);
      }
      await page.frameLocator('iframe[title="대형 화면 미리보기"]').locator('.display-board').waitFor();
      await page.screenshot({ path: path.join(out, 'programs-390.png') });
      await page.setViewportSize({ width: 1024, height: 800 });
      await page.goto(`${base}/programs`);
      await (await pick(page, QUIZ)).getByRole('button', { name: putUp(QUIZ, false), exact: true }).waitFor();
      assert.ok((await overflow(page)) <= 1, `1024px 가로 넘침 ${await overflow(page)}`);
      await page.frameLocator('iframe[title="대형 화면 미리보기"]').locator('.display-board').waitFor();
      await page.screenshot({ path: path.join(out, 'programs-1024.png') });
    });

    await step('폰에서 송출 완료 배너가 있어도 교체 버튼이 보이고 320px에서도 잘리지 않는다', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${base}/programs?program=${encodeURIComponent(seed.quiz.id)}`);
      await page.getByRole('button', { name: putUp(QUIZ, false), exact: true }).click();
      await confirmScreen(page);
      await notice(page, `‘${QUIZ}’을(를) 대형 화면에 띄웠습니다.`);
      await page.getByRole('button', { name: /프로그램 목록/ }).click();
      await listButton(page, POLL).click();
      const replace = page.getByRole('button', { name: putUp(POLL, true), exact: true });
      await replace.waitFor();
      await notice(page, `‘${QUIZ}’을(를) 대형 화면에 띄웠습니다.`);
      await page.frameLocator('iframe[title="대형 화면 미리보기"]').getByRole('heading', { name: QUIZ, exact: true }).waitFor();
      await toTop(page);
      const box = await replace.boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= 844, `배너 포함 390×844 교체 버튼 아래 ${box.y + box.height}`);
      await page.screenshot({ path: path.join(out, 'programs-banner-390.png') });
      await page.setViewportSize({ width: 320, height: 700 });
      await toTop(page);
      await page.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      const narrow = await replace.boundingBox();
      assert.ok(narrow.x >= 0 && narrow.x + narrow.width <= 321 && narrow.height >= 43.5, `320px 교체 버튼 ${JSON.stringify(narrow)}`);
      console.log(`Viewport evidence: 390×844 primary bottom=${Math.round(box.y + box.height)}px; 320px overflow=${await overflow(page)}px`);
    });

    assert.deepEqual(errors, [], `페이지 오류: ${errors.join('; ')}`);
    console.log(`web-programs-screen-audit: ${checks.length} checks passed; captures in ${out}`);
  } catch (error) {
    if (lastPage) await lastPage.screenshot({ path: path.join(out || process.cwd(), 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (f) await f.close().catch(() => {});
  }
}

if (require.main === module) main().catch((error) => { console.error(error); process.exit(1); });
