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
  const section = page.locator(':is(section,[role=region])[aria-labelledby^="engage-"]').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await revealProgram(page, section);
  await section.waitFor();
  const details = section.locator(':scope > details');
  if (!await details.evaluate(el => el.open)) await details.locator(':scope > summary').click();
  return section;
}

async function selectTask(page, name) {
  const tab = page.getByRole('tab', { name, exact: true });
  await tab.click();
  await page.waitForFunction(id => document.getElementById(id)?.getAttribute('aria-selected') === 'true', await tab.getAttribute('id'));
}
async function openCreateSettings(page) {
  const details = page.locator('details[data-create-settings]');
  await details.waitFor({ state: 'visible' });
  if (!await details.evaluate(element => element.open)) await details.locator(':scope > summary').click();
}
// Settings basics editing lives in a drawer: open it before touching the
// basics form. Idempotent when the drawer is already open.
async function openSettingsBasics(page, timeout = 15000) {
  // Reopened 2026-12-02 (V3.3 V35): the 수정 button sits on the 「기본 정보」 tab of 행사 설정.
  if (!await page.locator('#set-name:visible').count()) {
    await page.getByRole('tab', { name: /^기본 정보/ }).click({ timeout });
    await page.getByRole('button', { name: '수정', exact: true }).click();
  }
  await page.locator('#set-name').waitFor({ state: 'visible', timeout });
}
// Reopened 2026-12-02 (V3.3 V35): the 사용 기능 section is the 「운영 기능」 tab of 행사 설정; choosing it also opens the fold.
async function openSettingsFeatures(page, timeout = 15000) {
  await page.getByRole('tab', { name: /^운영 기능/ }).click({ timeout });
  await page.locator('#settings-features').waitFor({ state: 'visible', timeout });
}
// Reopened 2026-11-20: 기본 정보 드로어는 뒤쪽 화면을 막는 모달이다. 작성 중인 값은 닫아도 남고('저장 안 됨'), 같은 드로어를 다시 열어 저장한다.
// 뒤쪽 구역(참가 접수·사용 기능)을 조작하려면 먼저 닫아야 한다.
async function closeSettingsBasics(page, timeout = 15000) {
  await page.getByRole('dialog', { name: '기본 정보', exact: true }).getByRole('button', { name: '닫기', exact: true }).click();
  await page.locator('#set-name').waitFor({ state: 'hidden', timeout });
}
// Reopened 2026-12-01: the 행사 단계 block of 행사 설정 is one folded line after the features. A hash (#settings-stage) or a
// closeStep return opens it on arrival; this opens it after a plain navigation or reload (same DOM the summary toggles).
async function openStageFold(page, timeout = 15000) {
  // Reopened 2026-12-02 (V3.3 V35): the stage line sits behind the 「진행 단계」 tab; choosing it also opens the fold.
  await page.getByRole('tab', { name: '진행 단계', exact: true }).click({ timeout });
  const fold = page.locator('details[data-settings-collapse="stage"]');
  await fold.waitFor({ state: 'attached', timeout });
  if (!await fold.evaluate((el) => el.open)) await fold.locator(':scope > summary').click();
  await page.locator('#panel-settings-stage').waitFor({ state: 'visible', timeout });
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
// The recipient list is inline in step 1 now; kept so older journeys keep their shape.
async function closeRecipientList() {}
// Shows one step (idempotent): clicks its step tab (enabled once the earlier step is filled) and waits for the step's own heading.
async function messageGoStep(page, step) {
  const tab = page.locator(`#campaign-step-${step}`);
  const composer = page.locator('[data-mode="compose"]');
  const section = page.locator(step === 1 ? '#campaign-recipients' : step === 2 ? '#campaign-how-panel' : '#campaign-submit');
  await page.waitForFunction((step) => {
    const current = document.querySelector('[data-mode="compose"]');
    const legacy = document.getElementById(`campaign-step-${step}`);
    return Boolean(current?.getClientRects().length || legacy?.getClientRects().length);
  }, step);
  if (await composer.isVisible()) {
    await section.waitFor({ state: 'visible' });
    await section.scrollIntoViewIfNeeded();
    return;
  }
  await tab.waitFor({ state: 'visible' });
  if ((await tab.getAttribute('aria-current')) !== 'step') {
    // A step tab is disabled while an earlier step is empty; wait for it to enable instead of failing on a stale render.
    await page.waitForFunction((id) => !document.getElementById(id)?.disabled, `campaign-step-${step}`);
    await tab.click();
  }
  await page.locator(`#campaign-step-${step}[aria-current="step"]`).waitFor();
  await page.locator('#campaign-step-heading').waitFor({ state: 'visible' });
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
// The final confirm of step 3: tick 「… 확인했습니다」, then press the final button (named by its confirmLabel: 발송 요청 / 예약 등록 / 모의 발송 기록).
async function confirmMessageSend(page, name) {
  const group = page.getByRole('group', { name: '실행 확인', exact: true });
  await group.waitFor();
  const ack = group.getByRole('checkbox');
  if (!(await ack.isChecked())) await ack.check();
  const button = group.getByRole('button', { name, exact: true });
  await button.click();
}
// 참가자 상세 시트의 「더 보기」 메뉴 (SheetMoreMenu): 확인 후 퇴장 기록·신청 취소 기록 확인·이 정보로 새 참가자 등록은
// 이 메뉴의 role="menuitem" 이다. scope 는 시트(dialog) locator. 이미 열려 있으면(aria-expanded) 다시 누르지 않는다.
// optional 이면 트리거가 없을 때(항목이 하나도 없는 시트) 기다리지 않고 false 를 돌려준다.
async function openSheetMoreMenu(scope, { optional = false } = {}) {
  await openSheetManage(scope);
  const trigger = scope.getByRole('button', { name: '더 보기', exact: true });
  if (optional) { if (!(await trigger.count())) return false; } else await trigger.waitFor();
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
  await scope.getByRole('menu').waitFor();
  return true;
}

// 참가자 상세 드로어의 「추가 관리」 (V3.3 U4, 접힌 구역): 티켓 재발급·상태 변경·동의 기록·개인정보 삭제·더 보기가 이 안에 있다.
// scope 는 시트(dialog) 또는 page locator. 이미 열려 있으면(처리할 일이 있어 처음부터 펼쳐진 경우 포함) 다시 누르지 않는다.
async function openSheetManage(scope) {
  const summary = scope.locator('summary:has-text("추가 관리")').first();
  await summary.waitFor();
  if (!(await summary.evaluate((element) => element.parentElement.open))) await summary.click();
}

// 더 보기 (저장한 템플릿 · 사진 · 기록 제목): idempotent open.
// Reopened 2026-11-25: there is no 더 보기 fold any more; this opens the record-name field ("바꾸기").
async function openMessageMore(page) {
  await messageGoStep(page, 2);
  const toggle = page.locator('#campaign-title-edit');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await page.locator('#campaign-title').waitFor({ state: 'visible' });
}
// The recipient preview sits beside the writing on desktop and under the fields on phones (step 2) and in step 3; there is no sheet any
// more. Shows step 2 (idempotent) and waits for the bubble.
async function openMessagePreview(page) {
  await messageGoStep(page, 2);
  await page.locator('#message-draft-preview').waitFor({ state: 'visible' });
}
async function closeMessagePreview() {}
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
// The recipient list is inline in step 1 (no dialog): show step 1 and wait for its filter.
// W14: the checkbox list folds behind the "명단에서 직접 선택" disclosure; open it first when collapsed.
// The disclosure streams in after the shell, so wait for it before deciding: a too-early check
// silently skips the open and the fieldset below stays hidden.
async function openRecipientList(page) {
  await page.waitForFunction(() => Boolean(document.querySelector('[data-mode="compose"]')?.getClientRects().length), null, { timeout: 15000 });
  const disclosure = page.locator('details', { has: page.locator('summary', { hasText: '명단에서 직접 선택' }) }).first();
  await disclosure.waitFor({ state: 'attached', timeout: 15000 });
  if (!await disclosure.evaluate((el) => el.open)) {
    await disclosure.locator(':scope > summary').click();
  }
  await messageGoStep(page, 1);
  await page.locator('#recipient-status-filter').waitFor({ state: 'visible' });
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
// The page studio keeps its fields behind four rows; a field's id only exists
// once its panel is open. Opens the panel from the list (or from another panel
// via the "설정" crumb) and waits for its heading.
const STUDIO_PANEL = {
  banner: { row: /^배너/u, title: '배너' },
  text: { row: /^제목과 문구/u, title: '제목과 문구' },
  menus: { row: /^홈 메뉴/u, title: '홈 메뉴' },
  exposure: { row: /^소개와 공개 범위/u, title: '소개와 공개 범위' },
};
async function openStudioPanel(page, key) {
  const { row, title } = STUDIO_PANEL[key];
  const heading = page.locator('#theme-panel-title');
  if (await heading.isVisible().catch(() => false)) {
    if ((await heading.innerText()).trim() === title) return;
    await page.locator('#theme-edit').getByRole('button', { name: '설정', exact: true }).click();
  }
  await page.locator('#theme-edit').getByRole('button', { name: row }).click();
  await page.locator('#theme-panel-title', { hasText: title }).waitFor();
}

// Draws is master-detail: the stage list ("무대 선택") rows replaced the old 순위 투표 / 럭키번호 /
// 모바일 룰렛 tabs. Pressing a row selects it; its detail card holds the same settings.
const DRAW_STAGE_ROW = { '순위 투표': /^순위 투표/, '럭키번호': /^럭키번호 사전 배정/, '모바일 룰렛': /^모바일 룰렛/ };
async function selectDrawStage(page, name) {
  const row = page.getByRole('button', { name: DRAW_STAGE_ROW[name] });
  await row.click();
  await page.waitForFunction((el) => el.getAttribute('aria-pressed') === 'true', await row.elementHandle());
}

// Reopened 2026-11-20: the console previews (DeviceFrame) now scale their device with a ResizeObserver, so the
// frame right after a viewport change still carries the previous scale. Measuring overflow or running axe at that
// instant reports a width nobody ever sees. Wait for the layout to settle (three frames, running transitions
// finished) before measuring; the assertions themselves are unchanged.
async function settleLayout(page) {
  await page.evaluate(() => new Promise((resolve) => {
    let frames = 0;
    const tick = () => (++frames >= 3 ? resolve() : requestAnimationFrame(tick));
    requestAnimationFrame(tick);
  }));
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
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

module.exports = { openSettingsFeatures, messageGoStep, confirmMessageSend, openStageFold, openSheetManage, openSheetMoreMenu, closeRecipientList, closeSettingsBasics, openLocationEditor, openSetupFold, settleLayout, openStudioPanel, selectDrawStage, openProgram, programSection, selectTask, openCreateSettings, openSettingsBasics, chooseRadio, messageStep, openMessagePanel, closeMessagePanel, openMessageMore, openMessagePreview, closeMessagePreview, openTemplatePicker, chooseScheduleDate, openRecipientList, waitForDialogExitFocus };
