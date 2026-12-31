'use strict';
// 문자로 보낼 수 없는 글자(그림 글자 등): 적는 자리에서 알리고 지워 주며, 이름에 든 사람은 빼고 보낼 수 있고, 예약 뒤에 생기면 보내지 않고 멈춘다.
// Synthetic event and loopback provider only. No external messages are sent.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, closeDone, confirmAction, openCampaignDetail, pickAnswer, pressSend, pressStep, walkSend } = require('./ui-journey-helpers.cjs');
const axe = require('axe-core').source;
let phase = 'setup';
(async () => {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Private capture root required');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-charset');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const calls = [];
  const mock = http.createServer((req, res) => {
    let raw = ''; req.on('data', chunk => raw += chunk); req.on('end', () => {
      calls.push({ path: req.url, body: raw ? JSON.parse(raw) : null });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(req.url.startsWith('/messages/v4/send-many/detail')
        ? { failedMessageList: [], groupInfo: { groupId: 'SYNTHETIC-GROUP' } }
        : { messageList: {}, limit: 20, startKey: null }));
    });
  });
  await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
  let f, browser, page;
  try {
    f = await startAuditFixture({ fixtureSolapiHost: `http://127.0.0.1:${mock.address().port}`, fixtureSolapiKakao: true });
    const getWorkspace = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const saveWorkspace = async ws => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(ws)]);
    const [person, other] = (await getWorkspace()).participants.filter(item => item.status === 'APPROVED'); assert.ok(person && other);
    const rename = async name => { const ws = await getWorkspace(); ws.participants.find(item => item.id === person.id).name = name; await saveWorkspace(ws); };
    const command = (name, payload) => f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { method: 'POST', cookie: f.manager.cookie, body: { commandId: crypto.randomUUID(), command: name, payload } });
    const made = await command('template.save', { name: '합성 알림톡', channel: 'ALIMTALK', body: '행사에 오신 것을 환영합니다 🎉', solapiTemplateId: 'KAFIXTURE_ONLY' });
    assert.ok(made.status >= 200 && made.status < 300, JSON.stringify(made.json)); const template = made.json.template;
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage(); page.setDefaultTimeout(12000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const base = `${f.baseUrl}/console/events/${f.eventId}/messages`;
    const providerCalls = () => calls.filter(call => call.path.startsWith('/messages/v4/send-many/detail'));
    /** 명단에서 고르고 넘어온 창. 문자를 직접 쓰는 칸까지 간다. */
    const open = async (...people) => { await page.goto(`${base}?send=1&to=${(people.length ? people : [person]).map(item => encodeURIComponent(item.id)).join(',')}`, { waitUntil: 'networkidle' }); await atStep(page, 'way'); };
    const write = async (body, ...people) => { await open(...people); await pickAnswer(page, 'way', 'SMS'); await pickAnswer(page, 'what', 'own'); const field = (await atStep(page, 'text')).locator('textarea'); await field.fill(body); return field; };
    const windowAlert = text => page.locator('[data-step-dialog]').getByRole('alert').filter({ hasText: text });
    const button = name => page.locator('[data-step-dialog]').getByRole('button', { name, exact: true });
    const look = () => page.locator('[data-message-look]').innerText();
    const accessible = async name => {
      await page.addScriptTag({ content: axe });
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `${name} ${width}: no horizontal overflow`);
        assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), [], `${name} ${width}`);
        await page.screenshot({ path: path.join(out, `${name}-${width}.png`) });
      }
      await page.setViewportSize({ width: 390, height: 844 });
    };

    phase = 'the writing window names the letters and takes them out';
    const field = await write('환영합니다 🎉');
    const warned = windowAlert('문자로 보낼 수 없는 글자(그림 글자 등)가 있습니다.'); await warned.waitFor();
    assert.equal(await button('다음').isDisabled(), true); assert.equal(await field.inputValue(), '환영합니다 🎉');
    await accessible('body-warning');
    const visible = await warned.boundingBox();
    assert.ok(visible && visible.y >= 0 && visible.y + visible.height <= 844, 'the reason is on screen with the words on a phone');
    await button('그 글자만 지우기').click(); await warned.waitFor({ state: 'detached' });
    assert.equal((await field.inputValue()).trim(), '환영합니다'); assert.equal(providerCalls().length, 0);

    phase = 'an old server refuses without losing the words';
    await pressStep(page, 'text', '다음'); await pickAnswer(page, 'when', 'now'); await atStep(page, 'ok');
    await page.route('**/api/events/*/commands', async route => (route.request().postDataJSON()?.command === 'message.create-charset-reviewed'
      ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: '지원하지 않는 명령입니다.' }) }) : route.continue()));
    await button('보내기').click(); await windowAlert('지원하지 않는 명령입니다.').waitFor();
    assert.match(await look(), /환영합니다/); assert.equal(await button('보내기').isEnabled(), true, 'the same answers can be tried again'); assert.equal(providerCalls().length, 0);
    await page.unroute('**/api/events/*/commands');

    phase = 'a name that cannot be written in a text';
    await rename('합성 🎉');
    await write('{{이름}}님 환영합니다', person, other); await pressStep(page, 'text', '다음'); await pickAnswer(page, 'when', 'now'); await atStep(page, 'ok');
    await windowAlert('이름에 문자로 보낼 수 없는 글자가 있는 사람이 1명 있습니다: 합성 🎉.').waitFor();
    assert.equal(await button('보내기').isDisabled(), true); await accessible('name-warning');
    await button('1명 빼기').click(); await page.locator('[data-step-dialog]').getByRole('alert').waitFor({ state: 'detached' });
    assert.match(await page.locator('[data-step="ok"]').innerText(), new RegExp(`${other.name}`)); assert.equal(await button('보내기').isEnabled(), true);
    // 화면이 놓쳐도 서버가 막는다.
    const versions = (await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/bootstrap?messageRecipientReview=1`, { cookie: f.manager.cookie })).json.state.recipientReviewVersions;
    const refused = await command('message.create-charset-reviewed', { ids: [person.id], expectedRecipientVersions: [versions[person.id]], channel: 'SMS', title: '합성 이름', body: '{{이름}}님 환영합니다', simulate: false });
    assert.equal(refused.status, 409, JSON.stringify(refused.json)); assert.equal(refused.json.code, 'SMS_CHARSET_UNSUPPORTED'); assert.equal(providerCalls().length, 0);

    phase = 'Alimtalk goes out alone when its text copy cannot';
    await open(); await pickAnswer(page, 'way', 'ALIMTALK'); await pickAnswer(page, 'what', template.id); await pickAnswer(page, 'when', 'now'); await pickAnswer(page, 'fallback', 'yes'); await atStep(page, 'ok');
    await windowAlert('문자로 대신 보낼 수 없는 글자가 있습니다.').waitFor(); assert.equal(await button('보내기').isDisabled(), true);
    await button('「알림톡이 안 가면」 바꾸기').focus(); await page.keyboard.press('Enter');
    await (await atStep(page, 'fallback')).locator('[data-choice="no"]').focus(); await page.keyboard.press('Space');
    const last = await atStep(page, 'ok'); await last.getByText('보내지 않습니다', { exact: true }).waitFor(); assert.equal(await last.getByRole('alert').count(), 0);
    await accessible('alimtalk-only');
    await pressSend(page, '보내기'); await closeDone(page);
    assert.equal(providerCalls().length, 1); const sent = providerCalls()[0].body.messages[0];
    assert.equal(sent.type, 'ATA'); assert.equal(sent.kakaoOptions.disableSms, true); assert.ok(sent.text.includes('🎉'));

    phase = 'a reservation is checked again before it goes';
    await rename('합성 참가자');
    const [date, time] = new Date(Date.now() + (9 * 60 + 10) * 60000).toISOString().slice(0, 16).split('T');
    await write('{{이름}}님 행사 안내'); await pressStep(page, 'text', '다음'); await walkSend(page, { when: 'date', date, time });
    await pressSend(page, '예약하기'); await closeDone(page);
    assert.equal(providerCalls().length, 1, 'reservation does not send');
    const scheduled = (await getWorkspace()).messages.find(item => item.status === 'SCHEDULED' && item.body === '{{이름}}님 행사 안내'); assert.ok(scheduled);
    await rename('합성 🎉'); await page.reload({ waitUntil: 'networkidle' });
    const detail = await openCampaignDetail(page, scheduled.id);
    await detail.getByText('1명에게 갈 문자에 보낼 수 없는 글자가 있습니다. 「고치기」를 눌러 내용을 고쳐 주세요.', { exact: true }).waitFor();
    assert.equal(await detail.getByRole('button', { name: '지금 보내기', exact: true }).count(), 0, 'a blocked reservation cannot be pushed out');
    assert.equal(await detail.getByRole('button', { name: '고치기', exact: true }).count(), 1, 'the button the reason names is there');
    assert.equal(providerCalls().length, 1, 'reviewing a blocked reservation never sends'); await accessible('scheduled-blocked');

    phase = 'cancel the blocked reservation and send its words anew';
    await detail.getByRole('button', { name: '예약 취소', exact: true }).click(); await confirmAction(page, '예약 취소');
    await page.locator(`[id="campaign-${scheduled.id}"][data-history-row="CANCELLED"]`).waitFor({ state: 'attached' });
    const cancelled = (await getWorkspace()).messages.find(item => item.id === scheduled.id);
    assert.equal(cancelled.status, 'CANCELLED'); assert.equal(cancelled.smsTextReloadSafe, true); assert.equal(cancelled.smsTextProblemCount, 1);
    await (await openCampaignDetail(page, scheduled.id)).getByRole('button', { name: '이 내용으로 새로 보내기', exact: true }).click();
    // 내용만 가져온다: 받는 사람은 다시 고르고, 바로 나가지 않는다.
    assert.equal(await (await atStep(page, 'who')).locator('[aria-pressed="true"]').count(), 0);
    await walkSend(page, { who: 'pick', people: [other.id] }); assert.match(await look(), new RegExp(`${other.name}님 행사 안내`));
    assert.equal(providerCalls().length, 1, 'writing anew never sends');

    phase = 'uncertain cancellation stays read-only';
    const uncertain = await getWorkspace(); const unknownId = `synthetic-unknown-${crypto.randomUUID()}`, failedUnknownId = `synthetic-failed-unknown-${crypto.randomUUID()}`;
    uncertain.messages.unshift({ id: unknownId, title: '합성 접수 불확실', channel: 'SMS', body: '이전 합성 문구', status: 'CANCELLED',
      recipientIds: [person.id], scheduled: new Date(Date.now() + 3600000).toISOString(), simulate: false,
      deliveryUnconfirmed: true, providerSubmission: { id: 'SYNTHETIC-PENDING', kind: 'HTTP' }, deliveries: [], at: new Date().toISOString() });
    uncertain.messages.unshift({ id: failedUnknownId, title: '합성 실패 접수 불확실', channel: 'SMS', body: '실패한 합성 문구', status: 'FAILED',
      recipientIds: [person.id], simulate: false, deliveryUnconfirmed: true, providerSubmission: { id: 'SYNTHETIC-PENDING-2', kind: 'HTTP' }, deliveries: [], at: new Date().toISOString() });
    await saveWorkspace(uncertain);
    await page.goto(base, { waitUntil: 'networkidle' });
    for (const [title, words] of [['합성 접수 불확실', '이전 합성 문구'], ['합성 실패 접수 불확실', '실패한 합성 문구']]) {
      const unknown = await openCampaignDetail(page, title);
      await unknown.getByText('이미 나갔을 수 있으니 같은 안내를 다시 보내지 말고 발송 업체의 발송 내역에서 확인해 주세요.', { exact: false }).waitFor();
      assert.equal(await unknown.getByRole('button', { name: /^(지금 보내기|다시 보내기|도착 결과 확인)$/ }).count(), 0, `${title}: nothing sends it again, and no missing button is named`);
      await unknown.getByText(words, { exact: true }).waitFor();
    }
    assert.equal(providerCalls().length, 1);

    phase = 'a connection that does not know the letter rule';
    await rename('합성 참가자');
    let genericProjection = false;
    await page.route('**/api/**', async route => {
      if (!new URL(route.request().url()).pathname.endsWith('/bootstrap')) return route.continue();
      const response = await route.fetch(); const body = await response.json(); const state = body.state || body;
      if (state.integrations) { state.integrations = { ...state.integrations, provider: 'http' }; genericProjection = true; }
      await route.fulfill({ response, json: body });
    });
    await write('일반 연결 안내 🎉');
    assert.equal(genericProjection, true, 'the synthetic HTTP integration projection must actually reach the UI');
    // 글자 규칙을 모르는 연결에서는 막지 않고, 마지막 확인까지 간다.
    assert.equal(await page.locator('[data-step-dialog]').getByRole('alert').count(), 0);
    await pressStep(page, 'text', '다음'); await walkSend(page); assert.match(await look(), /일반 연결 안내 🎉/); assert.equal(await button('보내기').isEnabled(), true);
    assert.equal(providerCalls().length, 1, 'generic authoring check does not send');
    assert.deepEqual(errors, []);
    console.log('Message charset UI: words, old server, names, Alimtalk alone, reservation recheck, keyboard, widths and axe passed.');
  } catch (error) { if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); console.error('Failed phase:', phase); throw error; }
  finally { if (browser) await browser.close(); if (f) await f.close(); await new Promise(resolve => mock.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
