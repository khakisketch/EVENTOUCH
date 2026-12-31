'use strict';

// 행사 홈의 「경품 지급 대기」와 「경품 확인」, in a real browser against the real build:
// the rows count the same prizes the 경품 지급 page does, lead there, never take
// the orange action, and disappear when nothing waits or needs a look.
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'overview-reward-row'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const db = f.harness.database;
  const read = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const write = async (workspace) => db.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
  try {
    const workspace = await read();
    const approved = workspace.participants.find((person) => person.status === 'APPROVED');
    const other = workspace.participants.find((person) => person.id !== approved?.id);
    assert.ok(approved && other, 'the fixture needs two participants');
    Object.assign(other, { status: 'CANCELLED', cancelled: true, revoked: true });
    const prize = (id, status, participantId, extra = {}) => ({ id, name: `합성 경품 ${id}`, method: 'ONSITE', status, participantId, at: '2026-10-01T00:00:00Z', ...extra });
    workspace.rewards = [
      prize('wait-ok', 'READY', approved.id),
      prize('attn-cancelled', 'READY', other.id),
      prize('attn-missing', 'READY', 'no-such-person'),
      prize('attn-pending', 'PENDING', '', { source: { kind: 'draw', programId: 'synthetic-draw' } }),
      prize('done-received', 'RECEIVED', approved.id),
      prize('done-cancelled', 'CANCELLED', approved.id),
    ];
    await write(workspace);

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const home = `${f.baseUrl}/console/events/${f.eventId}`;
    const openHome = async () => { await page.goto(home); await page.getByRole('heading', { name: '지금 할 일', exact: true }).waitFor(); };
    const check = page.locator('[data-task="rewardCheck"]'), waiting = page.locator('[data-task="reward"]');

    // 1) three of the six prizes need a look (cancelled recipient, unknown recipient, no recipient yet), one can be handed over.
    await openHome();
    for (const [row, name, words] of [[check, /^경품 확인/u, /^경품 확인 ?받을 사람을 먼저 확인해야 합니다 ?3건$/u], [waiting, /^경품 지급 대기/u, /^경품 지급 대기 ?수령 대기 ?1건$/u]]) {
      const link = row.getByRole('link', { name });
      await link.waitFor();
      assert.match((await link.innerText()).replace(/\s+/g, ' ').trim(), words);
      assert.equal(await link.getAttribute('href'), `/console/events/${f.eventId}/rewards`);
      assert.equal(await row.locator('[data-action-variant="primary"]').count(), 0, 'a task is a quiet row, not the orange action');
    }
    assert.equal(await page.locator('main [data-action-variant="primary"]').count(), 1, 'the home keeps its one orange action');
    await page.screenshot({ path: path.join(out, 'overview-1280.png'), fullPage: true });

    // 2) the same prizes are counted on the destination page.
    await check.getByRole('link').click();
    await page.waitForURL(/\/rewards$/);
    await page.getByRole('heading', { level: 1, name: '경품 지급', exact: true }).waitFor();
    const chip = async (label) => Number(/(\d+)/.exec((await page.locator('[data-count-tabs] button').filter({ hasText: label }).first().innerText()).replace(/\D+/g, ' ').trim())[1]);
    await page.locator('[data-count-tabs] button').first().waitFor();
    assert.equal(await chip('확인 필요'), 3);
    assert.equal(await page.locator('[data-reward][data-state="hand"]').count(), 1);
    assert.equal(await page.locator('[data-reward][data-state="blocked"], [data-reward][data-state="pick"], [data-reward][data-state="odd"]').count(), 3);
    await page.screenshot({ path: path.join(out, 'rewards-1280.png'), fullPage: true });

    // 3) a phone: the rows fit and nothing scrolls sideways.
    await page.setViewportSize({ width: 390, height: 844 });
    await openHome();
    await check.waitFor();
    for (const row of [check, waiting]) assert.ok((await row.getByRole('link').boundingBox()).height >= 44, 'the whole row is a 44px target');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'no horizontal overflow at 390');
    await page.screenshot({ path: path.join(out, 'overview-390.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });

    // 4) nothing waits or needs a look: the rows are gone, not "0건". It happens while the page is open.
    const clean = await read();
    for (const reward of clean.rewards) if (reward.status === 'READY' || reward.status === 'PENDING') Object.assign(reward, { status: 'RECEIVED', participantId: approved.id });
    await write(clean);
    await check.waitFor({ state: 'detached' });
    assert.equal(await waiting.count(), 0, 'no prize waits, so no 경품 지급 대기 row');
    await openHome();
    assert.equal(await page.locator('[data-task="reward"], [data-task="rewardCheck"]').count(), 0);

    assert.deepEqual(errors, []);
    await context.close();
    console.log('Home prize rows: count like the 경품 지급 page, stay quiet, hide when empty');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
