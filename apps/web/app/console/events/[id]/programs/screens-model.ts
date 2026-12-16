// 독립 스크린(콘솔) 순수 모델: 목록 읽기 모양, 연결 상태 분류, 화면 내용 선택지와 명령 본문, 결과 매핑.
// 새 명령 모양은 서버(server/commands/screens.js)가 정본이고, 여기는 그 입력·응답을 화면 말로 바꾸기만 한다.
// 프로그램 장면 선택지는 대형 화면과 같은 live-schedule의 displayChoices/displayPayload를 그대로 쓴다.

import { currentDisplayLabel, displayChoices, displayPayload, type LiveDisplay, type LiveDisplayOptions } from "../live/live-schedule";

export const SCREEN_NAME_MAX = 40;
export const CHECKIN_SECONDS = [5, 10, 15, 20, 25, 30] as const;
export const CHECKIN_SECONDS_DEFAULT = 10;

export type ScreenContent =
  | { kind: "follow" | "rotation" | "welcome" | "timetable" | "attendance" }
  | { kind: "program"; display: Record<string, unknown> }
  | { kind: "checkins"; deskId: string; showSeconds: number };

export type ScreenPresenceState = "connected" | "lost" | "never" | "revoked";

export type ConsoleScreen = {
  id: string;
  name: string;
  content: ScreenContent;
  revision: number;
  generation: number;
  revokedAt: string | null;
  presence: { state: ScreenPresenceState; connected: boolean; lastSeenAt: string | null; lastTransport: "sse" | "poll" | null };
};

export type ScreenPublicPolicy = {
  name: "none" | "masked" | "full";
  company: boolean;
  confirmedAt: string | null;
  revision: number;
};

export type ScreensView = {
  screens: ConsoleScreen[];
  screenPublic: ScreenPublicPolicy;
};

export type ScreenDesk = { id: string; name: string; action: "IN" | "OUT" };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

const STATES = new Set<ScreenPresenceState>(["connected", "lost", "never", "revoked"]);
const CONTENT_KINDS = new Set(["follow", "rotation", "welcome", "timetable", "attendance", "program", "checkins"]);

function parseContent(value: unknown): ScreenContent {
  const item = record(value);
  const kind = text(item?.kind);
  if (!item || !CONTENT_KINDS.has(kind)) return { kind: "welcome" };
  if (kind === "program") return { kind, display: record(item.display) ?? {} };
  if (kind === "checkins") return { kind, deskId: text(item.deskId), showSeconds: Number.isInteger(item.showSeconds) ? Number(item.showSeconds) : CHECKIN_SECONDS_DEFAULT };
  return { kind } as ScreenContent;
}

/** `GET /api/events/:id/screens` → a view the panel can trust, or null when the answer is not the contract. */
export function parseScreensView(value: unknown): ScreensView | null {
  const root = record(value);
  if (!root || !Array.isArray(root.screens)) return null;
  const screens: ConsoleScreen[] = [];
  for (const entry of root.screens) {
    const item = record(entry);
    if (!item || typeof item.id !== "string" || !item.id || !Number.isSafeInteger(item.revision) || !Number.isSafeInteger(item.generation)) return null;
    const presence = record(item.presence);
    const state = text(presence?.state) as ScreenPresenceState;
    screens.push({
      id: item.id,
      name: text(item.name),
      content: parseContent(item.content),
      revision: Number(item.revision),
      generation: Number(item.generation),
      revokedAt: typeof item.revokedAt === "string" ? item.revokedAt : null,
      presence: {
        state: STATES.has(state) ? state : "never",
        connected: presence?.connected === true,
        lastSeenAt: typeof presence?.lastSeenAt === "string" ? presence.lastSeenAt : null,
        lastTransport: presence?.lastTransport === "sse" || presence?.lastTransport === "poll" ? presence.lastTransport : null,
      },
    });
  }
  const policy = record(root.screenPublic);
  const name = text(policy?.name);
  return {
    screens,
    screenPublic: {
      name: name === "masked" || name === "full" ? name : "none",
      company: policy?.company === true,
      confirmedAt: typeof policy?.confirmedAt === "string" ? policy.confirmedAt : null,
      revision: Number.isSafeInteger(policy?.revision) ? Number(policy?.revision) : 0,
    },
  };
}

const CLOCK = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

/** HH:MM:SS in the venue's clock; "" when the instant is unknown. */
export function clockLabel(iso: string | null): string {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(at) ? CLOCK.format(at) : "";
}

export type PresenceChip = { tone: "ok" | "wait" | "neutral"; label: string; /** 전원·화면 상태가 아님을 알리는 한 줄. */ hint: string };

/** 연결됨은 서버와 브라우저가 최근 정상 통신했다는 뜻일 뿐이다(기획서 6.2): 전원이나 실제 출력은 보장하지 않는다. */
export function presenceChip(screen: Pick<ConsoleScreen, "presence" | "revokedAt">): PresenceChip {
  if (screen.revokedAt || screen.presence.state === "revoked") return { tone: "neutral", label: "접근 해제됨", hint: "주소가 해제되어 접속할 수 없습니다" };
  if (screen.presence.state === "connected") return { tone: "ok", label: "연결됨", hint: "최근 통신이 있었다는 뜻이며 전원·화면 상태는 아닙니다" };
  if (screen.presence.state === "lost") {
    const at = clockLabel(screen.presence.lastSeenAt);
    return { tone: "wait", label: at ? `끊김 · 마지막 통신 ${at}` : "끊김", hint: "통신이 끊겼습니다. 전원·화면 상태는 알 수 없습니다" };
  }
  return { tone: "neutral", label: "미접속", hint: "아직 이 주소로 접속한 기기가 없습니다" };
}

export function connectedCount(screens: ConsoleScreen[]): number {
  return screens.filter((screen) => !screen.revokedAt && screen.presence.state === "connected").length;
}

/** 대형 화면을 따라가는 독립 스크린 수(행사 화면 탭의 한 줄). */
export function followingCount(screens: ConsoleScreen[]): number {
  return screens.filter((screen) => screen.content.kind === "follow").length;
}

const FIXED_LABELS: Record<string, string> = {
  follow: "행사 대형 화면과 같게",
  welcome: "환영·대기",
  rotation: "자동 순환",
  timetable: "타임테이블",
  attendance: "입장 현황",
};

export function deskContentLabel(deskName: string): string {
  return `데스크 체크인 결과 · ${deskName}`;
}

/** 목록·확인 문장에 쓰는 화면 내용 이름. */
export function contentLabel(content: ScreenContent, options: LiveDisplayOptions, desks: ScreenDesk[]): string {
  if (content.kind === "checkins") {
    const desk = desks.find((item) => item.id === content.deskId);
    return `${desk ? deskContentLabel(desk.name) : "데스크 체크인 결과 · 없는 데스크"} · ${content.showSeconds}초`;
  }
  if (content.kind === "program") {
    const display = content.display;
    const live: LiveDisplay = { type: text(display.type) || "idle", moduleId: text(display.moduleId), noticeId: text(display.noticeId), drawId: text(display.drawId) };
    if (display.ready === true) return "추첨 준비 화면";
    return currentDisplayLabel(live, options);
  }
  return FIXED_LABELS[content.kind] ?? "알 수 없는 내용";
}

export type ContentChoice = { value: string; label: string; group: "fixed" | "desk" | "program" };

/**
 * 고를 수 있는 화면 내용. 프로그램 장면은 대형 화면 선택지(displayChoices)를 그대로 쓰되, 자동 순환은
 * 독립 스크린의 「자동 순환」과 같으므로 「idle|」는 뺀다.
 */
export function contentChoices(options: LiveDisplayOptions, desks: ScreenDesk[]): ContentChoice[] {
  const fixed: ContentChoice[] = (["follow", "welcome", "rotation", "timetable", "attendance"] as const)
    .map((kind) => ({ value: `${kind}|`, label: FIXED_LABELS[kind], group: "fixed" as const }));
  const deskChoices: ContentChoice[] = desks.map((desk) => ({ value: `checkins|${desk.id}`, label: deskContentLabel(desk.name), group: "desk" as const }));
  const program: ContentChoice[] = displayChoices(options)
    .filter((choice) => choice.value !== "idle|")
    .map((choice) => ({ value: choice.value, label: choice.label, group: "program" as const }));
  return [...fixed, ...deskChoices, ...program];
}

export function checkinSeconds(value: unknown): number {
  const seconds = Number(value);
  return (CHECKIN_SECONDS as readonly number[]).includes(seconds) ? seconds : CHECKIN_SECONDS_DEFAULT;
}

/** The `content` of screen.content.set for one picker value, or null when the choice cannot be built. */
export function contentPayload(choice: string, showSeconds: number = CHECKIN_SECONDS_DEFAULT): ScreenContent | null {
  const [type, target] = choice.split("|");
  if (type === "follow" || type === "welcome" || type === "rotation" || type === "timetable" || type === "attendance") return { kind: type };
  if (type === "checkins") return target ? { kind: "checkins", deskId: target, showSeconds: checkinSeconds(showSeconds) } : null;
  const display = displayPayload(choice);
  return display && display.type !== "idle" ? { kind: "program", display } : null;
}

/** 이름 앞뒤 공백을 걷어 낸 서버 규칙(1~40자). 틀리면 이유를 말한다. */
export function screenNameIssue(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "스크린 이름을 입력하세요.";
  if (name.length > SCREEN_NAME_MAX) return `스크린 이름은 ${SCREEN_NAME_MAX}자 이하로 입력하세요.`;
  return null;
}

export function nextScreenName(screens: ConsoleScreen[]): string {
  const taken = new Set(screens.map((screen) => screen.name));
  for (let index = screens.length + 1; index < screens.length + 200; index += 1) {
    const name = `스크린 ${index}`;
    if (!taken.has(name)) return name;
  }
  return "스크린";
}

/** 확인한 순간 화면이 가진 revision: 서버가 그사이 바뀐 스크린은 건너뛴다. */
export function expectedRevisions(screens: ConsoleScreen[], ids: string[]): Record<string, number> {
  const wanted = new Set(ids);
  return Object.fromEntries(screens.filter((screen) => wanted.has(screen.id)).map((screen) => [screen.id, screen.revision]));
}

export type ScreenWrite =
  | { command: "screen.create"; payload: { name: string } }
  | { command: "screen.update"; payload: { id: string; name: string; expectedRevision: number } }
  | { command: "screen.delete"; payload: { ids: string[]; expected: Record<string, number> } }
  | { command: "screen.reissue"; payload: { id: string; expectedGeneration: number } }
  | { command: "screen.revoke"; payload: { id: string; expectedGeneration: number } }
  | { command: "screen.content.set"; payload: { targets: string[] | "all"; expected: Record<string, number>; content: ScreenContent } }
  | { command: "screen.publicFields"; payload: { name: string; company: boolean; noticeConfirmed: boolean; expectedRevision: number } };

export function contentSetWrite(targets: string[] | "all", screens: ConsoleScreen[], content: ScreenContent): ScreenWrite {
  const ids = targets === "all" ? screens.map((screen) => screen.id) : targets;
  return { command: "screen.content.set", payload: { targets, expected: expectedRevisions(screens, ids), content } };
}

export type ResultOutcome = "applied" | "changed" | "gone";
export type ResultRow = { id: string; name: string; outcome: ResultOutcome; label: string };

const OUTCOME_LABEL: Record<ResultOutcome, string> = { applied: "적용됨", changed: "바뀌어 건너뜀", gone: "없음" };

/** screen.content.set·screen.delete의 대상별 결과를, 확인 때 본 이름과 함께 한 줄씩. */
export function resultRows(value: unknown, names: Record<string, string>): ResultRow[] {
  const list = Array.isArray(record(value)?.results) ? (record(value)?.results as unknown[]) : [];
  return list.flatMap((entry) => {
    const item = record(entry);
    if (!item || typeof item.id !== "string") return [];
    const outcome: ResultOutcome = item.applied === true ? "applied" : item.code === "GONE" ? "gone" : "changed";
    return [{ id: item.id, name: names[item.id] ?? "(이름 모름)", outcome, label: OUTCOME_LABEL[outcome] }];
  });
}

export function resultSummary(rows: ResultRow[]): string {
  const applied = rows.filter((row) => row.outcome === "applied").length;
  return `${rows.length}대 중 ${applied}대에 적용했습니다.`;
}

/** 주소는 발급·재발급 응답에서 한 번만 온다. 재전송 응답에는 없다. */
export function issuedAddress(value: unknown, fallbackOrigin: string): { url: string } | null {
  const access = record(record(value)?.access);
  const token = text(access?.token);
  if (!token || !/^[A-Za-z0-9_-]{20,}$/.test(token)) return null;
  const base = text(access?.publicBase) || fallbackOrigin;
  try {
    return { url: new URL(`${base.replace(/\/+$/, "")}/display/${token}`).href };
  } catch {
    return null;
  }
}

export const NAME_POLICY_CHOICES = [
  { value: "none", label: "이름 표시 안 함" },
  { value: "masked", label: "가린 이름" },
  { value: "full", label: "전체 이름" },
] as const;

export type PolicyForm = { name: ScreenPublicPolicy["name"]; company: boolean; notified: boolean };

export function policyForm(policy: ScreenPublicPolicy): PolicyForm {
  return { name: policy.name, company: policy.company, notified: false };
}

export function policyDiscloses(form: Pick<PolicyForm, "name" | "company">): boolean {
  return form.name !== "none" || form.company;
}

export function policyDirty(policy: ScreenPublicPolicy, form: PolicyForm): boolean {
  return policy.name !== form.name || policy.company !== form.company;
}

/** 개인정보가 화면에 나가는 설정은 참가자에게 알렸다는 확인이 있어야 저장한다(서버도 같은 규칙). */
export function policyWrite(policy: ScreenPublicPolicy, form: PolicyForm): ScreenWrite | null {
  if (policyDiscloses(form) && !form.notified) return null;
  return { command: "screen.publicFields", payload: { name: form.name, company: form.company, noticeConfirmed: policyDiscloses(form) ? true : false, expectedRevision: policy.revision } };
}

export function policySummary(form: Pick<PolicyForm, "name" | "company">): string {
  const name = NAME_POLICY_CHOICES.find((choice) => choice.value === form.name)?.label ?? "이름 표시 안 함";
  return `${name} · 소속 ${form.company ? "표시" : "표시 안 함"}`;
}

/** 서버 목록에서 데스크(체크인 결과를 낼 수 있는 입장·퇴장 데스크)만 고른다. */
export function liveDesks(workspace: Record<string, unknown> | null): ScreenDesk[] {
  const desks = Array.isArray(workspace?.desks) ? workspace.desks : [];
  return desks.flatMap((entry) => {
    const item = record(entry);
    const action = text(item?.action).toUpperCase();
    if (!item || typeof item.id !== "string" || !item.id || item.deletedAt || (action !== "IN" && action !== "OUT")) return [];
    return [{ id: item.id, name: text(item.name) || "이름 없는 데스크", action: action as "IN" | "OUT" }];
  });
}
