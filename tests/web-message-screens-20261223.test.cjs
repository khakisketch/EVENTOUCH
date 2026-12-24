'use strict';

// 2026-12-23 owner 시안: 문자·알림톡은 세 줄(보내기 · 보낸 내역 · 템플릿·자동 안내)이고, 고르기·확인·자세히·만들기는 모두 가운데 팝업이다.
// 규칙(언제 누를 수 있나, 무엇을 말하나)은 실제 함수를 돌려 확인하고, 화면 배치는 소스로 확인한다. 렌더 확인은 별도다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('../apps/web/node_modules/typescript');
const { MESSAGES_DIR, readMessageStyles } = require('./helpers/message-sources.cjs');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(MESSAGES_DIR, file), 'utf8').replace(/\r\n/gu, '\n');
const WS = read('MessagingWorkspace.tsx');
const DETAIL = read('list/CampaignDetailDrawer.tsx');
const LIST = read('templates/TemplateLibraryList.tsx');
const AUTO = read('AutoNotifyPanel.tsx');
const CSS = readMessageStyles().replace(/\r\n/gu, '\n');

const loaded = new Map();
function load(file) {
  if (loaded.has(file)) return loaded.get(file).exports;
  const module = { exports: {} };
  loaded.set(file, module);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const real = Module.createRequire(path.join(ROOT, 'apps/web/package.json'));
  const local = (name) => {
    if (/\.css$/u.test(name)) return {};
    if (!name.startsWith('.')) return real(name);
    const base = path.resolve(path.dirname(file), name);
    return load([base, `${base}.ts`, `${base}.tsx`].find((item) => fs.existsSync(item) && fs.statSync(item).isFile()));
  };
  new Function('require', 'module', 'exports', code)(local, module, module.exports);
  return module.exports;
}
const shared = (name) => load(path.join(MESSAGES_DIR, 'shared', name));

test('지금 보내기 and 예약 취소 follow one rule for the row and the detail popup', () => {
  const { campaignActions } = shared('campaign-actions.ts');
  const NOW = Date.parse('2026-12-23T12:00:00+09:00');
  const past = { status: 'SCHEDULED', scheduled: '2026-12-23T11:00:00+09:00' };
  const future = { status: 'SCHEDULED', scheduled: '2026-12-24T11:00:00+09:00' };
  const input = { nowMs: NOW, blocked: undefined, busy: false, messagesLocked: false, otherHistoryReceipt: false, retryAmbiguous: false, syncAmbiguous: false, cancelAmbiguous: false };
  assert.equal(campaignActions(past, input).canExecute, true);
  assert.equal(campaignActions(future, input).canExecute, false, 'a reservation cannot go out before its time');
  assert.equal(campaignActions(future, input).canCancel, true);
  for (const status of ['SENT', 'ACCEPTED', 'SENDING', 'CANCELLED', 'SIMULATED', 'FAILED']) assert.equal(campaignActions({ ...past, status }, input).canCancel, false, `${status} cannot be cancelled`);
  for (const lock of ['busy', 'messagesLocked', 'otherHistoryReceipt']) {
    const locked = campaignActions(past, { ...input, [lock]: true });
    assert.deepEqual([locked.executeDisabled, locked.cancelDisabled], [true, true], lock);
  }
  // 결과를 모르는 요청이 있으면 다른 일로 덮지 않는다.
  assert.equal(campaignActions(past, { ...input, cancelAmbiguous: true }).executeDisabled, true);
  assert.equal(campaignActions(past, { ...input, retryAmbiguous: true }).cancelDisabled, true);
  assert.equal(campaignActions(past, { ...input, blocked: { reason: 'AUDIT_UNAVAILABLE' } }).cancelDisabled, true);
  assert.equal(campaignActions(past, { ...input, blocked: { reason: 'OTHER' } }).executeDisabled, true);
  for (const [file, source] of [['row', WS], ['detail', DETAIL]]) assert.match(source, /campaignActions\(campaign, \{/u, `${file} asks the shared rule`);
});

test('the confirm popup says only what its table does not, and never hides that a send is final', () => {
  const { campaignCreateSummary } = shared('message-summary.tsx');
  const base = { channel: 'SMS', scheduled: false, simulate: false, isMms: false, riskLine: '', scheduleStatus: '상태.', scheduleMode: 'MANUAL', smsFallback: false, connected: true, serverCanAuto: true, followsEventDate: false };
  assert.equal(campaignCreateSummary(base), '보낸 뒤에는 취소할 수 없습니다.');
  assert.equal(campaignCreateSummary({ ...base, simulate: true }), '참가자에게는 가지 않고 「보낸 내역」에 연습으로 남습니다.');
  assert.match(campaignCreateSummary({ ...base, isMms: true }), /별도 요금/u);
  assert.match(campaignCreateSummary({ ...base, riskLine: '승인 대기가 2명 들어 있습니다.' }), /^승인 대기가 2명/u);
  const manual = campaignCreateSummary({ ...base, scheduled: true, connected: false, followsEventDate: true });
  assert.match(manual, /「지금 보내기」를 눌러야 나갑니다/u);
  assert.match(manual, /그 전에 발송 연결을 해 두세요/u);
  assert.match(manual, /옮긴 시각이 이미 지났으면 예약이 취소됩니다/u);
  assert.match(campaignCreateSummary({ ...base, scheduled: true, scheduleMode: 'AUTO' }), /자동으로 나갑니다/u);
  assert.match(campaignCreateSummary({ ...base, scheduled: true, scheduleMode: 'AUTO', serverCanAuto: false }), /켜지기 전에는 나가지 않습니다/u, 'never promises an automatic send the server cannot make');
  assert.doesNotMatch(campaignCreateSummary({ ...base, channel: 'ALIMTALK', smsFallback: true, simulate: true }), /문자로/u);
});

test('the picker filters, the example name and the three template variables work', () => {
  const model = shared('message-model.ts');
  const person = (status, notEntered, entered) => ({ status, notEntered, entered });
  assert.equal(model.matchesRecipientFilter(person('APPROVED', true, false), 'NOT_ENTERED'), true);
  assert.equal(model.matchesRecipientFilter(person('PENDING', true, false), 'NOT_ENTERED'), false, '승인 전인 사람은 「아직 입장 안 함」이 아니다');
  assert.equal(model.matchesRecipientFilter(person('APPROVED', false, true), 'ENTERED'), true);
  assert.equal(model.matchesRecipientFilter(person('WAITLIST', false, false), 'ALL'), true);
  assert.equal(model.previewMessageExample('{{이름}}님 {{장소}}', '행사', '2026-12-23', '김하나', { 장소: 'A홀' }), '김하나님 A홀');
  const { messageContentIssue } = load(path.join(ROOT, 'apps/web/lib/message-composition.ts'));
  const body = '{{이름}}님, {{프로그램이름}}이 {{시간}}에 {{장소}}에서 시작합니다.';
  const issue = messageContentIssue({ ...model.EMPTY_CAMPAIGN, channel: 'SMS', body, variables: { 프로그램이름: '기조연설', 시간: '14:00', 장소: 'A홀' } }, undefined);
  assert.ok(!issue, `a filled template is not blocked: ${JSON.stringify(issue)}`);
  assert.ok(messageContentIssue({ ...model.EMPTY_CAMPAIGN, channel: 'SMS', body: '{{없는말}}' }, undefined), 'an unknown variable is still refused');
  assert.equal(shared('clock-label.ts').clockLabel('18:00'), '오후 6:00');
  assert.equal(shared('clock-label.ts').clockLabel('00:05'), '오전 12:05');
});

test('보내기 is one screen: 방법 · 받는 사람 · 내용 · 보낼 때, then one orange button', () => {
  const start = WS.indexOf('function renderComposeSections()');
  const page = WS.slice(start, WS.indexOf('function confirmSend()'));
  const at = ['>방법<', '>받는 사람<', '>내용<', '>보낼 때<', 'id="campaign-submit"'].map((part) => page.indexOf(part));
  assert.ok(at.every((value) => value > 0), at.join());
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'in this order');
  for (const id of ['recipient-pick-open', 'campaign-template', 'campaign-body', 'campaign-schedule-choice', 'campaign-event-offset', 'campaign-scheduled']) assert.ok(page.includes(`"${id}"`), id);
  assert.match(page, /className=\{look\.stepFooter\}/u);
  assert.match(CSS, /\.stepFooter \{ position: sticky; bottom: 0;[^}]*env\(safe-area-inset-bottom/u);
  assert.match(page, /title="명단에서 고르기"[\s\S]*?onClose=\{cancelRecipientPicker\}/u, 'closing the picker restores the earlier choice');
  assert.match(WS, /function cancelRecipientPicker\(\) \{\s*if \(!recipientPicker\) return;\s*setSelectedIds\(recipientPicker\.ids\);/u);
});

test('pressing a chosen audience again lets it go (owner 2026-12-23)', () => {
  const pick = WS.slice(WS.indexOf('function selectAudience('), WS.indexOf('function applyPurpose('));
  assert.match(pick, /const ids = active \? \[\] : audienceIds\(preset\);/u);
  assert.match(pick, /setSelectedIds\(ids\); setChosenPreset\(active \? null : preset\);/u);
  assert.match(WS, /onClick=\{\(\) => selectAudience\(preset\.key, preset\.active\)\}/u);
});

test('nothing is sent without the confirm popup, and a refused send leaves no empty popup', () => {
  assert.match(WS, /function confirmSend\(\) \{\s*if \(!sendPending \|\| !reviewIsCurrent \|\| compositionPending\) return;/u);
  assert.match(WS, /id="campaign-final"[^>]*disabled=\{!reviewIsCurrent \|\| busyAction !== null \|\| compositionPending\}/u);
  assert.match(WS, /if \(composeDialogOpen && !sendPending && !uncertainCreate && busyAction === null\) setComposeDialogOpen\(false\);/u);
  assert.match(WS, /if \(!requestCampaignCreate\(undefined, next\)\) setComposeDialogOpen\(false\);/u, 'a change inside the popup is reviewed again at once');
  // 발송 연결이 없으면 지금 보내기는 연습 기록으로만 준비된다. 서버로 가는 문은 따로 한 번 더 막는다.
  assert.match(WS, /const simulateForced = state\.integrations\.connected !== true && !scheduledDraft && !scheduleBadInput;/u);
  assert.match(WS, /simulateForced && !campaignDraft\.simulate \? \{ \.\.\.campaignDraft, simulate: true, scheduleMode: "MANUAL" as const \}/u);
  assert.equal((WS.match(/immediateRealSendBlocked\(/gu) ?? []).length, 2, 'the staging and the final press both refuse an unconnected real send');
});

test('보낸 내역 keeps its buttons on the row and every popup is centred', () => {
  const row = WS.slice(WS.indexOf('data-history-row'), WS.indexOf('{detailCampaignId && state.kind === "ready" ? <CampaignDetailDrawer'));
  for (const label of ['지금 보내기', '예약 취소', '자세히']) assert.ok(row.includes(label), label);
  for (const mark of ['접수 확인 필요', '결과 확인 필요', '이전 작업 확인 필요', '전달 근거 미확인']) assert.ok(row.includes(mark), `${mark} stays on the row`);
  assert.match(WS, /fromRow/u);
  for (const [name, source] of [['workspace', WS], ['detail', DETAIL], ['auto', AUTO], ['editor', read('templates/TemplateEditorDrawer.tsx')]]) assert.doesNotMatch(source, /presentation="drawer"/u, name);
  assert.doesNotMatch(DETAIL, /<details className/u, 'the detail opens with nothing folded away');
});

test('템플릿·자동 안내 is one page: rows with a switch that asks first, then cards with their buttons', () => {
  assert.match(WS, /<div className=\{look\.workbench\}>\{history\}\{autoNotify\}\{templates\}<\/div>/u);
  for (const id of ['templates-heading', 'auto-notify-heading']) assert.ok((WS + AUTO).includes(`headingId="${id}"`), `${id} still lands`);
  assert.match(AUTO, /role="switch"[^>]*aria-checked=\{on\}/u);
  assert.match(AUTO, /onClick=\{\(\) => toggle\(kind, !on\)\}/u);
  const toggle = AUTO.slice(AUTO.indexOf('function toggle('), AUTO.indexOf('function whenText('));
  assert.match(toggle, /switchConfirm\.ask\(/u);
  assert.match(toggle, /if \(draft\.dirty \|\| \(next && rules\[kind\]\?\.issue\)\) \{ setOpen\(kind\); return; \}/u, 'unsaved text is never saved by the switch');
  for (const label of ['이걸로 보내기', '고치기', '검수 요청', '승인 확인']) assert.ok(LIST.includes(label), label);
  // 2026-12-25 owner: a template is switched on or off for 「보내기」 on its card; no 삭제·되살리기 and no second list.
  assert.match(LIST, /role="switch"[^>]*aria-checked=\{on\} aria-label=\{`\$\{template\.name\} 보내기에서 사용`\} disabled=\{locked\} onClick=\{\(\) => onArchiveToggle\(template\)\}/u);
  assert.doesNotMatch(LIST, />삭제<|>되살리기<|template-scope/u);
  assert.match(WS, /title: "템플릿을 켤까요\?"[\s\S]{0,200}confirmLabel: "켜기"/u);
  assert.match(WS, /title: "템플릿을 끌까요\?"[\s\S]{0,260}confirmLabel: "끄기"/u);
  // Switching a template off is undone by switching it on again: it asks first, but is not a danger action (2026-12-25).
  assert.match(WS, /title: "템플릿을 끌까요\?"[\s\S]{0,260}confirmLabel: "끄기"/u);
});
