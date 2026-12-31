'use strict';
// 누구에게 보내는지: 이름·그룹·상태로 찾아 고르고, 찾는 말을 바꿔도 고른 사람이 남으며, 마지막에 본 그 사람들에게만 기록이 남는다.
// 옛 기록을 다시 쓸 때와 보관한 행사도 본다. 만드는 것은 모두 연습 기록이다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, closeCampaignDetail, closeDone, openCampaignDetail, openSend, openTemplatesPage, pickAnswer, pickPeople, pressSend, setPractice, walkSend } = require('./ui-journey-helpers.cjs');
const axeSource = require('axe-core').source;

const CREATE = ['message.create', 'message.create-reviewed', 'message.create-charset-reviewed'];
let phase = 'setup';

(async () => {
  const out = process.env.EVENTOUCH_CAPTURE_ROOT ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-targeting') : defaultCaptureDir(`message-targeting-${runStamp()}`);
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser, page;
  const checks = [], errors = [], commands = [];
  const created = () => commands.filter((row) => CREATE.includes(row.command));
  const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const send = (command, payload) => f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload } });
  const call = async (command, payload) => { const result = await send(command, payload); assert.ok(result.status >= 200 && result.status < 300, `${command}: ${result.status}`); return result.json; };
  try {
    const ws = await read(), people = ws.participants;
    const groups = ['파트너', '파트너', '스피커', '', '파트너', '일반', '파트너', '일반'];
    ws.groups = ['일반', '파트너', '스피커'];
    people.forEach((person, index) => { person.group = groups[index % groups.length]; person.status = index === 4 ? 'PENDING' : index === 5 ? 'WAITLIST' : index === 6 ? 'CANCELLED' : 'APPROVED'; });
    ws.messages.unshift({ id: `legacy-mms-${crypto.randomUUID()}`, title: '합성 이전 MMS', body: '예전 사진 안내 문구입니다.', channel: 'MMS', status: 'FAILED', recipientIds: [people[0].id], simulate: true, at: new Date().toISOString(), deliveries: [] });
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(ws)]);
    const template = (await call('template.save', { name: '합성 승인 문구', channel: 'ALIMTALK', body: '{{이름}}님, {{행사명}} 참여를 안내합니다.', solapiTemplateId: 'KAFIXTURE_ONLY' })).template;
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const open = async (address) => {
      const old = page;
      page = await context.newPage(); page.setDefaultTimeout(12000);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('dialog', (dialog) => dialog.accept());
      page.on('request', (request) => {
        if (request.method() !== 'POST' || !request.url().endsWith('/commands')) return;
        const body = request.postDataJSON();
        if (CREATE.includes(body.command)) assert.equal(body.payload.simulate, true, 'only synthetic records may be created');
        commands.push(body);
      });
      await page.goto(address, { waitUntil: 'networkidle' });
      await old?.close();
    };
    const base = `${f.baseUrl}/console/events/${f.eventId}/messages`;
    const capture = async (name) => { await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: path.join(out, `${name}.png`) }); };
    const check = (name, condition) => { assert.ok(condition, name); checks.push(name); };
    const assess = async (name) => {
      await page.evaluate(axeSource);
      const violations = await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['moderate', 'serious', 'critical'].includes(v.impact)).map((v) => v.id));
      check(`${name}: axe moderate or above = 0${violations.length ? ` ${violations}` : ''}`, violations.length === 0);
      check(`${name}: no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    };
    const button = (name) => page.locator('[data-step-dialog]').getByRole('button', { name, exact: true });
    const look = () => page.locator('[data-message-look]').innerText();

    phase = 'finding and choosing people';
    await open(base);
    await openSend(page); await walkSend(page, { body: '그룹 대상 합성 안내입니다.' }, { until: 'who' });
    const approved = people.filter((person) => person.status === 'APPROVED');
    check('everyone approved is counted without the pending, waiting and cancelled', (await page.locator('[data-choice="approved"]').innerText()).includes(`${approved.length}명`));
    await capture('01-who-1280'); await assess('who');
    await pickAnswer(page, 'who', 'pick');
    const step = await atStep(page, 'people'), find = step.getByRole('searchbox', { name: '받을 사람 찾기', exact: true });
    const rows = step.locator('[data-person]'), chosen = step.locator('[data-person] button[aria-pressed="true"]');
    check('a cancelled person cannot be found', await rows.count() === people.length - 1 && await step.locator(`[data-person="${people[6].id}"]`).count() === 0);
    await find.fill('파트너');
    check('a group is found by its name', await rows.count() === 3);
    check('someone not yet approved is marked on the row', /승인 대기/.test(await step.locator(`[data-person="${people[4].id}"]`).innerText()));
    await pickPeople(page, [people[0].id, people[1].id]);
    await find.fill('스피커');
    check('another search shows only its own people', await rows.count() === 1 && await chosen.count() === 0);
    await pickPeople(page, [people[2].id]);
    await find.fill('이 말로 찾으면 아무도 없습니다');
    check('nobody found is said, and the count of chosen people stays', await rows.count() === 0 && await button('3명 고르기').isVisible());
    await find.fill('');
    check('the chosen people stay chosen after every search', await chosen.count() === 3);
    await pickPeople(page, [people[4].id]);
    await step.getByText('아직 승인하지 않은 사람 1명이 들어 있습니다.', { exact: false }).waitFor();
    await step.locator(`[data-person="${people[4].id}"] button`).click();
    await capture('02-people-1280'); await assess('people');
    for (const width of [390, 320]) { await page.setViewportSize({ width, height: 844 }); await capture(`02-people-${width}`); await assess(`people ${width}`); }
    await button('3명 고르기').click(); await walkSend(page);
    check('the last check names the people', /외 2명/.test(await page.locator('[data-step="ok"]').innerText()));
    await capture('03-check-320'); await assess('last check 320');

    phase = 'how long a text may be';
    await button('고치기').click();
    const field = (await atStep(page, 'text')).locator('textarea'), length = page.locator('#message-length');
    for (const [size, words] of [[45, '45자 · 단문'], [46, '46자 · 장문']]) { await field.fill('가'.repeat(size)); check(`${size} Korean letters read as ${words}`, await length.innerText() === words); }
    await field.fill('가'.repeat(1001));
    await page.locator('[data-step="text"]').getByRole('alert').filter({ hasText: '문자는 한글로 1,000자까지 보낼 수 있습니다. 내용을 줄여 주세요.' }).waitFor();
    check('a text that is too long is kept, and stops right where it is written', await button('바꾸기').isDisabled() && await field.inputValue() === '가'.repeat(1001));
    await field.fill('그룹 대상 합성 안내입니다.'); await button('바꾸기').click(); await atStep(page, 'ok');
    check('nothing was sent on the way', created().length === 0);

    phase = 'people changed while the last check was open';
    const changed = people[0];
    await call('group.assign', { ids: [changed.id], group: '스피커' }); await call('participant.status', { ids: [changed.id], status: 'PENDING' }); await call('participant.update', { id: changed.id, phone: '01090001234' });
    const before = (await read()).messages.length;
    const [rejected] = await Promise.all([page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/commands')), button('연습 기록 남기기').click()]);
    check('the server refuses the people as they were', rejected.status() === 409 && (await rejected.json()).field === 'expectedRecipientVersions' && (await read()).messages.length === before);
    const last = await atStep(page, 'ok');
    await last.getByRole('alert').filter({ hasText: '그사이 참가자 정보가 바뀌어 보내지 않았습니다. 받는 사람을 확인하고 한 번 더 눌러 주세요.' }).waitFor();
    check('the words are still there', (await look()).includes('그룹 대상 합성 안내입니다.'));
    await capture('04-changed-320'); await assess('changed people 320');
    await last.getByRole('button', { name: /^받는 사람/ }).click();
    await pickAnswer(page, 'who', 'pick');
    const now = page.locator(`[data-person="${changed.id}"]`);
    check('the list shows the changed person as they are now, still chosen', /1234/.test(await now.innerText()) && /승인 대기/.test(await now.innerText()) && await now.locator('button').getAttribute('aria-pressed') === 'true');
    await button('3명 고르기').click(); await atStep(page, 'ok');
    await pressSend(page, '연습 기록 남기기'); await closeDone(page);
    const accepted = created().at(-1), saved = (await read()).messages.find((message) => message.id === accepted.commandId);
    check('pressing again is a new request with exactly the chosen people', created().length === 2 && accepted.commandId !== created()[0].commandId && JSON.stringify([...accepted.payload.ids].sort()) === JSON.stringify(people.slice(0, 3).map((person) => person.id).sort()));
    check('the record keeps all three', saved.status === 'SIMULATED' && saved.recipientIds.length === 3 && accepted.payload.channel === 'SMS');

    phase = 'an old photo message whose photo is gone';
    await page.setViewportSize({ width: 390, height: 844 });
    await (await openCampaignDetail(page, '합성 이전 MMS')).getByRole('button', { name: '이 내용으로 새로 보내기', exact: true }).click();
    await (await atStep(page, 'who')).getByText('예전 사진이 남아 있지 않아 글만 보냅니다.', { exact: true }).waitFor();
    await walkSend(page);
    check('it goes on as an ordinary text with its words', /^문자 ·/m.test(await page.locator('[data-step="ok"]').innerText()) && (await look()).includes('예전 사진 안내 문구입니다.') && await page.locator('[data-message-look] img').count() === 0);
    check('loading an old message never sends', created().length === 2);
    await capture('05-old-photo-390'); await assess('old photo 390');

    phase = 'an old Alimtalk whose approved wording changed';
    const older = (await call('message.create', { title: '합성 이전 알림톡', ids: [people[1].id], body: template.body, channel: 'ALIMTALK', templateId: template.id, simulate: true })).message;
    await call('template.save', { ...template, expectedVersion: template.version, body: '{{이름}}님, {{행사명}} 변경된 승인 안내입니다.' });
    const latest = await read(); latest.messages.find((message) => message.id === older.id).status = 'FAILED';
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(latest)]);
    await page.setViewportSize({ width: 1280, height: 900 }); await open(base);
    await (await openCampaignDetail(page, '합성 이전 알림톡')).getByRole('button', { name: '이 내용으로 새로 보내기', exact: true }).click();
    await (await atStep(page, 'who')).getByText('승인받은 문구가 그사이 바뀌어 지금 문구로 보냅니다.', { exact: true }).waitFor();
    await walkSend(page, { fallback: true });
    check('the wording that is approved now is what goes out', (await look()).includes('변경된 승인 안내입니다.'));
    await capture('06-alimtalk-1280'); await assess('Alimtalk last check');
    check('whether a text goes instead is on the last check', /알림톡이 안 가면/.test(await page.locator('[data-step="ok"]').innerText()) && /문자로 대신 보냅니다/.test(await page.locator('[data-step="ok"]').innerText()));
    await page.locator('[data-step="ok"]').getByRole('button', { name: /^알림톡이 안 가면/ }).click();
    check('and its cost is said where it is chosen', /문자 요금이 들 수 있습니다/.test(await (await atStep(page, 'fallback')).innerText()));
    await pickAnswer(page, 'fallback', 'yes');
    // 연결이 없으면 지금 보내기는 연습뿐이고, 실제로 나갈 것은 예약만 된다.
    check('without a connection sending now is practice only', await page.locator('[data-choice="practice"]').isDisabled() && await page.locator('[data-choice="practice"]').getAttribute('aria-pressed') === 'true');
    await page.locator('[data-step="ok"]').getByRole('button', { name: /^보낼 때/ }).click();
    await walkSend(page, { when: 'date', date: '2031-01-01', time: '10:00' }, { until: 'date' });
    const date = await atStep(page, 'date'); await date.getByLabel('날짜', { exact: true }).fill('2031-01-01'); await date.getByLabel('시각', { exact: true }).fill('10:00'); await button('바꾸기').click();
    await setPractice(page, false);
    check('a real reservation says it must be sent by hand and needs a connection', /「지금 보내기」를 눌러 주세요\. 그 전에 발송 연결도 해 두어야 합니다\./.test(await page.locator('[data-step="ok"]').innerText()) && await button('예약하기').isEnabled());
    check('looking at the last check issues nothing', created().length === 2);

    phase = 'the server refuses what cannot be sent';
    const count = (await read()).messages.length;
    for (const [body, channel, templateId, status, field_] of [['다른 알림톡 문구', 'ALIMTALK', template.id, 409, 'templateId'], ['가'.repeat(1001), 'SMS', undefined, 400, 'body']]) {
      const response = await send('message.create', { title: '합성 사전 검토', ids: [people[1].id], body, channel, templateId, simulate: true });
      check(`server blocks invalid ${channel} content`, response.status === status && response.json.field === field_);
    }
    check('refused content creates no record', (await read()).messages.length === count);

    phase = 'an archived event can only be read';
    await f.harness.database.query("UPDATE events SET payload=jsonb_set(payload,'{stage}',to_jsonb($1::text)) WHERE id=$2", ['ARCHIVED', f.eventId]);
    const quiet = commands.length;
    await open(base);
    check('it says so and offers no way to send', await page.getByText('보관한 행사라 볼 수만 있습니다', { exact: false }).first().isVisible() && await page.locator('[data-send-open]').count() === 0);
    const archived = await openCampaignDetail(page, '합성 이전 알림톡');
    check('a sent message can be read but not used', await archived.getByRole('button', { name: /보내기|예약 취소|고치기/ }).count() === 0 && (await archived.innerText()).includes('참여를 안내합니다'));
    await closeCampaignDetail(page);
    await open(`${base}?send=1`);
    await page.locator('[data-sent-history]').waitFor();
    check('the address of the send window opens nothing', await page.locator('[data-step-dialog]').count() === 0);
    await capture('07-archived-1280'); await assess('archived list');
    await openTemplatesPage(page);
    const row = page.locator(`[data-template-id="${template.id}"]`);
    check('templates cannot be switched', await row.getByRole('switch').evaluateAll((all) => all.every((one) => one.disabled)));
    await row.locator('button').first().click();
    const view = await atStep(page, 'view');
    check('only their wording can be read', (await view.innerText()).includes('변경된 승인 안내입니다') && await view.getByRole('button', { name: /이걸로 보내기|고치기|템플릿 삭제/ }).count() === 0 && await view.locator('input, textarea').count() === 0);
    await capture('08-archived-template-1280'); await assess('archived template');
    await page.setViewportSize({ width: 390, height: 844 }); await capture('08-archived-template-390'); await assess('archived template 390');
    check('reading an archived event issues no command or record', commands.length === quiet && (await read()).messages.length === count);
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ build: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(), checks, errors, synthetic: true, browserCampaignRequests: created().length }, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ checks: checks.length, output: out }));
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    console.error('PHASE', phase); throw error;
  } finally { if (browser) await browser.close(); await f.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
