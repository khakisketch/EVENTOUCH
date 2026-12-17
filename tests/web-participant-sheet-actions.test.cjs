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
  // V3.3 (2026-12-02): the exception actions live under 「추가 관리」 and the drawer hides the writes it cannot use.
  const manage = list.slice(list.indexOf('<div className={styles.detailActions}>'), list.indexOf('{sheetView.showErase ? ('));
  assert.match(list, /<details className=\{`\$\{styles\.sheetSection\} \$\{styles\.sheetManage\}`\}[^>]*open=\{manageAttention \|\| manageOpenIds\[selectedPerson\.id\] \|\| undefined\}/u, '추가 관리 is a native disclosure, closed unless something needs attention or the operator opened it for this person');
  assert.match(list, /const manageAttention = Boolean\(selectedPerson && sheetView && \(sheetView\.showCancellationConflict \|\| sheetView\.showReconcileRow \|\| \(ticketNoteShown && sheetView\.showReissue\) \|\| cancelConfirm\?\.id === selectedPerson\.id\)\)/u);
  assert.doesNotMatch(list, /<summary id=\{`sheet-manage-[^>]*data-disclosure-indicator/u, 'the global +/- indicator rule would distort the module chevron');
  // The dialogs opened from 추가 관리 hand focus back to the control that opened them.
  for (const key of ['ticket', 'erase', 'reconcile', 'more']) assert.match(list, new RegExp(`sheetReturnRef\\.current = "${key}"`, 'u'), key);
  assert.match(list, /restoreFocus=\{sheetReturnKey === "more"\}/u);
  assert.match(list, /\.filter\(\(reward\) => reward\.status !== "CANCELLED"\)/u, 'cancelled rewards are not counted');
  assert.doesNotMatch(manage, /button-secondary|variant="secondary"/u, 'the action list has no white bordered buttons');
  assert.match(list, /sheetAction === "approve"/u);
  assert.match(list, /sheetAction === "reconcile"/u);
  for (const label of ['티켓 재발급']) assert.match(manage, new RegExp(`${label}</ProductButton>`, 'u'), label);
  assert.match(list, /경품 등록\n\s*<\/ProductButton> : null\}/u, '경품 등록 keeps its name in the 경품 section');
  assert.match(list, /readPersonRewards\(workspace\.rewards\)/u, 'the reward list reads the bootstrap rewards, no new server read');
  assert.doesNotMatch(list, /selectedPerson\.ticketReview === "cancelled"\} aria-describedby/u, 'no disabled reissue branch for a conflicted ticket');
  assert.match(list, /aria-label="신청 정보 수정"[^>]*endContent=\{<ChevronRightIcon \/>\}[\s\S]{0,160}>수정<\/ProductButton>/u, '수정 › keeps the full accessible name');
  for (const label of ['확인 후 퇴장 기록', '신청 취소 기록 확인', '이 정보로 새 참가자 등록']) {
    assert.ok(list.indexOf(`label: "${label}"`) >= 0, `${label} lives in the menu`);
    assert.doesNotMatch(manage, new RegExp(`>\\s*${label}\\s*<`, 'u'), `${label} is not a row any more`);
  }
  assert.match(manage, /<SheetMoreMenu key=\{selectedPerson\.id\}/u, 'the menu resets when the sheet steps to someone else');
  assert.match(list, /개인정보 삭제…/u);
  assert.match(list, /sheetView\.showStatusSelect \? \(\s*<select/u);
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
  assert.match(list, /sheetAction === "reconcile" \? null : <p role="note" className=\{styles\.sheetNote\}>출입 기록을 확인할 수 없습니다/u);
});

// V3.3 U4 (2026-12-02): 주 행동 픽스처. 같은 결정이 화면(participantSheetView)에서 그려진다.
const { participantSheetWrites } = require('../apps/web/lib/participant-sheet-view.ts');
const viewBase = {
  ...base, presenceUnknown: false, inside: false, cancellationConflictReview: null,
  canEditParticipant: true, canReissueTicket: true, canResolveCancellationConflict: true, canEraseParticipant: true,
  canRewardHere: true, canMessage: true, participantsLocked: false, hasEventSlug: true,
};
// The same composition the roster does: the primary decision first, then the writes the drawer keeps visible.
const view = (patch) => {
  const input = { ...viewBase, ...patch };
  const primary = sheetPrimaryAction(input);
  return { primary, primaryReason: sheetPrimaryReason(primary, input.presenceUnknown), ...participantSheetWrites({ ...input, primary }) };
};
const WRITES = ['showEdit', 'showMessage', 'showReward', 'showReissue', 'showStatusSelect', 'showReviewedExit', 'showCancellationConflict', 'showReuse', 'showReconcileRow', 'showErase'];
const noWrites = { canMutateStatus: false, canReviewExit: false, canEditParticipant: false, canReissueTicket: false, canResolveCancellationConflict: false, canEraseParticipant: false, canRewardHere: false, canMessage: false };

test('drawer fixture 1: APPROVED and inside has no entry button and no primary', () => {
  const v = view({ status: 'APPROVED', inside: true, entryKind: 'inside' });
  assert.equal(v.primary, 'none');
  assert.equal(v.primaryReason, '');
});

test('drawer fixture 2/3: PENDING is 참가 승인 and WAITLIST is 참가 확정, one primary each', () => {
  for (const status of ['PENDING', 'WAITLIST']) assert.equal(view({ status }).primary, 'approve', status);
});

test('drawer fixture 4: PENDING without write grants has no primary and no write control', () => {
  const v = view({ status: 'PENDING', ...noWrites });
  assert.equal(v.primary, 'none');
  for (const key of WRITES) assert.equal(v[key], false, key);
});

test('drawer fixture 5: a cancellation-record conflict never approves and offers the review path', () => {
  const v = view({ status: 'PENDING', ticketReview: 'cancelled', cancellationConflictReview: 'conflict' });
  assert.equal(v.primary, 'none');
  assert.equal(v.showCancellationConflict, true);
  assert.equal(view({ status: 'PENDING', ticketReview: 'cancelled', cancellationConflictReview: 'conflict', canResolveCancellationConflict: false }).showCancellationConflict, false);
  assert.equal(view({ status: 'PENDING', ticketReview: 'cancelled', cancellationConflictReview: 'conflict', participantsLocked: true }).showCancellationConflict, false);
  assert.equal(v.showMessage, false, 'a conflicted person is not a message recipient');
  // The server rejects 경품 등록 (404) and 티켓 재발급 (TICKET_STATUS_CONFLICT) for a conflicted but still approved person.
  const approved = view({ status: 'APPROVED', ticketReview: 'cancelled', cancellationConflictReview: 'conflict' });
  assert.equal(approved.showReward, false, 'no 경품 등록 for a conflicted person');
  assert.equal(approved.showReissue, false, 'no 티켓 재발급 for a conflicted person');
  assert.equal(approved.showCancellationConflict, true, 'the review path stays');
  assert.equal(view({ status: 'approved' }).showReward, true, 'the normalized status is used');
});

test('drawer hides the status select and the early erase for someone inside, keeps the exit-record path', () => {
  const inside = view({ status: 'APPROVED', inside: true, entryKind: 'inside' });
  assert.equal(inside.showStatusSelect, false, 'the server answers PARTICIPANT_INSIDE to every status change');
  assert.equal(inside.showErase, false, 'erase is refused before the event ends');
  assert.equal(inside.showReviewedExit, true, 'the reviewed-exit path is the way out');
  assert.equal(view({ status: 'APPROVED', inside: true, participantsLocked: true }).showErase, true, 'after the event ends the server allows erase');
  assert.equal(view({ status: 'APPROVED', presenceUnknown: true, inside: false }).showStatusSelect, true, 'only the server-equivalent inside flag hides it, not a client guess');
});

test('drawer fixture 6/7: a review target raises 출입 상태 확인 with its reason, unknown presence has its own reason', () => {
  const review = view({ attendanceReview: true, entryKind: 'inside', inside: true });
  assert.equal(review.primary, 'reconcile');
  assert.equal(review.primaryReason, '출입 기록과 현재 상태가 달라 확인이 필요합니다.');
  assert.equal(review.showReconcileRow, false, 'the same action is not listed twice');
  const unknown = view({ attendanceReview: true, presenceUnknown: true, entryKind: 'reason' });
  assert.equal(unknown.primary, 'reconcile');
  assert.match(unknown.primaryReason, /확인할 수 없어/u);
  assert.equal(view({ attendanceReview: true, canReviewExit: false }).primary, 'none');
  assert.equal(view({ attendanceReview: true, canReviewExit: true, status: 'PENDING' }).showReconcileRow, true, 'approve leads, the review stays a row under 추가 관리');
  assert.equal(view({ attendanceReview: true, canReviewExit: true, status: 'PENDING' }).primary, 'approve');
});

test('drawer fixture 8: a deleted participant has no primary and no write control', () => {
  const v = view({ status: 'PENDING', erased: true, attendanceReview: true, entryKind: 'ready', inside: true });
  assert.equal(v.primary, 'none');
  for (const key of [...WRITES, 'showMessage']) assert.equal(v[key], false, key);
});

test('drawer hides what the role, the stage and the feature do not allow (V25)', () => {
  assert.equal(view({ participantsLocked: true }).showEdit, false, 'ended or archived events stop edits');
  assert.equal(view({ participantsLocked: true }).showReissue, false);
  assert.equal(view({ canRewardHere: false }).showReward, false, 'feature off or no grant');
  assert.equal(view({ status: 'PENDING' }).showReward, false, 'rewards are for confirmed people');
  assert.equal(view({ status: 'CANCELLED', ticketReview: 'cancelled' }).showReissue, false);
  assert.equal(view({ hasEventSlug: false }).showReissue, false);
  assert.equal(view({ canMessage: false }).showMessage, false, 'no messaging grant, no 메시지 작성');
  assert.equal(view({ status: 'CANCELLED', ticketReview: 'cancelled' }).showMessage, false);
  assert.equal(view({ status: 'WAITLIST' }).showMessage, true, 'pending and waitlisted people can be messaged (the composer accepts them)');
  assert.equal(view({ inside: true, canReviewExit: false }).showReviewedExit, false);
  assert.equal(view({ inside: true }).showReviewedExit, true);
});

test('drawer order and content: header, identity, 출입 | 티켓, one primary, 신청 정보, 현장 기록, 경품, 추가 관리, footer', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  const css = read('app/console/events/[id]/participants/participants.module.css');
  const at = (needle) => { const i = list.indexOf(needle); assert.ok(i >= 0, needle); return i; };
  const order = [
    'aria-label="참가자 상세 닫기"', 'className={styles.sheetNav}', 'aria-label="이전 참가자"', 'className={styles.sheetIdentity}', 'className={styles.sheetCells}',
    'sheetAction === "approve"', '<EntrySheetBlock', 'aria-labelledby={`sheet-info-', 'aria-labelledby={`sheet-onsite-',
    'aria-labelledby={`sheet-reward-', 'id={`sheet-manage-',
  ].map(at);
  assert.match(list, /footer=\{<ProductButton type="button" className="button button-secondary"[^>]*onClick=\{closeInspector\}>닫기<\/ProductButton>\}>/u, 'the 닫기 footer stays');
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'the sections keep the V3.3 order');
  // 출입 | 티켓: two cells side by side at every width, each at least 150px wide at 390.
  assert.match(css, /\.sheetCells\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/su);
  assert.doesNotMatch(css.slice(css.indexOf('.sheetCells')), /@media[^{]*\{[^}]*\.sheetCells\s*\{[^}]*grid-template-columns:\s*1fr\s*\}/su);
  assert.match(list, /ticketCellValue\(selectedPerson\)/u, 'the ticket cell reads the ticket review state');
  // The group is written once (identity line), not again among the facts.
  assert.doesNotMatch(list, /<dt>그룹<\/dt>/u);
  assert.match(list, /<p className=\{styles\.sheetOrg\}>\{sheetOrg\(selectedPerson\)\}<\/p>/u);
  // Published answers only, as label and value; hidden fields' answers stay stored and unseen.
  assert.match(list, /sheetAnswerRows\(selectedPerson, state\.publishedFields\)/u);
  // 메시지 작성 goes through the existing handoff (?to=<id>), only when the view allows it.
  assert.match(list, /<dd className=\{styles\.sheetContact\}>\s*<span>\{maskPhone\(selectedPerson\.phone\)\}<\/span>\s*\{sheetView\.showMessage \? <ProductLink variant="secondary" className=\{styles\.sheetMessage\} href=\{closeHref\(buildMessageHandoffHref\(eventId, \[selectedPerson\.id\], selectedPerson\.status\)\)\}>/u);
  assert.match(list, /text: "확정 후 발급"/u, 'a waiting or waitlisted person with a valid, not-yet-reissued ticket reads 확정 후 발급 in the ticket cell');
  assert.match(list, /\(status === "PENDING" \|\| status === "WAITLIST"\) && !person\.ticketNeedsExplicitReissue/u, 'a ticket that was voided and needs a new one keeps its own wording');
  assert.match(list, /추가 응답을 불러오지 못했습니다/u, 'a failed field read is said, not shown as no answers');
  assert.match(list, /href=\{closeHref\(`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/operations`\)\}>체크In\/Out 펄스/u);
  assert.match(list, /canWriteEvent\(capabilities, "message\.create-reviewed"\)/u);
  // 현장 기록: sentence, recent record, name tag, 체크In/Out 펄스 link (v1.2 2026-12-17 name). 경품: only the register action (no per-person list data here).
  assert.match(list, /<p className=\{styles\.sheetPresence\}>\{presenceSentence\(selectedPerson\)\}<\/p>/u);
  assert.match(list, /체크In\/Out 펄스<ChevronRightIcon \/>/u);
  assert.match(list, /sheetView\.showReward \|\| personRewardList\.length \? \(/u, 'register when allowed, the list when the data is there');
  // The header 참가자 추가 moved into the page header slot and the phone dock is gone.
  assert.match(list, /headerActions=\{canMutateStatus \? \(\s*<ProductButton type="button" className="button button-primary" aria-label="참가자 추가"/u);
  assert.doesNotMatch(css, /\[data-variant="primary"\]\)\s*\{\s*position:\s*fixed/u);
  // 390 bottom sheet: one scrolling body between the fixed header and footer.
  assert.match(css, /max-height:\s*90svh/u);
  assert.match(css, /\.sheetBody\s*\{[^}]*overflow-y:\s*auto/su);
});

test('drawer keeps its safety paths: confirm dialogs, receipt locks, focus return and stepping', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  assert.match(list, /이전 작업의 처리 결과를 확인하는 중이라 일부 작업이 잠겨 있습니다/u);
  assert.match(list, /confirmLabel="신청 취소하기"/u);
  assert.match(list, /disabled=\{unconfirmedTicket \|\| receiptRefreshLock/u);
  assert.match(list, /<span role="status" className=\{styles\.sheetPosition\}>/u);
  assert.match(list, /event\.key !== "ArrowUp" && event\.key !== "ArrowDown"/u);
  assert.match(list, /trigger\.focus\(\{ preventScroll: true \}\)/u, 'focus returns to the opening row');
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

test('U6·U8·U10 (2026-12-07): 칩 행 가장자리 단서, 짧은 검색 안내, 44px 체크박스 영역, 한 줄 드로어 머리', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  const css = read('app/console/events/[id]/participants/participants.module.css');
  assert.match(list, /<div className=\{`scroll-edge-frame \$\{styles\.quickPresetsFrame\}`\}>\s*<CountTabs/u);
  assert.match(list, /placeholder="이름·소속·연락처"/u);
  assert.match(list, /id="roster-search-label">이름·소속·연락처 검색</u);
  assert.match(css, /\.participantSelectTarget \{[^}]*width: 44px; min-width: 44px; min-height: 44px/u);
  // 공용 W42 드로어(display:flex)보다 높은 명시도로 격자를 되찾아 X가 제목 줄 오른쪽 끝(1행 2열)에 놓인다.
  assert.match(css, /\[data-framed\]:has\(> \.rosterSheet\) \{\s*display: grid;/u);
  assert.match(css, /\[data-framed\]:has\(> \.rosterSheet\) > h2 \{\s*grid-area: 1 \/ 1;[^}]*position: static;/u);
  assert.match(css, /\.sheetClose \{ grid-area: 1 \/ 2;/u);
  assert.match(list, /aria-label="참가자 상세 닫기"/u);
  assert.match(list, /footer=\{<ProductButton type="button" className="button button-secondary"[^>]*>닫기<\/ProductButton>\}/u);
});
