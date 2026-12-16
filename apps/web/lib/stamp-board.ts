// Pure layout for the attendee stamp board (부스 이용 인증).
// Slots follow booth order; each stamp booth contributes `limit` slots (its
// per-person count). Gacha booths (ticketKind DECREASE) spend tickets and are
// not stamps, so they never take a slot.

import type { BoothHoursLine } from "./booth-availability";

export type StampChipTone = "open" | "waiting" | "closed" | "unknown";
export type StampChip = { label: "진행중" | "대기중" | "종료" | "확인중"; tone: StampChipTone };

export type StampBoardBooth = {
  id: string;
  name: string;
  limit: number;
  ticketKind: "NONE" | "INCREASE" | "DECREASE";
  stampImageId?: string | null;
};

// A booth with more per-person stamps than this is drawn as ONE compact slot showing 「획득 n / limit」, so old
// or hand-edited data (the server now caps new values at 99) can never freeze the attendee tab.
export const MAX_SLOTS_PER_BOOTH = 20;

export type StampSlot = {
  key: string;
  boothId: string;
  boothName: string;
  // 1-based position inside the booth's own slots.
  position: number;
  limit: number;
  earned: boolean;
  // The booth name pill sits under the first slot of each booth.
  first: boolean;
  // Only unearned slots carry a status chip; an earned stamp is done.
  chip: StampChip | null;
  imageId: string | null;
  // Set on the single slot that stands for a booth above MAX_SLOTS_PER_BOOTH.
  compact?: { count: number; limit: number };
  // Operating hours of the booth (상시운영 or its start/end), carried once on the booth's first slot only.
  hours?: BoothHoursLine;
};

// Maps boothOperatingStatus() text to the three words of the design. Anything
// the attendee cannot act on without asking (unknown status, invalid hours)
// reads 확인중 instead of guessing a colour-coded state.
export function stampChipFor(operatingStatus: string): StampChip {
  switch (operatingStatus) {
    case "운영 중":
    case "인증 시 시간 확인":
      return { label: "진행중", tone: "open" };
    case "운영 예정":
    case "운영 대기":
      return { label: "대기중", tone: "waiting" };
    case "운영 종료":
    case "수량 소진":
      return { label: "종료", tone: "closed" };
    default:
      return { label: "확인중", tone: "unknown" };
  }
}

export function isStampBooth(booth: Pick<StampBoardBooth, "ticketKind">): boolean {
  return booth.ticketKind !== "DECREASE";
}

export function buildStampBoard<B extends StampBoardBooth>(
  booths: B[],
  ownVisits: Record<string, number>,
  operatingStatusOf: (booth: B) => string,
  hoursOf?: (booth: B) => BoothHoursLine,
): StampSlot[] {
  const slots: StampSlot[] = [];
  for (const booth of booths) {
    if (!isStampBooth(booth)) continue;
    const limit = Math.max(1, Math.trunc(booth.limit) || 1);
    const earnedCount = Math.min(limit, Math.max(0, Math.trunc(ownVisits[booth.id] ?? 0)));
    const chip = stampChipFor(operatingStatusOf(booth));
    const hours = hoursOf?.(booth);
    if (limit > MAX_SLOTS_PER_BOOTH) {
      const count = Math.min(limit, Math.max(0, Math.trunc(ownVisits[booth.id] ?? 0)));
      slots.push({
        key: `${booth.id}:all`, boothId: booth.id, boothName: booth.name, position: 1, limit, earned: count > 0, first: true,
        chip: count >= limit ? null : chip, imageId: booth.stampImageId ?? null, compact: { count, limit },
        ...(hours ? { hours } : {}),
      });
      continue;
    }
    for (let index = 0; index < limit; index += 1) {
      const earned = index < earnedCount;
      slots.push({
        key: `${booth.id}:${index + 1}`,
        boothId: booth.id,
        boothName: booth.name,
        position: index + 1,
        limit,
        earned,
        first: index === 0,
        chip: earned ? null : chip,
        imageId: booth.stampImageId ?? null,
        ...(hours && index === 0 ? { hours } : {}),
      });
    }
  }
  return slots;
}

// Spoken description of one slot; the chip text is part of it so the status
// never depends on colour or on the visual chip alone.
// The booth's operating hours are read once, with its first slot.
export function stampSlotLabel(slot: StampSlot): string {
  const hours = slot.hours ? `, ${slot.hours.spoken}` : "";
  if (slot.compact) return `${slot.boothName} 스탬프 ${slot.compact.count}/${slot.compact.limit}, 획득 ${slot.compact.count}개${slot.chip ? `, ${slot.chip.label}` : ""}${hours}`;
  const count = slot.limit > 1 ? ` ${slot.position}/${slot.limit}` : "";
  return `${slot.boothName} 스탬프${count}, ${slot.earned ? "획득함" : `미획득, ${slot.chip?.label ?? ""}`}${hours}`;
}

export type StampAlertKind = "limit" | "ended";

// Why the server refused a visit with BOOTH_UNAVAILABLE (details.reason).
export type StampUnavailableReason = "CLOSED" | "WAITING" | "NOT_STARTED" | "ENDED" | "SOLD_OUT" | "INVALID_HOURS";

// Server refusals that have their own modal. Only a booth that is really over (closed, past its end, or out of
// stock) is 「스탬프 종료」; a booth that has not started or has unreadable hours, TICKET_INSUFFICIENT and any other
// code stay inline errors.
export function stampAlertFor(code: unknown, reason?: unknown): StampAlertKind | null {
  if (code === "BOOTH_LIMIT_REACHED") return "limit";
  if (code === "BOOTH_UNAVAILABLE" && (reason === "CLOSED" || reason === "ENDED" || reason === "SOLD_OUT")) return "ended";
  return null;
}

// Inline copy for refusals without a modal; null keeps the server's own message. A WAITING refusal says what the
// board's hours note says for that booth (the caller derives the note with the server's WAITING answer applied, so a
// board that has not polled the pause yet still says 「일시 중단」): a pause reads differently from a booth that has not
// opened yet, a WAITING booth past its end says so, and when the note cannot tell the two apart (no clock, or inside the
// clock uncertainty) the copy stays neutral instead of picking one.
export function stampUnavailableMessage(code: unknown, reason?: unknown, hoursNote?: string | null): string | null {
  if (code !== "BOOTH_UNAVAILABLE") return null;
  if (reason === "WAITING") {
    if (hoursNote === "일시 중단") return "운영이 잠시 중단된 부스입니다.";
    if (hoursNote === "운영 시간 지남") return "운영 시간이 지난 부스입니다.";
    if (hoursNote === "운영 준비 중" || hoursNote === "운영 시작 전") return "아직 운영 전인 부스입니다.";
    return "지금은 운영 대기 중인 부스입니다.";
  }
  if (reason === "NOT_STARTED") return "아직 운영 전인 부스입니다.";
  if (reason === "INVALID_HOURS") return "운영 시간을 확인할 수 없습니다. 현장 스태프에게 문의하세요.";
  return null;
}
