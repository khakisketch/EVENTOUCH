import { normalizeHomeMenus, type ConfigurableHomeMenu, type HomeMenus, type HomeProgram } from "./attendee-home-menus";

// 참가자 홈의 「추가 메뉴」 (2026-12-16, 기획안 p107·p112, 소유자 요청): the four tiles stay, and under them each feature the
// operator has switched on is one entry that opens the screen that already exists for it. Nothing here is data of its
// own: whether an entry shows is read from what the operator already controls (the event's feature switches, the
// published modules, the 장소 공개 switch and homeMenus.hidden/order); where it goes is an existing screen.

export type HomeExtraKey = "lucky" | "roulette" | "vote" | "quiz" | "qa" | "survey" | "stamp" | "photo" | "venue" | "board";
export type HomeExtraIcon = "gift" | "vote" | "quiz" | "qa" | "survey" | "check" | "photo" | "pin" | "board" | "poll" | "info" | "draw";
/** A home tab (lucky, vote, stamp), a section of the engage screen, or the venue part of the 행사 안내 page. */
export type HomeExtraTarget =
  | { kind: "tab"; tab: "lucky" | "roulette" | "vote" | "stamp" | "play" }
  | { kind: "engage"; type: "poll" | "quiz" | "qa" | "survey" | "photo" | "board" }
  /** One program of its own: a photo event when the event runs several (기획안 p120). */
  | { kind: "program"; id: string }
  | { kind: "venue" };
export type HomeExtraEntry = {
  /** The menu key, or `photo:<program id>` for one photo event of several. */
  key: string;
  label: string;
  icon: HomeExtraIcon;
  meta: string;
  target: HomeExtraTarget;
  /** The screens that take part (everything but the venue page) open with a ticket. */
  needsTicket: boolean;
};

/** The order the plan lists them in (p107 ⑤~⑭, with the roulette right after the lucky draw); the operator's own order (homeMenus.order) wins over it. */
export const HOME_EXTRA_KEYS: readonly HomeExtraKey[] = ["lucky", "roulette", "vote", "quiz", "qa", "survey", "stamp", "photo", "venue", "board"];

/**
 * One name per feature (2026-12-16, 기획안 p107): the plan's names, read by the home's extra rows, the 참여하기 rows, the
 * console 홈 메뉴 screen and the header of the screen each one opens. Headings inside those screens (the stamp board's
 * 「부스 이용 인증」, the vote's team picker) keep their own words.
 */
export const HOME_MENU_LABELS: Record<ConfigurableHomeMenu, string> = {
  notice: "공지사항",
  lucky: "럭키드로우",
  roulette: "룰렛 이벤트",
  vote: "투표/설문",
  quiz: "퀴즈(주관식)",
  qa: "Q&A",
  survey: "만족도 평가",
  stamp: "스탬프 투어",
  photo: "포토 이벤트",
  venue: "행사장 정보",
  board: "행사 게시판",
};

/** The menus that sit inside the 참여하기 list: games and the ranked vote, each a home tab. */
export const PLAY_KEYS = ["lucky", "roulette", "vote", "stamp"] as const;
export type PlayKey = typeof PLAY_KEYS[number];
export const PLAY_ROWS: Record<PlayKey, { icon: "gift" | "draw" | "vote" | "check"; title: string; meta: string }> = {
  lucky: { icon: "gift", title: HOME_MENU_LABELS.lucky, meta: "내 번호 받기" },
  roulette: { icon: "draw", title: HOME_MENU_LABELS.roulette, meta: "돌려서 경품 받기" },
  vote: { icon: "vote", title: HOME_MENU_LABELS.vote, meta: "좋아하는 팀 고르기" },
  stamp: { icon: "check", title: HOME_MENU_LABELS.stamp, meta: "부스를 돌며 도장 받기" },
};

/** General programs (a module of the event) by kind: the icon and the plan's name for it, and the home menu that controls it. */
export const PROGRAM_KINDS: Record<string, { icon: "poll" | "quiz" | "survey" | "qa" | "photo" | "board" | "draw" | "info"; label: string; menu?: ConfigurableHomeMenu }> = {
  poll: { icon: "poll", label: HOME_MENU_LABELS.vote, menu: "vote" },
  quiz: { icon: "quiz", label: HOME_MENU_LABELS.quiz, menu: "quiz" },
  survey: { icon: "survey", label: HOME_MENU_LABELS.survey, menu: "survey" },
  qa: { icon: "qa", label: HOME_MENU_LABELS.qa, menu: "qa" },
  photo: { icon: "photo", label: HOME_MENU_LABELS.photo, menu: "photo" },
  board: { icon: "board", label: HOME_MENU_LABELS.board, menu: "board" },
  draw: { icon: "draw", label: "럭키드로우 결과", menu: "lucky" },
};

/** What a program is doing now, from the public projection: open ones can be taken part in, the others still open (to look at or read the result). */
export type ProgramState = "open" | "waiting" | "ended";
export function programState(program: Pick<HomeProgram, "status">): ProgramState {
  return program.status === "CLOSED" ? "ended" : !program.status || program.status === "OPEN" ? "open" : "waiting";
}
export const PROGRAM_STATE_WORD: Record<ProgramState, string> = { open: "", waiting: "준비 중", ended: "종료" };

/**
 * The modules of a workspace as the console reads them: each with whether the attendee's home would list it (published,
 * not a draft, and its feature on). The public read already drops the rest, so this is the same rule the server applies.
 */
export function moduleOptions(modules: unknown, enabled: ReadonlySet<string>): Array<HomeProgram & { available: boolean }> {
  if (!Array.isArray(modules)) return [];
  return modules.flatMap((value) => {
    const module = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
    if (!module || typeof module.id !== "string" || typeof module.title !== "string") return [];
    const type = typeof module.type === "string" ? module.type : "";
    const status = typeof module.status === "string" && module.status ? module.status : undefined;
    return [{ id: module.id, title: module.title, ...(type ? { type } : {}), ...(status ? { status } : {}), available: module.published === true && module.status !== "DRAFT" && enabled.has(type) }];
  });
}
export function publishedPrograms(modules: unknown, enabled: ReadonlySet<string>): HomeProgram[] {
  return moduleOptions(modules, enabled).filter((item) => item.available).map(({ available: _available, ...program }) => program);
}

/** The program page's timetable picture is published (a stored image and its alt text), the way the public read decides it. */
export function timetableHasImage(timetable: unknown): boolean {
  const value = timetable && typeof timetable === "object" && !Array.isArray(timetable) ? timetable as Record<string, unknown> : null;
  const image = value?.image && typeof value.image === "object" ? value.image as Record<string, unknown> : null;
  return typeof image?.fileId === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(image.fileId) && typeof value?.alt === "string" && Boolean(value.alt.trim());
}

const MODULE_TYPE: Partial<Record<HomeExtraKey, "quiz" | "qa" | "survey" | "photo" | "board">> = {
  quiz: "quiz", qa: "qa", survey: "survey", photo: "photo", board: "board",
};
const FIXED: Record<HomeExtraKey, { icon: HomeExtraIcon; meta: string }> = {
  lucky: { icon: "gift", meta: "내 번호 받기" },
  roulette: { icon: "draw", meta: "돌려서 경품 받기" },
  vote: { icon: "vote", meta: "투표하기" },
  quiz: { icon: "quiz", meta: "퀴즈 풀기" },
  qa: { icon: "qa", meta: "질문 남기기" },
  survey: { icon: "survey", meta: "의견 남기기" },
  stamp: { icon: "check", meta: "부스 인증으로 도장 받기" },
  photo: { icon: "photo", meta: "사진 공유" },
  venue: { icon: "pin", meta: "오시는 길 · 장소 안내" },
  board: { icon: "board", meta: "응원·후기 남기기" },
};

/**
 * The extra menus whose feature is on but have nothing open yet: no published program of the kind (퀴즈·Q&A·만족도·포토·게시판),
 * or no vote at all (no published 투표 program and no team to rank). The row still shows (기획안 p107: switching a menu on
 * creates it); the attendee's screen says 준비 중, and the console says so beside it.
 */
export function emptyExtraMenus(unavailable: readonly string[], programs: readonly HomeProgram[], rankedVote: boolean, rows: HomeRowState = {}): ConfigurableHomeMenu[] {
  const has = (type: string) => programs.some((program) => program.type === type);
  const roulette = rows.roulette;
  const rouletteWaiting = roulette !== undefined && (roulette === null || roulette.status === "DRAFT" || (roulette.status === "CLOSED" && !roulette.hasPrizes));
  return [
    ...(rouletteWaiting && !unavailable.includes("roulette") ? ["roulette" as const] : []),
    ...(rows.boothCount === 0 && !unavailable.includes("stamp") ? ["stamp" as const] : []),
    ...(rows.venueFilled === false && !unavailable.includes("venue") ? ["venue" as const] : []),
    ...(["quiz", "qa", "survey", "photo", "board"] as const).filter((key) => !unavailable.includes(key) && !has(key)),
    ...(!unavailable.includes("vote") && !has("poll") && !rankedVote ? ["vote" as const] : []),
  ];
}

/** The menus whose feature the operator has switched off (event.features): lucky and roulette need 추첨, vote 투표, and so on. */
export function featureUnavailableMenus(enabled: ReadonlySet<string>): ConfigurableHomeMenu[] {
  return [
    ...(!enabled.has("draw") ? ["lucky" as const, "roulette" as const] : []),
    ...(!enabled.has("poll") ? ["vote" as const] : []),
    ...(!enabled.has("stamp") ? ["stamp" as const] : []),
    ...(["quiz", "qa", "survey", "photo", "board"] as const).filter((key) => !enabled.has(key)),
  ];
}

/**
 * 행사장 정보 is a row once the 장소 안내 feature is on (the 장소 switch is read by the caller). A place that is not entered
 * yet is not a reason to hide the row: the 행사 안내 page says it is being prepared. `venue` is kept for the callers' signature.
 */
export function venueHasInfo(enabled: ReadonlySet<string>, _venue?: unknown): boolean {
  return enabled.has("venue");
}

/**
 * What the roulette row needs of the roulette's config: its status and whether any prize is entered. `null` is a roulette the
 * operator never set up; `undefined` (not passed) is a caller that does not know, which keeps the row's usual line.
 */
export type RouletteRowState = { status: "DRAFT" | "OPEN" | "CLOSED"; hasPrizes: boolean } | null;
export function rouletteRowState(config: unknown): RouletteRowState {
  const value = config && typeof config === "object" && !Array.isArray(config) ? config as Record<string, unknown> : null;
  if (!value) return null;
  const status = value.status === "OPEN" ? "OPEN" : value.status === "DRAFT" ? "DRAFT" : "CLOSED";
  return { status, hasPrizes: Array.isArray(value.prizes) && value.prizes.length > 0 };
}

/** A place is entered: some venue text or a map. (The row itself follows the 장소 안내 feature, see venueHasInfo.) */
export function venueEntered(venue: unknown): boolean {
  if (!venue || typeof venue !== "object" || Array.isArray(venue)) return false;
  const record = venue as Record<string, unknown>;
  return ["name", "address", "directions", "contact", "description"].some((key) => typeof record[key] === "string" && (record[key] as string).trim()) || Boolean(record.map);
}

/** The facts the fixed-copy rows read (roulette, booths, place), taken from a workspace the way the console and the public read carry them. */
export type HomeRowState = Pick<HomeExtraInput, "roulette" | "boothCount" | "venueFilled">;
export function homeRowState(workspace: Record<string, unknown>): HomeRowState {
  return { roulette: rouletteRowState(workspace.rouletteConfig), boothCount: Array.isArray(workspace.booths) ? workspace.booths.length : 0, venueFilled: venueEntered(workspace.venue) };
}

export type HomeExtraInput = {
  homeMenus?: HomeMenus;
  /** Menus whose feature is off (lucky, vote, stamp): the same list the hub reads. */
  unavailable?: readonly string[];
  /** The published modules the public read carries (a module of a switched-off feature is not among them). */
  programs?: HomeProgram[];
  /** The 장소 안내 feature is on and the 장소 switch is on; whether a place is entered yet is the guide page's own line. */
  venueInfo?: boolean;
  /** The ranked team vote has teams to vote for (the 투표/설문 row opens the team vote when there is nothing else to open). */
  rankedVote?: boolean;
  /** The roulette's config state (see RouletteRowState): never set up, a draft or closed without prizes reads 준비 중; closed after running reads 종료. */
  roulette?: RouletteRowState;
  /** How many booths exist; with none the 스탬프 투어 row reads 준비 중. */
  boothCount?: number;
  /** A place is entered; without one the 행사장 정보 row reads 준비 중. */
  venueFilled?: boolean;
};

/**
 * The menus of `keys` the home draws, in the operator's order: not hidden (homeMenus.hidden), not switched off
 * (`unavailable`). The 참여하기 list and the extra rows both read their keys through this one filter.
 */
export function visibleMenuKeys<K extends ConfigurableHomeMenu>(homeMenus: HomeMenus | undefined, unavailable: readonly string[], keys: readonly K[]): K[] {
  const settings = normalizeHomeMenus(homeMenus);
  return settings.order.filter((key): key is K => (keys as readonly string[]).includes(key) && !settings.hidden.includes(key) && !unavailable.includes(key));
}

/** The games and the ranked vote of the 참여하기 list. A ranked vote with no teams is not offered anywhere. */
export function playMenuKeys(homeMenus: HomeMenus | undefined, unavailable: readonly string[] = [], rankedVote = true): PlayKey[] {
  return visibleMenuKeys(homeMenus, [...unavailable, ...(rankedVote ? [] : ["vote"])], PLAY_KEYS);
}

/** What a kind of program is doing now, said in one short phrase: open ones first, then not yet open, then ended. */
function stateMeta(modules: HomeProgram[], fallback: string): string {
  const open = modules.filter((module) => programState(module) === "open").length;
  if (open) return modules.length > 1 ? `${open}개 진행 중` : fallback;
  return modules.some((module) => programState(module) === "waiting") ? PROGRAM_STATE_WORD.waiting : PROGRAM_STATE_WORD.ended;
}

/** The word a row says while there is nothing open behind it yet (the screen it opens says the same). */
export const EXTRA_WAITING_WORD = "준비 중";

/**
 * The extra menus the home draws, in the operator's order (기획안 p107 ⑤~⑭). A menu the operator switched on is a row at
 * once (p107 「사용설정으로 한 메뉴가 추가되면 아래로 메뉴 하나씩 생성」); with nothing open behind it the row says 준비 중
 * and its screen says so. Hidden and switched-off ones are absent. 포토 이벤트 is one row per photo event when the event
 * runs several (p120).
 */
export function homeExtraEntries({ homeMenus, unavailable = [], programs = [], venueInfo = false, rankedVote = false, roulette, boothCount, venueFilled }: HomeExtraInput): HomeExtraEntry[] {
  const polls = programs.filter((program) => program.type === "poll");
  const entries: HomeExtraEntry[] = [];
  for (const key of visibleMenuKeys(homeMenus, [...unavailable, ...(venueInfo ? [] : ["venue"])], HOME_EXTRA_KEYS)) {
    const base = { key, label: HOME_MENU_LABELS[key], ...FIXED[key] };
    if (key === "lucky") entries.push({ ...base, target: { kind: "tab", tab: "lucky" }, needsTicket: true });
    else if (key === "roulette") {
      // Never set up, a draft, or closed with no prize is 준비 중; closed after it ran is 종료 (the screen says the same).
      const meta = roulette === undefined ? base.meta
        : roulette === null || roulette.status === "DRAFT" || (roulette.status === "CLOSED" && !roulette.hasPrizes) ? EXTRA_WAITING_WORD
        : roulette.status === "CLOSED" ? PROGRAM_STATE_WORD.ended : base.meta;
      entries.push({ ...base, meta, target: { kind: "tab", tab: "roulette" }, needsTicket: true });
    } else if (key === "stamp") entries.push({ ...base, meta: boothCount === 0 ? EXTRA_WAITING_WORD : base.meta, target: { kind: "tab", tab: "stamp" }, needsTicket: true });
    else if (key === "vote") {
      // 투표/설문 opens whichever vote exists: a published 투표 program is the engage screen's 투표 section, the ranked team
      // vote is the home's vote tab, both are the 참여하기 list that holds them side by side. With neither the row still
      // shows and opens the 투표 section, which says 준비 중.
      if (polls.length && rankedVote) entries.push({ ...base, target: { kind: "tab", tab: "play" }, needsTicket: true });
      else if (polls.length) entries.push({ ...base, meta: stateMeta(polls, base.meta), target: { kind: "engage", type: "poll" }, needsTicket: true });
      else if (rankedVote) entries.push({ ...base, meta: PLAY_ROWS.vote.meta, target: { kind: "tab", tab: "vote" }, needsTicket: true });
      else entries.push({ ...base, meta: EXTRA_WAITING_WORD, target: { kind: "engage", type: "poll" }, needsTicket: true });
    } else if (key === "venue") entries.push({ ...base, meta: venueFilled === false ? EXTRA_WAITING_WORD : base.meta, target: { kind: "venue" }, needsTicket: false });
    else {
      const type = MODULE_TYPE[key];
      if (!type) continue;
      const modules = programs.filter((program) => program.type === type);
      if (type === "photo" && modules.length > 1) {
        for (const module of modules) entries.push({ ...base, key: `photo:${module.id}`, label: module.title, meta: stateMeta([module], base.meta), target: { kind: "program", id: module.id }, needsTicket: true });
      } else entries.push({ ...base, meta: modules.length ? stateMeta(modules, base.meta) : EXTRA_WAITING_WORD, target: { kind: "engage", type }, needsTicket: true });
    }
  }
  return entries;
}

/** A signature of what the extras show, for the console to tell whether a setting changes the phone. */
export function homeExtraSignature(input: HomeExtraInput): { extras: string[] } {
  return { extras: homeExtraEntries(input).map((entry) => `${entry.key}:${entry.meta}:${entry.target.kind}:${entry.target.kind === "tab" ? entry.target.tab : entry.target.kind === "engage" ? entry.target.type : entry.target.kind === "program" ? entry.target.id : ""}`) };
}
