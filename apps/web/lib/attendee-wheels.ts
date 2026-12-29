// 참가자가 보는 룰렛들(owner 2026-12-29: 「룰렛을 많이 만들어도 된다」). 공개 읽기(server/public-events.js)만 읽는다.
// 예전부터 있던 룰렛은 rouletteView와 roulette(내 결과)에 있고 id가 빈 글자다. 더 만든 룰렛은 roulettes에 이름·내 결과와 함께 하나씩 있다.
// 룰렛이 몇 개든 참가자 화면은 이 목록 하나만 본다.

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const time = (value: unknown): string | null => (typeof value === "string" ? value : null);

export type WheelPrize = { id: string; tier: number; label: string; noReward?: boolean };
export type WheelResult = { tier: number; label: string; at: string; noReward?: boolean; /** 받은 경품(rewards)의 id. 꽝에는 없다. */ rewardId?: string };
export type AttendeeWheel = {
  id: string; name: string;
  status: "DRAFT" | "OPEN" | "CLOSED";
  /** 지금 돌릴 수 있다: 열려 있고, 시간 안이고, 경품이 남았다. */ open: boolean;
  /** 돌린 사람이 있고 끝났다(닫음 · 경품 소진 · 시간 지남). */ ended: boolean;
  startsAt: string | null; endsAt: string | null; scheduleNeedsReview: boolean;
  prizes: WheelPrize[];
  /** 내가 돌린 결과. */ result: WheelResult | null;
};

/** 서버가 돌려준 결과 한 건(공개 읽기와 roulette.spin의 답이 같은 모양이다). */
export function wheelResult(value: unknown): WheelResult | null {
  const item = record(value);
  return item && typeof item.tier === "number" ? { tier: item.tier, label: text(item.label), at: text(item.at), ...(item.noReward === true ? { noReward: true as const } : {}), ...(text(item.rewardId) ? { rewardId: text(item.rewardId) } : {}) } : null;
}

/** 서버 publicWheel 한 건. */
export function wheelView(id: string, view: Loose, result: unknown): AttendeeWheel {
  return {
    id, name: text(view.name).trim(),
    status: view.status === "OPEN" || view.status === "DRAFT" ? view.status : "CLOSED",
    open: view.open === true, ended: view.ended === true,
    startsAt: time(view.startsAt), endsAt: time(view.endsAt), scheduleNeedsReview: view.scheduleNeedsReview === true,
    prizes: (Array.isArray(view.prizes) ? view.prizes : []).flatMap((value): WheelPrize[] => {
      const prize = record(value);
      if (!prize || typeof prize.id !== "string" || typeof prize.label !== "string") return [];
      return [{ id: prize.id, tier: typeof prize.tier === "number" ? prize.tier : 0, label: prize.label, ...(prize.noReward === true ? { noReward: true as const } : {}) }];
    }),
    result: wheelResult(result),
  };
}

export function attendeeWheels(workspace: Loose): AttendeeWheel[] {
  const first = record(workspace.rouletteView);
  const more = Array.isArray(workspace.roulettes) ? workspace.roulettes.map(record) : [];
  return [
    ...(first ? [wheelView("", first, workspace.roulette)] : []),
    ...more.flatMap((item) => (item && text(item.id) ? [wheelView(text(item.id), item, item.result)] : [])),
  ];
}

/** 콘솔의 말 그대로다(2026-12-29): 진행 중 → open, 끝남 → ended, 열었지만 시간이 되지 않았다 → waiting. 만들기만 하고 열지 않은 것은 null이다. */
export function wheelState(item: Pick<AttendeeWheel, "status" | "open" | "ended" | "prizes">): "open" | "waiting" | "ended" | null {
  if (item.open) return "open";
  if (item.ended) return "ended";
  return item.status === "OPEN" && item.prizes.length > 0 ? "waiting" : null;
}

/** 주소가 가리키는 룰렛(id). 가리키는 것이 없으면(null) 지금 돌릴 수 있는 것, 없으면 열었던 것, 그것도 없으면 첫 번째 것이다. */
export function wheelToShow(wheels: readonly AttendeeWheel[], id: string | null): AttendeeWheel | null {
  if (id !== null) return wheels.find((item) => item.id === id) ?? null;
  return wheels.find((item) => item.open) ?? wheels.find((item) => wheelState(item) !== null) ?? wheels[0] ?? null;
}
