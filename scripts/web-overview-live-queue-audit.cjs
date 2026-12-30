'use strict';

// 진행 중인 행사 홈의 「지금 할 일」, real browser, real build.
// 아이콘·업무명·한 줄 설명·건수·› 가 한 링크인 44px 이상의 줄이고, 접지 않고 모두 보인다. 데스크톱은 「지금 할 일 | 오늘의 일정」이
// 나란히, 휴대폰은 세로로 쌓인다. 할 일이 없으면 없다고 말하고, 자료를 다 읽지 못했으면 할 일이 있든 없든 그렇다고 말한다.
// 어떤 할 일이 언제 나오는지의 규칙은 tests/web-home-tasks가 맡는다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext, dayFromToday } = require('./audit-fixture.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'overview-live-queue'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture({ eventDate: dayFromToday(60) });
  let browser;
  const db = f.harness.database;
  const read = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const write = async (workspace) => db.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
  try {
    const base = await read();
    const clone = () => JSON.parse(JSON.stringify(base));
    const prize = (id, status, participantId) => ({ id, name: `합성 경품 ${id}`, method: 'ONSITE', status, participantId, at: '2026-10-01T00:00:00Z' });
    const failedMessage = (participantId) => ({ id: 'm1', title: '합성 실패', status: 'FAILED', channel: 'SMS', body: 'x', at: '2026-11-01T00:00:00Z', recipientIds: [participantId], deliveries: [], simulate: false });
    const approvedId = base.participants.find((p) => p.status === 'APPROVED').id;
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
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // 일부 자료 확인 불가는 실제 bootstrap 응답을 가로채 만든다(서버·데이터는 바꾸지 않는다).
    let partial = false;
    await page.route(/\/api\/events\/[^/]+\/bootstrap(\?.*)?$/, async (route) => {
      const response = await route.fetch(); const body = await response.json();
      const ws = body.state?.workspaces?.[f.eventId];
      if (partial && ws) ws.reportSourceAvailability = { ...(ws.reportSourceAvailability || {}), participants: false };
      await route.fulfill({ response, json: body });
    });
    const url = `${f.baseUrl}/console/events/${f.eventId}`;
    const probe = () => page.evaluate(() => {
      const region = document.querySelector('section[aria-labelledby="home-tasks"]');
      const day = document.querySelector('section[aria-labelledby="home-day"]');
      const rows = [...region.querySelectorAll('li[data-task]')].map((li) => {
        const link = li.querySelector('a, button'); const box = link.getBoundingClientRect(); const item = li.getBoundingClientRect();
        const icons = [...link.querySelectorAll('svg')];
        return {
          task: li.dataset.task, name: link.querySelector('b').textContent.trim(), note: link.querySelector('small').textContent.trim(), href: link.getAttribute('href'),
          count: [...link.querySelectorAll('span')].map((child) => child.textContent.trim()).find((text) => /^[\d,]+(명|건|개|장)$/.test(text)) ?? null, icons: icons.length,
          fills: Math.abs(box.width - item.width) <= 1 && Math.abs(box.height - item.height) <= 2, x: Math.round(box.x), y: Math.round(box.y), h: Math.round(box.height),
        };
      });
      const box = region.getBoundingClientRect(), side = day.getBoundingClientRect();
      return {
        rows, says: [...region.querySelectorAll(':scope > p')].map((p) => p.textContent.trim()), folds: region.querySelectorAll('[aria-expanded], details').length,
        columns: { taskTop: Math.round(box.top), dayTop: Math.round(side.top), taskW: Math.round(box.width), dayW: Math.round(side.width), dayBelow: Math.round(side.top - box.bottom) },
        overflow: document.documentElement.scrollWidth > innerWidth + 1, orange: region.querySelectorAll('[data-action-variant="primary"], [data-product-variant="primary"]').length,
      };
    });
    const show = async (name, workspace, { isPartial = false, width = 1440 } = {}) => {
      partial = isPartial; await write(workspace);
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(url); await page.getByRole('heading', { name: '지금 할 일', exact: true }).waitFor(); await page.waitForTimeout(400);
      const result = await probe();
      await page.screenshot({ path: path.join(out, `${name}-${width}.png`), fullPage: true });
      assert.equal(result.overflow, false, `${name}@${width}: no horizontal overflow`);
      assert.equal(result.folds, 0, `${name}@${width}: nothing is folded away`);
      assert.equal(result.orange, 0, `${name}@${width}: no task takes the orange action`);
      return result;
    };

    // 1) four tasks: all four rows are visible, each a whole-row link with an icon, a name, one line and a count
    for (const width of [1440, 390]) {
      const r = await show('rich', rich, { width });
      assert.deepEqual(r.rows.map((row) => [row.task, row.name, row.count]), [['pending', '승인 대기', '3명'], ['message', '문자 확인', '1건'], ['reward', '경품 지급 대기', '2건'], ['rewardCheck', '경품 확인', '1건']]);
      assert.deepEqual(r.rows.map((row) => row.href.split(f.eventId)[1]), ['/participants?status=PENDING', '/messages?attention=1', '/rewards', '/rewards']);
      assert.ok(r.rows.every((row) => row.icons === 2 && row.fills && row.h >= 44 && row.note), `44px+ links that fill their row, each with an icon and one line: ${JSON.stringify(r.rows)}`);
      assert.ok(r.rows.every((row, i) => i === 0 || (row.y > r.rows[i - 1].y && row.x === r.rows[0].x)), 'one column of rows');
      assert.deepEqual(r.says, []);
      if (width === 1440) {
        assert.ok(Math.abs(r.columns.taskTop - r.columns.dayTop) <= 1, `지금 할 일 and 일정 share a top: ${JSON.stringify(r.columns)}`);
        assert.ok(r.columns.taskW >= 400 && r.columns.dayW >= 400, `each column is at least 400px: ${JSON.stringify(r.columns)}`);
      } else assert.ok(r.columns.dayBelow >= 0, `the schedule stacks under 지금 할 일 on a phone: ${JSON.stringify(r.columns)}`);
    }
    // 1b) the row's padding is part of the target: pressing at its left edge opens the same destination
    await show('rich', rich);
    const item = page.locator('[data-task="rewardCheck"]');
    await item.scrollIntoViewIfNeeded();
    const box = await item.boundingBox();
    await Promise.all([page.waitForURL(/\/rewards$/), page.mouse.click(box.x + 3, box.y + box.height / 2)]);
    // 2) one task is one row
    const one = await show('single', single);
    assert.deepEqual(one.rows.map((row) => [row.name, row.count]), [['문자 확인', '1건']]);
    // 3) nothing to do says so
    for (const width of [1440, 390]) {
      const r = await show('clear', clear, { width });
      assert.deepEqual([r.rows.length, r.says], [0, ['지금 할 일이 없습니다.']]);
    }
    // 4) data that cannot be read: known tasks stay and the page says there may be more; with none known it never says there is nothing to do
    const withTasks = await show('partial-with-items', single, { isPartial: true });
    assert.deepEqual([withTasks.rows.map((row) => row.name), withTasks.says], [['문자 확인'], ['읽지 못한 자료가 있어 할 일이 더 있을 수 있습니다.']]);
    for (const width of [1440, 390]) {
      const r = await show('partial-empty', clear, { isPartial: true, width });
      assert.deepEqual([r.rows.length, r.says], [0, ['읽지 못한 자료가 있어 할 일이 있는지 확인하지 못했습니다.']], 'missing data never reads as an all-clear');
      assert.equal(await page.locator('ul[aria-label="참가자"]').getByText('확인 불가', { exact: true }).count(), 4, 'unread people are not counted as zero');
    }
    assert.deepEqual(errors, []);
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    console.log('Home 지금 할 일: whole-row links, two columns with the schedule, 44px targets, honest empty and partial states');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
