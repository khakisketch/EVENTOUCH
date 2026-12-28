'use strict';

// 2026-11-28 (owner chose A): 참가자 상세 시트는 상황별 primary 0~1개 + ghost 목록 + 「더 보기」,
// 자동 안내 저장은 이름으로 구분하고 변경된 카드 하나만 primary. 렌더링과 키보드 동작은 브라우저 감사로만 확인된다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sheetPrimaryAction, sheetPrimaryReason } = require('../apps/web/lib/participant-sheet-action.ts');

const base = { status: 'APPROVED', ticketReview: 'valid', erased: false, attendanceReview: false, canMutateStatus: true, canReviewExit: true, entryKind: 'none' };
const pick = (patch) => sheetPrimaryAction({ ...base, ...patch });

const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'apps/web', file), 'utf8');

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

// 2026-12-22 (owner: "제발 버튼 하나하나를 숨겨놓지 말고"): 추가 관리 is an open section and its exception actions are rows, not a menu.
test('roster sheet wires the decision and the hairline list with every action in sight', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  const css = read('app/console/events/[id]/participants/participants.module.css');
  assert.doesNotMatch(list, /<SheetMoreMenu/u, 'no menu hides the exception actions');
  assert.doesNotMatch(list, /<details className=\{`\$\{styles\.sheetSection\}/u, 'and never a closed disclosure');
  // The dialogs opened from 추가 관리 hand focus back to the control that opened them.
  for (const key of ['ticket', 'erase', 'reconcile', 'more']) assert.match(list, new RegExp(`sheetReturnRef\\.current = "${key}"`, 'u'), key);
  assert.match(list, /\.filter\(\(reward\) => reward\.status !== "CANCELLED"\)/u, 'cancelled rewards are not counted');
  assert.match(list, /sheetAction === "approve"/u);
  assert.match(list, /sheetAction === "reconcile"/u);
  assert.match(list, /readPersonRewards\(workspace\.rewards\)/u, 'the reward list reads the bootstrap rewards, no new server read');
  assert.doesNotMatch(list, /selectedPerson\.ticketReview === "cancelled"\} aria-describedby/u, 'no disabled reissue branch for a conflicted ticket');
  for (const label of ['확인 후 퇴장 기록', '신청 취소 기록 확인', '이 정보로 새 참가자 등록']) {
    assert.ok(list.indexOf(`label: "${label}"`) >= 0, `${label} is offered`);
  }
  assert.doesNotMatch(css, /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);[^}]*\n\.detailActions >/u);
});

test('roster sheet shows the review reason once: the bottom notes yield to it', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  assert.match(list, /sheetPrimaryReason\(sheetAction, selectedPerson\.presenceUnknown\)/u);
  assert.match(list, /selectedPerson\.attendanceReview && !selectedPerson\.presenceUnknown && sheetAction !== "reconcile"/u);
});

test('drawer order and content: header, identity, 출입 | 티켓, one primary, 신청 정보, 현장 기록, 경품, 추가 관리, footer', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  const css = read('app/console/events/[id]/participants/participants.module.css');
  const at = (needle) => { const i = list.indexOf(needle); return i; };
  const order = [
    'aria-label="참가자 상세 닫기"', 'className={styles.sheetNav}', 'aria-label="이전 참가자"', 'className={styles.sheetIdentity}', 'className={styles.sheetCells}',
    'sheetAction === "approve"', '<EntrySheetBlock', 'aria-labelledby={`sheet-info-', 'aria-labelledby={`sheet-onsite-',
    'aria-labelledby={`sheet-reward-', 'id={`sheet-manage-',
  ].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'the sections keep the V3.3 order');
  // 출입 | 티켓: two cells side by side at every width, each at least 150px wide at 390.
  assert.match(css, /\.sheetCells\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/su);
  assert.doesNotMatch(css.slice(css.indexOf('.sheetCells')), /@media[^{]*\{[^}]*\.sheetCells\s*\{[^}]*grid-template-columns:\s*1fr\s*\}/su);
  assert.match(list, /ticketCellValue\(selectedPerson\)/u, 'the ticket cell reads the ticket review state');
  // The group is written once (identity line), not again among the facts.
  assert.doesNotMatch(list, /<dt>그룹<\/dt>/u);
  // Published answers only, as label and value; hidden fields' answers stay stored and unseen.
  assert.match(list, /sheetAnswerRows\(selectedPerson, state\.publishedFields\)/u);
  assert.match(list, /text: "확정 후 발급"/u, 'a waiting or waitlisted person with a valid, not-yet-reissued ticket reads 확정 후 발급 in the ticket cell');
  assert.match(list, /\(status === "PENDING" \|\| status === "WAITLIST"\) && !person\.ticketNeedsExplicitReissue/u, 'a ticket that was voided and needs a new one keeps its own wording');
  assert.match(list, /canWriteEvent\(capabilities, "message\.create-reviewed"\)/u);
  assert.match(list, /입장·퇴장<ChevronRightIcon \/>/u);
  assert.match(list, /sheetView\.showReward \|\| personRewardList\.length \? \(/u, 'register when allowed, the list when the data is there');
  assert.doesNotMatch(css, /\[data-variant="primary"\]\)\s*\{\s*position:\s*fixed/u);
});

test('drawer keeps its safety paths: confirm dialogs, receipt locks, focus return and stepping', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  assert.match(list, /disabled=\{unconfirmedTicket \|\| receiptRefreshLock/u);
  assert.match(list, /event\.key !== "ArrowUp" && event\.key !== "ArrowDown"/u);
  assert.match(list, /trigger\.focus\(\{ preventScroll: true \}\)/u, 'focus returns to the opening row');
});
