'use strict';
// 취소 기록과 신청 상태가 어긋난 사람에게는 메시지가 가지 않는다: 어디에서 고르든 빠지고, 명단에서 확인할 수 있으며,
// 마지막 확인을 보는 사이에 그렇게 된 사람도 보내지 않고 다시 묻는다. 연습 기록만 남긴다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { source: axeSource } = require('axe-core');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, closeDone, menuTitle, openSend, pickAnswer, pressSend, walkSend } = require('./ui-journey-helpers.cjs');

const CREATE = ['message.create', 'message.create-reviewed', 'message.create-charset-reviewed'];
const BODY = '작성한 내용은 보존됩니다.';

(async () => {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-conflict'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser, page;
  try {
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const write = (payload) => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(payload)]);
    const ws = await read(), [conflict, valid, other] = ws.participants.filter((person) => person.status === 'APPROVED');
    assert.ok(conflict && valid && other, 'three approved people');
    const approved = ws.participants.filter((person) => person.status === 'APPROVED').length;
    conflict.cancelled = true;
    const reservationId = 'synthetic-conflict-reservation';
    ws.messages.unshift({ id: reservationId, title: '합성 예약', body: '합성 안내', channel: 'SMS', status: 'SCHEDULED', simulate: false,
      scheduled: new Date(Date.now() + 3600000).toISOString(), scheduleMode: 'MANUAL', recipientIds: [conflict.id],
      recipientSnapshot: [{ id: conflict.id, name: conflict.name, phone: conflict.phone }], deliveries: [{ participantId: conflict.id, status: 'WAITING' }] });
    await write(ws);
    const detailed = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1`, { cookie: f.manager.cookie });
    assert.equal(detailed.json.state.messageSchedule.blocked.find((item) => item.id === reservationId)?.reason, 'RECIPIENT_CHANGED');
    assert.equal(detailed.json.state.recipientReviewVersions[conflict.id], undefined);
    const summary = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageAttentionSummary=1`, { cookie: f.manager.cookie });
    assert.equal(summary.json.state.messageAttentionSummary.blocked, true, 'navigation must show that the reservation needs attention');

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage(); page.setDefaultTimeout(12000);
    const errors = [], creates = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    page.on('request', (request) => {
      if (request.method() !== 'POST' || !request.url().endsWith('/commands')) return;
      const body = request.postDataJSON();
      if (CREATE.includes(body.command)) { assert.equal(body.payload.simulate, true, 'the browser audit must not submit a real message'); creates.push(body); }
    });
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    const assess = async (name) => {
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${name} ${width}`);
        await page.addScriptTag({ content: axeSource });
        assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document)).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)), [], `${name} ${width}`);
        await page.screenshot({ path: path.join(out, `${name}-${width}.png`) });
      }
    };

    // 직접 고를 때: 모두에게에도, 이름으로 찾아도 나오지 않는다.
    await page.goto(`${base}/messages`, { waitUntil: 'networkidle' });
    await openSend(page); await walkSend(page, { body: BODY }, { until: 'who' });
    assert.match(await page.locator('[data-choice="approved"]').innerText(), new RegExp(`${approved - 1}명`), 'everyone approved, without the one whose records disagree');
    await pickAnswer(page, 'who', 'pick');
    const roster = await atStep(page, 'people');
    await roster.getByRole('searchbox', { name: '받을 사람 찾기', exact: true }).fill(conflict.name);
    assert.equal(await roster.locator(`[data-person="${conflict.id}"]`).count(), 0, 'cannot be picked');

    // 명단에서 골라 넘어왔을 때: 빼고 묻고, 뺐다고 말한다.
    await page.goto(`${base}/messages?send=1&to=${encodeURIComponent(conflict.id)},${encodeURIComponent(valid.id)}`, { waitUntil: 'networkidle' });
    const first = await atStep(page, 'way');
    await first.getByText(`명단에서 고른 ${valid.name}에게 보냅니다. 신청을 취소했거나 명단에 없는 1명은 뺐습니다.`, { exact: false }).waitFor();
    assert.equal((await first.innerText()).includes(conflict.name), false);
    await assess('left-out');

    // 까닭은 명단에서 본다.
    const list = await context.newPage(); list.setDefaultTimeout(12000);
    await list.goto(`${base}/participants?ticket=review`, { waitUntil: 'networkidle' });
    await list.getByRole('heading', { level: 1, name: menuTitle('participants'), exact: true }).waitFor();
    await list.getByText(conflict.name, { exact: true }).first().waitFor();
    await list.getByText('취소 기록 확인 필요', { exact: true }).first().waitFor();
    await list.close();

    // 마지막 확인을 보는 사이에 고른 사람이 그렇게 됐다: 서버가 거절하고, 화면이 다시 묻는다.
    await walkSend(page, { body: BODY });
    const changed = await read(); changed.participants.find((person) => person.id === valid.id).cancelled = true; await write(changed);
    const [refused] = await Promise.all([page.waitForResponse((response) => response.url().endsWith('/commands') && response.request().method() === 'POST'),
      page.locator('[data-step="ok"]').getByRole('button', { name: '연습 기록 남기기', exact: true }).click()]);
    assert.equal(refused.status(), 409, 'a new cancellation conflict invalidates the final review');
    const last = await atStep(page, 'ok');
    await last.getByRole('alert').filter({ hasText: '그사이 참가자 정보가 바뀌어 보내지 않았습니다.' }).waitFor();
    await last.getByRole('button', { name: '받는 사람 다시 고르기', exact: true }).waitFor();
    assert.equal(await last.getByRole('button', { name: '연습 기록 남기기', exact: true }).isDisabled(), true, 'nobody is left to send to');
    assert.equal((await read()).messages.length, ws.messages.length, 'the refused request creates no campaign');
    await assess('refused');
    await last.getByRole('button', { name: '받는 사람 다시 고르기', exact: true }).click();
    await walkSend(page, { who: 'pick', people: [other.id] });
    assert.ok((await page.locator('[data-message-look]').innerText()).includes(BODY), 'the words are still there');
    await pressSend(page, '연습 기록 남기기'); await closeDone(page);
    assert.equal(creates.length, 2); assert.deepEqual(creates[1].payload.ids, [other.id]); assert.equal(creates[1].payload.body, BODY);
    assert.notEqual(creates[1].commandId, creates[0].commandId, 'a changed answer is a new request');
    assert.deepEqual(errors, []);
    console.log('message cancellation conflict: passed');
  } catch (error) { if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); throw error; }
  finally { if (browser) await browser.close(); await f.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
