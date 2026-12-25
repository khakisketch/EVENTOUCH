'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, '../apps/web/app', file), 'utf8');

test('answer-save-preserves-publication-while-unpublish-is-explicit', () => {
  const source = read('console/events/[id]/programs/ProgramsWorkspace.tsx');
  assert.match(source, /onClick=\{\(\) => props\.onManage\(question, question\.approved\)\}/);
  assert.match(source, /onClick=\{\(\) => props\.onManage\(question, false\)\}/);
  assert.match(source, /답변 저장·공개 유지/);
  assert.match(source, /공개 취소/);
  assert.match(source, /answerBaselines\[question\.id\] \?\? questionBaseline\(question\)/);
  assert.match(source, /submitQuestionManagement\(\{ eventId, payload: \{ id: question\.id, answer, approved, expectedText: baseline\.text, expectedQuestion: baseline \}/);
  assert.match(source, /postCommand\("question\.manage", payload, Boolean\(held\)\)/);
});

test('report-sharing-record-does-not-imply-customer-delivery-and-errors-stay-in-dialog', () => {
  const source = read('console/events/[id]/reports/ReportsWorkspace.tsx');
  // Owner 2026-12-25: the 공유 완료 record was removed. The close flow still says a report is never sent for the operator.
  assert.doesNotMatch(source, /공유 완료/);
  assert.match(read('console/events/[id]/reports/EventCloseFlow.tsx'), /보고서는 고객사나 참가자에게 자동으로 전송되지 않습니다/);
  assert.doesNotMatch(source, />\s*고객사 공유\s*</);
  assert.match(source, /failure=\{failure\}/);
  assert.match(source, /id="report-dialog-error" role="alert"/);
  // Reopened 2026-12-23 (owner: 가운데 팝업): a new report uses the shared dialog, which owns Tab trapping and
  // focus return; the dismissal gate stays on the editor itself.
  assert.match(source, /<ConsoleDialog stickyChrome title="보고서 만들기"/);
  assert.match(source, /ref=\{saveRef\}/);
  assert.match(source, /saveRef\.current\?\.focus\(\)/);
  assert.match(source, /confirmDialogClose\(\)/);
  const dialog = read('console/console-ui/ConsoleDialog.tsx');
  assert.match(dialog, /event\.key !== "Tab"/);
  assert.match(dialog, /previouslyFocused/);
  assert.match(source, /pendingCommandsRef\.current\.get\(attempt\)/);
});

test('staff-ready-gate-is-explained-and-copy-feedback-is-local-to-booth-qr', () => {
  const source = read('staff/StaffEventWork.tsx');
  assert.match(source, /데스크를 먼저 선택하세요/);
  assert.match(source, /운영 중인 부스를 먼저 선택하세요/);
  assert.match(source, /aria-describedby="staff-scan-hint"/);
  assert.match(source, /isExitDesk \? "퇴장 처리" : "입장 처리"/);
  assert.match(source, /setBoothCopyNotice\("부스 코드를 복사했습니다/);
  assert.doesNotMatch(source, /setCorrectNotice\("부스 코드를 복사/);
  assert.match(source, /<details className=\{prizeStyles\.codeFallback\}>/);
});

test('public-event-error-recovery-never-renders-raw-framework-errors', () => {
  const source = read('event/[slug]/error.tsx');
  assert.doesNotMatch(source, /error\?\.message|\{error\.message\}/);
  assert.match(source, /연결 상태를 확인한 뒤 다시 시도하세요/);
  assert.match(source, /<RuntimeRecovery error=\{error\} retry=\{retry\}/);
  assert.doesNotMatch(source, /reset\(\)/);
  assert.match(source, /행사 안내로/);
  const recovery = read('RuntimeRecovery.tsx');
  assert.match(recovery, /<main id="main-content"/);
  assert.match(recovery, /onClick=\{retrySegment\}/);
  assert.doesNotMatch(recovery, /\{error\.message\}/);
});

test('primary-hover-uses-the-existing-high-contrast-foreground-token', () => {
  const source = read('globals.css');
  // Reopened 2026-11-20 (shared gaps): the one primary rule is --action-primary (deep orange, white text); hover/pressed is one step deeper
  // with the same white text (--brand-pressed on white is 6.39:1).
  assert.match(source, /\.button-primary:hover,[\s\S]*?background: var\(--action-primary-pressed\);\s*color: var\(--action-primary-ink\);/);
});

test('anonymous-landing-header-links-keep-touch-size-on-small-and-tablet-screens', () => {
  const source = read('landing.module.css');
  assert.match(source, /\.brand\s*\{[^}]*min-height:\s*44px/s);
  // Refreshed 2026-11-24: the header has no .siteNav; its login link is .loginLink.
  assert.match(source, /\.loginLink\s*\{[^}]*min-height:\s*44px/s);
});
