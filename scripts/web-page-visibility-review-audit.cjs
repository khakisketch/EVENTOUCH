'use strict';
// Synthetic event: compare the operator's publication review with public UI.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const axeSource = require('axe-core').source;
const jsQR = require('../apps/web/node_modules/jsqr');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { openStudioPanel, studioReview, atStep, closeStep, pickMenu } = require('./ui-journey-helpers.cjs');

/** 그려진 QR(칸 하나가 「M x y l 1 0 …」인 path)을 실제로 읽는다. */
function readQrPath(path_) {
  const cells = [...String(path_).matchAll(/M (\d+) (\d+) l/g)].map((cell) => [Number(cell[1]), Number(cell[2])]);
  const scale = 4, quiet = 4, side = (Math.max(...cells.flat()) + 1 + quiet * 2) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (const [x, y] of cells) for (let row = 0; row < scale; row += 1) for (let column = 0; column < scale; column += 1) {
    const at = (((y + quiet) * scale + row) * side + (x + quiet) * scale + column) * 4;
    pixels[at] = pixels[at + 1] = pixels[at + 2] = 0;
  }
  return jsQR(pixels, side, side)?.data ?? null;
}

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'page-visibility-review');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser;
  try {
    const command = async (name, payload) => {
      const result = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, {
        method: 'POST', cookie: fixture.manager.cookie, body: { commandId: crypto.randomUUID(), command: name, payload },
      });
      assert.ok(result.status >= 200 && result.status < 300, `${name}: ${JSON.stringify(result.json)}`);
      return result.json;
    };
    const notice = (await command('notice.save', { title: '합성 공지', body: '합성 안내', published: true })).notice;
    await command('display.set', { type: 'notice', noticeId: notice.id });
    await command('program.save', { title: '합성 프로그램 일정', date: '2027-01-16', start: '10:00', end: '11:00', place: '합성 세션룸', published: true });
    await command('program.save', { title: '합성 둘째 날 프로그램', date: '2027-01-17', start: '10:00', end: '11:00', place: '합성 세션룸 B', published: true });
    await command('venue.save', { name: '합성 행사장', address: '서울 합성로 1' });
    const workspace = async () => (await fixture.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    const ticket = (await workspace()).participants[0].ticket;
    assert.ok(ticket);
    browser = await launchBrowser();
    const operator = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await operator.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const page = await operator.newPage();
    const publicContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
    const attendee = await publicContext.newPage();
    const registration = await publicContext.newPage();
    const ticketPage = await publicContext.newPage();
    const screen = await publicContext.newPage();
    const errors = [];
    for (const target of [page, attendee, registration, ticketPage, screen]) target.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(12000);
    const eventUrl = `${fixture.baseUrl}/event/${fixture.slug}`;
    const venueLink = target => target.getByRole('link', { name: '오시는 길', exact: true });
    await registration.goto(`${eventUrl}/register`, { waitUntil: 'networkidle' });
    await registration.locator('time[datetime="2027-01-16"]').waitFor();
    assert.equal(await venueLink(registration).getAttribute('href'), `/event/${fixture.slug}#public-venue`);
    await attendee.goto(eventUrl, { waitUntil: 'networkidle' });
    await attendee.locator('[data-guide-when]').waitFor();
    await attendee.getByRole('heading', { name: '합성 프로그램 일정', exact: true }).waitFor();
    // AD1 (2026-12-10): the venue is one fold row of the guide (no 장소 heading of its own); tapping the place opens its card.
    const venueFold = attendee.locator('details#public-venue');
    await venueFold.locator('summary[data-guide-where]').waitFor();
    if (!await venueFold.evaluate(element => element.open)) await venueFold.locator(':scope > summary').click();
    await attendee.waitForFunction(() => document.querySelector('details#public-venue')?.open === true);
    const publicProgramDates = async () => attendee.getByRole('region', { name: '시간표', exact: true }).locator('h3 time[datetime]').evaluateAll(elements => elements.map(element => element.getAttribute('datetime')));
    assert.deepEqual(await publicProgramDates(), ['2027-01-16', '2027-01-17'], 'each program day exposes its actual date in datetime');
    await screen.goto(`${fixture.baseUrl}/screen/${fixture.slug}`, { waitUntil: 'networkidle' });
    await screen.getByText('합성 공지', { exact: true }).waitFor();
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/page`, { waitUntil: 'networkidle' });
    // 미리보기의 버튼은 모두 꺼져 있고, 휴대폰 그림에 마우스를 올리면 까닭을 말한다.
    assert.ok(await page.locator('[title="미리보기의 단추는 작동하지 않습니다."]').count(), 'read-only preview controls are explained');
    // The preview is a picture of the home: its four menus are drawn and none can be pressed.
    const drawn = page.getByRole('region', { name: '390×700 홈 디자인 미리보기' });
    assert.deepEqual([await drawn.locator('[data-home-tile]').count(), await drawn.locator('button[data-home-tile], a[data-home-tile]').count()], [4, 0]);
    // 자주 쓰지 않는 버튼은 ⋯ 안에 있다: 행사 안내의 링크와 QR도 거기서 연다.
    await pickMenu(page, '행사 안내 링크와 QR');
    const guideDialog = await atStep(page, 'guide-link');
    const guideUrl = (await guideDialog.innerText()).match(/https?:\/\/\S+/)[0];
    const qrAddress = new URL(guideUrl);
    assert.equal(qrAddress.origin, new URL(fixture.baseUrl).origin);
    assert.equal(qrAddress.pathname, `/event/${fixture.slug}`);
    assert.equal(qrAddress.search, '', 'attendee QR excludes login, ticket and private query tokens');
    assert.equal(qrAddress.hash, '', 'attendee QR excludes console deep links and fragments');
    // The QR is the react-qr-code svg (viewBox 0 0 256 256 and a `d` of module squares), not an icon of the menu or the dialog chrome: pick the svg with the most path data.
    const qrPathOf = (scope) => scope.locator('svg').evaluateAll((svgs) => svgs.map((svg) => svg.querySelector('path:last-of-type')?.getAttribute('d') ?? '').sort((a, b) => b.length - a.length)[0] || null);
    const screenQr = await qrPathOf(guideDialog);
    assert.equal(readQrPath(screenQr), guideUrl, 'the QR in the window opens the address written beside it');
    assert.equal(readQrPath(await qrPathOf(page.locator('body > article'))), guideUrl, 'the QR printed on A4 opens the same address');
    const [guidePage] = await Promise.all([operator.waitForEvent('page'), guideDialog.getByRole('button', { name: '행사 안내 열어 보기', exact: true }).click()]);
    await guidePage.waitForLoadState('domcontentloaded');
    assert.equal(guidePage.url(), eventUrl, 'the operator can open the same guide');
    await guidePage.close();
    await closeStep(page);
    await openStudioPanel(page, 'exposure');
    const dateToggle = page.getByRole('switch', { name: /^(일정 보기|행사 일시 보기)$/ });
    const programToggle = page.getByRole('switch', { name: '시간표 보기', exact: true });
    const noticeToggle = page.getByRole('switch', { name: '공지 보기', exact: true });
    const venueToggle = page.getByRole('switch', { name: '장소 보기', exact: true });
    const save = async () => {
      await page.getByRole('button', { name: '초안 저장', exact: true }).click();
      await page.getByText('초안을 저장했습니다. 참가자 화면에는 게시 전까지 적용되지 않습니다.', { exact: true }).waitFor();
    };
    const review = () => studioReview(page);
    /** 게시하면 바뀌는 것 한 줄. 이름, 지금, 게시하면을 모두 말한다. */
    const change = (dialog, label) => dialog.getByRole('list', { name: '바뀌는 것', exact: true }).getByRole('listitem').filter({ hasText: label });
    const says = async (dialog, label, before, after) => assert.match((await change(dialog, label).innerText()).replace(/\s+/g, ' '), new RegExp(`지금: ${before} 게시하면: ${after}`), `the review names ${label}`);
    const publish = async (dialog) => {
      await dialog.getByRole('button', { name: '게시하기', exact: true }).click();
      await page.getByText('게시했습니다. 이 행사를 보는 참가자에게 새 디자인이 적용되었습니다.', { exact: true }).waitFor();
    };
    const audit = async (target, label) => {
      await target.evaluate(axeSource);
      const result = await target.evaluate(async () => ({ overflow: document.documentElement.scrollWidth > innerWidth + 1,
        violations: (await window.axe.run(document)).violations.filter(item => ['serious', 'critical'].includes(item.impact)).map(item => item.id) }));
      assert.equal(result.overflow, false, `${label}: no horizontal overflow`);
      assert.deepEqual(result.violations, [], `${label}: no serious or critical accessibility findings`);
    };

    // Hiding the event fact does not hide session dates or ticket dates.
    await dateToggle.uncheck();
    await save();
    let dialog = await review();
    await dialog.screenshot({ path: path.join(out, 'schedule-review-1280.png') });
    assert.match(await dialog.innerText(), /참가자 휴대폰에 바로 보입니다/);
    await says(dialog, '행사 일시 보기', '보기', '숨김');
    assert.equal(await dialog.getByRole('listitem').count(), 1, 'only the changed setting is listed: the program schedule is a separate setting');
    await attendee.reload({ waitUntil: 'networkidle' });
    await attendee.locator('[data-guide-when]').waitFor();
    const draftBeforeCancel = await workspace();
    await dialog.getByRole('button', { name: '취소', exact: true }).click();
    assert.equal((await workspace()).pageExperience.publishedAt, draftBeforeCancel.pageExperience.publishedAt, 'leaving review does not publish');
    dialog = await review();
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await audit(page, `review ${width}`);
      await dialog.screenshot({ path: path.join(out, `schedule-review-${width}-verified.png`) });
    }
    await publish(dialog);
    await attendee.reload({ waitUntil: 'networkidle' });
    assert.equal(await attendee.locator('[data-guide-when]').count(), 0, 'event fact is hidden');
    await attendee.getByRole('heading', { name: '합성 프로그램 일정', exact: true }).waitFor();
    assert.deepEqual(await publicProgramDates(), ['2027-01-16', '2027-01-17'], 'program days remain visible with their actual dates independently of the event fact');
    const dateFilter = attendee.getByRole('group', { name: '프로그램 날짜 선택', exact: true });
    assert.equal(await dateFilter.getByRole('button').count(), 3, 'a multi-day program offers all days and each actual date');
    await dateFilter.getByRole('button').nth(2).click();
    assert.deepEqual(await publicProgramDates(), ['2027-01-17'], 'a selected program date filters out the other day');
    assert.equal(await attendee.getByRole('heading', { name: '합성 둘째 날 프로그램', exact: true }).count(), 1);
    await dateFilter.getByRole('button').first().click();
    assert.deepEqual(await publicProgramDates(), ['2027-01-16', '2027-01-17'], 'all dates restores the complete published schedule');
    await ticketPage.goto(`${eventUrl}/ticket?ticket=${encodeURIComponent(ticket)}`, { waitUntil: 'networkidle' });
    await ticketPage.getByRole('heading', { name: '모바일 티켓' }).waitFor();
    await ticketPage.getByText('2027-01-16', { exact: true }).first().waitFor();
    await venueLink(ticketPage).waitFor();
    await registration.reload({ waitUntil: 'networkidle' });
    assert.equal(await registration.locator('time').count(), 0, 'the published setting hides the registration date');
    await venueLink(registration).waitFor();
    await screen.reload({ waitUntil: 'networkidle' });
    await screen.getByText('2027년 1월 16일 (토)', { exact: true }).first().waitFor();
    await attendee.screenshot({ path: path.join(out, 'attendee-schedule-hidden.png'), fullPage: true });

    // Venue visibility controls venue guidance, not program places or booth maps.
    await page.setViewportSize({ width: 1280, height: 900 });
    await venueToggle.uncheck();
    await save(); dialog = await review();
    await says(dialog, '장소 보기', '보기', '숨김');
    await publish(dialog);
    await attendee.reload({ waitUntil: 'networkidle' });
    assert.equal(await attendee.locator('#public-venue').count(), 0);
    assert.match(await attendee.locator('#public-program').locator('..').innerText(), /합성 세션룸/, 'program place is independent of venue visibility');
    await screen.reload({ waitUntil: 'networkidle' });
    await screen.getByText('합성 행사장', { exact: true }).first().waitFor();

    // Every pending change is named; what was published before is not repeated.
    await page.setViewportSize({ width: 1280, height: 900 });
    await noticeToggle.uncheck();
    await programToggle.uncheck();
    await venueToggle.uncheck();
    await save();
    dialog = await review();
    for (const label of ['공지 보기', '시간표 보기']) await says(dialog, label, '보기', '숨김');
    assert.equal(await dialog.getByRole('listitem').count(), 2, 'settings already hidden to participants are not listed again');
    await dialog.screenshot({ path: path.join(out, 'all-hidden-review.png') });
    await publish(dialog);
    await attendee.reload({ waitUntil: 'networkidle' });
    assert.equal(await attendee.locator('[data-guide-when]').count(), 0);
    assert.equal(await attendee.getByRole('heading', { name: '합성 공지', exact: true }).count(), 0);
    assert.equal(await attendee.getByRole('heading', { name: '합성 프로그램 일정', exact: true }).count(), 0);
    assert.equal(await attendee.locator('#public-venue').count(), 0);
    await attendee.goto(`${eventUrl}/home`, { waitUntil: 'networkidle' });
    await attendee.getByRole('button', { name: /^모바일 티켓/u }).waitFor();
    // 2026-12-16 (AG1): 공지사항은 기본 네 칸의 하나라 칸은 남고, 메뉴를 끄면 칸이 공지를 내보이지 않는다(「아직 없어요」).
    assert.equal(await attendee.getByRole('button', { name: /^공지사항/u }).count(), 1);
    assert.match(await attendee.getByRole('button', { name: /^공지사항/u }).innerText(), /아직 없어요/);
    await ticketPage.reload({ waitUntil: 'networkidle' });
    await ticketPage.getByText('2027-01-16', { exact: true }).first().waitFor();
    await registration.reload({ waitUntil: 'networkidle' });
    for (const target of [registration, ticketPage]) {
      assert.equal(await venueLink(target).count(), 0);
      assert.equal(await target.getByText('합성 행사장', { exact: true }).count(), 0);
    }
    await screen.reload({ waitUntil: 'networkidle' });
    await screen.getByText('합성 공지', { exact: true }).waitFor();

    // A switched-on setting is not a promise that disabled features are shown.
    await dateToggle.check(); await noticeToggle.check(); await programToggle.check(); await venueToggle.check();
    await save(); dialog = await review();
    for (const label of ['공지 보기', '행사 일시 보기', '장소 보기', '시간표 보기']) await says(dialog, label, '숨김', '보기');
    await publish(dialog);
    const eventRecord = (await fixture.harness.database.query('SELECT payload FROM events WHERE id=$1', [fixture.eventId])).rows[0].payload;
    await command('event.features', { features: eventRecord.features.filter(value => value !== 'venue'), expectedFeatures: eventRecord.features });
    await page.reload({ waitUntil: 'networkidle' });
    await openStudioPanel(page, 'exposure');
    assert.equal(await page.getByRole('radiogroup', { name: '미리보기 기준' }).count(), 0, 'a published page has nothing to switch');
    assert.ok(await page.getByRole('radiogroup', { name: '미리보기 대상' }).count() > 0, 'the preview head itself is still there');
    assert.equal(await page.getByText('전체 항목 노출', { exact: false }).count(), 0);
    await attendee.goto(eventUrl, { waitUntil: 'networkidle' });
    assert.equal(await attendee.locator('#public-venue').count(), 0, 'disabled venue feature stays hidden despite enabled setting');

    // A published page setting does not make a DRAFT event public.
    const draftId = `draft-page-${crypto.randomUUID()}`;
    await fixture.helpers.insertEvent(fixture.harness.database, {
      id: draftId, slug: draftId, orgId: fixture.helpers.LEGACY_ORG,
      payload: { id: draftId, slug: draftId, name: '합성 기획 행사', stage: 'DRAFT', date: '2027-02-01', start: '09:00', end: '17:00', capacity: 100, features: ['venue'] },
      workspace: fixture.helpers.emptyWorkspace(),
    });
    await fixture.helpers.insertMembership(fixture.harness.database, fixture.manager.id, draftId, ['all']);
    const draftEventUrl = `${fixture.baseUrl}/event/${draftId}`;
    const unavailable = await attendee.goto(draftEventUrl, { waitUntil: 'networkidle' });
    assert.equal(unavailable.status(), 404, 'a planning-stage event has no public event page');
    await page.goto(`${fixture.baseUrl}/console/events/${draftId}/page`, { waitUntil: 'networkidle' });
    await page.locator('[data-row-menu]').first().click();
    await page.getByRole('menuitem', { name: '기본 디자인으로 바꾸기', exact: true }).waitFor();
    assert.equal(await page.getByRole('menuitem', { name: '행사 안내 링크와 QR', exact: true }).count(), 0, 'private planning events do not offer a public guide QR');
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('[title="미리보기의 단추는 작동하지 않습니다."]').count(), 'planning-stage preview controls are explained'); // 2026-12-01: 안내 문구는 미리보기 무대의 tooltip으로 남았다
    await openStudioPanel(page, 'exposure');
    await page.locator('#home-intro').fill('합성 기획 행사 안내');
    await save();
    dialog = await review();
    await dialog.screenshot({ path: path.join(out, 'draft-review-1280.png') });
    assert.match(await dialog.innerText(), /기획 단계라 게시해도 참가자에게는 보이지 않습니다/, 'review explains that publishing page settings does not publish the event');
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await audit(page, `planning review ${width}`);
      // 아주 긴 글이 와도 창 안에서 줄이 바뀐다.
      const overflow = await change(dialog, '행사 소개').evaluate(element => {
        const probe = element.cloneNode(true);
        const words = [...probe.querySelectorAll('*')].at(-1) ?? probe;
        words.textContent = '합성긴변경값'.repeat(100);
        element.after(probe);
        const result = probe.scrollWidth > probe.clientWidth + 1 || element.closest('[data-step-dialog]').scrollWidth > innerWidth + 1;
        probe.remove();
        return result;
      });
      assert.equal(overflow, false, `long comparison values still wrap at ${width}px`);
      await dialog.screenshot({ path: path.join(out, `draft-review-${width}.png`) });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await dialog.getByRole('button', { name: '게시하기', exact: true }).click();
    await page.getByText(/기획 단계라 참가자에게는 아직 보이지 않습니다/).first().waitFor();
    await page.getByText('페이지 게시됨 · 행사 비공개', { exact: true }).first().waitFor();
    assert.equal(await page.getByRole('radiogroup', { name: '미리보기 기준' }).count(), 0, 'a published page has nothing to switch');
    assert.ok(await page.getByRole('radiogroup', { name: '미리보기 대상' }).count() > 0, 'the preview head itself is still there');
    await page.getByText(/기획 단계라 참가자에게는 아직 보이지 않습니다/).first().waitFor();
    await page.screenshot({ path: path.join(out, 'draft-published-1280.png'), fullPage: true });
    assert.equal((await attendee.goto(draftEventUrl, { waitUntil: 'networkidle' })).status(), 404, 'saving page settings does not expose the event');
    const transition = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${draftId}/commands`, {
      method: 'POST', cookie: fixture.manager.cookie, body: { commandId: crypto.randomUUID(), command: 'event.stage', payload: { stage: 'READY' } },
    });
    assert.equal(transition.status, 200);
    assert.equal((await attendee.goto(draftEventUrl, { waitUntil: 'networkidle' })).status(), 200, 'operational readiness exposes the event');
    // The intro folds behind 「행사 소개」 on the public guide; opening it shows the published text.
    await attendee.locator('summary').filter({ hasText: '행사 소개' }).click();
    await attendee.getByText('합성 기획 행사 안내', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('page visibility: review matches event fact, program, notice, venue, home and ticket scopes');
  } finally {
    await browser?.close();
    await fixture.close();
  }
}
main().catch(error => { console.error(String(error.stack || error).replace(/https?:\/\/[^\s]+/g, '[url]')); process.exitCode = 1; });
