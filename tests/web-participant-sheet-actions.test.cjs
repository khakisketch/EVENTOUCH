'use strict';

// 2026-11-28 (owner chose A): 참가자 상세 시트는 상황별 primary 0~1개 + ghost 목록 + 「더 보기」,
// 자동 안내 저장은 이름으로 구분하고 변경된 카드 하나만 primary. 렌더링과 키보드 동작은 브라우저 감사로만 확인된다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { sheetPrimaryAction, sheetPrimaryReason } = require('../apps/web/lib/participant-sheet-action.ts');
const { autoSavePrimary } = require('../apps/web/lib/auto-notify-save-role.ts');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'apps/web', file), 'utf8');
const base = { status: 'APPROVED', ticketReview: 'valid', erased: false, attendanceReview: false, canMutateStatus: true, canReviewExit: true, entryKind: 'none' };
const pick = (patch) => sheetPrimaryAction({ ...base, ...patch });

test('sheet primary: 승인 대기 and 대기 명단 lead with 승인/확정', () => {
  assert.equal(pick({ status: 'PENDING' }), 'approve');
  assert.equal(pick({ status: 'WAITLIST' }), 'approve');
  assert.equal(pick({ status: 'PENDING', attendanceReview: true, entryKind: 'reason' }), 'approve', 'approval outranks the entry review');
  assert.equal(pick({ status: 'PENDING', canMutateStatus: false }), 'none', 'no write grant, no primary');
  assert.equal(pick({ status: 'PENDING', ticketReview: 'cancelled' }), 'none', 'a cancelled ticket is reviewed before approving');
});

test('sheet primary: 행사 진행 중 확정·밖 is 입장 처리, only when the entry block is ready', () => {
  assert.equal(pick({ entryKind: 'ready' }), 'enter');
  for (const entryKind of ['none', 'inside', 'reason']) assert.equal(pick({ entryKind }), 'none', entryKind);
});

test('sheet primary: 출입 기록 확인 필요 raises 출입 상태 확인', () => {
  assert.equal(pick({ attendanceReview: true, entryKind: 'inside' }), 'reconcile');
  assert.equal(pick({ attendanceReview: true, entryKind: 'reason' }), 'reconcile');
  assert.equal(pick({ attendanceReview: true, canReviewExit: false }), 'none', 'without the review grant it stays a note');
});

test('sheet primary: everyone else and 삭제된 참가자 have none', () => {
  assert.equal(pick({}), 'none');
  assert.equal(pick({ status: 'CANCELLED' }), 'none');
  assert.equal(pick({ status: 'PENDING', erased: true }), 'none');
  assert.equal(pick({ attendanceReview: true, erased: true }), 'none');
  assert.equal(pick({ entryKind: 'ready', erased: true }), 'none');
});

test('sheet primary: never more than one, whatever the combination', () => {
  const answers = new Set();
  for (const status of ['PENDING', 'WAITLIST', 'APPROVED', 'CANCELLED'])
    for (const ticketReview of ['valid', 'cancelled', 'unknown'])
      for (const erased of [false, true]) for (const attendanceReview of [false, true])
        for (const canMutateStatus of [false, true]) for (const canReviewExit of [false, true])
          for (const entryKind of ['none', 'inside', 'reason', 'ready']) {
            const answer = pick({ status, ticketReview, erased, attendanceReview, canMutateStatus, canReviewExit, entryKind });
            assert.ok(['approve', 'reconcile', 'enter', 'none'].includes(answer));
            answers.add(answer);
          }
  assert.equal(answers.size, 4);
});

test('sheet primary reason: only the review primary needs one, the pills and the entry block say the rest', () => {
  assert.equal(sheetPrimaryReason('reconcile', false), '출입 기록과 현재 상태가 달라 확인이 필요합니다.');
  assert.match(sheetPrimaryReason('reconcile', true), /확인할 수 없어/);
  for (const action of ['approve', 'enter', 'none']) assert.equal(sheetPrimaryReason(action, false), '');
});

test('roster sheet wires the decision, the hairline list and the 더 보기 menu', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  const css = read('app/console/events/[id]/participants/participants.module.css');
  const menu = read('app/console/events/[id]/participants/SheetMoreMenu.tsx');
  // Next.js attaches React events to document, the same node as ConsoleDialog's keydown listener, so
  // stopPropagation alone let Escape close the whole sheet (seen in the browser). Escape must stop immediately.
  assert.match(menu, /event\.nativeEvent\.stopImmediatePropagation\(\)/u, 'Escape in the menu must not reach the dialog');
  const actions = list.slice(list.indexOf('<div className={styles.detailActions}>'), list.indexOf('{failure && selectedPerson.id === statusFeedbackId'));
  assert.doesNotMatch(actions, /button-secondary|variant="secondary"/u, 'the action list has no white bordered buttons');
  assert.match(list, /sheetAction === "approve"/u);
  assert.match(list, /sheetAction === "reconcile"/u);
  for (const label of ['신청 정보 수정', '티켓 재발급', '경품 등록']) assert.match(actions, new RegExp(`${label}</ProductButton>|${label}\\n`, 'u'), label);
  for (const label of ['확인 후 퇴장 기록', '참가 취소 기록 확인', '이 정보로 새 참가자 등록']) {
    assert.ok(list.indexOf(`label: "${label}"`) >= 0, `${label} lives in the menu`);
    assert.doesNotMatch(actions, new RegExp(`>\\s*${label}\\s*<`, 'u'), `${label} is not a row any more`);
  }
  assert.match(actions, /<SheetMoreMenu key=\{selectedPerson\.id\}/u, 'the menu resets when the sheet steps to someone else');
  assert.match(list, /개인정보 삭제…/u);
  assert.match(list, /canMutateStatus \? \(\s*<select/u);
  // menu contract
  assert.match(menu, /aria-haspopup="menu"/u);
  assert.match(menu, /aria-expanded=\{open\}/u);
  assert.match(menu, /role="menu"/u);
  assert.match(menu, /role="menuitem"/u);
  for (const key of ['Escape', 'Tab', 'ArrowDown', 'ArrowUp']) assert.ok(menu.includes(`"${key}"`), key);
  assert.match(menu, /event\.stopPropagation\(\)/u, 'Esc and arrows stay inside the menu (the sheet closes and steps on them)');
  assert.match(menu, /pointerdown/u, 'outside click closes');
  assert.match(menu, /triggerRef\.current\?\.focus\(\)/u, 'focus returns to the trigger');
  assert.match(menu, /\[0\] \?\? menu\)\.focus\(\)/u, 'the first item takes focus on open');
  assert.match(menu, /data-placement=\{placement\}/u, 'it flips above the trigger when there is no room below');
  // geometry: hairline rows 48px, menu items 44px, no card grid
  assert.match(css, /\.detailActions\s*\{[^}]*display:\s*grid;[^}]*gap:\s*0/su);
  assert.match(css, /\.detailActions > :global\(\.astryx-button\)[^{]*\{[^}]*min-height:\s*48px/su);
  assert.match(css, /\.moreMenuItem\s*\{[^}]*min-height:\s*44px/su);
  assert.doesNotMatch(css, /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);[^}]*\n\.detailActions >/u);
});

test('roster sheet shows the review reason once: the bottom notes yield to it', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  assert.match(list, /sheetPrimaryReason\(sheetAction, selectedPerson\.presenceUnknown\)/u);
  assert.match(list, /selectedPerson\.attendanceReview && !selectedPerson\.presenceUnknown && sheetAction !== "reconcile"/u);
  assert.match(list, /sheetAction === "reconcile" \? null : <p role="note">출입 기록을 확인할 수 없습니다/u);
});

test('auto notify: the last touched changed card is the one primary', () => {
  const none = { confirmed: false, reminder: false };
  assert.equal(autoSavePrimary(none, null), null);
  assert.equal(autoSavePrimary(none, 'reminder'), null, 'a card without changes is never primary');
  assert.equal(autoSavePrimary({ confirmed: true, reminder: false }, null), 'confirmed');
  assert.equal(autoSavePrimary({ confirmed: true, reminder: false }, 'reminder'), 'confirmed', 'the touched card has no change left, the other one has');
  assert.equal(autoSavePrimary({ confirmed: true, reminder: true }, 'reminder'), 'reminder');
  assert.equal(autoSavePrimary({ confirmed: true, reminder: true }, 'confirmed'), 'confirmed');
  assert.equal(autoSavePrimary({ confirmed: true, reminder: true }, null), 'confirmed');
});

test('auto notify panel: named saves, 변경됨 chip, status line, draft guard, API untouched', () => {
  const panel = read('app/console/events/[id]/messages/AutoNotifyPanel.tsx');
  assert.match(panel, /saveLabel: "참가 확정 안내 저장"/u);
  assert.match(panel, /saveLabel: "행사 리마인드 저장"/u);
  assert.match(panel, /\{busy \? "저장 중" : info\.saveLabel\}/u);
  assert.doesNotMatch(panel, />\s*저장\s*</u, 'no bare 저장 button is left');
  assert.match(panel, /variant=\{primary \? "primary" : "secondary"\}/u);
  assert.match(panel, /<StatusPill tone="wait" dot>변경됨<\/StatusPill>/u);
  assert.match(panel, /<span role="status" className=\{styles\.savedNote\}>\{notice\}<\/span>/u);
  assert.match(panel, /\$\{info\.title\}\$\{objectParticle\(info\.title\)\} 저장했습니다\./u);
  assert.match(panel, /useConsoleDraftGuard\(dirty,/u);
  // 저장 경로는 그대로: same command, idempotent command id, same confirm for turning a rule on.
  assert.match(panel, /command: "autoNotify\.save"/u);
  assert.match(panel, /commandId: commandId\(\)/u);
  assert.match(panel, /turningOn \? setConfirming\(true\)/u);
  assert.match(panel, /confirmLabel="켜기"/u);
});
