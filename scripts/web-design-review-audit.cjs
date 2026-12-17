'use strict';

// Same fixture/data shape on both sides of a visual-only review. No existing
// deployment, retained user data or provider is touched. --before reads the
// incumbent production build; the default verifies the refined build.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { settleConsoleLanding } = require('./ui-journey-helpers.cjs');
const before = process.argv.includes('--before');
const out = (process.env.CAPTURE_DIR || '').trim()
  || path.join(defaultCaptureDir(`design-review-${runStamp()}`), before ? 'before' : 'after');

async function main() {
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const errors = [];
  const checks = [];
  const run = async (command, payload) => {
    const r = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload },
    });
    assert.ok(r.status >= 200 && r.status < 300, JSON.stringify(r));
    return r.json;
  };
  try {
    const ownerCookie = await f.helpers.sessionCookie(f.harness, `audit-owner-${f.suffix}`);
    const invitation = await f.helpers.requestJson(f.harness.baseUrl, '/api/auth/invitations', {
      method: 'POST', cookie: ownerCookie,
      body: { commandId: crypto.randomUUID(), name: '통합 감사 매니저', email: 'event-manager@example.test', role: 'MANAGER', eventId: f.eventId },
    });
    assert.ok([200, 201].includes(invitation.status), JSON.stringify(invitation));
    await run('event.features', { features: ['draw', 'poll', 'reward', 'screen', 'venue', 'stamp', 'survey', 'qa'] });
    await run('notice.save', { title: '동문 입장 안내', body: '참가자는 동문에서 티켓을 보여 주세요.', published: true });
    await run('booth.save', { name: '체험 부스', zone: '동문', status: 'OPEN', capacity: 100, limit: 1 });
    await run('module.save', { type: 'survey', title: '행사 만족도', questions: '전반 만족\n장소 만족' });
    await run('module.save', { type: 'qa', title: '운영자에게 질문' });
    await run('report.create', { title: '행사 결과', subtitle: '행사 운영 결과', summary: '현장 운영 결과를 기록합니다.', sections: ['overview', 'attendance'] });
    for (const [stage, name] of [['ENDED', '읽기전용 종료 행사'], ['ARCHIVED', '읽기전용 보관 행사']]) {
      const id = `design-${stage.toLowerCase()}-${f.suffix}`;
      await f.helpers.insertEvent(f.harness.database, { orgId: f.helpers.LEGACY_ORG, id, slug: id,
        payload: { id, slug: id, name, stage, date: '2027-01-16', start: '09:00', end: '17:00', features: ['screen'] },
        workspace: f.helpers.emptyWorkspace(),
      });
    }
    browser = await launchBrowser();
    const context = await browser.newContext();
    await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(ownerCookie.slice('etko_session='.length)), url: f.baseUrl }]);
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    const screens = [
      ['events', '/console', '#console-event-directory'],
      ['team', '/console/team', '#team-members'],
      // Reopened 2026-11-20: 공지·안내가 탭 화면(#content-panel)으로 바뀌어 구역 id #content-notices가 없다. 공지 탭 패널이 그려지면 준비된 것으로 본다.
      ['content', `/console/events/${f.eventId}/content`, '#content-panel'],
      ['reports', `/console/events/${f.eventId}/reports`, '#reports-list'],
    ];
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const [name, route, marker] of screens) {
        await page.goto(f.baseUrl + route, { waitUntil: 'networkidle' });
        if (name === 'events') { await settleConsoleLanding(page, f.baseUrl); await page.goto(f.baseUrl + route, { waitUntil: 'networkidle' }); }
        await page.locator(marker).waitFor();
        await page.screenshot({ path: path.join(out, `${name}-${width}.png`), fullPage: true });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}/${width} overflow`);
        const targets = await page.locator('main button:visible').evaluateAll(els => els.map(el => {
          const r = el.getBoundingClientRect();
          // V3.3 V9/H11 (DESIGN.md): the screen-level underline tabs are 36px tall on wide fine-pointer screens only; phones and touch keep 44px.
          return { name: el.textContent.trim(), width: r.width, height: r.height, headerTab: el.getAttribute('role') === 'tab' && Boolean(el.closest('[class*="switch"]')) };
        }));
        const minHeight = t => t.headerTab && width >= 769 ? 36 : 44;
        // The baseline records incumbent defects; the delivered build must pass.
        if (!before) assert.ok(targets.every(t => t.width >= 44 && t.height >= minHeight(t)), `${name}/${width}: target below 44px ${JSON.stringify(targets.filter(t => t.width < 44 || t.height < minHeight(t)))}`);
        checks.push({ name, width, overflow: false, targets });
        if (!before && name === 'content') {
          // Reopened 2026-11-20: 공지 행은 눌러서 편집기를 여는 한 줄(LedgerRow)로 바뀌었고, 삭제는 편집기 안의 '삭제'(파괴 버튼)로 옮겨졌다.
          // 같은 의도를 새 구성에서 확인한다: 삭제는 다른 작업 버튼과 색이 구분되고, 키보드 Enter로 확인이 열리며, 확인은 편집기 폭을 거의 다 쓰는 자기 줄을 차지하고, 취소하면 편집 내용이 남는다.
          await page.locator('li').filter({ hasText: '동문 입장 안내' }).first().getByRole('button').first().click();
          // v1.2: the notice screen also carries the timetable image form, so take the notice editor by its 공지 내용 field.
          const editor = page.locator('#content-panel form').filter({ hasText: '공지 내용' });
          await editor.waitFor();
          const remove = editor.getByRole('button', { name: '삭제', exact: true });
          const review = editor.getByRole('button', { name: '게시 검토', exact: true });
          assert.notEqual(await remove.evaluate(el => getComputedStyle(el).color), await review.evaluate(el => getComputedStyle(el).color));
          await remove.focus();
          await page.keyboard.press('Enter');
          // 2026-12-17 소유자 결정(DC1): 삭제 확인은 인라인 줄이 아니라 모달 대화상자다. 화면 안에 들어오고, 안전한 쪽(취소)에서 시작한다.
          const confirm = page.getByRole('alertdialog', { name: '삭제 확인', exact: true });
          await confirm.waitFor();
          const confirmBounds = await confirm.boundingBox();
          assert.ok(confirmBounds && confirmBounds.x >= 0 && confirmBounds.x + confirmBounds.width <= width,
            `${width}: delete confirmation dialog must fit the viewport`);
          assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), '취소', `${width}: focus starts on the safe choice`);
          await page.screenshot({ path: path.join(out, `content-confirm-${width}.png`), fullPage: true });
          await page.keyboard.press('Escape');
          await confirm.waitFor({ state: 'hidden' });
          assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), '삭제', `${width}: focus returns to the delete button`);
          await page.getByRole('heading', { name: '공지 편집: 동문 입장 안내', exact: true }).waitFor();
          checks.push({ name: 'delete-confirm-cancel', width, preserved: true, keyboard: 'Enter' });
        }
        if (!before && name === 'team') {
          await page.getByText('event-manager@example.test', { exact: true }).waitFor();
          await page.getByText('담당 행사: 감사 검증 행사', { exact: true }).waitFor();
          checks.push({ name: 'team-full-identity', width, fieldsVisible: true });
        }
        if (!before && name === 'reports') {
          const cells = await page.locator('main table tbody tr:first-child td:last-child').evaluateAll(els => els.map(el => ({ align: getComputedStyle(el).textAlign, numeric: getComputedStyle(el).fontVariantNumeric })));
          assert.ok(cells.length && cells.every(c => c.align === 'right' && c.numeric.includes('tabular-nums')), JSON.stringify(cells));
          checks.push({ name: 'numeric-alignment', width, cells });
        }
      }
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ at: new Date().toISOString(), buildId: fs.readFileSync(path.join(__dirname, '../apps/web/.next/BUILD_ID'), 'utf8').trim(), role: 'AGENCY', simulation: 'isolated PostgreSQL fixture and Chromium; no provider delivery', checks, errors }, null, 2), { mode: 0o600 });
    console.log(`[design-review] ${checks.length} rendered/interaction checks passed (${before ? 'before' : 'after'})`);
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
