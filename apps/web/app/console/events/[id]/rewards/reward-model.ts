// 경품 지급의 순수 모델: 받을 사람, 어디서 당첨됐는지, 지금 할 일, 처리 기록. 서버·화면을 부르지 않는다.
// 무엇이 「지급 대기」이고 무엇이 「확인 필요」인지는 행사 홈과 같은 규칙(lib/reward-status.ts)으로 센다.

import { rewardBucket, rewardParticipantIssue, type RewardIssue } from "../../../../../lib/reward-status";
import { whenWords } from "../../../../../lib/when-words";

type Loose = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const idOf = (value: unknown): string => (typeof value === "string" || Number.isSafeInteger(value) ? String(value) : "");
const row = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);
const rows = (value: unknown): Loose[] => (Array.isArray(value) ? value.map(row).filter((item): item is Loose => item !== null) : []);

/** 지금 할 일: hand 건네고 수령 처리 · pick 업체에서 받을 사람 정하기 · blocked 받을 사람의 참가 상태 확인 · gift 연결되지 않은 기프티콘 */
export type PrizeState = "hand" | "pick" | "blocked" | "gift" | "received" | "cancelled" | "odd";
export type PrizeGroup = "waiting" | "attention" | "received" | "cancelled";
export type Prize = {
  id: string; state: PrizeState; group: PrizeGroup; issue: RewardIssue; /** 받을 사람의 참가자 번호. 아직 정하지 않은 업체 경품은 빈 글자. */ personId: string;
  /** 받을 사람 이름. 아직 정하지 않은 업체 경품은 업체 이름. */ who: string; /** 문장에 쓰는 이름: 「강수아님」, 업체면 「가온테크」. */ owner: string; /** 참가자 명단에 있는 사람인지. */ known: boolean;
  /** 당첨된 업체(개인 당첨이면 받을 사람의 소속). */ company: string;
  prize: string; /** 어디서 받았는지: 「경품 추첨」·「부스 완주」·「룰렛」·「직접 등록」. */ from: string; kind: "draw" | "roulette" | "stamp" | "own";
  at: string; claimAt: string; assignedAt: string; undone: Array<{ at: string; reason: string; claimAt: string }>; /** 추첨에서 자리에 없어 당첨을 취소한 시각. */ absentAt: string;
  /** 부스 완주가 취소된 경품: 수령을 취소해도 다시 줄 수 없다. */ broken: boolean; failed: boolean;
};
export type PrizePerson = { id: string; name: string; company: string; /** 연락처 끝 네 자리(이름이 같은 사람을 가릴 때). */ tail: string };
/** 티켓의 주인. 참가 상태가 온전하지 않으면 issue에 까닭이 있다. */
export type TicketOwner = PrizePerson & { issue: RewardIssue };
export type PrizeFacts = {
  stage: string; prizes: Prize[]; /** 참가 확정된 사람(업체 경품을 받을 수 있는 사람). */ people: PrizePerson[];
  /** 지금 쓰는 티켓 번호 → 그 사람. 티켓을 다시 발급하면 옛 번호는 여기에 없다. */ owners: ReadonlyMap<string, TicketOwner>;
};

const ORDER: readonly PrizeGroup[] = ["attention", "waiting", "received", "cancelled"];
const later = (a: string, b: string): number => (Date.parse(b) || 0) - (Date.parse(a) || 0);

export function prizeFactsOf(event: Loose, workspace: Loose): PrizeFacts {
  const people = new Map<string, Loose[]>();
  for (const person of rows(workspace.participants)) {
    const id = idOf(person.id);
    if (id) people.set(id, [...(people.get(id) ?? []), person]);
  }
  const draws = new Map(rows(workspace.drawPrograms).map((program) => [text(program.id), program]));
  // 룰렛의 이름. 예전부터 있던 하나는 id가 없다(server/roulette-wheels.js).
  const wheels = new Map([["", text(row(workspace.rouletteConfig)?.name)], ...rows(workspace.roulettes).map((wheel): [string, string] => [text(wheel.id), text(wheel.name)])]);
  const prizes = rows(workspace.rewards).flatMap((item): Prize[] => {
    const id = text(item.id);
    if (!id) return [];
    const status = text(item.status);
    const source = row(item.source);
    const personId = idOf(item.participantId);
    const found = people.get(personId) ?? [];
    const issue = rewardParticipantIssue(found);
    const company = text(item.company).trim();
    const picking = status === "PENDING" && !personId && Boolean(company);
    const bucket = rewardBucket(status, issue);
    const done = status === "RECEIVED" || status === "CANCELLED";
    const kind = source?.kind === "draw" || source?.kind === "roulette" || source?.kind === "stamp" ? source.kind : "own";
    const draw = kind === "draw" ? draws.get(text(source?.programId)) : undefined;
    const winners = Array.isArray(draw?.winners) ? (draw.winners as unknown[]) : [];
    const name = text(found[0]?.name).trim();
    const who = name || company || "명단에 없는 사람";
    return [{
      id, personId, issue: done || picking ? "" : issue,
      state: status === "RECEIVED" ? "received" : status === "CANCELLED" ? "cancelled" : picking ? "pick" : issue ? "blocked"
        : item.method === "GIFT" ? "gift" : status === "READY" || status === "FAILED" ? "hand" : "odd",
      group: bucket === "done" ? (status === "RECEIVED" ? "received" : "cancelled") : bucket,
      who, owner: name ? `${name}님` : who, known: found.length > 0, company: company || text(found[0]?.company).trim(),
      prize: text(item.name).trim() || "이름 없는 경품", kind, from: kind === "draw" ? text(draw?.name).trim() || "추첨" : kind === "roulette" ? wheels.get(text(source?.rouletteId)) || "룰렛" : kind === "stamp" ? "부스 완주" : "직접 등록",
      at: text(item.at), claimAt: text(row(item.claim)?.at), assignedAt: text(item.assignedAt), absentAt: text(row(row(winners[Number(source?.winnerIndex)])?.cancelled)?.at),
      undone: rows(item.history).filter((entry) => entry.kind === "unreceive").map((entry) => ({ at: text(entry.at), reason: text(entry.reason), claimAt: text(row(entry.claim)?.at) })),
      broken: item.goalInvalidated === true, failed: status === "FAILED",
    }];
  });
  // 먼저 풀어야 할 것, 건넬 것, 끝난 것 차례. 같은 칸에서는 새것이 위에 온다.
  prizes.sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || later(a.claimAt || a.at, b.claimAt || b.at));
  const owners = new Map<string, TicketOwner>();
  const known: PrizePerson[] = [];
  for (const found of people.values()) {
    const issue = rewardParticipantIssue(found);
    const one: PrizePerson = { id: idOf(found[0].id), name: text(found[0].name).trim() || "이름 없음", company: text(found[0].company).trim(), tail: text(found[0].phone).replace(/\D/gu, "").slice(-4) };
    if (!issue) known.push(one);
    for (const person of found) if (text(person.ticket)) owners.set(text(person.ticket), { ...one, issue });
  }
  return { stage: text(event.stage).toUpperCase(), prizes, people: known, owners };
}

/** 이름 아래 한 줄: 「무선 이어폰 · 경품 추첨」. 추첨 이름이 곧 경품 이름이면 한 번만 적는다. */
export const prizeWords = (prize: Prize): string => (prize.prize === prize.from ? prize.prize : `${prize.prize} · ${prize.from}`);

const ISSUE: Record<Exclude<RewardIssue, "">, string> = {
  cancelled: "참가를 취소한 사람입니다", conflict: "신청 상태와 취소 기록이 서로 다릅니다", unapproved: "아직 참가 확정되지 않았습니다", missing: "참가자 명단에서 찾을 수 없습니다",
};
/** 바로 건넬 수 없는 까닭. 없으면 빈 글자. */
export const blockWords = (prize: Prize): string =>
  prize.state === "blocked" && prize.issue ? ISSUE[prize.issue] : prize.state === "pick" ? "이 업체에서 누가 받을지 정해 주세요" : prize.state === "gift" ? "기프티콘은 아직 보낼 수 없습니다"
    : prize.state === "odd" ? "처리 상태를 알 수 없는 경품입니다" : prize.failed ? "지급에 실패했습니다. 다시 처리해 주세요" : "";

const flat = (value: string) => value.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/\s+/gu, "");
export const findPrizes = (prizes: readonly Prize[], words: string): Prize[] => {
  const wanted = flat(words);
  return wanted ? prizes.filter((prize) => [prize.who, prize.company, prize.prize, prize.from].some((value) => flat(value).includes(wanted))) : [...prizes];
};

/** 이 업체 경품을 받을 수 있는 사람. 서버도 소속이 똑같은 참가 확정자만 받는다. */
export const pickable = (facts: PrizeFacts, prize: Prize): PrizePerson[] =>
  facts.people.filter((person) => person.company === prize.company).sort((a, b) => a.name.localeCompare(b.name, "ko-KR"));

/** 찍은 QR에서 티켓 번호만 꺼낸다. 서버(commands/shared.ts ticketCode)와 같은 규칙이다. */
export function ticketOf(scanned: string): string {
  const raw = scanned.trim().slice(0, 2048);
  return raw.includes("ticket=") ? new URLSearchParams(raw.slice(raw.indexOf("?") + 1)).get("ticket") || raw : raw;
}

export type Handout = {
  owner: TicketOwner; /** 바로 건넬 것. */ ready: Prize[]; /** 이 사람의 업체가 당첨됐고 아직 받을 사람을 정하지 않은 것. */ picks: Prize[];
  received: Prize[]; /** 줄 수 없는 것(취소, 기프티콘, 참가 상태 확인). */ held: Prize[];
};
/** 티켓을 찍은 사람에게 지금 줄 것. 이 행사에서 쓰는 티켓이 아니면 null. */
export function handoutOf(facts: PrizeFacts, scanned: string): Handout | null {
  const owner = facts.owners.get(ticketOf(scanned));
  if (!owner) return null;
  const mine = facts.prizes.filter((prize) => prize.personId === owner.id);
  return {
    owner, ready: mine.filter((prize) => prize.state === "hand"), received: mine.filter((prize) => prize.state === "received"),
    held: mine.filter((prize) => prize.state !== "hand" && prize.state !== "received"),
    picks: owner.issue || !owner.company ? [] : facts.prizes.filter((prize) => prize.state === "pick" && prize.company === owner.company),
  };
}

/** 이 행사에서 찾지 못한 QR: 무엇이 잘못됐고 무엇을 해 달라고 할지. */
export function strangeTicket(scanned: string, eventId: string): { title: string; sub: string } {
  const event = /^ET:([^:]+):T-/u.exec(ticketOf(scanned))?.[1];
  if (!event) return { title: "참가자 티켓이 아닙니다", sub: "휴대폰에서 이 행사의 티켓을 열어 달라고 해 주세요." };
  return event === eventId ? { title: "이제 쓰지 않는 티켓입니다", sub: "티켓을 다시 발급받은 사람입니다. 휴대폰에서 티켓을 새로 열어 달라고 해 주세요." }
    : { title: "다른 행사의 티켓입니다", sub: "이 행사의 티켓을 보여 달라고 해 주세요." };
}

/** 처리 기록: 언제 당첨됐고, 언제 건넸고, 왜 되돌렸는지. */
export function prizeHistory(prize: Prize, now: Date | number = Date.now()): Array<{ key: string; title: string; note: string }> {
  const when = (at: string) => whenWords(at, now) || "시각을 알 수 없음";
  return [
    { key: "at", title: prize.kind === "own" ? "경품을 등록했습니다" : prize.kind === "stamp" ? "부스를 완주했습니다" : `「${prize.from}」에 당첨됐습니다`, note: when(prize.at) },
    ...(prize.assignedAt ? [{ key: "who", title: "받을 사람을 정했습니다", note: when(prize.assignedAt) }] : []),
    ...prize.undone.flatMap((entry, index) => [
      ...(entry.claimAt ? [{ key: `claim-${index}`, title: "수령 처리했습니다", note: when(entry.claimAt) }] : []),
      { key: `undo-${index}`, title: "수령을 취소했습니다", note: [when(entry.at), entry.reason].filter(Boolean).join(" · ") },
    ]),
    ...(prize.state === "received" ? [{ key: "claim", title: "수령 처리했습니다", note: when(prize.claimAt) }] : []),
    ...(prize.state !== "cancelled" ? [] : prize.absentAt ? [{ key: "cancel", title: "자리에 없어 당첨을 취소했습니다", note: when(prize.absentAt) }]
      : [{ key: "cancel", title: "경품을 취소했습니다", note: prize.broken ? "부스 방문 기록이 취소되어 완주가 아닙니다" : "" }]),
  ];
}
