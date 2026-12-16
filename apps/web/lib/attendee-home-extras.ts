import { normalizeHomeMenus, type ConfigurableHomeMenu, type HomeMenus, type HomeProgram } from "./attendee-home-menus";

// 참가자 홈의 「추가 메뉴」 (2026-12-16, 기획안 p107·p112, 소유자 요청): the four tiles stay, and under them each feature the
// operator has switched on is one entry that opens the screen that already exists for it. Nothing here is data of its
// own: whether an entry shows is read from what the operator already controls (the event's feature switches, the
// published modules, the 장소 공개 switch and homeMenus.hidden/order); where it goes is an existing screen.

export type HomeExtraKey = "lucky" | "vote" | "quiz" | "qa" | "survey" | "stamp" | "photo" | "venue" | "board";
export type HomeExtraIcon = "gift" | "vote" | "quiz" | "qa" | "survey" | "check" | "photo" | "pin" | "board" | "poll" | "info" | "draw";
/** A home tab (lucky, vote, stamp), a section of the engage screen, or the venue part of the 행사 안내 page. */
export type HomeExtraTarget =
  | { kind: "tab"; tab: "lucky" | "vote" | "stamp" }
  | { kind: "engage"; type: "poll" | "quiz" | "qa" | "survey" | "photo" | "board" }
  | { kind: "venue" };
export type HomeExtraEntry = {
  key: HomeExtraKey;
  label: string;
  icon: HomeExtraIcon;
  meta: string;
  target: HomeExtraTarget;
  /** The screens that take part (everything but the venue page) open with a ticket. */
  needsTicket: boolean;
};
export type HomeProgramEntry = { key: string; id: string; title: string; icon: HomeExtraIcon; meta: string };

/** The order the plan lists them in; the operator's own order (homeMenus.order) wins over it. */
export const HOME_EXTRA_KEYS: readonly HomeExtraKey[] = ["lucky", "vote", "quiz", "qa", "survey", "stamp", "photo", "venue", "board"];

const MODULE_TYPE: Partial<Record<HomeExtraKey, "quiz" | "qa" | "survey" | "photo" | "board">> = {
  quiz: "quiz", qa: "qa", survey: "survey", photo: "photo", board: "board",
};
const FIXED: Record<HomeExtraKey, { label: string; icon: HomeExtraIcon; meta: string }> = {
  lucky: { label: "럭키드로우", icon: "gift", meta: "내 번호 받기" },
  vote: { label: "투표/설문", icon: "vote", meta: "순위 투표" },
  quiz: { label: "주관식 퀴즈", icon: "quiz", meta: "퀴즈 풀기" },
  qa: { label: "Q&A", icon: "qa", meta: "질문 남기기" },
  survey: { label: "만족도 평가", icon: "survey", meta: "의견 남기기" },
  stamp: { label: "스탬프 투어", icon: "check", meta: "부스 인증으로 도장 받기" },
  photo: { label: "포토 이벤트", icon: "photo", meta: "사진 공유" },
  venue: { label: "행사장 정보", icon: "pin", meta: "오시는 길 · 장소 안내" },
  board: { label: "행사 게시판", icon: "board", meta: "응원·후기 남기기" },
};
const PROGRAM_ICON: Record<string, HomeExtraIcon> = { poll: "poll", quiz: "quiz", survey: "survey", qa: "qa", photo: "photo", board: "board", draw: "draw" };

/** The menus whose feature the operator has switched off (event.features): lucky and roulette need 추첨, vote 투표, and so on. */
export function featureUnavailableMenus(enabled: ReadonlySet<string>): ConfigurableHomeMenu[] {
  return [
    ...(!enabled.has("draw") ? ["lucky" as const, "roulette" as const] : []),
    ...(!enabled.has("poll") ? ["vote" as const] : []),
    ...(!enabled.has("stamp") ? ["stamp" as const] : []),
    ...(["quiz", "qa", "survey", "photo", "board"] as const).filter((key) => !enabled.has(key)),
  ];
}

/** 행사장 정보 has something to open: the 장소 안내 feature is on and a place (or its map) is entered. The 장소 switch is read by the caller. */
export function venueHasInfo(enabled: ReadonlySet<string>, venue: unknown): boolean {
  if (!enabled.has("venue") || !venue || typeof venue !== "object" || Array.isArray(venue)) return false;
  const record = venue as Record<string, unknown>;
  return ["name", "address", "directions", "contact", "description"].some((key) => typeof record[key] === "string" && (record[key] as string).trim()) || Boolean(record.map);
}

export type HomeExtraInput = {
  homeMenus?: HomeMenus;
  /** Menus whose feature is off (lucky, vote, stamp): the same list the hub reads. */
  unavailable?: readonly string[];
  /** The published modules the public read carries (a module of a switched-off feature is not among them). */
  programs?: HomeProgram[];
  /** The 행사 안내 page has a place to show: the 장소 안내 feature is on, the 장소 switch is on, and something is entered. */
  venueInfo?: boolean;
};

/** What a kind of program is doing now, said in one short phrase: open ones first, then not yet open, then ended. */
function stateMeta(modules: HomeProgram[], fallback: string): string {
  const open = modules.filter((module) => !module.status || module.status === "OPEN").length;
  if (open) return modules.length > 1 ? `${open}개 진행 중` : fallback;
  return modules.some((module) => module.status !== "CLOSED") ? "준비 중" : "종료";
}

/** The extra menus the home draws, in the operator's order. Hidden, switched-off and empty ones are absent. */
export function homeExtraEntries({ homeMenus, unavailable = [], programs = [], venueInfo = false }: HomeExtraInput): HomeExtraEntry[] {
  const settings = normalizeHomeMenus(homeMenus);
  const polls = programs.filter((program) => program.type === "poll");
  const entries: HomeExtraEntry[] = [];
  for (const key of settings.order) {
    if (!(HOME_EXTRA_KEYS as readonly string[]).includes(key)) continue;
    const extra = key as HomeExtraKey;
    if (settings.hidden.includes(extra) || unavailable.includes(extra)) continue;
    const base = FIXED[extra];
    if (extra === "lucky") entries.push({ key: extra, ...base, target: { kind: "tab", tab: "lucky" }, needsTicket: true });
    else if (extra === "stamp") entries.push({ key: extra, ...base, target: { kind: "tab", tab: "stamp" }, needsTicket: true });
    else if (extra === "vote") {
      // 투표/설문 is the existing 순위 투표 screen; a published 투표 program sends it to the engage screen's 투표 section instead.
      entries.push(polls.length
        ? { key: extra, ...base, meta: stateMeta(polls, "투표하기"), target: { kind: "engage", type: "poll" }, needsTicket: true }
        : { key: extra, ...base, target: { kind: "tab", tab: "vote" }, needsTicket: true });
    } else if (extra === "venue") {
      if (venueInfo) entries.push({ key: extra, ...base, target: { kind: "venue" }, needsTicket: false });
    } else {
      const type = MODULE_TYPE[extra];
      const modules = programs.filter((program) => program.type === type);
      if (type && modules.length) entries.push({ key: extra, ...base, meta: stateMeta(modules, base.meta), target: { kind: "engage", type }, needsTicket: true });
    }
  }
  return entries;
}

/** The programs the operator ticked under 「개별 참여 프로그램」: each is its own row that opens that one program. */
export function homeProgramEntries(homeMenus: HomeMenus | undefined, programs: HomeProgram[] = []): HomeProgramEntry[] {
  return normalizeHomeMenus(homeMenus).programs.flatMap((id) => {
    const program = programs.find((item) => item.id === id);
    if (!program) return [];
    const state = !program.status || program.status === "OPEN" ? "" : program.status === "CLOSED" ? "종료" : "준비 중";
    return [{ key: `program:${id}`, id, title: program.title, icon: PROGRAM_ICON[program.type ?? ""] ?? "info", meta: state }];
  });
}

/** A signature of what the extras show, for the console to tell whether a setting changes the phone. */
export function homeExtraSignature(input: HomeExtraInput): { extras: string[]; programs: string[] } {
  return { extras: homeExtraEntries(input).map((entry) => `${entry.key}:${entry.target.kind}`), programs: homeProgramEntries(input.homeMenus, input.programs).map((entry) => entry.id) };
}
