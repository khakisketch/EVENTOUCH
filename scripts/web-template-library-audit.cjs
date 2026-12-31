'use strict';

// 「템플릿 설정」: 찾기, 켜고 끄기, 고치기, 삭제가 실제 서버와 맞물려 도는지 본다. 응답을 잃어도 한 번만 바뀌고,
// 다른 사람이 먼저 바꾼 것은 말없이 덮어쓰지 않는다. 합성 행사에서만 돌고 메시지는 보내지 않는다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const axe = require('axe-core').source;
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, openSend, pickAnswer, pressStep, settleAnimations } = require('./ui-journey-helpers.cjs');
const { BASIC_TEMPLATES } = require('../apps/web/lib/basic-templates.cjs');

let phase = 'setup';
(async () => {
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'template-library');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser, page;
  const checks = [], writes = [], errors = [];
  try {
    const run = async (command, payload) => {
      const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload } });
      assert.ok(response.status >= 200 && response.status < 300, JSON.stringify(response.json));
      return response.json;
    };
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const stored = async (id) => (await read()).templates.find((template) => template.id === id);
    const templates = [];
    for (const [name, body] of [['입장 안내', '동문 데스크에서 QR을 보여 주세요.'], ['사전 안내', '행사 준비 안내'], ['종료 안내', '행사 종료 안내'], ['주차 안내', '주차장 이용 안내'], ['스태프 안내', '현장 배정 안내'], ['길찾기 안내', '행사장 교통 안내'], ['비상 안내', '비상구 위치 안내']]) {
      templates.push((await run('template.save', { name, body, channel: 'SMS' })).template);
    }
    // 예전에는 이름과 내용만 저장했다. 그런 기록도 그대로 쓸 수 있어야 한다.
    await f.harness.database.query("UPDATE event_workspaces SET revision=revision+1, payload=jsonb_set(payload,'{templates}',(SELECT jsonb_agg(CASE WHEN t->>'id'=$2 THEN t - 'channel' - 'version' - 'archived' - 'solapiTemplateId' ELSE t END) FROM jsonb_array_elements(payload->'templates') t)) WHERE event_id=$1", [f.eventId, templates[5].id]);

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', locale: 'ko-KR' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    // 첫 응답을 잃는다: lost = 그다음에도 거절, partial = 내용이 빠진 답.
    const fault = { id: '', mode: '', seen: 0 };
    let holdReads = false;
    await page.route(/\/api\/events\/[^/]+\/bootstrap(\?.*)?$/, (route) => (holdReads ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"합성 읽기 실패"}' }) : route.continue()));
    await page.route('**/api/events/*/commands', async (route) => {
      const body = route.request().postDataJSON();
      assert.ok(!body.command.startsWith('message.'), 'this check never sends a message');
      writes.push(body);
      if (!body.command.startsWith('template.') || body.payload.id !== fault.id) return route.continue();
      fault.seen += 1;
      if (fault.seen === 1) {
        const response = await route.fetch();
        assert.ok(response.ok(), 'the change is stored before its answer is lost');
        return fault.mode === 'partial' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ template: { id: fault.id } }) }) : route.abort('failed');
      }
      if (fault.seen === 2 && fault.mode === 'lost') return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"접근 확인"}' });
      return route.continue();
    });
    const losing = (id, mode) => Object.assign(fault, { id, mode, seen: 0 });
    const since = (count) => writes.slice(count);
    const check = (name, result, detail) => { assert.ok(result, detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`); checks.push(name); };
    const look = async (name) => {
      await settleAnimations(page);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(out, `${name}.png`) });
      await page.evaluate(axe);
      const findings = await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['moderate', 'serious', 'critical'].includes(v.impact)).map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })));
      check(`${name}: nothing hard to read or press`, findings.length === 0, findings);
      check(`${name}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    };
    const url = `${f.baseUrl}/console/events/${f.eventId}/messages`;
    const row = (id) => page.locator(`li[data-template-id="${id}"]`);
    const listed = () => page.locator('li[data-template-id]').evaluateAll((rows) => rows.map((item) => item.dataset.templateId));
    const switched = (id, on) => page.locator(`li[data-template-id="${id}"][data-template-on="${on}"]`).waitFor();
    const toggle = (id) => row(id).getByRole('switch');
    /** 줄을 누르면 받는 사람에게 보이는 모습과 지금 할 일이 뜬다. */
    const view = async (id) => { await row(id).locator('button').first().click(); return atStep(page, 'view'); };
    const removers = () => page.locator('li[data-template-id]').getByRole('button', { name: /삭제$/ });
    const actions = (window) => window.getByRole('button', { name: /^(이걸로 보내기|고치기|템플릿 삭제)$/ }).allInnerTexts();
    const closed = () => page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    const said = (text) => page.locator('[data-console-notice]').filter({ hasText: text }).first().waitFor();

    phase = 'finding';
    await page.goto(`${url}/templates`, { waitUntil: 'networkidle' });
    check('own templates first, then the basic ones', JSON.stringify((await listed()).slice(0, 7)) === JSON.stringify(templates.map((template) => template.id)) && JSON.stringify((await listed()).slice(7)) === JSON.stringify(BASIC_TEMPLATES.map((item) => item.id)));
    check('every row can be deleted, basic ones too', await removers().count() === 7 + BASIC_TEMPLATES.length);
    const search = page.locator('#template-search');
    await search.fill('주차');
    check('a name is found', JSON.stringify(await listed()) === JSON.stringify([templates[3].id]));
    await search.fill('동문');
    check('and so are words of the message', JSON.stringify(await listed()) === JSON.stringify([templates[0].id]));
    await search.fill('없는문구999');
    await page.getByText('찾는 템플릿이 없습니다', { exact: true }).waitFor();
    await page.getByRole('button', { name: '검색어 지우기', exact: true }).click();
    check('clearing the search shows everything again', (await listed()).length === 7 + BASIC_TEMPLATES.length);
    const old = await view(templates[5].id);
    check('an old record without a way still reads as a text message', await page.locator('section[aria-labelledby="templates-heading"] li').filter({ hasText: templates[5].name }).count() === 1 && JSON.stringify((await actions(old)).sort()) === JSON.stringify(['고치기', '이걸로 보내기', '템플릿 삭제']));
    await look('view-1280');
    await page.keyboard.press('Escape');
    await closed();
    check('looking never writes', writes.length === 0);
    await look('library-1280');

    phase = 'leaving a new template';
    await page.locator('#template-new-open').click();
    await (await atStep(page, 'way')).locator('[data-choice="SMS"]').click();
    const name = (await atStep(page, 'name')).getByLabel('템플릿 이름', { exact: true });
    await name.fill('작성 중인 새 문구');
    await page.keyboard.press('Escape');
    const quit = page.locator('[data-step-dialog][data-small="quit"]');
    await quit.getByRole('button', { name: '계속 만들기', exact: true }).click();
    check('staying keeps what was typed', await name.inputValue() === '작성 중인 새 문구');
    await page.keyboard.press('Escape');
    await quit.getByRole('button', { name: '그만 만들기', exact: true }).click();
    await closed();
    check('leaving writes nothing', writes.length === 0 && (await listed()).length === 7 + BASIC_TEMPLATES.length);

    phase = 'switching off and on';
    await toggle(templates[0].id).click();
    await pressStep(page, 'ask', '그대로 두기');
    await closed();
    check('그대로 두기 changes nothing', writes.length === 0 && await toggle(templates[0].id).getAttribute('aria-checked') === 'true');
    await toggle(templates[0].id).click();
    await pressStep(page, 'ask', '끄기');
    await switched(templates[0].id, false);
    await said('〈입장 안내〉 템플릿을 껐습니다.');
    check('a switched-off template stays where it was', (await listed())[0] === templates[0].id && (await listed()).length === 7 + BASIC_TEMPLATES.length);
    const off = await view(templates[0].id);
    await off.getByText('꺼 둔 템플릿입니다. 켜면 고치거나 보낼 수 있습니다.', { exact: true }).waitFor();
    check('it can no longer be used or edited, only read or deleted', JSON.stringify(await actions(off)) === JSON.stringify(['템플릿 삭제']) && (await off.innerText()).includes(templates[0].body));
    await page.keyboard.press('Escape');
    await closed();
    const sending = await context.newPage();
    await sending.goto(url, { waitUntil: 'networkidle' });
    await openSend(sending);
    await pickAnswer(sending, 'way', 'SMS');
    const offered = await atStep(sending, 'what');
    check('「메시지 보내기」 no longer offers it', await offered.locator(`[data-choice="${templates[0].id}"]`).count() === 0 && await offered.locator(`[data-choice="${templates[1].id}"]`).count() === 1);
    await sending.close();
    await toggle(templates[0].id).click();
    await pressStep(page, 'ask', '켜기');
    await switched(templates[0].id, true);
    const back = await view(templates[0].id);
    await back.getByRole('button', { name: '이걸로 보내기', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await closed();
    check('switching it on makes it usable again', (await stored(templates[0].id)).archived !== true && (await stored(templates[0].id)).body === templates[0].body);

    phase = 'lost answer, then a refusal';
    let before = writes.length;
    losing(templates[1].id, 'lost');
    await toggle(templates[1].id).click();
    await pressStep(page, 'ask', '끄기');
    const window = await atStep(page, 'ask');
    await window.getByRole('alert').getByText('처리됐는지 확인하지 못했습니다.', { exact: false }).waitFor();
    check('the window resent the very same request and stays honest', since(before).length === 2 && new Set(since(before).map((body) => JSON.stringify(body))).size === 1);
    const pointer = await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '');
    check('what is remembered for later holds no wording', pointer.includes('template.archive') && !pointer.includes('사전 안내') && !pointer.includes('행사 준비 안내'));
    await page.setViewportSize({ width: 390, height: 844 });
    await look('unsure-390');
    await window.getByRole('button', { name: '그대로 두기', exact: true }).click();
    const unsure = page.locator('[data-step-dialog]').filter({ hasText: '확인하지 않고 닫을까요?' });
    await unsure.getByRole('button', { name: '계속 확인하기', exact: true }).click();
    await pressStep(page, 'ask', '끄기');
    await closed();
    await switched(templates[1].id, false);
    check('pressing again finds it done and sends nothing', since(before).length === 2 && (await stored(templates[1].id)).version === templates[1].version + 1);

    phase = 'half an answer, then a reload';
    before = writes.length;
    losing(templates[2].id, 'partial');
    await toggle(templates[2].id).click();
    await pressStep(page, 'ask', '끄기');
    await closed();
    await switched(templates[2].id, false);
    check('half an answer: the list is read again instead of trusting it, and nothing is sent twice', since(before).length === 1 && (await stored(templates[2].id)).version === templates[2].version + 1);
    losing(templates[2].id, 'lost');
    before = writes.length;
    await toggle(templates[2].id).click();
    await pressStep(page, 'ask', '켜기');
    await (await atStep(page, 'ask')).getByRole('alert').getByText('처리됐는지 확인하지 못했습니다.', { exact: false }).waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    const recovery = page.getByRole('region', { name: '처리 결과 확인', exact: true });
    await recovery.getByText('템플릿 켜기·끄기', { exact: false }).first().waitFor();
    // 반쪽짜리 응답과 놓친 응답, 둘 다 확인할 것으로 남아 있다.
    const waiting = recovery.getByRole('button', { name: '서버 처리 확인', exact: true });
    check('both unproven requests are kept to be looked up', await waiting.count() === 2);
    for (let left = 1; left >= 0; left -= 1) {
      await waiting.first().click();
      await page.waitForFunction((count) => [...document.querySelectorAll('button')].filter((button) => button.textContent.trim() === '서버 처리 확인').length === count, left);
    }
    await recovery.getByText('서버에 반영된 것을 확인했습니다.', { exact: false }).waitFor();
    await switched(templates[2].id, true);
    check('after a reload the result is looked up, never sent again', since(before).length === 2 && (await stored(templates[2].id)).archived !== true);

    phase = 'a list that cannot be read again';
    before = writes.length;
    losing('', '');
    await toggle(templates[4].id).click();
    await atStep(page, 'ask');
    const held = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/commands'));
    await pressStep(page, 'ask', '끄기');
    holdReads = true;
    await held;
    await closed();
    await page.getByText('최신 내용을 불러오지 못했습니다.', { exact: false }).first().waitFor();
    check('an old list says it is old', await row(templates[4].id).isVisible());
    holdReads = false;
    await page.getByRole('button', { name: '다시 불러오기', exact: true }).click();
    await switched(templates[4].id, false);
    check('and is right again without another write', since(before).length === 1);

    phase = 'changed by someone else';
    const theirs = templates[3];
    await toggle(theirs.id).click();
    await atStep(page, 'ask');
    await run('template.save', { ...theirs, expectedVersion: theirs.version, name: '최신 주차 안내', body: '다른 운영자가 수정한 새 안내' });
    await pressStep(page, 'ask', '끄기');
    await switched(theirs.id, false);
    check('switching off keeps the wording someone else just saved', (await stored(theirs.id)).body === '다른 운영자가 수정한 새 안내' && (await stored(theirs.id)).name === '최신 주차 안내');
    await toggle(theirs.id).click();
    await pressStep(page, 'ask', '켜기');
    await switched(theirs.id, true);
    await (await view(theirs.id)).getByRole('button', { name: '고치기', exact: true }).click();
    await (await atStep(page, 'all')).getByRole('button', { name: /^내용/ }).click();
    const body = (await atStep(page, 'body')).getByLabel('보낼 내용', { exact: true });
    await body.fill('내가 작성 중인 주차 문구');
    const now = await stored(theirs.id);
    await run('template.save', { id: theirs.id, expectedVersion: now.version, channel: 'SMS', name: now.name, body: '서버에서 확정한 최신 문구' });
    before = writes.length;
    await pressStep(page, 'body', '바꾸기');
    await (await atStep(page, 'body')).getByRole('alert').getByText('그사이 다른 곳에서 「서버에서 확정한 최신 문구」로 바꿨습니다.', { exact: false }).waitFor();
    check('an edit never overwrites silently', since(before).length === 0 && (await stored(theirs.id)).body === '서버에서 확정한 최신 문구' && await body.inputValue() === '내가 작성 중인 주차 문구');
    await look('edit-moved-390');
    await pressStep(page, 'body', '바꾸기');
    await atStep(page, 'all');
    check('pressing once more saves mine', since(before).length === 1 && (await stored(theirs.id)).body === '내가 작성 중인 주차 문구');
    await page.keyboard.press('Escape');
    await closed();

    phase = 'deleting';
    before = writes.length;
    await (await view(templates[6].id)).getByRole('button', { name: '템플릿 삭제', exact: true }).click();
    await (await atStep(page, 'ask')).getByRole('button', { name: '이전 질문', exact: true }).click();
    await atStep(page, 'view');
    await page.keyboard.press('Escape');
    await closed();
    const remove = () => row(templates[6].id).getByRole('button', { name: `${templates[6].name} 삭제`, exact: true }).click();
    await remove();
    check('from the list there is no window to go back to', await (await atStep(page, 'ask')).getByRole('button', { name: '이전 질문', exact: true }).count() === 0);
    await pressStep(page, 'ask', '그대로 두기');
    await closed();
    check('그대로 두기 keeps it', since(before).length === 0 && await row(templates[6].id).isVisible());
    losing(templates[6].id, 'lost');
    await remove();
    await pressStep(page, 'ask', '삭제');
    await (await atStep(page, 'ask')).getByRole('alert').waitFor();
    await pressStep(page, 'ask', '삭제');
    await closed();
    await row(templates[6].id).waitFor({ state: 'detached' });
    check('a deletion whose answer was lost is done once', since(before).length === 2 && new Set(since(before).map((body) => body.commandId)).size === 1
      // 서버는 지웠다는 표시를 남긴다: 다른 화면에 떠 있던 것을 다시 저장해도 되살아나지 않는다.
      && (await stored(templates[6].id)).deleted === true && (await stored(templates[6].id)).version === templates[6].version + 1
      && (await read()).templates.filter((template) => template.deleted).length === 1);

    phase = 'narrow';
    await look('library-390');
    await page.setViewportSize({ width: 320, height: 740 });
    await look('library-320');
    assert.deepEqual(errors, []);
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ ok: true, buildId: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(), checks, errors, synthetic: true }, null, 2));
    console.log('Template library:', checks.length, 'checks passed');
  } catch (error) {
    console.error('Failed phase:', phase);
    if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
