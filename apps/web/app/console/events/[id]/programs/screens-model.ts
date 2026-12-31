// 독립 스크린(콘솔) 순수 모델: 목록 읽기 모양, 연결 상태 분류, 화면 내용 선택지와 명령 본문, 결과 매핑.
// 새 명령 모양은 서버(server/commands/screens.js)가 정본이고, 여기는 그 입력·응답을 화면 말로 바꾸기만 한다.
// 프로그램 장면 선택지는 대형 화면과 같은 live-schedule의 displayChoices/displayPayload를 그대로 쓴다.

export const CHECKIN_SECONDS = [5, 10, 15, 20, 25, 30] as const;
export const CHECKIN_SECONDS_DEFAULT = 10;

export type ScreenContent =
  | { kind: "follow" | "rotation" | "welcome" | "timetable" | "attendance" | "quiz" }
  | { kind: "program"; display: Record<string, unknown> }
  | { kind: "checkins"; deskId: string; showSeconds: number }
  /** 내리기: 화면마다 늘 나오던 내용(baseContent)으로 돌아간다. of는 입장·퇴장 고객만 내린다. 보내기만 하고 읽을 때는 나오지 않는다. */
  | { kind: "base"; of?: "checkins" };

export type ScreenPresenceState = "connected" | "lost" | "never" | "revoked";

export type ConsoleScreen = {
  id: string;
  name: string;
  content: ScreenContent;
  /** 띄운 것을 내리면 다시 나올 내용. */
  baseContent: ScreenContent;
  /** 입장·퇴장 고객을 내리면 나올 내용. */
  usualContent: ScreenContent;
  revision: number;
  generation: number;
  revokedAt: string | null;
  /** 화면 내용을 마지막으로 정한 시각(없으면 마지막 수정). 추첨 준비 장면이 결과를 따라가는 기준이다. */
  contentAt: string | null;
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
  /** 행사 대형 화면(예전에 주소로 연 화면)이 지금 어디선가 열려 있는지, 거기에 띄운 것. */
  main: { connected: boolean; lastSeenAt: string | null; display: Record<string, unknown> };
  event: { name: string; slug: string; /** DRAFT · READY · LIVE · ENDED · ARCHIVED */ stage: string };
  /** TV를 더하고 띄우고 지울 수 있는 계정인지(이벤트 진행 권한). 막는 것은 서버가 명령마다 한다. */
  canEdit: boolean;
  /** 화면에 띄운 것들의 이름만 담은 작은 작업공간(displayTitle이 읽는 모양). */
  names: Record<string, unknown>;
  /** 정해 둔 서비스 주소. 정하지 않았으면 null이고 지금 보고 있는 주소를 쓴다. */
  publicBase: string | null;
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

const STATES = new Set<ScreenPresenceState>(["connected", "lost", "never", "revoked"]);
const CONTENT_KINDS = new Set(["follow", "rotation", "welcome", "timetable", "attendance", "quiz", "program", "checkins"]);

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
      baseContent: parseContent(item.baseContent ?? item.content),
      usualContent: parseContent(item.usualContent),
      revision: Number(item.revision),
      generation: Number(item.generation),
      revokedAt: typeof item.revokedAt === "string" ? item.revokedAt : null,
      contentAt: typeof item.contentAt === "string" ? item.contentAt : typeof item.updatedAt === "string" ? item.updatedAt : null,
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
  const main = record(root.main);
  const event = record(root.event);
  return {
    screens,
    main: { connected: main?.connected === true, lastSeenAt: typeof main?.lastSeenAt === "string" ? main.lastSeenAt : null, display: record(main?.display) ?? {} },
    event: { name: text(event?.name), slug: text(event?.slug), stage: text(event?.stage).toUpperCase() },
    canEdit: root.canEdit === true,
    names: record(root.names) ?? {},
    publicBase: typeof root.publicBase === "string" && root.publicBase ? root.publicBase.replace(/\/+$/, "") : null,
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

/** 대형 화면을 따라가는 독립 스크린 수(행사 화면 탭의 한 줄). 접근 해제된 스크린은 따라가지 못하므로 세지 않는다. */
export function followingCount(screens: ConsoleScreen[]): number {
  return screens.filter((screen) => screen.content.kind === "follow" && !screen.revokedAt && screen.presence.state !== "revoked").length;
}

export const DRAW_READY_PREFIX = "럭키드로우 준비";

export function deskContentLabel(deskName: string): string {
  return `데스크 체크인 결과 · ${deskName}`;
}

export type ContentChoice = { value: string; label: string; group: "fixed" | "desk" | "program" };

export function checkinSeconds(value: unknown): number {
  const seconds = Number(value);
  return (CHECKIN_SECONDS as readonly number[]).includes(seconds) ? seconds : CHECKIN_SECONDS_DEFAULT;
}

/** 확인한 순간 화면이 가진 revision: 서버가 그사이 바뀐 스크린은 건너뛴다. */
export function expectedRevisions(screens: ConsoleScreen[], ids: string[]): Record<string, number> {
  const wanted = new Set(ids);
  return Object.fromEntries(screens.filter((screen) => wanted.has(screen.id)).map((screen) => [screen.id, screen.revision]));
}

export type ScreenWrite =
  | { command: "screen.create"; payload: { name: string; /** TV에 나온 6자리 번호 */ pairCode?: string } }
  | { command: "screen.update"; payload: { id: string; name: string; expectedRevision: number } }
  | { command: "screen.delete"; payload: { ids: string[]; expected: Record<string, number> } }
  | { command: "screen.reissue"; payload: { id: string; expectedGeneration: number; pairCode?: string } }
  | { command: "screen.revoke"; payload: { id: string; expectedGeneration: number } }
  | { command: "screen.content.set"; payload: { targets: string[] | "all"; expected: Record<string, number>; content: ScreenContent } }
  | { command: "screen.publicFields"; payload: { name: string; company: boolean; noticeConfirmed: boolean; expectedRevision: number } };

export type ResultOutcome = "applied" | "changed" | "gone";
export type ResultRow = { id: string; name: string; outcome: ResultOutcome; label: string };

const OUTCOME_LABEL: Record<ResultOutcome, string> = { applied: "적용됨", changed: "바뀌어 건너뜀", gone: "삭제되어 건너뜀" };

/** 확인 문장에 이름을 늘어놓는 한도: 넘으면 앞 8개와 「외 n대」. */
export const CONFIRM_NAMES_MAX = 8;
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

