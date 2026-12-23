'use strict';

// 진행 중 개요의 「지금 할 일」(docs/design-decisions.md V17·V18, V3.3 2026-12-02), real browser, real build.
// 아이콘·업무명·판단 한 줄·건수·› 가 한 링크인 행(가짓수 없음, 주 행동 없음), 데스크톱은 「지금 할 일 | 오늘의 일정」 좌우 2열
// (top 차이 1px 이하, 각 폭 400px 이상), 휴대폰은 세로로 쌓인 44px 이상 행. 접지 않는 키 3종은 항상 보인다.
// 빈 상태(초록)와 일부 자료 경고(앰버)는 서로 다른 것이고, 항목이 있어도 경고가 가려지지 않는다.
// 3개 초과 접기(aria-expanded)는 이 픽스처로 4개 일반 항목을 만들 수 없어 렌더 단위 테스트(tests/web-overview-v33-behavior)가 맡는다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'overview-live-queue'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const db = f.harness.database;
  const read = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const write = async (workspace) => db.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
  try {
    const base = await read();
    const clone = () => JSON.parse(JSON.stringify(base));
    const prize = (id, status, participantId) => ({ id, name: `합성 경품 ${id}`, method: 'ONSITE', status, participantId, at: '2026-10-01T00:00:00Z' });
    const failedMessage = (participantId) => ({ id: 'm1', title: '합성 실패', status: 'FAILED', channel: 'SMS', body: 'x', at: '2026-11-01T00:00:00Z', recipientIds: [participantId], deliveries: [], simulate: false });
    const approvedId = base.participants.filter((p) => p.status === 'APPROVED').pop().id; // never one of the three turned PENDING below
    const clear = clone(); clear.rewards = []; clear.messages = [];
    clear.participants.forEach((p) => { if (p.status === 'PENDING') p.status = 'APPROVED'; });
    const rich = clone(); rich.participants.filter((p) => p.id !== approvedId).slice(0, 3).forEach((p) => { p.status = 'PENDING'; });
    rich.rewards = [prize('w1', 'READY', approvedId), prize('w2', 'READY', approvedId), prize('a1', 'READY', 'nobody')];
    rich.messages = [failedMessage(approvedId)];
    const single = clone(); single.rewards = []; single.messages = [failedMessage(approvedId)];
    single.participants.forEach((p) => { if (p.status === 'PENDING') p.status = 'APPROVED'; });

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // 일부 자료 확인 불가는 실제 bootstrap 응답을 가로채 만든다(서버·데이터는 바꾸지 않는다).
    let partial = false;
    await page.route('**/api/events/*/bootstrap**', async (route) => {
      const response = await route.fetch(); const body = await response.json();
      const ws = body.state?.workspaces?.[f.eventId];
      if (partial && ws) ws.reportSourceAvailability = { ...(ws.reportSourceAvailability || {}), participants: false };
      await route.fulfill({ response, json: body });
    });
    const url = `${f.baseUrl}/console/events/${f.eventId}`;
    const probe = () => page.evaluate(() => {
      const region = document.querySelector('[aria-labelledby="event-now-heading"]');
      const schedule = document.querySelector('[aria-labelledby="event-runbook-heading"]');
      const cs = (e) => getComputedStyle(e);
      const rows = [...region.querySelectorAll('[data-task]')].map((li) => {
        const a = li.querySelector('a'); const r = a.getBoundingClientRect(); const lir = li.getBoundingClientRect();
        const part = (name) => a.querySelector(`[class*="${name}"]`);
        const arrow = part('rowChevron').getBoundingClientRect();
        // The whole row is the link: its icon, name, judgment line and count are all inside the anchor, and the anchor fills the item.
        return {
          task: li.dataset.task, name: part('rowName')?.textContent.trim(), note: part('rowNote')?.textContent.trim() || null, count: part('rowCount')?.textContent.trim() || null,
          href: a.getAttribute('href'), variant: a.dataset.actionVariant, attention: li.hasAttribute('data-attention'), hasIcon: !!part('rowIcon'),
          fills: Math.abs(r.width - lir.width) <= 1 && Math.abs(r.height - lir.height) <= 1, liH: Math.round(lir.height), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
          arrowRight: Math.round(arrow.right), chevron: cs(part('rowChevron')).color,
        };
      });
      const notice = region.querySelector('[class*="liveNotice"]');
      const slot = region.querySelectorAll('div[role="status"]');
      const empty = [...region.querySelectorAll('p[role="status"]')].map((p) => p.textContent.trim());
      const rr = region.getBoundingClientRect(); const sr = schedule && schedule.getBoundingClientRect();
      return {
        rows, slots: slot.length, slotDisplay: slot[0] && cs(slot[0]).display, empty, more: region.querySelectorAll('button[aria-expanded]').length,
        columns: sr && { taskTop: Math.round(rr.top), scheduleTop: Math.round(sr.top), taskW: Math.round(rr.width), scheduleW: Math.round(sr.width), scheduleBelow: Math.round(sr.top - rr.bottom) },
        notice: notice && { text: notice.textContent.trim(), bg: cs(notice).backgroundColor, markHidden: notice.querySelector('[aria-hidden="true"]')?.textContent === '!' },
        total: /가지/.test(region.innerText), listCount: region.querySelectorAll('ul').length,
        overflow: document.documentElement.scrollWidth > innerWidth + 1, primaries: document.querySelectorAll('main [data-action-variant="primary"]').length,
      };
    });
    const show = async (name, workspace, { isPartial = false, width = 1440 } = {}) => {
      partial = isPartial; await write(workspace);
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(url); await page.getByRole('heading', { name: '지금 할 일' }).waitFor(); await page.waitForTimeout(500);
      const result = await probe();
      await page.screenshot({ path: path.join(out, `${name}-${width}.png`), fullPage: true });
      console.log(`${name}@${width}`, JSON.stringify(result));
      assert.equal(result.overflow, false, `${name}@${width}: no horizontal overflow`);
      assert.equal(result.slots, 1, `${name}@${width}: the status slot is always rendered`);
      assert.equal(result.total, false, `${name}@${width}: no total count`);
      return result;
    };

    // 1) four tasks (two ordinary, the message and reward-attention never-fold keys): all four rows are visible, nothing folds
    for (const width of [1440, 390]) {
      const r = await show('rich', rich, { width });
      assert.deepEqual(r.rows.map((row) => row.task), ['approval', 'message-attention', 'reward-waiting', 'reward-attention']);
      assert.deepEqual(r.rows.map((row) => row.name), ['승인 대기', '발송 확인 필요', '경품 지급 대기', '경품 확인 필요']);
      assert.deepEqual(r.rows.map((row) => row.count), ['3명', '1건', '2건', '1건']);
      assert.ok(r.rows.every((row) => row.variant === 'ghost' && row.hasIcon && row.fills && row.h >= 44), 'quiet 44px+ links that fill their row, each with an icon');
      assert.deepEqual(r.rows.map((row) => row.attention), [false, true, false, true], 'the never-fold keys are marked');
      assert.ok(r.rows.every((row) => row.note), 'each row has one judgment line');
      assert.equal(r.more, 0, 'four rows with two ordinary tasks never fold');
      assert.equal(r.primaries, 0, 'the overview has no orange action'); // 홈에는 주황 버튼이 없다(owner 시안 2026-12-21: 행사 홈의 이동은 모두 조용한 링크).
      assert.ok(r.rows.every((row, i) => i === 0 || (row.y > r.rows[i - 1].y && row.x === r.rows[0].x)), 'one column of rows');
      if (width === 1440) {
        assert.ok(Math.abs(r.columns.taskTop - r.columns.scheduleTop) <= 1, `지금 할 일 and 일정 share a top: ${JSON.stringify(r.columns)}`);
        assert.ok(r.columns.taskW >= 400 && r.columns.scheduleW >= 400, `each column is at least 400px: ${JSON.stringify(r.columns)}`);
      } else {
        assert.ok(r.columns.scheduleBelow >= 0 && r.columns.scheduleTop > r.columns.taskTop, `the schedule stacks under 지금 할 일 on a phone: ${JSON.stringify(r.columns)}`);
      }
    }
    // 1b) the row's padding is part of the target: pressing at its left edge opens the same destination
    {
      await show('rich', rich, { width: 1440 });
      await page.locator('[data-task="reward-attention"]').scrollIntoViewIfNeeded();
      const item = await page.locator('[data-task="reward-attention"]').boundingBox();
      await Promise.all([page.waitForURL(/\/rewards$/), page.mouse.click(item.x + 3, item.y + item.height / 2)]);
    }
    // 2) one task is one row and no fold button
    const one = await show('single', single);
    assert.equal(one.rows.length, 1);
    assert.equal(one.more, 0);
    assert.equal(one.rows[0].name, '발송 확인 필요');
    assert.match(one.rows[0].count, /^\d+건$/u);
    // 3) nothing to do: the thin green line, no warning
    for (const width of [1440, 390]) {
      const r = await show('clear', clear, { width });
      assert.deepEqual(r.empty, ['지금 처리할 일이 없습니다.']); assert.equal(r.notice, null); assert.equal(r.listCount, 0);
      assert.equal(r.slotDisplay, 'block', 'the empty status slot stays in the accessibility tree');
    }
    // 4) partial data with known tasks: the warning sits beside them
    const withTasks = await show('partial-with-items', single, { isPartial: true });
    assert.equal(withTasks.rows.length, 1); assert.ok(withTasks.notice, 'the warning is not hidden by a known task');
    assert.deepEqual(withTasks.empty, []);
    assert.equal(withTasks.notice.markHidden, true, 'the ! mark is decoration for assistive technology');
    assert.equal(withTasks.notice.bg, 'rgb(255, 244, 225)');
    // 5) partial data and nothing known: the warning alone, never the green all-clear
    for (const width of [1440, 390]) {
      const r = await show('partial-empty', clear, { isPartial: true, width });
      assert.equal(r.rows.length, 0); assert.deepEqual(r.empty, [], 'no green all-clear when data is missing'); assert.ok(r.notice); assert.equal(r.listCount, 0);
    }
    assert.deepEqual(errors, []);
    console.log('Live 지금 할 일: icon rows, two columns with the schedule, 44px targets, green empty line vs amber partial notice');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
