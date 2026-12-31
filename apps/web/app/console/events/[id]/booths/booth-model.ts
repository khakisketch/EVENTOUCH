// 부스 설정(부스 · 부스 지도 · 완주 경품)의 순수 모델: 행사에서 읽고, 답한 것을 서버가 받는 명령으로 바꾼다. 서버·화면을 부르지 않는다.
// 규칙은 server/commands/operations.js(updateBooth · deleteBooth · saveStampGoal · correctVisit)와 server/commands/booth-map.js에 있다.

import { boothHoursLine, boothOperatingStatus, boothScheduleTime } from "../../../../../lib/booth-availability";
import { boothModeOf } from "../../../../staff/staff-scope";
import type { Call } from "../operations/gate-model";

type Loose = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const object = (value: unknown): Loose => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : {});
const rows = (value: unknown): Loose[] => (Array.isArray(value) ? value : []).filter((item): item is Loose => typeof item === "object" && item !== null && !Array.isArray(item));

export const NAME_MAX = 60;
export const ZONE_MAX = 120;
export const LIMIT_MAX = 99;
export const TICKET_MAX = 99;
export const INITIAL_MAX = 999;
export const GOAL_MAX = 100;
export const PRIZE_MAX = 80;
export const REASON_MAX = 200;
/** 부스 창에 보이는 최근 방문 수. */
export const VISITS_SHOWN = 30;

export type BoothMode = "SELF" | "STAFF";
export type BoothStatus = "OPEN" | "WAITING" | "CLOSED";
export type TicketKind = "NONE" | "INCREASE" | "DECREASE";
export type BoothAnswers = {
  name: string; zone: string; mode: BoothMode | null; status: string;
  /** 준비한 수량. 0 = 정하지 않음. */ capacity: number; /** 한 사람이 찍을 수 있는 횟수. */ limit: number;
  ticketKind: TicketKind; ticketQty: number;
  /** 시간대가 붙은 시각, 없으면 "". */ startsAt: string; endsAt: string;
  /** 올린 스탬프 그림의 파일 id. null = 기본 그림. */ stampImage: string | null;
};
export type Booth = BoothAnswers & { id: string; mode: BoothMode; used: number };
export const newBooth = (): BoothAnswers => ({ name: "", zone: "", mode: null, status: "OPEN", capacity: 0, limit: 1, ticketKind: "INCREASE", ticketQty: 1, startsAt: "", endsAt: "", stampImage: null });

export type Visit = { id: string; boothId: string; name: string; at: string; undone: boolean; reason: string; delta: number | null; balance: number | null };
export type MapPoint = { boothId: string; x: number; y: number };
export type MapVersion = { version: number; fileId: string; points: MapPoint[] };
export type Goal = { count: number; prize: string; on: boolean };
export type BoothFacts = {
  stage: string; date: string; start: string; end: string;
  features: string[]; /** 「부스 사용」. */ using: boolean; /** 경품 지급이 켜져 있어야 완주 경품이 등록된다. */ rewarding: boolean;
  booths: Booth[];
  /** 방문 기록을 읽지 못하면 null(숫자를 지어내지 않는다). */ visits: Visit[] | null;
  visitors: { total: number; byBooth: Record<string, number> } | null;
  /** 예전에 지정해 둔 담당자(해제만 한다). */ keepers: Record<string, Array<{ id: string; accountId: string }>>;
  goal: Goal | null; ticketInitial: number;
  draft: MapVersion | null; published: MapVersion | null;
};

const pointsOf = (value: unknown): MapPoint[] => rows(value).flatMap((point) => (text(point.boothId) && typeof point.x === "number" && typeof point.y === "number" ? [{ boothId: text(point.boothId), x: point.x, y: point.y }] : []));
const versionOf = (value: unknown): MapVersion | null => {
  const map = object(value), fileId = text(object(map.image).fileId);
  return fileId && typeof map.version === "number" ? { version: map.version, fileId, points: pointsOf(map.points) } : null;
};
const whole = (value: unknown, fallback: number): number => (Number.isInteger(value) ? (value as number) : fallback);

export function boothFactsOf(event: Loose, workspace: Loose): BoothFacts {
  const features = (Array.isArray(event.features) ? event.features : []).filter((item): item is string => typeof item === "string");
  const booths = rows(workspace.booths).filter((booth) => text(booth.id)).map((booth): Booth => ({
    id: text(booth.id), name: text(booth.name), zone: text(booth.zone), mode: boothModeOf(booth, workspace.stampMode), status: text(booth.status) || "WAITING",
    capacity: Number(booth.capacity) || 0, limit: Number(booth.limit) || 1, used: Number(booth.used) || 0,
    ticketKind: booth.ticketKind === "INCREASE" || booth.ticketKind === "DECREASE" ? booth.ticketKind : "NONE",
    ticketQty: Number.isInteger(booth.ticketQty) && (booth.ticketQty as number) >= 1 && (booth.ticketQty as number) <= TICKET_MAX ? (booth.ticketQty as number) : 1,
    startsAt: text(booth.startsAt), endsAt: text(booth.endsAt), stampImage: text(object(booth.stampImage).fileId) || null,
  }));
  const keepers: BoothFacts["keepers"] = {};
  for (const item of rows(workspace.assignments)) {
    if (item.type === "BOOTH" && text(item.id) && text(item.accountId)) (keepers[text(item.targetId)] ??= []).push({ id: text(item.id), accountId: text(item.accountId) });
  }
  const readable = workspace.boothVisitsAvailable !== false;
  const visitors = object(workspace.boothVisitors);
  const goal = object(workspace.stampGoal), map = object(workspace.boothMap);
  return {
    stage: text(event.stage).toUpperCase(), date: text(event.date), start: text(event.start), end: text(event.end),
    features, using: features.includes("stamp"), rewarding: features.includes("reward"), booths, keepers,
    visits: readable ? rows(workspace.visits).map((visit) => ({
      id: text(visit.id), boothId: text(visit.boothId), name: text(visit.name), at: text(visit.at), undone: visit.corrected === true, reason: text(object(visit.correction).reason),
      delta: typeof visit.delta === "number" ? visit.delta : null, balance: typeof visit.balanceAfter === "number" ? visit.balanceAfter : null,
    })) : null,
    visitors: readable && typeof visitors.total === "number" ? { total: visitors.total, byBooth: object(visitors.byBooth) as Record<string, number> } : null,
    goal: text(goal.prize) ? { count: whole(goal.count, 1), prize: text(goal.prize), on: goal.enabled !== false } : null,
    ticketInitial: whole(workspace.ticketInitial, 0), draft: versionOf(map.draft), published: versionOf(map.published),
  };
}

export const boothName = (booth: { name: string }): string => booth.name || "이름 없는 부스";
export const MODE_CHOICES: ReadonlyArray<{ mode: BoothMode; title: string; note: string }> = [
  { mode: "SELF", title: "참가자가 QR 스캔", note: "부스에 붙인 QR을 참가자가 자기 휴대폰으로 찍습니다" },
  { mode: "STAFF", title: "스탭이 확인", note: "스탭이 「입장·퇴장」 화면에서 참가자 티켓을 찍습니다" },
];
export const modeWord = (mode: BoothMode | null): string => MODE_CHOICES.find((one) => one.mode === mode)?.title ?? "정해 주세요";
export const TICKET_CHOICES: ReadonlyArray<{ kind: TicketKind; title: string; note: string }> = [
  { kind: "INCREASE", title: "이용권을 줍니다", note: "찍을 때마다 참가자의 이용권이 늘어납니다" },
  { kind: "DECREASE", title: "이용권을 받습니다", note: "찍을 때마다 참가자의 이용권이 줄어듭니다. 모자라면 이용할 수 없습니다" },
  { kind: "NONE", title: "이용권과 상관없습니다", note: "스탬프만 찍어 줍니다" },
];
export const ticketWord = (kind: TicketKind, qty: number): string => (kind === "NONE" ? "상관없음" : `한 번에 ${qty}장 ${kind === "INCREASE" ? "주기" : "받기"}`);
export const capacityWord = (capacity: number): string => (capacity > 0 ? `${capacity.toLocaleString("ko-KR")}개` : "정하지 않음");
export const hoursWord = (booth: Pick<BoothAnswers, "startsAt" | "endsAt">): string => {
  const line = boothHoursLine({ ...booth, status: "OPEN" });
  return line.kind === "always" ? "행사 내내" : line.kind === "invalid" ? "시간을 다시 정해 주세요" : line.text;
};

export type BoothState = { word: string; tone: "ok" | "wait" | "neutral" | "danger"; /** 고쳐야 할 것. */ alert: string };
/** 줄에 보일 상태. 인증은 행사가 진행 중일 때만 되므로 시작 전과 끝난 뒤를 따로 말하고, 끝낸 부스와 시간이 지난 부스는 같은 말로 부른다. */
export function boothState(booth: Booth, now: number, stage: string): BoothState {
  if (stage === "ENDED" || stage === "ARCHIVED") return { word: "끝남", tone: "neutral", alert: "" };
  const status = boothOperatingStatus(booth, now);
  if (status === "운영 중" || status === "인증 시 시간 확인") {
    if (stage !== "LIVE") return { word: "준비됨", tone: "neutral", alert: "" };
    const left = booth.capacity > 0 ? booth.capacity - booth.used : Infinity;
    return { word: "운영 중", tone: "ok", alert: left <= Math.max(1, Math.floor(booth.capacity / 10)) ? `수량이 ${left}개 남았습니다. 다 나가면 더 받지 않습니다.` : "" };
  }
  if (status === "운영 예정") return { word: "시작 전", tone: "neutral", alert: "" };
  if (status === "운영 종료") return { word: "끝남", tone: "neutral", alert: "" };
  if (status === "운영 대기") return { word: "쉬는 중", tone: "neutral", alert: "" };
  if (status === "수량 소진") return { word: "수량 없음", tone: "wait", alert: "준비한 수량이 다 나가서 더 받지 않습니다. 더 받으려면 수량을 늘려 주세요." };
  return { word: "확인 필요", tone: "danger", alert: status === "상태 확인 필요" ? "부스 상태를 다시 정해야 받을 수 있습니다." : "운영 시간을 다시 정해야 받을 수 있습니다." };
}
/** 화면 제목 아래 한 줄. */
export function boothsLine(facts: BoothFacts, now: number): string {
  if (!facts.booths.length) return "";
  const open = facts.booths.filter((booth) => boothState(booth, now, facts.stage).word === "운영 중").length;
  const visits = facts.booths.reduce((sum, booth) => sum + booth.used, 0);
  return [`부스 ${facts.booths.length}곳${facts.stage === "LIVE" ? ` 중 ${open}곳 운영 중` : ""}`, facts.stage === "LIVE" || visits ? `방문 ${visits.toLocaleString("ko-KR")}회` : "", facts.visitors?.total ? `참가자 ${facts.visitors.total.toLocaleString("ko-KR")}명` : ""].filter(Boolean).join(" · ");
}
/** 지우기 전에 알릴 것. */
export const removeNotes = (facts: BoothFacts, booth: Booth): string[] => [
  booth.used ? `이미 받은 방문 기록 ${booth.used.toLocaleString("ko-KR")}회와 경품은 그대로 남습니다.` : "",
  facts.goal?.on && facts.goal.count > facts.booths.length - 1 ? `완주하려면 부스 ${facts.goal.count}곳을 돌아야 하는데 ${facts.booths.length - 1}곳만 남습니다. 지운 뒤 「완주 경품」에서 수를 낮춰 주세요.` : "",
  facts.keepers[booth.id]?.length ? "담당으로 지정해 둔 사람도 함께 풀립니다." : "",
].filter(Boolean);

/* 운영 시간: 화면에서는 한국 시간으로 적고, 저장할 때 시간대를 붙인다. 시간대가 없는 옛 값은 짐작해서 채우지 않는다. */
const SEOUL = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function timeField(value: string): string {
  const at = boothScheduleTime(value);
  if (at === null || !Number.isFinite(at)) return "";
  const parts = Object.fromEntries(SEOUL.formatToParts(at).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
const storedTime = (field: string): string => (field ? `${field.slice(0, 16)}:00+09:00` : "");
/** 적은 두 시각을 저장할 값으로. 그대로 둔 쪽은 초 단위까지 원래 값을 지킨다. 문장을 주면 고칠 것이 있다는 뜻이다. */
export function hoursFrom(booth: Pick<BoothAnswers, "startsAt" | "endsAt">, fields: { start: string; end: string }): { startsAt: string; endsAt: string } | string {
  if (!fields.start && !fields.end) return "시작이나 끝 중 하나는 적어 주세요.";
  const keep = (stored: string, field: string) => (field && timeField(stored) === field ? stored : storedTime(field));
  const next = { startsAt: keep(booth.startsAt, fields.start), endsAt: keep(booth.endsAt, fields.end) };
  const start = boothScheduleTime(next.startsAt), end = boothScheduleTime(next.endsAt);
  if (Number.isNaN(start) || Number.isNaN(end)) return "날짜와 시간을 모두 적어 주세요.";
  return start !== null && end !== null && start >= end ? "끝나는 시간이 시작보다 늦어야 합니다." : next;
}

/** 새로 만들거나(booth 없음) 고친다. 바뀐 것만 보내서, 방문이 있는 부스의 잠긴 값(인증 방식·이용권)을 건드리지 않는다. */
export function saveBoothCall(booth: Booth | null, answers: BoothAnswers): Call {
  const changed = <K extends keyof BoothAnswers>(key: K): boolean => !booth || booth[key] !== answers[key];
  return {
    command: "booth.save",
    payload: {
      name: answers.name, zone: answers.zone, status: answers.status, capacity: answers.capacity, limit: answers.limit,
      ...(changed("ticketKind") || changed("ticketQty") ? { ticketKind: answers.ticketKind, ticketQty: answers.ticketQty } : {}), ...(changed("mode") ? { authMode: answers.mode } : {}),
      ...(changed("startsAt") ? { startsAt: answers.startsAt } : {}), ...(changed("endsAt") ? { endsAt: answers.endsAt } : {}),
      ...(changed("stampImage") ? { stampImage: answers.stampImage ? { fileId: answers.stampImage } : null } : {}),
      ...(booth ? { id: booth.id, expectedBooth: {
        name: booth.name, zone: booth.zone, status: booth.status, capacity: booth.capacity, limit: booth.limit, startsAt: booth.startsAt, endsAt: booth.endsAt, ticketKind: booth.ticketKind, ticketQty: booth.ticketQty, stampImage: booth.stampImage,
      } } : {}),
    },
  };
}
export const statusCall = (booth: Booth, status: BoothStatus): Call => saveBoothCall(booth, { ...booth, status });
export const removeBoothCall = (booth: Booth): Call => ({ command: "booth.delete", payload: { id: booth.id, expectedName: booth.name } });
export const undoVisitCall = (visitId: string, reason: string): Call => ({ command: "booth.visit-correct", payload: { visitId, reason } });
export const usingCall = (facts: BoothFacts, on: boolean): Call => ({
  command: "event.features", payload: { features: on ? [...facts.features, "stamp"] : facts.features.filter((feature) => feature !== "stamp"), expectedFeatures: facts.features },
});

/* 부스 지도: 위치는 정할 때마다 초안에 저장하고, 「게시」해야 참가자 휴대폰에 나온다. */
export const placeOf = (map: MapVersion | null, boothId: string): MapPoint | null => map?.points.find((point) => point.boothId === boothId) ?? null;
const mapCall = (facts: BoothFacts, fileId: string, points: MapPoint[]): Call => ({ command: "booth.map.save", payload: { expectedDraftVersion: facts.draft?.version ?? 0, fileId, points } });
/** point가 null이면 지도에서 뺀다. */
export function placeCall(facts: BoothFacts, boothId: string, point: { x: number; y: number } | null): Call | null {
  if (!facts.draft || !facts.booths.some((booth) => booth.id === boothId)) return null;
  const others = facts.draft.points.filter((one) => one.boothId !== boothId && facts.booths.some((booth) => booth.id === one.boothId));
  return mapCall(facts, facts.draft.fileId, point ? [...others, { boothId, x: point.x, y: point.y }] : others);
}
/** 그림이 바뀌면 옛 위치는 맞지 않는다. 비우고 새로 정한다. */
export const pictureCall = (facts: BoothFacts, fileId: string): Call => mapCall(facts, fileId, facts.draft?.fileId === fileId ? facts.draft.points : []);
export const publishMapCall = (facts: BoothFacts): Call => ({ command: "booth.map.publish", payload: { expectedDraftVersion: facts.draft?.version ?? 0 } });
export const unpublishMapCall = (facts: BoothFacts): Call => ({ command: "booth.map.unpublish", payload: { expectedPublishedVersion: facts.published?.version ?? 0 } });
/** 참가자 화면에 나오는 지도가 지금 고친 것과 같은지. */
export function mapIsOut({ draft, published }: Pick<BoothFacts, "draft" | "published">): boolean {
  if (!draft || !published || draft.fileId !== published.fileId || draft.points.length !== published.points.length) return false;
  return draft.points.every((point) => { const out = placeOf(published, point.boothId); return out !== null && Math.abs(out.x - point.x) < 1e-6 && Math.abs(out.y - point.y) < 1e-6; });
}

/* 완주 경품. */
export type GoalAnswers = { count: string; prize: string; initial: string; on: boolean };
export const goalAnswers = (facts: BoothFacts): GoalAnswers => ({ count: String(facts.goal?.count ?? Math.max(1, facts.booths.length)), prize: facts.goal?.prize ?? "", initial: String(facts.ticketInitial), on: facts.goal?.on === true });
export type GoalChange = { /** 완주 기준·경품·켜기가 바뀌었는지. */ goal: Goal | null; /** 처음에 주는 이용권이 바뀌었으면 그 수. */ initial: number | null };
/** 적은 것 중 바뀐 것만. 문장을 주면 고칠 것이 있다는 뜻이다. */
export function goalChange(facts: BoothFacts, answers: GoalAnswers): GoalChange | string {
  const count = Number(answers.count), initial = Number(answers.initial), prize = answers.prize.trim();
  if (answers.on && (!answers.count || count < 1 || count > GOAL_MAX)) return `돌아야 하는 부스 수는 1곳에서 ${GOAL_MAX}곳 사이로 적어 주세요.`;
  if (answers.on && !prize) return "완주한 사람에게 줄 경품을 적어 주세요.";
  if (!answers.initial || initial > INITIAL_MAX) return `처음에 주는 이용권은 0장에서 ${INITIAL_MAX}장 사이로 적어 주세요.`;
  const same = answers.on ? facts.goal?.on === true && facts.goal.count === count && facts.goal.prize === prize : facts.goal?.on !== true;
  return { goal: same ? null : { count: answers.on ? count : facts.goal?.count ?? 1, prize: answers.on ? prize : facts.goal?.prize ?? "", on: answers.on }, initial: initial === facts.ticketInitial ? null : initial };
}
/** 이용권만 바꿔도 지금의 완주 기준을 함께 보낸다. 그래야 응답만 보고 저장된 것을 확인할 수 있다(operator-context). */
export function goalCall(facts: BoothFacts, { goal, initial }: GoalChange): Call {
  const kept = goal ?? facts.goal;
  return { command: "stamp.goal.save", payload: { ...(kept ? { count: kept.count, prize: kept.prize, enabled: kept.on } : { prize: "" }), ...(initial === null ? {} : { ticketInitial: initial }) } };
}
