'use strict';

// 진행 중 개요의 「지금 할 일」(docs/design-decisions.md F1~F4), real browser, real build.
// 얇은 띠(회색 카드·가짓수 없음), 항목마다 전체가 링크인 한 줄(동작+건수 한 번, 화살표), 데스크톱은 칸 폭을 지키며
// 옆으로 놓였다가 줄바꿈, 휴대폰은 44px 이상 세로 줄. 빈 상태(초록)와 일부 자료 경고(앰버)는 서로 다른 것이고,
// 항목이 있어도 경고가 가려지지 않는다.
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
      const cs = (e) => getComputedStyle(e);
      const rows = [...region.querySelectorAll('[data-task]')].map((li) => {
        const a = li.querySelector('a'); const r = a.getBoundingClientRect(); const lr = a.querySelector('[class*="liveLabel"]').getBoundingClientRect(); const arrow = a.querySelector('svg').getBoundingClientRect();
        const note = li.querySelector('[id^="task-note-"]'); const lir = li.getBoundingClientRect();
        // The name is the visible link text (action and count); the note is outside the anchor, as its description, and the anchor's layer covers the row.
        const name = a.textContent.replace(/\s+/g, ' ').trim();
        const layer = getComputedStyle(a, '::after'); const covers = layer.position === 'absolute' && li.contains(a) && getComputedStyle(li).position === 'relative';
        return { task: li.dataset.task, name, note: note && note.textContent.trim(), describedBy: a.getAttribute('aria-describedby'), href: a.getAttribute('href'), variant: a.dataset.actionVariant, covers, noteInsideLink: !!a.querySelector('[id^="task-note-"]'), liH: Math.round(lir.height), liW: Math.round(lir.width), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), gapToArrow: Math.round(arrow.x - lr.right), color: cs(a).color, chevron: cs(a.querySelector('svg')).color };
      });
      const notice = region.querySelector('[class*="liveNotice"]');
      const slot = region.querySelectorAll('div[role="status"]');
      const empty = [...region.querySelectorAll('p[role="status"]')].map((p) => p.textContent.trim());
      return {
        rows, slots: slot.length, slotDisplay: slot[0] && cs(slot[0]).display, regionH: Math.round(region.getBoundingClientRect().height), empty,
        notice: notice && { text: notice.textContent.trim(), bg: cs(notice).backgroundColor, markHidden: notice.querySelector('[aria-hidden="true"]')?.textContent === '!', regionTextHasMark: notice.innerText.includes('!') },
        regionBg: cs(region).backgroundColor, borderTop: cs(region).borderTopWidth, total: /가지/.test(region.innerText), listCount: region.querySelectorAll('ul').length,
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

    // 1) four tasks: three on a line, the fourth wraps (desktop); a phone stacks 44px rows
    for (const width of [1440, 390]) {
      const r = await show('rich', rich, { width });
      assert.deepEqual(r.rows.map((row) => row.name), ['신청 3명 검토', '발송 1건 확인', '경품 2건 지급', '경품 1건 확인']);
      assert.ok(r.rows.every((row) => row.variant === 'ghost' && row.h >= 44 && row.liH >= 44), 'quiet 44px+ links');
      assert.ok(r.rows.every((row) => row.covers && !row.noteInsideLink), 'the whole row is the target and the note is not part of the link name');
      assert.equal(r.primaries, 1, 'the entry card keeps the one primary');
      assert.equal(r.regionBg, 'rgba(0, 0, 0, 0)'); assert.equal(r.borderTop, '1px');
      assert.equal(r.rows[3].describedBy, 'task-note-reward-attention'); assert.ok(r.rows[3].note);
      assert.equal(r.rows[0].note, null, 'a redundant hint is not repeated');
      assert.ok(r.rows[3].chevron === 'rgb(142, 53, 31)');
      if (width === 1440) {
        assert.ok(r.rows[0].y === r.rows[1].y && r.rows[1].y === r.rows[2].y && r.rows[0].x < r.rows[1].x && r.rows[1].x < r.rows[2].x, 'three on one line');
        assert.ok(r.rows[3].y > r.rows[0].y && r.rows[3].x === r.rows[0].x, 'the fourth wraps, nothing hidden');
        assert.ok(r.rows.every((row) => row.w >= 280 && row.w <= 400), `column width is kept: ${r.rows.map((row) => row.w)}`);
      } else {
        assert.ok(r.rows.every((row) => row.x === r.rows[0].x) && r.rows.every((row, i) => i === 0 || row.y > r.rows[i - 1].y), 'stacked on a phone');
      }
    }
    // 1b) the note and the item's padding are part of the target, and :active never shrinks the layer to the anchor
    {
      await show('rich', rich, { width: 1440 });
      const row = page.locator('[data-task="reward-attention"]');
      const noteBox = await row.locator('[id^="task-note-"]').boundingBox();
      const itemBox = await row.boundingBox();
      const anchorBox = await row.locator('a').boundingBox();
      assert.ok(noteBox && itemBox && noteBox.y >= anchorBox.y + anchorBox.height - 10, 'the note sits below the anchor row, outside the anchor box');
      await page.mouse.move(noteBox.x + noteBox.width / 2, noteBox.y + noteBox.height / 2);
      await page.mouse.down();
      const pressed = await page.evaluate(([x, y]) => {
        const a = document.querySelector('[data-task="reward-attention"] a'); const hit = document.elementFromPoint(x, y);
        return { transform: getComputedStyle(a).transform, hitIsLink: !!hit && a.contains(hit) };
      }, [noteBox.x + noteBox.width / 2, noteBox.y + noteBox.height / 2]);
      assert.equal(pressed.transform, 'none', 'the anchor is not pressed down while the note is pressed');
      assert.equal(pressed.hitIsLink, true, 'the note area hits the link layer');
      await Promise.all([page.waitForURL(/\/rewards$/), page.mouse.up()]);
      await show('rich', rich, { width: 1440 });
      const item = await page.locator('[data-task="reward-attention"]').boundingBox();
      await Promise.all([page.waitForURL(/\/rewards$/), page.mouse.click(item.x + 3, item.y + item.height / 2)]); // the item's left padding
    }
    // 2) one task keeps its column width, so the arrow stays beside its text (the old full-width stretch put it 800px away)
    const one = await show('single', single);
    assert.equal(one.rows.length, 1);
    assert.ok(one.rows[0].w <= 400 && one.rows[0].gapToArrow <= 340, `arrow stays near the text: ${JSON.stringify(one.rows[0])}`);
    assert.match(one.rows[0].name, /^발송 \d+건 확인$/u);
    // 3) nothing to do: the thin green line, no warning
    for (const width of [1440, 390]) {
      const r = await show('clear', clear, { width });
      assert.deepEqual(r.empty, ['지금 확인할 항목 없음']); assert.equal(r.notice, null); assert.equal(r.listCount, 0);
      assert.equal(r.slotDisplay, 'block', 'the empty status slot stays in the accessibility tree');
      assert.ok(r.regionH <= 40, `the all-clear stays one thin line: ${r.regionH}px`);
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
    console.log('Live 지금 할 일: thin rows, wrap, 44px targets, green empty line vs amber partial notice');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
