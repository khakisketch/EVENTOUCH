'use strict';
const { settleLayout } = require('./ui-journey-helpers.cjs');
// Synthetic team members only; the API and PostgreSQL schema are isolated.
const assert = require('node:assert/strict');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'team-role-switch');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  try {
    const cookie = await f.helpers.sessionCookie(f.harness, `audit-owner-${f.suffix}`);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(cookie.slice('etko_session='.length)), url: f.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.dismiss());
    await page.goto(`${f.baseUrl}/console/team`);
    await page.getByRole('list', { name: '구성원 목록' }).waitFor();
    // 2026-12-02 staff freeze: 현장 스태프 is no longer a role to pick, so the existing STAFF account moves to 조직 구성원 here.
    const id = `audit-staff-${f.suffix}`.toLowerCase();
    const other = `audit-manager-${f.suffix}`.toLowerCase();
    const panel = page.locator(`#org-role-panel-${id}`);
    const toggle = page.locator(`#member-open-${id}`);
    const otherToggle = page.locator(`#member-open-${other}`);
    const drawer = page.getByRole('dialog');
    const closeDrawer = () => drawer.getByRole('button', { name: '닫기', exact: true }).last().click();
    const staff = panel.getByRole('radio', { name: '조직 구성원', exact: false });
    await toggle.click();
    await panel.waitFor();
    assert.equal(await panel.getByRole('radio', { name: '현장 스태프', exact: false }).count(), 1, 'an existing STAFF row names 현장 스태프 as its current role');
    assert.equal(await panel.getByRole('radio', { name: '현장 스태프', exact: false }).isChecked(), true);
    await staff.check();
    // The drawer is docked beside the list: leaving it by 닫기 or by choosing
    // another row asks about the unsaved role pick first.
    await closeDrawer();
    let review = panel.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
    await review.getByText(/고른 역할은 저장되지 않습니다/).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.closest('[role="alertdialog"]') && document.activeElement.tagName !== 'BUTTON'), true, 'the question takes the focus, so Enter does not discard the choice');
    await page.screenshot({ path: path.join(out, 'role-discard-review-1280.png'), fullPage: true });
    await review.getByRole('button', { name: '계속 고치기' }).click();
    assert.equal(await staff.isChecked(), true, 'cancel preserves selected role');
    await panel.getByRole('button', { name: '역할 바꾸기', exact: true }).first().click();
    await panel.getByRole('alertdialog').getByRole('button', { name: '역할 바꾸기', exact: true }).waitFor();
    // 2026-12-23 (owner 시안): the role confirmation is a popup over the drawer (itself a centre popup), so it is left first and
    // neither 닫기 nor another row can be reached behind it.
    await panel.getByRole('alertdialog').getByRole('button', { name: '취소', exact: true }).click();
    assert.equal(await panel.getByRole('alertdialog').count(), 0, 'cancel closes the role confirmation');
    await closeDrawer();
    await review.getByRole('button', { name: '계속 고치기' }).click();
    assert.equal(await staff.isChecked(), true, 'close cancellation preserves selected role');
    assert.equal(await page.locator(`#org-role-panel-${other}`).count(), 0);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await closeDrawer();
      await review.getByText(/고른 역할은 저장되지 않습니다/).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `overflow ${width}`);
      await settleLayout(page);
      await page.evaluate(axeSource);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id} ${JSON.stringify(v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]))}`)), []);
      if (width === 390) await page.screenshot({ path: path.join(out, 'role-discard-review-390.png'), fullPage: true });
      await review.getByRole('button', { name: '계속 고치기' }).click();
    }
    await closeDrawer();
    await review.getByRole('button', { name: '저장하지 않고 닫기' }).click();
    await otherToggle.click();
    await page.locator(`#org-role-panel-${other}`).waitFor();
    assert.equal(await panel.count(), 0);
    await closeDrawer();
    await toggle.click();
    await staff.check();
    const attempts = [];
    let releaseResponse, markCommitted;
    const responseHeld = new Promise((resolve) => { releaseResponse = resolve; });
    const committed = new Promise((resolve) => { markCommitted = resolve; });
    await page.route(/\/api\/auth\/organizations\/[^/]+\/members\/[^/]+$/, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      attempts.push(route.request().postDataJSON());
      if (attempts.length === 1) {
        const response = await route.fetch();
        assert.ok(response.ok(), 'first role change committed');
        markCommitted();
        await responseHeld;
        return route.abort('failed');
      }
      return route.continue();
    });
    await panel.getByRole('button', { name: '역할 바꾸기', exact: true }).first().click();
    await panel.getByRole('alertdialog').getByRole('button', { name: '역할 바꾸기', exact: true }).click();
    await committed;
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), true, 'in-flight attempt cannot be discarded');
    assert.equal(await page.locator(`#org-role-panel-${other}`).count(), 0);
    releaseResponse();
    await panel.getByText(/같은 요청으로 다시 시도하세요/).waitFor();
    // The retry popup stays open after a lost response; leave it before trying to close the drawer.
    await panel.getByRole('alertdialog').getByRole('button', { name: '취소', exact: true }).click();
    await closeDrawer();
    await panel.getByText(/진행 중이거나 결과를 확인하지 못한 역할 변경/).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), true, 'unknown attempt remains available');
    assert.equal(await page.locator(`#org-role-panel-${other}`).count(), 0);
    await panel.getByRole('button', { name: '같은 요청으로 다시 시도' }).first().click();
    await panel.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]').getByRole('button', { name: '같은 요청으로 다시 시도' }).click();
    // Reopened 2026-11-24: 상태·역할 안내는 바뀐 값을 따옴표로 묶는다.
    await page.getByText(/조직 역할을 ‘조직 구성원’(?:으로|로) 바꿨습니다/).waitFor();
    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts[1], attempts[0], 'retry replays the same request');
    assert.deepEqual(errors, []);
    console.log('Team role switch audit passed');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
