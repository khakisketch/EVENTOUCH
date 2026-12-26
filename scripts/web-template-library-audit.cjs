'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { messageStep, openRecipientList, openTemplatesPage, confirmAction } = require('./ui-journey-helpers.cjs');
const { BASIC_TEMPLATES } = require('../apps/web/lib/basic-templates.cjs');
const axe = require('axe-core').source;
let phase = 'setup';
(async () => {
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'template-library');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser, page;
  const checks = [], writes = [], errors = [], accessibility = [];
  try {
    const run = async (command, payload) => {
      const r = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload } });
      assert.ok(r.status >= 200 && r.status < 300, JSON.stringify(r.json)); return r.json;
    };
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const templates = [];
    for (const [name, body] of [['입장 안내', '동문 데스크에서 QR을 보여 주세요.'], ['사전 안내', '행사 준비 안내'], ['종료 안내', '행사 종료 안내'], ['주차 안내', '주차장 이용 안내'], ['스태프 안내', '현장 배정 안내'], ['길찾기 안내', '행사장 교통 안내'], ['비상 안내', '비상구 위치 안내']]) {
      templates.push((await run('template.save', { name, body, channel: 'SMS' })).template);
    }
    // The retired source wrote name/body only. Keep one real legacy record.
    await f.harness.database.query("UPDATE event_workspaces SET payload=jsonb_set(payload,'{templates}',(SELECT jsonb_agg(CASE WHEN t->>'id'=$2 THEN t - 'channel' - 'version' - 'archived' - 'solapiTemplateId' ELSE t END) FROM jsonb_array_elements(payload->'templates') t)) WHERE event_id=$1", [f.eventId, templates[0].id]);
    const person = (await read()).participants.find(p => p.status === 'APPROVED');
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', locale: 'ko-KR' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage(); page.setDefaultTimeout(12000);
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    let faultTarget = '', mode = '', faultCount = 0;
    let holdRefresh = false, armRefreshForId = '';
    const templateBootstrap = `${f.baseUrl}/api/events/${f.eventId}/bootstrap?messageRecipientReview=1`;
    await page.route(templateBootstrap, route => holdRefresh ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"합성 목록 갱신 실패"}' }) : route.continue());
    await page.route('**/api/events/*/commands', async route => {
      const body = route.request().postDataJSON();
      if (['message.create', 'message.create-reviewed'].includes(body.command)) assert.equal(body.payload.simulate, true, 'never deliver real messages');
      if (body.command !== 'template.archive') return route.continue();
      writes.push(body);
      if (body.payload.id === armRefreshForId) { const response = await route.fetch(); assert.ok(response.ok()); holdRefresh = true; armRefreshForId = ''; return route.fulfill({ response }); }
      if (body.payload.id !== faultTarget) return route.continue();
      faultCount++;
      if (faultCount === 1) {
        const response = await route.fetch(); assert.ok(response.ok(), 'change committed before response fault');
        if (mode === 'partial') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ template: { id: body.payload.id, archived: true, version: body.payload.expectedVersion + 1 } }) });
        return route.abort('failed');
      }
      if (faultCount === 2 && mode === 'lost') return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"접근 확인"}' });
      return route.continue();
    });
    const check = (name, result) => { assert.ok(result, name); checks.push(name); };
    const row = id => page.locator(`[data-template-id="${id}"]`);
    // 2026-12-23 (owner 시안): the template editor is a popup (「새 템플릿」/「템플릿 고치기」) over the card list; search shows from 7 templates. The list
    // keeps the draft while the popup is closed; reopening through 「새 템플릿」 shows the draft (behind its reset confirm) again.
    const newTemplateButton = page.locator('#template-new-open');
    const closeEditor = async () => { const d = page.getByRole('dialog'); await d.getByRole('button', { name: '닫기', exact: true }).click(); await d.waitFor({ state: 'hidden' }); };
    const peekDraft = async () => {
      await newTemplateButton.click(); await page.locator('#template-body').waitFor();
      const confirm = page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
      if (await confirm.count()) await confirm.getByRole('button', { name: '취소', exact: true }).click();
      const value = await page.locator('#template-body').inputValue(); await closeEditor(); return value;
    };
    const editingLocked = async id => await newTemplateButton.isDisabled() && (id ? await row(id).getByRole('button', { name: '고치기', exact: true }).isDisabled() : true);
    const editingUnlocked = () => page.waitForFunction(() => { const b = document.getElementById('template-new-open'); return Boolean(b) && !b.disabled; });
    const capture = async name => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250); await page.screenshot({ path: path.join(out, name + '.png') }); };
    const audit = async name => {
      await page.evaluate(axe);
      const findings = await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['moderate', 'serious', 'critical'].includes(v.impact)).map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })));
      accessibility.push({ name, findings }); assert.deepEqual(findings, []);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    };
    const base = `${f.baseUrl}/console/events/${f.eventId}/messages`;
    await page.goto(base, { waitUntil: 'networkidle' });
    await openTemplatesPage(page);
    const search = page.locator('#template-search');
    // 2026-12-25 (owner): every template is listed and each card carries its own 켜기/끄기 switch (the stored archive flag).
    const toggle = id => row(id).getByRole('switch');
    const switched = (id, on) => page.locator(`[data-template-id="${id}"][data-template-on="${on}"]`).waitFor();
    phase = 'search, empty results and draft retention';
    await newTemplateButton.click(); await page.locator('#template-name').fill('작성 중인 새 문구'); await page.locator('#template-body').fill('보존할 초안'); await closeEditor();
    // 2026-12-25: the five basic messages are listed after the event's own seven.
    const listed = () => page.locator('[data-template-id]').evaluateAll(rows => rows.map(row => row.dataset.templateId));
    check('own templates first, then the five basic ones', JSON.stringify((await listed()).slice(7)) === JSON.stringify(BASIC_TEMPLATES.map(item => item.id)));
    await search.fill('주차'); check('name search returns matching template', JSON.stringify(await listed()) === JSON.stringify([templates[3].id]));
    await search.fill('동문'); check('body search also finds wording', await row(templates[0].id).isVisible());
    await search.fill('없는문구999'); await page.getByText('조건에 맞는 템플릿이 없습니다.', { exact: true }).waitFor();
    await page.getByRole('button', { name: '전체 보기', exact: true }).click();
    check('reset restores list without clearing the editor', (await listed()).length === 12 && await peekDraft() === '보존할 초안');
    check('search and filter never write', writes.length === 0);
    await row(templates[0].id).getByRole('button', { name: '고치기', exact: true }).click();
    await page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]').getByRole('button', { name: '취소', exact: true }).click();
    check('cancel switching templates retains the unsaved editor', await page.locator('#template-body').inputValue() === '보존할 초안');
    await closeEditor();
    await capture('active-1280'); await audit('active library');
    phase = 'archive cancellation and original composition';
    await toggle(templates[0].id).click();
    await confirmAction(page, '취소');
    check('cancel does not archive', writes.length === 0 && await toggle(templates[0].id).getAttribute('aria-checked') === 'true');
    await toggle(templates[0].id).click();
    await confirmAction(page, '끄기');
    await switched(templates[0].id, false);
    check('archive preserves unsaved editor', await peekDraft() === '보존할 초안');
    check('switched-off wording stays listed with its switch off', (await listed()).length === 12 && await toggle(templates[0].id).getAttribute('aria-checked') === 'false');
    check('archived wording cannot be used or edited', await row(templates[0].id).getByRole('button', { name: '이걸로 보내기', exact: true }).count() === 0 && await row(templates[0].id).getByRole('button', { name: '고치기', exact: true }).count() === 0);
    await capture('archived-1280');
    await page.goto(base, { waitUntil: 'networkidle' }); await page.locator('#message-compose-open').click(); // the compose entry is a link on the 발송 관리 page
    await openRecipientList(page); // Reopened 2026-11-24 (시안 A): the list is folded inside the 받는 사람 panel
    await page.getByRole('checkbox', { name: new RegExp(person.name) }).first().check(); await messageStep(page, 2);
    check('archived template is absent from new message selection', await page.locator(`#campaign-template option[value="${templates[0].id}"]`).count() === 0);
    await page.getByRole('button', { name: '새 템플릿', exact: true }).click(); // the composer opens the editor popup over the draft
    await page.locator('#template-name').waitFor(); await closeEditor(); // compose opens only the editor drawer over the draft; the archived list is in the 템플릿 tab
    await page.goto(base, { waitUntil: 'networkidle' }); await openTemplatesPage(page);
    await toggle(templates[0].id).click(); await confirmAction(page, '켜기');
    await switched(templates[0].id, true);
    await row(templates[0].id).getByRole('button', { name: '이걸로 보내기', exact: true }).waitFor(); check('restore makes the original wording usable', await row(templates[0].id).getByRole('button', { name: '이걸로 보내기', exact: true }).isVisible());
    phase = 'committed archive, lost response, later denial and same request retry';
    faultTarget = templates[1].id; mode = 'lost'; faultCount = 0;
    await toggle(faultTarget).click(); await confirmAction(page, '끄기');
    const recovery = page.getByRole('region', { name: '템플릿 끄기 확인 필요', exact: true }); await recovery.waitFor();
    check('uncertain archive locks editing', await editingLocked(templates[0].id));
    const denied = page.waitForResponse(response => response.status() === 403 && response.url().includes('/commands'));
    await recovery.getByRole('button', { name: '같은 요청 다시 시도', exact: true }).click();
    await denied; await recovery.getByRole('alert').waitFor();
    check('later denial cannot settle the earlier archive', await editingLocked(templates[0].id));
    await page.setViewportSize({ width: 390, height: 844 }); await capture('unconfirmed-390'); await audit('archive recovery at 390');
    // 2026-12-23: the cards are part of the page (no inner scroll box), so the keyboard scrolls the page.
    await page.locator('body').click({ position: { x: 2, y: 2 } }); await page.keyboard.press('End');
    await page.waitForFunction(() => window.scrollY > 0); check('keyboard can scroll the locked template list', true);
    await page.keyboard.press('Home'); await page.waitForFunction(() => window.scrollY === 0); check('keyboard can return to the first template', true);
    await recovery.getByRole('button', { name: '같은 요청 다시 시도', exact: true }).click(); await recovery.waitFor({ state: 'hidden' });
    const repeated = writes.filter(w => w.payload.id === templates[1].id);
    check('recovery reuses original command and payload', repeated.length === 3 && new Set(repeated.map(w => w.commandId)).size === 1 && new Set(repeated.map(w => JSON.stringify(w.payload))).size === 1);
    check('archive is applied once', (await read()).templates.find(t => t.id === templates[1].id).version === templates[1].version + 1);
    phase = 'partial response and scoped reload receipt';
    faultTarget = templates[2].id; mode = 'partial'; faultCount = 0;
    await toggle(faultTarget).click(); await confirmAction(page, '끄기'); await recovery.waitFor();
    check('partial matching ID is not completion', await editingLocked(templates[0].id));
    const pointers = await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '');
    check('reload pointer contains no submitted wording', pointers.includes('template.archive') && !pointers.includes('사전 안내') && !pointers.includes('보존할 초안'));
    const requestsBeforeReload = writes.length; await page.reload({ waitUntil: 'networkidle' });
    await openTemplatesPage(page);
    const shared = page.getByRole('region', { name: '처리 결과 확인', exact: true }); await shared.getByText('메시지 템플릿 보관·복원', { exact: true }).waitFor();
    check('reload keeps library locked until checked', await editingLocked(templates[0].id));
    await shared.getByRole('button', { name: '서버 처리 확인', exact: true }).click();
    await newTemplateButton.waitFor(); await editingUnlocked();
    check('status confirmation does not archive again', writes.length === requestsBeforeReload);
    phase = 'matching response still needs a refreshed list';
    faultTarget = ''; armRefreshForId = templates[4].id;
    await toggle(templates[4].id).click(); await confirmAction(page, '끄기'); await recovery.waitFor();
    check('a failed list refresh retains the archive lock and receipt', await editingLocked(templates[0].id) && (await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '')).includes('template.archive'));
    const beforeRefreshCheck = writes.length;
    const failedRefresh = page.waitForResponse(response => response.status() === 503 && response.url() === templateBootstrap);
    await recovery.getByRole('button', { name: '서버 처리 확인', exact: true }).click();
    await failedRefresh; await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent === '서버 처리 확인' && !button.disabled));
    await recovery.getByRole('alert').waitFor(); check('an applied receipt does not unlock a stale list', await editingLocked(templates[0].id));
    holdRefresh = false; await recovery.getByRole('button', { name: '서버 처리 확인', exact: true }).click(); await recovery.waitFor({ state: 'hidden' });
    check('refresh recovery never repeats archive', writes.length === beforeRefreshCheck);
    phase = 'stale confirmation and narrow library';
    // The popup is modal: the other operator's save lands while it is open, and the server refuses the switch-off.
    const stale = templates[3]; await toggle(stale.id).click();
    await run('template.save', { ...stale, name: '최신 주차 안내', body: '다른 운영자가 수정한 새 안내' });
    await confirmAction(page, '끄기');
    await page.getByText(/템플릿이 변경됐습니다\. 목록을 새로고침한 뒤 다시 확인하세요/).first().waitFor();
    check('changed template is not silently archived', !(await read()).templates.find(t => t.id === stale.id).archived);
    await page.reload({ waitUntil: 'networkidle' }); await row(stale.id).getByText('최신 주차 안내', { exact: true }).waitFor();
    phase = 'concurrent editor conflict keeps the unsaved wording';
    await row(stale.id).getByRole('button', { name: '고치기', exact: true }).click(); await page.locator('#template-body').fill('내가 작성 중인 주차 문구');
    await run('template.save', { ...stale, name: '다른 운영자의 최신 주차', body: '서버에서 확정한 최신 문구' });
    await page.getByRole('button', { name: '템플릿 저장', exact: true }).click();
    await page.getByText('템플릿이 변경됐습니다. 목록을 새로고침한 뒤 다시 확인하세요', { exact: true }).first().waitFor();
    check('stale edit preserves both server and local wording', await page.locator('#template-body').inputValue() === '내가 작성 중인 주차 문구' && (await read()).templates.find(t => t.id === stale.id).body === '서버에서 확정한 최신 문구');
    await closeEditor(); // the drawer is modal: the list's refresh is behind it
    await page.getByRole('button', { name: /새로고침$/ }).click(); await row(stale.id).getByText('다른 운영자의 최신 주차', { exact: true }).waitFor();
    await row(stale.id).getByRole('button', { name: '고치기', exact: true }).click();
    await page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]').getByRole('button', { name: '취소', exact: true }).click();
    check('cancel reloading newer wording preserves the local draft', await page.locator('#template-body').inputValue() === '내가 작성 중인 주차 문구');
    await closeEditor();
    await row(stale.id).getByRole('button', { name: '고치기', exact: true }).click(); await page.getByRole('button', { name: '선택한 템플릿 편집', exact: true }).click();
    check('explicit reload uses the latest template', await page.locator('#template-body').inputValue() === '서버에서 확정한 최신 문구');
    await capture('active-390'); await audit('library at 390'); await page.setViewportSize({ width: 320, height: 740 }); await capture('active-320'); await audit('library at 320');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ ok: true, buildId: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(), checks, accessibility, errors, synthetic: true }, null, 2));
    console.log('Template library:', checks.length, 'checks passed');
  } catch (error) { console.error('Failed phase:', phase); if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); throw error; }
  finally { if (browser) await browser.close(); await f.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
