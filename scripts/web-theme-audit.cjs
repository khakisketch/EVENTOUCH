'use strict';
const { openPlayHub } = require('./attendee-play-hub.cjs');

// Participant theme editor -> real API -> isolated PostgreSQL -> independent
// public browsers. The gateway may lose committed responses, never invent data.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { prepareCaptureDir, ensureCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const path = require('node:path');
const { startOwnedNext, ensureAuditDatabaseEnv } = require('./audit-fixture.cjs');
const { atStep, openStudioList, openStudioPanel } = require('./ui-journey-helpers.cjs');
ensureAuditDatabaseEnv();
const { chromium } = require('playwright');
const axeSource = require('axe-core').source;
const { emptyWorkspace } = require('../server/state');
const { startApiHarness, insertAccount, insertEvent, insertMembership, sessionCookie, requestJson, LEGACY_ORG } = require('../tests/helpers/postgres-api-server.cjs');
const { startWebApiGateway } = require('../tests/helpers/web-api-gateway.cjs');

const directory = process.env.EVENTOUCH_CAPTURE_ROOT
  ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'theme-real')
  : defaultCaptureDir(`theme-real-${runStamp()}`);

async function commandClick(page, button, name) {
  const pending = page.waitForResponse((response) => {
    if (response.request().method() !== 'POST' || !response.url().includes('/commands')) return false;
    try { return response.request().postDataJSON().command === name; } catch { return false; }
  });
  pending.catch(() => {});
  await button.click();
  if (name === 'attendee.page.publish-reviewed') {
    await (await atStep(page, 'publish')).getByRole('button', { name: '게시하기', exact: true }).click();
  }
  const response = await pending;
  // Best-effort body for the failure message only; the status check stays exact (see web-hanwool-audit).
  const data = await response.json().catch(() => null);
  assert.ok(response.ok(), `${name}: ${response.status()} ${JSON.stringify(data)}`);
  await page.waitForLoadState('networkidle');
  return data;
}

async function assertAxe(page, name) {
  // Inject test instrumentation through the browser protocol without changing
  // the page's production CSP or disabling it for application scripts.
  await page.evaluate(axeSource);
  const findings = await page.evaluate(async () => {
    const result = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] });
    return result.violations.filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => ({ id: item.id, nodes: item.nodes.map((node) => node.html) }));
  });
  assert.deepEqual(findings, [], `${name}: blocking accessibility findings`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${name}: horizontal overflow`);
}

// Studio controls are radio groups inside panels; pick one by group and option.
const choose = (page, group, name) => page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name, exact: true }).click();

async function main() {
  prepareCaptureDir(directory);
  // Uploaded banners and browser profiles stay under this run's
  // private tree, never the shared /tmp/opencode directory.
  process.env.TMPDIR = ensureRunTmpDir(directory);
  let harness, owned, gateway, browser;
  const pages = [];
  const errors = [];
  let phase = 'setup';
  try {
    harness = await startApiHarness();
    const suffix = crypto.randomUUID().replace(/-/g, '');
    const managerId = `theme-manager-${suffix}`;
    const eventA = `theme-a-${suffix}`, eventB = `theme-b-${suffix}`;
    await insertAccount(harness.database, { orgId: LEGACY_ORG, id: `theme-owner-${suffix}`, role: 'AGENCY', name: '디자인 검증 소유자', email: `theme-owner-${suffix}@example.test` });
    await insertAccount(harness.database, { orgId: LEGACY_ORG, id: managerId, role: 'MANAGER', name: '디자인 검증 운영자', email: `${managerId}@example.test` });
    for (const [id, name] of [[eventA, '디자인 검증 행사 A'], [eventB, '변경하지 않은 행사 B']]) {
      await insertEvent(harness.database, { orgId: LEGACY_ORG, id, slug: id, payload: { id, slug: id, name, stage: 'LIVE', date: '2027-01-17', start: '09:00', end: '17:00', capacity: 100, features: ['draw', 'poll', 'screen'] }, workspace: emptyWorkspace() });
    }
    await insertMembership(harness.database, managerId, eventA, ['all']);
    const cookie = await sessionCookie(harness, managerId);
    const imported = await requestJson(harness.baseUrl, `/api/events/${eventA}/commands`, {
      method: 'POST', cookie,
      body: { commandId: `theme-person-${crypto.randomUUID()}`, command: 'participant.import', payload: { rows: [{ name: '디자인 검증 참가자', phone: '01000000001', company: '검증 업체' }] } },
    });
    assert.equal(imported.status, 200);
    owned = await startOwnedNext({ apiBase: harness.baseUrl });
    gateway = await startWebApiGateway({ apiBase: harness.baseUrl, webBase: owned.baseUrl, loseFirstResponseFor: ['attendee.page.save', 'attendee.page.publish-reviewed'] });
    browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {});
    const newPage = async (context) => {
      const page = await context.newPage(); pages.push(page);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('dialog', (dialog) => dialog.accept());
      return page;
    };
    const operatorContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await operatorContext.addCookies([{ name: 'etko_session', value: decodeURIComponent(cookie.slice('etko_session='.length)), url: gateway.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const editor = await newPage(operatorContext);
    const attendee = await newPage(await browser.newContext({ viewport: { width: 390, height: 844 } }));
    const second = await newPage(await browser.newContext({ viewport: { width: 320, height: 568 } }));
    const readPublic = async (id = eventA) => {
      const result = await requestJson(harness.baseUrl, `/api/public/events/${id}`);
      assert.equal(result.status, 200); return result.json.workspace.pageExperience.published;
    };
    const readWorkspace = async () => (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventA])).rows[0].payload;
    const before = await readPublic();
    const beforeB = await readPublic(eventB);
    await attendee.goto(`${gateway.baseUrl}/event/${eventA}/home`, { waitUntil: 'networkidle' });
    await attendee.getByRole('heading', { name: '디자인 검증 행사 A', exact: true }).waitFor();

    phase = 'open existing event editor';
    await editor.goto(`${gateway.baseUrl}/console/events/${eventA}/page`, { waitUntil: 'networkidle' });
    await editor.getByRole('button', { name: '초안 저장', exact: true }).waitFor();

    phase = 'custom image and text preview';
    // A genuine PNG made locally; no tracking URL or SVG is uploaded.
    const image = await newPage(await browser.newContext({ viewport: { width: 640, height: 336 } }));
    await image.setContent('<html><body style="margin:0;background:#21433a"><div style="position:absolute;inset:32px;border:6px solid #dcbf7d;border-radius:72px;background:#326253"></div></body></html>');
    const banner = await image.screenshot({ type: 'png' });
    await image.close(); pages.splice(pages.indexOf(image), 1);
    const uploaded = editor.waitForResponse((response) => response.request().method() === 'POST' && response.url().includes(`/api/events/${eventA}/files`) && response.ok());
    uploaded.catch(() => {});
    await openStudioPanel(editor, 'banner');
    await editor.locator('input[type=file]').first().setInputFiles({ name: '행사-배너.png', mimeType: 'image/png', buffer: banner });
    await uploaded;
    await choose(editor, '사진 초점', '위');
    // 2026-12-29 (owner): the name and the day stand under the picture, so a picture only asks whether to show the name.
    assert.equal(await editor.getByRole('radiogroup', { name: '행사 이름', exact: true }).getByRole('radio', { name: '그림 아래', exact: true }).getAttribute('aria-checked'), 'true');
    for (const gone of ['읽기 배경', '글 위치']) assert.equal(await editor.getByRole('radiogroup', { name: gone, exact: true }).count(), 0, gone);
    await openStudioPanel(editor, 'text');
    await editor.getByLabel(/배너 제목|상단 제목/).fill('우리의 새로운 행사');
    await editor.getByLabel(/보조 문구|보조 설명/).fill('함께 만드는 특별한 하루');
    await choose(editor, '제목 크기', '크게');
    // The page background sits on the studio's top list, above the rows.
    await openStudioList(editor);
    await editor.getByRole('radiogroup', { name: '배경색', exact: true }).getByRole('button', { name: '직접 고르기' }).click();
    await editor.getByLabel('배경색 색 코드', { exact: true }).fill('#E8EFE9');
    await editor.getByRole('heading', { name: '우리의 새로운 행사', exact: true }).waitFor();
    await editor.screenshot({ path: path.join(directory, 'editor-unsaved-1440.png'), fullPage: true });
    assert.deepEqual(await readPublic(), before, 'unsaved preview must never alter attendee content');

    phase = 'draft save with lost committed response';
    const save = editor.getByRole('button', { name: '초안 저장', exact: true });
    await save.click();
    await gateway.waitForResponseLoss('attendee.page.save');
    await editor.getByRole('alert').filter({ hasText: /응답|연결|저장/ }).waitFor();
    await commandClick(editor, save, 'attendee.page.save');
    const saveCalls = gateway.commands.filter((call) => call.command === 'attendee.page.save');
    assert.equal(saveCalls.length, 2); assert.equal(saveCalls[0].commandId, saveCalls[1].commandId);
    let state = await readWorkspace();
    assert.equal(state.pageExperience.draftVersion, 1);
    assert.equal(state.pageExperience.draft.homeStyle.heroTitle, '우리의 새로운 행사');
    const fileId = state.pageExperience.draft.keyvisual.fileId;
    const privateRead = await operatorContext.request.get(`${gateway.baseUrl}/api/events/${eventA}/files/${fileId}`);
    assert.equal(privateRead.status(), 200);
    const unpublishedRead = await attendee.request.get(`${gateway.baseUrl}/api/public/events/${eventA}/files/${fileId}`);
    assert.equal(unpublishedRead.status(), 404);
    assert.deepEqual(await readPublic(), before, 'saved draft must remain private');
    await editor.reload({ waitUntil: 'networkidle' });
    await editor.getByRole('heading', { name: '우리의 새로운 행사', exact: true }).waitFor();
    await attendee.reload({ waitUntil: 'networkidle' });
    await attendee.getByRole('heading', { name: '디자인 검증 행사 A', exact: true }).waitFor();

    phase = 'publish with lost committed response';
    const publish = editor.getByRole('button', { name: /^(변경 사항 검토|게시하기|변경사항 게시)$/ });
    const publishCount = gateway.commands.filter((call) => call.command === 'attendee.page.publish-reviewed').length;
    await publish.click();
    assert.equal(gateway.commands.filter((call) => call.command === 'attendee.page.publish-reviewed').length, publishCount, 'opening review never publishes');
    await (await atStep(editor, 'publish')).getByRole('button', { name: '게시하기', exact: true }).click();
    await gateway.waitForResponseLoss('attendee.page.publish-reviewed');
    await editor.getByRole('alert').filter({ hasText: /응답|연결|게시/ }).waitFor();
    await commandClick(editor, publish, 'attendee.page.publish-reviewed');
    const publishCalls = gateway.commands.filter((call) => call.command === 'attendee.page.publish-reviewed');
    assert.equal(publishCalls.length, 2);
    assert.equal(publishCalls[0].commandId, publishCalls[1].commandId);
    let published = await readPublic();
    assert.equal(published.homeStyle.backgroundColor, '#E8EFE9');
    assert.equal(published.homeStyle.heroTitle, '우리의 새로운 행사');
    assert.equal(published.homeStyle.heroSubtitle, '함께 만드는 특별한 하루');
    assert.equal(published.homeStyle.heroLayout, 'centered');
    assert.equal(published.homeStyle.imageFocus, 'top');
    assert.equal(published.homeStyle.titleScale, 'large');
    assert.equal(published.keyvisual.fileId, fileId);
    assert.deepEqual(await readPublic(eventB), beforeB, 'event A appearance must not change B');
    assert.equal((await attendee.request.get(`${gateway.baseUrl}/api/public/events/${eventA}/files/${fileId}`)).status(), 200);
    for (const page of [attendee, second]) {
      await page.goto(`${gateway.baseUrl}/event/${eventA}/home`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '우리의 새로운 행사', exact: true }).waitFor();
      await page.getByText('함께 만드는 특별한 하루', { exact: true }).waitFor();
      const top = await page.getByRole('region', { name: /참가자 홈$/ }).evaluate((region) => {
        const picture = region.querySelector('img').getBoundingClientRect(); const name = region.querySelector('h1').getBoundingClientRect(); const day = region.querySelector('[data-home-guide]').lastElementChild;
        return { picture: picture.height, gap: name.top - picture.bottom, day: day.textContent };
      });
      assert.ok(top.picture > 100 && top.gap >= 0, `the name stands under the picture and covers none of it: ${JSON.stringify(top)}`);
      assert.match(top.day, /^\d+월 \d+일 .요일$/u);
      assert.equal(await page.getByRole('main').evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(232, 239, 233)');
      // 2026-12-23: the home's four tiles carry no game; the 참여하기 list is still a screen (deep link).
      assert.equal(await page.getByRole('navigation', { name: '참가 메뉴' }).getByRole('button', { name: /^투표\/설문/u }).count(), 0);
      await openPlayHub(page);
      await page.getByRole('region', { name: '참여할 수 있는 것' }).waitFor();
      // This event has 추첨 and 투표 switched on and no team: the hub lists the lucky draw and the roulette, and no ranked vote.
      const hubRows = (await page.getByRole('region', { name: '참여할 수 있는 것' }).locator('button, a').allTextContents()).map((text) => text.replace(/\s+/g, ' ').trim());
      assert.ok(hubRows.some((text) => text.startsWith('럭키드로우')), `the hub lists 럭키드로우: ${hubRows.join(' | ')}`);
      assert.ok(hubRows.some((text) => text.startsWith('룰렛 이벤트')), `the hub lists 룰렛 이벤트: ${hubRows.join(' | ')}`);
      assert.equal(hubRows.some((text) => text.startsWith('투표/설문')), false, `no team: the hub has no ranked vote: ${hubRows.join(' | ')}`);
    }
    await attendee.screenshot({ path: path.join(directory, 'published-390.png'), fullPage: true });
    await second.screenshot({ path: path.join(directory, 'published-320.png'), fullPage: true });
    const person = (await readWorkspace()).participants[0];
    const ticketView = await requestJson(harness.baseUrl, `/api/public/events/${eventA}/ticket`, { bearer: person.ticket });
    assert.deepEqual(ticketView.json.workspace.pageExperience.published.homeStyle, published.homeStyle);
    await attendee.goto(`${gateway.baseUrl}/event/${eventA}/home?ticket=${encodeURIComponent(person.ticket)}`, { waitUntil: 'networkidle' });
    await attendee.getByRole('heading', { name: '우리의 새로운 행사', exact: true }).waitFor();
    assert.equal(new URL(attendee.url()).searchParams.has('ticket'), false);
    assert.equal(await attendee.getByRole('main').evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(232, 239, 233)');
    // 2026-12-16 (AG1): 홈·티켓·신청 정보는 같은 홈 디자인이라 운영자가 고른 바탕색이 이어지고, 공지사항 같은 탭 화면은 흰 바탕이다.
    // 바탕이 홈 안에서 이어지는지는 티켓 칸으로 확인하고(2026-12-23: 신청 정보 칸은 없고 티켓 안에 있다), 공지 탭은 바탕이 섞이지 않는 흰 화면임을 따로 확인한다.
    await attendee.getByRole('navigation', { name: '참가 메뉴' }).locator('[data-home-tile="qr"]').click();
    await attendee.getByRole('heading', { name: '모바일 티켓', exact: true, level: 1 }).waitFor();
    assert.equal(await attendee.getByRole('main').evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(232, 239, 233)');
    await attendee.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
    await attendee.getByRole('heading', { name: '우리의 새로운 행사', exact: true }).waitFor();
    await attendee.getByRole('navigation', { name: '참가 메뉴' }).locator('[data-home-tile="notice"]').click();
    await attendee.getByRole('heading', { name: '공지사항', exact: true, level: 1 }).waitFor();
    assert.equal(await attendee.getByRole('main').evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 255)', 'the notice tab is a plain white screen, not the home ground');
    await attendee.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
    await attendee.getByRole('heading', { name: '우리의 새로운 행사', exact: true }).waitFor();
    await second.goto(`${gateway.baseUrl}/event/${eventB}/home`, { waitUntil: 'networkidle' });
    await second.getByRole('heading', { name: '변경하지 않은 행사 B', exact: true }).waitFor();
    // 2026-12-16: 손대지 않은 하늘색 기본 바탕은 홈에서는 중립 회색 바탕이 되고(attendee-look homeLook), A의 바탕색은 번지지 않는다.
    // 홈이 A의 초록(232,239,233)이나 하늘색이 아니라 거의 흰 중립 바탕임을 확인한다.
    const homeGround = await second.getByRole('main').evaluate((element) => getComputedStyle(element).backgroundColor);
    const groundChannels = (homeGround.match(/[\d.]+/g) ?? []).map(Number).slice(0, 3).map((value) => (homeGround.startsWith('color(') ? Math.round(value * 255) : value));
    assert.ok(groundChannels.length === 3 && groundChannels.every((value) => value >= 240) && String(groundChannels) !== '232,239,233', `event B home keeps the neutral default ground, not A's color: ${homeGround}`);

    phase = 'image-only layout and image removal';
    await openStudioPanel(editor, 'banner');
    await choose(editor, '행사 이름', '숨기기');
    await commandClick(editor, save, 'attendee.page.save');
    await commandClick(editor, publish, 'attendee.page.publish-reviewed');
    await attendee.reload({ waitUntil: 'networkidle' });
    const headingVisuallyHidden = await attendee.getByRole('heading', { name: '우리의 새로운 행사', exact: true }).evaluate((element) => {
      for (let parent = element; parent && parent.tagName !== 'SECTION'; parent = parent.parentElement) {
        const rect = parent.getBoundingClientRect(); const style = getComputedStyle(parent);
        if (rect.width <= 1 && rect.height <= 1 && (style.overflow === 'hidden' || style.clipPath !== 'none')) return true;
      }
      return false;
    });
    assert.ok(headingVisuallyHidden, 'image-only must hide the overlay visually while retaining its semantic heading');
    await attendee.screenshot({ path: path.join(directory, 'published-image-only-390.png'), fullPage: true });
    await openStudioPanel(editor, 'banner');
    await editor.getByRole('button', { name: '배너 이미지 제거', exact: true }).click();
    assert.equal((await readWorkspace()).pageExperience.draft.keyvisual.fileId, fileId, 'opening removal review must preserve the saved image');
    await editor.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]')
      .getByRole('button', { name: '연결 해제하기', exact: true }).click();
    await editor.getByRole('button', { name: '기본 이미지 사용 중', exact: true }).waitFor();
    await choose(editor, '행사 이름', '그림 아래');
    await openStudioPanel(editor, 'text');
    await editor.locator('#home-hero-title').fill('');
    await editor.locator('#home-hero-subtitle').fill('');
    // The preview renders the same form state the save sends; the cleared title
    // falls back to the event name there (AttendeeHomeLanding). Refill until
    // it shows up: a fill React did not commit on a slow runner is retried
    // instead of saving the previous title.
    const clearedPreview = editor.getByRole('heading', { name: '디자인 검증 행사 A', exact: true });
    let landed = false;
    for (let attempt = 0; attempt < 6 && !landed; attempt++) {
      if (attempt > 0) {
        await editor.locator('#home-hero-title').fill('');
        await editor.locator('#home-hero-subtitle').fill('');
      }
      landed = await clearedPreview.first().waitFor({ timeout: 5000 }).then(() => true, () => false);
    }
    assert.ok(landed, 'the cleared title never reached the preview');
    await commandClick(editor, save, 'attendee.page.save');
    // Split the two halves: the saved draft must already hold the cleared title before anything is published,
    // so a later mismatch is known to be a publish problem and not a save that missed the last edit.
    const clearedDraft = (await readWorkspace()).pageExperience.draft;
    assert.equal(clearedDraft.homeStyle.heroTitle, null, `the saved draft must hold the cleared title (saw ${JSON.stringify(clearedDraft.homeStyle.heroTitle)})`);
    assert.equal(clearedDraft.keyvisual, null, 'the saved draft must hold the removed image');
    assert.equal((await attendee.request.get(`${gateway.baseUrl}/api/public/events/${eventA}/files/${fileId}`)).status(), 200, 'a draft removal must not remove the published image');
    await commandClick(editor, publish, 'attendee.page.publish-reviewed');
    published = await readPublic();
    assert.equal(published.keyvisual, null);
    assert.equal(published.homeStyle.heroTitle, null, `the published title must match the saved draft (saw ${JSON.stringify(published.homeStyle.heroTitle)})`);
    assert.equal((await attendee.request.get(`${gateway.baseUrl}/api/public/events/${eventA}/files/${fileId}`)).status(), 404, 'an unreferenced image must become private after removal is published');
    await attendee.reload({ waitUntil: 'networkidle' });
    await attendee.getByRole('heading', { name: '디자인 검증 행사 A', exact: true }).waitFor();
    assert.equal(await attendee.getByRole('region', { name: /참가자 홈$/ }).locator('img').getAttribute('src'), '/attendee-home-banner.png');
    assert.deepEqual(await readPublic(eventB), beforeB);

    phase = 'concurrent draft recovery';
    const stale = await newPage(operatorContext);
    await stale.goto(`${gateway.baseUrl}/console/events/${eventA}/page`, { waitUntil: 'networkidle' });
    await openStudioPanel(stale, 'text');
    await stale.locator('#home-hero-title').fill('이전 창에서 편집 중인 문구');
    await openStudioPanel(editor, 'text');
    await editor.locator('#home-hero-title').fill('다른 창에서 저장한 최신 초안');
    await commandClick(editor, save, 'attendee.page.save');
    const conflictResponse = stale.waitForResponse((response) => {
      try { return response.request().method() === 'POST' && response.request().postDataJSON().command === 'attendee.page.save'; } catch { return false; }
    });
    await stale.getByRole('button', { name: '초안 저장', exact: true }).click();
    assert.equal((await conflictResponse).status(), 409);
    assert.equal(await stale.locator('#home-hero-title').inputValue(), '이전 창에서 편집 중인 문구');
    await stale.getByRole('button', { name: '최신 초안 확인', exact: true }).click();
    await stale.getByRole('button', { name: /최신 초안.*불러오기/ }).click();
    assert.equal(await stale.locator('#home-hero-title').inputValue(), '이전 창에서 편집 중인 문구', 'opening replacement review keeps unsaved input');
    await stale.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]')
      .getByRole('button', { name: '최신 초안으로 바꾸기', exact: true }).click();
    await stale.getByRole('heading', { name: '다른 창에서 저장한 최신 초안', exact: true }).waitFor();
    assert.equal(await stale.locator('#home-hero-title').inputValue(), '다른 창에서 저장한 최신 초안');
    assert.deepEqual(await readPublic(), published, 'a recovered newer draft must still not change published content');
    await stale.screenshot({ path: path.join(directory, 'conflict-recovered-1440.png'), fullPage: true });

    phase = 'responsive and accessibility';
    await assertAxe(editor, 'theme editor'); await assertAxe(attendee, 'published home');
    await editor.setViewportSize({ width: 390, height: 844 });
    await editor.screenshot({ path: path.join(directory, 'editor-390.png'), fullPage: true });
    await assertAxe(editor, 'mobile editor');
    await harness.restartHttp();
    assert.deepEqual(await readPublic(), published, 'published style and banner must survive API recreation');
    state = await readWorkspace(); assert.equal(state.pageExperience.publishedVersion, 3); assert.equal(state.pageExperience.draftVersion, 4);
    assert.equal((await harness.database.query('SELECT COUNT(*) AS total FROM stored_files WHERE event_id=$1', [eventA])).rows[0].total, '1');
    assert.deepEqual(errors, []);
    const result = { outcome: 'passed', apiResponsesMocked: false, draftPrivate: true, draftReloaded: true, sameSaveReceiptOnResponseLoss: true, samePublishReceiptOnResponseLoss: true, independentBrowsersSamePublishedTheme: true, ticketHolderSameTheme: true, detailsRetainEventBackground: true, anotherEventUnchanged: true, uploadedFiles: 1, unpublishedFilePrivate: true, publishedFileAccessible: true, imageOnlyRetainsSemanticHeading: true, imageRemovalPublishedAndPrivateAgain: true, staleDraftRejectedAndRecoveredWithoutPublishing: true, persistedAfterHttpRestart: true, seriousCriticalAxe: 0, pageErrors: 0, captures: directory };
    fs.writeFileSync(path.join(directory, 'verification.json'), JSON.stringify(result, null, 2), { mode: 0o600 }); console.log(JSON.stringify(result));
  } catch (error) {
    console.error(`Failed phase: ${phase}`);
    for (let index = 0; index < pages.length; index += 1) await pages[index].screenshot({ path: path.join(directory, `failure-${index}.png`), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close(); if (gateway) await gateway.close(); if (owned) await owned.close(); if (harness) await harness.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
