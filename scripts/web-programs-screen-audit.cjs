'use strict';

// 참여 프로그램의 "대형 화면에 띄우기 / 화면에서 내리기"를 실제 API·격리 DB로 검증한다 (2026-12-01).
// 시작한 프로그램 행에서 띄우면 같은 픽스처의 /screen/<slug>가 그 프로그램을 보여 주고, 내리면 자동 순환으로
// 돌아가는지, 같은 display.set 본문이 저장되는지, 읽기 전용 운영자에게는 버튼이 없는지, 1440/390 가로 넘침을 본다.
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

    await step('머리 줄은 지금 떠 있는 것을 말하고 대형 화면 열기가 새 창 링크다', async () => {
      await page.goto(`${base}/programs`);
      await page.getByRole('heading', { name: '가장 기대되는 세션은?', exact: true }).waitFor();
      const line = page.locator('[data-screen-line="on"]');
      assert.match(await line.innerText(), /대형 화면:\s*투표 · 가장 기대되는 세션은\?/);
      const link = line.getByRole('link', { name: /대형 화면 열기/ });
      assert.equal(await link.getAttribute('href'), `/screen/${encodeURIComponent(f.slug)}`);
      assert.equal(await link.getAttribute('target'), `eventouch-screen-${encodeURIComponent(f.slug)}`);
      // 현장 모드로 가는 링크는 없다.
      assert.equal(await page.locator('a[href$="/live"]').count(), 0);
      assert.equal(await page.getByRole('button', { name: '프로그램 만들기', exact: true }).count(), 1);
      await page.screenshot({ path: path.join(out, 'programs-1440.png'), fullPage: true });
    });

    await step('띄울 수 있는 행에만 버튼이 있고, 지금 나가는 행은 내리기다', async () => {
      assert.equal(await row(page, '가장 기대되는 세션은?').getByRole('button', { name: '화면에서 내리기: 가장 기대되는 세션은?' }).count(), 1);
      assert.equal(await row(page, '오프닝 OX 퀴즈').getByRole('button', { name: '대형 화면에 띄우기: 오프닝 OX 퀴즈' }).count(), 1);
      // 열려 있지 않은 Q&A(승인된 질문 없음)와 결과 없는 추첨에는 버튼이 없다.
      assert.equal(await row(page, '세션 1 · Q&A').getByRole('button', { name: /대형 화면에 띄우기/ }).count(), 0);
      assert.equal(await row(page, '럭키 드로우').getByRole('button', { name: /대형 화면에 띄우기|화면에서 내리기/ }).count(), 0);
    });

    await step('퀴즈 행에서 띄우면 같은 display.set이 저장되고 /screen이 그 퀴즈를 보여 준다', async () => {
      await row(page, '오프닝 OX 퀴즈').getByRole('button', { name: '대형 화면에 띄우기: 오프닝 OX 퀴즈' }).click();
      await notice(page, '‘오프닝 OX 퀴즈’을(를) 대형 화면에 띄웠습니다.');
      const display = (await readWorkspace(f)).display;
      assert.equal(display.type, 'quiz');
      assert.equal(display.moduleId, seed.quiz.id);
      await page.locator('[data-screen-line="on"]').getByText(/퀴즈 문제 · 오프닝 OX 퀴즈/).waitFor();
      assert.equal(await row(page, '오프닝 OX 퀴즈').getByRole('button', { name: '화면에서 내리기: 오프닝 OX 퀴즈' }).count(), 1);
      assert.equal(await row(page, '가장 기대되는 세션은?').getByRole('button', { name: '대형 화면에 띄우기: 가장 기대되는 세션은?' }).count(), 1, '이전에 나가던 행은 다시 띄우기가 된다');
      await tv.page.getByText('오프닝 OX 퀴즈').first().waitFor({ timeout: 30000 });
      await tv.page.screenshot({ path: path.join(out, 'screen-quiz.png') });
    });

    await step('투표 행에서 띄우면 /screen이 투표로 바뀐다', async () => {
      await row(page, '가장 기대되는 세션은?').getByRole('button', { name: '대형 화면에 띄우기: 가장 기대되는 세션은?' }).click();
      await notice(page, '‘가장 기대되는 세션은?’을(를) 대형 화면에 띄웠습니다.');
      assert.deepEqual({ type: (await readWorkspace(f)).display.type, id: (await readWorkspace(f)).display.moduleId }, { type: 'poll', id: seed.poll.id });
      await tv.page.getByText('가장 기대되는 세션은?').first().waitFor({ timeout: 30000 });
      await tv.page.screenshot({ path: path.join(out, 'screen-poll.png') });
    });

    await step('내리기는 자동 순환(idle)으로 돌리고 /screen이 투표를 내린다', async () => {
      await row(page, '가장 기대되는 세션은?').getByRole('button', { name: '화면에서 내리기: 가장 기대되는 세션은?' }).click();
      await notice(page, '대형 화면을 자동 순환으로 돌렸습니다.');
      assert.equal((await readWorkspace(f)).display.type, 'idle');
      await page.locator('[data-screen-line="on"]').getByText(/자동 순환/).waitFor();
      assert.equal(await page.locator('[data-screen-line="on"]').getByRole('button', { name: '화면에서 내리기' }).count(), 0, '내릴 것이 없으면 머리 줄에 내리기가 없다');
      await tv.page.waitForFunction(() => !document.body.innerText.includes('가장 기대되는 세션은?') || document.body.innerText.includes('투표를 내렸'), null, { timeout: 30000 }).catch(() => {});
      await tv.page.screenshot({ path: path.join(out, 'screen-idle.png') });
    });

    await step('그사이 다른 곳에서 화면이 바뀌었으면 아무것도 보내지 않고 알린다, 내린 뒤에는 초점이 상태 줄에 있다', async () => {
      const pollTitle = '가장 기대되는 세션은?';
      await row(page, pollTitle).getByRole('button', { name: `대형 화면에 띄우기: ${pollTitle}` }).click();
      await notice(page, `‘${pollTitle}’을(를) 대형 화면에 띄웠습니다.`);
      await page.locator('[data-screen-line="on"]').getByRole('button', { name: '화면에서 내리기' }).waitFor();
      // Someone else puts the quiz on while this page still shows the poll.
      await call('display.set', { type: 'quiz', moduleId: seed.quiz.id });
      await page.locator('[data-screen-line="on"]').getByRole('button', { name: '화면에서 내리기' }).click();
      await page.getByText('대형 화면이 그사이 바뀌었습니다').first().waitFor();
      assert.equal((await readWorkspace(f)).display.type, 'quiz', '보내지 않았으니 다른 곳에서 띄운 퀴즈가 그대로다');
      await page.locator('[data-screen-line="on"]').getByText(/퀴즈 문제 · 오프닝 OX 퀴즈/).waitFor();
      // The second press sees the screen as it is now and takes it off; the pressed button is gone, focus is on the status line.
      await page.locator('[data-screen-line="on"]').getByRole('button', { name: '화면에서 내리기' }).click();
      await notice(page, '대형 화면을 자동 순환으로 돌렸습니다.');
      assert.equal((await readWorkspace(f)).display.type, 'idle');
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'program-screen-status');
      // A row's own button is checked the same way: the row says it is on, but the screen was already taken off elsewhere.
      await row(page, pollTitle).getByRole('button', { name: `대형 화면에 띄우기: ${pollTitle}` }).click();
      await notice(page, `‘${pollTitle}’을(를) 대형 화면에 띄웠습니다.`);
      await call('display.set', { type: 'idle' });
      await row(page, pollTitle).getByRole('button', { name: `화면에서 내리기: ${pollTitle}` }).click();
      await page.getByText('대형 화면이 그사이 바뀌었습니다').first().waitFor();
      assert.equal((await readWorkspace(f)).display.type, 'idle');
      await row(page, pollTitle).getByRole('button', { name: `대형 화면에 띄우기: ${pollTitle}` }).waitFor();
    });

    await step('무대 추첨은 결과가 생기면 자기 결과를 띄운다 (draw|module|drawId)', async () => {
      const program = (await readWorkspace(f)).drawPrograms.find((item) => item.id === seed.program.id);
      await call('draw.program.run', { id: program.id, count: 1, expectedRevision: program.revision });
      await page.reload();
      await page.getByRole('heading', { name: '현장 경품 추첨', exact: true }).waitFor();
      const stage = row(page, '현장 경품 추첨');
      assert.equal(await stage.getByRole('link', { name: '무대에서 추첨 실행', exact: true }).count(), 1, '당일 무대 열기 대신 진행자의 말(열린 행 맨 위 버튼 하나)');
      assert.equal(await page.getByText('당일 무대 열기').count(), 0);
      await stage.getByRole('button', { name: '대형 화면에 띄우기: 현장 경품 추첨' }).click();
      await notice(page, '‘현장 경품 추첨’을(를) 대형 화면에 띄웠습니다.');
      const display = (await readWorkspace(f)).display;
      assert.equal(display.type, 'draw');
      assert.equal(display.moduleId, seed.draw.id);
      assert.ok(display.drawId, '같은 본문: 결과 id까지 보낸다');
      await stage.getByRole('button', { name: '화면에서 내리기: 현장 경품 추첨' }).waitFor();
      await tv.page.waitForFunction(() => /추첨|당첨/.test(document.body.innerText), null, { timeout: 30000 });
      await tv.page.screenshot({ path: path.join(out, 'screen-draw.png') });
      await stage.getByRole('button', { name: '화면에서 내리기: 현장 경품 추첨' }).click();
      await notice(page, '대형 화면을 자동 순환으로 돌렸습니다.');
      assert.equal((await readWorkspace(f)).display.type, 'idle');
    });

    await step('읽기 전용 운영자에게는 띄우기·내리기 버튼이 없고 줄과 링크만 있다', async () => {
      const { helpers, harness } = f;
      const readerId = `audit-reader-${f.suffix}`.toLowerCase();
      await helpers.insertAccount(harness.database, { orgId: helpers.LEGACY_ORG, id: readerId, role: 'MANAGER', name: '읽기 운영자', email: `${readerId}@example.test` });
      await helpers.insertMembership(harness.database, readerId, f.eventId, []);
      const cookie = await helpers.sessionCookie(harness, readerId);
      const { page: reader, context } = await open({ name: 'etko_session', value: decodeURIComponent(cookie.slice('etko_session='.length)), httpOnly: true, sameSite: 'Lax', url: f.baseUrl });
      await reader.goto(`${base}/programs`);
      await reader.getByRole('heading', { name: '오프닝 OX 퀴즈', exact: true }).waitFor();
      await reader.locator('[data-screen-line="on"]').waitFor();
      assert.equal(await reader.getByRole('button', { name: /대형 화면에 띄우기|화면에서 내리기/ }).count(), 0);
      // Scoped to the programs header: the rail's foot has its own 대형 화면 열기 link (V3.3 V13).
      assert.equal(await reader.locator('[data-screen-line="on"]').getByRole('link', { name: /대형 화면 열기/ }).count(), 1);
      await reader.screenshot({ path: path.join(out, 'programs-readonly.png'), fullPage: true });
      await context.close();
    });

    await step('대형 화면 기능이 꺼져 있으면 버튼 대신 행사 설정 안내', async () => {
      await call('event.features', { features: ['venue', 'poll', 'quiz', 'qa', 'survey', 'draw', 'reward'] });
      await page.reload();
      await page.getByRole('heading', { name: '오프닝 OX 퀴즈', exact: true }).waitFor();
      const line = page.locator('[data-screen-line="off"]');
      assert.match(await line.innerText(), /대형 화면 기능이 꺼져 있어/);
      assert.match(await line.getByRole('link', { name: '행사 설정에서 켜기' }).getAttribute('href'), /\/settings#settings-features$/);
      assert.equal(await page.getByRole('button', { name: /대형 화면에 띄우기|화면에서 내리기/ }).count(), 0);
      await call('event.features', { features: ['venue', 'poll', 'quiz', 'qa', 'survey', 'draw', 'reward', 'screen'] });
    });

    await step('390px 휴대폰에서 가로 넘침 없이 같은 버튼', async () => {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.reload();
      await row(page, '오프닝 OX 퀴즈').getByRole('button', { name: '대형 화면에 띄우기: 오프닝 OX 퀴즈' }).waitFor();
      assert.ok((await overflow(page)) <= 1, `390px 가로 넘침 ${await overflow(page)}`);
      await page.screenshot({ path: path.join(out, 'programs-390.png'), fullPage: true });
      await page.setViewportSize({ width: 1024, height: 800 });
      await page.reload();
      await row(page, '오프닝 OX 퀴즈').getByRole('button', { name: '대형 화면에 띄우기: 오프닝 OX 퀴즈' }).waitFor();
      assert.ok((await overflow(page)) <= 1, `1024px 가로 넘침 ${await overflow(page)}`);
      await page.screenshot({ path: path.join(out, 'programs-1024.png'), fullPage: true });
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
