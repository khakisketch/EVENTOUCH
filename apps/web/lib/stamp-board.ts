// Pure layout for the attendee stamp board (부스 이용 인증).
// Slots follow booth order; each stamp booth contributes `limit` slots (its
// per-person count). Gacha booths (ticketKind DECREASE) spend tickets and are
// not stamps, so they never take a slot.

export type StampChipTone = "open" | "waiting" | "closed" | "unknown";
export type StampChip = { label: "진행중" | "대기중" | "종료" | "확인중"; tone: StampChipTone };

export type StampBoardBooth = {
  id: string;
  name: string;
  limit: number;
  ticketKind: "NONE" | "INCREASE" | "DECREASE";
  stampImageId?: string | null;
};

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
): StampSlot[] {
  const slots: StampSlot[] = [];
  for (const booth of booths) {
    if (!isStampBooth(booth)) continue;
    const limit = Math.max(1, Math.trunc(booth.limit) || 1);
    const earnedCount = Math.min(limit, Math.max(0, Math.trunc(ownVisits[booth.id] ?? 0)));
    const chip = stampChipFor(operatingStatusOf(booth));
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
      });
    }
  }
  return slots;
}

// Spoken description of one slot; the chip text is part of it so the status
// never depends on colour or on the visual chip alone.
export function stampSlotLabel(slot: StampSlot): string {
  const count = slot.limit > 1 ? ` ${slot.position}/${slot.limit}` : "";
  return `${slot.boothName} 스탬프${count}, ${slot.earned ? "획득함" : `미획득, ${slot.chip?.label ?? ""}`}`;
}

export type StampAlertKind = "limit" | "ended";

// Server refusals that have their own modal. TICKET_INSUFFICIENT and any other
// code stay inline errors. A booth that has not started yet (대기중) is not an
// ended mission, so it also stays inline.
export function stampAlertFor(code: unknown, boothChip: StampChip | null): StampAlertKind | null {
  if (code === "BOOTH_LIMIT_REACHED") return "limit";
  if (code === "BOOTH_UNAVAILABLE" && boothChip && boothChip.tone !== "waiting") return "ended";
  return null;
}
