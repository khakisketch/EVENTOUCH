'use strict';

// 100명 행사에서 운영자가 이어서 하는 일을 실제 화면으로 따라간다: 명단에서 고르고 승인하기 → 고른 사람에게 문자 쓰기 → 화면 꾸미기 초안과 게시 →
// 받는 사람·예약·사진을 바꿔 가며 보내기 전 확인 → 여러 명 한꺼번에 승인. 단계마다 서버에 저장된 값을 읽어 확인한다.
// 버리는 PostgreSQL schema와 실제 API를 쓰고, 문자는 모의(연습) 기록만 남긴다.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { openPerson } = require('./roster-filter-helpers.cjs');
const {
  atStep, chooseRadio, chooseScheduleDate, confirmAction, confirmMessageSend, filterRecipients, menuGroups, menuPath, messageStep, openMessagePanel,
  openRecipientList, openSendReview, openStudioList, openStudioPanel, pressStep, selectedRecipients, setMessageTitle, setSimulate, settleLayout, studioReview,
} = require('./ui-journey-helpers.cjs');
const OUT = process.env.EVENTOUCH_CAPTURE_ROOT ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'workbench', 'after') : path.join(defaultCaptureDir(`workbench-${runStamp()}`), 'after');

// Compare the painted glyphs rather than bounding boxes: the manual-send
// explanation must wrap at Korean word boundaries on small screens.
async function splitKoreanWords(locator) {
  return locator.evaluate((node) => {
    const range = document.createRange(), chars = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let text;
    while ((text = walker.nextNode())) {
      for (let i = 0; i < text.data.length; i++) {
        range.setStart(text, i); range.setEnd(text, i + 1);
        const rect = range.getClientRects()[0];
        chars.push({ char: text.data[i], top: rect ? Math.round(rect.top) : null, within: text.parentElement });
      }
    }
    return chars.flatMap((char, index) => {
      const previous = chars[index - 1];
      return previous && previous.within === char.within && char.top !== null && previous.top !== null && char.top !== previous.top && /[가-힣]/.test(previous.char) && /[가-힣]/.test(char.char)
        ? [`${previous.char}/${char.char}`] : [];
    });
  });
}

async function main() {
  prepareCaptureDir(OUT);
  process.env.TMPDIR = ensureRunTmpDir(OUT);
  const f = await startAuditFixture();
  const checks = [], errors = [];
  const check = (name, ok, detail = null) => {
    checks.push({ name, ok: Boolean(ok), detail });
    assert.ok(ok, `${name}: ${JSON.stringify(detail)}`);
  };
  const command = async (command, payload) => {
    const r = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      method: 'POST', cookie: f.manager.cookie, body: { commandId: crypto.randomUUID(), command, payload },
    });
    assert.ok(r.status >= 200 && r.status < 300, `${command}: ${r.status} ${JSON.stringify(r.json)}`);
    return r.json;
  };
  const bootstrap = async () => (await f.helpers.requestJson(f.harness.baseUrl, '/api/bootstrap', { cookie: f.manager.cookie })).json.state;
  const stored = async () => (await bootstrap()).workspaces[f.eventId];
  let browser;
  try {
    const initial = (await stored()).participants.length;
    await command('participant.import', { rows: Array.from({ length: 100 - initial }, (_, i) => ({
      name: `작업대 참가자 ${String(i + initial + 1).padStart(3, '0')}`,
      phone: `0108${String(i + initial + 1).padStart(7, '0')}`,
      company: i % 2 ? '파트너 운영팀' : '행사 기획팀',
    })) });
    const people = (await stored()).participants;
    check('100-person fixture', people.length === 100);
    await command('participant.status', { ids: people.slice(0, 50).map((person) => person.id), status: 'PENDING' });
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(f.manager.cookie.slice('etko_session='.length)), domain: '127.0.0.1', path: '/' }]);
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    const pick = (name) => page.getByRole('checkbox', { name: `${name} 고르기`, exact: true });
    const rowFor = (name) => page.locator('main tbody tr, main ul > li').filter({ has: pick(name) });
    const bar = page.locator('[data-selection-bar]');
    const counted = async (...words) => { const text = await page.locator('#roster-selection-count').innerText(); return words.every((word) => text.includes(word)); };
    const chip = (key) => page.locator(`[data-count-tabs] [data-tab="${key}"]`);
    const inside = (box, width) => Boolean(box && box.x >= 0 && box.x + box.width <= width + 1);
    const touch = (box, width) => inside(box, width) && box.width >= 43.5 && box.height >= 43.5;

    // ---- 1. 주요 화면이 어느 너비에서도 옆으로 넘치지 않는다 ----
    for (const width of [1280, 1024, 800, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const [name, route, marker] of [
        ['participants-100', '/participants', '#roster-search'],
        ['messages', '/messages', 'h1'],
        ['theme', '/page', '#theme-save-draft'],
        ['home', '', '[data-event-home]'],
        ['gates', '/operations?setup=1', '[data-gate-home]'],
        ['settings', '/settings', '[data-row="basics"]'],
      ]) {
        await page.goto(base + route);
        await page.locator(marker).first().waitFor();
        await settleLayout(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        check(`${name} fits ${width}px`, overflow <= 0, overflow);
        if (name === 'home') {
          const order = await page.evaluate(() => {
            const top = (selector) => document.querySelector(selector)?.getBoundingClientRect().top ?? null;
            const [steps, entry, tasks] = ['#event-stage', '#home-entry', '#home-tasks'].map((selector) => document.querySelector(selector));
            const before = (a, b) => Boolean(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
            return { read: before(steps, entry) && before(entry, tasks), steps: top('#event-stage'), entry: top('#home-entry'), tasks: top('#home-tasks') };
          });
          check(`the event home shows the stage, the entry count and then the work at ${width}`, order.read && order.steps < order.entry && order.entry < order.tasks, order);
        }
        if (name === 'participants-100' && (width === 1280 || width === 390)) {
          // 보이는 「승인」은 누구의 승인인지 그 사람 이름으로 설명한다.
          const described = await page.getByRole('button', { name: '승인', exact: true }).first().evaluate((button) => {
            const id = button.getAttribute('aria-describedby');
            const matches = [...document.querySelectorAll('[id]')].filter((element) => element.id === id);
            return { count: matches.length, text: matches[0]?.textContent, name: button.closest('tr, li')?.querySelector('strong')?.textContent };
          });
          check(`approval describes its own participant at ${width}`, described.count === 1 && Boolean(described.name) && described.text === described.name, described);
        }
        if (name === 'participants-100' && width === 800) {
          const identity = await rowFor(people[0].name).locator('strong').first().evaluate((node) => node.closest('td, li').getBoundingClientRect().width);
          check('800px roster keeps a readable identity column', identity >= 100, identity);
        }
        await page.screenshot({ path: `${OUT}/${name}-${width}.png`, fullPage: true });
      }
    }

    // ---- 2. 짧은 휴대폰의 행사 홈: 스크롤 없이 입장 수가 보이고, 승인 대기는 한 번에 간다 ----
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(base);
    await page.locator('[data-event-home]').waitFor();
    await settleLayout(page);
    const count = await page.locator('section[aria-labelledby="home-entry"] b').first().boundingBox();
    check('a short phone shows the entry count without scrolling', Boolean(count && count.y >= 0 && count.y + count.height <= 568), count);
    const pending = page.locator('[data-task="pending"] a');
    await pending.scrollIntoViewIfNeeded();
    check('the waiting approvals are reachable and touch sized', touch(await pending.boundingBox(), 320), await pending.boundingBox());
    check('they lead to the waiting people', (await pending.getAttribute('href')).endsWith('/participants?status=PENDING'));
    await page.screenshot({ path: `${OUT}/home-320-short.png` });

    // ---- 3. 휴대폰 명단: 한 쪽 고르기, 전체 고르기, 고른 사람에게 할 일 ----
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(base + '/participants');
      const firstRow = rowFor(people[0].name);
      await firstRow.waitFor();
      await settleLayout(page);
      const top = (await firstRow.boundingBox()).y;
      check(`mobile roster starts within the working viewport at ${width}`, top <= 640, top);
      for (const [name, control] of [['참가자 추가', page.getByRole('button', { name: '참가자 추가', exact: true })], ['필터', page.locator('#roster-filter-toggle')], ['명단 더 보기', page.getByRole('button', { name: '명단 더 보기', exact: true })]]) {
        check(`${name} is touch sized and inside the phone at ${width}`, touch(await control.boundingBox(), width), await control.boundingBox());
      }
      await page.getByRole('button', { name: '명단 더 보기', exact: true }).click();
      await page.getByRole('menuitem', { name: '명단 가져오기', exact: true }).waitFor();
      await page.keyboard.press('Escape');
      const tabs = page.locator('[data-count-tabs]').first();
      check(`count chips stay inside the phone at ${width}`, inside(await tabs.boundingBox(), width), await tabs.boundingBox());
      check(`count chips are touch sized at ${width}`, await tabs.locator('[data-tab]').evaluateAll((nodes) => nodes.length > 3 && nodes.every((node) => node.getBoundingClientRect().height >= 43.5)));
      await chip('pending').click();
      check(`a chip changes the view at ${width}`, await chip('pending').getAttribute('aria-pressed') === 'true' && await page.locator('main ul > li').filter({ has: page.getByRole('checkbox') }).count() === 25);
      await chip('all').click();
      const wholePage = page.getByRole('checkbox', { name: '이 쪽 25명 모두 고르기', exact: true });
      await wholePage.focus();
      await page.keyboard.press('Space');
      check(`the page choice stays on this page at ${width}`, await counted('25명 선택') && !await counted('다른 쪽'));
      await bar.getByRole('button', { name: '선택 해제', exact: true }).click();
      await bar.waitFor({ state: 'detached' });
      await wholePage.check();
      await bar.getByRole('button', { name: '100명 모두 고르기', exact: true }).click();
      check(`the whole view takes the other pages too at ${width}`, await counted('100명 선택', '다른 쪽 75명 포함'));
      check(`words in the bar never break at ${width}`, (await splitKoreanWords(bar)).length === 0, await splitKoreanWords(bar));
      check(`the bar fits the phone at ${width}`, inside(await bar.boundingBox(), width), await bar.boundingBox());
      check(`the main action is one press away at ${width}`, touch(await bar.locator('#roster-approve-selected').boundingBox(), width) && (await bar.locator('#roster-approve-selected').innerText()).includes('승인 50명'));
      await bar.locator('[data-row-menu]').click();
      const more = page.getByRole('menuitem');
      await more.first().waitFor();
      const names = (await more.allInnerTexts()).map((text) => text.trim());
      check(`the rest is in the bar's own menu at ${width}`, ['그룹 바꾸기', '메시지 보내기', '신청 취소'].every((name) => names.some((text) => text.startsWith(name))) || (names.some((text) => text.startsWith('그룹 바꾸기')) && await bar.locator('#roster-send-message').count() === 1), names);
      await page.screenshot({ path: `${OUT}/roster-mobile-selection-${width}.png` });
      await page.keyboard.press('Escape');
      await bar.getByRole('button', { name: '선택 해제', exact: true }).focus();
      await page.keyboard.press('Enter');
      check(`clearing the selection returns to the list at ${width}`, await page.evaluate(() => document.activeElement?.id === 'participants-list-heading'));
    }

    // ---- 4. 명단: 한 명 승인하고, 두 쪽에 걸쳐 두 명 고르기 ----
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(base + '/participants');
    const first = people[0], later = people[25];
    await pick(first.name).waitFor();
    await rowFor(first.name).getByRole('button', { name: '승인', exact: true }).click();
    check('approving asks before it writes', (await stored()).participants.find((person) => person.id === first.id).status === 'PENDING');
    await confirmAction(page, '승인');
    await page.getByText(`${first.name}님의 참가를 승인했습니다.`, { exact: false }).first().waitFor();
    check('single approval persisted', (await stored()).participants.find((person) => person.id === first.id).status === 'APPROVED');
    await pick(first.name).check();
    check('25 rows a page', await page.locator('main tbody tr').count() === 25);
    await page.locator('#roster-next-page').click();
    await page.waitForFunction(() => document.activeElement?.id === 'participants-list-heading');
    check('paging starts at the new rows', await pick(later.name).evaluate((node) => { const box = node.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; }));
    await pick(later.name).check();
    check('the bar tells this page from the others', await counted('2명 선택', '다른 쪽 1명 포함'));
    await page.locator('#roster-search').fill(later.name);
    await page.waitForFunction(() => document.querySelector('#roster-selection-count')?.textContent.includes('보기 밖'));
    check('searching keeps the people outside the view', await counted('2명 선택', '지금 보기에 1명', '보기 밖 1명'));
    check('and says who each action reaches', (await bar.innerText()).includes('지금 보기에 있는 사람에게만') && (await bar.innerText()).includes('고른 사람 모두에게'));
    await page.screenshot({ path: `${OUT}/roster-selection-outside.png` });
    await page.locator('#roster-search').fill('');
    await page.waitForFunction(() => !document.querySelector('#roster-selection-count')?.textContent.includes('보기 밖'));
    check('clearing the search keeps the selection', await counted('2명 선택'));
    const detail = await openPerson(page, first.name);
    await detail.getByRole('combobox', { name: /^신청 상태/ }).selectOption('CANCELLED');
    const cancelAsk = page.getByRole('alertdialog');
    await cancelAsk.getByText(`${first.name}님의 신청을 취소할까요?`, { exact: false }).first().waitFor();
    check('cancelling asks before it writes', (await stored()).participants.find((person) => person.id === first.id).status === 'APPROVED');
    await cancelAsk.getByRole('button', { name: '그대로 두기', exact: true }).click();
    await cancelAsk.waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await detail.waitFor({ state: 'detached' });
    check('leaving it keeps the selection', await counted('2명 선택') && (await stored()).participants.find((person) => person.id === first.id).status === 'APPROVED');

    // ---- 5. 고른 두 명에게 쓰기: 명단이 그대로 넘어가고, 누르기 전에는 아무것도 나가지 않는다 ----
    const commandsBeforeHandoff = f.gateway.commands.length;
    await page.locator('#roster-send-message').click();
    await page.locator('[data-mode="compose"]').waitFor();
    await page.locator('#campaign-submit-warning').filter({ hasText: /^2명/ }).waitFor({ timeout: 15000 });
    check('handoff retains two known recipients', await selectedRecipients(page) === 2);
    check('handoff names the two handed-over recipients and sends nothing', (await page.locator('#handoff-notice').textContent()).includes('2명을 인계받았습니다') && f.gateway.commands.length === commandsBeforeHandoff && (await stored()).messages.length === 0);
    await messageStep(page, 2);
    check('handoff never schedules', await page.locator('#campaign-scheduled').count() === 0 && await page.locator('#campaign-schedule-choice input[value="NOW"]').isChecked());
    await page.locator('#campaign-body').fill('행사 안내를 확인해 주세요.');
    await setMessageTitle(page, '선택 명단 안내');
    await setSimulate(page, true);
    await openSendReview(page);
    check('review does not send automatically', (await stored()).messages.length === 0);
    await confirmMessageSend(page, '연습 기록 남기기');
    await page.getByText('연습 기록을 남겼습니다', { exact: false }).first().waitFor();
    const messages = (await stored()).messages;
    check('simulated send persisted once with exact selection', messages.length === 1 && messages[0].simulate === true && JSON.stringify([...messages[0].recipientIds].sort()) === JSON.stringify([first.id, later.id].sort()));

    // ---- 6. 화면 꾸미기: 고친 곳에만 표시가 붙고, 초안은 게시하기 전까지 참가자에게 가지 않는다 ----
    await page.goto(base + '/page');
    await page.locator('#theme-save-draft').waitFor();
    const mark = (scope) => scope.getByRole('img', { name: '미저장 변경' });
    const rowDirty = async (name) => await mark(page.locator('#theme-edit').getByRole('button', { name })).count() === 1;
    const backgroundDirty = async () => await mark(page.locator('#studio-background')).count() === 1;
    const backgroundCode = async () => {
      await openStudioList(page);
      const code = page.getByLabel('배경색 색 코드', { exact: true });
      if (!await code.count()) await page.getByRole('radiogroup', { name: '배경색', exact: true }).getByRole('button', { name: '직접 고르기' }).click();
      return code;
    };
    const previewRegion = () => page.getByRole('region', { name: /홈 디자인 미리보기$/ }).first();
    await openStudioPanel(page, 'exposure');
    const originalIntro = await page.locator('#home-intro').inputValue();
    const introOnly = '검증용 소개 변경 — 미리보기에는 표시되지 않음';
    await page.locator('#home-intro').fill(introOnly);
    await openStudioList(page);
    check('intro-only edit marks its own row', await rowDirty(/^소개와 공개 범위/));
    check('intro-only edit does not mark unrelated design rows', !await rowDirty(/^배너/) && !await rowDirty(/^제목과 문구/) && !await rowDirty(/^홈 메뉴/) && !await backgroundDirty());
    check('intro-only edit is not shown in the preview', !(await previewRegion().innerText()).includes(introOnly));
    await openStudioPanel(page, 'exposure');
    await page.locator('#home-intro').fill(originalIntro);
    await openStudioList(page);
    check('reverting intro clears that row marker', !await rowDirty(/^소개와 공개 범위/));
    await (await backgroundCode()).fill('#FFF1E8');
    check('background edit marks its own section', await backgroundDirty());
    check('background edit leaves the rows unmarked', !await rowDirty(/^소개와 공개 범위/) && !await rowDirty(/^제목과 문구/));
    const announced = await page.locator('#theme-save [aria-live="polite"]').allTextContents();
    check('the save area announces the unsaved change once', announced.filter((text) => text.includes('저장되지 않은 변경')).length === 1, announced);
    await page.screenshot({ path: `${OUT}/theme-dirty-1280.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await settleLayout(page);
    await page.screenshot({ path: `${OUT}/theme-dirty-390.png`, fullPage: true });
    check('the unsaved background survives the phone width', (await (await backgroundCode()).inputValue()).toLowerCase() === '#fff1e8' && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.locator('#theme-save-draft').scrollIntoViewIfNeeded();
    check('the save action is visible on a phone', await page.locator('#theme-save-draft').isVisible() && await page.locator('#theme-save-draft').isEnabled());
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.locator('#theme-save-draft').click();
    await page.getByText('초안을 저장했습니다', { exact: false }).first().waitFor();
    let pageExperience = (await stored()).pageExperience;
    check('saved draft stays unpublished', !pageExperience.publishedAt && pageExperience.draft.homeStyle.backgroundColor === '#FFF1E8');
    await studioReview(page);
    check('publish review does not publish automatically', !(await stored()).pageExperience.publishedAt);
    await pressStep(page, 'publish', '게시하기');
    await page.getByText('게시했습니다. 이 행사를 보는 참가자에게', { exact: false }).first().waitFor();
    pageExperience = (await stored()).pageExperience;
    check('published background matches saved draft', pageExperience.published.homeStyle.backgroundColor === '#FFF1E8');
    check('right after publishing there is nothing to switch', await page.getByRole('radiogroup', { name: '미리보기 기준' }).count() === 0);
    await openStudioPanel(page, 'text');
    const title = page.locator('#home-hero-title');
    const originalTitle = await title.inputValue();
    await title.fill('검증용 미게시 배너 제목');
    await page.getByRole('radio', { name: '지금 참가자 화면', exact: true }).click();
    check('published preview does not show an unsaved banner title', !(await previewRegion().innerText()).includes('검증용 미게시 배너 제목'));
    await title.fill(originalTitle);
    await openStudioPanel(page, 'banner');
    const choose = (group, name) => page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name, exact: true });
    await choose('사진 초점', '위').click();
    check('photo focus is chosen from its radio group', await choose('사진 초점', '위').getAttribute('aria-checked') === 'true');
    await choose('글 위치', '아래').click();
    check('text position is chosen in the same panel', await choose('글 위치', '아래').getAttribute('aria-checked') === 'true');
    await choose('읽기 배경', '부드럽게').click();
    await page.locator('#theme-save-draft').click();
    await page.getByText('초안을 저장했습니다', { exact: false }).first().waitFor();
    pageExperience = (await stored()).pageExperience;
    check('advanced changes save to draft only', pageExperience.draft.homeStyle.imageFocus === 'top' && pageExperience.draft.homeStyle.heroLayout === 'bottom-overlay' && pageExperience.draft.homeStyle.overlay === 'soft' && pageExperience.published.homeStyle.imageFocus === 'center');
    // 저장했지만 게시하지 않은 것은 미리보기 아래 한 줄과 제목 옆 상태, 게시 창의 「바뀌는 것」이 말한다.
    check('saved versus published difference stays discoverable', await page.getByText('게시본과 다른 저장된 변경:', { exact: false }).first().isVisible());
    check('the state beside the title says something waits for a publish', /게시 전/.test(await page.locator('[data-design-state]').innerText()), await page.locator('[data-design-state]').innerText());
    const publish = await studioReview(page);
    const changes = await publish.getByRole('list', { name: '바뀌는 것' }).innerText();
    check('the publish window compares what people see now with what they will see', changes.includes('지금:') && changes.includes('게시하면:'), changes);
    await publish.getByRole('button', { name: '취소', exact: true }).click();
    await publish.waitFor({ state: 'detached' });
    check('leaving the window does not publish', (await stored()).pageExperience.published.homeStyle.imageFocus === 'center');

    // ---- 7. 문자 보내기: 받는 사람이 없으면 까닭을 말하고 멈춘다. 건너뛰기 링크의 초점을 빼앗지 않는다 ----
    await page.goto(base + '/messages/compose');
    await page.locator('#campaign-submit').waitFor();
    await page.locator('#campaign-submit-warning').filter({ hasText: '받는 사람을 먼저 고르세요' }).waitFor({ timeout: 15000 });
    await page.evaluate(() => { document.body.setAttribute('tabindex', '-1'); document.body.focus(); });
    await page.keyboard.press('Tab');
    check('the skip link comes first', await page.evaluate(() => document.activeElement?.textContent?.trim() === '본문으로 건너뛰기'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.id === 'main-content');
    await page.evaluate(() => new Promise((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(resolve)), 0)));
    check('skip-link focus is not stolen back by the writing screen', await page.evaluate(() => document.activeElement?.id === 'main-content'));
    check('zero recipients disables the review action with a visible reason', await page.locator('#campaign-submit').isDisabled());

    // ---- 8. 받는 사람·예약·사진을 바꿔도 보내기 전 확인은 늘 지금 내용이다 ----
    // Nothing is sent by moving around. Reopened 2026-12-02 (V3.3): step 2 (and its 발송 검토) opens only once someone is chosen; the
    // list is inline in step 1 and the keyboard path is the list itself.
    const commandsBeforeJumps = f.gateway.commands.length;
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
      const commandsBeforeContinue = f.gateway.commands.length;
      check(`empty step 1 stays blocked with a visible reason at ${width}`, await page.locator('#campaign-submit').isDisabled() && (await page.locator('#campaign-submit-warning').textContent()).includes('받는 사람을 먼저 고르세요') && f.gateway.commands.length === commandsBeforeContinue);
      await openRecipientList(page);
      await page.screenshot({ path: `${OUT}/state-message-empty-review-${width}.png` });
      await filterRecipients(page, '전체');
      const boxes = page.locator('ul[aria-label="참가자 선택"] input[type="checkbox"]');
      const count = await boxes.count();
      check(`long recipient list is present at ${width}`, count >= 50, count);
      const chosen = boxes.nth(Math.floor(count / 2));
      // Focus setup is explicit; the selection below is a real Space keystroke.
      await chosen.focus();
      await page.keyboard.press('Space');
      check(`keyboard selection is retained at ${width}`, await chosen.isChecked() && await selectedRecipients(page) === 1 && await page.locator('#campaign-submit').isEnabled());
      await page.screenshot({ path: `${OUT}/state-message-keyboard-${width}.png` });
      check(`the chosen recipient survives a trip through step 2 at ${width}`, await (async () => { await messageStep(page, 2); await messageStep(page, 1); return chosen.isChecked(); })());
      await page.locator('#recipient-clear-all').click();
    }
    // The compact visible-set control replaces separate add/remove buttons.
    // Exercise its tri-state semantics against a real 100-person workspace:
    // a filtered deselection must never clear the selected person outside it.
    await openRecipientList(page);
    const bulkPicker = page;
    const bulk = page.getByRole('checkbox', { name: /보이는 \d+명 모두 고르기/ });
    const peopleBoxes = bulkPicker.locator('ul[aria-label="참가자 선택"] input[type="checkbox"]');
    const firstBulkName = await peopleBoxes.nth(0).evaluate(e => e.closest('label')?.querySelector('span')?.textContent?.trim());
    const secondBulkName = await peopleBoxes.nth(1).evaluate(e => e.closest('label')?.querySelector('span')?.textContent?.trim());
    check('bulk-selection fixture has two distinct names', Boolean(firstBulkName && secondBulkName && firstBulkName !== secondBulkName));
    await peopleBoxes.nth(0).check();
    await peopleBoxes.nth(1).check();
    check('partial visible selection is indeterminate', await bulk.evaluate(e => e.indeterminate && !e.checked));
    await page.locator('#recipient-search').fill(firstBulkName);
    check('filtered bulk checkbox represents just the visible selection', await peopleBoxes.count() === 1 && await bulk.isChecked() && await selectedRecipients(page) === 2); // 2026-12-23: the hidden selection shows as the 「고른 사람 N」 total
    await bulk.focus();
    await page.keyboard.press('Space');
    check('keyboard bulk deselection preserves hidden selection', !(await bulk.isChecked()) && await selectedRecipients(page) === 1);
    await page.keyboard.press('Space');
    check('keyboard bulk selection unions visible and hidden recipients', await bulk.isChecked() && await selectedRecipients(page) === 2);
    await page.locator('#recipient-search').clear();
    check('both exact recipients remain selected after clearing the filter', await bulk.evaluate(e => e.indeterminate) && await peopleBoxes.nth(0).isChecked() && await peopleBoxes.nth(1).isChecked());
    const visibleCount = await peopleBoxes.count();
    await bulk.focus();
    await page.keyboard.press('Space');
    check('indeterminate Space selects all visible recipients', await bulk.isChecked() && await selectedRecipients(page) === visibleCount);
    await page.keyboard.press('Space');
    check('second Space clears the visible set', !(await bulk.isChecked()) && await selectedRecipients(page) === 0);
    await peopleBoxes.nth(0).check();
    await peopleBoxes.nth(1).check();
    await page.locator('#recipient-search').fill(firstBulkName);
    await page.locator('#recipient-clear-all').click();
    check('explicit full clear removes even hidden selections', await selectedRecipients(page) === 0);
    await page.locator('#recipient-search').fill('검색 결과 없는 고유 수신자 999');
    check('bulk checkbox is disabled when no recipients match', await bulk.isDisabled() && await peopleBoxes.count() === 0);
    await page.locator('#recipient-search').clear();
    // A confirmation is a snapshot, not authority to send after the visible
    // selection or draft changes. Keep the count at one while changing who
    // is selected, then also check edits and a return to the old text.
    await openRecipientList(page);
    const safetyPicker = page;
    const safetyBoxes = safetyPicker.locator('ul[aria-label="참가자 선택"] input[type="checkbox"]');
    const changedRecipientName = await safetyBoxes.nth(1).evaluate(e => e.closest('label')?.querySelector('span')?.textContent?.trim());
    const changedRecipient = people.find(person => person.name === changedRecipientName);
    check('the second safety recipient is known', Boolean(changedRecipient));
    await safetyBoxes.nth(0).check();
    await messageStep(page, 2);
    await page.locator('#campaign-body').fill('실제 발송하지 않는 검토 검사입니다.');
    await setMessageTitle(page, '검토할 안내');
    await messageStep(page, 3);
    await openSendReview(page);
    check('simulation is visible at review', await page.locator('#campaign-simulate').isVisible());
    await messageStep(page, 2);
    await openMessagePanel(page, 'when');
    await page.locator('#campaign-schedule-choice-2').focus(); await page.keyboard.press('Space');
    check('keyboard opens the schedule field', await page.locator('#campaign-scheduled').isVisible());
    await page.locator('#campaign-scheduled').fill('2028-01-16T10:00');
    await setSimulate(page, false);
    for (const width of [1280,390,320]) {
      await page.setViewportSize({width,height:844});
      check(`schedule note preserves words at ${width}`, (await splitKoreanWords(page.locator('#campaign-schedule-mode [role="note"]'))).length === 0);
    }
    await page.locator('#campaign-scheduled').fill('');
    await setSimulate(page, true);
    const sendConfirmation = page.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
    // 2026-12-23 (owner 시안): the review is a modal popup with no tick box; nothing behind it can change while it is open,
    // and every opening reads the current draft. So "an old confirmation is not reused" is checked as: reopen and read.
    const review = page.getByRole('dialog').filter({ has: page.locator('#campaign-final') });
    const reviewText = async () => { await openSendReview(page); return review.innerText(); };
    const reviewOffered = async () => await page.locator('#campaign-final').isVisible() && await page.locator('#campaign-final').isEnabled();
    await openSendReview(page);
    check('review is offered for an unchanged draft', await reviewOffered() && await sendConfirmation.isVisible());
    const priorViewport = page.viewportSize();
    for (const [reviewWidth, reviewHeight] of [[1440, 900], [390, 844]]) {
      await page.setViewportSize({ width: reviewWidth, height: reviewHeight });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const footer = await page.locator('#campaign-final').evaluate(button => ({ bottom: button.closest('[role="dialog"]').getBoundingClientRect().bottom, height: innerHeight }));
      check(`review footer with the final button stays inside the viewport at ${reviewWidth}`, footer.bottom <= footer.height + 1, footer);
    }
    if (priorViewport) await page.setViewportSize(priorViewport);
    await messageStep(page, 1);
    await openRecipientList(page);
    await safetyBoxes.nth(0).uncheck();
    await safetyBoxes.nth(1).check();
    let shown = await reviewText();
    check('the reopened review names the changed recipient even when the count is unchanged', shown.includes(changedRecipient.name), shown);
    await page.screenshot({ path: `${OUT}/state-message-review-invalidated-320.png` });
    check('changing recipients never sends', f.gateway.commands.length === commandsBeforeJumps);
    check('changed recipient requires and permits a fresh review', await reviewOffered());
    await messageStep(page, 2);
    await setMessageTitle(page, '수정된 안내');
    check('a changed title shows in the next review', (await reviewText()).includes('수정된 안내'));
    await messageStep(page, 2);
    await setMessageTitle(page, '검토할 안내');
    shown = await reviewText();
    check('returning to the previous title shows only that title', shown.includes('검토할 안내') && !shown.includes('수정된 안내'), shown);
    check('the edited draft can be reviewed afresh', await reviewOffered());
    // 2026-12-16 (V3.3 결정 2): with no connection an immediate real send is impossible; the practice box is forced on.
    check('an immediate send without a connection is forced to practice', await page.locator('#campaign-simulate').isChecked() && await page.locator('#campaign-simulate').isDisabled());
    await messageStep(page, 2);
    await openMessagePanel(page, 'when');
    if (!await page.locator('#campaign-scheduled').count()) { await page.locator('#campaign-schedule-choice-2').focus(); await page.keyboard.press('Space'); }
    await page.locator('#campaign-scheduled').fill('2028-01-16T10:00');
    shown = await reviewText();
    check('the next review carries the new manual schedule', shown.includes('2028') && shown.includes('연습 예약'), shown);
    await messageStep(page, 2);
    check('schedule retains its value',
      await page.locator('#campaign-scheduled').isVisible() && (await page.locator('#campaign-scheduled').inputValue()) === '2028-01-16T10:00');
    await setSimulate(page, false);
    check('real scheduled draft defaults to manual execution',
      (await page.locator('#campaign-schedule-mode').getAttribute('data-mode')) === 'MANUAL'
      && (await page.locator('#campaign-schedule').innerText()).includes('「지금 보내기」를 눌러야 나갑니다'));
    shown = await reviewText();
    check('manual reservation confirmation names the action and time', shown.includes('「지금 보내기」를 눌러야 나갑니다') && shown.includes('2028'), shown);
    await messageStep(page, 2);
    await openMessagePanel(page, 'when');
    // V3.3 결정 2 (보안): no connection means no automatic run.
    check('an automatic run is not offered without a connection', await page.locator('#campaign-schedule-mode').getByRole('button', { name: '자동으로 바꾸기' }).count() === 0 && await page.locator('#campaign-auto-blocked-reason').isVisible());
    check('the real reservation review asks for a connection first', (await reviewText()).includes('그 전에 발송 연결을 해 두세요'));
    await sendConfirmation.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/state-real-scheduled-review-320.png` });
    await messageStep(page, 2);
    await setSimulate(page, true);
    await openMessagePanel(page, 'when');
    await chooseRadio(page, 'campaign-schedule-choice', 'NOW');
    check('removing the new schedule reviews an immediate send', (await reviewText()).includes('지금 바로'));
    await messageStep(page, 2);
    check('message navigation does not send or change server state', f.gateway.commands.length === commandsBeforeJumps);

    // Replacing an MMS attachment invalidates review even when the new file
    // is rejected and the previous valid attachment remains in the draft.
    // Only the disposable fixture receives the synthetic JPG upload.
    await messageStep(page, 2);
    await openMessagePanel(page, 'how');
    await chooseRadio(page, 'campaign-channel', 'MMS'); // Reopened 2026-11-26: 사진 문자 is chosen first; the photo then rides the MMS request.
    // Reopened 2026-11-26: the photo row sits in the 어떻게 보낼까요 panel (no 더 보기), beside the 보내는 방법 cards.
    const jpeg = Buffer.alloc(1024);
    Buffer.from('ffd8ffc0000b080001000a01011100ffd9', 'hex').copy(jpeg);
    await page.locator('#campaign-image').setInputFiles({ name: 'review-test.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await page.locator('[data-message-attachment] img').waitFor();
    await messageStep(page, 3);
    await page.locator('#campaign-submit').click();
    await page.locator('#campaign-final').waitFor();
    check('the original MMS attachment can be reviewed in simulation', await reviewOffered());
    await messageStep(page, 2);
    await page.locator('#campaign-image').setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('not a photo') });
    check('after a rejected selection the next review is read from the kept draft', (await reviewText()).includes('사진'));
    check('rejected attachment does not transmit a message', f.gateway.commands.filter(command => ['message.create', 'message.create-reviewed'].includes(command.command)).length === f.gateway.commands.slice(0, commandsBeforeJumps).filter(command => ['message.create', 'message.create-reviewed'].includes(command.command)).length);
    await messageStep(page, 2);
    // Reopened 2026-11-26: 삭제 removes the photo and returns the drop zone; 사진 문자 stays chosen.
    const photoRow = page.locator('[data-message-attachment]');
    await photoRow.getByRole('button', { name: '삭제', exact: true }).click();
    check('removing the photo keeps 사진 문자 and returns the drop zone', await page.locator('#campaign-channel input[value="MMS"]').isChecked() && await photoRow.getByText('사진 고르기', { exact: true }).isVisible());
    // A 사진 문자 without its photo is refused before any review; then the photo is attached again for the rest of the flow.
    await messageStep(page, 3);
    await page.locator('#campaign-submit').click();
    await page.locator('#campaign-image-error').waitFor({ state: 'visible' });
    check('a 사진 문자 without its photo is refused before review', (await page.locator('#campaign-image-error').innerText()).includes('사진을 첨부해야') && await page.locator('#campaign-final').count() === 0);
    await messageStep(page, 2);
    await page.locator('#campaign-image').setInputFiles({ name: 'review-test.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    await page.locator('[data-message-attachment] img').waitFor();
    // A real validation response must reopen a closed schedule and return
    // focus to the field without creating a message or losing its value.
    await messageStep(page, 3);
    const beforePastSchedule = (await bootstrap()).workspaces[f.eventId].messages.length;
    await openMessagePanel(page, 'when');
    await (await chooseScheduleDate(page)).fill('2020-01-16T10:00');
    await page.locator('#campaign-submit').click();
    // The form now refuses a past time before any confirmation; a server refusal would still arrive after one.
    if (await sendConfirmation.isVisible().catch(() => false)) await sendConfirmation.getByRole('button', { name: /예약하기$/ }).click();
    await page.locator('#campaign-scheduled-error').waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.activeElement?.id === 'campaign-scheduled');
    check('schedule error shows and focuses the original value without creating a message',
      await page.locator('#campaign-scheduled').isVisible()
      && (await page.locator('#campaign-scheduled').inputValue()) === '2020-01-16T10:00'
      && (await bootstrap()).workspaces[f.eventId].messages.length === beforePastSchedule);
    await page.locator('#campaign-scheduled').fill('');
    check('editing the invalid schedule clears its field error', await page.locator('#campaign-scheduled-error').count() === 0);
    await chooseRadio(page, 'campaign-schedule-choice', 'NOW');
    await openSendReview(page);
    const countBeforeFreshReview = (await bootstrap()).workspaces[f.eventId].messages.length;
    await confirmMessageSend(page, '연습 기록 남기기');
    await page.getByText('연습 기록을 남겼습니다', { exact: false }).first().waitFor();
    const afterFreshReview = (await bootstrap()).workspaces[f.eventId].messages;
    const freshReviewMessage = afterFreshReview.find(message => message.title === '검토할 안내');
    check('fresh review records exactly the new recipient once and only in simulation', afterFreshReview.length === countBeforeFreshReview + 1 && freshReviewMessage?.simulate === true && JSON.stringify(freshReviewMessage.recipientIds) === JSON.stringify([changedRecipient.id]));
    await page.locator(`#campaign-${freshReviewMessage.id}`).waitFor();
    await page.waitForFunction((id) => document.activeElement?.id === `campaign-${id}`, freshReviewMessage.id);
    check('a recorded message lands on its own row in 보낸 내역', new URL(page.url()).pathname.endsWith('/messages'));

    // ---- 9. 승인 대기 링크, 키보드로 쪽 넘기기, 찾는 사람이 없을 때 ----
    await page.goto(base + '/participants?status=PENDING');
    await chip('pending').waitFor();
    check('pending deep link restores the view', await chip('pending').getAttribute('aria-pressed') === 'true');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
    await page.keyboard.press('Tab');
    check('global keyboard skip is first', await page.evaluate(() => document.activeElement?.getAttribute('href') === '#main-content'));
    await page.keyboard.press('Enter');
    let stops = 1;
    while (stops < 40) {
      await page.keyboard.press('Tab');
      stops += 1;
      if (await page.evaluate(() => document.activeElement?.getAttribute('data-skip-to') === 'roster-next-page')) await page.keyboard.press('Enter');
      if (await page.evaluate(() => document.activeElement?.id === 'roster-next-page')) break;
    }
    check('mobile next page reachable within 40 keyboard stops', stops <= 40 && await page.evaluate(() => document.activeElement?.id === 'roster-next-page'), { stops });
    await page.keyboard.press('Enter');
    await page.locator('#roster-page-position').filter({ hasText: '26–49' }).waitFor();
    check('mobile paging works with the keyboard', (await page.locator('nav[aria-label="참가자 목록 쪽"]').innerText()).replace(/\s+/g, ' ').includes('2 / 2'));
    await page.locator('#roster-search').fill('없는 사람 찾기');
    await page.getByText('조건에 맞는 참가자가 없습니다', { exact: true }).waitFor();
    check('an empty search says nobody was found', await page.getByText('0명 찾음', { exact: true }).isVisible());
    await page.screenshot({ path: `${OUT}/state-empty-roster-390.png`, fullPage: true });
    await page.getByRole('button', { name: '전체 보기', exact: true }).click();
    await rowFor(first.name).waitFor();

    // ---- 10. 왼쪽 메뉴: 큰 주제만, 정한 순서대로, 누르면 열리는 주소 ----
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(base + '/operations?setup=1');
    await page.locator('[data-gate-home]').waitFor();
    const rail = await page.locator('#console-rail-nav [data-menu-section]').evaluateAll((nodes) => nodes.map((node) => ({
      id: node.getAttribute('data-menu-section'), label: node.querySelector('.console-nav-label')?.textContent?.trim(), href: node.getAttribute('href'), hint: document.getElementById(node.getAttribute('aria-describedby') ?? '')?.textContent?.trim() ?? '',
    })));
    const approved = menuGroups();
    check('the rail is the approved topics in the approved order', JSON.stringify(rail.map((row) => [row.id, row.label])) === JSON.stringify(approved.map((group) => [group.id, group.label])), rail);
    check('every topic opens its own page and says what is inside', rail.every((row) => row.href && approved.find((group) => group.id === row.id).items.some((item) => new URL(row.href, f.baseUrl).pathname === menuPath(item.pageId, f.eventId)) && row.hint), rail);

    // ---- 11. 한꺼번에 승인: 이 쪽만 / 보기 전체, 그리고 승인한 사람에게 이어서 문자 ----
    await page.goto(base + '/participants?status=PENDING');
    const pageBox = page.getByRole('checkbox', { name: '이 쪽 모두 고르기', exact: true });
    await pageBox.check();
    check('page-scope selection stays on the current page', await counted('25명 선택') && !await counted('다른 쪽'));
    await bar.getByRole('button', { name: '선택 해제', exact: true }).click();
    await bar.waitFor({ state: 'detached' });
    await pageBox.check();
    await bar.getByRole('button', { name: '49명 모두 고르기', exact: true }).click();
    check('the whole view includes the other pages', await counted('49명 선택', '다른 쪽 24명 포함'));
    check('bulk approval names its count', (await page.locator('#roster-approve-selected').innerText()).includes('승인 49명'));
    await page.locator('#roster-approve-selected').click();
    await page.getByRole('alertdialog').getByText('49명의 참가를 승인할까요?', { exact: false }).first().waitFor();
    check('bulk approval asks before it writes', (await stored()).participants.filter((person) => person.status === 'PENDING').length === 49);
    await confirmAction(page, '승인');
    await page.locator('#roster-approved-message').waitFor();
    check('bulk approval settles all filtered pages', (await stored()).participants.every((person) => person.status === 'APPROVED'));
    check('bulk follow-up includes exactly this approval', new URL(await page.locator('#roster-approved-message').getAttribute('href'), f.baseUrl).searchParams.get('to').split(',').length === 49);

    // ---- 12. 단계마다 행사 홈이 먼저 보여 주는 것 ----
    for (const [stage, next, main, tasks] of [['DRAFT', 'READY', null, true], ['READY', 'LIVE', '입장·퇴장 열기', true], ['ENDED', null, '결과 보고서 보기', true], ['ARCHIVED', null, '결과 보고서 보기', false]]) {
      const id = `${f.eventId}-${stage.toLowerCase()}`;
      await f.helpers.insertEvent(f.harness.database, { orgId: f.helpers.LEGACY_ORG, id, slug: id,
        payload: { id, slug: id, name: `작업대 ${stage} 상태`, stage, date: '2027-01-16', start: '09:00', end: '17:00', capacity: 100, features: [] },
        workspace: f.helpers.emptyWorkspace(),
      });
      // 명단을 바꿀 권한이 있어도 단계가 막는 것은 막는다.
      await f.helpers.insertMembership(f.harness.database, f.manager.id, id, ['all']);
      await page.goto(`${f.baseUrl}/console/events/${id}`);
      const home = page.locator('[data-event-home]');
      await home.waitFor();
      const nexts = await home.locator('[data-stage-next]').evaluateAll((nodes) => nodes.map((node) => node.dataset.stageNext));
      check(`${stage}: only the next stage can be pressed`, JSON.stringify(nexts) === JSON.stringify(next ? [next] : []), nexts);
      check(`${stage}: one main action`, await home.locator('[data-action-variant="primary"], [data-product-variant="primary"]').count() === (main ? 1 : 0) && (!main || await home.getByRole('link', { name: main, exact: true }).isVisible()));
      check(`${stage}: the work list ${tasks ? 'is there' : 'is gone'}`, (await home.locator('#home-tasks').count() === 1) === tasks);
      await page.screenshot({ path: `${OUT}/state-home-${stage.toLowerCase()}-1280.png`, fullPage: true });
      if (['ENDED', 'ARCHIVED'].includes(stage)) {
        await page.goto(`${f.baseUrl}/console/events/${id}/participants`);
        await page.getByText(stage === 'ENDED' ? '끝난 행사라 참가자를 바꿀 수 없습니다.' : '보관한 행사라 볼 수만 있습니다.', { exact: false }).first().waitFor();
        check(`${stage} participant writes stay gated`, await page.getByRole('button', { name: '참가자 추가', exact: true }).count() === 0 && await page.getByRole('button', { name: '승인', exact: true }).count() === 0);
      }
    }
    check('no browser runtime error', errors.length === 0, errors);
    console.log(`Workbench: ${checks.length} checks passed`);
  } finally {
    fs.writeFileSync(`${OUT}/verification.json`, JSON.stringify({ checks, errors }, null, 2), { mode: 0o600 });
    if (browser) await browser.close();
    await f.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
