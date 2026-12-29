'use strict';
// User-visible transitions for the persistent task and program panels.
// Programs sit under kind tabs on the attendee screen: switch to the tab that
// holds the program before looking for it.
async function revealProgram(page, section) {
  if (await section.first().isVisible().catch(() => false)) return;
  const tabs = page.getByRole('navigation', { name: '참여 종류' }).getByRole('button');
  const count = await tabs.count();
  for (let index = 0; index < count && !(await section.first().isVisible().catch(() => false)); index += 1) await tabs.nth(index).click();
}

async function programSection(page, title) {
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await revealProgram(page, section);
  return section;
}

async function openProgram(page, title) {
  // 참여 목록은 이벤트마다 한 줄이고, 누르면 그 이벤트만 한 화면으로 열린다(제목이 화면 제목이 된다).
  const heading = page.locator('h1#engage-screen-title').filter({ hasText: title });
  const section = page.locator(':is(section,[role=region])[aria-labelledby="engage-screen-title"]');
  const back = page.getByRole('link', { name: '라이브 이벤트 목록으로 돌아가기', exact: true });
  const row = page.locator('[data-engage-row]').filter({ has: page.locator('b').getByText(title, { exact: true }) });
  await page.locator('h1#engage-screen-title').waitFor();
  if (await heading.count()) { await section.waitFor(); return section; }
  if (await back.isVisible()) await back.click();
  // 종류가 여럿이면 탭으로 나뉜다: 그 이벤트가 있는 탭으로 옮긴다.
  await page.locator('[data-engage-row]').first().waitFor({ state: 'attached' });
  if (!await row.count()) await revealProgram(page, row);
  await row.first().waitFor({ state: 'attached' });
  if (!await row.first().isVisible()) await page.locator('summary').filter({ hasText: /^완료한 참여/ }).click();
  await row.first().click();
  await heading.waitFor();
  await section.waitFor();
  return section;
}

/** 휴대폰 사진 화면의 ⋯ → 「사진 올리기」 → 사진 고르기. 올릴지 묻는 창을 돌려준다. */
async function pickPhoto(page, title, file) {
  await page.getByRole('button', { name: `${title} 더 보기`, exact: true }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: '사진 올리기', exact: true }).click()]);
  await chooser.setFiles(file);
  const ask = page.getByRole('dialog', { name: '이 사진을 올릴까요?', exact: true });
  await ask.waitFor();
  return ask;
}

async function selectTask(page, name) {
  if (name === '템플릿' && /\/messages(?:[/?#]|$)/.test(page.url())) return openTemplatesPage(page); // v1.2: its own page
  const tab = page.getByRole('tab', { name, exact: true });
  await tab.click();
  await page.waitForFunction(id => document.getElementById(id)?.getAttribute('aria-selected') === 'true', await tab.getAttribute('id'));
}
async function openCreateSettings(page) {
  const details = page.locator('details[data-create-settings]');
  await details.waitFor({ state: 'visible' });
  if (!await details.evaluate(element => element.open)) await details.locator(':scope > summary').click();
}
// ---- 하나씩 묻는 창 (StepDialog) ----
// 창은 언제나 하나다. 예·아니요 창은 alertdialog, 나머지는 dialog라서 aria-modal로 찾는다.
function topWindow(page) { return page.locator('[aria-modal="true"]').last(); }
/** 지금 묻는 것이 key인 창(StepDialog의 stepKey)을 기다려 돌려준다. */
async function atStep(page, key, timeout = 15000) {
  const step = page.locator(`[data-step-dialog][data-step="${key}"]`).last();
  await step.waitFor({ state: 'visible', timeout });
  return step;
}
/** 창 안의 버튼을 누른다. 넘어가는 중(aria-disabled)에는 기다린다. */
async function pressStep(page, key, name, timeout = 15000) {
  const step = await atStep(page, key, timeout);
  await step.getByRole('button', { name, exact: typeof name === 'string' }).click({ timeout });
}
async function closeStep(page, timeout = 15000) {
  const step = page.locator('[data-step-dialog]').last();
  if (!await step.count()) return;
  await step.getByRole('button', { name: '닫기', exact: true }).first().click({ timeout });
  await page.locator('[data-step-dialog]').waitFor({ state: 'detached', timeout });
}
/** 줄·카드·제목 줄의 ⋯에서 하나를 고른다. */
async function pickMenu(scope, name, timeout = 15000) {
  await scope.locator('[data-row-menu]').first().click({ timeout });
  const page = typeof scope.page === 'function' ? scope.page() : scope;
  await page.getByRole('menuitem', { name, exact: typeof name === 'string' }).click({ timeout });
}
function eventAddress(page) {
  const match = /^(https?:\/\/[^/]+\/console\/events\/[^/?#]+)/.exec(page.url());
  if (!match) throw new Error(`needs a console event page, got ${page.url()}`);
  return match[1];
}
// 행사 설정은 한 화면이다(owner 2026-12-28). 「행사 이름·날짜」 줄을 누르면 바꿀 것을 고르는 창이 열리고, 고른 것 하나만 묻는다.
const BASICS_ROW = { name: '행사 이름', date: '날짜', time: '시간', client: '고객사', slug: '참가자 페이지 주소' };
/** 「행사 이름·날짜」 창을 열고, key(name·date·time·client·slug)를 주면 그 질문까지 간다. 질문 창을 돌려준다. */
async function openSettingsBasics(page, key, timeout = 15000) {
  let list = page.locator('[data-step-dialog][data-step="basics"]');
  if (!await list.isVisible().catch(() => false)) {
    if (!/\/settings(?:[?#]|$)/.test(page.url())) await page.goto(`${eventAddress(page)}/settings`, { waitUntil: 'networkidle' });
    await page.locator('[data-row="basics"]').getByRole('button', { name: /고치기/ }).first().click({ timeout });
    list = await atStep(page, 'basics', timeout);
  }
  if (!key) return list;
  await list.getByRole('button', { name: new RegExp(`^${BASICS_ROW[key]}`) }).click({ timeout });
  return atStep(page, `basics-${key}`, timeout);
}
// 진행 단계는 행사 홈의 줄(기획 → 준비 → 진행 → 종료)이다. 다음 단계만 버튼이고, 누르면 가운데 창이 묻는다. 보관은 결과 보고서의 ⋯에서 한다.
const STAGE_OF = { 기획: 'DRAFT', '운영 준비': 'READY', 준비: 'READY', '진행 중': 'LIVE', 진행: 'LIVE', 종료: 'ENDED', 보관: 'ARCHIVED' };
const STAGE_DONE = { READY: '준비 단계로 넘어갔습니다. 참가자가 행사 페이지를 볼 수 있습니다.', LIVE: '행사를 시작했습니다. 이제 입장·퇴장을 받을 수 있습니다.' };
async function openEventHome(page, timeout = 15000) {
  const target = new URL(eventAddress(page));
  const here = new URL(page.url());
  if (here.pathname !== target.pathname) await page.goto(target.href, { waitUntil: 'networkidle' });
  const home = page.locator('[data-event-home]');
  await home.waitFor({ state: 'visible', timeout });
  return home;
}
/**
 * 단계 넘기기를 시작해 마지막으로 묻는 창까지 간다: { step, confirm }. 확인은 finishStageTransition이 누른다(그 사이에 화면을 찍거나 요청을 가로챌 수 있게).
 * 종료는 그 앞에 물어볼 것(승인 대기 · 열린 이벤트 · 만족도 평가)이 있으면 answers대로 답하고 지나간다.
 */
async function startStageTransition(page, stageLabel, { pending = 'leave', events = 'close', survey = 'keep', timeout = 15000 } = {}) {
  const to = STAGE_OF[stageLabel] ?? stageLabel;
  if (to === 'ARCHIVED') {
    await openEventClose(page, timeout);
    if (await waitForStep(page, ['events', 'archive'], timeout) === 'events') await pressStep(page, 'events', /(?:이벤트|모두) 닫기$/, timeout);
    const step = await atStep(page, 'archive', timeout);
    return { to, step, confirm: step.getByRole('button', { name: '보관하기', exact: true }) };
  }
  const home = await openEventHome(page, timeout);
  await home.locator(`[data-stage-next="${to}"]`).click({ timeout });
  if (to !== 'ENDED') {
    const step = await atStep(page, to === 'READY' ? 'ready' : 'live', timeout);
    return { to, step, confirm: step.getByRole('button', { name: to === 'READY' ? '준비로 넘어가기' : '행사 시작', exact: true }) };
  }
  const step = await walkToEnd(page, { pending, events, survey, timeout });
  return { to, step, confirm: step.getByRole('button', { name: '행사 종료하기', exact: true }) };
}
async function waitForStep(page, keys, timeout = 15000) {
  const found = page.locator(keys.map((key) => `[data-step-dialog][data-step="${key}"]`).join(', ')).last();
  await found.waitFor({ state: 'visible', timeout });
  return found.getAttribute('data-step');
}
/** 행사 마감 창에서 「행사를 종료할까요?」까지 답하며 간다. */
async function walkToEnd(page, { pending = 'leave', events = 'close', survey = 'keep', timeout = 15000 } = {}) {
  let before = '';
  for (let turn = 0; turn < 8; turn += 1) {
    if (before) await page.waitForFunction((key) => ![...document.querySelectorAll('[data-step-dialog]')].some((step) => step.dataset.step === key), before, { timeout });
    const key = await waitForStep(page, ['early', 'pending', 'events', 'survey', 'end'], timeout);
    const step = await atStep(page, key, timeout);
    if (key === 'end') return step;
    if (key === 'early') await step.getByRole('button', { name: '마감하기', exact: true }).click({ timeout });
    else if (key === 'pending') {
      await step.locator(`[data-choice="${pending}"]`).click({ timeout });
      await step.getByRole('button', { name: pending === 'leave' ? '다음' : /명 (승인|신청 취소)하기$/, exact: pending === 'leave' }).click({ timeout });
    } else if (key === 'events') await step.getByRole('button', { name: events === 'close' ? /(?:이벤트|모두) 닫기$/ : '그대로 두기' }).click({ timeout });
    else await step.locator(`[data-choice="${survey}"]`).click({ timeout });
    before = key;
  }
  throw new Error('the closing window never asked whether to end the event');
}
/** 확인을 누르고, 화면이 새 단계로 바뀔 때까지 기다린다. 서버에 정말 저장됐는지는 부른 쪽이 따로 확인한다. */
async function finishStageTransition(page, { to, confirm }, timeout = 20000) {
  await confirm.click({ timeout });
  if (to === 'ENDED') {
    if (await waitForStep(page, ['report', 'done'], timeout) === 'report') await pressStep(page, 'report', /^(나중에 만들기|만들어 둔 보고서 쓰기)$/, timeout);
    await pressStep(page, 'done', '확인', timeout);
  } else if (to === 'ARCHIVED') await pressStep(page, 'archived', '확인', timeout);
  else await page.getByText(STAGE_DONE[to], { exact: true }).first().waitFor({ state: 'visible', timeout });
  await page.locator('[data-step-dialog]').waitFor({ state: 'detached', timeout });
}
// 결과 보고서는 보고서 하나를 바로 편다. 다른 보고서 고르기·새로 만들기·행사 마감은 제목 줄의 ⋯ 안에 있다(owner 2026-12-28: 접어 둔 이력 없음).
function reportBar(page) { return page.locator('[data-report-bar]'); }
/** ⋯ → 보고서 설정에서 저장된 보고서를 고른다. 보고서가 하나뿐이면 이미 펴져 있다. */
async function selectSavedReport(page, name, timeout = 15000) {
  await reportBar(page).waitFor({ state: 'visible', timeout });
  await pickMenu(reportBar(page), '보고서 설정', timeout);
  const step = await atStep(page, 'settings', timeout);
  const choice = step.locator('[data-choice]').filter({ hasText: name }).first();
  if (await choice.count() && await choice.getAttribute('aria-pressed') !== 'true') await choice.click({ timeout });
  else await step.getByRole('button', { name: '닫기', exact: true }).click({ timeout });
  await page.locator('[data-step-dialog]').waitFor({ state: 'detached', timeout });
}
/** 「결과 보고서를 만들까요?」 창을 연다: 보고서가 없으면 빈 화면의 버튼, 있으면 ⋯ → 보고서 설정 → 지금 숫자로 새로 만들기. */
async function startReportCreate(page, timeout = 15000) {
  const direct = page.getByRole('button', { name: '보고서 만들기', exact: true }).first();
  await direct.or(reportBar(page)).first().waitFor({ state: 'visible', timeout });
  if (await direct.isVisible()) await direct.click({ timeout });
  else {
    await pickMenu(reportBar(page), '보고서 설정', timeout);
    await pressStep(page, 'settings', '지금 숫자로 새로 만들기', timeout);
  }
  return atStep(page, 'make', timeout);
}
/** 행사 마감 창을 연다(종료한 행사에서는 「행사 보관」). 보고서가 있으면 제목 줄의 ⋯, 없으면 빈 화면의 버튼이다. */
async function openEventClose(page, timeout = 15000) {
  if (!/\/reports(?:[?#]|$)/.test(page.url())) await page.goto(`${eventAddress(page)}/reports`, { waitUntil: 'networkidle' });
  const direct = page.getByRole('button', { name: /^행사 (마감|보관)$/ }).first();
  await direct.or(reportBar(page)).first().waitFor({ state: 'visible', timeout });
  if (await direct.isVisible()) await direct.click({ timeout });
  else await pickMenu(reportBar(page), /^행사 (마감|보관)$/, timeout);
  await page.locator('[data-step-dialog]:not([data-step="loading"])').last().waitFor({ state: 'visible', timeout });
}
// 행사 안내(/event/<slug>)의 「행사 소개」는 접혀 있다(AD1). 닫혀 있으면 펼쳐서 소개 글이 보이게 한다.
async function openGuideIntro(page, timeout = 15000) {
  const fold = page.locator('details').filter({ has: page.locator(':scope > summary', { hasText: /^행사 소개$/ }) }).first();
  await fold.waitFor({ state: 'attached', timeout });
  if (!await fold.evaluate((element) => element.open)) await fold.locator(':scope > summary').click({ timeout });
  return fold;
}
// 보낸 내역의 자세히: 줄의 버튼(「자세히」, 못 보낸 줄은 「이유 보기」, 때가 된 예약은 ⋯ 안의 「자세히」)을 누르면 가운데 창이 열린다.
// 예약 취소·예약 고치기·이 내용으로 새로 쓰기·결과 다시 확인과 받는 사람별 상태는 모두 이 창 안에 있다. 목록은 「알림톡 | 문자」로 나뉜다(owner 2026-12-28).
function campaignDrawer(page) { return page.locator('[aria-modal="true"]').filter({ has: page.locator('[data-sent-detail]') }); }
async function closeCampaignDetail(page, timeout = 15000) {
  const detail = campaignDrawer(page);
  if (!await detail.count()) return;
  await detail.locator('[data-dialog-close]').click({ timeout });
  await detail.waitFor({ state: 'detached', timeout });
}
/** 제목이 title인 줄을 찾는다. 지금 보는 쪽에 없으면 다른 쪽(알림톡 ↔ 문자)으로 바꾼다. */
async function sentRow(page, title, timeout = 15000) {
  await page.locator('[data-sent-history]').waitFor({ state: 'visible', timeout });
  const row = page.locator('[data-history-row]').filter({ hasText: title }).first();
  if (!await row.count()) {
    const other = await page.locator('[data-sent-history]').getAttribute('data-sent-history') === 'ALIMTALK' ? 'TEXT' : 'ALIMTALK';
    await page.locator(`[data-seg="${other}"]`).click({ timeout });
  }
  await row.waitFor({ state: 'visible', timeout });
  return row;
}
async function openCampaignDetail(page, title, timeout = 15000) {
  await closeCampaignDetail(page, timeout);
  const row = await sentRow(page, title, timeout);
  const open = row.getByRole('button', { name: /(자세히|이유 보기)$/ });
  if (await open.count()) await open.click({ timeout });
  else await pickMenu(row, '자세히', timeout);
  const detail = campaignDrawer(page);
  await detail.waitFor({ state: 'visible', timeout });
  return detail;
}
// 콘솔 첫 진입 (AF1, owner 2026-12-14): 진행 중인 행사가 딱 하나면 탭에서 처음 /console 에 들어올 때 그 행사의 개요로 바로 열리고,
// 그 표시는 탭(sessionStorage)에 남아 다음부터는 목록(#console-event-directory)이 보인다. 이 헬퍼는 그 첫 진입을 실제로 한 번 거친다:
// /console 로 가서 행사 홈([data-event-home]) 또는 목록 중 먼저 나타나는 쪽을 기다리고 어느 쪽인지 돌려준다.
// 호출 뒤 /console 에 다시 가면 목록이 보인다.
async function settleConsoleLanding(page, baseUrl, timeout = 20000) {
  await page.goto(`${baseUrl}/console`, { waitUntil: 'networkidle', timeout });
  const directory = page.locator('#console-event-directory');
  const overview = page.locator('[data-event-home]');
  await directory.or(overview).first().waitFor({ state: 'visible', timeout });
  return (await overview.isVisible()) ? 'overview' : 'directory';
}
// 2026-12-23 (owner 시안): 저장된 보고서는 슬라이드 덱이다. 「PDF 저장」은 인쇄용 덱을 새 탭으로 연다. 그 탭에 인쇄될 글을 돌려주고 닫는다.
// 호출 전에 context.addInitScript 로 window.print 를 가로채 window.__printed 를 세워야 한다.
async function printedDeckText(page, timeout = 15000) {
  const [deck] = await Promise.all([page.context().waitForEvent('page'), page.getByRole('button', { name: 'PDF 저장', exact: true }).click({ timeout })]);
  await deck.waitForFunction(() => window.__printed === true, null, { timeout });
  const text = await deck.getByRole('main', { name: '슬라이드' }).innerText();
  await deck.close();
  return text;
}
// 펴 둔 보고서: 제목 칸(#report-title)은 제목 줄에, 저장 폼(#report-edit-form)과 슬라이드는 그 아래에 있다. 새로 만들기는 startReportCreate가 여는 창이다.
function reportEditor(page) { return page.locator('#report-detail'); }
// 공지·일정 작성 팝업(2026-12-23): 목록 위에 뜨는 가운데 팝업이다.
function contentEditor(page) {
  return page.getByRole('dialog').filter({ has: page.locator('#content-notice-form, #content-program-form') });
}
async function closeContentEditor(page) {
  const editor = contentEditor(page);
  if (!await editor.count()) return;
  await editor.getByRole('button', { name: '닫기', exact: true }).click();
  await editor.waitFor({ state: 'detached' });
}
// 만든 보고서는 같은 자리에서 바로 고칠 수 있게 열린다: 제목 칸이 그 제목이 되면 만들어진 것이다.
async function reportCreated(page, title, timeout = 30000) {
  await page.waitForFunction((want) => { const input = document.getElementById('report-title'); return input?.form?.id === 'report-edit-form' && input.value === want; }, title, { timeout });
}
// v1.2: the 문자 템플릿 library is its own page (/messages/templates) instead of a tab of the message screen.
async function openTemplatesPage(page) {
  await page.goto(page.url().replace(/\/messages(?:\/[^?#]*)?(?:[?#].*)?$/, '/messages/templates'), { waitUntil: 'networkidle' });
}
async function chooseRadio(root, id, value) {
  const choices = await root.locator(`#${id} input[type="radio"]`).all();
  for (const choice of choices) {
    if (await choice.getAttribute('value') === value) {
      // Some option cards hide the native radio visually (sr-only); pick it through its label then.
      if (await choice.isVisible()) await choice.check({ force: true });
      else await choice.evaluate(el => (el.labels?.[0] ?? el).click());
      return;
    }
  }
  throw new Error(`Unavailable single choice: ${id}/${value}`);
}
// W14: the compose route shows all authoring sections at once. The review
// action still validates the actual draft, and the final confirmation still
// requires the operator's checkbox. Keep legacy step navigation until cutover.
const MESSAGE_PANEL = {
  who: { step: 1, panel: '#campaign-recipients' },
  how: { step: 2, panel: '#campaign-how-panel' },
  when: { step: 2, panel: '#campaign-schedule' },
};
// 2026-12-23 (owner 시안): 보내기는 방법·받는 사람·내용·보낼 때가 한 화면에 다 보이고, 명단 고르기와 보내기 전 확인은 가운데 팝업이다.
const recipientDialog = (page) => page.getByRole('dialog', { name: '명단에서 고르기', exact: true });
// 「N명 고르기 완료」로 명단 팝업을 닫는다. 아무도 고르지 않았으면 그 버튼이 잠겨 있으므로 「취소」로 닫는다. 이미 닫혀 있으면 그대로 둔다.
async function closeRecipientList(page) {
  const dialog = recipientDialog(page);
  if (!await dialog.isVisible().catch(() => false)) return;
  const done = dialog.locator('#recipient-pick-done');
  await (await done.isEnabled() ? done : dialog.getByRole('button', { name: '취소', exact: true })).click();
  await dialog.waitFor({ state: 'hidden' });
}
// Brings one part of the one-screen composer into view (idempotent): 1 = 받는 사람 고르기 팝업, 2 = 방법·내용·보낼 때, 3 = 보내기 버튼.
async function messageGoStep(page, step) {
  // 보내기 전 확인은 작성 화면 위의 창이다. 열려 있으면 뒤 화면을 못 누르므로 「취소」로 닫고 간다.
  const review = page.getByRole('dialog').filter({ has: page.locator('#campaign-final, #campaign-rereview') });
  if (await review.isVisible().catch(() => false)) {
    await review.getByRole('button', { name: '취소', exact: true }).click();
    await review.waitFor({ state: 'hidden' });
  }
  await page.locator('#campaign-submit').waitFor({ state: 'visible' });
  if (step === 1) {
    if (!await recipientDialog(page).isVisible()) await page.locator('#recipient-pick-open').click();
    await page.locator('#campaign-recipients').waitFor({ state: 'visible' });
    return;
  }
  await closeRecipientList(page);
  await page.locator(step === 2 ? '#campaign-how-panel' : '#campaign-submit').scrollIntoViewIfNeeded();
}
// Brings one zone into view (idempotent) and waits until it is visible.
async function openMessagePanel(page, which) {
  const { step, panel } = MESSAGE_PANEL[which];
  await messageGoStep(page, step);
  await page.locator(panel).scrollIntoViewIfNeeded();
  await page.locator(panel).waitFor({ state: 'visible' });
}
// Zones never fold; kept so older journeys keep their shape.
async function closeMessagePanel(page, which) {
  await page.locator(MESSAGE_PANEL[which].panel).waitFor({ state: 'visible' });
}
// The one confirm popup of a send (named by its confirmLabel: 보내기 / 예약하기 / 연습 기록 남기기 / 연습 예약하기).
async function confirmMessageSend(page, name) {
  const group = page.getByRole('dialog').getByRole('group', { name: '실행 확인', exact: true });
  await group.waitFor();
  await group.getByRole('button', { name, exact: true }).click();
}
// owner 2026-12-22: 실행하는 버튼은 먼저 팝업으로 묻는다. 방금 연 확인 팝업에서 confirmLabel 버튼을 누르고, 그 팝업이 닫히기를 기다린다.
async function confirmAction(page, name) {
  const button = page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).last();
  await button.waitFor();
  const handle = await button.elementHandle();
  await button.click();
  await page.waitForFunction((element) => !element.isConnected, handle);
}
// 왼쪽 메뉴는 큰 주제 여덟 줄이다(owner 2026-12-28: 펼치는 줄 없음). pageId가 든 주제의 줄을 돌려준다. 누르면 그 주제의 첫 화면이 열린다.
async function openMenuPage(page, pageId) {
  const link = page.locator(`[data-menu-section="${consoleNav.sectionOf(pageId).id}"]:visible`).first();
  await link.waitFor();
  return link;
}
/** 제목 아래 탭 하나. 확인할 것이 있으면 이름 뒤에 표시가 붙으므로 보이는 이름으로 찾는다. */
function menuTab(page, pageId) {
  return page.locator('[data-section-tabs] a').filter({ has: page.getByText(consoleNav.CONSOLE_PAGES[pageId].label, { exact: true }) });
}
/** 주제의 줄을 누르고, 첫 화면이 아니면 제목 아래 탭까지 눌러 pageId 화면으로 간다. */
async function goMenuPage(page, pageId, options = {}) {
  await (await openMenuPage(page, pageId)).click(options);
  const group = consoleNav.sectionOf(pageId);
  if (group.items[0] !== pageId) await menuTab(page, pageId).click(options);
}
// 참가자 자세히 창의 할 일은 「더 할 수 있는 일」에 모두 보이는 버튼이다(메뉴·접힘 없음). 두 함수는 그 구역이 그려졌는지만 기다린다.
async function openSheetMoreMenu(scope) {
  await openSheetManage(scope);
  return true;
}

async function openSheetManage(scope) {
  await scope.getByRole('heading', { name: '더 할 수 있는 일', exact: true }).first().waitFor();
}

// 기록 이름은 보내기 전 확인 팝업 안에서 바꾼다(「바꾸기」). 팝업이 닫혀 있으면 연다.
async function openMessageMore(page) {
  if (!await page.locator('#campaign-final').isVisible()) {
    await closeRecipientList(page);
    await page.locator('#campaign-submit').click();
  }
  if (!await page.locator('#campaign-title').isVisible()) await page.locator('#campaign-title-edit').click();
  await page.locator('#campaign-title').waitFor({ state: 'visible' });
}
// The recipient preview sits beside the writing on desktop and under the fields on phones (step 2) and in step 3; there is no sheet any
// more. Shows step 2 (idempotent) and waits for the bubble.
async function openMessagePreview(page) {
  await messageGoStep(page, 2);
  // 2026-12-23: phones hide the side preview; 「미리보기」 opens it in a popup.
  if (!await page.locator('#message-draft-preview').isVisible()) await page.locator('#message-preview-open').click();
  await page.locator('#message-draft-preview').waitFor({ state: 'visible' });
}
async function closeMessagePreview(page) {
  const popup = page.getByRole('dialog', { name: '받는 사람 화면', exact: true });
  if (!await popup.isVisible().catch(() => false)) return;
  await popup.getByRole('button', { name: '닫기', exact: true }).last().click();
  await popup.waitFor({ state: 'hidden' });
}
// The saved-template picker sits with the purpose chips in zone 4 for the text channels. 알림톡 has no picker: its approved
// templates are cards (#campaign-template-cards), so a journey that needs the select stays on 문자.
async function openTemplatePicker(page) {
  await messageGoStep(page, 2);
  const select = page.locator('#campaign-template');
  await select.scrollIntoViewIfNeeded();
  await select.waitFor({ state: 'visible' });
  return select;
}
// Step 1 = 수신자 선택, 2 = 내용 작성 (the message body), 3 = 검토 (reached by 「발송 검토」, #campaign-submit in step 2's footer, the way to the review step).
async function messageStep(page, step) {
  if (step === 1) await messageGoStep(page, 1);
  else if (step === 2) {
    await messageGoStep(page, 2);
    // 알림톡 shows approved-template cards instead of an editable body (the textarea stays mounted but hidden).
    const target = (await page.locator('#campaign-body').isVisible()) ? '#campaign-body' : '#campaign-content';
    await page.locator(target).scrollIntoViewIfNeeded();
    await page.locator(target).waitFor({ state: 'visible' });
  } else {
    await messageGoStep(page, 2);
    await page.locator('#campaign-submit').scrollIntoViewIfNeeded();
    await page.locator('#campaign-submit').waitFor({ state: 'visible' });
  }
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 30))));
}
// 받는 사람은 「명단에서 고르기」 팝업에서 고른다.
async function openRecipientList(page) {
  await messageGoStep(page, 1);
  await page.locator('#recipient-status-filter').waitFor({ state: 'visible' });
}
// 고른 사람 수: 명단 팝업이 열려 있으면 「N명 고르기 완료」, 아니면 보내기 버튼 옆 한 줄(「N명에게 …」 / 「받는 사람을 먼저 고르세요.」)에서 읽는다.
async function selectedRecipients(page) {
  const done = page.locator('#recipient-pick-done');
  const text = await (await done.isVisible().catch(() => false) ? done : page.locator('#campaign-submit-warning')).innerText();
  return Number(/^\s*(\d+)명/.exec(text)?.[1] ?? 0);
}
// 명단 팝업의 「명단 좁혀 보기」 단추 하나를 누른다(전체 · 참가 확정 · 승인 대기 …; 이름 뒤에 인원수가 붙는다).
async function filterRecipients(page, label) {
  const chip = page.getByRole('group', { name: '명단 좁혀 보기', exact: true }).getByRole('button', { name: new RegExp(`^${label} \\d+$`) });
  await chip.click();
  await page.waitForFunction((el) => el.getAttribute('aria-pressed') === 'true', await chip.elementHandle());
}
// 기록 이름과 「연습으로 기록만 남기기」는 보내기 전 확인 팝업 안에 있다. 두 함수는 팝업을 열어 값을 바꾸고 「취소」로 작성 화면에 돌아온다
// (바꾼 값은 초안에 남는다). 팝업은 받는 사람·내용이 갖춰져야 열리므로 본문을 쓴 다음에 부른다.
async function openSendReview(page) {
  if (!await page.locator('#campaign-final').isVisible()) {
    await closeRecipientList(page);
    await page.locator('#campaign-submit').click();
    await page.locator('#campaign-final').waitFor({ state: 'visible' });
  }
}
async function setMessageTitle(page, title) {
  await openMessageMore(page);
  await page.locator('#campaign-title').fill(title);
  await messageGoStep(page, 2);
}
async function setSimulate(page, on) {
  await openSendReview(page);
  await page.locator('#campaign-simulate').setChecked(on);
  await messageGoStep(page, 2);
}
// "시점" panel: the datetime-local only exists once 날짜·시각 지정 is chosen.
// Opens the panel, picks DATE (idempotent) and returns the #campaign-scheduled locator.
async function chooseScheduleDate(page) {
  await openMessagePanel(page, 'when');
  const scheduled = page.locator('#campaign-scheduled');
  if (!(await scheduled.count())) await chooseRadio(page, 'campaign-schedule-choice', 'DATE');
  await scheduled.waitFor({ state: 'visible' });
  return scheduled;
}
// Dismissal and exact trigger focus are separate asynchronous transitions.
async function waitForDialogExitFocus(page, trigger, timeout = 5000) {
  await page.getByRole('dialog').waitFor({ state: 'hidden', timeout });
  await page.waitForFunction(element => element === document.activeElement, await trigger.elementHandle(), { polling: 'raf', timeout });
}
// 화면 꾸미기의 「자세한 설정」(/page)은 한 목록이다: 레이아웃·배경은 목록에 바로 있고, 나머지는 줄을 누르면 같은 자리에서 열린다.
// 칸의 id는 그 구역을 열어야 생긴다. 다른 구역이 열려 있으면 목록으로 돌아가서 연다(적던 값은 남는다).
const STUDIO_PANEL = {
  banner: { row: /^배너/u, title: '배너' },
  text: { row: /^제목과 문구/u, title: '제목과 문구' },
  blocks: { row: /^홈에 표시할 내용/u, title: '홈에 표시할 내용' },
  menus: { row: /^홈 메뉴/u, title: '홈 메뉴' },
  exposure: { row: /^소개와 공개 범위/u, title: '소개와 공개 범위' },
};
/** 레이아웃과 배경이 있는 목록으로 돌아간다. `until`이 지금 열린 구역이면 거기서 멈춘다. */
async function openStudioList(page, until) {
  const heading = page.locator('#theme-panel-title');
  const list = page.locator('#theme-list-title');
  await heading.or(list).first().waitFor();
  while (!await list.isVisible()) {
    const now = (await heading.innerText()).trim();
    if (now === until) return false;
    await page.locator('#theme-edit section[aria-labelledby="theme-panel-title"] > button').first().click();
    await page.waitForFunction((was) => document.getElementById('theme-panel-title')?.textContent?.trim() !== was, now);
  }
  return true;
}
/** 「변경 사항 검토」를 눌러 여는 「이대로 게시할까요?」 창. 여기서 「게시하기」를 눌러야 게시한다. */
async function studioReview(page) {
  await page.getByRole('button', { name: '변경 사항 검토', exact: true }).click();
  return atStep(page, 'publish');
}
async function openStudioPanel(page, key) {
  const { row, title } = STUDIO_PANEL[key];
  if (!await openStudioList(page, title)) return;
  await page.locator('#theme-edit').getByRole('button', { name: row }).click();
  await page.locator('#theme-panel-title', { hasText: title }).waitFor();
}

// Draws is master-detail: the stage list ("무대 선택") rows replaced the old 팀 투표 / 럭키번호 /
// 모바일 룰렛 tabs. Pressing a row selects it; its detail card holds the same settings.
const DRAW_STAGE_ROW = { '팀 투표': /^팀 투표/, '럭키번호': /^럭키번호 사전 배정/, '모바일 룰렛': /^모바일 룰렛/ };
const DRAW_STAGE_PATH = { '팀 투표': 'draws/vote', '럭키번호': 'draws/lucky', '모바일 룰렛': 'draws/roulette' };
async function selectDrawStage(page, name) {
  // v1.2: the ranked vote has its own page (/draws/vote); 2026-12-22: so do the mobile roulette (/draws/roulette) and the lucky numbers (/draws/lucky). 경품 추첨 stays on /draws.
  const target = DRAW_STAGE_PATH[name] ?? 'draws';
  if (!new RegExp('/' + target + '(?:[?#]|$)').test(page.url())) {
    await page.goto(page.url().replace(/\/draws(?:\/[^?#]*)?(?=[?#]|$)/, '/' + target), { waitUntil: 'networkidle' });
  }
  const row = page.getByRole('button', { name: DRAW_STAGE_ROW[name] });
  if (await row.count()) { await row.first().click(); await page.waitForFunction((el) => el.getAttribute('aria-pressed') === 'true', await row.first().elementHandle()); }
}

// Reopened 2026-11-20: the console previews (DeviceFrame) now scale their device with a ResizeObserver, so the
// frame right after a viewport change still carries the previous scale. Measuring overflow or running axe at that
// instant reports a width nobody ever sees. Wait for the layout to settle (three frames, running transitions
// finished) before measuring; the assertions themselves are unchanged.
// The finite animations and transitions on screen have finished. Bounded: an animation that is paused or replaced never settles its
// promise and page.evaluate has no timeout of its own, so without the bound one frame could hang a whole CI job. The caller's assertion
// still measures whatever is on screen afterwards.
async function settleAnimations(page, limit = 5000) {
  await page.evaluate((ms) => Promise.race([
    Promise.allSettled(document.getAnimations()
      .filter((animation) => animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime))
      .map((animation) => animation.finished)),
    new Promise((resolve) => setTimeout(resolve, ms)),
  ]).then(() => undefined), limit);
}
async function settleLayout(page) {
  await page.evaluate(() => new Promise((resolve) => {
    let frames = 0;
    const tick = () => (++frames >= 3 ? resolve() : requestAnimationFrame(tick));
    requestAnimationFrame(tick);
  }));
  await settleAnimations(page);
}

// Reopened 2026-11-20: 출입 관리의 데스크·부스 행은 상세 시트를 여는 버튼 하나만 가진다(행 안의 '편집' 버튼과 '부스' 탭이 사라짐).
// 편집은 상세 시트의 '<종류> 편집'에서 연다. kind는 '데스크' 또는 '부스'.
// Reopened 2026-11-24 (진행 중 데스크 보드): while the event is LIVE the setup steps are folded under the
// board; open that fold first. It is a no-op in every other stage, where the steps are always open.
async function openSetupFold(page) {
  const summary = page.locator('summary', { hasText: '설정 2단계' });
  if (await summary.count() && !(await summary.evaluate((node) => node.parentElement.open))) await summary.click();
}

async function openLocationEditor(page, kind, hasText) {
  await openSetupFold(page);
  await page.locator('li').filter({ hasText }).locator('button[class*="locationOpen"]').first().click();
  await page.getByRole('button', { name: `${kind} 편집`, exact: true }).click();
}

// 행사 페이지 편집 화면의 공지·일정·장소는 왼쪽 「편집할 페이지」 목록의 버튼이다(탭이 아님; 예전 「장소 안내」 탭은 「장소」).
// 고른 항목은 aria-selected가 아니라 aria-current="page"다.
// v1.2: 공지 · 일정 · 장소 are three pages (공지사항 · 타임테이블 · 행사장 정보) of the 행사 설정 group, not buttons of one index.
// The returned handle presses the sidebar link when it is on screen (an in-app move, so the draft guard still runs) and
// opens the address otherwise (phones keep the rail closed).
function contentTab(page, word) {
  const route = { 공지: '', 일정: '/program', '장소 안내': '/venue', 장소: '/venue' }[word] ?? '';
  const title = { 공지: '공지사항', 일정: '타임테이블', '장소 안내': '행사장 정보', 장소: '행사장 정보' }[word] ?? '공지사항';
  return {
    async click() {
      const link = page.locator('.desktop-side-nav').getByRole('link', { name: title, exact: true }).first();
      if (await link.isVisible().catch(() => false)) await link.click();
      else await page.goto(page.url().replace(/\/content(?:\/[^?#]*)?(?=[?#]|$)/, `/content${route}`), { waitUntil: 'networkidle' });
      await page.waitForURL((url) => url.pathname.endsWith(`/content${route}`));
      await page.locator('#content-panel').waitFor({ state: 'attached' });
    },
    async waitFor() { await page.locator('#content-panel').waitFor({ state: 'attached' }); },
  };
}
// ---- 공지사항 · 일정 · 행사장 정보 (행사 설정) ----
// 공지는 제목 → 내용 → 「어느 화면에 띄울까요?」 차례로 묻고, 내용까지 답하면 저장된다(아직 아무 데도 안 나온다).
// 일정과 행사장 정보는 줄을 누르면 그것 하나만 묻고 바로 저장한다(owner 2026-12-28).
async function openNotices(page, timeout = 15000) {
  await page.goto(`${eventAddress(page)}/content`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: pageTitle('content'), exact: true, level: 1 }).waitFor({ state: 'visible', timeout });
}
/** 공지사항 목록의 한 줄. */
function noticeRow(page, title) { return page.locator('li[data-row]').filter({ has: page.getByRole('heading', { name: title, exact: true }) }); }
/** 새 공지의 제목과 내용을 적고 화면을 고르는 창까지 간다. body가 함수면 글 쓰는 칸을 받아 직접 적는다. */
async function writeNotice(page, title, body, timeout = 15000) {
  await page.locator('[data-notice-write]').first().click({ timeout });
  await (await atStep(page, 'notice-title', timeout)).getByLabel('공지 제목', { exact: true }).fill(title);
  await pressStep(page, 'notice-title', '다음', timeout);
  const step = await atStep(page, 'notice-body', timeout);
  const editor = step.locator('#notice-body');
  await editor.waitFor({ state: 'visible', timeout });
  if (typeof body === 'function') await body(editor, step);
  else { await editor.click({ timeout }); await page.keyboard.type(body); }
  await pressStep(page, 'notice-body', '다음', timeout);
  return atStep(page, 'where', timeout);
}
/** 「어느 화면에 띄울까요?」에서 places만 고른다('main' 또는 TV id). 참가자 휴대폰에는 늘 함께 올라간다. 띄우기 버튼을 돌려준다. */
async function pickPlaces(page, places = [], timeout = 15000) {
  const where = await atStep(page, 'where', timeout);
  const choices = where.locator('button[data-choice]:not([data-choice="phones"])');
  for (let index = 0; index < await choices.count(); index += 1) {
    const choice = choices.nth(index);
    const key = (await choice.getAttribute('data-choice')).replace(/^screen:/, '');
    if (await choice.isEnabled() && (await choice.getAttribute('aria-pressed') === 'true') !== places.includes(key)) await choice.click({ timeout });
  }
  return where.getByRole('button', { name: /곳에 띄우기$/ });
}
/** 고른 화면에 띄우고 「공지가 나오고 있습니다」까지 확인하고 닫는다. */
async function showNotice(page, places = [], timeout = 15000) {
  await (await pickPlaces(page, places, timeout)).click({ timeout });
  await pressStep(page, 'on', '확인', timeout);
  await page.locator('[data-step-dialog]').waitFor({ state: 'detached', timeout });
}
/** 「바꿀 것을 누르세요」 창에서 줄 하나를 눌러 그 질문으로 간다. 줄의 이름은 작은 글자로 적힌 것이다. */
async function openLine(page, list, label, step, timeout = 15000) {
  await (await atStep(page, list, timeout)).locator('button').filter({ has: page.locator('small').getByText(label, { exact: true }) }).click({ timeout });
  return atStep(page, step, timeout);
}
/** 행사 설정의 한 줄(basics · schedule · venue …)을 연다. 이미 그 화면이면 다시 읽지 않는다. */
async function openPart(page, part, timeout = 15000) {
  if (!/\/settings(?:[?#]|$)/.test(page.url())) await page.goto(`${eventAddress(page)}/settings`, { waitUntil: 'networkidle' });
  await page.locator(`[data-row="${part}"]`).getByRole('button').click({ timeout });
  return atStep(page, part, timeout);
}
// 2026-12-16: 게시·게시 내리기가 성공하면 검토 창이 닫히고 「게시 완료」 알림창이 뜬다. 이전 감사의 「창이 사라짐」은
// 이제 「완료 알림이 뜨고 확인으로 닫히면 창이 하나도 없음」이다. optional은 응답 유실 복구처럼 같은 영수증을 되받는 길용이다.
async function settlePublished(page, { optional = false } = {}) {
  const popup = page.getByRole('dialog', { name: '게시 완료' });
  if (optional) await popup.waitFor({ timeout: 15000 }).catch(() => {});
  else await popup.waitFor();
  if (await popup.count()) await popup.getByRole('button', { name: '확인', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
}
// v1.2 menu: audits read row names, groups and routes from the menu module (the proposal's p21 sidebar) instead of spelling them.
// tests/web-console-menu-proposal.test.cjs is the one place that spells the proposal's words.
const consoleNav = require('../apps/web/app/console/console-navigation.ts');
/** 팀원 초대: 이름 → 이메일 → 역할 → 맡을 행사까지 답하고, 「초대하기」를 누르기 전의 요약 창을 돌려준다. event: 행사 id 또는 '' (나중에 정하기). */
async function inviteMember(page, { name, email, role = 'MANAGER', event = '' }) {
  await page.getByRole('button', { name: '팀원 초대', exact: true }).first().click();
  await (await atStep(page, 'name')).locator('#invite-name').fill(name);
  await pressStep(page, 'name', '다음');
  await (await atStep(page, 'email')).locator('#invite-email').fill(email);
  await pressStep(page, 'email', '다음');
  await (await atStep(page, 'role')).locator(`[data-choice="${role}"]`).click();
  const next = await waitForStep(page, ['event', 'review']);
  if (next === 'event') {
    if (event) await (await atStep(page, 'event')).locator(`[data-choice="${event}"]`).click();
    else await pressStep(page, 'event', '나중에 정하기');
  }
  return atStep(page, 'review');
}
/** 처리 결과 확인·활동 기록에 나오는 명령의 이름. 제품과 같은 표에서 읽는다. */
const commandName = (command) => require('../apps/web/lib/command-names.ts').COMMAND_NAMES[command];
/** The h1 of a page id (a tab page shows its row's title; since 2026-12-21 a tab label may differ from the title: 입장·퇴장 / 참가자 입장·퇴장). */
function menuTitle(pageId) { return consoleNav.CONSOLE_PAGES[consoleNav.railPageFor(pageId)].title; }
/** The title a page id carries on its own (a tab keeps its tab name): pageTitle('analysis') === '기간 분석'. */
function pageTitle(pageId) { return consoleNav.CONSOLE_PAGES[pageId].title; }
/** The seven menu groups as [{ id, label, items: [{ pageId, label }] }]. */
function menuGroups() { return consoleNav.EVENT_MENU_GROUPS.map((group) => ({ id: group.id, label: group.label, items: group.items.map((pageId) => ({ pageId, label: consoleNav.railLabel(pageId) })) })); }
/** The route of a page id for an event, e.g. menuPath('programsQuiz', id) === `/console/events/${id}/programs/quiz`. */
function menuPath(pageId, eventId) { return consoleNav.consolePageHref(pageId, eventId); }

/** 적던 창을 닫으려 할 때 묻는 창(LeaveConfirm)에 답한다. unsure: 보낸 요청이 저장됐는지 아직 모를 때의 물음. */
async function answerLeave(page, answer, { unsure = false, timeout = 15000 } = {}) {
  const ask = page.getByRole('alertdialog').filter({ hasText: unsure ? '확인하지 않고 닫을까요?' : '저장하지 않고 닫을까요?' });
  await ask.waitFor({ state: 'visible', timeout });
  await ask.getByRole('button', { name: answer, exact: true }).click({ timeout });
  await ask.waitFor({ state: 'detached', timeout });
}

module.exports = { answerLeave, openNotices, noticeRow, writeNotice, pickPlaces, showNotice, openLine, openPart, inviteMember, commandName, openStudioList, studioReview, topWindow, atStep, waitForStep, pressStep, closeStep, pickMenu, eventAddress, openEventHome, walkToEnd, reportBar, sentRow, menuTab, goMenuPage, settleAnimations, reportCreated, printedDeckText, openMenuPage, selectedRecipients, filterRecipients, openSendReview, setMessageTitle, setSimulate, confirmAction, menuTitle, pageTitle, menuGroups, menuPath, consoleNav, settlePublished, contentTab, settleConsoleLanding, selectSavedReport, startStageTransition, finishStageTransition, reportEditor, contentEditor, closeContentEditor, openGuideIntro, startReportCreate, campaignDrawer, closeCampaignDetail, openCampaignDetail, openEventClose, messageGoStep, confirmMessageSend, openSheetManage, openSheetMoreMenu, closeRecipientList, openLocationEditor, openSetupFold, settleLayout, openStudioPanel, selectDrawStage, openTemplatesPage, openProgram, pickPhoto, programSection, selectTask, openCreateSettings, openSettingsBasics, chooseRadio, messageStep, openMessagePanel, closeMessagePanel, openMessageMore, openMessagePreview, closeMessagePreview, openTemplatePicker, chooseScheduleDate, openRecipientList, waitForDialogExitFocus };
