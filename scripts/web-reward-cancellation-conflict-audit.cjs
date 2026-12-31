'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { source: axeSource } = require('axe-core');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { atStep, menuTitle } = require('./ui-journey-helpers.cjs');
(async () => {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const lost = process.argv.includes('--lost');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, lost ? 'reward-conflict-lost' : 'reward-conflict-after'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  try {
    const ws = await read(); ws.participants[0].cancelled = true; ws.participants[3].status = 'CANCELLED'; ws.participants[5].status = 'PENDING'; ws.participants[6].id = 42;
    const ids = ['conflict', 'valid', 'race', 'cancelled', 'missing', 'unapproved', 'numeric'];
    for (let i = 0; i < ids.length; i++) ws.rewards.push({ id: `reward-${ids[i]}`, name: `합성 경품 ${ids[i]}`, participantId: i === 4 ? 'missing-participant' : ws.participants[i].id, status: 'READY', method: 'ONSITE', at: new Date().toISOString() });
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(ws)]);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(), errors = [], attempts = [], refusals = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/events/*/commands', async route => {
      const body = route.request().postDataJSON();
      if (body.command !== 'reward.fulfill' || body.payload?.id !== 'reward-race') return route.continue();
      attempts.push(body.commandId);
      if (attempts.length === 1) {
        // 누른 뒤, 서버에 닿기 바로 앞에서 받을 사람의 신청이 취소된다.
        const latest = await read(); latest.participants[2].cancelled = true;
        await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(latest)]);
      }
      const response = await route.fetch();
      refusals.push([response.status(), (await response.json()).code]);
      return lost && attempts.length === 1 ? route.abort('failed') : route.fulfill({ response });
    });
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/rewards`, { waitUntil: 'networkidle' });
    const row = name => page.locator(`[data-reward="reward-${name}"]`);
    // 바로 건넬 수 없는 까닭은 줄에 그대로 적혀 있고, 그때는 「수령 처리」가 없다.
    const reason = (name, pattern) => row(name).getByText(pattern).waitFor();
    const offersFulfil = async name => await row(name).locator('[data-reward-press="receive"]').count() > 0;
    await row('conflict').waitFor();
    await reason('conflict', /신청 상태와 취소 기록이 서로 다릅니다/);
    await reason('cancelled', /참가를 취소한 사람입니다/);
    await reason('missing', /참가자 명단에서 찾을 수 없습니다/);
    await reason('unapproved', /아직 참가 확정되지 않았습니다/);
    for (const name of ['conflict', 'cancelled', 'missing', 'unapproved']) assert.equal(await offersFulfil(name), false, `${name}: a blocked prize never offers 수령 처리`);
    assert.equal(await row('numeric').locator('[data-reward-press="receive"]').isEnabled(), true, 'one legacy numeric participant remains actionable');
    await row('numeric').getByText(ws.participants[6].name, { exact: false }).first().waitFor();
    assert.equal(await row('valid').locator('[data-reward-press="receive"]').isEnabled(), true);
    assert.equal(await row('conflict').getByRole('link', { name: /참가자 보기$/ }).getAttribute('href'), `/console/events/${encodeURIComponent(f.eventId)}/participants?query=${encodeURIComponent(ws.participants[0].name)}`);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.addScriptTag({ content: axeSource });
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact))), []);
      await page.screenshot({ path: path.join(out, `after-${width}.png`), fullPage: true });
    }
    const reviewPage = await context.newPage();
    await reviewPage.goto(`${f.baseUrl}/console/events/${f.eventId}/rewards`, { waitUntil: 'networkidle' });
    const reviewLink = reviewPage.locator('[data-reward="reward-conflict"]').getByRole('link', { name: /참가자 보기$/ });
    await reviewLink.focus(); await reviewPage.keyboard.press('Enter');
    await reviewPage.getByRole('heading', { level: 1, name: menuTitle('participants'), exact: true }).waitFor();
    // This fixture deliberately holds one participant with a numeric id, which the roster refuses to
    // list as complete; the link's job here is to land on that person's search, not to render rows.
    assert.equal(new URL(reviewPage.url()).searchParams.get('query'), ws.participants[0].name, 'the link opens the roster at that person');

    await row('race').locator('[data-reward-press="receive"]').click();
    const ask = await atStep(page, 'ask');
    const yes = ask.getByRole('button', { name: '수령 처리', exact: true });
    await yes.click();
    await ask.getByRole('alert').filter({ hasText: /그사이 다른 곳에서 바뀌었습니다/ }).waitFor();
    assert.deepEqual(refusals, Array(lost ? 2 : 1).fill([409, 'REWARD_PARTICIPANT_CHANGED']), 'the server itself refuses the stale handover');
    assert.equal(new Set(attempts).size, 1, 'a lost refusal is asked again with the same request');
    assert.equal((await read()).rewards.find(reward => reward.id === 'reward-race').status, 'READY');
    // 다시 누르면 새로 읽은 상태를 보고, 이번에는 보내지 않고 까닭을 말한다.
    const sentSoFar = attempts.length;
    await yes.click();
    await ask.getByRole('alert').filter({ hasText: /신청 상태와 취소 기록이 서로 다릅니다/ }).waitFor();
    assert.equal(attempts.length, sentSoFar);
    await ask.getByRole('button', { name: '취소', exact: true }).click();
    await reason('race', /신청 상태와 취소 기록이 서로 다릅니다/);
    assert.equal(await offersFulfil('race'), false);

    await row('valid').locator('[data-reward-press="receive"]').click();
    const handover = await atStep(page, 'ask');
    const [completed] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/commands') && r.request().method() === 'POST'),
      handover.getByRole('button', { name: '수령 처리', exact: true }).click(),
    ]);
    assert.equal(completed.status(), 200);
    await handover.waitFor({ state: 'detached' });
    await row('valid').getByText('수령 완료', { exact: true }).waitFor();
    assert.equal((await read()).rewards.find(reward => reward.id === 'reward-valid').status, 'RECEIVED');
    assert.deepEqual(errors, []);
    console.log('reward cancellation conflict: passed');
  } finally { if (browser) await browser.close(); await f.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
