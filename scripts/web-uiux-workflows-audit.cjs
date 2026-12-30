'use strict';

// Synthetic workflow checks for the design review: real isolated API/DB,
// production Next, no provider calls and no stored participant secrets.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('../apps/web/node_modules/xlsx');
const axe = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { extendFixtureSeed } = require('./web-console-audit.cjs');
const { answerLeave, atStep, openStudioPanel, pageTitle, setPractice, settleConsoleLanding, walkSend } = require('./ui-journey-helpers.cjs');
let stage = 'setup';
async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'uiux-workflows');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser, current;
  try {
    const ext = await extendFixtureSeed(f);
    browser = await launchBrowser();
    const owner = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
    await owner.addCookies([{ name: 'etko_session', value: decodeURIComponent(ext.ownerCookie.slice('etko_session='.length)), url: f.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const errors = [];
    const newPage = async () => { const page = await owner.newPage(); page.on('pageerror', error => errors.push(error.message)); return page; };
    stage = 'selection scope and example preview';
    current = await newPage();
    await current.goto(`${f.baseUrl}/console/events/${f.eventId}/participants`);
    await current.getByRole('checkbox', { name: '감사 참가자 1 고르기' }).check();
    await current.locator('#roster-search').fill('통합 확정');
    // 찾은 이름에 없는 사람을 고른 채여도 메시지는 고른 사람에게 간다: 막대가 보기 밖 사람을 말해 준다. 휴대폰에서는 막대의 ⋯ 안에 있다.
    const bar = current.locator('[data-selection-bar]');
    await bar.getByText('보기 밖 1명', { exact: false }).waitFor();
    assert.match(await bar.innerText(), /1명 선택/);
    assert.match(await bar.innerText(), /메시지는 고른 사람 모두에게 갑니다\./);
    await bar.locator('[data-row-menu]').click();
    const handoff = current.getByRole('menuitem', { name: /^메시지 보내기/ });
    await handoff.waitFor();
    assert.match(await handoff.innerText(), /1명/, 'the message goes to the picked person, not to the view');
    await handoff.scrollIntoViewIfNeeded();
    await current.screenshot({ path: path.join(out, 'selection-actions-390.png') });
    await handoff.click();
    // 고른 사람을 그대로 이어받아 첫 질문이 바로 열린다. 마지막 확인은 그 사람의 이름으로 채워 보여 준다.
    const way = await atStep(current, 'way');
    await way.getByText('명단에서 고른 감사 참가자 1에게 보냅니다.', { exact: false }).waitFor();
    assert.equal(await way.locator('[data-choice]').count(), 3);
    const raw = '{{이름}}님 {{행사명}} {{행사일}} {{티켓링크}} {{럭키번호}}';
    const last = await walkSend(current, { body: raw, when: 'date', date: '2027-01-10', time: '10:00' });
    const look = current.locator('[data-message-look]');
    assert.match(await look.innerText(), /감사 참가자 1님 감사 검증 행사 2027년 1월 16일\(토\) 티켓 링크 \[럭키번호\]/);
    assert.equal((await look.innerText()).includes('{{'), false, 'no raw slot is ever shown');
    await look.scrollIntoViewIfNeeded();
    await current.screenshot({ path: path.join(out, 'message-example-390.png') });
    const practice = last.locator('[data-choice="practice"]');
    assert.equal(await practice.getAttribute('aria-pressed'), 'true', 'an unconnected organisation defaults to practice');
    await last.getByRole('button', { name: '연습 예약하기', exact: true }).waitFor();
    await setPractice(current, false);
    // V3.3 결정 2 (보안): an unconnected organisation cannot reserve an automatic run; the last check says it must be pressed.
    await last.getByText('저절로 나가지 않습니다. 정한 시각이 지나면 「지금 보내기」를 눌러 주세요. 그 전에 발송 연결도 해 두어야 합니다.', { exact: false }).waitFor();
    assert.match(await look.innerText(), /감사 참가자 1님/, 'switching practice keeps the words');
    await current.addScriptTag({ content: axe });
    assert.deepEqual(await current.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);
    stage = 'nested title and unsaved draft';
    const fields = await newPage();
    let accept = false; fields.on('dialog', dialog => accept ? dialog.accept() : dialog.dismiss());
    // 옛 신청 항목 주소는 「양식 설정」으로 간다. 묻는 말을 적다가 메뉴를 눌러도 적던 것이 남는다.
    await fields.goto(`${f.baseUrl}/console/events/${f.eventId}/settings/fields`);
    await fields.waitForURL(/\/form$/);
    await fields.getByRole('heading', { name: pageTitle('form'), exact: true, level: 1 }).waitFor();
    await fields.locator('[data-question-add]').click();
    const label = (await atStep(fields, 'label')).getByLabel('항목 이름', { exact: true });
    await label.fill('보존할 합성 항목');
    await fields.keyboard.press('Escape');
    const quit = fields.locator('[data-step-dialog][data-small="quit"]');
    await quit.getByRole('button', { name: '계속 만들기', exact: true }).click();
    assert.equal(await label.inputValue(), '보존할 합성 항목');
    const asked = fields.waitForEvent('dialog');
    await fields.reload({ timeout: 3000 }).catch(() => {});
    assert.equal((await asked).type(), 'beforeunload', 'the browser asks before a reload drops the typed question');
    assert.equal(await label.inputValue(), '보존할 합성 항목');
    assert.match(fields.url(), /\/form$/);
    accept = true;
    stage = 'Q&A lock and reply';
    // 질문이 쌓인 Q&A는 「이벤트 진행」의 카드 하나이고, 누르면 질문과 답을 고르는 창이 열린다.
    const board = await newPage();
    await board.goto(`${f.baseUrl}/console/events/${f.eventId}/live-board`);
    const qa = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.modules.find(module => module.title === '통합 감사 질문');
    await board.goto(`${f.baseUrl}/console/events/${f.eventId}/live-board?item=qa:${qa.id}`);
    const run = await atStep(board, `run-qa:${qa.id}`);
    await run.getByRole('button', { name: /질문 고르기$/ }).click();
    const list = await atStep(board, 'questions');
    assert.match(await list.locator('button[aria-pressed]').allInnerTexts().then((texts) => texts.join(' ')), /중식은 제공되나요\?/, 'the question that came in can be put on a screen');
    stage = 'XLS and XLSX import';
    const imports = await newPage();
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['이름', '연락처', '소속'], ['합성 업로드', '01000001234', '합성 기관']]), '명단');
    for (const format of ['xls', 'xlsx']) {
      await imports.goto(`${f.baseUrl}/console/events/${f.eventId}/participants/import`);
      // Reopened 2026-11-24 (가져오기 열 안내): 보이는 형식 안내는 끌어 놓기 아래 한 줄이고, 전체 형식 목록은 파일 입력의 이름에 있다.
      await imports.getByText('엑셀(XLS·XLSX)과 CSV 파일을 읽습니다.', { exact: false }).waitFor();
      await imports.getByLabel('CSV·TXT·XLS·XLSX 파일 선택').waitFor({ state: 'attached' });
      const buffer = XLSX.write(workbook, { type: 'buffer', bookType: format === 'xls' ? 'biff8' : 'xlsx' });
      await imports.locator('input[type=file]').setInputFiles({ name: `synthetic.${format}`, mimeType: format === 'xls' ? 'application/vnd.ms-excel' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
      await imports.getByRole('region', { name: '가져올 명단 확인', exact: true }).waitFor({ state: 'attached' });
      const importAlerts = (await imports.getByRole('alert').allTextContents()).map(text => text.trim()).filter(Boolean);
      assert.deepEqual(importAlerts, [], `${format} is parsed without an error: ${JSON.stringify(importAlerts)}`);
    }
    stage = 'create new event and check compatibility';
    const suffix = f.suffix.slice(0, 16);
    const slug = `uiux-neutral-${suffix}`;
    const createBody = { commandId: crypto.randomUUID(), name: '합성 중립 행사', slug, date: '2027-02-02', start: '09:00', end: '18:00', capacity: 0 };
    const created = await f.helpers.requestJson(f.harness.baseUrl, '/api/events', { cookie: ext.ownerCookie, method: 'POST', body: createBody });
    assert.ok(created.status >= 200 && created.status < 300);
    const newId = created.json.event.id;
    const read = async id => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [id])).rows[0].payload;
    assert.equal((await read(newId)).defaultHomeBanner, 'neutral');
    assert.equal(Object.hasOwn(await read(f.eventId), 'defaultHomeBanner'), false, 'existing workspace is not rewritten');
    const stageResult = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${newId}/commands`, { cookie: ext.ownerCookie, method: 'POST', body: { commandId: crypto.randomUUID(), command: 'event.stage', payload: { stage: 'READY' } } });
    assert.ok(stageResult.status >= 200 && stageResult.status < 300);
    const publicData = await f.helpers.requestJson(f.harness.baseUrl, `/api/public/events/${slug}`);
    assert.equal(publicData.json.workspace.pageExperience.published.defaultHomeBanner, 'neutral');
    const legacyData = await f.helpers.requestJson(f.harness.baseUrl, `/api/public/events/${f.slug}`);
    assert.equal(Object.hasOwn(legacyData.json.workspace.pageExperience.published, 'defaultHomeBanner'), false);
    for (const [source, expected, tag] of [[newId, 'neutral', 'new'], [f.eventId, undefined, 'old']]) {
      const clone = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${source}/duplicate`, { cookie: ext.ownerCookie, method: 'POST', body: { commandId: crypto.randomUUID(), name: `합성 복제 ${tag}`, slug: `uiux-copy-${tag}-${suffix}` } });
      assert.ok(clone.status >= 200 && clone.status < 300);
      assert.equal((await read(clone.json.event.id)).defaultHomeBanner, expected);
    }
    const theme = await newPage();
    await theme.goto(`${f.baseUrl}/console/events/${newId}/page`);
    await openStudioPanel(theme, 'banner'); // 2026-12-23: the banner panel lives under 화면 디자인
    await theme.getByText('기본 색상 배너', { exact: true }).first().waitFor();
    // The banner editor is a panel opened from the studio's 배너 row; the neutral default is the
    // current choice, so its "사용 중" action is disabled. (The old in-page section nav with an
    // underlined 저장·게시 link no longer exists in the studio.)
    assert.equal(await theme.getByRole('button', { name: '기본 배너 사용 중' }).isDisabled(), true);
    const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
    const home = await guest.newPage();
    await home.goto(`${f.baseUrl}/event/${f.slug}/home`);
    let region = home.getByRole('region', { name: '감사 검증 행사 참가자 홈' });
    await region.waitFor();
    assert.equal(await region.locator('img').getAttribute('src'), '/attendee-home-banner.png', 'legacy fallback stays');
    await home.goto(`${f.baseUrl}/event/${slug}/home`);
    region = home.getByRole('region', { name: '합성 중립 행사 참가자 홈' });
    await region.waitFor();
    assert.equal(await region.locator('img').count(), 0);
    assert.equal(await region.getByRole('heading', { name: '합성 중립 행사' }).isVisible(), true);
    await home.addScriptTag({ content: axe });
    assert.deepEqual(await home.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);
    await home.screenshot({ path: path.join(out, 'neutral-home-390.png') });
    stage = 'desktop and narrow mobile layouts';
    const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' });
    await desktop.addCookies([{ name: 'etko_session', value: decodeURIComponent(ext.ownerCookie.slice('etko_session='.length)), url: f.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const desktopPage = await desktop.newPage();
    // 옛 보내기 주소로 와도 첫 질문이 바로 열린다.
    const checkOne = async (page, width) => {
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/messages/compose`);
      await walkSend(page, { body: raw, who: 'pick', people: ['감사 참가자 1'] });
      await page.locator('[data-message-look]').scrollIntoViewIfNeeded();
      // V30: the preview substitutes the selected recipient (not a sample name).
      assert.match(await page.locator('[data-message-look]').innerText(), /감사 참가자 1님/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `the last check fits ${width}px`);
      await page.screenshot({ path: path.join(out, `message-example-${width}.png`) });
      page.once('dialog', (dialog) => dialog.accept()); // 적던 것이 있어 브라우저가 한 번 묻는다.
    };
    await checkOne(desktopPage, 1440);
    await desktopPage.goto(`${f.baseUrl}/console/events/${f.eventId}/form`);
    await desktopPage.getByRole('heading', { name: pageTitle('form'), exact: true, level: 1 }).waitFor();
    assert.equal(await desktopPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await desktopPage.screenshot({ path: path.join(out, 'fields-1440.png') });
    const desktopHome = await desktop.newPage();
    await desktopHome.goto(`${f.baseUrl}/event/${slug}/home`);
    await desktopHome.getByRole('heading', { name: '합성 중립 행사' }).waitFor();
    await desktopHome.screenshot({ path: path.join(out, 'neutral-home-1440.png') });
    await desktop.close();
    const narrow = await browser.newContext({ viewport: { width: 320, height: 760 }, locale: 'ko-KR' });
    await narrow.addCookies([{ name: 'etko_session', value: decodeURIComponent(ext.ownerCookie.slice('etko_session='.length)), url: f.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
    const narrowPage = await narrow.newPage();
    await checkOne(narrowPage, 320);
    await narrow.close();
    stage = 'published image preserved and broken image fallback';
    const updated = await read(newId);
    const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS9sAAAAASUVORK5CYII=';
    updated.pageExperience = { published: { keyvisual: { data: pixel, width: 1, height: 1 }, homeStyle: { heroLayout: 'image-only' } } };
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [newId, JSON.stringify(updated)]);
    await home.reload(); await region.waitFor();
    assert.equal(await region.locator('img').getAttribute('src'), pixel, 'published image overrides the neutral default');
    const broken = await read(newId);
    broken.pageExperience.published.keyvisual = { fileId: 'nonexistent-synthetic-image', type: 'image/png', size: 16 };
    await f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [newId, JSON.stringify(broken)]);
    await home.reload();
    await region.getByText('배너 이미지를 불러오지 못했습니다.').waitFor();
    assert.equal(await region.getByRole('heading', { name: '합성 중립 행사' }).isVisible(), true, 'event title remains visible on image failure');
    await home.screenshot({ path: path.join(out, 'broken-banner-390.png') });
    stage = 'create dialog date and landing copy';
    const directory = await newPage(); directory.on('dialog', dialog => dialog.dismiss());
    // 2026-12-14 (AF1): 진행 중인 행사가 하나면 탭의 첫 /console 진입은 그 행사 개요로 열린다. 첫 진입을 거친 뒤 다시 가면 행사 목록이 보인다.
    if (await settleConsoleLanding(directory, f.baseUrl) === 'overview') await directory.goto(`${f.baseUrl}/console`);
    await directory.locator('#console-event-directory').waitFor();
    await directory.getByRole('button', { name: '새 행사 만들기', exact: true }).click();
    await (await atStep(directory, 'name')).getByLabel('행사 이름', { exact: true }).fill('합성 새 행사');
    await directory.keyboard.press('Enter');
    const date = await atStep(directory, 'date');
    await date.getByLabel('행사 날짜', { exact: true }).fill('2027-02-02');
    await date.getByText('2027년 2월 2일 (화)', { exact: false }).waitFor();
    await directory.keyboard.press('Enter');
    await (await atStep(directory, 'time')).locator('[data-choice="own"]').click();
    const clock = await atStep(directory, 'clock');
    assert.deepEqual([await clock.getByLabel('시작 시간', { exact: true }).inputValue(), await clock.getByLabel('끝나는 시간', { exact: true }).inputValue()], ['09:00', '18:00']);
    const landing = await guest.newPage();
    await landing.goto(f.baseUrl + '/');
    await landing.locator('#faq-sms summary').click();
    assert.match(await landing.locator('#faq-sms').innerText(), /모의 발송이나 미연동 상태에서는 실제로 전달되지/);
    assert.equal(await landing.getByText('문자 발송은 현재 모의 발송', { exact: true }).count(), 0);
    assert.deepEqual(errors, []);
    await guest.close(); await owner.close();
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', synthetic: true, selectionScope: true, samplePreviewNoRealBearer: true, manualScheduleDefault: true, nestedTitleGuard: true, qaLockCopy: true, xlsAndXlsx: true, newAndLegacyDefault: true, duplicateCompatibility: true, publishedImagePreserved: true, imageFailureFallback: true, keyboard: true, desktopAndNarrowMobile: true, axeSeriousCritical: 0 }, null, 2), { mode: 0o600 });
    console.log('UI/UX workflows: selection, message example, fields, Q&A, XLS and compatible banner defaults passed');
  } catch (error) { if (current) await current.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); throw error; }
  finally { if (browser) await browser.close(); await f.close(); }
}
main().catch(error => { console.error(`Failed phase: ${stage}`, error); process.exitCode = 1; });
