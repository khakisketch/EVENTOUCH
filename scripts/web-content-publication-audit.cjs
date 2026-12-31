'use strict';

// 공지·일정·행사장 정보·화면 꾸미기가 참가자에게 나가는 길. 띄우기 전에는 아무 데도 안 나오고, 띄우면 휴대폰과 고른 화면에 나오고,
// 고치면 바로 바뀌고, 내리면 사라지되 목록에 남는다. 응답을 잃어도 한 번만 바뀐다. 합성 행사와 가짜 화면에서만 돈다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startStalledResponseProxy } = require('./stalled-response-fixture.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { atStep, closeStep, noticeRow, openLine, openNotices, openPart, openStudioPanel, pickMenu, pickPlaces, pressStep, settleAnimations, showNotice, studioReview, writeNotice } = require('./ui-journey-helpers.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const axeSource = require('axe-core').source;

let phase = 'setup';

async function checkDisplayRecovery(page, baseUrl, slug, body, out, check) {
  const apiPath = `/api/public/events/${slug}`;
  const screenPath = `/screen/${slug}`;
  const proxy = await startStalledResponseProxy(baseUrl, apiPath);
  const { origin, setStalled, waitForClosed } = proxy;
  const lastFrame = page.getByText(body, { exact: true });
  const stale = page.getByText('연결 확인 중 · 마지막 화면입니다');
  const stalledHeaders = () => page.waitForResponse(response => response.url() === origin + apiPath && response.status() === 200);
  try {
    await page.bringToFront();
    await page.goto(origin + screenPath);
    await lastFrame.waitFor();
    setStalled(true);
    await stalledHeaders();
    await stale.waitFor({ timeout: 11000 });
    await waitForClosed(0);
    check('a stalled response body preserves the published frame and marks it stale', await lastFrame.isVisible());
    await page.screenshot({ path: path.join(out, 'screen-stale-1280.png') });

    await stalledHeaders();
    setStalled(false);
    // Reopened 2026-11-26: the venue screen has no refresh button; the poll gives up on the hung
    // response by itself and restores the same frame.
    await stale.waitFor({ state: 'hidden', timeout: 25000 });
    await waitForClosed(1);
    check('the poll cancels the hung response and restores the same frame by itself', await lastFrame.isVisible());

    setStalled(true);
    await Promise.all([stalledHeaders(), page.goto(origin + screenPath, { waitUntil: 'domcontentloaded' })]);
    const waiting = page.getByRole('status').filter({ hasText: '잠시 후 화면이 표시됩니다.' });
    await waiting.waitFor({ timeout: 11000 });
    await waitForClosed(2);
    check('a stalled first load says the screen is coming instead of loading forever', await waiting.isVisible()
      && await page.getByRole('button', { name: '다시 시도', exact: true }).count() === 0);
    await page.screenshot({ path: path.join(out, 'screen-first-timeout-1280.png') });
    setStalled(false);
    await lastFrame.waitFor({ timeout: 25000 });
    check('the next poll restores the actual published frame by itself', await lastFrame.isVisible());
    await page.screenshot({ path: path.join(out, 'screen-recovered-1280.png') });
    await page.goto(baseUrl + screenPath, { waitUntil: 'networkidle' });
  } catch (error) {
    await page.screenshot({ path: path.join(out, 'screen-recovery-failure.png') }).catch(() => {});
    throw error;
  } finally {
    await proxy.close();
  }
}

(async () => {
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'content-publication');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser, page, publicContext, screenPage;
  const checks = [], errors = [], writes = [];
  const run = async (command, payload) => {
    const result = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload },
    });
    assert.ok(result.status >= 200 && result.status < 300, JSON.stringify(result.json));
    return result.json;
  };
  try {
    const shownNotice = (await run('notice.save', { title: '행사 입장 안내', body: '동문에서 QR 티켓을 보여 주세요.', published: true })).notice;
    await run('program.save', { title: '파트너 세션', date: '2027-01-16', start: '10:00', end: '11:00', place: '컨벤션홀 A', description: '새로운 협업 사례를 소개합니다.', published: true });
    await run('venue.save', { name: '서울 컨벤션홀', address: '서울 합성로 12', directions: '지하철 2번 출구', contact: '02-0000-0000', description: '등록 데스크는 동문에 있습니다.' });
    await run('display.set', { type: 'notice', noticeId: shownNotice.id });
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, reducedMotion: 'reduce', locale: 'ko-KR' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/commands')) writes.push(request.postDataJSON()); });
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const stored = async title => (await read()).notices.find(item => item.title === title);
    const publicRead = async () => (await f.helpers.requestJson(f.harness.baseUrl, `/api/public/events/${f.slug}`)).json.workspace;
    const seenByAttendees = async title => (await publicRead()).notices.some(item => item.title === title);
    const check = (name, result, detail) => { assert.ok(result, detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`); checks.push(name); };
    const look = async name => {
      await settleAnimations(page);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(out, name + '.png') });
      await page.evaluate(axeSource);
      const findings = await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['moderate', 'serious', 'critical'].includes(v.impact)).map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })));
      check(name + ': nothing hard to read or press', findings.length === 0, findings);
      check(name + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    };
    const lookNarrow = async name => {
      for (const width of [390, 320]) { await page.setViewportSize({ width, height: 844 }); await look(`${name}-${width}`); }
      await page.setViewportSize({ width: 1280, height: 1000 });
    };
    const windowGone = () => page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    const event = `${f.baseUrl}/console/events/${f.eventId}`;

    phase = 'the venue screen survives a stalled response body';
    publicContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
    screenPage = await publicContext.newPage();
    await screenPage.goto(`${f.baseUrl}/screen/${f.slug}`, { waitUntil: 'networkidle' });
    await screenPage.getByText(shownNotice.body, { exact: true }).waitFor();
    await checkDisplayRecovery(screenPage, f.baseUrl, f.slug, shownNotice.body, out, check);

    phase = 'a new notice is nowhere until it is put on a screen';
    await page.goto(`${event}/content`, { waitUntil: 'networkidle' });
    await openNotices(page);
    await look('01-list-1280');
    check('a notice on the venue screen says where it is', /대형 화면과 참가자 휴대폰에 나오는 중/.test(await noticeRow(page, '행사 입장 안내').innerText()));
    const title = '점심 식사 안내';
    await writeNotice(page, title, '12시부터 지하 1층에서 드실 수 있습니다.');
    check('answering the text saves it, still unseen by attendees', await stored(title) && (await stored(title)).published !== true && !await seenByAttendees(title));
    await look('02-where-1280'); await lookNarrow('02-where');
    await pressStep(page, 'where', '나중에 띄우기');
    await windowGone();
    check('the list says it is not shown yet', /아직 띄우지 않음/.test(await noticeRow(page, title).innerText()));
    await noticeRow(page, title).getByRole('button', { name: `${title} 화면에 띄우기`, exact: true }).click();
    const press = await pickPlaces(page, ['main']);
    const where = await atStep(page, 'where');
    check('phones are always included and cannot be left out', await where.locator('[data-choice="phones"]').isDisabled() && await where.locator('[data-choice="phones"]').getAttribute('aria-pressed') === 'true');
    check('the button counts the places', await press.innerText() === '2곳에 띄우기');
    await press.click();
    await atStep(page, 'on');
    await look('03-on-air-1280');
    await pressStep(page, 'on', '확인'); await windowGone();
    check('attendees can read it now', await seenByAttendees(title));
    await screenPage.reload({ waitUntil: 'networkidle' });
    check('the venue screen keeps the notice it already had and adds this one', (await publicRead()).display.noticeIds.length === 2, (await publicRead()).display);
    const reader = await publicContext.newPage();
    await reader.goto(`${f.baseUrl}/event/${f.slug}/home?view=notice`, { waitUntil: 'networkidle' });
    await reader.getByRole('heading', { name: title, exact: true }).waitFor();
    check('the real attendee page shows the words', await reader.getByText('12시부터 지하 1층에서 드실 수 있습니다.', { exact: true }).isVisible());

    phase = 'an edit reaches attendees and the screen at once';
    await pickMenu(noticeRow(page, '행사 입장 안내'), '고치기');
    const body = (await openLine(page, 'edit', '내용', 'edit-body')).locator('#notice-body');
    await body.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('서문 데스크에서 QR 티켓을 보여 주세요.');
    const before = writes.length;
    await page.keyboard.press('Escape');
    const quit = page.locator('[data-step-dialog][data-small="quit"]');
    await quit.getByRole('button', { name: '계속 고치기', exact: true }).click();
    check('leaving asks first and writes nothing', writes.length === before && /서문 데스크/.test(await body.innerText()));
    await look('04-edit-1280'); await lookNarrow('04-edit');
    await pressStep(page, 'edit-body', '바꾸기');
    await atStep(page, 'edit');
    check('attendees read the new words', (await publicRead()).notices.find(item => item.id === shownNotice.id).body === '서문 데스크에서 QR 티켓을 보여 주세요.');
    await closeStep(page);
    await screenPage.goto(`${f.baseUrl}/screen/${f.slug}`, { waitUntil: 'networkidle' });
    await screenPage.getByText('서문 데스크에서 QR 티켓을 보여 주세요.', { exact: true }).waitFor({ timeout: 20000 });
    check('and so does the venue screen', true);

    phase = 'lost answers while putting a notice on a screen';
    const fault = { id: '', mode: '', seen: 0 };
    let holdReads = false;
    await page.route(/\/api\/events\/[^/]+\/bootstrap(\?.*)?$/, route => holdReads ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"합성 조회 오류"}' }) : route.continue());
    await page.route('**/api/events/*/commands', async route => {
      const sent = route.request().postDataJSON();
      const id = sent.command === 'notice.publish' ? sent.payload.id : sent.command === 'venue.save' ? 'venue' : '';
      if (!id || id !== fault.id) return route.continue();
      fault.seen += 1;
      const lose = fault.seen === 1 || (fault.seen === 2 && fault.mode !== 'once');
      if (!lose) return route.continue();
      if (fault.seen === 1) { const response = await route.fetch(); assert.ok(response.ok(), 'the change is stored before its answer is lost'); }
      return fault.seen === 2 && fault.mode === 'refused' ? route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"합성 권한 확인"}' }) : route.abort('failed');
    });
    for (const mode of ['once', 'twice', 'refused', 'unread']) {
      const name = `복구 확인 ${mode}`;
      const draft = (await run('notice.save', { title: name, body: '서버에 저장한 합성 공지입니다.', published: false })).notice;
      await noticeRow(page, name).waitFor();
      Object.assign(fault, { id: draft.id, mode, seen: 0 });
      const count = writes.length;
      const mine = () => writes.slice(count).filter(item => item.command === 'notice.publish');
      await noticeRow(page, name).getByRole('button', { name: `${name} 화면에 띄우기`, exact: true }).click();
      const go = await pickPlaces(page, []);
      if (mode === 'unread') { fault.id = ''; holdReads = true; }
      await go.click();
      if (mode === 'twice' || mode === 'refused') {
        const window = await atStep(page, 'where');
        await window.getByRole('alert').waitFor();
        if (mode === 'twice') await look('05-unsure-1280');
        // 다시 읽어 오면 이미 올라간 것이 보인다. 닫을 때는 모른다고 말하고 묻는다.
        await window.getByRole('button', { name: '닫기', exact: true }).first().click();
        const unsure = page.locator('[data-step-dialog]').filter({ hasText: '확인하지 않고 닫을까요?' });
        await unsure.getByRole('button', { name: '닫기', exact: true }).last().click();
        await windowGone();
      } else { await pressStep(page, 'on', '확인'); await windowGone(); }
      if (mode === 'unread') {
        await page.getByText('최신 내용을 불러오지 못했습니다.', { exact: false }).first().waitFor();
        holdReads = false;
        await page.getByRole('button', { name: '다시 불러오기', exact: true }).click();
      }
      await noticeRow(page, name).getByText('참가자 휴대폰에 나오는 중', { exact: false }).waitFor();
      check(`${mode}: one request only, kept under one id`, new Set(mine().map(item => item.commandId)).size === 1 && mine().length === (mode === 'unread' ? 1 : 2), mine().length);
      check(`${mode}: published exactly once`, await seenByAttendees(name) && (await stored(name)).version === draft.version + 1);
    }

    phase = 'taking a notice down';
    await pickMenu(noticeRow(page, title), '휴대폰에서 내리기');
    check('taking it off phones says the screens lose it too', /대형 화면에서도 내려갑니다/.test(await (await atStep(page, 'hide')).innerText()));
    await look('06-hide-1280');
    await pressStep(page, 'hide', '그대로 두기'); await windowGone();
    check('그대로 두기 keeps it up', await seenByAttendees(title));
    await pickMenu(noticeRow(page, title), '휴대폰에서 내리기');
    await pressStep(page, 'hide', '내리기'); await windowGone();
    check('attendees and the screen lose it, the list keeps it', !await seenByAttendees(title) && Boolean(await stored(title)) && !JSON.stringify((await publicRead()).display).includes((await stored(title)).id));
    await reader.reload({ waitUntil: 'networkidle' });
    check('the attendee page no longer has it', await reader.getByRole('heading', { name: title, exact: true }).count() === 0);

    phase = 'schedule and venue are answered one at a time';
    await openPart(page, 'schedule');
    await look('07-schedule-1280');
    await (await atStep(page, 'schedule')).getByRole('button').filter({ hasText: '파트너 세션' }).click();
    const item = (await read()).program.find(entry => entry.title === '파트너 세션');
    await openLine(page, `item-${item.id}`, '이름', 'edit-title');
    await (await atStep(page, 'edit-title')).getByLabel('일정 이름', { exact: true }).fill('파트너 협업 세션');
    await pressStep(page, 'edit-title', '바꾸기');
    await atStep(page, `item-${item.id}`);
    const live = (await publicRead()).program.find(entry => entry.id === item.id);
    check('a schedule answer is public at once and touches nothing else', live.title === '파트너 협업 세션' && live.place === '컨벤션홀 A' && live.description === '새로운 협업 사례를 소개합니다.', live);
    await closeStep(page);
    await openPart(page, 'venue');
    await openLine(page, 'venue', '장소 이름', 'venue-name');
    const place = (await atStep(page, 'venue-name')).getByLabel('장소 이름', { exact: true });
    await place.fill('서울 파트너 컨벤션홀');
    check('the old name stays public while typing', (await publicRead()).venue.name === '서울 컨벤션홀');
    Object.assign(fault, { id: 'venue', mode: 'refused', seen: 0 });
    const venueWrites = writes.length;
    await pressStep(page, 'venue-name', '바꾸기');
    const askAgain = await atStep(page, 'venue-name');
    await askAgain.getByRole('alert').getByText('처리됐는지 확인하지 못했습니다.', { exact: false }).waitFor();
    check('a lost venue answer keeps the typed name', await place.inputValue() === '서울 파트너 컨벤션홀');
    await look('08-venue-unsure-1280');
    fault.id = '';
    await page.waitForTimeout(1500);
    await pressStep(page, 'venue-name', '바꾸기');
    await atStep(page, 'venue');
    const venue = (await publicRead()).venue;
    check('it was saved once and the other lines are untouched', venue.name === '서울 파트너 컨벤션홀' && venue.address === '서울 합성로 12' && venue.contact === '02-0000-0000' && new Set(writes.slice(venueWrites).filter(entry => entry.command === 'venue.save').map(entry => entry.commandId)).size <= 2, venue);
    await closeStep(page);

    phase = 'the look is reviewed before it is published';
    await page.goto(`${event}/page`, { waitUntil: 'networkidle' });
    const intro = (await publicRead()).pageExperience.published.intro;
    await openStudioPanel(page, 'exposure');
    await page.locator('#home-intro').fill('파트너와 함께 만드는 새로운 연결');
    await page.getByRole('switch', { name: '공지 보기', exact: true }).click();
    await page.getByRole('button', { name: '초안 저장', exact: true }).click();
    await page.getByText('초안을 저장했습니다. 참가자 화면에는 게시 전까지 적용되지 않습니다.', { exact: true }).waitFor();
    check('a saved draft of the look stays private', (await publicRead()).pageExperience.published.intro === intro);
    const review = await studioReview(page);
    await look('09-look-review-1280');
    await page.keyboard.press('Tab');
    check('the keyboard stays inside the window', await review.evaluate(node => node.contains(document.activeElement)));
    const quiet = writes.length;
    await page.keyboard.press('Escape'); await windowGone();
    check('escape publishes nothing', writes.length === quiet && (await publicRead()).pageExperience.published.intro === intro);
    await studioReview(page);
    await pressStep(page, 'publish', '게시하기');
    await page.getByText('게시했습니다. 이 행사를 보는 참가자에게 새 디자인이 적용되었습니다.', { exact: true }).waitFor();
    check('publishing shows the new look and hides notices', (await publicRead()).pageExperience.published.intro === '파트너와 함께 만드는 새로운 연결' && (await publicRead()).pageExperience.published.showAnnouncements === false);
    await openNotices(page);
    check('a published notice then says that notices are hidden on phones', /참가자 휴대폰에서 공지사항을 숨겨 두었습니다/.test(await noticeRow(page, '복구 확인 once').innerText()));
    await look('10-hidden-1280'); await lookNarrow('10-hidden');

    assert.deepEqual(errors, []);
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ build: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(), checks, writes: writes.length, errors }, null, 2), { mode: 0o600 });
    console.log('Content publication:', checks.length, 'checks passed');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
    console.error('PHASE', phase); throw error;
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
