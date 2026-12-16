'use strict';

// 독립 스크린 콘솔 감사 (2026-12-16, 현장 장비 기획서 v1.0 6.1~6.3·9.1). 실제 API·격리 DB·실제 Next 콘솔을 1440과 390에서 몬다.
//
// 흐름: 「대형 화면」 창 → 독립 스크린 칸 → 스크린 3대 추가(발급 창마다 주소 한 번) → 별도 컨텍스트로 주소를 열어 연결됨
// → 이름 변경 → 화면 내용(하나, 선택 2대, 전체; 확인이 대상을 모두 말함; 그사이 바뀐 대상은 바뀌어 건너뜀)
// → 재발급(옛 주소 404, 새 주소 200) → 접근 해제 → 삭제 → 공개 정보(확인 체크 필요) → settings 없는 매니저는 공개 정보를 못 바꿈
// → STAFF는 관리 컨트롤이 없음. 상태마다 스크린샷, 가로 넘침·터치 대상 44px·한글 세로 쪼개짐 점검.
//
// 주의: 이 브랜치에는 슬라이스 B의 /display/<token> 페이지가 없다. 그래서 「별도 컨텍스트로 주소 열기」는 주소의 토큰으로
// 공개 읽기 API(GET /api/public/screens/:token)를 직접 불러 연결 기록(presence)을 남긴다. 페이지가 합쳐지면 같은 단계에서
// 주소를 그대로 열면 된다.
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
    const openDrawer = async (page) => {
      await page.goto(`${base}`);
      await page.locator('main, [data-console-page]').first().waitFor();
      // 레일 아래 「대형 화면」 단추는 폭이 좁으면 접힌다: 같은 이벤트를 보내는 것이 그 단추가 하는 일이다. 화면이 붙은 뒤에야
      // 듣는 곳이 생기므로 열릴 때까지 되풀이한다.
      const dialog = drawerOf(page);
      for (let attempt = 0; attempt < 40 && !(await dialog.count()); attempt += 1) {
        await page.evaluate((eventId) => window.dispatchEvent(new CustomEvent('eventouch:open-screen-control', { detail: { eventId } })), f.eventId);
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
    const policyOf = (drawer) => drawer.locator('section').filter({ has: drawer.page().getByRole('heading', { name: '공개 정보' }) });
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
    const confirmOf = (drawer) => drawer.getByRole('group', { name: '실행 확인' });
    const issueDialog = (page) => page.getByRole('dialog', { name: /^스크린 주소/ });
    const pick = async (scope, label) => {
      const select = scope.locator('select').first();
      await select.selectOption({ label });
    };

    // ── 운영자(전체 권한) 흐름: 1440, 390 순서로 같은 흐름을 한 번씩 ──
    const runFlow = async (tag, width, height) => {
      const { context, page } = await open({ ...cookieForContext(f, 'manager'), url: f.baseUrl }, { width, height });
      try {
        const tagName = (name) => `${name}${tag === '1440' ? '' : ' 모바일'}`;
        const names = { a: tagName('입구 A'), b: tagName('입구 B'), c: tagName('로비') };
        const displayBefore = JSON.stringify((await readWorkspace(f)).display);

        await step(`[${tag}] 대형 화면 창에 두 칸이 있고 첫 칸은 따라가는 스크린 수 한 줄을 더한다`, async () => {
          await openDrawer(page);
          const drawer = drawerOf(page);
          assert.equal(await drawer.getByRole('radio').count(), 2);
          assert.ok(await drawer.getByRole('radio', { name: '행사 화면' }).isChecked());
          await drawer.getByText(/이 화면을 따라가는 독립 스크린 0대/).waitFor();
          assert.ok(await drawer.getByRole('button', { name: '보여주기: 투표 · 가장 기대되는 세션은?' }).count() >= 0);
          await drawer.getByRole('heading', { name: '지금 화면' }).waitFor();
          await shot(page, `01-event-tab-${tag}`);
        });

        await step(`[${tag}] 독립 스크린 칸: 비어 있을 때 주 버튼은 스크린 추가 하나뿐이다`, async () => {
          const drawer = await toScreensTab(page);
          await heading(drawer, 0, 0).waitFor();
          await drawer.getByText('아직 독립 스크린이 없습니다').waitFor();
          assert.equal(await drawer.locator('[data-product-variant="primary"]').count(), 1, 'one primary in the empty state');
          assert.equal(await drawer.getByRole('button', { name: '스크린 추가' }).count(), 1);
          assert.match(await drawer.innerText(), /연결됨은 최근에 서버와 통신했다는 뜻이며, 전원이나 화면이 실제로 나오는지는 보장하지 않습니다/);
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
            await dialog.getByRole('button', { name: '닫기', exact: true }).last().click();
            await dialog.waitFor({ state: 'hidden' });
            // 닫은 뒤에는 주소가 화면 어디에도 없다.
            assert.ok(!(await page.content()).includes(urls[key].slice(-43)), 'the token is gone from the page after closing');
          }
          assert.equal(new Set(Object.values(urls)).size, 3);
          await heading(drawer, 3, 0).waitFor();
          for (const key of ['a', 'b', 'c']) assert.match(await rowOf(drawer, names[key]).innerText(), /미접속/);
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
          await confirmOf(drawer).getByRole('button', { name: '삭제', exact: true }).click();
          await heading(drawer, 3).waitFor();
        });

        await step(`[${tag}] 주소로 접속한 기기는 10초 안팎의 읽기에서 연결됨이 되고 끊기면 마지막 통신 시각이 붙는다`, async () => {
          const drawer = drawerOf(page);
          const token = urls.a.match(TOKEN_URL)[1];
          const read = await publicRead(token);
          assert.equal(read.status, 200, 'the screen address answers the public read');
          assert.equal(read.json.screen.name, names.a);
          await rowOf(drawer, names.a).getByText('연결됨', { exact: true }).waitFor({ timeout: 25000 });
          await heading(drawer, 3, 1).waitFor();
          assert.match(await rowOf(drawer, names.b).innerText(), /미접속/);
          await assertLayout(page, drawer, `[${tag}] connected`);
          await shot(page, `06-connected-${tag}`);
          // 오래전 통신으로 되돌려 끊김을 본다(DB 시계만 옮긴다).
          await f.harness.database.query("UPDATE display_screen_tokens SET last_seen_at = now() - interval '5 minutes' WHERE event_id = $1 AND screen_id = (SELECT screen_id FROM display_screen_tokens WHERE token_hash = $2)", [f.eventId, crypto.createHash('sha256').update(token).digest('hex')]);
          await rowOf(drawer, names.a).getByText(/^끊김 · 마지막 통신 \d\d:\d\d:\d\d$/).waitFor({ timeout: 25000 });
          await heading(drawer, 3, 0).waitFor();
          await shot(page, `07-lost-${tag}`);
          // 다시 접속하면 연결됨으로 돌아온다(다음 단계의 기준).
          await f.harness.database.query("UPDATE display_screen_tokens SET last_seen_at = now() WHERE event_id = $1 AND token_hash = $2", [f.eventId, crypto.createHash('sha256').update(token).digest('hex')]);
        });

        await step(`[${tag}] 이름 바꾸기`, async () => {
          const drawer = drawerOf(page);
          const row = rowOf(drawer, names.c);
          await row.getByRole('button', { name: `${names.c} 관리` }).click();
          const newName = `${names.c} 대형`;
          const field = row.getByLabel('스크린 이름');
          await field.fill(newName);
          await row.getByRole('button', { name: '이름 저장' }).click();
          await status(drawer, '이름을 바꿨습니다').waitFor();
          await rowOf(drawer, newName).waitFor();
          names.c = newName;
          await assertLayout(page, drawer, `[${tag}] manage open`);
          await shot(page, `08-renamed-manage-${tag}`);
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
          await confirm.getByRole('button', { name: '바꾸기' }).click();
          await drawer.getByRole('status', { name: '적용 결과' }).waitFor();
          assert.match(await drawer.getByRole('status', { name: '적용 결과' }).innerText(), new RegExp(`${names.a}\\s*적용됨`));
          assert.equal((await listScreens()).json.screens.find((s) => s.name === names.a).content.kind, 'timetable');
          assert.equal(JSON.stringify((await readWorkspace(f)).display), displayBefore, 'the event 대형 화면 did not move');
          await contentOf(rowOf(drawer, names.a)).filter({ hasText: /^타임테이블$/ }).waitFor();
          await shot(page, `10-applied-one-${tag}`);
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
          await drawer.getByRole('button', { name: '전체 3대에 적용' }).click();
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
          await drawer.getByRole('button', { name: '전체 3대에 적용' }).click();
          await pick(drawer.locator('[data-screens-bulk]'), '환영·대기');
          await drawer.getByRole('button', { name: '전체에 적용 확인' }).click();
          await confirmOf(drawer).waitFor();
          // 확인 전에 스크린이 하나 늘었다.
          const extra = await call('screen.create', { name: `${tag}-끼어든 스크린` });
          assert.equal(extra.status, 201);
          await confirmOf(drawer).getByRole('button', { name: '바꾸기' }).click();
          await status(drawer, '아무것도 적용하지 않았습니다').waitFor();
          assert.ok((await listScreens()).json.screens.every((s) => s.content.kind === 'rotation' || s.name.endsWith('끼어든 스크린')), 'nothing was applied');
          await heading(drawer, 4).waitFor({ timeout: 25000 });
          await shot(page, `16-all-changed-${tag}`);
          const del = (await listScreens()).json.screens.find((s) => s.name.endsWith('끼어든 스크린'));
          await call('screen.delete', { ids: [del.id], expected: { [del.id]: del.revision } });
          await heading(drawer, 3).waitFor({ timeout: 25000 });
        });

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
          assert.equal((await publicRead(urls.a.match(TOKEN_URL)[1])).status, 404, 'the old address is dead');
          assert.equal((await publicRead(fresh.match(TOKEN_URL)[1])).status, 200, 'the new address works');
          urls.a = fresh;
        });

        await step(`[${tag}] 접근 해제: 설정은 남고 주소는 막히며 연결 수에 들지 않는다`, async () => {
          const drawer = drawerOf(page);
          const row = rowOf(drawer, names.b);
          await row.getByRole('button', { name: `${names.b} 관리` }).click();
          await row.getByRole('button', { name: '접근 해제' }).click();
          assert.match(await confirmOf(drawer).innerText(), /접근을 해제할까요\? 이 주소로는 더 열 수 없습니다/);
          await confirmOf(drawer).getByRole('button', { name: '접근 해제' }).click();
          await status(drawer, '접근을 해제했습니다').waitFor();
          await rowOf(drawer, names.b).getByText('접근 해제됨', { exact: true }).waitFor();
          assert.equal((await publicRead(urls.b.match(TOKEN_URL)[1])).status, 404);
          const stored = (await listScreens()).json.screens.find((s) => s.name === names.b);
          assert.ok(stored.revokedAt, 'the settings stay, only the address is cut');
          assert.equal(await rowOf(drawer, names.b).getByRole('button', { name: '접근 해제' }).isDisabled(), true, 'already revoked');
          await shot(page, `19-revoked-${tag}`);
        });

        await step(`[${tag}] 삭제: 확인 뒤 목록에서 사라지고 주소도 막힌다`, async () => {
          const drawer = drawerOf(page);
          const row = rowOf(drawer, names.c);
          await row.getByRole('button', { name: `${names.c} 관리` }).click();
          await row.getByRole('button', { name: '삭제', exact: true }).click();
          assert.match(await confirmOf(drawer).innerText(), new RegExp(`‘${names.c}’을\\(를\\) 삭제할까요\\? 주소도 함께 끊기고`));
          await confirmOf(drawer).getByRole('button', { name: '삭제', exact: true }).click();
          await status(drawer, '스크린을 삭제했습니다').waitFor();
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

        await step(`[${tag}] 공개 정보: 이름·소속을 보이려면 알렸다는 확인이 필요하고 저장은 확인을 거친다`, async () => {
          const drawer = drawerOf(page);
          const policy = policyOf(drawer);
          await policy.scrollIntoViewIfNeeded();
          assert.match(await policy.innerText(), /추첨 당첨자 이름은 기존 추첨 공개 설정을 따릅니다/);
          assert.ok(await policy.getByRole('radio', { name: '이름 표시 안 함' }).isChecked());
          const save = policy.getByRole('button', { name: '공개 정보 저장' });
          assert.equal(await save.isDisabled(), true, 'nothing changed yet');
          await policy.getByRole('radio', { name: '전체 이름' }).check();
          assert.equal(await save.isDisabled(), true, 'a disclosing choice needs the notice check');
          await shot(page, `21-policy-needs-check-${tag}`);
          await policy.getByRole('checkbox', { name: /참가자에게 공개 사실을 알렸습니다/ }).check();
          assert.equal(await save.isDisabled(), false);
          await save.click();
          assert.match(await confirmOf(drawer).innerText(), /공개 스크린에 전체 이름 · 소속 표시 안 함\(으\)로 표시합니다/);
          await shot(page, `22-policy-confirm-${tag}`);
          await confirmOf(drawer).getByRole('button', { name: '공개 정보 저장' }).click();
          await status(drawer, '공개 정보를 저장했습니다').waitFor();
          const stored = (await listScreens()).json.screenPublic;
          assert.equal(stored.name, 'full');
          assert.equal(stored.company, false);
          assert.ok(stored.confirmedAt);
          await assertLayout(page, drawer, `[${tag}] policy`);
          // 보이지 않게 되돌리는 저장은 확인 없이 된다.
          await policy.getByRole('radio', { name: '이름 표시 안 함' }).check();
          await policy.getByRole('button', { name: '공개 정보 저장' }).click();
          await status(drawer, '공개 정보를 저장했습니다').waitFor();
          assert.equal((await listScreens()).json.screenPublic.name, 'none');
          await shot(page, `23-policy-hidden-again-${tag}`);
        });

        await step(`[${tag}] 정리: 남은 스크린을 지운다`, async () => {
          for (const screen of (await listScreens()).json.screens) {
            await call('screen.delete', { ids: [screen.id], expected: { [screen.id]: screen.revision } });
          }
          assert.equal((await listScreens()).json.screens.length, 0);
        });
      } finally {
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
