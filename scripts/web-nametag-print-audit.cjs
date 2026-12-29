'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { defaultCaptureDir, prepareCaptureDir, ensureRunTmpDir, runStamp } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { confirmInitialStaffDesk, typeTicket } = require('./audit-staff-direction.cjs');
const { personButton } = require('./roster-filter-helpers.cjs');

async function main() {
  const out = process.env.EVENTOUCH_CAPTURE_ROOT
    ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'nametag')
    : defaultCaptureDir(`nametag-${runStamp()}`);
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser;
  let page;
  const checks = [];
  const errors = [];
  const check = (name, condition) => { assert.ok(condition, name); checks.push(name); };
  const readWorkspace = async () => (await fixture.harness.database.query(
    'SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId],
  )).rows[0].payload;

  try {
    const workspace = await readWorkspace();
    const person = workspace.participants[0];
    const long = workspace.participants[1];
    long.name = '긴이름'.repeat(20);
    long.company = '긴소속'.repeat(66);
    // The Z4 badge layout cases are set up on the saved roster so the real product component renders them.
    const badgeCases = [
      { key: 'hangul3', name: '김서윤', company: '이벤터치', tier: '1', badge: true },
      { key: 'hangul4', name: '남궁서윤', company: '이벤터치', tier: '2', badge: true },
      { key: 'latin', name: 'Alexander Kim', company: 'Eventouch Labs', tier: '5', badge: true },
      { key: 'fallback', name: '가나다라마바사아자차', company: '이벤터치 글로벌 파트너스 코리아 주식회사', tier: null, badge: false },
      { key: 'nocompany', name: '이수민', company: '', tier: '1', badge: true },
    ];
    badgeCases.forEach((item, index) => {
      const target = workspace.participants[2 + index];
      Object.assign(target, { name: item.name, company: item.company });
      item.person = target;
    });
    await fixture.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(workspace)]);
    browser = await launchBrowser();
    async function open(role, viewport) {
      const context = await browser.newContext({ viewport, locale: 'ko-KR', reducedMotion: 'reduce', deviceScaleFactor: role === 'manager' ? 3 : 1 });
      await context.addCookies([{ ...cookieForContext(fixture, role), url: fixture.baseUrl }]);
      const target = await context.newPage();
      target.setDefaultTimeout(12000);
      target.on('pageerror', error => errors.push(error.message));
      await target.addInitScript(() => { window.print = () => { window.__printCalls = (window.__printCalls || 0) + 1; }; });
      return target;
    }
    const preview = () => page.getByRole('region', { name: '명찰 미리보기', exact: true });
    const paper = () => preview().getByLabel('용지 규격', { exact: true });
    const print = () => preview().getByRole('button', { name: '인쇄하기', exact: true });
    const visibleText = () => page.locator('[data-nametag-output]').innerText();
    async function inspectA11y(name) {
      await page.evaluate(axeSource);
      const problems = await page.evaluate(async () => (await window.axe.run()).violations
        .filter(item => ['moderate', 'serious', 'critical'].includes(item.impact)).map(item => item.id));
      check(`${name} accessibility: ${problems.join(', ')}`, !problems.length);
      check(`${name} has no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    async function capturePrint(name, format, width, height, identity, inspectOutput) {
      await paper().selectOption(format);
      const previousCalls = await page.evaluate(() => window.__printCalls || 0);
      await print().click();
      await page.waitForFunction((previous) => (window.__printCalls || 0) === previous + 1, previousCalls);
      check(`${name} requests native print once`, await page.evaluate(() => window.__printCalls) === previousCalls + 1);
      await page.emulateMedia({ media: 'print' });
      try {
        const output = page.locator('[data-nametag-output]');
        check(`${name} isolates the current label`, await output.isVisible() && await page.evaluate(() => Array.from(document.body.children)
          .every(node => node.hasAttribute('data-nametag-output') || getComputedStyle(node).display === 'none')));
        if (inspectOutput) await inspectOutput(output);
        const content = await visibleText();
        check(`${name} fills the saved name and company without phone or QR`, content.includes(identity.name) && (!identity.company || content.includes(identity.company)) &&
          !content.includes(identity.phone) && await output.locator('svg').count() === 0);
        const pdf = (await page.pdf({ path: path.join(out, name + '.pdf'), preferCSSPageSize: true, printBackground: true })).toString('latin1');
        const boxes = [...pdf.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)];
        const points = mm => mm * 72 / 25.4;
        check(`${name} one page and paper size ${boxes.map(box => box.slice(1)).join(', ')}`, (pdf.match(/\/Type\s*\/Page\b/g) || []).length === 1 && boxes.length === 1 &&
          Math.abs(Number(boxes[0][1]) - points(width)) < 1.5 && Math.abs(Number(boxes[0][2]) - points(height)) < 1.5);
      } finally {
        await page.emulateMedia({ media: 'screen' });
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      }
      await page.locator('[data-nametag-output]').waitFor({ state: 'detached' });
      check(`${name} restores the page and allows another print`, await print().isEnabled() && !await page.evaluate(() => document.body.classList.contains('nametag-printing')));
    }

    page = await open('manager', { width: 1280, height: 900 });
    const commands = [];
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/commands')) commands.push(request.postDataJSON());
    });
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/participants`, { waitUntil: 'networkidle' });
    async function openRosterTag(identity) {
      await page.locator('#roster-search').fill(identity.name);
      await personButton(page, identity.name).click();
      await page.getByRole('dialog').getByRole('button', { name: '명찰 인쇄', exact: true }).click();
      await preview().waitFor();
    }
    // 2026-12-23 (owner 시안): the name tag is a popup over the participant sheet, so leaving takes two Escapes.
    async function closeRosterTag() {
      await page.keyboard.press('Escape');
      await preview().waitFor({ state: 'detached' });
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
    }
    const MM = 96 / 25.4;
    // Measures the real printed DOM: glyph boxes against the artwork box, plus the rules and the badge attributes.
    const measureOutput = (output) => output.evaluate((root) => {
      const first = root.querySelector('p');
      const text = first.parentElement;
      const artwork = text.parentElement;
      const box = artwork.getBoundingClientRect();
      const lines = Array.from(text.querySelectorAll('p')).map((paragraph) => {
        const range = document.createRange();
        range.selectNodeContents(paragraph);
        const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 0);
        const union = rects.reduce((sum, rect) => ({ left: Math.min(sum.left, rect.left), right: Math.max(sum.right, rect.right), top: Math.min(sum.top, rect.top), bottom: Math.max(sum.bottom, rect.bottom) }),
          { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
        const style = getComputedStyle(paragraph);
        const kind = ['event', 'name', 'company', 'context'].find(item => paragraph.className.includes(`_${item}`)) || 'other';
        return { kind, left: union.left - box.left, right: box.right - union.right, top: union.top - box.top, bottom: box.bottom - union.bottom, fontSize: parseFloat(style.fontSize),
          fontWeight: Number(style.fontWeight), borderTop: style.borderTopWidth, borderBottom: style.borderBottomWidth, tier: paragraph.getAttribute('data-tier'), wide: paragraph.hasAttribute('data-wide'), padding: parseFloat(getComputedStyle(artwork).paddingLeft) };
      });
      return { width: box.width, height: box.height, badge: artwork.hasAttribute('data-badge'), lines };
    });
    // The product label for one saved person at 90 x 60 mm: preview state, print button, printed PDF and glyph boxes.
    async function badgeCase(item) {
      await openRosterTag(item.person);
      await paper().selectOption('label90');
      await page.waitForTimeout(300);
      const warned = await preview().getByText(/문구가 라벨에 모두 들어가지 않습니다/).count() > 0;
      check(`${item.key} print button state matches the fit result`, await print().isEnabled() === !warned);
      check(`${item.key} preview artwork is ${item.badge ? '' : 'not '}the badge layout`, await preview().locator('[data-badge]').count() === (item.badge ? 1 : 0));
      if (item.tier) check(`${item.key} name tier ${item.tier}`, await preview().locator(`[data-tier="${item.tier}"]`).count() === 1);
      else check(`${item.key} fallback keeps the current layout with no tier`, await preview().locator('[data-tier]').count() === 0);
      await preview().scrollIntoViewIfNeeded();
      await preview().locator('[data-badge], p').first().evaluate(node => node.scrollIntoView({ block: 'center' }));
      await preview().screenshot({ path: path.join(out, `product-${item.key}-preview.png`) });
      item.fits = !warned;
      if (warned) { await closeRosterTag(); return; }
      await capturePrint(`product-${item.key}-label90`, 'label90', 90, 60, item.person, async (output) => {
        const measured = await measureOutput(output);
        item.measured = measured;
        await output.locator(':scope > div').screenshot({ path: path.join(out, `product-${item.key}-print.png`) });
        check(`${item.key} printed artwork is 90 x 60 mm`, Math.abs(measured.width / MM - 90) < 0.3 && Math.abs(measured.height / MM - 60) < 0.3);
        check(`${item.key} printed artwork is ${item.badge ? '' : 'not '}the badge layout`, measured.badge === item.badge);
        if (item.badge) {
          for (const line of measured.lines) {
            const inside = ['left', 'right', 'top', 'bottom'].every(side => line[side] >= 5 * MM - 0.6);
            check(`${item.key} ${line.kind} glyphs stay inside the 5 mm margins (${['left', 'right', 'top', 'bottom'].map(side => (line[side] / MM).toFixed(2)).join('/')} mm)`, inside);
          }
          const event = measured.lines.find(line => line.kind === 'event');
          const company = measured.lines.find(line => line.kind === 'company');
          check(`${item.key} rule under the event is 2px`, event.borderBottom === '2px');
          check(`${item.key} company ${company ? 'has' : 'has no'} rule above it`, item.person.company ? company.borderTop === '2px' : !company);
          check(`${item.key} no text lighter than weight 500`, measured.lines.every(line => line.fontWeight >= 500));
        } else {
          const name = measured.lines.find(line => line.kind === 'name');
          check(`${item.key} fallback name keeps the current 9cqi / 6cqi size`, Math.abs(name.fontSize / MM - (item.person.name.length > 14 ? 5.4 : 8.1)) < 0.2);
        }
      });
      await closeRosterTag();
    }
    await openRosterTag(person);
    await inspectA11y('roster preview desktop');
    await preview().scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, 'roster-nametag-1280.png') });
    // 100 x 70 mm and A4 must not pick up the badge layout: no badge attributes and the current type sizes.
    const unchanged = (size, name, label) => async (output) => {
      const measured = await measureOutput(output);
      check(`${label} output has no badge markup`, !measured.badge && await output.locator('[data-badge], [data-tier], [data-wide]').count() === 0);
      const nameLine = measured.lines.find(line => line.kind === 'name');
      const eventLine = measured.lines.find(line => line.kind === 'event');
      check(`${label} name stays 9cqi and event 4cqi`, Math.abs(nameLine.fontSize - measured.width * .09) < .6 && Math.abs(eventLine.fontSize - measured.width * .04) < .4);
      check(`${label} padding stays 5cqi and no rules`, Math.abs(nameLine.padding - measured.width * .05) < .6 && eventLine.borderBottom === '0px');
    };
    await capturePrint('a4', 'a4', 210, 297, person, unchanged(210, person.name, 'a4'));
    await capturePrint('label90', 'label90', 90, 60, person);
    await capturePrint('label100', 'label100', 100, 70, person, unchanged(100, person.name, 'label100'));
    await closeRosterTag();
    await openRosterTag(long);
    await paper().selectOption('label90');
    await preview().getByText(/문구가 라벨에 모두 들어가지 않습니다/).waitFor();
    check('long valid text blocks a clipped small label', await print().isDisabled());
    await capturePrint('long-a4', 'a4', 210, 297, long);
    await closeRosterTag();
    for (const item of badgeCases) await badgeCase(item);
    // The same roster people on label100 and A4 never receive the badge layout.
    await openRosterTag(badgeCases[0].person);
    await paper().selectOption('label100');
    check('label100 preview of a badge-eligible name is not a badge', await preview().locator('[data-badge], [data-tier], [data-wide]').count() === 0);
    await paper().selectOption('a4');
    check('a4 preview of a badge-eligible name is not a badge', await preview().locator('[data-badge], [data-tier], [data-wide]').count() === 0);
    await paper().selectOption('label90');
    check('roster preview and repeat print issue no event write', commands.length === 0);
    fs.writeFileSync(path.join(out, 'badge-measure.json'), JSON.stringify(badgeCases.map(({ key, name, tier, badge, fits, measured }) => ({ key, name, tier, badge, fits, measured })), null, 2), { mode: 0o600 });

    page = await open('staff', { width: 390, height: 844 });
    await page.goto(`${fixture.baseUrl}/staff/events/${fixture.eventId}`, { waitUntil: 'networkidle' });
    await confirmInitialStaffDesk(page);
    await typeTicket(page, person.ticket);
    await page.getByRole('button', { name: '입장 처리', exact: true }).click();
    const result = page.getByRole('region', { name: '스캔 결과 상세', exact: true });
    await result.getByRole('button', { name: '명찰 인쇄', exact: true }).click();
    await preview().waitFor();
    // The staff name and company are now shown after the authoritative
    // post-scan identity read completes, not immediately on opening.
    await preview().getByText(person.name, { exact: true }).waitFor();
    await print().waitFor({ state: 'visible' });
    assert.equal(await print().isEnabled(), true);
    check('staff preview follows the one persisted check-in', (await readWorkspace()).checks.length === 1 && (await preview().innerText()).includes(person.name));
    check('staff preview receives focus', await preview().evaluate(node => document.activeElement === node));
    await inspectA11y('staff preview mobile');
    await page.screenshot({ path: path.join(out, 'staff-nametag-390.png') });
    await capturePrint('staff-label90', 'label90', 90, 60, person);
    await result.getByRole('button', { name: '다음 참가자', exact: true }).click();
    await preview().waitFor({ state: 'detached' });
    check('the next check-in removes the previous label', await preview().count() === 0 && (await readWorkspace()).checks.length === 1);
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({
      build: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(), checks, errors, synthetic: true, physicalPrinter: false,
    }, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ checks: checks.length, output: out }));
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
