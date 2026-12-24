'use strict';

// 독립 스크린 콘솔 감사 (2026-12-16, 현장 장비 기획서 v1.0 6.1~6.3·9.1). 실제 API·격리 DB·실제 Next 콘솔을 1440과 390에서 몬다.
//
// 흐름: 「대형 화면」 창 → 독립 스크린 칸 → 스크린 3대 추가(발급 창마다 주소 한 번) → 별도 컨텍스트로 주소를 열어 연결됨
// → 이름 변경 → 화면 내용(하나, 선택 2대, 전체; 확인이 대상을 모두 말함; 그사이 바뀐 대상은 바뀌어 건너뜀)
// → 재발급(옛 주소 404, 새 주소 200) → 접근 해제 → 삭제 → 공개 정보(확인 체크 필요) → settings 없는 매니저는 공개 정보를 못 바꿈
// → STAFF는 관리 컨트롤이 없음. 상태마다 스크린샷, 가로 넘침·터치 대상 44px·한글 세로 쪼개짐 점검.
// 추가 점검(리뷰 반영): 1440에서는 레일의 「대형 화면」 단추를 실제로 눌러 열고, 추첨 준비 장면은 실제 draw.program.run 뒤에 결과로 바뀌며,
// 불확실한 응답(503)은 한 번만 알리고 잠그며 처리 결과 확인으로 풀리고, 다른 운영자가 먼저 저장하면 입력하던 공개 정보·이름은 버려진다.
// settings만 있는 매니저는 공개 정보를 바꾸고, 40자 이름 스크린 20대는 390에서 넘치지 않으며, 창을 닫으면 10초 읽기가 멈춘다.
//
// 통합 트리(슬라이스 A+B+C): 스크린은 운영자 세션이 없는 별도 브라우저 컨텍스트에서 발급된 실제 주소(/display/<token>)로 연다.
// 연결됨은 그 페이지의 SSE·alive가 남기는 기록으로, 닫으면 끊김으로 간다(1440에서는 실제 만료를 기다리고, 390에서는 DB 시각만 앞당긴다).
// 콘솔에서 내용을 바꾸면 열려 있는 스크린 페이지가 바뀌고, 재발급·삭제하면 해제 안내로 바뀐다. 콘솔과 스크린을 나란히 담은 캡처를 남긴다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { seedLiveFixture, readWorkspace } = require('./web-live-mode-audit.cjs');

const TOKEN_URL = /\/display\/([A-Za-z0-9_-]{43})$/;

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, process.env.EVENTOUCH_CAPTURE_NAME || 'screens-console'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  let f, browser, lastPage;
  const errors = [], checks = [];
  const failures = [];
  const keepGoing = process.env.EVENTOUCH_AUDIT_KEEP_GOING === '1';
  const step = async (name, run) => {
    try { await run(); checks.push(name); console.log(`PASS: ${name}`); }
    catch (error) {
      if (!keepGoing) throw error;
      failures.push(`${name}: ${String(error.message).split('\n')[0]}`);
      console.log(`FAIL: ${name}\n  ${String(error.message).split('\n').slice(0, 24).join('\n  ')}`);
      if (lastPage) await lastPage.screenshot({ path: path.join(out, `fail-${failures.length}.png`) }).catch(() => {});
    }
  };
  try {
    f = await startAuditFixture();
    await seedLiveFixture(f);
    const { requestJson, insertAccount, insertMembership, sessionCookie, LEGACY_ORG } = f.helpers;
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    const call = async (command, payload, cookie = f.manager.cookie) => requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      method: 'POST', cookie, body: { commandId: crypto.randomUUID(), command, payload },
    });
    const listScreens = async (cookie = f.manager.cookie) => requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/screens`, { method: 'GET', cookie });
    const publicRead = (token) => requestJson(f.harness.baseUrl, `/api/public/screens/${token}`, { method: 'GET' });

    // 권한이 다른 계정: programs만(공개 정보 불가), settings만 있는 계정은 쓰지 않고, 화면 권한이 전혀 없는 매니저.
    const makeManager = async (id, write) => {
      await insertAccount(f.harness.database, { orgId: LEGACY_ORG, id, role: 'MANAGER', name: `감사 ${id}`, email: `${id}@example.test` });
      await insertMembership(f.harness.database, id, f.eventId, write);
      return sessionCookie(f.harness, id);
    };
    const suffix = f.suffix;
    const programsOnly = await makeManager(`audit-programs-${suffix}`.toLowerCase(), ['programs']);
    const noPrograms = await makeManager(`audit-nopro-${suffix}`.toLowerCase(), ['participants']);
    const settingsOnly = await makeManager(`audit-settings-${suffix}`.toLowerCase(), ['settings']);
    const cookieOf = (cookie) => ({ name: 'etko_session', value: decodeURIComponent(cookie.slice('etko_session='.length)), httpOnly: true, sameSite: 'Lax', url: f.baseUrl });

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
    const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });
    const pageOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const drawerOf = (page) => page.getByRole('dialog', { name: '대형 화면', exact: true });
    // viaBar: 「전체 이벤트 목록」 위의 「송출 설정」을 눌러 연다(2026-12-24: 메뉴 하단 「대형 화면」 단추는 없앴다). 그 밖의 화면에서는 같은 이벤트를 보낸다.
    const openDrawer = async (page, { viaBar = false, load = true } = {}) => {
      if (load) {
        await page.goto(viaBar ? `${base}/programs` : `${base}`);
        await page.locator('main, [data-console-page]').first().waitFor();
      }
      const dialog = drawerOf(page);
      const bar = page.getByRole('button', { name: '송출 설정', exact: true });
      for (let attempt = 0; attempt < 40 && !(await dialog.count()); attempt += 1) {
        if (viaBar && await bar.first().isEnabled({ timeout: 1000 }).catch(() => false)) await bar.first().click().catch(() => {});
        else await page.evaluate((eventId) => window.dispatchEvent(new CustomEvent('eventouch:open-screen-control', { detail: { eventId } })), f.eventId);
        await page.waitForTimeout(500);
      }
      await dialog.waitFor();
    };
    const toScreensTab = async (page) => {
      const drawer = drawerOf(page);
      await drawer.getByRole('radio', { name: /^독립 스크린/ }).click();
      await drawer.getByRole('heading', { name: /^독립 스크린 \d+대/ }).waitFor();
      return drawer;
    };
    const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rowOf = (drawer, name) => drawer.locator('li[data-screen-id]').filter({ has: drawer.page().locator('[data-screen-name]', { hasText: new RegExp(`^${escape(name)}$`) }) });
    const contentOf = (row) => row.locator('[data-screen-content]');
    // 공개 정보는 기본으로 접혀 있는 <details>다(요약줄: 공개 정보 · 현재: …). 잡을 때 펼쳐 둔다.
    const policyOf = (drawer) => drawer.locator('details[data-screens-policy]');
    const openPolicy = async (policy) => { if (!(await policy.evaluate((node) => node.open))) await policy.locator('summary').click(); return policy; };
    const status = (drawer, text) => drawer.locator('[role="status"], [role="alert"]').filter({ hasText: text }).first();
    // 터치 대상 44px, 가로 넘침, 한글이 글자 단위로 세로로 쪼개지지 않는지(줄 높이 대비 너무 높은 짧은 글).
    const layoutProblems = (drawer) => drawer.evaluate((root) => {
      const bad = [];
      const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !el.closest('.sr-only'); };
      for (const el of root.querySelectorAll('button, a[href], select, input:not([type=checkbox]):not([type=radio]):not([type=hidden])')) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.height < 43.5) bad.push(`target ${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      for (const el of root.querySelectorAll('input[type=checkbox], input[type=radio]')) {
        if (!visible(el)) continue;
        const r = (el.closest('label') || el).getBoundingClientRect();
        if (r.height < 43.5 || r.width < 43.5) bad.push(`check ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      for (const el of root.querySelectorAll('*')) {
        if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible' && el.clientWidth > 0 && !['svg', 'path', 'rect'].includes(el.tagName.toLowerCase())) {
          const sw = el.scrollWidth - el.clientWidth;
          if (sw > 1 && el.children.length === 0) bad.push(`overflow ${el.tagName} "${(el.textContent || '').trim().slice(0, 24)}" +${sw}`);
        }
      }
      // 짧은 한글 줄이 한 글자 폭 칸에서 세로로 쌓이면 (높이 / 줄 높이) 가 글자 수에 가까워진다.
      for (const el of root.querySelectorAll('span, p, strong, label, legend, h3, h4, li')) {
        if (el.children.length) continue;
        const text = (el.textContent || '').trim();
        if (text.length < 3 || !/[가-힣]/.test(text) || !visible(el)) continue;
        const style = getComputedStyle(el);
        const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
        const lines = el.getBoundingClientRect().height / line;
        if (lines > text.length / 2 + 0.5 && lines > 3) bad.push(`vertical "${text.slice(0, 20)}" ${lines.toFixed(1)} lines`);
      }
      return bad;
    });
    const assertLayout = async (page, drawer, label) => {
      assert.ok(await pageOverflow(page) <= 0, `${label}: page overflows by ${await pageOverflow(page)}`);
      const problems = await layoutProblems(drawer);
      assert.deepEqual(problems, [], `${label}: layout problems`);
    };
    const heading = (drawer, count, connected) => drawer.getByRole('heading', { name: connected === undefined ? new RegExp(`^독립 스크린 ${count}대 · 연결 \\d+대$`) : `독립 스크린 ${count}대 · 연결 ${connected}대` });
    const confirmOf = (drawer) => drawer.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
    // 삭제 확인은 인라인 줄이 아니라 모달 대화상자다(2026-12-17 소유자 결정, DC1).
    const deleteConfirmOf = (drawer) => drawer.getByRole('alertdialog', { name: '삭제 확인', exact: true });
    const issueDialog = (page) => page.getByRole('dialog', { name: /^스크린 주소/ });
    const pick = async (scope, label) => {
      const select = scope.locator('select').first();
      await select.selectOption({ label });
    };

    // 스크린 쪽: 쿠키·세션이 전혀 없는 별도 컨텍스트가 발급된 주소를 그대로 연다. Referer가 하나도 나가지 않는지도 모은다.
    const viewers = new Set();
    const openViewer = async (url, viewport = { width: 1280, height: 720 }) => {
      const context = await browser.newContext({ viewport, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
      const viewPage = await context.newPage();
      viewPage.setDefaultTimeout(20000);
      const referers = [];
      viewPage.on('pageerror', (error) => errors.push(`screen page: ${error.message}`));
      viewPage.on('request', (request) => { const referer = request.headers().referer; if (referer && !/\/_next\/static\//.test(new URL(referer).pathname)) referers.push(`${request.url()} <- ${referer}`); });
      const viewer = { context, page: viewPage, referers, closed: false };
      viewers.add(viewer);
      await viewPage.goto(url);
      return viewer;
    };
    const closeViewer = async (viewer) => {
      if (!viewer || viewer.closed) return;
      viewer.closed = true;
      viewers.delete(viewer);
      await viewer.context.close().catch(() => {});
    };
    // 콘솔과 스크린 페이지를 한 장에 나란히 담는다.
    const sideBySide = async (consolePage, screenPage, name) => {
      const [left, right] = await Promise.all([consolePage.screenshot(), screenPage.screenshot()]);
      const composer = await browser.newPage({ viewport: { width: 3200, height: 1100 } });
      try {
        await composer.setContent(`<body style="margin:0;background:#101216"><div id="row" style="display:inline-flex;gap:12px;align-items:flex-start;padding:12px"><img src="data:image/png;base64,${left.toString('base64')}"><img src="data:image/png;base64,${right.toString('base64')}"></div></body>`);
        await composer.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
        await composer.locator('#row').screenshot({ path: path.join(out, `${name}-pair.png`) });
      } finally { await composer.close(); }
    };
    const screenText = (viewer) => viewer.page.evaluate(() => document.body.innerText);
    const tokenHash = (url) => crypto.createHash('sha256').update(url.match(TOKEN_URL)[1]).digest('hex');

    // ── 운영자(전체 권한) 흐름: 1440, 390 순서로 같은 흐름을 한 번씩 ──
    const runFlow = async (tag, width, height) => {
      const { context, page } = await open({ ...cookieForContext(f, 'manager'), url: f.baseUrl }, { width, height });
      try {
        const tagName = (name) => `${name}${tag === '1440' ? '' : ' 모바일'}`;
        const names = { a: tagName('입구 A'), b: tagName('입구 B'), c: tagName('로비') };
        const displayBefore = JSON.stringify((await readWorkspace(f)).display);
        let viewerA = null, viewerB = null;

        await step(`[${tag}] 대형 화면 창에 두 칸이 있고 첫 칸은 따라가는 스크린 수 한 줄을 더한다`, async () => {
          await openDrawer(page, { viaBar: tag === '1440' });
          const drawer = drawerOf(page);
          assert.equal(await drawer.getByRole('radio').count(), 2);
          assert.ok(await drawer.getByRole('radio', { name: '행사 화면' }).isChecked());
          // 따라가는 스크린이 없으면 한 줄을 보이지 않는다(목록을 읽은 뒤에 확인한다).
          await drawer.getByRole('radio', { name: '독립 스크린 (0)' }).waitFor();
          assert.equal(await drawer.getByText(/이 화면을 따라가는 독립 스크린/).count(), 0, 'the following line is hidden while no screen follows');
          await drawer.getByText('투표 · 가장 기대되는 세션은?').first().waitFor();
          await drawer.getByRole('heading', { name: '지금 화면' }).waitFor();
          await shot(page, `01-event-tab-${tag}`);
        });

        await step(`[${tag}] 독립 스크린 칸: 비어 있을 때 주 버튼은 스크린 추가 하나뿐이다`, async () => {
          const drawer = await toScreensTab(page);
          await heading(drawer, 0, 0).waitFor();
          await drawer.getByText('아직 독립 스크린이 없습니다').waitFor();
          assert.equal(await drawer.locator('[data-product-variant="primary"]').count(), 1, 'one primary in the empty state');
          assert.equal(await drawer.getByRole('button', { name: '스크린 추가' }).count(), 1);
          assert.match(await drawer.innerText(), /TV마다 고유 주소로 여는 화면입니다/);
          await assertLayout(page, drawer, `[${tag}] empty`);
          await shot(page, `02-screens-empty-${tag}`);
        });

        const urls = {};
        await step(`[${tag}] 스크린 3대를 만들 때마다 발급 창이 주소를 한 번 보인다(QR은 참가자용이 아님을 말한다)`, async () => {
          const drawer = drawerOf(page);
          for (const key of ['a', 'b', 'c']) {
            await drawer.getByLabel('새 스크린 이름').fill(names[key]);
            await drawer.getByRole('button', { name: '스크린 추가' }).click();
            const dialog = issueDialog(page);
            await dialog.waitFor();
            const url = await dialog.locator('#screen-issue-url').inputValue();
            assert.match(url, TOKEN_URL, 'the address is /display/<43-character token>');
            assert.ok(url.startsWith(f.baseUrl), 'without a configured public address the console origin is used');
            urls[key] = url;
            const text = await dialog.innerText();
            assert.match(text, /스크린 접속 · 참가자용 아님/);
            assert.match(text, /이 주소는 지금만 보입니다\. 다시 받으려면 재발급하세요\(기존 주소는 해제\)/);
            assert.equal(await dialog.getByRole('button', { name: '주소 복사' }).count(), 1);
            const open = dialog.getByRole('link', { name: /새 창에서 열기/ });
            assert.equal(await open.getAttribute('href'), url);
            assert.equal(await open.getAttribute('target'), '_blank');
            assert.match(await open.getAttribute('rel'), /noopener/);
            assert.match(await open.getAttribute('rel'), /noreferrer/);
            assert.equal(await dialog.locator('figure svg').count(), 1, 'one QR');
            if (key === 'a') {
              await assertLayout(page, dialog, `[${tag}] issue dialog`);
              await shot(page, `03-issue-dialog-${tag}`);
            }
            if (key === 'c') {
              // 「새 창에서 열기」: 새 탭이 실제 /display 페이지를 열고, Referer를 보내지 않으며 opener도 없다.
              const sent = [];
              const onRequest = (request) => { if (/\/(display|api\/public\/screens)\//.test(new URL(request.url()).pathname) && request.headers().referer) sent.push(request.url()); };
              page.context().on('request', onRequest);
              try {
                const popupPromise = page.context().waitForEvent('page');
                await open.click();
                const popup = await popupPromise;
                await popup.waitForLoadState('domcontentloaded');
                await popup.locator('[data-scene="welcome"]').waitFor({ timeout: 30000 });
                assert.equal(new URL(popup.url()).pathname, new URL(url).pathname, 'the new tab is the issued /display address');
                assert.equal(await popup.evaluate(() => document.referrer), '', 'document.referrer is empty');
                assert.equal(await popup.evaluate(() => window.opener === null), true, 'no opener');
                assert.match(await popup.evaluate(() => document.body.innerText), /환영합니다/);
                await popup.waitForTimeout(1500);
                assert.deepEqual(sent, [], 'no request of the new tab carries a Referer');
                await popup.close();
              } finally { page.context().off('request', onRequest); }
              // 이 탭이 남긴 연결 기록은 시계만 앞당겨 지우고(끊김), 아래 단계의 연결 수 기준을 흐리지 않는다.
              await f.harness.database.query("UPDATE display_screen_tokens SET last_seen_at = now() - interval '5 minutes' WHERE event_id = $1 AND token_hash = $2", [f.eventId, tokenHash(url)]);
            }
            await dialog.getByRole('button', { name: '닫기', exact: true }).last().click();
            await dialog.waitFor({ state: 'hidden' });
            await page.waitForFunction(() => document.activeElement?.hasAttribute('data-screen-add'), null, { timeout: 5000 });
            // 닫은 뒤에는 주소가 화면 어디에도 없다.
            assert.ok(!(await page.content()).includes(urls[key].slice(-43)), 'the token is gone from the page after closing');
          }
          assert.equal(new Set(Object.values(urls)).size, 3);
          await heading(drawer, 3, 0).waitFor();
          for (const key of ['a', 'b']) assert.match(await rowOf(drawer, names[key]).innerText(), /미접속/);
          assert.match(await rowOf(drawer, names.c).innerText(), /끊김|미접속/, 'c was opened once in a new tab');
          await drawerOf(page).getByRole('radio', { name: '독립 스크린 (3)' }).waitFor();
          await assertLayout(page, drawer, `[${tag}] three screens`);
          await shot(page, `04-three-screens-${tag}`);
        });

        await step(`[${tag}] 같은 응답의 재전송에는 주소가 없어 「다시 표시할 수 없습니다」만 나온다`, async () => {
          const drawer = drawerOf(page);
          // 서버가 재전송에 주소를 빼는 것(영수증 재생)과 같은 모양의 응답을 한 번 만든다.
          await page.route('**/api/events/*/commands', async (route) => {
            const response = await route.fetch();
            const body = await response.json().catch(() => null);
            if (body && body.access) delete body.access;
            await route.fulfill({ response, json: body });
          }, { times: 1 });
          await drawer.getByLabel('새 스크린 이름').fill(`${names.a} 재전송`);
          await drawer.getByRole('button', { name: '스크린 추가' }).click();
          const dialog = issueDialog(page);
          await dialog.waitFor();
          await dialog.getByText('주소를 다시 표시할 수 없습니다. 재발급하세요').waitFor();
          assert.equal(await dialog.locator('#screen-issue-url').count(), 0);
          await shot(page, `05-issue-replay-${tag}`);
          await dialog.getByRole('button', { name: '닫기', exact: true }).last().click();
          await dialog.waitFor({ state: 'hidden' });
          // 정리: 방금 만든 4번째 스크린을 지운다(이 단계는 목록 길이를 3으로 되돌린다).
          const row = rowOf(drawer, `${names.a} 재전송`);
          await row.getByRole('button', { name: '관리' }).click();
          await row.getByRole('button', { name: '삭제', exact: true }).click();
          await deleteConfirmOf(drawer).getByRole('button', { name: '삭제', exact: true }).click();
          await heading(drawer, 3).waitFor();
        });

        await step(`[${tag}] 발급된 주소를 세션 없는 별도 컨텍스트로 열면 환영·대기가 보이고 콘솔은 연결됨, 닫으면 끊김이 된다`, async () => {
          const drawer = drawerOf(page);
          viewerA = await openViewer(urls.a);
          await viewerA.page.locator('[data-scene="welcome"]').waitFor({ timeout: 30000 });
          assert.match(await screenText(viewerA), /환영합니다/);
          assert.deepEqual(await viewerA.context.cookies(), [], 'the screen has no session');
          await rowOf(drawer, names.a).getByText('연결됨', { exact: true }).waitFor({ timeout: 30000 });
          await heading(drawer, 3, 1).waitFor({ timeout: 30000 });
          assert.match(await rowOf(drawer, names.b).innerText(), /미접속/);
          await assertLayout(page, drawer, `[${tag}] connected`);
          await shot(page, `06-connected-${tag}`);
          await sideBySide(page, viewerA.page, `06-connected-with-screen-${tag}`);
          assert.deepEqual(viewerA.referers, [], 'the screen page sends no Referer');
          // 컨텍스트를 닫으면(기기가 꺼지면) 끊김이 된다. 1440에서는 실제 만료(약 75초)를 기다리고, 390에서는 DB 시각만 앞당긴다.
          await closeViewer(viewerA);
          viewerA = null;
          if (tag !== '1440') await f.harness.database.query("UPDATE display_screen_tokens SET last_seen_at = now() - interval '5 minutes' WHERE event_id = $1 AND token_hash = $2", [f.eventId, tokenHash(urls.a)]);
          await rowOf(drawer, names.a).getByText(/^끊김 · 마지막 통신 \d\d:\d\d:\d\d$/).waitFor({ timeout: tag === '1440' ? 130000 : 25000 });
          await heading(drawer, 3, 0).waitFor();
          await shot(page, `07-lost-${tag}`);
          // 다시 열면 연결됨으로 돌아오고, 이 스크린은 아래 단계 내내 열어 둔다.
          viewerA = await openViewer(urls.a);
          await viewerA.page.locator('[data-scene="welcome"]').waitFor({ timeout: 30000 });
          await rowOf(drawer, names.a).getByText('연결됨', { exact: true }).waitFor({ timeout: 30000 });
        });

        await step(`[${tag}] 이름 바꾸기`, async () => {
          const drawer = drawerOf(page);
          const row = rowOf(drawer, names.c);
          await row.getByRole('button', { name: `${names.c} 관리` }).click();
          const newName = `${names.c} 대형`;
          const field = row.getByLabel('스크린 이름');
          await field.fill(newName);
          await row.getByRole('button', { name: '이름 저장' }).click();
          await rowOf(drawer, newName).getByText('이름을 바꿨습니다').waitFor();
          names.c = newName;
          await assertLayout(page, drawer, `[${tag}] manage open`);
          await shot(page, `08-renamed-manage-${tag}`);
          await rowOf(drawer, names.c).getByRole('button', { name: `${names.c} 관리` }).click();
          // 접었다 다시 펴면 지난 동작의 알림은 남지 않는다.
          await rowOf(drawer, names.c).getByRole('button', { name: `${names.c} 관리` }).click();
          assert.equal(await rowOf(drawer, names.c).getByText('이름을 바꿨습니다').count(), 0, 'the old note is gone after collapse and expand');
          await rowOf(drawer, names.c).getByRole('button', { name: `${names.c} 관리` }).click();
        });

        await step(`[${tag}] 스크린 하나의 화면 내용을 바꾼다(확인 → 적용됨). 행사 대형 화면은 그대로다`, async () => {
          const drawer = drawerOf(page);
          const row = rowOf(drawer, names.a);
          await row.getByRole('button', { name: `${names.a} 관리` }).click();
          await pick(row.locator('section[aria-label="화면 내용"]'), '타임테이블');
          await row.getByRole('button', { name: '이 스크린에 적용' }).click();
          const confirm = confirmOf(drawer);
          assert.match(await confirm.innerText(), new RegExp(`‘${names.a}’`));
          assert.match(await confirm.innerText(), /‘타임테이블’\(으\)로 바꿀까요\?/);
          assert.match(await confirm.innerText(), /프로그램은 시작·공개·추첨되지 않습니다/);
          // 확인 전에는 아무것도 바뀌지 않았다.
          assert.equal((await listScreens()).json.screens.find((s) => s.name === names.a).content.kind, 'welcome');
          await shot(page, `09-confirm-one-${tag}`);
          const aId = (await listScreens()).json.screens.find((s) => s.name === names.a).id;
          await confirm.getByRole('button', { name: '바꾸기' }).click();
          await row.getByRole('status', { name: '적용 결과' }).waitFor();
          assert.match(await row.getByRole('status', { name: '적용 결과' }).innerText(), new RegExp(`${names.a}\\s*적용됨`), 'the result sits in the row that asked');
          await page.waitForFunction((id) => document.activeElement?.getAttribute('data-screen-manage') === id, aId, { timeout: 5000 });
          assert.equal((await listScreens()).json.screens.find((s) => s.name === names.a).content.kind, 'timetable');
          assert.equal(JSON.stringify((await readWorkspace(f)).display), displayBefore, 'the event 대형 화면 did not move');
          await contentOf(rowOf(drawer, names.a)).filter({ hasText: /^타임테이블$/ }).waitFor();
          await shot(page, `10-applied-one-${tag}`);
          await viewerA.page.locator('[data-scene="timetable"]').waitFor({ timeout: 10000 });
          assert.match(await screenText(viewerA), /개회 · 대표 인사/);
          await sideBySide(page, viewerA.page, `10-applied-one-with-screen-${tag}`);
          await row.getByRole('button', { name: `${names.a} 관리` }).click();
        });

        await step(`[${tag}] 데스크 체크인 결과(표시 시간 선택)와 프로그램 장면은 같은 선택기에서 고른다`, async () => {
          const drawer = drawerOf(page);
          const row = rowOf(drawer, names.b);
          await row.getByRole('button', { name: `${names.b} 관리` }).click();
          const section = row.locator('section[aria-label="화면 내용"]');
          const select = section.locator('select').first();
          const labels = await select.locator('option').allInnerTexts();
          for (const wanted of ['행사 대형 화면과 같게', '환영·대기', '자동 순환', '타임테이블', '입장 현황', '데스크 체크인 결과 · 감사 입장 데스크']) assert.ok(labels.includes(wanted), `picker has ${wanted}`);
          assert.ok(labels.some((label) => label.startsWith('투표 · 가장 기대되는 세션은?')), 'program scenes follow the 대형 화면 choices');
          assert.ok(!labels.includes('자동 순환 (공지 · 프로그램)'), 'no duplicate rotation entry');
          await select.selectOption({ label: '데스크 체크인 결과 · 감사 입장 데스크' });
          const seconds = section.getByLabel('결과 표시 시간');
          assert.equal(await seconds.inputValue(), '10', 'the default is 10 seconds');
          assert.deepEqual(await seconds.locator('option').allInnerTexts(), ['5초', '10초', '15초', '20초', '25초', '30초']);
          await seconds.selectOption('15');
          await shot(page, `11-picker-desk-${tag}`);
          await row.getByRole('button', { name: '이 스크린에 적용' }).click();
          await confirmOf(drawer).getByRole('button', { name: '바꾸기' }).click();
          await contentOf(rowOf(drawer, names.b)).filter({ hasText: /^데스크 체크인 결과 · 감사 입장 데스크 · 15초$/ }).waitFor();
          const stored = (await listScreens()).json.screens.find((s) => s.name === names.b).content;
          assert.equal(stored.kind, 'checkins');
          assert.equal(stored.showSeconds, 15);
          // 그 스크린을 실제 주소로 열면 이 데스크의 체크인 결과 장면(대기)이 보인다.
          viewerB = await openViewer(urls.b);
          await viewerB.page.locator('[data-scene="checkins"]').waitFor({ timeout: 30000 });
          assert.match(await screenText(viewerB), /입장 QR을 스캐너에 보여 주세요/);
          await sideBySide(page, viewerB.page, `11-checkins-with-screen-${tag}`);
          // 투표 장면을 로비에.
          const lobby = rowOf(drawer, names.c);
          await lobby.getByRole('button', { name: `${names.c} 관리` }).click();
          await pick(lobby.locator('section[aria-label="화면 내용"]'), '투표 · 가장 기대되는 세션은?');
          await lobby.getByRole('button', { name: '이 스크린에 적용' }).click();
          await confirmOf(drawer).getByRole('button', { name: '바꾸기' }).click();
          await contentOf(rowOf(drawer, names.c)).filter({ hasText: /^투표 · 가장 기대되는 세션은\?$/ }).waitFor();
          const poll = (await listScreens()).json.screens.find((s) => s.name === names.c).content;
          assert.equal(poll.kind, 'program');
          assert.equal(poll.display.type, 'poll');
          assert.equal(JSON.stringify((await readWorkspace(f)).display), displayBefore, 'a program scene on a screen does not start or show anything on the event screen');
          await rowOf(drawer, names.b).getByRole('button', { name: `${names.b} 관리` }).click();
          await rowOf(drawer, names.c).getByRole('button', { name: `${names.c} 관리` }).click();
        });

        {
          await step(`[${tag}] 럭키드로우 준비 장면: 열린 럭키드로우 프로그램을 고르고, 실제 추첨 뒤 그 스크린은 결과를 보인다`, async () => {
            const drawer = drawerOf(page);
            const program = (await readWorkspace(f)).drawPrograms[0];
            assert.ok(program, 'the fixture has an open draw program');
            const row = rowOf(drawer, names.a);
            await row.getByRole('button', { name: `${names.a} 관리` }).click();
            const section = row.locator('section[aria-label="화면 내용"]');
            const labels = await section.locator('select').first().locator('option').allInnerTexts();
            assert.ok(labels.includes('럭키드로우 준비 · 현장 경품 추첨'), `the picker offers the ready scene: ${labels.join(' | ')}`);
            await pick(section, '럭키드로우 준비 · 현장 경품 추첨');
            await row.getByRole('button', { name: '이 스크린에 적용' }).click();
            await confirmOf(drawer).getByRole('button', { name: '바꾸기' }).click();
            await contentOf(rowOf(drawer, names.a)).filter({ hasText: /^럭키드로우 준비 · 현장 경품 추첨$/ }).waitFor();
            const stored = (await listScreens()).json.screens.find((s) => s.name === names.a).content;
            assert.equal(stored.kind, 'program');
            assert.equal(stored.display.type, 'draw');
            assert.equal(stored.display.ready, true);
            assert.equal(stored.display.programId, program.id);
            const token = urls.a.match(TOKEN_URL)[1];
            // 열려 있는 스크린 페이지는 추첨 준비 장면(아직 당첨자 없음)을 보인다.
            await viewerA.page.locator('[data-scene]').first().waitFor({ state: 'detached', timeout: 10000 });
            await viewerA.page.locator('.display-board').first().waitFor();
            assert.doesNotMatch(await screenText(viewerA), /당첨 참가자|당첨 업체/, 'before the draw there are no winners on the screen');
            await sideBySide(page, viewerA.page, `12-draw-ready-with-screen-${tag}`);
            const before = await publicRead(token);
            assert.equal(before.status, 200);
            assert.equal(before.json.board.workspace.display.ready, true, 'before the draw the screen waits on the ready scene');
            const ran = await call('draw.program.run', { id: program.id, count: 1 });
            assert.equal(ran.status, 200, JSON.stringify(ran.json));
            // 실제 추첨 뒤 같은 페이지가 결과(당첨자)로 바뀐다.
            await viewerA.page.getByText(/당첨 참가자|당첨 업체/).first().waitFor({ timeout: 10000 });
            const winnerName = ran.json.winners && ran.json.winners[0] && ran.json.winners[0].name;
            if (typeof winnerName === 'string' && winnerName) await viewerA.page.getByText(winnerName, { exact: false }).first().waitFor({ timeout: 12000 });
            await sideBySide(page, viewerA.page, `13-draw-result-with-screen-${tag}`);
            // 콘솔의 이름표도 결과를 보여 주고 있다고 말한다(작업 목록을 다시 읽은 뒤).
            await contentOf(rowOf(drawer, names.a)).filter({ hasText: /^럭키드로우 준비 · 현장 경품 추첨 · 결과 표시 중$/ }).waitFor({ timeout: 60000 });
            const after = await publicRead(token);
            const display = after.json.board.workspace.display;
            assert.equal(display.type, 'draw');
            assert.ok(display.drawId, 'the screen now shows the published result');
            assert.equal(display.ready, undefined);
            assert.equal(JSON.stringify((await readWorkspace(f)).display), displayBefore, 'the event 대형 화면 did not move');
            assert.equal((await listScreens()).json.screens.find((s) => s.name === names.a).content.display.ready, true, 'the stored content stays ready');
            await row.getByRole('button', { name: `${names.a} 관리` }).click();
          });

          await step(`[${tag}] 데스크·프로그램 목록을 못 읽으면 독립 스크린 칸이 그렇다고 알리고 다시 확인으로 풀린다`, async () => {
            const drawer = drawerOf(page);
            await drawer.getByRole('button', { name: '닫기', exact: true }).last().click();
            await drawer.waitFor({ state: 'hidden' });
            await page.route('**/api/events/*/bootstrap', (route) => route.abort());
            await openDrawer(page, { viaBar: true, load: false });
            const reopened = drawerOf(page);
            await toScreensTab(page);
            const notice = reopened.getByText('데스크와 프로그램 목록을 불러오지 못했습니다');
            await notice.waitFor();
            await shot(page, `24-context-error-${tag}`);
            await page.unroute('**/api/events/*/bootstrap');
            await reopened.getByRole('button', { name: '다시 확인' }).first().click();
            await notice.waitFor({ state: 'detached' });
          });
        }

        await step(`[${tag}] 선택한 2대에 같은 화면: 확인이 두 이름을 말하고, 그사이 바뀐 한 대는 바뀌어 건너뛴다`, async () => {
          const drawer = drawerOf(page);
          await rowOf(drawer, names.a).getByRole('checkbox', { name: `${names.a} 선택` }).check();
          await rowOf(drawer, names.b).getByRole('checkbox', { name: `${names.b} 선택` }).check();
          await drawer.getByRole('button', { name: '선택 2대에 같은 화면' }).click();
          await pick(drawer.locator('[data-screens-bulk]'), '입장 현황');
          await drawer.getByRole('button', { name: '선택에 적용 확인' }).click();
          const confirm = confirmOf(drawer);
          const text = await confirm.innerText();
          assert.ok(text.includes(`‘${names.a}’`) && text.includes(`‘${names.b}’`) && !text.includes(`‘${names.c}’`) && text.includes('2대'), `the confirm names both targets: ${text}`);
          assert.match(text, /‘입장 현황’\(으\)로 바꿀까요\?/);
          await shot(page, `12-confirm-selection-${tag}`);
          // 확인을 누르기 전에 다른 곳에서 입구 B를 바꾼다(이름 변경은 revision을 올린다).
          const listed = (await listScreens()).json.screens.find((s) => s.name === names.b);
          const renamed = await call('screen.update', { id: listed.id, name: `${names.b}*`, expectedRevision: listed.revision });
          assert.equal(renamed.status, 200);
          await confirm.getByRole('button', { name: '바꾸기' }).click();
          const result = drawer.getByRole('status', { name: '적용 결과' });
          await result.waitFor();
          const resultText = await result.innerText();
          assert.match(resultText, new RegExp(`${names.a}\\s*적용됨`));
          assert.match(resultText, new RegExp(`${names.b}\\s*바뀌어 건너뜀`));
          assert.match(resultText, /2대 중 1대에 적용했습니다/);
          const after = (await listScreens()).json.screens;
          assert.equal(after.find((s) => s.name === names.a).content.kind, 'attendance');
          assert.equal(after.find((s) => s.name === `${names.b}*`).content.kind, 'checkins', 'the changed target was left alone');
          names.b = `${names.b}*`;
          await viewerA.page.locator('[data-scene="attendance"]').waitFor({ timeout: 10000 });
          assert.match(await screenText(viewerA), /현재 입장 인원/);
          await sideBySide(page, viewerA.page, `13-selection-with-screen-${tag}`);
          await assertLayout(page, drawer, `[${tag}] results`);
          await shot(page, `13-selection-results-${tag}`);
        });

        await step(`[${tag}] 선택 한 번 더: 같은 화면을 두 대에 적용하면 둘 다 적용됨`, async () => {
          const drawer = drawerOf(page);
          await rowOf(drawer, names.a).getByRole('checkbox', { name: `${names.a} 선택` }).check();
          await rowOf(drawer, names.b).getByRole('checkbox', { name: `${names.b} 선택` }).check();
          await drawer.getByRole('button', { name: '선택 2대에 같은 화면' }).click();
          await pick(drawer.locator('[data-screens-bulk]'), '환영·대기');
          await drawer.getByRole('button', { name: '선택에 적용 확인' }).click();
          await confirmOf(drawer).getByRole('button', { name: '바꾸기' }).click();
          const result = drawer.getByRole('status', { name: '적용 결과' });
          await result.waitFor();
          assert.match(await result.innerText(), /2대 중 2대에 적용했습니다/);
        });

        await step(`[${tag}] 전체 적용: 확인이 전체 3대와 모든 이름을 말하고 대상별 결과를 적는다`, async () => {
          const drawer = drawerOf(page);
          { const all = drawer.getByLabel('스크린 전체 선택'); if (!(await all.isChecked())) await all.check(); await drawer.getByRole('button', { name: '전체 3대에 적용' }).click(); }
          await pick(drawer.locator('[data-screens-bulk]'), '자동 순환');
          await drawer.getByRole('button', { name: '전체에 적용 확인' }).click();
          const text = await confirmOf(drawer).innerText();
          assert.match(text, /전체 3대/);
          for (const name of Object.values(names)) assert.ok(text.includes(`‘${name}’`), `names ${name}`);
          await shot(page, `14-confirm-all-${tag}`);
          await confirmOf(drawer).getByRole('button', { name: '바꾸기' }).click();
          const result = drawer.getByRole('status', { name: '적용 결과' });
          await result.waitFor();
          assert.match(await result.innerText(), /3대 중 3대에 적용했습니다/);
          assert.ok((await listScreens()).json.screens.every((s) => s.content.kind === 'rotation'));
          await shot(page, `15-all-results-${tag}`);
        });

        await step(`[${tag}] 전체 적용 중 목록이 바뀌면 아무것도 적용되지 않고 알려 준다(409)`, async () => {
          const drawer = drawerOf(page);
          { const all = drawer.getByLabel('스크린 전체 선택'); if (!(await all.isChecked())) await all.check(); await drawer.getByRole('button', { name: '전체 3대에 적용' }).click(); }
          await pick(drawer.locator('[data-screens-bulk]'), '환영·대기');
          await drawer.getByRole('button', { name: '전체에 적용 확인' }).click();
          await confirmOf(drawer).waitFor();
          // 확인 전에 스크린이 하나 늘었다.
          const extra = await call('screen.create', { name: `${tag}-끼어든 스크린` });
          assert.equal(extra.status, 201);
          await confirmOf(drawer).getByRole('button', { name: '바꾸기' }).click();
          const stopped = drawer.getByText('아무것도 적용하지 않았습니다');
          await stopped.waitFor();
          const stoppedBox = await stopped.boundingBox();
          assert.ok(stoppedBox && stoppedBox.y >= 0 && stoppedBox.y + stoppedBox.height <= height, `the 409 message is next to the bulk controls and in view: ${JSON.stringify(stoppedBox)}`);
          assert.ok((await listScreens()).json.screens.every((s) => s.content.kind === 'rotation' || s.name.endsWith('끼어든 스크린')), 'nothing was applied');
          await heading(drawer, 4).waitFor({ timeout: 25000 });
          await shot(page, `16-all-changed-${tag}`);
          const del = (await listScreens()).json.screens.find((s) => s.name.endsWith('끼어든 스크린'));
          await call('screen.delete', { ids: [del.id], expected: { [del.id]: del.revision } });
          await heading(drawer, 3).waitFor({ timeout: 25000 });
        });

        if (tag === '1440') {
          await step(`[${tag}] 확인이 열린 채 최신 상태를 읽지 못해 잠기면 확인을 닫고 알린다(빠져나갈 길 없이 잠가 두지 않는다)`, async () => {
            const drawer = drawerOf(page);
            if (!(await drawer.locator('[data-screens-bulk]').count())) { const all = drawer.getByLabel('스크린 전체 선택'); if (!(await all.isChecked())) await all.check(); await drawer.getByRole('button', { name: '전체 3대에 적용' }).click(); }
            await pick(drawer.locator('[data-screens-bulk]'), '환영·대기');
            await drawer.getByRole('button', { name: '전체에 적용 확인' }).click();
            await confirmOf(drawer).waitFor();
            await page.route('**/api/events/*/screens', (route) => route.abort());
            try {
              await drawer.getByText('처리 중이거나 최신 상태를 확인하지 못해 확인을 닫았습니다').waitFor({ timeout: 40000 });
              assert.equal(await confirmOf(drawer).count(), 0, 'the confirm is closed, not left with disabled buttons');
              assert.equal(await drawer.getByRole('button', { name: '스크린 추가' }).isDisabled(), true, 'the panel stays locked while it cannot read');
              await shot(page, `24b-lock-closed-confirm-${tag}`);
            } finally { await page.unroute('**/api/events/*/screens'); }
            await drawer.getByRole('button', { name: '스크린 추가' }).waitFor();
            await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '스크린 추가' && !b.disabled), null, { timeout: 40000 });
          });
        }

        if (tag === '1440') {
          await step(`[${tag}] 불확실한 응답(503): 한 번만 알리고 잠그며, 처리 결과 확인으로 풀린다`, async () => {
            const drawer = drawerOf(page);
            const lost = `${tag} 불확실`;
            await page.route('**/api/events/*/commands', async (route) => {
              await route.fetch(); // 서버는 실제로 처리한다
              await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: '일시적 오류' }) });
            }, { times: 1 });
            await drawer.getByLabel('새 스크린 이름').fill(lost);
            await drawer.getByRole('button', { name: '스크린 추가' }).click();
            await drawer.getByText('처리 결과가 불확실합니다').first().waitFor();
            assert.equal(await drawer.getByText('처리 결과가 불확실합니다').count(), 1, 'the uncertain note appears once');
            assert.equal(await drawer.getByRole('button', { name: '스크린 추가' }).isDisabled(), true, 'the add control is locked');
            assert.equal(await drawer.getByLabel('새 스크린 이름').isDisabled(), true);
            assert.equal(await issueDialog(page).count(), 0, 'no address is shown for an unconfirmed create');
            await assertLayout(page, drawer, `[${tag}] uncertain`);
            await shot(page, `25-uncertain-${tag}`);
            await drawer.getByRole('button', { name: '닫기', exact: true }).last().click();
            await drawer.waitFor({ state: 'hidden' });
            const recovery = page.getByRole('region', { name: '처리 결과 확인' });
            await recovery.getByRole('button', { name: '서버 처리 확인' }).click();
            await recovery.getByText(/주소는 다시 볼 수 없습니다\. 대형 화면 → 독립 스크린에서 해당 스크린 주소를 재발급하세요/).waitFor();
            await openDrawer(page, { viaBar: true });
            const again = await toScreensTab(page);
            await rowOf(again, lost).waitFor();
            assert.equal(await again.getByRole('button', { name: '스크린 추가' }).isDisabled(), false, 'the lock is released after the check');
            const created = (await listScreens()).json.screens.find((s) => s.name === lost);
            assert.ok(created, 'the server did create it');
            await call('screen.delete', { ids: [created.id], expected: { [created.id]: created.revision } });
            await heading(again, 3).waitFor({ timeout: 25000 });
          });
        }

        await step(`[${tag}] 주소 재발급: 새 주소가 한 번 나오고 옛 주소는 막힌다`, async () => {
          const drawer = drawerOf(page);
          const row = rowOf(drawer, names.a);
          await row.getByRole('button', { name: `${names.a} 관리` }).click();
          await row.getByRole('button', { name: '주소 재발급' }).click();
          const confirm = confirmOf(drawer);
          assert.match(await confirm.innerText(), new RegExp(`‘${names.a}’의 새 주소를 발급할까요\\? 기존 주소는 바로 해제`));
          await shot(page, `17-confirm-reissue-${tag}`);
          await confirm.getByRole('button', { name: '재발급' }).click();
          const dialog = issueDialog(page);
          await dialog.waitFor();
          assert.match(await dialog.innerText(), /기존 주소는 해제되었습니다/);
          const fresh = await dialog.locator('#screen-issue-url').inputValue();
          assert.match(fresh, TOKEN_URL);
          assert.notEqual(fresh, urls.a);
          await shot(page, `18-reissued-${tag}`);
          await dialog.getByRole('button', { name: '닫기', exact: true }).last().click();
          await dialog.waitFor({ state: 'hidden' });
          // 옛 주소를 열어 둔 스크린은 마지막 화면 없이 해제 안내로 바뀐다.
          await viewerA.page.locator('[data-state="revoked"]').waitFor({ timeout: 10000 });
          assert.equal(await viewerA.page.locator('[data-scene]').count(), 0, 'no scene stays on the old address');
          await sideBySide(page, viewerA.page, `18-reissued-old-screen-revoked-with-screen-${tag}`);
          assert.equal((await publicRead(urls.a.match(TOKEN_URL)[1])).status, 404, 'the old address is dead');
          assert.equal((await publicRead(fresh.match(TOKEN_URL)[1])).status, 200, 'the new address works');
          // 새 주소를 열면 화면이 나온다.
          await closeViewer(viewerA);
          viewerA = await openViewer(fresh);
          await viewerA.page.locator('.display-board').first().waitFor({ timeout: 30000 });
          await sideBySide(page, viewerA.page, `18-reissued-new-screen-with-screen-${tag}`);
          urls.a = fresh;
        });

        await step(`[${tag}] 접근 해제: 설정은 남고 주소는 막히며 연결 수에 들지 않는다`, async () => {
          const drawer = drawerOf(page);
          const row = rowOf(drawer, names.b);
          await row.getByRole('button', { name: `${names.b} 관리` }).click();
          await row.getByRole('button', { name: '접근 해제' }).click();
          assert.match(await confirmOf(drawer).innerText(), /접근을 해제할까요\? 이 주소로는 더 열 수 없습니다/);
          await confirmOf(drawer).getByRole('button', { name: '접근 해제' }).click();
          await rowOf(drawer, names.b).getByText('접근을 해제했습니다').waitFor();
          await rowOf(drawer, names.b).getByText('접근 해제됨', { exact: true }).waitFor();
          assert.equal((await publicRead(urls.b.match(TOKEN_URL)[1])).status, 404);
          const stored = (await listScreens()).json.screens.find((s) => s.name === names.b);
          assert.ok(stored.revokedAt, 'the settings stay, only the address is cut');
          assert.equal(await rowOf(drawer, names.b).getByRole('button', { name: '접근 해제' }).isDisabled(), true, 'already revoked');
          await shot(page, `19-revoked-${tag}`);
          await viewerB.page.locator('[data-state="revoked"]').waitFor({ timeout: 10000 });
          await sideBySide(page, viewerB.page, `19-revoked-with-screen-${tag}`);
          await closeViewer(viewerB);
          viewerB = null;
        });

        await step(`[${tag}] 삭제: 확인 뒤 목록에서 사라지고 주소도 막힌다`, async () => {
          const drawer = drawerOf(page);
          const row = rowOf(drawer, names.c);
          const viewerC = await openViewer(urls.c);
          await viewerC.page.locator('.display-board').first().waitFor({ timeout: 30000 });
          await row.getByRole('button', { name: `${names.c} 관리` }).click();
          await row.getByRole('button', { name: '삭제', exact: true }).click();
          assert.match(await deleteConfirmOf(drawer).innerText(), new RegExp(`‘${names.c}’을\\(를\\) 삭제할까요\\? 주소도 함께 끊기고`));
          await deleteConfirmOf(drawer).getByRole('button', { name: '삭제', exact: true }).click();
          await status(drawer, '스크린을 삭제했습니다').waitFor();
          await viewerC.page.locator('[data-state="revoked"]').waitFor({ timeout: 10000 });
          await sideBySide(page, viewerC.page, `20-deleted-with-screen-${tag}`);
          await closeViewer(viewerC);
          await rowOf(drawer, names.c).waitFor({ state: 'detached' });
          assert.equal((await publicRead(urls.c.match(TOKEN_URL)[1])).status, 404);
          await drawer.getByRole('heading', { name: /^독립 스크린 2대/ }).waitFor();
        });

        await step(`[${tag}] 첫 칸의 한 줄이 따라가는 스크린 수를 센다`, async () => {
          const drawer = drawerOf(page);
          const listed = (await listScreens()).json.screens.find((s) => s.name === names.a);
          assert.equal((await call('screen.content.set', { targets: [listed.id], expected: { [listed.id]: listed.revision }, content: { kind: 'follow' } })).status, 200);
          await drawer.getByRole('radio', { name: '행사 화면' }).click();
          await drawer.getByText(/이 화면을 따라가는 독립 스크린 1대/).waitFor({ timeout: 25000 });
          await shot(page, `20-event-tab-following-${tag}`);
          await drawer.getByRole('radio', { name: /^독립 스크린/ }).click();
        });

        // 기획서 6.3: 띄우기는 라이브 이벤트 현황의 실행 팝업 하나다(2026-12-22). 그 팝업이 따라가는 독립 스크린 수를 알린다.
        await step(`[${tag}] 실행 팝업이 대형 화면을 따라가는 독립 스크린 수를 알리고, 대형 화면을 고르지 않으면 알리지 않는다`, async () => {
          const extra = await call('screen.create', { name: `후발 ${tag}`, content: { kind: 'follow' } });
          assert.equal(extra.status, 201);
          const second = await open({ ...cookieForContext(f, 'manager'), url: f.baseUrl }, { width, height });
          try {
            await second.page.goto(`${base}/live-board`);
            await second.page.locator('[data-board-card][data-reach="screen"][data-state="ready"] > button[aria-haspopup="dialog"]').first().click();
            const popup = second.page.getByRole('dialog', { name: /어느 화면에 띄울까요\?$/ });
            const main = popup.locator('[data-launch-target="hdmi"] input, [data-launch-target="main"] input').first();
            await main.waitFor({ timeout: 25000 });
            if (!(await main.isChecked())) await main.check();
            await popup.locator('[data-launch-follow]').getByText('대형 화면을 따라가는 독립 스크린 2대도 함께 바뀝니다.').waitFor({ timeout: 25000 });
            assert.ok(await pageOverflow(second.page) <= 1, 'no horizontal overflow');
            await shot(second.page, `29-launch-follow-note-${tag}`);
            for (const box of await popup.locator('[data-launch-target="hdmi"] input, [data-launch-target="main"] input').all()) if (await box.isChecked()) await box.uncheck();
            assert.equal(await popup.locator('[data-launch-follow]').count(), 0, 'no note while the main screen is not picked');
          } finally {
            const found = (await listScreens()).json.screens.find((item) => item.id === extra.json.screen.id);
            if (found) await call('screen.delete', { ids: [found.id], expected: { [found.id]: found.revision } });
            await second.context.close();
          }
        });

        await step(`[${tag}] 공개 정보: 이름·소속을 보이려면 알렸다는 확인이 필요하고 저장은 확인을 거친다`, async () => {
          const drawer = drawerOf(page);
          const policy = policyOf(drawer);
          await openPolicy(policy);
          await policy.scrollIntoViewIfNeeded();
          assert.match(await policy.innerText(), /럭키드로우 당첨자 이름은 럭키드로우 공개 설정을 따릅니다/);
          assert.ok(await policy.getByRole('radio', { name: '이름 표시 안 함' }).isChecked());
          const save = policy.getByRole('button', { name: '공개 정보 저장' });
          assert.equal(await save.isDisabled(), true, 'nothing changed yet');
          await policy.getByRole('radio', { name: '전체 이름' }).check();
          assert.equal(await save.isDisabled(), true, 'a disclosing choice needs the notice check');
          await shot(page, `21-policy-needs-check-${tag}`);
          await policy.getByRole('checkbox', { name: /참가자에게 공개 사실을 알렸습니다/ }).check();
          assert.equal(await save.isDisabled(), false);
          await save.click();
          assert.match(await confirmOf(drawer).innerText(), /공개 스크린에 이름은 전체 이름으로, 소속은 보이지 않게 표시합니다/);
          // 확인이 열려 있는 동안 입력은 고정된다(확인한 내용과 저장될 내용이 달라지지 않는다).
          for (const radio of await policy.getByRole('radio').all()) assert.equal(await radio.isDisabled(), true, 'policy radios are frozen while the confirm is open');
          assert.equal(await policy.getByRole('checkbox', { name: /소속도 함께 보이기/ }).isDisabled(), true);
          assert.equal(await policy.getByRole('checkbox', { name: /참가자에게 공개 사실을 알렸습니다/ }).isDisabled(), true);
          await shot(page, `22-policy-confirm-${tag}`);
          await confirmOf(drawer).getByRole('button', { name: '공개 정보 저장' }).click();
          await policy.getByText('공개 정보를 저장했습니다').waitFor();
          const stored = (await listScreens()).json.screenPublic;
          assert.equal(stored.name, 'full');
          assert.equal(stored.company, false);
          assert.ok(stored.confirmedAt);
          await assertLayout(page, drawer, `[${tag}] policy`);
          // 보이지 않게 되돌리는 저장은 확인 없이 된다.
          await policy.getByRole('radio', { name: '이름 표시 안 함' }).check();
          await policy.getByRole('button', { name: '공개 정보 저장' }).click();
          await policy.getByText('공개 정보를 저장했습니다').waitFor();
          assert.equal((await listScreens()).json.screenPublic.name, 'none');
          await shot(page, `23-policy-hidden-again-${tag}`);
        });

        await step(`[${tag}] 다른 운영자가 먼저 저장하면 입력하던 공개 정보와 이름은 버려지고 알린다(덮어쓰지 않는다)`, async () => {
          const drawer = drawerOf(page);
          const policy = policyOf(drawer);
          await openPolicy(policy);
          await policy.scrollIntoViewIfNeeded();
          // 공개 정보: 입력을 시작한 뒤 다른 운영자가 가린 이름으로 저장한다.
          await policy.getByRole('radio', { name: '전체 이름' }).check();
          await policy.getByRole('checkbox', { name: /참가자에게 공개 사실을 알렸습니다/ }).check();
          const seen = (await listScreens()).json.screenPublic;
          const other = await call('screen.publicFields', { name: 'masked', company: false, noticeConfirmed: true, expectedRevision: seen.revision });
          assert.equal(other.status, 200, JSON.stringify(other.json));
          await policy.getByText('다른 운영자가 공개 정보를 바꿨습니다. 다시 확인해 주세요.').waitFor({ timeout: 25000 });
          assert.ok(await policy.getByRole('radio', { name: '가린 이름' }).isChecked(), 'the form shows what the other operator saved');
          assert.equal(await policy.getByRole('button', { name: '공개 정보 저장' }).isDisabled(), true, 'nothing to save from the dropped draft');
          assert.equal((await listScreens()).json.screenPublic.name, 'masked', 'the other operator\'s change stands');
          await shot(page, `26-policy-draft-dropped-${tag}`);
          // 이름: 입력하는 사이 다른 운영자가 이름을 바꿨다 돌려 놓는다.
          const row = rowOf(drawer, names.a);
          await row.getByRole('button', { name: `${names.a} 관리` }).click();
          await row.getByLabel('스크린 이름').fill(`${names.a} 입력 중`);
          const mine = (await listScreens()).json.screens.find((s) => s.name === names.a);
          // 이름은 그대로인 채 revision만 바뀌면 입력은 이어진다(내용 변경 등): 입력을 지우지 않는다.
          const bump = await call('screen.content.set', { targets: [mine.id], expected: { [mine.id]: mine.revision }, content: { kind: 'welcome' } });
          assert.equal(bump.status, 200);
          await page.waitForTimeout(11500);
          assert.equal(await rowOf(drawer, names.a).getByLabel('스크린 이름').inputValue(), `${names.a} 입력 중`, 'a revision bump that left the name alone keeps the typed name');
          assert.equal(await rowOf(drawer, names.a).getByText('이 스크린이 그사이 바뀌어 입력하던 이름을 지웠습니다').count(), 0);
          // 이름이 바뀌었으면 입력을 버리고 알린다.
          const now1 = (await listScreens()).json.screens.find((s) => s.id === mine.id);
          const first = await call('screen.update', { id: mine.id, name: `${names.a}~`, expectedRevision: now1.revision });
          assert.equal(first.status, 200);
          await rowOf(drawer, `${names.a}~`).getByText('이 스크린이 그사이 바뀌어 입력하던 이름을 지웠습니다. 다시 확인해 주세요.').waitFor({ timeout: 25000 });
          assert.equal(await rowOf(drawer, `${names.a}~`).getByLabel('스크린 이름').inputValue(), `${names.a}~`, 'the field shows the server name again');
          const second = await call('screen.update', { id: mine.id, name: names.a, expectedRevision: first.json.screen.revision });
          assert.equal(second.status, 200);
          await rowOf(drawer, names.a).waitFor({ timeout: 25000 });
          await rowOf(drawer, names.a).getByRole('button', { name: `${names.a} 관리` }).click();
          // 정리: 공개 정보를 처음으로.
          const now = (await listScreens()).json.screenPublic;
          assert.equal((await call('screen.publicFields', { name: 'none', company: false, noticeConfirmed: false, expectedRevision: now.revision })).status, 200);
          await policy.getByRole('radio', { name: '이름 표시 안 함' }).waitFor();
        });

        if (tag === '1440') {
          await step(`[${tag}] 창을 열어 둔 동안은 10초마다 읽고, 닫으면 읽기가 멈춘다`, async () => {
            let polls = 0;
            const onRequest = (request) => { if (request.method() === 'GET' && /\/api\/events\/[^/]+\/screens$/.test(new URL(request.url()).pathname)) polls += 1; };
            page.on('request', onRequest);
            try {
              const drawer = drawerOf(page);
              const openAt = polls;
              await page.waitForTimeout(11500);
              assert.ok(polls > openAt, 'the list is read again while the drawer is open');
              await drawer.getByRole('button', { name: '닫기', exact: true }).last().click();
              await drawer.waitFor({ state: 'hidden' });
              const closedAt = polls;
              await page.waitForTimeout(12500);
              assert.equal(polls, closedAt, 'no reads after the drawer is closed');
            } finally { page.off('request', onRequest); }
          });
        }

        await step(`[${tag}] 정리: 남은 스크린을 지운다`, async () => {
          for (const screen of (await listScreens()).json.screens) {
            await call('screen.delete', { ids: [screen.id], expected: { [screen.id]: screen.revision } });
          }
          assert.equal((await listScreens()).json.screens.length, 0);
        });
      } finally {
        for (const viewer of [...viewers]) await closeViewer(viewer);
        await context.close();
      }
    };

    await runFlow('1440', 1440, 900);
    await runFlow('390', 390, 844);

    // ── 권한이 다른 운영자 ──
    await step('programs만 있는 매니저: 스크린은 관리하지만 공개 정보는 바꾸지 못한다(UI와 서버 모두)', async () => {
      const { context, page } = await open(cookieOf(programsOnly));
      try {
        await openDrawer(page);
        const drawer = await toScreensTab(page);
        await drawer.getByRole('button', { name: '스크린 추가' }).waitFor();
        const policy = policyOf(drawer);
        await openPolicy(policy);
        await policy.scrollIntoViewIfNeeded();
        await policy.getByText('행사 설정 권한이 있는 운영자만 바꿀 수 있습니다').waitFor();
        for (const radio of await policy.getByRole('radio').all()) assert.equal(await radio.isDisabled(), true);
        assert.equal(await policy.getByRole('checkbox', { name: /소속도 함께 보이기/ }).isDisabled(), true);
        assert.equal(await policy.getByRole('button', { name: '공개 정보 저장' }).isDisabled(), true);
        await shot(page, 'm1-programs-only-policy-disabled-1440');
        const denied = await call('screen.publicFields', { name: 'full', company: false, noticeConfirmed: true, expectedRevision: 0 }, programsOnly);
        assert.equal(denied.status, 403, 'the server refuses it too');
        assert.equal((await call('screen.create', { name: '프로그램 매니저 스크린' }, programsOnly)).status, 201);
        const created = (await listScreens()).json.screens.find((s) => s.name === '프로그램 매니저 스크린');
        assert.ok(created);
        await call('screen.delete', { ids: [created.id], expected: { [created.id]: created.revision } });
      } finally { await context.close(); }
    });

    await step('settings만 있는 매니저: 스크린은 관리하지 못하지만 공개 정보는 서버가 허용하는 대로 바꾼다', async () => {
      const { context, page } = await open(cookieOf(settingsOnly));
      try {
        await openDrawer(page, { viaBar: true });
        const drawer = await toScreensTab(page);
        assert.equal(await drawer.getByRole('button', { name: '스크린 추가' }).count(), 0, 'no screen management without programs');
        assert.equal(await drawer.getByRole('button', { name: /관리$/ }).count(), 0);
        const policy = policyOf(drawer);
        await openPolicy(policy);
        await policy.scrollIntoViewIfNeeded();
        assert.equal(await policy.getByText('행사 설정 권한이 있는 운영자만 바꿀 수 있습니다').count(), 0, 'the settings capability is enough');
        for (const radio of await policy.getByRole('radio').all()) assert.equal(await radio.isDisabled(), false);
        assert.equal((await call('screen.create', { name: '막혀야 함' }, settingsOnly)).status, 403, 'the server refuses screen management');
        await policy.getByRole('radio', { name: '가린 이름' }).check();
        await policy.getByRole('checkbox', { name: /참가자에게 공개 사실을 알렸습니다/ }).check();
        await policy.getByRole('button', { name: '공개 정보 저장' }).click();
        await confirmOf(drawer).getByRole('button', { name: '공개 정보 저장' }).click();
        await policy.getByText('공개 정보를 저장했습니다').waitFor();
        assert.equal((await listScreens()).json.screenPublic.name, 'masked');
        await shot(page, 'm4-settings-only-policy-1440');
        await policy.getByRole('radio', { name: '이름 표시 안 함' }).check();
        await policy.getByRole('button', { name: '공개 정보 저장' }).click();
        await policy.getByText('공개 정보를 저장했습니다').waitFor();
        assert.equal((await listScreens()).json.screenPublic.name, 'none');
      } finally { await context.close(); }
    });

    await step('40자 이름의 스크린 20대: 390에서 넘치지 않고, 전체 확인은 앞 8개와 「외 12대」만 적는다', async () => {
      const long = (index) => `${String(index).padStart(2, '0')}${'가나다라마바사아자차'.repeat(4).slice(0, 38)}`;
      for (let index = 1; index <= 20; index += 1) assert.equal((await call('screen.create', { name: long(index) })).status, 201);
      const { context, page } = await open({ ...cookieForContext(f, 'manager'), url: f.baseUrl }, { width: 390, height: 844 });
      try {
        await openDrawer(page);
        const drawer = await toScreensTab(page);
        await heading(drawer, 20).waitFor();
        await rowOf(drawer, long(20)).waitFor();
        await assertLayout(page, drawer, '[390] 20 long names');
        await shot(page, '27-many-long-names-390');
        await drawer.getByLabel('스크린 전체 선택').check(); await drawer.getByRole('button', { name: '전체 20대에 적용' }).click();
        await pick(drawer.locator('[data-screens-bulk]'), '환영·대기');
        await drawer.getByRole('button', { name: '전체에 적용 확인' }).click();
        const text = await confirmOf(drawer).innerText();
        assert.match(text, /전체 20대/);
        assert.ok(text.includes(`‘${long(8)}’`) && !text.includes(`‘${long(9)}’`) && text.includes('외 12대'), `the confirm lists 8 names and 외 12대: ${text.slice(0, 200)}`);
        await assertLayout(page, drawer, '[390] 20 long names confirm');
        await shot(page, '28-many-long-names-confirm-390');
        await confirmOf(drawer).getByRole('button', { name: '취소' }).click();
        // 취소하면 확인 창이 자기를 연 단추(전체에 적용 확인)로 초점을 돌려 준다.
        await page.waitForFunction(() => document.activeElement?.textContent?.trim() === '전체에 적용 확인', null, { timeout: 5000 });
      } finally { await context.close(); }
      for (const screen of (await listScreens()).json.screens) await call('screen.delete', { ids: [screen.id], expected: { [screen.id]: screen.revision } });
      assert.equal((await listScreens()).json.screens.length, 0);
    });

    await step('programs 권한이 없는 매니저: 목록은 읽지만 추가·관리·선택·공개 정보 컨트롤이 없다', async () => {
      const keeper = await call('screen.create', { name: '읽기 확인용' });
      assert.equal(keeper.status, 201);
      const { context, page } = await open(cookieOf(noPrograms));
      try {
        await openDrawer(page);
        const drawer = await toScreensTab(page);
        await rowOf(drawer, '읽기 확인용').waitFor();
        assert.equal(await drawer.getByRole('button', { name: '스크린 추가' }).count(), 0);
        assert.equal(await drawer.getByRole('button', { name: /관리$/ }).count(), 0);
        await openPolicy(policyOf(drawer));
        assert.equal(await drawer.getByRole('checkbox').count() , await drawer.getByRole('checkbox', { name: /소속도|공개 사실/ }).count(), 'no screen checkboxes (only the disabled 공개 정보 ones)');
        assert.equal(await drawer.getByRole('button', { name: /에 적용|같은 화면/ }).count(), 0);
        assert.equal(await drawer.getByRole('button', { name: '공개 정보 저장' }).isDisabled(), true);
        await shot(page, 'm2-no-programs-readonly-1440');
        assert.equal((await call('screen.create', { name: '막혀야 함' }, noPrograms)).status, 403);
      } finally { await context.close(); }
      const left = (await listScreens()).json.screens;
      for (const screen of left) await call('screen.delete', { ids: [screen.id], expected: { [screen.id]: screen.revision } });
    });

    await step('STAFF: 서버가 읽기와 모든 screen 명령을 거절하고, 콘솔에서 관리 컨트롤을 볼 수 없다', async () => {
      assert.equal((await listScreens(f.staff.cookie)).status, 403);
      for (const [command, payload] of [
        ['screen.create', { name: '스태프' }],
        ['screen.update', { id: 'x', name: 'y', expectedRevision: 1 }],
        ['screen.delete', { ids: ['x'], expected: { x: 1 } }],
        ['screen.reissue', { id: 'x', expectedGeneration: 1 }],
        ['screen.revoke', { id: 'x', expectedGeneration: 1 }],
        ['screen.content.set', { targets: 'all', expected: {}, content: { kind: 'welcome' } }],
        ['screen.publicFields', { name: 'none', company: false, noticeConfirmed: false, expectedRevision: 0 }],
      ]) {
        const response = await call(command, payload, f.staff.cookie);
        assert.ok([403, 404].includes(response.status), `${command} as STAFF -> ${response.status}`);
      }
      const { context, page } = await open({ ...cookieForContext(f, 'staff'), url: f.baseUrl });
      try {
        await page.goto(base);
        await page.waitForLoadState('networkidle').catch(() => {});
        // STAFF의 콘솔 접근은 /staff로 가거나 막힌다. 어느 쪽이든 대형 화면 창과 스크린 관리 컨트롤은 없다.
        await page.evaluate((eventId) => window.dispatchEvent(new CustomEvent('eventouch:open-screen-control', { detail: { eventId } })), f.eventId);
        assert.equal(await page.getByRole('dialog', { name: '대형 화면', exact: true }).count(), 0);
        for (const name of ['스크린 추가', '독립 스크린', '공개 정보 저장', '주소 재발급']) assert.equal(await page.getByText(name, { exact: false }).count(), 0, `STAFF does not see ${name}`);
        await shot(page, 'm3-staff-1440');
      } finally { await context.close(); }
    });

    // 종료된 행사: 새 주소와 재발급은 서버가 409로 거절하므로 콘솔은 처음부터 단추를 잠그고 이유를 보인다(해제·삭제는 그대로).
    await step('종료된 행사: 「스크린 추가」가 잠기고 이유가 보인다(1440·390)', async () => {
      assert.equal((await call('event.stage', { stage: 'ENDED' })).status, 200);
      for (const [width, height, tag] of [[1440, 900, '1440'], [390, 844, '390']]) {
        const { context, page } = await open({ ...cookieForContext(f, 'manager'), url: f.baseUrl }, { width, height });
        try {
          await openDrawer(page, { viaBar: false });
          const drawer = await toScreensTab(page);
          await drawer.locator('[data-screen-ended]').waitFor({ timeout: 25000 });
          assert.equal(await drawer.getByRole('button', { name: '스크린 추가' }).isDisabled(), true, 'add is locked on an ended event');
          assert.match(await drawer.locator('[data-screen-ended]').innerText(), /종료된 행사/);
          assert.ok(await pageOverflow(page) <= 1, 'no horizontal overflow');
          await shot(page, `30-ended-event-screens-${tag}`);
        } finally { await context.close(); }
      }
    });

    assert.deepEqual(errors, [], `page errors: ${errors.join('; ')}`);
    assert.deepEqual(failures, [], `failed steps:\n${failures.join('\n')}`);
    console.log(`screens console audit: ${checks.length} checks passed; screenshots in ${out}`);
  } catch (error) {
    if (lastPage) await lastPage.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (f) await f.close().catch((error) => console.error(`cleanup: ${error.message}`));
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
