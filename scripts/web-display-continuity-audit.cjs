'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { source: axeSource } = require('axe-core');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

async function main() {
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'display-continuity'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  const { baseUrl, eventId, slug } = fixture;
  const endpoint = `/api/events/${eventId}/commands`;
  const publicUrl = `${baseUrl}/api/public/events/${slug}`;
  const run = async (command, payload) => {
    const result = await fixture.helpers.requestJson(fixture.harness.baseUrl, endpoint, {
      cookie: fixture.manager.cookie, method: 'POST', body: { commandId: randomUUID(), command, payload },
    });
    assert.ok(result.status >= 200 && result.status < 300, `${command}: ${result.status}`);
    return result.json;
  };
  let browser;
  try {
    const first = (await run('notice.save', { title: '동문 입장 안내', body: '동문 데스크에서 티켓을 확인합니다.', published: true })).notice;
    const second = (await run('notice.save', { title: '파트너 세션 안내', body: '두 번째 세션은 그랜드홀에서 열립니다.', published: true })).notice;
    // 아무것도 띄우지 않으면 시간표와 행사장이 번갈아 나온다. 게시만 한 공지는 TV에 나오지 않는다(owner 2026-12-28).
    await run('program.save', { title: '개회사', date: '', start: '10:00', end: '10:30', place: '그랜드홀', description: '', published: true });
    await run('venue.save', { name: '한빛 컨벤션', address: '', published: true });
    const draw = (await run('module.save', { type: 'draw', title: '파트너 무대 럭키드로우' })).module;
    await run('module.status', { id: draw.id, status: 'OPEN' });
    await run('display.set', { type: 'idle' });

    browser = await launchBrowser();
    const publicContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    const screen = await publicContext.newPage();
    const heading = screen.locator('.display-frame h2');
    const inactive = screen.getByRole('heading', { name: '행사장 화면 출력이 꺼져 있습니다', exact: true });
    await screen.goto(`${baseUrl}/screen/${slug}`, { waitUntil: 'networkidle' });
    await heading.waitFor();
    const initial = await heading.innerText();
    const observedAt = Date.now();
    const usual = ['시간표', '오시는 길'];
    assert.ok(usual.includes(initial), initial);
    const [fast] = await Promise.all([screen.waitForResponse(response => response.url() === publicUrl), screen.waitForTimeout(1400)]);
    assert.equal(fast.status(), 200);
    await fast.finished();
    const afterFastPoll = await heading.innerText();
    const fastPollKeptFrame = initial === afterFastPoll;
    if (process.argv.includes('--before')) await screen.screenshot({ path: path.join(out, 'rotation-baseline.png') });
    else {
      assert.equal(fastPollKeptFrame, true, 'a draw poll must not advance the ordinary frame');
      await screen.waitForFunction(previous => document.querySelector('.display-frame h2')?.textContent !== previous, initial, { timeout: 7000 });
      assert.ok(Date.now() - observedAt >= 4000, 'ordinary rotation must allow time to read');
      const lastFrame = await heading.innerText();
      assert.ok(usual.includes(lastFrame) && lastFrame !== initial, lastFrame);
      for (const notice of [first, second]) assert.equal(await screen.getByText(notice.title, { exact: true }).count(), 0, 'a notice that was only published stays on phones');
      await screen.route(publicUrl, route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }), { times: 1 });
      const staleFrame = screen.getByRole('status').filter({ hasText: '마지막 화면입니다' });
      await staleFrame.waitFor();
      assert.equal(await heading.innerText(), lastFrame);
      // The screen has no refresh button: its own next poll recovers it.
      await staleFrame.waitFor({ state: 'hidden' });
      assert.equal(await heading.innerText(), lastFrame, 'recovering must not immediately advance the last good frame');
    }

    await run('display.set', { type: 'notice', noticeId: first.id });
    await screen.getByRole('heading', { name: first.title, exact: true }).waitFor();
    // 화면 출력을 끄고 켜는 스위치는 콘솔에 없다(owner 2026-12-28). 예전에 꺼 둔 행사는 그대로 꺼져 있고, 무엇이든 띄우면 서버가 켠다.
    const switchOff = async () => {
      const { event } = await (await screen.request.get(publicUrl)).json();
      const kept = ['draw', 'poll', 'reward', 'venue'];
      await run('event.features', { features: kept, ...(Array.isArray(event.features) ? { expectedFeatures: event.features } : {}) });
    };
    await switchOff();
    await screen.bringToFront();
    const disabledProjection = await screen.request.get(publicUrl);
    const disabledSelection = (await disabledProjection.json()).workspace.display.type;
    if (process.argv.includes('--before')) {
      await screen.waitForResponse(response => response.url() === publicUrl);
      await screen.screenshot({ path: path.join(out, 'disabled-baseline.png') });
      console.log(JSON.stringify({ fastPollKeptFrame, disabledSelection, outputStopped: await inactive.isVisible() }));
      assert.ok(fastPollKeptFrame && disabledSelection === 'idle' && await inactive.isVisible(), 'baseline still advances ordinary slides early or projects disabled output');
      return;
    }
    assert.equal(disabledSelection, 'idle');
    await inactive.waitFor();
    assert.equal(await heading.count(), 0);
    assert.equal(await screen.getByText(first.body, { exact: true }).count(), 0);
    await screen.evaluate(axeSource);
    for (const width of [320, 390, 1280]) {
      await screen.setViewportSize({ width, height: 844 });
      assert.ok(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.deepEqual(await screen.evaluate(async () => (await window.axe.run()).violations.map(item => item.id)), []);
      if (width !== 320) await screen.screenshot({ path: path.join(out, `output-disabled-${width}.png`) });
    }
    await screen.route(publicUrl, route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }), { times: 1 });
    await screen.getByRole('status').filter({ hasText: '마지막으로 확인한 상태입니다' }).waitFor();
    assert.equal(await heading.count(), 0, 'an unavailable read must keep disabled output off');
    await screen.getByRole('status').filter({ hasText: '마지막으로 확인한 상태입니다' }).waitFor({ state: 'hidden' });
    assert.equal(await inactive.isVisible(), true);
    await run('display.set', { type: 'notice', noticeId: first.id });
    await screen.bringToFront();
    await screen.getByRole('heading', { name: first.title, exact: true }).waitFor();
    await screen.screenshot({ path: path.join(out, 'output-restored-1280.png') });
    await run('event.stage', { stage: 'ENDED' });
    const ended = await (await screen.request.get(publicUrl)).json();
    assert.equal(ended.event.stage, 'ENDED');
    assert.equal(ended.workspace.display.noticeId, first.id);
    await run('form.close', {});
    await run('module.status', { id: draw.id, status: 'CLOSED' });
    await run('event.stage', { stage: 'ARCHIVED' });
    await screen.getByRole('heading', { name: '행사를 찾을 수 없습니다', exact: true }).waitFor();
    assert.equal(await heading.count(), 0);
    console.log('Fast draw reads keep the normal frame, switched-off output stays off until something is shown again, and archive removes the frame.');
  } finally {
    await browser?.close();
    await fixture.close();
  }
}

main().catch(error => {
  console.error(String(error?.message || error).split('\n')[0].replace(/https?:\/\/[^\s]+/g, '[url]'));
  process.exitCode = 1;
});
