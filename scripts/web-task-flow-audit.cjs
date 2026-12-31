'use strict';

// Cross-screen operator outcomes on an owned Next/API/random PostgreSQL schema.
// FAILED is a synthetic history state (no provider is called); all subsequent
// display/assignment/message writes use real product commands and are re-read.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, openCampaignDetail, pickAnswer, pressStep, contentEditor } = require('./ui-journey-helpers.cjs');
const before = process.argv.includes('--before');
const out = (process.env.CAPTURE_DIR || '').trim()
  || path.join(defaultCaptureDir(`task-flow-${runStamp()}`), before ? 'before' : 'after');
prepareCaptureDir(out);

async function main() {
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const results = [];
  const renderChecks = [];
  const errors = [];
  const boot = async () => (await f.helpers.requestJson(f.harness.baseUrl, '/api/bootstrap', { cookie: f.manager.cookie })).json.state;
  const run = async (command, payload) => {
    const r = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload },
    });
    assert.ok(r.status >= 200 && r.status < 300, JSON.stringify(r));
    return r.json;
  };
  try {
    browser = await launchBrowser();
    await run('event.features', { features: ['screen', 'stamp', 'venue', 'reward', 'draw'] });
    const desk = (await run('desk.save', { name: '동문 입장 데스크', action: 'IN', mode: 'desk', open: true })).desk;
    const booth = (await run('booth.save', { name: '체험 부스', zone: '동문', status: 'OPEN', capacity: 100, limit: 1 })).booth;
    const notice = (await run('notice.save', { title: '동문 입장 안내', body: '참가자는 동문에서 티켓을 보여 주세요.', published: true })).notice;
    const staffId = `flow-staff-${f.suffix}`;
    await f.helpers.insertAccount(f.harness.database, { orgId: f.helpers.LEGACY_ORG, id: staffId, role: 'STAFF', name: '동문 담당 김', email: `${staffId}@example.test` });
    const people = (await boot()).workspaces[f.eventId].participants.slice(0, 3);
    const old = (await run('message.create', { ids: people.map(p => p.id), title: '입장 안내 재작성', body: '{{이름}}님 동문으로 입장해 주세요.', channel: 'SMS', simulate: true })).message;
    // Provider failure is a fixture, not an asserted delivery result.
    await f.harness.database.query(`UPDATE event_workspaces SET payload = jsonb_set(payload, '{messages}',
      (SELECT jsonb_agg(CASE WHEN item->>'id'=$2 THEN jsonb_set(item,'{status}','"FAILED"') ELSE item END)
       FROM jsonb_array_elements(payload->'messages') item)) WHERE event_id=$1`, [f.eventId, old.id]);
    await run('participant.status', { id: people[2].id, status: 'CANCELLED' });
    const context = await browser.newContext();
    await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(f.manager.cookie.slice('etko_session='.length)), url: f.baseUrl }]);
    const page = await context.newPage();
    let activeTask = null;
    let lastScrollAt = 0;
    await page.exposeFunction('__flowScrollTick', () => {
      const now = Date.now();
      if (activeTask && now - lastScrollAt > 400) { activeTask.scrolls++; lastScrollAt = now; }
    });
    await page.addInitScript(() => window.addEventListener('scroll', () => window.__flowScrollTick(), { passive: true }));
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.status() >= 400 && r.url().startsWith(f.baseUrl) && r.url().includes('/api/')) errors.push(`${r.status()} ${r.url()}`); });
    const base = `/console/events/${f.eventId}`;
    // Reopened 2026-11-20: 공지·안내는 탭 화면이라 구역 id #content-notices 대신 탭 패널 #content-panel을 기다린다. 공지 행은 눌러서 여는
    // 한 줄(LedgerRow)이고 게시 내리기·게시 검토는 작성 팝업 안에 있다. 대형 화면 고정·기본 안내로 돌아가기는
    // 2026-12-02(V3.3 U7)부터 공지 행의 ⋯ 메뉴(행 버튼의 형제, 접근 이름 "<공지 제목> 대형 화면 메뉴")에 있다.
    const openNotice = title => page.locator('li').filter({ hasText: title }).first().getByRole('button').first().click();
    const noticeEditor = () => contentEditor(page);
    const go = async (suffix, marker) => { await page.goto(f.baseUrl + base + suffix); await page.locator(marker).first().waitFor(); };
    const shot = async (name, fullPage = false) => { await page.screenshot({ path: path.join(out, `${name}.png`), fullPage }); };
    const rowFor = title => page.locator('li').filter({ has: page.getByRole('heading', { name: title, exact: true }) }).last();
    const measure = async (key, fn) => {
      const task = { key, steps: 0, scrolls: 0, writes: 0 };
      activeTask = task;
      lastScrollAt = 0;
      const listener = req => { if (req.method() === 'POST' && req.url().includes('/commands')) task.writes++; };
      page.on('request', listener);
      const act = async fn => { task.steps++; await fn(); };
      await fn(act, task);
      activeTask = null;
      page.off('request', listener);
      assert.ok(task.steps <= 12, `${key}: operation cap 12 exceeded`);
      assert.ok(task.scrolls <= 6, `${key}: scroll cap 6 exceeded`);
      results.push(task);
    };
    // Fresh before/after full renders at both required widths, before writes.
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const [suffix, marker, name] of [['/content', '#content-panel', 'content'], ['/operations?setup=1', '#ops-board, #ops-desks', 'operations'], ['/messages', '[data-console-page="messages"]', 'messages']]) {
        await go(suffix, marker);
        await shot(`${name}-${width}`, true);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} overflow`);
        const targets = await page.getByRole('button', { name: /대형 화면 메뉴$|내용·대상 불러오기/ }).evaluateAll(elements => elements.map(el => {
          const r = el.getBoundingClientRect();
          return { name: el.getAttribute('aria-label') || el.textContent.trim(), width: r.width, height: r.height };
        }));
        for (const target of targets) assert.ok(target.width >= 44 && target.height >= 44, `${name}: target below 44px ${JSON.stringify(target)}`);
        renderChecks.push({ name, width, overflow: false, targets });
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await go('/content', '#content-panel');
    await measure('notice-to-display', async act => {
      if (before) {
        await act(() => page.locator(`a[href="${base}/operations"]:visible`).first().click());
        await page.locator('#ops-display').waitFor();
        await act(() => page.getByRole('link', { name: '전광판 출력', exact: true }).click());
        await act(() => page.locator('#ops-display-pick').selectOption(`notice|${notice.id}`));
        await act(() => page.getByRole('button', { name: '출력 적용', exact: true }).click());
      } else {
        await act(() => page.getByRole('button', { name: '동문 입장 안내 대형 화면 메뉴', exact: true }).click());
        await act(() => page.getByRole('button', { name: '대형 화면에 고정', exact: true }).click());
        await shot('notice-output-confirm-390');
        await act(() => page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]').getByRole('button', { name: '대형 화면에 고정', exact: true }).click());
        await shot('notice-output-result-390');
      }
      await page.getByText(before ? '전광판 출력을 바꿨습니다.' : '공지를 대형 화면에 고정했습니다.', { exact: true }).waitFor();
      assert.equal((await boot()).workspaces[f.eventId].display.noticeId, notice.id);
    });
    if (!before) {
      // 기본 안내로 돌아가기: only while this notice is pinned; the confirm names what is on the screen now.
      await page.getByRole('button', { name: '동문 입장 안내 대형 화면 메뉴', exact: true }).click();
      assert.equal(await page.getByRole('button', { name: '대형 화면에 고정', exact: true }).count(), 0, 'a pinned notice offers only the way back');
      await page.getByRole('button', { name: '기본 안내로 돌아가기', exact: true }).click();
      const confirm = page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
      assert.match(await confirm.innerText(), /지금 대형 화면에는 “공지 · 동문 입장 안내”가 나가고 있습니다\./);
      await confirm.getByRole('button', { name: '기본 안내로 돌아가기', exact: true }).click();
      await page.getByText('대형 화면을 기본 안내로 돌렸습니다.', { exact: true }).waitFor();
      assert.equal((await boot()).workspaces[f.eventId].display.type, 'idle');
      // The later steps start from a pinned notice again.
      await page.getByRole('button', { name: '동문 입장 안내 대형 화면 메뉴', exact: true }).click();
      await page.getByRole('button', { name: '대형 화면에 고정', exact: true }).click();
      await page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]').getByRole('button', { name: '대형 화면에 고정', exact: true }).click();
      await page.getByText('공지를 대형 화면에 고정했습니다.', { exact: true }).waitFor();
    }
    for (const [kind, target, title] of [['DESK', desk, '동문 입장 데스크'], ['BOOTH', booth, '체험 부스']]) {
      // 2026-12-02 staff freeze: staff assignment has no entry on the setup screen (no header button, no row button,
      // no 휴대폰 스태프 step). The retained command still assigns, so the later steps keep their precondition.
      await go('/operations#ops-desks', '#ops-desks');
      await measure(`${kind.toLowerCase()}-assign-hidden`, async act => {
        await act(async () => {
          assert.equal(await page.getByRole('button', { name: `${title}에 스태프 배정`, exact: true }).count(), 0, `${kind}: no row assign button`);
          assert.equal(await page.getByRole('button', { name: '스태프 배정', exact: true }).count(), 0, `${kind}: no header assign button`);
          assert.equal(await page.getByRole('heading', { name: /휴대폰 스태프/ }).count(), 0, `${kind}: no 휴대폰 스태프 step`);
        });
        await shot(`${kind.toLowerCase()}-assign-hidden-390`);
        await run('staff.assign', { accountId: staffId, type: kind, targetId: target.id });
        assert.ok((await boot()).workspaces[f.eventId].assignments.some(a => a.accountId === staffId && a.targetId === target.id && a.type === kind));
      });
    }
    // 실패한 문자는 그 창에서 「이 내용으로 새로 보내기」로 잇는다: 받는 사람과 때만 다시 묻고, 취소한 사람은 고를 수 없다.
    if (!before) {
      await go('/messages', '[data-sent-history]');
      await measure('failed-message-again', async (act, task) => {
        const detail = await openCampaignDetail(page, old.id); task.steps++;
        await act(() => detail.getByRole('button', { name: '이 내용으로 새로 보내기', exact: true }).click());
        await act(() => pickAnswer(page, 'who', 'pick'));
        const chooser = await atStep(page, 'people');
        assert.equal(await chooser.locator(`[data-person="${people[2].id}"]`).count(), 0, 'the person who cancelled cannot be chosen again');
        for (const p of people.slice(0, 2)) await act(() => chooser.locator(`[data-person="${p.id}"] button`).click());
        await act(() => pressStep(page, 'people', '2명 고르기'));
        await act(() => pickAnswer(page, 'when', 'now'));
        await atStep(page, 'ok');
        await shot('message-again-390');
        assert.equal(task.writes, 0, 'answering never sends by itself');
        await act(() => pressStep(page, 'ok', '연습 기록 남기기'));
        await act(() => pressStep(page, 'done', '확인'));
        const created = (await boot()).workspaces[f.eventId].messages.filter(c => c.id !== old.id && c.body === old.body);
        assert.deepEqual(created.map(c => [c.status, [...c.recipientIds].sort()]), [['SIMULATED', people.slice(0, 2).map(p => p.id).sort()]]);
      });
      // A notice can keep an old display reference after unpublishing. It is
      // not evidence of output; stale/off status must be stated accurately.
      await go('/content', '#content-panel');
      assert.equal((await boot()).workspaces[f.eventId].display.noticeId, notice.id, 'the notice is still pinned from the earlier step');
      await openNotice(notice.title);
      await noticeEditor().getByRole('button', { name: '게시 내리기', exact: true }).click();
      await page.getByRole('dialog', { name: '공지 게시 내리기', exact: true }).getByRole('button', { name: '게시 내리기', exact: true }).click();
      await page.getByText('대형 화면에 고정됨 · 비공개로 출력되지 않음', { exact: true }).waitFor();
      // 편집기가 열린 채이므로 같은 편집 팝업에서 확인한다(행이 아니라 편집기가 버튼을 가짐).
      assert.equal(await noticeEditor().count(), 1, 'the notice editor stays open after unpublishing');
      assert.equal(await noticeEditor().getByRole('button', { name: /대형 화면/ }).count(), 0, 'the editor carries no output action');
      await shot('notice-unpublished-status-390');
      await noticeEditor().getByRole('button', { name: '게시 검토', exact: true }).click();
      await page.getByRole('dialog', { name: '공지 게시 검토', exact: true }).getByRole('button', { name: '게시하기', exact: true }).click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      await page.locator('#content-panel').getByText('게시 중', { exact: true }).first().waitFor();
      assert.equal(await noticeEditor().locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]').count(), 0, 'refresh invalidates an old output intention');
      results.push({ key: 'recovery-safety', noAutoWrite: true, receiptReused: true, unpublishedStatusAccurate: true });
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'task-results.json'), JSON.stringify({ before, build: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(), fixture: 'isolated random schema; FAILED historical state synthetic, commands real; no delivery', renderChecks, results, errors }, null, 2), { mode: 0o600 });
    console.log(JSON.stringify(results, null, 2));
    await context.close();
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
