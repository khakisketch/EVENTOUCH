import { normalizeHomeMenus, type ConfigurableHomeMenu, type HomeMenus, type HomeProgram } from "./attendee-home-menus";
import { attendeeWheels, wheelState } from "./attendee-wheels";

// 행사 이벤트의 이름과 순서, 그리고 참가자 「프로그램」 화면의 이벤트 목록.
// 2026-12-23 (소유자): 행사에서 쓰는 이벤트는 홈에 늘어놓지 않고 프로그램 화면 한 곳에 모은다. 지금 열린 것이 먼저, 준비 중·종료가 그다음이다. Nothing here is data of its own: what shows is read from what the operator already controls
// (the event's feature switches, the published modules and homeMenus.hidden/order); where a row goes is an existing screen.

export type HomeExtraKey = "lucky" | "roulette" | "vote" | "quiz" | "qa" | "survey" | "stamp" | "photo" | "venue" | "board";
export type HomeExtraIcon = "gift" | "vote" | "quiz" | "qa" | "survey" | "check" | "photo" | "pin" | "board" | "poll" | "info" | "draw" | "wheel";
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
  quiz: "퀴즈",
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
export const PLAY_ROWS: Record<PlayKey, { icon: "gift" | "wheel" | "vote" | "check"; title: string; meta: string }> = {
  lucky: { icon: "gift", title: HOME_MENU_LABELS.lucky, meta: "내 번호 보기" },
  roulette: { icon: "wheel", title: HOME_MENU_LABELS.roulette, meta: "돌려서 경품 받기" },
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

/** 프로그램 화면에서 이름 아래에 적는 한마디(소유자 2026-12-29): 열려 있으면 지금 할 수 있는 것, 아니면 「준비 중」이나 「종료」. */
const OPEN_WORDS: Record<string, string> = {
  lucky: "내 번호 보기", roulette: "지금 돌릴 수 있습니다", vote: "지금 투표할 수 있습니다", stamp: "부스를 돌며 도장 받기",
  poll: "지금 투표할 수 있습니다", quiz: "지금 풀 수 있습니다", survey: "지금 답할 수 있습니다", qa: "지금 질문할 수 있습니다", board: "지금 글을 남길 수 있습니다", draw: "진행 중",
};
const stateLine = (kind: string, state: ProgramState): string => (state === "open" ? OPEN_WORDS[kind] ?? "진행 중" : PROGRAM_STATE_WORD[state]);
/** 한 번 하면 끝나는 것을 마친 사람에게 적는 말. 나머지(질문, 글, 도장, 번호)는 언제든 다시 할 수 있다. */
const DONE_WORDS: Partial<Record<HomeExtraIcon, string>> = { wheel: "돌렸습니다", vote: "투표했습니다", poll: "투표했습니다", survey: "답했습니다", quiz: "풀었습니다" };
/** 끝난 것은 마쳤더라도 「종료」 그대로다. */
export const doneWord = (row: Pick<EventRow, "icon" | "state">): string => (row.state === "open" ? DONE_WORDS[row.icon] ?? "" : "");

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

/**
 * The extra menus whose feature is on but have nothing open yet: no published program of the kind (퀴즈·Q&A·만족도·포토·게시판),
 * or no vote at all (no published 투표 program and no team to rank). The row still shows (기획안 p107: switching a menu on
 * creates it) in the console, which says beside it that attendees do not see it yet.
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
 * What the roulette row needs of the roulettes' configs: a status and whether any prize is entered. `null` is a roulette the
 * operator never set up; `undefined` (not passed) is a caller that does not know, which keeps the row's usual line.
 */
export type RouletteRowState = { status: "DRAFT" | "OPEN" | "CLOSED"; hasPrizes: boolean } | null;
export function rouletteRowState(configs: readonly unknown[]): RouletteRowState {
  const states = configs.flatMap((config): Array<NonNullable<RouletteRowState>> => {
    const value = config && typeof config === "object" && !Array.isArray(config) ? config as Record<string, unknown> : null;
    if (!value) return [];
    const status = value.status === "OPEN" ? "OPEN" : value.status === "DRAFT" ? "DRAFT" : "CLOSED";
    return [{ status, hasPrizes: Array.isArray(value.prizes) && value.prizes.length > 0 }];
  });
  // With several roulettes the row speaks for the one that is furthest along.
  return states.find((state) => state.status === "OPEN") ?? states.find((state) => state.status === "CLOSED" && state.hasPrizes) ?? states[0] ?? null;
}

/** A place is entered: some venue text or a map. (The row itself follows the 장소 안내 feature, see venueHasInfo.) */
export function venueEntered(venue: unknown): boolean {
  if (!venue || typeof venue !== "object" || Array.isArray(venue)) return false;
  const record = venue as Record<string, unknown>;
  return ["name", "address", "directions", "contact", "description"].some((key) => typeof record[key] === "string" && (record[key] as string).trim()) || Boolean(record.map);
}

/** The facts the console's notes read (roulette, booths, place), taken from a workspace the way the console carries them. */
export type HomeRowState = { roulette?: RouletteRowState; boothCount?: number; venueFilled?: boolean };
export function homeRowState(workspace: Record<string, unknown>): HomeRowState {
  return { roulette: rouletteRowState([workspace.rouletteConfig, ...(Array.isArray(workspace.roulettes) ? workspace.roulettes : [])]), boothCount: Array.isArray(workspace.booths) ? workspace.booths.length : 0, venueFilled: venueEntered(workspace.venue) };
}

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

const wheelKey = (id: string) => (id ? `roulette:${id}` : "roulette");
/** 내가 이미 마친 줄(EventRow의 key). 내 티켓 읽기의 workspace에는 본인의 답과 투표, 룰렛 결과만 들어 있다. */
export function doneRowKeys(workspace: Record<string, unknown>): string[] {
  const answered = Array.isArray(workspace.responses) ? workspace.responses.flatMap((value: { moduleId?: unknown } | null) => (typeof value?.moduleId === "string" ? [value.moduleId] : [])) : [];
  return [...answered, ...attendeeWheels(workspace).flatMap((wheel) => (wheel.result ? [wheelKey(wheel.id)] : [])), ...(workspace.voteSubmitted === true ? ["vote"] : [])];
}

export type EventRow = { key: string; icon: HomeExtraIcon; title: string; /** 이름 아래 한마디: 지금 할 수 있는 것, 준비 중, 종료. */ meta: string; href: string; state: ProgramState };
const EVENT_KEYS = HOME_EXTRA_KEYS.filter((key) => key !== "venue");
const STATE_ORDER: Record<ProgramState, number> = { open: 0, waiting: 1, ended: 2 };
/** Every row says it was opened from the 프로그램 screen, so the arrow of the screen it opens leads back there. */
export const FROM_PROGRAM = "from=program";
/** A program as the event list needs it: a quiz question also says which quiz it belongs to. */
export type EventProgram = HomeProgram & { quizSet?: { id: string; title: string } };
export type LiveQuiz = { title: string; setId?: string };

/**
 * The events of this event, for the 프로그램 screen: every published program by its own title, a quiz once, and the games
 * (the lucky number, each roulette by its own name, the team vote, booth stamps). Open ones first, then the waiting and the ended, each in
 * the operator's order (homeMenus.order). Something hidden, unpublished, not opened yet or switched off is absent.
 */
export function eventRows({ slug, homeMenus, unavailable = [], programs = [], roulettes = [], teamVote = null, liveQuiz = null, quizName = "", boothCount = 0, photoCount = 0 }: {
  slug: string;
  homeMenus?: HomeMenus;
  unavailable?: readonly string[];
  programs?: readonly EventProgram[];
  /** The roulettes that were opened (see wheelState); the event's first one may have no name and has the id "". */
  roulettes?: ReadonlyArray<{ id: string; name: string; state: ProgramState }>;
  /** What the team vote is doing (see teamVoteState); null = nothing was opened yet. */
  teamVote?: ProgramState | null;
  /** The quiz being run now, by its own name (the quiz's name, else the operator's quiz menu name, else the kind). */
  liveQuiz?: LiveQuiz | null;
  /** The operator's quiz menu name, for questions made outside any quiz. */
  quizName?: string;
  boothCount?: number;
  /** 승인된 행사 사진 수. 사진은 받기가 끝난 뒤에도 볼 수 있어 상태 대신 장수를 적는다. */
  photoCount?: number;
}): EventRow[] {
  const base = `/event/${encodeURIComponent(slug)}`;
  // The lucky number itself is not an event: its row follows the draws of this event (none yet → 준비 중), so an event with
  // nothing made never counts one as running.
  const draws = programs.filter((program) => program.type === "draw").map(programState);
  const luckyState: ProgramState = draws.includes("open") ? "open" : !draws.length || draws.includes("waiting") ? "waiting" : "ended";
  const game = (key: PlayKey, state: ProgramState): EventRow => ({ state, key, icon: PLAY_ROWS[key].icon, title: PLAY_ROWS[key].title, meta: stateLine(key, state), href: `${base}/home?view=${key}&${FROM_PROGRAM}` });
  const programLine = (type: string, state: ProgramState) => (type !== "photo" || state === "waiting" ? stateLine(type, state) : photoCount ? `사진 ${photoCount}장` : state === "open" ? "아직 사진이 없습니다" : PROGRAM_STATE_WORD.ended);
  return visibleMenuKeys(homeMenus, unavailable, EVENT_KEYS).flatMap((key) => {
    const rows: EventRow[] = key === "quiz" ? quizRows(base, programs, liveQuiz, quizName) : programs.filter((program) => PROGRAM_KINDS[program.type ?? ""]?.menu === key).map((program) => ({
      state: programState(program), key: program.id, icon: PROGRAM_KINDS[program.type ?? ""].icon, title: program.title,
      meta: programLine(program.type ?? "", programState(program)), href: `${base}/engage?program=${encodeURIComponent(program.id)}&${FROM_PROGRAM}`,
    }));
    if (key === "lucky") rows.push(game("lucky", luckyState));
    if (key === "roulette") rows.push(...roulettes.map((wheel): EventRow => ({
      ...game("roulette", wheel.state), key: wheelKey(wheel.id), title: wheel.name || PLAY_ROWS.roulette.title,
      // An address without a wheel means "the roulette of this event": with several, the first one has to be named too.
      href: `${base}/home?view=roulette${wheel.id || roulettes.length > 1 ? `&wheel=${encodeURIComponent(wheel.id)}` : ""}&${FROM_PROGRAM}`,
    })));
    if (key === "vote" && teamVote) rows.push(game("vote", teamVote));
    if (key === "stamp" && boothCount > 0) rows.push(game("stamp", "open"));
    return rows;
  }).sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
}

/**
 * One line per quiz, whatever number of questions it has: the name stays the quiz's own from its first question to its end.
 * A single question made outside any quiz keeps a line of its own.
 */
function quizRows(base: string, programs: readonly EventProgram[], liveQuiz: LiveQuiz | null, quizName: string): EventRow[] {
  const quizzes = new Map<string, { title: string; questions: EventProgram[] }>();
  for (const question of programs) {
    if (question.type !== "quiz") continue;
    const id = question.quizSet?.id ?? "";
    const quiz = quizzes.get(id) ?? { title: question.quizSet?.title ?? quizName, questions: [] };
    quiz.questions.push(question);
    quizzes.set(id, quiz);
  }
  const liveId = liveQuiz ? liveQuiz.setId ?? "" : null;
  if (liveQuiz && liveId !== null && !quizzes.has(liveId)) quizzes.set(liveId, { title: liveQuiz.title, questions: [] });
  return [...quizzes].map(([id, quiz]): EventRow => {
    const live = id === liveId;
    const only = !id && !live && quiz.questions.length === 1 ? quiz.questions[0] : null;
    const states = quiz.questions.map(programState);
    const state: ProgramState = live || states.includes("open") ? "open" : states.includes("waiting") ? "waiting" : "ended";
    return {
      state,
      key: only?.id ?? (id ? `quiz:${id}` : "quiz"),
      icon: "quiz",
      title: only?.title ?? ((live && liveQuiz?.title) || quiz.title || HOME_MENU_LABELS.quiz),
      meta: live ? "지금 푸는 중" : stateLine("quiz", state),
      href: `${base}/engage?${only ? `program=${encodeURIComponent(only.id)}` : "type=quiz"}&${FROM_PROGRAM}`,
    };
  });
}

/**
 * The team vote follows the console's own words, like a roulette (wheelState): 진행 중 → open, 끝남 → ended. One that is made but not
 * opened yet is 준비 there and has no row here, like every other kind.
 */
function teamVoteState(config: Record<string, unknown> | null, teams: unknown): ProgramState | null {
  if (!config || !Array.isArray(teams) || !teams.length) return null;
  return config.status === "OPEN" ? "open" : config.resultsPublished === true ? "ended" : null;
}

/** The same rows read straight from the public projection, so the home's count and the 프로그램 screen never disagree. */
export function publicEventRows(slug: string, features: unknown, workspace: Record<string, unknown>): EventRow[] {
  const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  const named = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const published = record(record(workspace.pageExperience)?.published);
  const quizName = named(record(workspace.quizConfig)?.menuTitle);
  const quizLive = record(workspace.quizLive);
  const programs: EventProgram[] = Array.isArray(workspace.modules) ? workspace.modules.flatMap((value) => {
    const module = record(value);
    const quiz = record(module?.quizSet);
    return module && typeof module.id === "string" && typeof module.title === "string"
      ? [{ id: module.id, title: module.title, ...(typeof module.type === "string" ? { type: module.type } : {}), ...(typeof module.status === "string" ? { status: module.status } : {}),
        ...(named(quiz?.id) && named(quiz?.title) ? { quizSet: { id: named(quiz?.id), title: named(quiz?.title) } } : {}) }] : [];
  }) : [];
  return eventRows({
    slug,
    homeMenus: normalizeHomeMenus(published?.homeMenus),
    unavailable: featureUnavailableMenus(new Set(Array.isArray(features) ? features.filter((value): value is string => typeof value === "string") : [])),
    programs,
    roulettes: attendeeWheels(workspace).flatMap((wheel) => { const state = wheelState(wheel); return state ? [{ id: wheel.id, name: wheel.name, state }] : []; }),
    teamVote: teamVoteState(record(workspace.voteConfig), workspace.teams),
    liveQuiz: quizLive ? { title: named(quizLive.setTitle) || quizName, ...(named(quizLive.setId) ? { setId: named(quizLive.setId) } : {}) } : null,
    quizName,
    boothCount: Array.isArray(workspace.booths) ? workspace.booths.length : 0,
    photoCount: Array.isArray(workspace.photos) ? workspace.photos.filter((photo) => record(photo)?.status === "APPROVED").length : 0,
  });
}
