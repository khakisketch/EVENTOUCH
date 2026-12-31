// Event-scoped write capabilities for the console UI.
//
// This is the single client-side mirror of server/event-permissions.js, which
// stays the authority: every command is re-checked on the server, and this
// module only decides what the console shows (write affordances vs. concise
// read-only explanations). Keep the two files in sync when scopes change.
//
// Stored meaning (set only through POST /api/events/:id/members):
//   - a membership with no `write` field (older shapes) reads as full access,
//     matching the pre-allow-list behaviour for omitted grants;
//   - `write: ['all', ...]` grants every event write;
//   - any other entry grants exactly the command family listed under that key
//     in COMMAND_WRITE_SCOPE below;
//   - an explicitly stored empty array grants no writes (read-only);
//   - anything else (unknown command, unknown key, no membership, non-manager
//     role) grants nothing. Unknown membership entries are skipped, never
//     treated as grants.
"use client";

export type EventMembershipInput = {
  accountId?: unknown;
  eventId?: unknown;
  write?: unknown;
};

export type CanWriteEventInput = {
  role?: unknown;
  userId?: unknown;
  memberships?: unknown;
  eventId?: unknown;
};

export type EventWriteScope = {
  scope: string;
  label: string;
  description: string;
};

// The eight grant keys of server EVENT_PERMISSIONS, with the console wording
// used by the team permission editor and the read-only/cross-scope notes.
// Labels name the work, descriptions name what the grant actually changes.
export const EVENT_WRITE_SCOPES: EventWriteScope[] = [
  {
    scope: "participants",
    label: "참가자 등록",
    description: "참가자 추가·가져오기·확정·취소, 그룹, 신청 질문과 신청 열기·닫기",
  },
  {
    scope: "page",
    label: "공지사항·화면 꾸미기",
    description: "공지사항, 행사장 정보, 참가자 휴대폰 화면 꾸미기",
  },
  {
    scope: "programs",
    label: "이벤트 진행",
    description: "이벤트 만들기와 진행·추첨, 참가자 사진·게시글, 일정, 화면에 띄우기",
  },
  {
    scope: "onsite",
    label: "입장·퇴장",
    description: "출입구 만들기와 열고 닫기, QR 찍기와 정정, 현장 경품 조회와 지급",
  },
  {
    scope: "booth",
    label: "부스 설정",
    description: "부스와 인증 방식·방문 기록, 완주 경품, 부스 지도",
  },
  {
    scope: "messages",
    label: "문자·알림톡",
    description: "보내기와 예약·취소, 템플릿, 참가비 모의 처리",
  },
  {
    scope: "results",
    label: "경품 지급·결과 보고서",
    description: "경품 등록·지급·취소, 보고서 만들기와 공유, 현장 사진",
  },
  {
    scope: "settings",
    label: "행사 설정",
    description: "행사 기본 정보, 문의처, 진행 단계",
  },
];

// Command-to-scope map mirrored from server COMMAND_WRITE_SCOPE. One command
// belongs to exactly one scope; anything not listed here is denied.
const COMMAND_WRITE_SCOPE: Record<string, string> = {
  "participant.create": "participants",
  "participant.update": "participants",
  "participant.status": "participants",
  "participant.resolve-cancellation-conflict": "participants",
  "participant.bulk-cancel": "participants",
  "participant.import": "participants",
  "participant.erase": "participants",
  "ticket.reissue": "participants",
  "ticket.reissue-reviewed": "participants",
  "group.save": "participants",
  "group.assign": "participants",
  "field.save": "participants",
  "field.move": "participants",
  "field.delete": "participants",
  "form.publish": "participants",
  "form.close": "participants",
  "event.update": "settings",
  "event.basics.save": "settings",
  "event.features": "settings",
  "event.stage": "settings",
  "contact.save": "settings",
  "attendee.page.save": "page",
  "attendee.page.publish": "page",
  "attendee.page.publish-reviewed": "page",
  "branding.save": "page",
  "notice.save": "page",
  "notice.publish": "page",
  "notice.publish-reviewed": "page",
  "notice.delete": "page",
  "venue.save": "page",
  "venue.publish": "page",
  "venue.publish-reviewed": "page",
  "program.save": "programs",
  "program.publish": "programs",
  "program.publish-reviewed": "programs",
  "program.delete": "programs",
  "timetable.save": "programs",
  "module.save": "programs",
  "quiz.bulk.save": "programs",
  "quiz.edit.save": "programs",
  "module.status": "programs",
  "module.reveal": "programs",
  "module.delete": "programs",
  "module.remove": "programs",
  "module.reorder": "programs",
  "quiz.config.save": "programs",
  "quiz.set.save": "programs",
  "quiz.set.delete": "programs",
  "quiz.live.start": "programs",
  "quiz.live.next": "programs",
  "quiz.live.end": "programs",
  "response.grade": "programs",
  "question.manage": "programs",
  "question.edit.approve": "programs",
  "question.edit.reject": "programs",
  "photo.moderate": "programs",
  "post.moderate": "programs",
  "draw.run": "programs",
  "draw.publish": "programs",
  "display.set": "programs",
  "attendee.spotlight.set": "programs",
  "screen.create": "programs",
  "screen.update": "programs",
  "screen.delete": "programs",
  "screen.reissue": "programs",
  "screen.revoke": "programs",
  "screen.content.set": "programs",
  "screen.publicFields": "settings",
  "team.save": "programs",
  "vote.config.save": "programs",
  "vote.tally": "programs",
  "lucky.config.save": "programs",
  "lucky.config.save-reviewed": "programs",
  "lucky.preassign": "programs",
  "lucky.preassign-reviewed": "programs",
  "lucky.preassign-range-reviewed": "programs",
  "roulette.config.save": "programs",
  "roulette.config.save-reviewed": "programs",
  "roulette.delete": "programs",
  "draw.program.save": "programs",
  "draw.program.run": "programs",
  "draw.program.cancel-winner": "programs",
  "draw.program.delete": "programs",
  "draw.style.save": "programs",
  "draw.spin.start": "programs",
  "draw.spin.cancel": "programs",
  "draw.reveal.next": "programs",
  "draw.reveal.all": "programs",
  "live.style.save": "programs",
  "live.run.save": "programs",
  "scene.save": "programs",
  "scene.delete": "programs",
  "scene.reorder": "programs",
  "desk.save": "onsite",
  "desk.set-open": "onsite",
  "desk.delete": "onsite",
  "desk.duplicate": "onsite",
  "check.import-preview": "onsite",
  "check.import-apply": "onsite",
  "staff.assign": "onsite",
  "staff.unassign": "onsite",
  "check.scan": "onsite",
  "check.correct": "onsite",
  "check.reviewed-exit": "onsite",
  "check.reconcile": "onsite",
  "reward.lookup": "onsite",
  "reward.collect": "onsite",
  "arrival.read": "onsite",
  "arrival.record": "onsite",
  "arrival.handover": "onsite",
  "arrival.cancel": "onsite",
  "arrival.claim-print": "onsite",
  "arrival.print-result": "onsite",
  "booth.save": "booth",
  "booth.delete": "booth",
  "booth.mode": "booth",
  "booth.mode-reviewed": "booth",
  "booth.visit": "booth",
  "booth.visit-correct": "booth",
  "stamp.goal.save": "booth",
  "booth.map.save": "booth",
  "booth.map.publish": "booth",
  "booth.map.unpublish": "booth",
  "message.create": "messages",
  "message.create-reviewed": "messages",
  "message.create-charset-reviewed": "messages",
  "message.retry-charset-reviewed": "messages",
  "message.cancel": "messages",
  "message.retry": "messages",
  "message.sync": "messages",
  "message.record-provider-check": "messages",
  "autoNotify.save": "messages",
  "template.save": "messages",
  "template.archive": "messages",
  "template.delete": "messages",
  "template.review-request": "messages",
  "template.review-check": "messages",
  "payment.simulate": "messages",
  "payment.refund-request": "messages",
  "payment.refund": "messages",
  "report.create": "results",
  "report.update": "results",
  "report.publish": "results",
  "report.successor": "results",
  "reward.create": "results",
  "reward.assign": "results",
  "reward.fulfill": "results",
  "reward.cancel": "results",
  "reward.unreceive": "results",
  "evidence.photo.add": "results",
  "evidence.photo.move": "results",
  "evidence.photo.remove": "results",
  "evidence.photo.import": "results",
  "participants.write": "participants",
};

export function writeScopeForCommand(command: string): string | null {
  return Object.hasOwn(COMMAND_WRITE_SCOPE, String(command || ""))
    ? COMMAND_WRITE_SCOPE[String(command)]
    : null;
}

function normalizeMemberships(memberships: unknown): EventMembershipInput[] {
  if (!Array.isArray(memberships)) return [];
  const out: EventMembershipInput[] = [];
  for (const item of memberships) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.accountId !== "string" || typeof record.eventId !== "string") continue;
    out.push({ accountId: record.accountId, eventId: record.eventId, write: record.write });
  }
  return out;
}

// Grants for one operator on one event. Returns null when there is no
// membership (no writes), otherwise the normalized grant list: only an
// omitted `write` field reads as ['all'] (omitted grant keeps full access).
// An explicit array — including an explicit [] for read-only — is used
// as-is, and any other malformed value denies ([]) rather than widening to
// full access. The server stores only valid arrays, so legitimate grants
// lose nothing to the strict fallback.
export function getEventWriteGrants(
  memberships: unknown,
  ref: { userId?: unknown; eventId?: unknown }
): string[] | null {
  const userId = typeof ref.userId === "string" ? ref.userId : "";
  const eventId = typeof ref.eventId === "string" ? ref.eventId : "";
  if (!userId || !eventId) return null;
  const found = normalizeMemberships(memberships).find(
    (item) => item.accountId === userId && item.eventId === eventId
  );
  if (!found) return null;
  if (found.write === undefined) return ["all"];
  if (!Array.isArray(found.write)) return [];
  return found.write.map((value) => String(value));
}

function scopeLabel(scope: string): string {
  return EVENT_WRITE_SCOPES.find((item) => item.scope === scope)?.label ?? scope;
}

export function scopeLabelForCommand(command: string): string {
  const scope = writeScopeForCommand(command);
  return scope ? scopeLabel(scope) : "쓰기 권한";
}

// Display-only gate: does this operator hold the grant the server requires
// for `command` on this event? AGENCY bypasses everything (server contract);
// STAFF and other roles hold no membership writes here (STAFF desk work is
// authorized through assignments on its own screen, not through this gate).
export function canWriteEvent(input: CanWriteEventInput, command: string): boolean {
  const role = typeof input.role === "string" ? input.role : "";
  if (role === "AGENCY") return true;
  if (role !== "MANAGER") return false;
  const grants = getEventWriteGrants(input.memberships, {
    userId: input.userId,
    eventId: input.eventId,
  });
  if (grants === null) return false;
  if (grants.includes("all")) return true;
  const scope = writeScopeForCommand(command);
  if (!scope) return false;
  return grants.includes(scope);
}
