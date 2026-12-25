'use strict';
const { roParticle } = require('../apps/web/lib/korean-particle.cjs');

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
  await row.first().waitFor({ state: 'attached' });
  if (!await row.first().isVisible()) await page.locator('summary').filter({ hasText: /^완료한 참여/ }).click();
  await row.first().click();
  await heading.waitFor();
  await section.waitFor();
  return section;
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
// 진행 단계 (owner 2026-12-14, AF6): 행사 설정의 「진행 단계」 탭은 없어졌고, 단계 전환은 개요 맨 위 「진행 단계」 카드
// (section#event-stage)에서 한다. 예전 주소(#settings-stage)는 개요의 #event-stage로 넘어간다. 이 헬퍼는 지금 보는 행사의
// 개요 #event-stage 로 가서(이미 거기면 그대로) 다음 단계 항목 패널이 열린 카드를 돌려준다 — 전환 버튼 「「X」로 바꾸기」와
// 막힌 이유 안내(role=note)가 그 패널 안에 있다. 이름은 예전 호출처를 그대로 두려고 openStageFold 로 남긴다.
async function openStageFold(page, timeout = 15000) {
  const match = /^(https?:\/\/[^/]+\/console\/events\/[^/?#]+)/.exec(page.url());
  if (!match) throw new Error(`openStageFold needs a console event page, got ${page.url()}`);
  const target = new URL(`${match[1]}#event-stage`);
  const here = new URL(page.url());
  if (here.pathname !== target.pathname || here.hash !== '#event-stage') await page.goto(target.href, { waitUntil: 'networkidle' });
  const card = page.locator('section#event-stage');
  await card.waitFor({ state: 'visible', timeout });
  const panel = card.locator('[role="region"][aria-label$=" 단계"]');
  // The hash opens the next stage on arrival, one render later; a press on an already open step would close it.
  if (!await panel.first().waitFor({ state: 'visible', timeout: Math.min(timeout, 4000) }).then(() => true, () => false)) {
    // A plain visit leaves the bar closed.
    await card.locator('li[data-state="next"] button').first().click({ timeout });
  }
  await panel.first().waitFor({ state: 'visible', timeout });
  return card;
}
// 결과 분석 (보고서 화면): 저장된 보고서를 열어 둔 동안 「최근 결과 집계 확인」 접힘 안에 있다(보고서가 없거나 만드는 중이면 열려 있다).
// 이미 보이면 그대로 두고, 접혀 있으면 그 접힘을 펼친 뒤 분석 영역을 돌려준다.
async function openReportAnalysis(page, timeout = 15000) {
  const analysis = page.locator('[data-workspace-section="reports-analysis"]');
  await analysis.waitFor({ state: 'attached', timeout });
  const summary = page.locator('summary').filter({ hasText: '최근 결과 집계 확인' });
  // On a phone, with a report open, the live analysis sits on the 「보고서 설정」 pane of the 보고서 작업 화면 switch.
  if (!await analysis.isVisible() && !await summary.isVisible()) {
    const settingsPane = page.getByRole('group', { name: '보고서 작업 화면' }).getByRole('button', { name: '보고서 설정', exact: true });
    if (await settingsPane.isVisible()) await settingsPane.click({ timeout });
  }
  if (!await analysis.isVisible()) await summary.click({ timeout });
  await analysis.waitFor({ state: 'visible', timeout });
  return analysis;
}
// 개요 「진행 단계」 카드에서 다음 단계 전환을 시작한다: 「「X」로 바꾸기」를 눌러 2단계 확인(「전환 · X 단계로」)을 띄운다.
// 확인 버튼을 누르는 쪽은 finishStageTransition 이다(그 사이에 스크린샷·요청 가로채기를 끼울 수 있게 둘로 나눴다).
async function startStageTransition(page, stageLabel, timeout = 15000) {
  const card = await openStageFold(page, timeout);
  await card.getByRole('button', { name: `「${stageLabel}」${roParticle(stageLabel)} 바꾸기`, exact: true }).click({ timeout });
  // The confirmation is a popup in the middle of the screen (owner 2026-12-22), not a second step inside the card.
  const confirm = page.getByRole('alertdialog').getByRole('button', { name: `전환 · ${stageLabel} 단계로`, exact: true });
  await confirm.waitFor({ state: 'visible', timeout });
  return { card, confirm };
}
// 확인을 누르고, 카드가 새 단계(「지금 · X」)로 다시 그려질 때까지 기다린다. 전환 성공은 응답이 아니라 서버 상태로 증명된다
// (개요는 전환 뒤 다시 읽으므로, 호출한 감사가 DB·API의 stage 도 따로 확인한다).
async function finishStageTransition(card, confirm, stageLabel, timeout = 15000) {
  await confirm.click({ timeout });
  await card.getByText(`지금 · ${stageLabel}`, { exact: true }).waitFor({ state: 'visible', timeout });
}
// 저장된 보고서 고르기: 보고서 탭은 「보고서 이력 · N개」 안에 있다(2026-12-25부터 펼친 채로 시작). 접어 두었으면 펼치고 탭을 눌러 보고서 문서를 연다.
// 2026-12-25: 이력은 편집기 아래(「보고서 설정」 칸)로 옮겨 갔다. 휴대폰에서 보고서가 열려 있으면 그 칸을 먼저 고르고, 고른 뒤에는 「슬라이드」로 돌아온다.
async function showReportHistory(page, history, timeout) {
  await history.waitFor({ state: 'attached', timeout });
  if (await history.locator(':scope > summary').isVisible()) return false;
  const pane = page.getByRole('group', { name: '보고서 작업 화면' }).getByRole('button', { name: '보고서 설정', exact: true });
  const switched = await pane.isVisible();
  if (switched) await pane.click({ timeout });
  await history.waitFor({ state: 'visible', timeout });
  return switched;
}
function reportHistory(page) {
  return page.locator('details').filter({ has: page.locator(':scope > summary', { hasText: /^보고서 이력/ }) }).first();
}
async function selectSavedReport(page, name, timeout = 15000) {
  const tab = page.getByRole('tab', { name });
  // A closed <details> is not in the accessibility tree, so the tab cannot be waited for until the fold is open.
  const history = reportHistory(page);
  const switched = await showReportHistory(page, history, timeout);
  if (!await history.evaluate((element) => element.open)) await history.locator(':scope > summary').click({ timeout });
  await tab.first().click({ timeout });
  if (switched) await page.getByRole('group', { name: '보고서 작업 화면' }).getByRole('button', { name: '슬라이드', exact: true }).click({ timeout });
}
// 보고서 만들기 대화상자를 연다. 저장된 보고서가 없거나 자료를 읽을 수 없으면 목록 머리의 「보고서 만들기」가 보이고,
// 저장된 보고서가 있으면 그 줄이 숨겨지므로 「보고서 이력」 접힘의 「보고서 추가」로 연다.
async function startReportCreate(page, timeout = 15000) {
  const direct = page.getByRole('button', { name: '보고서 만들기', exact: true }).first();
  if (await direct.isVisible()) { await direct.click({ timeout }); return; }
  const history = reportHistory(page);
  const add = page.getByRole('button', { name: '보고서 추가', exact: true });
  if (!await add.isVisible()) {
    await showReportHistory(page, history, timeout);
    if (!await history.evaluate((element) => element.open)) await history.locator(':scope > summary').click({ timeout });
  }
  await add.click({ timeout });
}
// 행사 마감 구역으로 간다. 보고서 화면에서 「행사 마감」 탭은 선택됐을 때만 그려지고, 보고서 칸에서는 제목 옆 「행사 마감 확인」
// (종료 뒤에는 「행사 보관 확인」) 링크가 그리로 보낸다.
async function openEventClose(page, timeout = 15000) {
  const tab = page.getByRole('tab', { name: '행사 마감', exact: true });
  if (await tab.count()) await tab.click({ timeout });
  else await page.getByRole('link', { name: /^행사 (마감|보관) 확인$/ }).click({ timeout });
  await page.locator('#event-close').waitFor({ state: 'visible', timeout });
}
// 행사 안내(/event/<slug>)의 「행사 소개」는 접혀 있다(AD1). 닫혀 있으면 펼쳐서 소개 글이 보이게 한다.
async function openGuideIntro(page, timeout = 15000) {
  const fold = page.locator('details').filter({ has: page.locator(':scope > summary', { hasText: /^행사 소개$/ }) }).first();
  await fold.waitFor({ state: 'attached', timeout });
  if (!await fold.evaluate((element) => element.open)) await fold.locator(':scope > summary').click({ timeout });
  return fold;
}
// 발송 기록 상세 (메시지 화면): 행의 「자세히」(실패한 줄은 「이유 보기」)를 누르면 「메시지 자세히」 팝업이 열린다. 한 번에 하나만 열리고 뒤 화면을 막으므로
// 다른 행을 열기 전에 닫아야 한다. 행에는 대표 상태 알약 하나만 있고, 발송 실행·예약 취소·내용·대상 불러오기 같은 동작과
// 막힘 사유·수신자별 상태는 모두 이 서랍 안에 있다.
function campaignDrawer(page) { return page.getByRole('dialog', { name: '메시지 자세히', exact: true }); }
async function closeCampaignDetail(page, timeout = 15000) {
  const drawer = campaignDrawer(page);
  if (!await drawer.count()) return;
  // 2026-12-23: the popup has a header 닫기 and a footer 닫기; either closes it.
  await drawer.getByRole('button', { name: '닫기', exact: true }).last().click({ timeout });
  await drawer.waitFor({ state: 'hidden', timeout });
}
async function openCampaignDetail(page, title, timeout = 15000) {
  await closeCampaignDetail(page, timeout);
  const row = page.locator('[data-history-row]').filter({ hasText: title }).first();
  await row.getByRole('button', { name: /(자세히|이유 보기)$/ }).click({ timeout });
  const drawer = campaignDrawer(page);
  await drawer.getByRole('heading', { name: title, exact: true }).waitFor({ state: 'visible', timeout });
  return drawer;
}
// 콘솔 첫 진입 (AF1, owner 2026-12-14): 진행 중인 행사가 딱 하나면 탭에서 처음 /console 에 들어올 때 그 행사의 개요로 바로 열리고,
// 그 표시는 탭(sessionStorage)에 남아 다음부터는 목록(#console-event-directory)이 보인다. 이 헬퍼는 그 첫 진입을 실제로 한 번 거친다:
// /console 로 가서 개요(#event-metrics-heading 이나 진행 단계 카드) 또는 목록 중 먼저 나타나는 쪽을 기다리고 어느 쪽인지 돌려준다.
// 호출 뒤 /console 에 다시 가면 목록이 보인다.
async function settleConsoleLanding(page, baseUrl, timeout = 20000) {
  await page.goto(`${baseUrl}/console`, { waitUntil: 'networkidle', timeout });
  const directory = page.locator('#console-event-directory');
  const overview = page.locator('section#event-stage');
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
// 보고서 편집기: 새 보고서는 가운데 팝업(2026-12-23), 이미 있는 보고서는 오른쪽 칸(aside)이다. 있는 보고서의 제목 입력(#report-title)은
// 2026-12-25 보고서 줄로 옮겨 갔고(form 속성으로 같은 폼), 편집기에는 폼(#report-edit-form)이 남는다.
function reportEditor(page) {
  return page.locator('aside, [role="dialog"]').filter({ has: page.locator('#report-title, #report-edit-form') });
}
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
// A created report's draft editor opens in the same place at once, so "the editor is gone" is only a passing moment:
// the lasting result is the edit form of the new report.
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
// 왼쪽 메뉴의 묶음(문자·알림톡 …)은 여닫는 줄이다. 닫혀 있으면 펼치고, 그 안의 화면 링크를 돌려준다.
async function openMenuPage(page, pageId) {
  const group = consoleNav.EVENT_MENU_GROUPS.find((item) => item.items.includes(pageId));
  const toggle = page.locator(`[data-section-toggle="${group.id}"]:visible`).first();
  await toggle.waitFor();
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  const link = page.locator(`[data-section-page="${pageId}"]:visible`).first();
  await link.waitFor();
  return link;
}
// 참가자 상세 시트의 작업은 모두 보이는 버튼이다(owner 2026-12-22: 메뉴·접힘 없음). 예전 이름의 두 함수는 그 구역이 그려졌는지만 기다린다.
async function openSheetMoreMenu(scope) {
  await openSheetManage(scope);
  return true;
}

async function openSheetManage(scope) {
  await scope.getByRole('heading', { name: '추가 관리', exact: true }).first().waitFor();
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
// 페이지 꾸미기 has two tabs (시안 06): 「페이지 구성」 (?view=compose, 홈에 표시할 내용) and 「화면 디자인」 (?view=design), whose rows open one
// panel each. A field's id only exists once its panel is open. Moves to 「화면 디자인」 in the app (drafts stay), then opens the panel.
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
  }
  if (new URL(page.url()).searchParams.get('view') !== 'design') {
    await page.getByRole('navigation', { name: '행사 안내 페이지 화면' }).getByRole('link', { name: '화면 디자인', exact: true }).click();
    await page.waitForURL((url) => url.searchParams.get('view') === 'design');
  }
  const back = page.locator('#theme-edit').getByRole('button', { name: '설정', exact: true });
  await page.locator('#theme-edit').getByRole('button', { name: row }).or(back).first().waitFor();
  if (await back.isVisible()) await back.click();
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
/** The h1 of a page id (a tab page shows its row's title; since 2026-12-21 a tab label may differ from the title: 입장·퇴장 / 참가자 입장·퇴장). */
function menuTitle(pageId) { return consoleNav.CONSOLE_PAGES[consoleNav.railPageFor(pageId)].title; }
/** The title a page id carries on its own (a tab keeps its tab name): pageTitle('analysis') === '기간 분석'. */
function pageTitle(pageId) { return consoleNav.CONSOLE_PAGES[pageId].title; }
/** The seven menu groups as [{ id, label, items: [{ pageId, label }] }]. */
function menuGroups() { return consoleNav.EVENT_MENU_GROUPS.map((group) => ({ id: group.id, label: group.label, items: group.items.map((pageId) => ({ pageId, label: consoleNav.railLabel(pageId) })) })); }
/** The route of a page id for an event, e.g. menuPath('programsQuiz', id) === `/console/events/${id}/programs/quiz`. */
function menuPath(pageId, eventId) { return consoleNav.consolePageHref(pageId, eventId); }

module.exports = { settleAnimations, reportCreated, printedDeckText, openMenuPage, selectedRecipients, filterRecipients, openSendReview, setMessageTitle, setSimulate, confirmAction, menuTitle, pageTitle, menuGroups, menuPath, consoleNav, settlePublished, contentTab, settleConsoleLanding, selectSavedReport, startStageTransition, finishStageTransition, openReportAnalysis, reportEditor, contentEditor, closeContentEditor, openGuideIntro, startReportCreate, campaignDrawer, closeCampaignDetail, openCampaignDetail, openEventClose, openSettingsFeatures, messageGoStep, confirmMessageSend, openStageFold, openSheetManage, openSheetMoreMenu, closeRecipientList, closeSettingsBasics, openLocationEditor, openSetupFold, settleLayout, openStudioPanel, selectDrawStage, openTemplatesPage, openProgram, programSection, selectTask, openCreateSettings, openSettingsBasics, chooseRadio, messageStep, openMessagePanel, closeMessagePanel, openMessageMore, openMessagePreview, closeMessagePreview, openTemplatePicker, chooseScheduleDate, openRecipientList, waitForDialogExitFocus };
