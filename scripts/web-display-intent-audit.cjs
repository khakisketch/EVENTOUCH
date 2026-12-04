'use strict';

// Exercise the public viewer against the isolated API, never an actual venue screen.
const { ensureCaptureDir } = require('./capture-dir.cjs');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

async function main() {
  const f = await startAuditFixture();
  let browser;
  try {
    const api = (path, options) => f.helpers.requestJson(f.harness.baseUrl, path, { cookie: f.manager.cookie, ...options });
    const commands = `/api/events/${f.eventId}/commands`;
    const write = async (command, payload, status = null) => {
      const r = await api(commands, { method: 'POST', body: { commandId: randomUUID(), command, payload } });
      if (status !== null) assert.equal(r.status, status); else assert.ok(r.status >= 200 && r.status < 300, `${command}: HTTP ${r.status}`);
      return r.json;
    };
    const workspace = async () => {
      const r = await api(`/api/events/${f.eventId}/bootstrap`, { method: 'GET' });
      assert.equal(r.status, 200);
      return r.json.state.workspaces[f.eventId];
    };
    const snapshot = async () => {
      const d = (await workspace()).display || {};
      return { type: d.type || 'idle', moduleId: d.moduleId || '', noticeId: d.noticeId || '', drawId: d.drawId || '', at: d.at || '', hidden: d.hidden === true };
    };
    await write('event.features', { features: ['screen', 'quiz', 'poll'] });
    const quiz = (await write('module.save', { type: 'quiz', title: '관객 검증 문제', options: ['O', 'X'], answer: 'O' })).module;
    const poll = (await write('module.save', { type: 'poll', title: '관객 검증 투표', options: ['첫째', '둘째'] })).module;
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
    const viewer = await context.newPage();
    const errors = [];
    viewer.on('pageerror', (e) => errors.push(e.message));
    viewer.setDefaultTimeout(30000);
    await viewer.goto(`${f.baseUrl}/screen/${f.slug}`);
    const initial = await snapshot();
    await write('module.status', { id: quiz.id, status: 'OPEN', showOnScreen: true, expectedDisplay: initial });
    assert.equal((await snapshot()).moduleId, quiz.id, 'starting with output must also select the quiz');
    await viewer.getByText('관객 검증 문제', { exact: true }).waitFor();
    await write('module.status', { id: poll.id, status: 'OPEN', showOnScreen: true, expectedDisplay: initial }, 409);
    assert.equal((await workspace()).modules.find(m => m.id === poll.id).status, 'DRAFT');
    const quizScreen = await snapshot();
    await write('module.status', { id: poll.id, status: 'OPEN' });
    assert.deepEqual(await snapshot(), quizScreen);
    await write('module.status', { id: quiz.id, status: 'CLOSED' });
    await viewer.getByText('정답 공개 전입니다', { exact: true }).waitFor();
    const mask = () => viewer.getByRole('img', { name: '관객 화면 가림' });
    const operators = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await operators.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const consolePage = await operators.newPage();
    consolePage.on('pageerror', e => errors.push(e.message));
    async function openControl() {
      // W38: the entry is the left menu row; below the rail breakpoint it sits inside the menu.
      if (consolePage.viewportSize().width < 900) { await consolePage.waitForLoadState('networkidle'); await consolePage.getByRole('button', { name: /메뉴/ }).first().click(); }
      await consolePage.getByRole('button', { name: '대형 화면', exact: true }).click();
      return consolePage.getByRole('dialog', { name: '대형 화면', exact: true });
    }
    async function pressMask(dialog, hidden) {
      const [result] = await Promise.all([
        consolePage.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === commands && r.request().postDataJSON()?.payload?.hidden === hidden),
        dialog.getByRole('button', { name: hidden ? '화면 가리기' : '화면 복원', exact: true }).click(),
      ]);
      assert.equal(result.status(), 200, 'operator mask or restore was accepted');
    }
    await consolePage.goto(`${f.baseUrl}/console/events/${f.eventId}/programs`);
    const desktopDrawer = await openControl();
    await pressMask(desktopDrawer, true);
    await mask().waitFor();
    assert.equal(await consolePage.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    if (process.env.EVENTOUCH_CAPTURE_ROOT) await consolePage.screenshot({path: require('node:path').join(ensureCaptureDir(process.env.EVENTOUCH_CAPTURE_ROOT), 'control-1440.png')});
    await write('module.reveal', { id: quiz.id });
    await viewer.reload();
    await mask().waitFor();
    assert.equal(await viewer.getByText('정답 공개', { exact: true }).count(), 0);
    const publicRead = `${f.baseUrl}/api/public/events/${f.slug}`;
    let sawFailure;
    const failedPoll = new Promise(resolve => { sawFailure = resolve; });
    await viewer.route(publicRead, async route => { await route.abort('internetdisconnected'); sawFailure(); });
    await consolePage.setViewportSize({ width: 390, height: 844 });
    await consolePage.goto(`${f.baseUrl}/console/events/${f.eventId}/participants`);
    const mobileDrawer = await openControl();
    await pressMask(mobileDrawer, false);
    assert.equal(await consolePage.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    if (process.env.EVENTOUCH_CAPTURE_ROOT) await consolePage.screenshot({path: require('node:path').join(ensureCaptureDir(process.env.EVENTOUCH_CAPTURE_ROOT), 'control-390.png')});
    await Promise.race([failedPoll, new Promise((_, reject) => { const t = setTimeout(() => reject(new Error('no audience poll while offline')), 15000); t.unref(); })]);
    assert.ok(await mask().isVisible(), 'offline viewer keeps its last confirmed masked frame');
    await viewer.unroute(publicRead);
    await viewer.getByText('정답 공개', { exact: true }).waitFor();
    assert.equal(await viewer.locator('[data-quiz-slot="value"]').innerText(), 'O');
    assert.equal((await snapshot()).moduleId, quiz.id);
    assert.equal((await workspace()).modules.find(m => m.id === poll.id).status, 'OPEN');
    const peerId = `screen-operator-${f.suffix}`;
    await f.helpers.insertAccount(f.harness.database, { id: peerId, role: 'MANAGER', orgId: f.helpers.LEGACY_ORG, name: '검증 운영자', email: `${peerId}@example.test` });
    await f.helpers.insertMembership(f.harness.database, peerId, f.eventId, ['all']);
    const peerCookie = await f.helpers.sessionCookie(f.harness, peerId);
    const expectedDisplay = await snapshot();
    const switchTo = (cookie, payload) => api(commands, { method: 'POST', cookie, body: {
      commandId: randomUUID(), command: 'display.set', payload: { ...payload, expectedDisplay },
    } });
    const [rotation, vote] = await Promise.all([
      switchTo(f.manager.cookie, { type: 'idle' }),
      switchTo(peerCookie, { type: 'poll', moduleId: poll.id }),
    ]);
    assert.deepEqual([rotation.status, vote.status].sort((a,b) => a-b), [200, 409], 'only one operator can replace the reviewed screen');
    assert.equal((await snapshot()).type, rotation.status === 200 ? 'idle' : 'poll');
    assert.deepEqual(errors, []);
    console.log('PASS: atomic start, independent start, closed quiz, persisted mask, reconnect to latest answer, concurrent operators');
  } finally { try { await browser?.close(); } finally { await f.close(); } }
}

if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
