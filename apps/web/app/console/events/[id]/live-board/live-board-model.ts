// 라이브 이벤트 현황의 순수 모델 (owner 2026-12-22: 「라이브 진행」을 걷어 내고 현황 → 화면 고르기 → 실행).
// 준비된 이벤트를 카드로 모으고(종류·이름·상태), 카드 하나를 고른 화면에 실행할 때 보낼 기존 명령의 차례와, 실행 뒤 조작 패널의
// 큰 버튼을 고른다. 새 서버 명령은 없다: module.status · draw.program.save · draw.program.run · draw.reveal.next · draw.run ·
// draw.publish · display.set · screen.content.set · quiz.live.start/next/end 를 같은 입력으로 보낸다. 서버·화면을 부르지 않는다.
// (테스트가 이 파일을 그대로 불러오므로 실행 시점 import는 두지 않는다.)

export type CardKind = "draw" | "pick" | "poll" | "quiz" | "rank" | "qa" | "survey" | "scene" | "roulette" | "lucky" | "teamVote";
/** 준비됨 · 진행 중 · 화면에 띄움 · 끝남 */
export type CardState = "ready" | "live" | "onAir" | "done";
export const CARD_STATE_LABEL: Record<CardState, string> = { ready: "준비됨", live: "진행 중", onAir: "화면에 띄움", done: "끝남" };
export const CARD_KIND_LABEL: Record<CardKind, string> = {
  draw: "무대 럭키드로우", pick: "응모형 추첨", poll: "투표", quiz: "퀴즈", rank: "퀴즈 순위", qa: "Q&A", survey: "만족도",
  scene: "전광판 장면", roulette: "모바일 룰렛", lucky: "럭키번호", teamVote: "팀 투표",
};
/** ProgramTypeIcon 종류 */
export const CARD_ICON: Record<CardKind, string> = {
  draw: "draw", pick: "draw", poll: "poll", quiz: "quiz", rank: "quiz", qa: "qa", survey: "survey", scene: "board", roulette: "roulette", lucky: "lucky", teamVote: "vote",
};

/** 카드 키는 예전 라이브 진행 항목 키와 같다(만들기 화면의 `?item=`이 그대로 이어진다). 룰렛·럭키번호·팀 투표는 고정 키. */
export type BoardCard = {
  key: string; kind: CardKind; title: string; detail: string; state: CardState;
  /** 이 카드가 갈 수 있는 곳: 대형 화면(screen) · 참가자 휴대폰만(phones) · 럭키드로우 화면에서 진행(stage). */
  reach: "screen" | "phones" | "stage";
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
export type BoardDisplay = { type: string; moduleId: string; noticeId: string; drawId: string; programId: string; sceneId: string; at: string; hidden: boolean };
/** 독립 스크린 하나(대형 화면 현황의 모델에서 필요한 것만). quiz = 퀴즈 진행을 따라 보이는 중. */
export type BoardScreen = { id: string; name: string; revision: number; display: Record<string, unknown> | null; quiz: boolean };

export type BoardSource = {
  features: string[];
  quizSets: Array<{ id: string; title: string; moduleIds: string[] }>;
  /** 퀴즈 문항(revealed = 정답을 이미 공개). */
  quizzes: Array<{ id: string; revealed: boolean; status: string }>;
  drawPrograms: BoardProgram[];
  /** 서버 퀴즈 순위(server/quiz-score.js)에 줄 선 사람 수. 0이면 아직 띄울 순위가 없다. */
  quizRankCount: number;
  scenes: Array<{ id: string; title: string }>;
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
  /** 룰렛·럭키번호·팀 투표(럭키드로우 화면에서 진행). */
  stageItems: Array<{ key: "roulette" | "lucky" | "teamVote"; title: string; detail: string; status: string }>;
  display: BoardDisplay;
  quizLive: QuizLive | null;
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
  };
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
    quizzes: modules.filter((item) => item.type === "quiz" && text(item.id)).map((item) => ({ id: text(item.id), revealed: item.revealed === true, status: text(item.status) || "DRAFT" })),
    quizRankCount: Array.isArray(record(workspace.quizRanking)?.rows) ? (record(workspace.quizRanking)?.rows as unknown[]).length : 0,
    drawPrograms: parsed.drawPrograms,
    sceneRaw: workspace.screenScenes,
    logoFileId: text(record(record(workspace.branding)?.logo)?.fileId),
    venueName: text(record(workspace.venue)?.name),
    scenes: rows(workspace.screenScenes).flatMap((item) => (text(item.id) ? [{ id: text(item.id), title: text(item.title) }] : [])),
    modules: boardModules(workspace, modules),
    closedModules: modules.filter((item) => (item.type === "draw" || item.type === "poll") && text(item.id) && (item.published !== true || item.status === "DRAFT")).map((item) => text(item.id)),
    drawModuleOf: Object.fromEntries(rows(workspace.drawPrograms).flatMap((item) => (text(item.id) && text(item.moduleId) ? [[text(item.id), text(item.moduleId)]] : []))),
    stageItems: parsed.stageItems,
    display: parseDisplay(workspace.display),
    quizLive: parseQuizLive(workspace.quizLive),
  };
}

// ---- 카드 -------------------------------------------------------------------------------------

function idOf(key: string): string { return key.slice(key.indexOf(":") + 1); }

/** 화면 하나(행사 대형 화면 또는 독립 스크린의 프로그램 내용)가 이 카드를 보이고 있는지. */
export function displayShows(card: Pick<BoardCard, "key" | "kind">, display: Record<string, unknown> | BoardDisplay | null, source: Pick<BoardSource, "drawModuleOf">): boolean {
  if (!display) return false;
  const type = text(display.type);
  const id = idOf(card.key);
  if (card.kind === "scene") return type === "scene" && text(display.sceneId) === id;
  if (card.kind === "rank") return type === "quizrank";
  if (card.kind === "poll" || card.kind === "qa") return type === card.kind && text(display.moduleId) === id;
  if (card.kind === "pick") return type === "draw" && text(display.moduleId) === id;
  if (card.kind === "draw") {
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
  return screens.filter((screen) => (card.kind === "quiz" ? screen.quiz && quizKeyOf(source.quizLive) === card.key : displayShows(card, screen.display, source))).map((screen) => screen.id);
}

/** 행사 대형 화면이 이 카드를 보이고 있는지(진행 중인 퀴즈는 퀴즈 장면). */
export function mainShows(card: Pick<BoardCard, "key" | "kind">, source: BoardSource): boolean {
  if (card.kind === "quiz") return quizKeyOf(source.quizLive) === card.key && source.display.type === "quiz";
  return displayShows(card, source.display, source);
}

function moduleState(module: BoardModule): CardState {
  if (module.status === "OPEN" && module.published) return "live";
  if (module.status === "CLOSED") return module.type === "draw" && !module.lastDraw?.published ? "live" : "done";
  return "ready";
}

/** 준비된 모든 것을 종류 순서로: 럭키드로우 → 투표 → 퀴즈(+순위) → Q&A → 만족도 → 장면 → 룰렛·럭키번호·팀 투표. */
export function boardCards(source: BoardSource, screens: BoardScreen[] = []): BoardCard[] {
  const on = new Set(source.features);
  const cards: Array<Omit<BoardCard, "state"> & { base: CardState }> = [];
  const modulesOf = (type: BoardModule["type"]) => (on.has(type) ? source.modules.filter((item) => item.type === type) : []);
  if (on.has("draw")) {
    for (const program of source.drawPrograms) {
      const base: CardState = program.reveal || (program.status === "OPEN" && program.winners < program.quota) ? "live"
        : program.status === "CLOSED" || (program.quota > 0 && program.winners >= program.quota) ? "done" : "ready";
      cards.push({ key: `draw:${program.id}`, kind: "draw", title: program.name || "이름 없는 럭키드로우", detail: `당첨 ${program.winners}/${program.quota}명`, reach: "screen", base });
    }
  }
  for (const module of modulesOf("draw")) {
    cards.push({ key: `pick:${module.id}`, kind: "pick", title: module.title || "이름 없는 추첨", detail: module.entry ? `응모 ${module.entries}명` : "입장자 추첨", reach: "screen", base: moduleState(module) });
  }
  for (const module of modulesOf("poll")) {
    cards.push({ key: `poll:${module.id}`, kind: "poll", title: module.title || "이름 없는 투표", detail: module.ranking ? "득표순 보기" : "참가자 휴대폰으로 투표", reach: "screen", base: moduleState(module) });
  }
  if (on.has("quiz")) {
    const running = quizKeyOf(source.quizLive);
    const quizState = (key: string, ids: string[]): CardState => (running === key ? "live"
      : ids.length > 0 && ids.every((id) => source.quizzes.find((quiz) => quiz.id === id)?.revealed) ? "done" : "ready");
    for (const set of source.quizSets) {
      const ids = set.moduleIds.filter((id) => source.quizzes.some((quiz) => quiz.id === id));
      const key = `quizSet:${set.id}`;
      cards.push({ key, kind: "quiz", title: set.title || "이름 없는 퀴즈", detail: `${ids.length}문제`, reach: "screen", base: quizState(key, ids) });
    }
    if (!source.quizSets.length && source.quizzes.length) {
      cards.push({ key: "quizAll", kind: "quiz", title: "퀴즈 전체 문제", detail: `${source.quizzes.length}문제`, reach: "screen", base: quizState("quizAll", source.quizzes.map((quiz) => quiz.id)) });
    }
    if (source.quizzes.length) {
      cards.push({ key: "quizRank", kind: "rank", title: "퀴즈 순위", detail: source.quizRankCount ? `정답 수 순위 · ${source.quizRankCount}명` : "아직 응답 없음", reach: "screen", base: "ready" });
    }
  }
  for (const module of modulesOf("qa")) {
    cards.push({ key: `qa:${module.id}`, kind: "qa", title: module.title || "이름 없는 Q&A", detail: `승인한 질문 ${module.approved}개`, reach: "screen", base: moduleState(module) });
  }
  for (const module of modulesOf("survey")) {
    cards.push({ key: `survey:${module.id}`, kind: "survey", title: module.title || "이름 없는 만족도", detail: "참가자 휴대폰에서 응답", reach: "phones", base: moduleState(module) });
  }
  if (on.has("screen")) {
    for (const scene of source.scenes) cards.push({ key: `scene:${scene.id}`, kind: "scene", title: scene.title || "제목 없는 장면", detail: "대형 화면 장면", reach: "screen", base: "ready" });
  }
  for (const item of source.stageItems) {
    cards.push({ key: item.key, kind: item.key, title: item.title, detail: item.detail, reach: "stage", base: item.status === "OPEN" ? "live" : item.status === "CLOSED" ? "done" : "ready" });
  }
  return cards.map(({ base, ...card }) => {
    const shown = card.reach === "screen" && (mainShows(card, source) || screensShowing(card, screens, source).length > 0);
    return { ...card, state: shown ? "onAir" : base };
  });
}

/** 맨 위 한 줄에 쓸, 지금 행사 대형 화면에 띄운 카드. */
export function onAirCard(cards: BoardCard[], source: BoardSource): BoardCard | null {
  return cards.find((card) => card.reach === "screen" && mainShows(card, source)) ?? null;
}

// ---- 화면 고르기 ---------------------------------------------------------------------------------

/** 발표 화면(HDMI, 이 기기에서 새 창) · 행사 대형 화면(주소로 연 화면) · 독립 스크린 하나 · 참가자 휴대폰만. */
export type Target = { kind: "hdmi" } | { kind: "main" } | { kind: "screen"; id: string } | { kind: "phones" };

export function targetKey(target: Target): string { return target.kind === "screen" ? `screen:${target.id}` : target.kind; }
export function parseTargetKey(value: string | null): Target | null {
  if (value === "hdmi" || value === "main" || value === "phones") return { kind: value };
  if (value && value.startsWith("screen:") && value.length > 7) return { kind: "screen", id: value.slice(7) };
  return null;
}

/** 이 카드가 쓸 수 있는 화면. 장면·순위는 휴대폰에 없고, 장면은 독립 스크린에 따로 고정하지 않는다(서버 규칙). */
export function allowedTargets(card: Pick<BoardCard, "kind" | "reach">, screenOn: boolean, screens: Array<Pick<BoardScreen, "id">>): Target[] {
  if (card.reach === "stage") return [];
  if (card.reach === "phones") return [{ kind: "phones" }];
  const big: Target[] = screenOn
    ? [{ kind: "hdmi" }, { kind: "main" }, ...(card.kind === "scene" ? [] : screens.map((screen) => ({ kind: "screen" as const, id: screen.id })))]
    : [];
  const phones: Target[] = card.kind === "scene" || card.kind === "rank" ? [] : [{ kind: "phones" }];
  return [...big, ...phones];
}

/** 기억한 마지막 선택이 이 카드에 맞으면 그것, 아니면 첫 선택지. */
export function defaultTarget(remembered: Target | null, allowed: Target[]): Target | null {
  if (remembered && allowed.some((item) => targetKey(item) === targetKey(remembered))) return remembered;
  return allowed[0] ?? null;
}

// ---- 실행: 보낼 명령 차례 -----------------------------------------------------------------------

export type Step =
  | { command: string; payload: Record<string, unknown>; /** 응답의 program.revision을 뒤 추첨에 쓴다. */ takesRevision?: boolean }
  | { show: Record<string, unknown> };

/** 고른 화면에 보일 display(대형 화면 display.set · 독립 스크린 program 내용이 같은 모양). 휴대폰만이면 없음. */
function showStep(display: Record<string, unknown>, target: Target): Step[] {
  return target.kind === "phones" ? [] : [{ show: display }];
}

/** 「실행」 한 번에 보낼 명령. 비어 있으면 이미 실행 중이라 조작 패널만 연다. */
export function launchSteps(card: Pick<BoardCard, "key" | "kind">, source: BoardSource, target: Target): Step[] {
  const id = idOf(card.key);
  const module = source.modules.find((item) => item.id === id);
  const open = (moduleId: string): Step => ({ command: "module.status", payload: { id: moduleId, status: "OPEN" } });
  const unopened = (item: BoardModule) => item.status === "DRAFT" || !item.published;
  if (card.kind === "poll" && module) return [...(unopened(module) ? [open(id)] : []), ...showStep({ type: "poll", moduleId: id }, target)];
  if (card.kind === "qa" && module) return [...(unopened(module) ? [open(id)] : []), ...(module.approved > 0 ? showStep({ type: "qa", moduleId: id }, target) : [])];
  if (card.kind === "survey" && module) return unopened(module) ? [open(id)] : [];
  if (card.kind === "pick" && module) {
    const steps: Step[] = unopened(module) ? [open(id)] : [];
    if (module.lastDraw?.published) steps.push(...showStep({ type: "draw", moduleId: id, drawId: module.lastDraw.id }, target));
    return steps;
  }
  if (card.kind === "quiz") {
    if (quizKeyOf(source.quizLive) === card.key) return [];
    const setId = card.key.startsWith("quizSet:") ? id : null;
    const screens = target.kind === "phones" ? { main: false, screenIds: [] } : target.kind === "screen" ? { main: false, screenIds: [target.id] } : { main: true, screenIds: [] };
    return [{ command: "quiz.live.start", payload: { expectedRevision: source.quizLive?.revision ?? 0, ...(setId ? { setId } : {}), screens } }];
  }
  if (card.kind === "rank") return showStep({ type: "quizrank" }, target);
  if (card.kind === "scene") return showStep({ type: "scene", sceneId: id }, target);
  if (card.kind === "draw") {
    const program = source.drawPrograms.find((item) => item.id === id);
    if (!program) return [];
    const moduleId = source.drawModuleOf[id] ?? "";
    const steps: Step[] = [];
    if (moduleId && source.closedModules.includes(moduleId)) steps.push(open(moduleId));
    // 준비 중인 럭키드로우는 진행 중으로 연다(럭키드로우 화면의 「운영 시작」과 같은 명령).
    if (program.status === "DRAFT") steps.push({ command: "draw.program.save", payload: { id, status: "OPEN", published: true }, takesRevision: true });
    // 대형 화면은 추첨 준비 장면으로: 「추첨하기」를 누르면 그 자리에서 결과가 나온다.
    if (moduleId && program.status !== "CLOSED" && program.winners < program.quota && !program.reveal) {
      steps.push(...showStep({ type: "draw", moduleId, ready: true, programId: id }, target));
    }
    return steps;
  }
  return [];
}

// ---- 조작 패널 --------------------------------------------------------------------------------

export type Control = {
  id: string; label: string; primary: boolean;
  /** 보낼 명령. show는 고른 화면에 띄운다. 비어 있으면 누를 일이 없다는 안내 버튼(비활성). */
  steps: Step[];
  disabled?: boolean; hint?: string;
};

function revealLabel(by: "name" | "number", revealed: number, total: number): string {
  if (revealed === 0) return by === "name" ? "성 공개" : "첫 칸 공개";
  if (revealed === 1 && total > 1) return by === "name" ? "마지막 글자 공개" : "마지막 칸 공개";
  return "다음 칸 공개";
}

const NO_RANK_HINT = "정답이 있는 퀴즈에 응답이 모이면 순위를 띄울 수 있습니다.";

export function controls(card: Pick<BoardCard, "key" | "kind">, source: BoardSource, target: Target): Control[] {
  const id = idOf(card.key);
  const module = source.modules.find((item) => item.id === id);
  // 휴대폰만으로 실행한 뒤 결과·순위를 띄우는 버튼은 행사 대형 화면으로 보낸다.
  const big: Target = target.kind === "phones" ? { kind: "main" } : target;
  const show = (display: Record<string, unknown>) => showStep(display, big);
  const status = (label: string, next: "OPEN" | "CLOSED", primary = true): Control => ({ id: `status-${next}`, label, primary, steps: [{ command: "module.status", payload: { id, status: next } }] });
  const showing = mainShows(card, source) && big.kind !== "screen";
  if (card.kind === "poll" && module) {
    if (module.status === "OPEN") return [status("투표 마감", "CLOSED")];
    if (module.status === "CLOSED") return [{ id: "result", label: "결과 보이기", primary: true, steps: show({ type: "poll", moduleId: id }), disabled: showing, ...(showing ? { hint: "대형 화면에 최종 결과가 나가고 있습니다." } : {}) }];
    return [status("투표 시작", "OPEN")];
  }
  if (card.kind === "qa" && module) {
    const showQa: Control = { id: "qa", label: "승인한 질문 띄우기", primary: true, steps: show({ type: "qa", moduleId: id }), disabled: module.approved === 0 || showing, ...(module.approved === 0 ? { hint: "Q&A 화면에서 질문을 승인하면 띄울 수 있습니다." } : {}) };
    return module.status === "OPEN" ? [showQa, status("질문 받기 마감", "CLOSED", false)] : [showQa];
  }
  if (card.kind === "survey" && module) {
    if (module.status === "OPEN") return [status("응답 마감", "CLOSED")];
    if (module.status === "CLOSED") return [{ id: "done", label: "응답을 마감했습니다", primary: false, steps: [], disabled: true, hint: "결과는 만족도 평가 화면과 결과 보고서에서 봅니다." }];
    return [status("참가자 휴대폰에 띄우기", "OPEN")];
  }
  if (card.kind === "pick" && module) {
    const last = module.lastDraw;
    if (last && !last.published) return [{ id: "publish", label: "결과 공개", primary: true, steps: [{ command: "draw.publish", payload: { id, expectedDrawId: last.id } }, ...show({ type: "draw", moduleId: id, drawId: last.id })] }];
    if (module.entry && module.status === "OPEN") return [status(`응모 마감 (${module.entries}명)`, "CLOSED")];
    if (module.status === "DRAFT" || !module.published) return [status(module.entry ? "응모 받기 시작" : "추첨 열기", "OPEN")];
    if (module.status === "CLOSED" && !module.entry) return [{ id: "closed", label: "추첨을 마감했습니다", primary: false, steps: [], disabled: true }];
    return [{ id: "run", label: last ? "한 번 더 추첨" : "추첨하기", primary: true, steps: [{ command: "draw.run", payload: { id, count: 1 } }] }];
  }
  if (card.kind === "quiz") {
    const live = source.quizLive;
    const rank: Control = { id: "rank", label: "순위 보이기", primary: false, steps: show({ type: "quizrank" }), disabled: source.quizRankCount === 0, ...(source.quizRankCount === 0 ? { hint: NO_RANK_HINT } : {}) };
    if (!live?.active || quizKeyOf(live) !== card.key) {
      const ids = card.key === "quizAll" ? source.quizzes.map((quiz) => quiz.id) : source.quizSets.find((set) => `quizSet:${set.id}` === card.key)?.moduleIds ?? [];
      const finished = ids.length > 0 && ids.every((quizId) => source.quizzes.find((quiz) => quiz.id === quizId)?.revealed);
      const busy = Boolean(live?.active);
      const hint = finished ? "모든 문제의 정답을 공개했습니다. 순위를 띄울 수 있습니다." : busy ? "다른 퀴즈가 진행 중입니다. 그 퀴즈를 끝낸 뒤 시작하세요." : "";
      return [{ id: "start", label: "퀴즈 시작", primary: !finished, steps: launchSteps(card, source, target), disabled: busy || finished, ...(hint ? { hint } : {}) }, { ...rank, primary: finished }];
    }
    const next = (label: string): Control => ({ id: "next", label, primary: true, steps: [{ command: "quiz.live.next", payload: { expectedRevision: live.revision } }] });
    if (live.phase === "INTRO") return [next("첫 문제 보이기"), rank];
    if (live.phase === "QUESTION" || live.phase === "CLOSED") return [next("정답 공개"), rank];
    // 전체 문제 진행은 시작한 뒤 추가된 문제가 대기열 끝에 붙는다.
    const more = !live.setId ? source.quizzes.filter((quiz) => !quiz.revealed && !live.moduleIds.includes(quiz.id)).length : 0;
    return [next(live.index + 1 >= live.moduleIds.length && more === 0 ? "퀴즈 마치기" : "다음 문제"), rank];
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
  if (card.kind === "draw") {
    const program = source.drawPrograms.find((item) => item.id === id);
    if (!program) return [];
    if (program.reveal) {
      return [{ id: "reveal", label: revealLabel(program.reveal.by, program.reveal.revealed, program.reveal.values.length), primary: true, steps: [{ command: "draw.reveal.next", payload: { id, outcomeId: program.reveal.outcomeId, expectedRevealed: program.reveal.revealed } }] }];
    }
    if (program.quota > 0 && program.winners >= program.quota) return [{ id: "done", label: "당첨 인원을 모두 뽑았습니다", primary: false, steps: [], disabled: true }];
    if (program.status === "CLOSED") return [{ id: "closed", label: "종료된 럭키드로우", primary: false, steps: [], disabled: true, hint: "럭키드로우 화면에서 다시 열 수 있습니다." }];
    return [{ id: "run", label: program.winners === 0 ? "추첨하기" : "한 명 더 추첨", primary: true, steps: [{ command: "draw.program.run", payload: { id, count: 1, expectedRevision: program.revision, showOnScreen: target.kind !== "phones" } }] }];
  }
  return [];
}

/** 장면 카드에서 ←/→로 옮긴 뒤 조작 패널이 따라갈 장면 키(대형 화면에 띄운 장면). */
export function sceneKeyAfter(source: BoardSource, fallback: string): string {
  return source.display.type === "scene" && source.display.sceneId ? `scene:${source.display.sceneId}` : fallback;
}

/** 「화면에서 내리기」가 보낼 것: 행사 대형 화면이 이 카드를 보이면 대기 화면, 고정한 독립 스크린은 환영 화면. 진행 중인 퀴즈는 끝낸다. */
export function lowerSteps(card: Pick<BoardCard, "key" | "kind">, source: BoardSource, screens: BoardScreen[]): Step[] {
  if (card.kind === "quiz" && source.quizLive && quizKeyOf(source.quizLive) === card.key) {
    return [{ command: "quiz.live.end", payload: { expectedRevision: source.quizLive.revision } }];
  }
  const steps: Step[] = [];
  if (mainShows(card, source)) steps.push({ command: "display.set", payload: { type: "idle" } });
  const showing = screensShowing(card, screens, source);
  if (showing.length) {
    const expected = Object.fromEntries(showing.map((screenId) => [screenId, screens.find((screen) => screen.id === screenId)?.revision ?? 0]));
    steps.push({ command: "screen.content.set", payload: { targets: showing, expected, content: { kind: "welcome" } } });
  }
  return steps;
}

/** 서버가 알려 준 말을 운영자 말로. */
export function friendlyError(status: number, code: string, message: string): string {
  if (code === "DRAW_REVEAL_PENDING") return "앞 사람의 칸 공개가 끝나지 않았습니다. 칸을 모두 공개한 뒤 다시 추첨하세요.";
  if (code === "QUIZ_LIVE_OPEN_EXISTS") return "열려 있는 퀴즈 문제가 있습니다. 퀴즈 화면에서 그 문제를 마감한 뒤 시작하세요.";
  if (code === "QUIZ_LIVE_EMPTY") return "이 퀴즈는 모든 문제의 정답을 이미 공개했습니다.";
  if (status === 409 && /참가자가 부족|대상 업체가 부족/.test(message)) return "추첨할 수 있는 참가자가 남아 있지 않습니다. 입장한 참가자와 당첨 제외 설정을 확인하세요.";
  return message || "처리하지 못했습니다.";
}
