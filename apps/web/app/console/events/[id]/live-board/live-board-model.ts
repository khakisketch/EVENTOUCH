// 라이브 이벤트 현황의 순수 모델 (owner 2026-12-22: 「라이브 진행」을 걷어 내고 현황 → 화면 고르기 → 실행; 라이브 이벤트는 이 한 화면).
// 준비된 이벤트를 카드로 모으고(종류·이름·상태), 카드 하나를 고른 화면들(복수: 행사 대형 화면·독립 스크린·참가자 휴대폰)에 실행할 때
// 보낼 기존 명령의 차례와, 실행 뒤 조작 패널의 큰 버튼, 카드의 「설정」 주소와 「삭제」 명령을 고른다.
// 보내는 명령: module.status · draw.program.save · draw.program.run · draw.reveal.next · draw.run · draw.publish · display.set ·
// screen.content.set · quiz.live.start/next/end · roulette.config.save-reviewed · vote.config.save · attendee.spotlight.set(참가자 휴대폰) ·
// 삭제는 module.remove · draw.program.delete · quiz.set.delete · scene.delete. 서버·화면을 부르지 않는다.
// (테스트가 이 파일을 그대로 불러오므로 실행 시점 import는 두지 않는다.)

export type CardKind = "draw" | "pick" | "poll" | "quiz" | "rank" | "qa" | "survey" | "scene" | "roulette" | "lucky" | "teamVote";
/** 준비됨 · 진행 중 · 화면에 띄움 · 끝남 */
export type CardState = "ready" | "live" | "onAir" | "done";
export const CARD_STATE_LABEL: Record<CardState, string> = { ready: "준비됨", live: "진행 중", onAir: "화면에 띄움", done: "끝남" };
export const CARD_KIND_LABEL: Record<CardKind, string> = {
  draw: "경품 추첨", pick: "응모형 추첨", poll: "투표", quiz: "퀴즈", rank: "퀴즈 순위", qa: "Q&A", survey: "만족도",
  scene: "전광판 장면", roulette: "모바일 룰렛", lucky: "럭키번호", teamVote: "팀 투표",
};
/** ProgramTypeIcon 종류 */
export const CARD_ICON: Record<CardKind, string> = {
  draw: "draw", pick: "draw", poll: "poll", quiz: "quiz", rank: "quiz", qa: "qa", survey: "survey", scene: "board", roulette: "roulette", lucky: "lucky", teamVote: "vote",
};

/**
 * 카드 키는 예전 라이브 진행 항목 키와 같다(만들기 화면의 `?item=`이 그대로 이어진다). 무대 추첨(경품 추첨·럭키번호 추첨)은 `draw:<id>`,
 * 룰렛·팀 투표와 아직 추첨을 만들지 않은 럭키번호는 고정 키(roulette·teamVote·lucky).
 */
export type BoardCard = {
  key: string; kind: CardKind; title: string; detail: string; state: CardState;
  /** 대형 화면에 띄울 수 있는 카드(screen)인지, 참가자 휴대폰에서만 진행하는 카드(phones)인지. */
  reach: "screen" | "phones";
  /** 참가자 휴대폰에 바로 띄울 수 있는지(attendee.spotlight.set). */
  phones: boolean;
};

export type BoardModule = {
  id: string; type: "draw" | "qa" | "survey" | "poll"; title: string; status: string; published: boolean;
  /** 간단 추첨: 응모형이면 true. */ entry: boolean;
  /** 간단 추첨: 응모 수. */ entries: number;
  /** 간단 추첨: 가장 최근 결과. */ lastDraw: { id: string; published: boolean } | null;
  /** Q&A: 공개 승인한 질문 수. */ approved: number;
  /** 투표: 득표순 보기. */ ranking: boolean;
};
export type QuizLive = { active: boolean; moduleIds: string[]; index: number; phase: string; revision: number; setId?: string };
export type BoardProgram = {
  id: string; name: string; quota: number; winners: number; status: string; revision: number;
  reveal: { outcomeId: string; by: "name" | "number"; revealed: number; values: string[] } | null;
};
/** 지금 행사 대형 화면 모습(서버 display와 같은 칸). */
export type BoardDisplay = { type: string; moduleId: string; noticeId: string; drawId: string; programId: string; sceneId: string; at: string; hidden: boolean; /** 퀴즈 하나의 순위를 띄운 때만. */ setId?: string };
/** 독립 스크린 하나(실시간 화면 보기의 모델에서 필요한 것만). quiz = 퀴즈 진행을 따라 보이는 중. */
export type BoardScreen = { id: string; name: string; revision: number; display: Record<string, unknown> | null; quiz: boolean };
/** 참가자 휴대폰에 지금 띄운 것(서버 attendeeSpotlight). */
export type BoardSpotlight = { kind: string; moduleId: string };

export type BoardSource = {
  features: string[];
  quizSets: Array<{ id: string; title: string; moduleIds: string[] }>;
  /** 퀴즈 문항(revealed = 정답을 이미 공개). */
  quizzes: Array<{ id: string; revealed: boolean; status: string; title?: string; answers?: string[] }>;
  /** 모듈마다 받은 응답 수(조작 창의 「N명이 답했습니다」). */
  responseCounts?: Record<string, number>;
  /** 응답 내려받기(신원 없이 내용만)와 설문 질문 이름. */
  responseRows?: Array<{ moduleId: string; answer: string; ratings: Record<string, unknown> }>;
  surveyNames?: Record<string, string[]>;
  /** 투표 보기(조작 창의 결과 막대). */
  pollOptions?: Record<string, string[]>;
  /** Q&A 질문(조작 창에서 승인·숨기기). */
  qaQuestions?: Array<{ id: string; moduleId: string; text: string; name: string; answer: string; approved: boolean; likes: number }>;
  drawPrograms: BoardProgram[];
  /** 럭키번호를 가진 사람만 뽑는 무대 추첨(럭키번호 추첨). 카드 종류가 럭키번호다. */
  luckyProgramIds?: string[];
  /** 서버 퀴즈 순위(server/quiz-score.js)에 줄 선 사람 수. 0이면 아직 띄울 순위가 없다. */
  quizRankCount: number;
  scenes: Array<{ id: string; title: string; revision?: number }>;
  /** 장면 만들기 화면이 쓰는 전체 값. */
  sceneRaw: unknown;
  logoFileId: string;
  venueName: string;
  /** 럭키드로우 프로그램 → 무대 모듈. */
  drawModuleOf: Record<string, string>;
  /** 아직 열지 않은(참가자에게 공개 전) 추첨·투표 모듈. 실행이 먼저 연다. */
  closedModules: string[];
  /** 투표·Q&A·만족도·간단 추첨(무대 럭키드로우에 연결된 것은 빼고). */
  modules: BoardModule[];
  /** 룰렛·럭키번호·팀 투표(참가자 휴대폰에서 진행). */
  stageItems: Array<{ key: "roulette" | "lucky" | "teamVote"; title: string; detail: string; status: string }>;
  /** 룰렛 설정 버전(roulette.config.save-reviewed의 expectedVersion). */
  rouletteVersion?: number;
  /** 팀 투표 결과를 참가자에게 공개했는지. */
  voteResultsPublished?: boolean;
  display: BoardDisplay;
  quizLive: QuizLive | null;
  spotlight?: BoardSpotlight | null;
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.flatMap((entry) => { const item = record(entry); return item ? [item] : []; }) : [];
}
function text(value: unknown): string { return typeof value === "string" ? value : ""; }
function keys(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }

export function parseQuizLive(value: unknown): QuizLive | null {
  const item = record(value);
  if (!item || typeof item.phase !== "string") return null;
  return {
    active: item.active === true,
    moduleIds: keys(item.moduleIds),
    index: Number.isSafeInteger(item.index) ? Number(item.index) : 0,
    phase: item.phase,
    revision: Number.isSafeInteger(item.revision) && Number(item.revision) >= 0 ? Number(item.revision) : 0,
    ...(typeof item.setId === "string" && item.setId ? { setId: item.setId } : {}),
  };
}

export function parseDisplay(value: unknown): BoardDisplay {
  const display = record(value);
  return {
    type: text(display?.type) || "idle", moduleId: text(display?.moduleId), noticeId: text(display?.noticeId), drawId: text(display?.drawId),
    programId: text(display?.programId), sceneId: text(display?.sceneId), at: text(display?.at), hidden: display?.hidden === true,
    ...(text(display?.setId) ? { setId: text(display?.setId) } : {}),
  };
}

export function parseSpotlight(value: unknown): BoardSpotlight | null {
  const item = record(value);
  return item && typeof item.kind === "string" && item.kind ? { kind: item.kind, moduleId: text(item.moduleId) } : null;
}

function boardModules(workspace: Record<string, unknown>, modules: Record<string, unknown>[]): BoardModule[] {
  // 무대 럭키드로우에 연결된 간단 추첨은 그 무대 카드(draw:)가 진행하므로 따로 올리지 않는다.
  const linked = new Set(rows(workspace.drawPrograms).map((item) => text(item.moduleId)).filter(Boolean));
  const entries = rows(workspace.drawEntries).map((item) => text(item.moduleId));
  const questions = rows(workspace.questions).filter((item) => item.approved === true).map((item) => text(item.moduleId));
  return modules.flatMap((item): BoardModule[] => {
    const id = text(item.id);
    const type = item.type;
    if (!id || (type !== "draw" && type !== "qa" && type !== "survey" && type !== "poll") || (type === "draw" && linked.has(id))) return [];
    const history = rows(item.drawHistory);
    const last = history[0] && text(history[0].id) ? { id: text(history[0].id), published: history[0].published === true } : null;
    return [{
      id, type, title: text(item.title), status: text(item.status) || "DRAFT", published: item.published === true,
      entry: item.entryMode === "ENTRY", entries: entries.filter((moduleId) => moduleId === id).length, lastDraw: last,
      approved: questions.filter((moduleId) => moduleId === id).length, ranking: item.pollStyle === "ranking",
    }];
  });
}

/** 럭키드로우 화면의 무대 항목(participation-events의 drawEventsSnapshot) 중 현황이 카드로 보이는 룰렛·럭키번호·팀 투표. */
export function stageItemsOf(events: Array<{ kind: string; title: string; line: string; status: string }>): BoardSource["stageItems"] {
  return events.flatMap((event) => {
    const key = event.kind === "roulette" ? "roulette" as const : event.kind === "lucky" ? "lucky" as const : event.kind === "vote" ? "teamVote" as const : null;
    return key ? [{ key, title: event.title, detail: event.line, status: event.status }] : [];
  });
}

export function parseBoardSource(bootstrap: Record<string, unknown>, eventId: string, parsed: { features: string[]; drawPrograms: BoardProgram[]; stageItems: BoardSource["stageItems"] }): BoardSource | null {
  const workspace = record(record(bootstrap.workspaces)?.[eventId]);
  if (!workspace) return null;
  const modules = rows(workspace.modules);
  return {
    features: parsed.features,
    quizSets: rows(workspace.quizSets).flatMap((item) => (text(item.id) ? [{ id: text(item.id), title: text(item.title), moduleIds: keys(item.moduleIds) }] : [])),
    quizzes: modules.filter((item) => item.type === "quiz" && text(item.id)).map((item) => ({ id: text(item.id), revealed: item.revealed === true, status: text(item.status) || "DRAFT", title: text(item.title), answers: Array.isArray(item.answers) ? keys(item.answers) : text(item.answer) ? [text(item.answer)] : [] })),
    responseCounts: rows(workspace.responses).reduce<Record<string, number>>((counts, item) => { const id = text(item.moduleId); if (id) counts[id] = (counts[id] ?? 0) + 1; return counts; }, {}),
    responseRows: rows(workspace.responses).map((item) => ({ moduleId: text(item.moduleId), answer: text(item.answer), ratings: record(item.ratings) ?? {} })),
    surveyNames: Object.fromEntries(modules.filter((item) => item.type === "survey" && text(item.id)).map((item) => [text(item.id), keys(item.questions)])),
    pollOptions: Object.fromEntries(modules.filter((item) => item.type === "poll" && text(item.id)).map((item) => [text(item.id), keys(item.options)])),
    qaQuestions: rows(workspace.questions).flatMap((item) => (text(item.id) ? [{ id: text(item.id), moduleId: text(item.moduleId), text: text(item.text), name: text(item.name), answer: text(item.answer), approved: item.approved === true, likes: Array.isArray(item.likes) ? item.likes.length : 0 }] : [])),
    quizRankCount: Array.isArray(record(workspace.quizRanking)?.rows) ? (record(workspace.quizRanking)?.rows as unknown[]).length : 0,
    drawPrograms: parsed.drawPrograms,
    luckyProgramIds: rows(workspace.drawPrograms).filter((item) => item.requireLuckyNumber === true && text(item.id)).map((item) => text(item.id)),
    sceneRaw: workspace.screenScenes,
    logoFileId: text(record(record(workspace.branding)?.logo)?.fileId),
    venueName: text(record(workspace.venue)?.name),
    scenes: rows(workspace.screenScenes).flatMap((item) => (text(item.id) ? [{ id: text(item.id), title: text(item.title), revision: Number.isSafeInteger(item.revision) ? Number(item.revision) : 0 }] : [])),
    modules: boardModules(workspace, modules),
    closedModules: modules.filter((item) => (item.type === "draw" || item.type === "poll") && text(item.id) && (item.published !== true || item.status === "DRAFT")).map((item) => text(item.id)),
    drawModuleOf: Object.fromEntries(rows(workspace.drawPrograms).flatMap((item) => (text(item.id) && text(item.moduleId) ? [[text(item.id), text(item.moduleId)]] : []))),
    stageItems: parsed.stageItems,
    rouletteVersion: Number.isSafeInteger(workspace.rouletteConfigVersion) && Number(workspace.rouletteConfigVersion) >= 0 ? Number(workspace.rouletteConfigVersion) : 0,
    voteResultsPublished: record(workspace.voteConfig)?.resultsPublished === true,
    display: parseDisplay(workspace.display),
    quizLive: parseQuizLive(workspace.quizLive),
    spotlight: parseSpotlight(workspace.attendeeSpotlight),
  };
}

// ---- 카드 -------------------------------------------------------------------------------------

function idOf(key: string): string { return key.slice(key.indexOf(":") + 1); }
/** 무대 추첨 프로그램 하나를 진행하는 카드(경품 추첨·럭키번호 추첨). */
export function isProgramCard(card: Pick<BoardCard, "key">): boolean { return card.key.startsWith("draw:"); }

/** 화면 하나(행사 대형 화면 또는 독립 스크린의 프로그램 내용)가 이 카드를 보이고 있는지. */
export function displayShows(card: Pick<BoardCard, "key" | "kind">, display: Record<string, unknown> | BoardDisplay | null, source: Pick<BoardSource, "drawModuleOf">): boolean {
  if (!display) return false;
  const type = text(display.type);
  const id = idOf(card.key);
  if (card.kind === "scene") return type === "scene" && text(display.sceneId) === id;
  // 퀴즈의 실행 팝업에서 띄운 순위는 그 퀴즈의 것이고, 「퀴즈 순위」 카드는 행사 전체의 것이다.
  if (card.kind === "rank") return type === "quizrank" && !text(display.setId);
  if (card.kind === "quiz") return type === "quizrank" && card.key === `quizSet:${text(display.setId)}`;
  if (card.kind === "poll" || card.kind === "qa") return type === card.kind && text(display.moduleId) === id;
  if (card.kind === "pick") return type === "draw" && text(display.moduleId) === id;
  if (isProgramCard(card)) {
    if (type !== "draw") return false;
    if (text(display.programId)) return text(display.programId) === id;
    return text(display.moduleId) !== "" && text(display.moduleId) === source.drawModuleOf[id];
  }
  return false;
}

function quizKeyOf(live: QuizLive | null): string | null {
  if (!live || !live.active) return null;
  return live.setId ? `quizSet:${live.setId}` : "quizAll";
}

/** 지금 이 카드를 보이는 독립 스크린 id. */
export function screensShowing(card: Pick<BoardCard, "key" | "kind">, screens: BoardScreen[], source: BoardSource): string[] {
  return screens.filter((screen) => (card.kind === "quiz" && screen.quiz && quizKeyOf(source.quizLive) === card.key) || displayShows(card, screen.display, source)).map((screen) => screen.id);
}

/** 행사 대형 화면이 이 카드를 보이고 있는지(진행 중인 퀴즈는 퀴즈 장면, 그 퀴즈의 순위도 포함). */
export function mainShows(card: Pick<BoardCard, "key" | "kind">, source: BoardSource): boolean {
  if (card.kind === "quiz" && quizKeyOf(source.quizLive) === card.key && source.display.type === "quiz") return true;
  return displayShows(card, source.display, source);
}

/** 이 카드를 참가자 휴대폰에 띄울 때 보낼 attendee.spotlight.set 입력. 휴대폰에 띄울 수 없으면 null. */
export function spotlightOf(card: Pick<BoardCard, "key" | "kind">, source: Pick<BoardSource, "drawModuleOf">): Record<string, unknown> | null {
  const id = idOf(card.key);
  if (card.kind === "poll" || card.kind === "qa" || card.kind === "survey" || card.kind === "pick") return { kind: "module", moduleId: id };
  if (card.kind === "quiz") return { kind: "quiz" };
  if (isProgramCard(card)) return source.drawModuleOf[id] ? { kind: "module", moduleId: source.drawModuleOf[id] } : null;
  if (card.kind === "roulette") return { kind: "roulette" };
  if (card.kind === "teamVote") return { kind: "vote" };
  if (card.kind === "lucky") return { kind: "lucky" };
  return null;
}

/** 참가자 휴대폰이 지금 이 카드를 띄우고 있는지. */
export function phonesShow(card: Pick<BoardCard, "key" | "kind">, source: BoardSource): boolean {
  const spot = source.spotlight;
  const mine = spotlightOf(card, source);
  if (!spot || !mine || spot.kind !== mine.kind) return false;
  // 휴대폰의 퀴즈 알림은 지금 진행 중인 퀴즈의 것이다(다른 퀴즈 카드나 끝난 퀴즈의 것이 아니다).
  if (card.kind === "quiz") return quizKeyOf(source.quizLive) === card.key;
  return mine.kind !== "module" || spot.moduleId === mine.moduleId;
}

function moduleState(module: BoardModule): CardState {
  if (module.status === "OPEN" && module.published) return "live";
  if (module.status === "CLOSED") return module.type === "draw" && !module.lastDraw?.published ? "live" : "done";
  return "ready";
}

/** 준비된 모든 것을 종류 순서로: 럭키드로우 → 투표 → 퀴즈(+순위) → Q&A → 만족도 → 장면 → 룰렛·럭키번호·팀 투표. */
export function boardCards(source: BoardSource, screens: BoardScreen[] = []): BoardCard[] {
  const on = new Set(source.features);
  const lucky = new Set(source.luckyProgramIds ?? []);
  const cards: Array<Omit<BoardCard, "state"> & { base: CardState }> = [];
  const modulesOf = (type: BoardModule["type"]) => (on.has(type) ? source.modules.filter((item) => item.type === type) : []);
  if (on.has("draw")) {
    for (const program of source.drawPrograms) {
      const base: CardState = program.reveal || (program.status === "OPEN" && program.winners < program.quota) ? "live"
        : program.status === "CLOSED" || (program.quota > 0 && program.winners >= program.quota) ? "done" : "ready";
      const isLucky = lucky.has(program.id);
      cards.push({
        key: `draw:${program.id}`, kind: isLucky ? "lucky" : "draw", title: program.name || (isLucky ? "이름 없는 럭키번호 추첨" : "이름 없는 경품 추첨"),
        detail: `당첨 ${program.winners}/${program.quota}명${isLucky ? " · 번호 칸 공개" : ""}`, reach: "screen", phones: Boolean(source.drawModuleOf[program.id]), base,
      });
    }
  }
  for (const module of modulesOf("draw")) {
    cards.push({ key: `pick:${module.id}`, kind: "pick", title: module.title || "이름 없는 추첨", detail: module.entry ? `응모 ${module.entries}명` : "입장자 추첨", reach: "screen", phones: true, base: moduleState(module) });
  }
  for (const module of modulesOf("poll")) {
    cards.push({ key: `poll:${module.id}`, kind: "poll", title: module.title || "이름 없는 투표", detail: module.ranking ? "득표순 보기" : "참가자 휴대폰으로 투표", reach: "screen", phones: true, base: moduleState(module) });
  }
  if (on.has("quiz")) {
    const running = quizKeyOf(source.quizLive);
    const quizState = (key: string, ids: string[]): CardState => (running === key ? "live"
      : ids.length > 0 && ids.every((id) => source.quizzes.find((quiz) => quiz.id === id)?.revealed) ? "done" : "ready");
    // 문제가 빠져 빈 묶음만 남았으면 묶음 대신 「전체 문제」 카드가 남은 문제를 진행한다(문제가 현황에서 사라지지 않게).
    const emptySet = (set: BoardSource["quizSets"][number]) => !set.moduleIds.some((id) => source.quizzes.some((quiz) => quiz.id === id));
    const loose = source.quizzes.length > 0 && source.quizSets.every(emptySet);
    for (const set of loose ? [] : source.quizSets) {
      const ids = set.moduleIds.filter((id) => source.quizzes.some((quiz) => quiz.id === id));
      const key = `quizSet:${set.id}`;
      cards.push({ key, kind: "quiz", title: set.title || "이름 없는 퀴즈", detail: `${ids.length}문제`, reach: "screen", phones: true, base: quizState(key, ids) });
    }
    if (loose) {
      cards.push({ key: "quizAll", kind: "quiz", title: "퀴즈 전체 문제", detail: `${source.quizzes.length}문제`, reach: "screen", phones: true, base: quizState("quizAll", source.quizzes.map((quiz) => quiz.id)) });
    }
    if (source.quizzes.length) {
      cards.push({ key: "quizRank", kind: "rank", title: "퀴즈 순위", detail: source.quizRankCount ? `정답 수 순위 · ${source.quizRankCount}명` : "아직 응답 없음", reach: "screen", phones: false, base: "ready" });
    }
  }
  for (const module of modulesOf("qa")) {
    cards.push({ key: `qa:${module.id}`, kind: "qa", title: module.title || "이름 없는 Q&A", detail: `승인한 질문 ${module.approved}개`, reach: "screen", phones: true, base: moduleState(module) });
  }
  for (const module of modulesOf("survey")) {
    cards.push({ key: `survey:${module.id}`, kind: "survey", title: module.title || "이름 없는 만족도", detail: "참가자 휴대폰에서 응답", reach: "phones", phones: true, base: moduleState(module) });
  }
  if (on.has("screen")) {
    for (const scene of source.scenes) cards.push({ key: `scene:${scene.id}`, kind: "scene", title: scene.title || "제목 없는 장면", detail: "대형 화면 장면", reach: "screen", phones: false, base: "ready" });
  }
  for (const item of source.stageItems) {
    // 럭키번호 추첨을 만들었으면 그 추첨 카드가 럭키번호를 진행한다(번호 칸 공개). 없을 때만 「번호 보여 주기」 카드.
    if (item.key === "lucky" && lucky.size > 0) continue;
    const base: CardState = item.status === "OPEN" ? "live" : item.status === "CLOSED" ? (item.key === "teamVote" && !source.voteResultsPublished ? "live" : "done") : "ready";
    cards.push({ key: item.key, kind: item.key, title: item.title, detail: item.key === "lucky" ? item.detail.replace(/^럭키번호 · /u, "") : item.detail, reach: "phones", phones: true, base: item.key === "lucky" ? "ready" : base });
  }
  return cards.map(({ base, ...card }) => {
    const shown = (card.reach === "screen" && (mainShows(card, source) || screensShowing(card, screens, source).length > 0)) || phonesShow(card, source);
    return { ...card, state: shown ? "onAir" : base };
  });
}

/** 맨 위 한 줄에 쓸, 지금 행사 대형 화면에 띄운 카드. */
export function onAirCard(cards: BoardCard[], source: BoardSource): BoardCard | null {
  return cards.find((card) => card.reach === "screen" && mainShows(card, source)) ?? null;
}

/** 지금 참가자 휴대폰에 띄운 카드. */
export function phonesCard(cards: BoardCard[], source: BoardSource): BoardCard | null {
  return cards.find((card) => phonesShow(card, source)) ?? null;
}

// ---- 화면 고르기(복수) ---------------------------------------------------------------------------

/** 발표 화면(HDMI, 이 기기에서 새 창) · 행사 대형 화면(주소로 연 화면) · 독립 스크린 하나 · 참가자 휴대폰. */
export type Target = { kind: "hdmi" } | { kind: "main" } | { kind: "screen"; id: string } | { kind: "phones" };

export function targetKey(target: Target): string { return target.kind === "screen" ? `screen:${target.id}` : target.kind; }
export function parseTargetKey(value: string | null): Target | null {
  if (value === "hdmi" || value === "main" || value === "phones") return { kind: value };
  if (value && value.startsWith("screen:") && value.length > 7) return { kind: "screen", id: value.slice(7) };
  return null;
}
/** 기억한 선택(쉼표로 이은 키). 알아볼 수 없는 키는 버린다. */
export function parseTargetKeys(value: string | null): Target[] {
  return (value ?? "").split(",").flatMap((item) => { const target = parseTargetKey(item.trim()); return target ? [target] : []; });
}
export function targetKeys(targets: Target[]): string { return targets.map(targetKey).join(","); }

/** 이 카드가 쓸 수 있는 화면. 장면·순위는 휴대폰에 없고, 장면은 독립 스크린에 따로 고정하지 않는다(서버 규칙). */
export function allowedTargets(card: Pick<BoardCard, "kind" | "reach" | "phones">, screenOn: boolean, screens: Array<Pick<BoardScreen, "id">>): Target[] {
  const phones: Target[] = card.phones ? [{ kind: "phones" }] : [];
  if (card.reach === "phones") return phones;
  const big: Target[] = screenOn
    ? [{ kind: "hdmi" }, { kind: "main" }, ...(card.kind === "scene" ? [] : screens.map((screen) => ({ kind: "screen" as const, id: screen.id })))]
    : [];
  return [...big, ...phones];
}

/** 기억한 마지막 선택 중 이 카드에 맞는 것들, 하나도 맞지 않으면 첫 선택지. */
export function defaultTargets(remembered: Target[], allowed: Target[]): Target[] {
  const fit = remembered.filter((item) => allowed.some((entry) => targetKey(entry) === targetKey(item)));
  if (fit.length) return fit;
  return allowed[0] ? [allowed[0]] : [];
}

/** 고른 화면들을 명령의 단위로: 행사 대형 화면(HDMI 창도 같은 화면) · 독립 스크린 id들 · 참가자 휴대폰. */
export function spread(targets: Target[]): { main: boolean; screenIds: string[]; phones: boolean; big: boolean } {
  const main = targets.some((item) => item.kind === "main" || item.kind === "hdmi");
  const screenIds = [...new Set(targets.flatMap((item) => (item.kind === "screen" ? [item.id] : [])))];
  return { main, screenIds, phones: targets.some((item) => item.kind === "phones"), big: main || screenIds.length > 0 };
}

/** 조작 패널의 「결과 보이기」류가 띄울 곳: 고른 대형 화면들, 대형 화면을 고르지 않았으면 행사 대형 화면. */
export function showWhere(targets: Target[]): { main: boolean; screenIds: string[] } {
  const where = spread(targets);
  return where.big ? { main: where.main, screenIds: where.screenIds } : { main: true, screenIds: [] };
}

/** 진행(quizLive) 밖에서 따로 열려 있는 퀴즈 문제. 퀴즈를 시작하려면 먼저 마감해야 한다. */
export function openQuizIds(source: BoardSource): string[] {
  return source.quizLive?.active ? [] : source.quizzes.filter((quiz) => quiz.status === "OPEN").map((quiz) => quiz.id);
}

// ---- 실행: 보낼 명령 차례 -----------------------------------------------------------------------

export type Step =
  | { command: string; payload: Record<string, unknown>; /** 응답의 program.revision을 뒤 추첨에 쓴다. */ takesRevision?: boolean }
  /** 고른 대형 화면들에 보일 display(대형 화면 display.set · 독립 스크린 program 내용이 같은 모양). */
  | { show: Record<string, unknown> };

/** 「실행」 한 번에 보낼 명령. 비어 있으면 이미 실행 중이라 조작 패널만 연다. */
export function launchSteps(card: Pick<BoardCard, "key" | "kind">, source: BoardSource, targets: Target[]): Step[] {
  const id = idOf(card.key);
  const where = spread(targets);
  const module = source.modules.find((item) => item.id === id);
  const open = (moduleId: string): Step => ({ command: "module.status", payload: { id: moduleId, status: "OPEN" } });
  const unopened = (item: BoardModule) => item.status === "DRAFT" || !item.published;
  const show = (display: Record<string, unknown>): Step[] => (where.big ? [{ show: display }] : []);
  const spot = spotlightOf(card, source);
  const push: Step[] = where.phones && spot ? [{ command: "attendee.spotlight.set", payload: spot }] : [];
  if (card.kind === "poll" && module) return [...(unopened(module) ? [open(id)] : []), ...show({ type: "poll", moduleId: id }), ...push];
  // 승인한 질문이 아직 없어도 띄운다: 대형 화면은 참여 QR과 함께 질문을 받는 안내가 되고, 승인하면 그 자리에 질문이 나온다.
  if (card.kind === "qa" && module) return [...(unopened(module) ? [open(id)] : []), ...show({ type: "qa", moduleId: id }), ...push];
  if (card.kind === "survey" && module) return [...(unopened(module) ? [open(id)] : []), ...push];
  if (card.kind === "pick" && module) {
    const steps: Step[] = unopened(module) ? [open(id)] : [];
    // 결과를 공개하기 전에는 응모(추첨) 안내 장면이, 공개한 뒤에는 결과가 나온다.
    steps.push(...show({ type: "draw", moduleId: id, ...(module.lastDraw?.published ? { drawId: module.lastDraw.id } : {}) }));
    return [...steps, ...push];
  }
  if (card.kind === "quiz") {
    if (quizKeyOf(source.quizLive) === card.key) return push;
    const setId = card.key.startsWith("quizSet:") ? id : null;
    // 현황 밖(전체 이벤트 목록)에서 따로 열어 둔 문제가 있으면 서버가 시작을 거절한다. 그 문제를 마감하고 시작한다(실행 팝업이 미리 알린다).
    const closing: Step[] = openQuizIds(source).map((quizId) => ({ command: "module.status", payload: { id: quizId, status: "CLOSED" } }));
    return [...closing, { command: "quiz.live.start", payload: { expectedRevision: source.quizLive?.revision ?? 0, ...(setId ? { setId } : {}), screens: { main: where.main, screenIds: where.screenIds } } }, ...push];
  }
  if (card.kind === "rank") return show({ type: "quizrank" });
  if (card.kind === "scene") return show({ type: "scene", sceneId: id });
  if (isProgramCard(card)) {
    const program = source.drawPrograms.find((item) => item.id === id);
    if (!program) return [];
    const moduleId = source.drawModuleOf[id] ?? "";
    const steps: Step[] = [];
    if (moduleId && source.closedModules.includes(moduleId)) steps.push(open(moduleId));
    // 준비 중인 럭키드로우는 진행 중으로 연다(럭키드로우 화면의 「운영 시작」과 같은 명령).
    if (program.status === "DRAFT") steps.push({ command: "draw.program.save", payload: { id, status: "OPEN", published: true }, takesRevision: true });
    // 대형 화면은 추첨 준비 장면으로: 「돌리기」를 누르면 그 자리에서 결과가 나온다.
    if (moduleId && program.status !== "CLOSED" && program.winners < program.quota && !program.reveal) {
      steps.push(...show({ type: "draw", moduleId, ready: true, programId: id }));
    }
    return [...steps, ...push];
  }
  if (card.kind === "roulette") {
    const item = source.stageItems.find((entry) => entry.key === "roulette");
    const opening: Step[] = item && item.status !== "OPEN" ? [{ command: "roulette.config.save-reviewed", payload: { expectedVersion: source.rouletteVersion ?? 0, status: "OPEN" } }] : [];
    return [...opening, ...push];
  }
  if (card.kind === "teamVote") {
    const item = source.stageItems.find((entry) => entry.key === "teamVote");
    const opening: Step[] = item && item.status === "DRAFT" ? [{ command: "vote.config.save", payload: { status: "OPEN" } }] : [];
    return [...opening, ...push];
  }
  if (card.kind === "lucky") return push;
  return [];
}

// ---- 조작 패널 --------------------------------------------------------------------------------

export type Control = {
  id: string; label: string; primary: boolean;
  /** 보낼 명령. show는 고른 대형 화면들(없으면 행사 대형 화면)에 띄운다. 비어 있으면 누를 일이 없다는 안내 버튼(비활성). */
  steps: Step[];
  disabled?: boolean; hint?: string;
  /** 되돌릴 수 없는 마감: 누르면 이 말로 한 번 묻는다. */
  confirm?: string;
  /** 명령이 아니라 만들기 팝업을 여는 버튼(럭키번호 무대 추첨). */
  action?: "luckyDraw";
};

function revealLabel(by: "name" | "number", revealed: number, total: number): string {
  if (revealed === 0) return by === "name" ? "성 공개" : "첫 칸 공개";
  if (revealed === 1 && total > 1) return by === "name" ? "마지막 글자 공개" : "마지막 칸 공개";
  return "다음 칸 공개";
}

const NO_RANK_HINT = "정답이 있는 퀴즈에 응답이 모이면 순위를 띄울 수 있습니다.";

export function controls(card: Pick<BoardCard, "key" | "kind">, source: BoardSource, targets: Target[]): Control[] {
  const id = idOf(card.key);
  const module = source.modules.find((item) => item.id === id);
  // 휴대폰만으로 실행한 뒤 결과·순위를 띄우는 버튼은 행사 대형 화면으로 보낸다(showWhere).
  const where = showWhere(targets);
  const show = (display: Record<string, unknown>): Step[] => [{ show: display }];
  const status = (label: string, next: "OPEN" | "CLOSED", primary = true, confirm?: string): Control => ({ id: `status-${next}`, label, primary, steps: [{ command: "module.status", payload: { id, status: next } }], ...(confirm ? { confirm } : {}) });
  const showing = where.main && !where.screenIds.length && mainShows(card, source);
  if (card.kind === "poll" && module) {
    if (module.status === "OPEN") return [status("투표 마감", "CLOSED", true, "투표를 마감할까요? 마감하면 참가자가 더 투표할 수 없습니다.")];
    if (module.status === "CLOSED") return [{ id: "result", label: "결과 보이기", primary: true, steps: show({ type: "poll", moduleId: id }), disabled: showing, ...(showing ? { hint: "대형 화면에 최종 결과가 나가고 있습니다." } : {}) }];
    return [status("투표 시작", "OPEN")];
  }
  if (card.kind === "qa" && module) {
    const none = module.approved === 0;
    const showQa: Control = {
      id: "qa", label: none ? "질문 받는 화면 띄우기" : "승인한 질문 띄우기", primary: true, steps: show({ type: "qa", moduleId: id }),
      disabled: showing || (none && module.status !== "OPEN"),
      ...(none ? { hint: showing ? "대형 화면에 질문을 받는 안내가 나가고 있습니다. 아래에서 승인하면 질문이 나옵니다." : "아래에서 질문을 승인하면 그 질문이 대형 화면에 나옵니다." } : {}),
    };
    return module.status === "OPEN" ? [showQa, status("질문 받기 마감", "CLOSED", false, "질문 받기를 마감할까요? 마감하면 새 질문을 받지 않습니다.")] : [showQa];
  }
  if (card.kind === "survey" && module) {
    if (module.status === "OPEN") return [status("응답 마감", "CLOSED", true, "응답을 마감할까요? 마감하면 참가자가 더 응답할 수 없습니다.")];
    if (module.status === "CLOSED") return [{ id: "done", label: "응답을 마감했습니다", primary: false, steps: [], disabled: true, hint: "결과는 아래에서 봅니다." }];
    return [status("응답 받기 시작", "OPEN")];
  }
  if (card.kind === "pick" && module) {
    const last = module.lastDraw;
    if (last && !last.published) return [{ id: "publish", label: "결과 공개", primary: true, steps: [{ command: "draw.publish", payload: { id, expectedDrawId: last.id } }, ...show({ type: "draw", moduleId: id, drawId: last.id })] }];
    if (module.entry && module.status === "OPEN") return [status(`응모 마감 (${module.entries}명)`, "CLOSED", true, "응모를 마감할까요? 마감하면 더 응모할 수 없습니다.")];
    if (module.status === "DRAFT" || !module.published) return [status(module.entry ? "응모 받기 시작" : "추첨 열기", "OPEN")];
    if (module.status === "CLOSED" && !module.entry) return [{ id: "closed", label: "추첨을 마감했습니다", primary: false, steps: [], disabled: true }];
    return [{ id: "run", label: last ? "한 번 더 추첨" : "추첨하기", primary: true, steps: [{ command: "draw.run", payload: { id, count: 1 } }] }];
  }
  if (card.kind === "quiz") {
    const live = source.quizLive;
    const ids = card.key === "quizAll" ? source.quizzes.map((quiz) => quiz.id) : source.quizSets.find((set) => `quizSet:${set.id}` === card.key)?.moduleIds ?? [];
    const setId = card.key === "quizAll" ? "" : id;
    // 이 퀴즈의 문제에 낸 답만 센다(행사에서 여러 퀴즈를 진행해도 이 퀴즈의 순위가 나온다).
    const noRank = source.quizRankCount === 0 || (setId !== "" && !ids.some((quizId) => (source.responseCounts?.[quizId] ?? 0) > 0));
    const rank: Control = { id: "rank", label: "순위 보이기", primary: false, steps: show({ type: "quizrank", ...(setId ? { setId } : {}) }), disabled: noRank, ...(noRank ? { hint: NO_RANK_HINT } : {}) };
    if (!live?.active || quizKeyOf(live) !== card.key) {
      const finished = ids.length > 0 && ids.every((quizId) => source.quizzes.find((quiz) => quiz.id === quizId)?.revealed);
      const busy = Boolean(live?.active);
      const hint = finished ? "모든 문제의 정답을 공개했습니다." : busy ? "다른 퀴즈가 진행 중입니다. 그 퀴즈를 끝낸 뒤 시작하세요." : "";
      return [{ id: "start", label: finished ? "퀴즈를 마쳤습니다" : "퀴즈 시작", primary: !finished, steps: launchSteps(card, source, targets), disabled: busy || finished, ...(hint ? { hint } : {}) }, { ...rank, primary: finished }];
    }
    const next = (label: string): Control => ({ id: "next", label, primary: true, steps: [{ command: "quiz.live.next", payload: { expectedRevision: live.revision } }] });
    if (live.phase === "INTRO") return [next("첫 문제 보이기"), rank];
    if (live.phase === "QUESTION" || live.phase === "CLOSED") return [next("정답 공개"), rank];
    // 전체 문제 진행은 시작한 뒤 추가된 문제가 대기열 끝에 붙는다.
    const more = !live.setId ? source.quizzes.filter((quiz) => !quiz.revealed && !live.moduleIds.includes(quiz.id)).length : 0;
    const last = live.index + 1 >= live.moduleIds.length && more === 0;
    return [last ? { ...next("퀴즈 마치기"), confirm: "퀴즈를 마칠까요? 마치면 이 퀴즈는 다시 진행할 수 없습니다." } : next("다음 문제"), rank];
  }
  if (card.kind === "rank") {
    return [{ id: "rank", label: "순위 보이기", primary: true, steps: show({ type: "quizrank" }), disabled: source.quizRankCount === 0 || showing, ...(source.quizRankCount === 0 ? { hint: NO_RANK_HINT } : {}) }];
  }
  if (card.kind === "scene") {
    const at = source.scenes.findIndex((scene) => scene.id === id);
    const prev = at > 0 ? source.scenes[at - 1] : undefined;
    const next = at >= 0 ? source.scenes[at + 1] : undefined;
    return [
      { id: "prev", label: "← 이전 장면", primary: false, steps: prev ? show({ type: "scene", sceneId: prev.id }) : [], disabled: !prev },
      { id: "next", label: "다음 장면 →", primary: true, steps: next ? show({ type: "scene", sceneId: next.id }) : [], disabled: !next },
    ];
  }
  if (isProgramCard(card)) {
    const program = source.drawPrograms.find((item) => item.id === id);
    if (!program) return [];
    if (program.reveal) {
      return [{ id: "reveal", label: revealLabel(program.reveal.by, program.reveal.revealed, program.reveal.values.length), primary: true, steps: [{ command: "draw.reveal.next", payload: { id, outcomeId: program.reveal.outcomeId, expectedRevealed: program.reveal.revealed } }] }];
    }
    if (program.quota > 0 && program.winners >= program.quota) return [{ id: "done", label: "당첨 인원을 모두 뽑았습니다", primary: false, steps: [], disabled: true }];
    if (program.status === "CLOSED") return [{ id: "closed", label: "종료된 추첨", primary: false, steps: [], disabled: true }, { id: "reopen", label: "추첨 다시 열기", primary: false, steps: [{ command: "draw.program.save", payload: { id, status: "OPEN", published: true } }] }];
    return [{ id: "run", label: program.winners === 0 ? "추첨하기" : "한 명 더 추첨", primary: true, steps: [{ command: "draw.program.run", payload: { id, count: 1, expectedRevision: program.revision, showOnScreen: spread(targets).main } }] }];
  }
  if (card.kind === "roulette") {
    const open = source.stageItems.find((entry) => entry.key === "roulette")?.status === "OPEN";
    const save = (next: "OPEN" | "CLOSED"): Step[] => [{ command: "roulette.config.save-reviewed", payload: { expectedVersion: source.rouletteVersion ?? 0, status: next } }];
    return open
      ? [{ id: "roulette-close", label: "룰렛 마감", primary: true, steps: save("CLOSED"), hint: "참가자 휴대폰에서 룰렛을 돌리는 중입니다. 마감하면 더 돌릴 수 없습니다.", confirm: "룰렛을 마감할까요? 마감하면 참가자가 더 돌릴 수 없습니다." }]
      : [{ id: "roulette-open", label: "룰렛 열기", primary: true, steps: save("OPEN") }];
  }
  if (card.kind === "teamVote") {
    const status = source.stageItems.find((entry) => entry.key === "teamVote")?.status ?? "DRAFT";
    if (status === "OPEN") return [{ id: "vote-close", label: "투표 마감", primary: true, steps: [{ command: "vote.config.save", payload: { status: "CLOSED" } }], confirm: "팀 투표를 마감할까요? 마감하면 참가자가 더 투표할 수 없습니다." }];
    if (status === "CLOSED" && !source.voteResultsPublished) return [{ id: "vote-publish", label: "결과 공개", primary: true, steps: [{ command: "vote.config.save", payload: { resultsPublished: true } }], hint: "참가자 휴대폰에 팀별 득표가 보입니다." }];
    if (status === "CLOSED") return [{ id: "vote-done", label: "결과를 공개했습니다", primary: false, steps: [], disabled: true }];
    return [{ id: "vote-open", label: "투표 시작", primary: true, steps: [{ command: "vote.config.save", payload: { status: "OPEN" } }] }];
  }
  if (card.kind === "lucky") {
    return [{ id: "lucky-none", label: "무대 추첨 만들기", primary: true, steps: [], action: "luckyDraw", hint: "참가자 휴대폰에는 각자의 번호가 보입니다. 무대에서 번호를 뽑으려면 추첨을 만드세요. 만들면 이 카드가 럭키번호 추첨 카드로 바뀝니다." }];
  }
  return [];
}

/** 장면 카드에서 ←/→로 옮긴 뒤 조작 패널이 따라갈 장면 키(대형 화면에 띄운 장면). */
export function sceneKeyAfter(source: BoardSource, fallback: string): string {
  return source.display.type === "scene" && source.display.sceneId ? `scene:${source.display.sceneId}` : fallback;
}

/**
 * 「화면에서 내리기」가 보낼 것: 이 카드를 보이는 모든 화면에서 내린다. 행사 대형 화면은 대기 화면, 고정한 독립 스크린은 환영 화면,
 * 참가자 휴대폰은 이 카드를 가리킬 때만 내린다(조건부라 다른 운영자가 새로 띄운 것은 그대로). 진행 중인 퀴즈는 끝낸다.
 */
export function lowerSteps(card: Pick<BoardCard, "key" | "kind">, source: BoardSource, screens: BoardScreen[]): Step[] {
  const steps: Step[] = [];
  const live = card.kind === "quiz" && source.quizLive && quizKeyOf(source.quizLive) === card.key ? source.quizLive : null;
  if (live) steps.push({ command: "quiz.live.end", payload: { expectedRevision: live.revision } });
  // 퀴즈를 끝내면 서버가 문제 화면을 돌려놓는다. 순위를 띄워 둔 화면은 여기서 내린다.
  if (live ? displayShows(card, source.display, source) : mainShows(card, source)) steps.push({ command: "display.set", payload: { type: "idle" } });
  const showing = live ? screens.filter((screen) => displayShows(card, screen.display, source)).map((screen) => screen.id) : screensShowing(card, screens, source);
  if (showing.length) {
    const expected = Object.fromEntries(showing.map((screenId) => [screenId, screens.find((screen) => screen.id === screenId)?.revision ?? 0]));
    steps.push({ command: "screen.content.set", payload: { targets: showing, expected, content: { kind: "welcome" } } });
  }
  const spot = spotlightOf(card, source);
  if (spot && phonesShow(card, source)) steps.push({ command: "attendee.spotlight.set", payload: { kind: "none", ifKind: spot.kind, ...(typeof spot.moduleId === "string" ? { ifModuleId: spot.moduleId } : {}) } });
  return steps;
}

// ---- 설정·삭제 ---------------------------------------------------------------------------------

export type RemoveSpec = { steps: Step[]; summary: string };

function liveLead(card: Pick<BoardCard, "state">): string {
  if (card.state === "onAir") return "지금 화면에 떠 있습니다. 삭제하면 화면에서 내려지고 진행이 끝납니다. ";
  if (card.state === "live") return "지금 진행 중입니다. 삭제하면 진행이 끝납니다. ";
  return "";
}

/** 카드의 「삭제」가 보낼 명령과 확인 팝업 문장. 지울 수 없는 카드(퀴즈 전체·순위·룰렛·럭키번호·팀 투표)는 null(설정에서 관리). */
export function removeSpec(card: Pick<BoardCard, "key" | "kind" | "title" | "state">, source: BoardSource): RemoveSpec | null {
  const id = idOf(card.key);
  const lead = liveLead(card);
  const name = CARD_KIND_LABEL[card.kind];
  if (isProgramCard(card)) {
    const program = source.drawPrograms.find((item) => item.id === id);
    if (!program) return null;
    return { steps: [{ command: "draw.program.delete", payload: { id } }], summary: `${lead}${name} ‘${card.title}’ 이벤트를 삭제합니다. ${program.winners ? `당첨 기록 ${program.winners}건도 함께 지워집니다. 이미 만든 경품 지급 기록은 남습니다. ` : ""}지운 뒤에는 되돌릴 수 없습니다.` };
  }
  if (card.kind === "pick" || card.kind === "poll" || card.kind === "qa" || card.kind === "survey") {
    if (!source.modules.some((item) => item.id === id)) return null;
    const losses = card.kind === "qa" ? "받은 질문" : card.kind === "pick" ? "응모와 추첨 기록" : "받은 응답";
    return { steps: [{ command: "module.remove", payload: { id } }], summary: `${lead}${name} ‘${card.title}’ 이벤트를 삭제합니다. ${losses}도 함께 지워집니다. 지운 뒤에는 되돌릴 수 없습니다.` };
  }
  if (card.key === "quizAll") {
    // 묶이지 않은 문제 전체: 문제를 하나씩 지우고, 그 카드가 가린 빈 묶음도 정리한다.
    if (!source.quizzes.length) return null;
    return {
      steps: [...source.quizzes.map((quiz): Step => ({ command: "module.remove", payload: { id: quiz.id } })), ...source.quizSets.map((set): Step => ({ command: "quiz.set.delete", payload: { id: set.id } }))],
      summary: `${lead}퀴즈 문제 ${source.quizzes.length}개를 모두 삭제합니다. 받은 답도 함께 지워집니다. 지운 뒤에는 되돌릴 수 없습니다.`,
    };
  }
  if (card.kind === "quiz" && card.key.startsWith("quizSet:")) {
    const set = source.quizSets.find((item) => item.id === id);
    if (!set) return null;
    const end: Step[] = source.quizLive && quizKeyOf(source.quizLive) === card.key ? [{ command: "quiz.live.end", payload: { expectedRevision: source.quizLive.revision } }] : [];
    return { steps: [...end, { command: "quiz.set.delete", payload: { id } }], summary: `${lead}퀴즈 ‘${card.title}’ 묶음을 삭제합니다. 묶음에 든 문제 ${set.moduleIds.length}개는 지워지지 않고 「전체 이벤트 목록」의 퀴즈에 남습니다.` };
  }
  if (card.kind === "scene") {
    const scene = source.scenes.find((item) => item.id === id);
    if (!scene) return null;
    return { steps: [{ command: "scene.delete", payload: { id, expectedRevision: scene.revision ?? 0 } }], summary: `${lead}전광판 ‘${card.title}’ 장면을 삭제합니다. 지운 뒤에는 되돌릴 수 없습니다.` };
  }
  return null;
}

// ---- ＋ 만들기 ---------------------------------------------------------------------------------

export type CreateChoice = { id: string; label: string; hint: string; icon: string; feature: string; group: string };
/** 종류 이름과 이벤트 이름이 같으면 한 번만 적는다(「경품 추첨 · 경품 추첨」처럼 겹치지 않게). */
export function cardName(card: Pick<BoardCard, "kind" | "title">): string {
  return card.title === CARD_KIND_LABEL[card.kind] ? card.title : `${CARD_KIND_LABEL[card.kind]} · ${card.title}`;
}
/** 「＋ 만들기」의 종류: 고르면 현황 위 팝업(EventEditor)을 연다. */
export const CREATE_CHOICES: readonly CreateChoice[] = [
  { id: "draw", label: "경품 추첨", hint: "입장한 사람 중에서 무대에서 돌려 뽑습니다", icon: "draw", feature: "draw", group: "추첨" },
  { id: "roulette", label: "모바일 룰렛", hint: "참가자가 자기 휴대폰에서 돌립니다", icon: "roulette", feature: "draw", group: "추첨" },
  { id: "lucky", label: "럭키번호", hint: "참가자마다 번호를 주고 무대에서 번호를 뽑습니다", icon: "lucky", feature: "draw", group: "추첨" },
  { id: "pick", label: "응모형 추첨", hint: "응모한 사람 중에서만 뽑습니다", icon: "draw", feature: "draw", group: "추첨" },
  { id: "poll", label: "투표", hint: "질문 하나에 보기를 고르게 합니다", icon: "poll", feature: "poll", group: "투표" },
  { id: "teamVote", label: "팀 투표", hint: "팀이나 작품 가운데 고르게 합니다", icon: "vote", feature: "poll", group: "투표" },
  { id: "quiz", label: "퀴즈", hint: "맞힌 개수로 순위를 매깁니다", icon: "quiz", feature: "quiz", group: "퀴즈·질문·평가" },
  { id: "qa", label: "Q&A", hint: "질문을 받아 승인한 것만 보여 줍니다", icon: "qa", feature: "qa", group: "퀴즈·질문·평가" },
  { id: "survey", label: "만족도 평가", hint: "별점과 의견을 받습니다", icon: "survey", feature: "survey", group: "퀴즈·질문·평가" },
  { id: "scene", label: "전광판 장면", hint: "글과 사진으로 직접 꾸밉니다", icon: "board", feature: "screen", group: "화면" },
];

/** 서버가 알려 준 말을 운영자 말로. */
export function friendlyError(status: number, code: string, message: string): string {
  if (code === "DRAW_REVEAL_PENDING") return "앞 사람의 칸 공개가 끝나지 않았습니다. 칸을 모두 공개한 뒤 다시 추첨하세요.";
  if (code === "QUIZ_LIVE_OPEN_EXISTS") return "열려 있는 퀴즈 문제가 있습니다. 「실행」을 한 번 더 누르면 그 문제를 마감하고 시작합니다.";
  if (code === "QUIZ_LIVE_EMPTY") return "이 퀴즈는 모든 문제의 정답을 이미 공개했습니다.";
  if (code === "SPOTLIGHT_NOT_PUBLIC") return "아직 참가자에게 공개하지 않아 휴대폰에 띄우지 못했습니다. 한 번 더 실행해 주세요.";
  if (code === "ROULETTE_CONFIG_CHANGED") return "룰렛 설정이 다른 곳에서 바뀌었습니다. 최신 상태로 다시 불러왔으니 한 번 더 눌러 주세요.";
  if (status === 409 && /참가자가 부족|대상 업체가 부족/.test(message)) return "추첨할 수 있는 참가자가 남아 있지 않습니다. 입장한 참가자와 당첨 제외 설정을 확인하세요.";
  return message || "처리하지 못했습니다.";
}
