'use strict';
// 내용 적기: 받는 사람마다 바뀌는 자리 넣기, 저장한 문구 고르기, 사진 한 장, 승인된 알림톡 문구. 화면이 보인 것과 서버에 남은 것이 같은지 연습 기록으로 확인한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, closeDone, openTemplatesPage, pickAnswer, pressSend, pressStep, walkSend } = require('./ui-journey-helpers.cjs');
const axe = require('axe-core').source;

const CREATE = ['message.create', 'message.create-reviewed', 'message.create-charset-reviewed'];
const TEMPLATES = [
  { name: '합성 짧은 문자', channel: 'SMS', body: '짧은 안내입니다.' },
  { name: '합성 이전 장문', channel: 'LMS', body: '{{이름}}님, 행사 안내를 확인해 주세요. '.repeat(6) },
  { name: '합성 이전 사진 문구', channel: 'MMS', body: '사진 없이도 사용할 수 있는 문구' },
  { name: '합성 알림톡', channel: 'ALIMTALK', body: '{{이름}}님, {{행사명}} 안내입니다.', solapiTemplateId: 'KAFIXTURE_ONLY' },
];
let phase = 'setup';

(async () => {
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-authoring'); prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser, page;
  const checks = [], errors = [], messages = [], accessibility = [];
  try {
    const command = async (name, payload) => {
      const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command: name, payload } });
      assert.ok(response.status >= 200 && response.status < 300, JSON.stringify(response.json)); return response.json;
    };
    const workspace = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const person = (await workspace()).participants.find((item) => item.status === 'APPROVED'); assert.ok(person);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage(); page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => errors.push(error.message)); page.on('dialog', (dialog) => dialog.accept());
    await page.route('**/api/events/*/commands', async (route) => {
      const body = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
      if (CREATE.includes(body.command)) { assert.equal(body.payload.simulate, true, 'audit permits synthetic messages only'); messages.push(body); }
      await route.continue();
    });
    const base = `${f.baseUrl}/console/events/${f.eventId}/messages`;
    const check = (name, ok) => { assert.ok(ok, name); checks.push({ name, passed: true }); };
    const capture = async (name) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); await page.screenshot({ path: path.join(out, `${name}.png`) }); };
    const audit = async (name) => {
      await page.evaluate(axe);
      const violations = await page.evaluate(async () => (await window.axe.run()).violations.filter((item) => ['moderate', 'serious', 'critical'].includes(item.impact)).map((item) => ({ id: item.id, targets: item.nodes.map((node) => node.target) })));
      accessibility.push({ name, violations }); assert.deepEqual(violations, [], name);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name}: no horizontal overflow`);
    };
    /** 명단에서 한 사람을 고르고 넘어온 것처럼 연다: 누구에게 보낼지는 다시 묻지 않는다. */
    const begin = async () => { await page.goto(`${base}?send=1&to=${encodeURIComponent(person.id)}`, { waitUntil: 'networkidle' }); return atStep(page, 'way'); };
    const finish = async () => { await pressSend(page, '연습 기록 남기기'); await closeDone(page); return messages.at(-1).payload; };
    const look = () => page.locator('[data-message-look]').innerText();

    // 템플릿은 한 화면에 하나씩 묻는다: 보내는 방법 → 이름 → 내용.
    phase = 'first template window';
    await page.goto(base, { waitUntil: 'networkidle' }); await openTemplatesPage(page);
    await page.locator('#template-new-open').click(); await pickAnswer(page, 'way', 'SMS');
    const nameField = (await atStep(page, 'name')).getByLabel('템플릿 이름', { exact: true });
    check('the first template asks its name in a readable field', await nameField.evaluate((element) => element.getBoundingClientRect().width >= 320 && element.getBoundingClientRect().right <= innerWidth));
    await capture('template-empty-1280'); await audit('first template window');
    await page.keyboard.press('Escape'); await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    const templates = [];
    for (const template of TEMPLATES) templates.push((await command('template.save', template)).template);

    phase = 'writing with places that change for each person';
    check('the window names the person who was chosen on the roster', (await (await begin()).innerText()).includes(`${person.name}에게 보냅니다`));
    await pickAnswer(page, 'way', 'SMS');
    const offered = await (await atStep(page, 'what')).locator('[data-choice]').allInnerTexts();
    check('text templates of every kind are offered for a text message', TEMPLATES.slice(0, 3).every((template) => offered.some((text) => text.includes(template.name))) && !offered.some((text) => text.includes('합성 알림톡')));
    await capture('what-1280'); await audit('choosing the wording');
    await pickAnswer(page, 'what', 'own');
    const body = (await atStep(page, 'text')).locator('textarea');
    const slot = (name) => page.locator('[data-step-dialog]').getByRole('button', { name, exact: true }).click();
    await body.fill('앞 뒤'); await body.evaluate((element) => element.setSelectionRange(2, 2)); await slot('이름');
    await page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA');
    check('a place goes in at the caret and typing goes on after it', await body.inputValue() === '앞 [이름]뒤' && await body.evaluate((element) => element.selectionStart === 6 && element.selectionEnd === 6));
    await body.evaluate((element) => element.setSelectionRange(2, 6)); await slot('티켓 링크');
    check('a place replaces only the selected words', await body.inputValue() === '앞 [티켓 링크]뒤');
    await body.fill('가'.repeat(2000)); await body.evaluate((element) => element.setSelectionRange(2000, 2000)); await slot('이름');
    check('a full message is never cut and cannot go on', (await body.inputValue()).startsWith('가'.repeat(2000)) && await page.locator('[data-step-dialog]').getByRole('button', { name: '다음', exact: true }).isDisabled());
    await page.getByRole('alert').filter({ hasText: '2,000자까지' }).waitFor();
    await body.fill('보존할 작성 내용'); await capture('text-1280'); await audit('writing');
    await pressStep(page, 'text', '다음'); await atStep(page, 'when');
    const back = async (key) => { await page.locator('[data-step-dialog]').getByRole('button', { name: '이전 질문', exact: true }).click(); return atStep(page, key); };
    await back('text'); await back('what'); await pickAnswer(page, 'what', templates[1].id); await atStep(page, 'when');
    await back('what'); await pickAnswer(page, 'what', 'own');
    check('typed words are still there after looking at another template', await body.inputValue() === '보존할 작성 내용');
    await back('what'); await pickAnswer(page, 'what', templates[1].id); await walkSend(page);
    check('the last check shows the words as this person reads them', (await look()).includes(`${person.name}님, 행사 안내를 확인해 주세요.`));
    const long = await finish();
    check('an old long template is sent as a text and the server picks the kind', long.channel === 'SMS' && long.body === templates[1].body && long.templateId === templates[1].id);

    phase = 'one photo';
    const encodedPhoto = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 96;
      const context2d = canvas.getContext('2d'); context2d.fillStyle = '#e3ebf2'; context2d.fillRect(0, 0, 160, 96); context2d.fillStyle = '#af4d29'; context2d.fillRect(24, 24, 112, 48);
      return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    const photo = { name: '합성-사진.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(encodedPhoto, 'base64') };
    await begin(); await pickAnswer(page, 'way', 'MMS');
    const photoStep = await atStep(page, 'photo');
    check('a photo message waits for its photo', await photoStep.getByRole('button', { name: '다음', exact: true }).isDisabled());
    await photoStep.locator('input[type="file"]').setInputFiles(photo);
    await photoStep.getByRole('img', { name: '고른 사진: 합성-사진.jpg', exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('[data-step="photo"] img')?.naturalWidth > 0);
    await capture('photo-1280'); await audit('photo');
    // 사진 문자를 고르다 문자로 바꾸면 사진은 따라가지 않는다: 쓰지 않은 사진 문자 요금이 나가지 않는다.
    await back('way'); await pickAnswer(page, 'way', 'SMS'); await walkSend(page, { body: '사진 없이 보냅니다.' });
    const plain = await finish();
    check('changing to a text leaves the photo behind', plain.channel === 'SMS' && !plain.imageFileId);
    await begin(); await walkSend(page, { way: 'MMS', photo, body: '사진을 첨부한 가상 안내' });
    await page.waitForFunction(() => document.querySelector('[data-message-look] img')?.naturalWidth > 0);
    await capture('photo-check-1280'); await audit('photo message last check');
    const pictured = await finish();
    const saved = (await workspace()).messages.find((message) => message.id === messages.at(-1).commandId);
    check('a photo message keeps its stored file', pictured.channel === 'MMS' && Boolean(pictured.imageFileId) && saved?.image?.fileId === pictured.imageFileId && saved.status === 'SIMULATED');

    phase = 'a photo attached while writing a text';
    await begin(); await pickAnswer(page, 'way', 'SMS'); await pickAnswer(page, 'what', 'own');
    const writing = await atStep(page, 'text'), pinned = writing.getByRole('img', { name: '붙인 사진: 합성-사진.jpg', exact: true });
    await writing.locator('textarea').fill('글을 쓰다가 붙인 사진입니다.');
    check('a text says it is short until a photo is attached', /단문$/.test(await writing.locator('#message-length').innerText()) && await writing.getByRole('button', { name: /^사진 붙이기/ }).isVisible());
    await capture('attach-1280'); await audit('before attaching a photo');
    await writing.locator('input[type="file"]').setInputFiles(photo); await pinned.waitFor();
    await page.waitForFunction(() => document.querySelector('[data-attach] img')?.naturalWidth > 0);
    check('it becomes a photo message, and the words stay', /사진 문자$/.test(await writing.locator('#message-length').innerText()) && await writing.locator('textarea').inputValue() === '글을 쓰다가 붙인 사진입니다.');
    for (const [width, height] of [[1280, 900], [390, 844], [320, 740]]) {
      await page.setViewportSize({ width, height }); await capture(`attached-${width}`); await audit(`attached photo ${width}`);
      const small = await writing.locator('[data-attach] button').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect()).filter((box) => box.height < 44 || box.right > innerWidth).length);
      check(`the photo buttons are big enough and inside the window at ${width}`, small === 0);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await writing.getByRole('button', { name: '사진 빼기', exact: true }).click();
    check('taking it off makes it a plain text again', await pinned.count() === 0 && /단문$/.test(await writing.locator('#message-length').innerText()));
    await writing.locator('input[type="file"]').setInputFiles(photo); await pinned.waitFor();
    await pressStep(page, 'text', '다음'); await walkSend(page);
    const attachedLook = await page.locator('[data-step="ok"]').innerText();
    check('the last check says it is a photo message and shows the photo', /^사진 문자/m.test(attachedLook) && await page.locator('[data-message-look] img').count() === 1);
    const attached = await finish();
    check('the attached photo is sent with the words', attached.channel === 'MMS' && Boolean(attached.imageFileId) && attached.body === '글을 쓰다가 붙인 사진입니다.');

    phase = 'approved Alimtalk wording on every width';
    await begin(); await pickAnswer(page, 'way', 'ALIMTALK');
    const approved = await atStep(page, 'what');
    check('only approved wording is offered, with no free writing', await approved.locator('[data-choice="own"]').count() === 0 && await approved.locator(`[data-choice="${templates[3].id}"]`).isEnabled());
    await walkSend(page, { way: 'ALIMTALK', what: templates[3].id });
    check('approved wording cannot be edited on the way out', await page.locator('[data-message-look="kakao"]').count() === 1 && await page.locator('[data-step-dialog]').getByRole('button', { name: '고치기', exact: true }).count() === 0);
    await capture('alimtalk-1280'); await audit('Alimtalk last check');
    for (const [width, height] of [[390, 844], [320, 740]]) { await page.setViewportSize({ width, height }); await capture(`alimtalk-${width}`); await audit(`Alimtalk last check ${width}`); }
    const kakao = await finish();
    check('the approved wording is sent as it is', kakao.channel === 'ALIMTALK' && kakao.templateId === templates[3].id && kakao.body === templates[3].body);
    check('all recorded requests are synthetic', messages.length === 5 && messages.every((message) => message.payload.simulate === true && JSON.stringify(message.payload.ids) === JSON.stringify([person.id])));
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ ok: true, buildId: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(), checks, accessibility, errors, synthetic: true, messageRequests: messages.map((message) => ({ channel: message.payload.channel, simulate: message.payload.simulate, hasPhoto: Boolean(message.payload.imageFileId) })) }, null, 2));
    console.log('Message authoring UX:', checks.length, 'checks passed');
  } catch (error) { if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); console.error('Failed phase:', phase); throw error; }
  finally { if (browser) await browser.close(); await f.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
