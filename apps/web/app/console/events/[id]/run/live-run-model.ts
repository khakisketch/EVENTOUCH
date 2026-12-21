// 라이브 진행의 순수 모델: 오늘 순서(항목)와 「다음」 한 번이 하는 일. 서버·화면을 부르지 않는다.
// 항목 키는 server/live-run.js와 같다: quizSet:<id> · quizAll · draw:<id> · poll:<id> · notice:<id> · scene:<id>.
// 「다음」은 기존 명령(quiz.live.*, draw.program.run, draw.reveal.next, display.set)만 부르고, 이 파일은 무엇을 부를지 고른다.

export type RunKind = "quiz" | "draw" | "poll" | "notice" | "scene";
export type RunItem = { key: string; kind: RunKind; title: string; detail: string };
export type RunState = "done" | "current" | "ready";

export type StoredRun = { revision: number; order: string[]; current: string | null; done: string[] };
export type QuizLive = {
  active: boolean; moduleIds: string[]; index: number; phase: string; revision: number; setId?: string;
};
export type RunSource = {
  features: string[];
  quizSets: Array<{ id: string; title: string; moduleIds: string[] }>;
  /** 퀴즈 문항(revealed = 정답을 이미 공개). */
  quizzes: Array<{ id: string; revealed: boolean }>;
  drawPrograms: Array<{ id: string; name: string; quota: number; winners: number; status: string; revision: number; reveal: { outcomeId: string; by: "name" | "number"; revealed: number; values: string[] } | null }>;
  polls: Array<{ id: string; title: string; /** 순위 투표: 「다음」이 순위 결과를 보여 준다. */ ranking?: boolean }>;
  /** 행사 로고 파일 id(장면 미리보기용). 없으면 빈 문자열. */
  logoFileId?: string;
  /** 행사장 이름(장면 미리보기용). */
  venueName?: string;
  /** 콘솔에서 만든 전광판 장면. */
  scenes?: Array<{ id: string; title: string }>;
  /** 장면 만들기 화면이 쓰는 전체 값. */
  sceneRaw?: unknown;
  /** 아직 열지 않은(참가자에게 공개 전) 럭키드로우 무대·투표 모듈. 「다음」이 먼저 연다. */
  closedModules?: string[];
  /** 럭키드로우 프로그램 → 무대 모듈. */
  drawModuleOf?: Record<string, string>;
  notices: Array<{ id: string; title: string; published: boolean }>;
  display: { type: string; moduleId: string; noticeId: string };
  /** 화면 가리기·다시 보이기가 보내는 「확인한 대형 화면」 모습(서버 normalizeDisplaySnapshot과 같은 칸). */
  displaySnapshot: { type: string; moduleId: string; noticeId: string; drawId: string; sceneId?: string; at: string; hidden: boolean };
  quizLive: QuizLive | null;
  liveRun: StoredRun;
  /** 방금 만든 항목(`/run?item=`): 끝나지 않았고 다른 진행이 걸려 있지 않으면 「다음」이 이 항목부터 한다. 저장하지 않는다. */
  focus?: string | null;
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
function text(value: unknown): string { return typeof value === "string" ? value : ""; }
function keys(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }

export function parseStoredRun(value: unknown): StoredRun {
  const item = record(value);
  return {
    revision: Number.isSafeInteger(item?.revision) && Number(item?.revision) >= 0 ? Number(item?.revision) : 0,
    order: keys(item?.order),
    current: typeof item?.current === "string" && item.current ? item.current : null,
    done: keys(item?.done),
  };
}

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

export function parseQuizSets(value: unknown): RunSource["quizSets"] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const item = record(entry);
    return item && text(item.id) ? [{ id: text(item.id), title: text(item.title), moduleIds: keys(item.moduleIds) }] : [];
  });
}

/** 순서에 올릴 수 있는 항목을 만든 순서로 모은 것(저장된 순서는 아직 적용하지 않음). */
export function candidateItems(source: RunSource): RunItem[] {
  const items: RunItem[] = [];
  const on = new Set(source.features);
  if (on.has("quiz")) {
    for (const set of source.quizSets) {
      const count = set.moduleIds.filter((id) => source.quizzes.some((quiz) => quiz.id === id)).length;
      items.push({ key: `quizSet:${set.id}`, kind: "quiz", title: set.title || "이름 없는 퀴즈 묶음", detail: `퀴즈 ${count}문항` });
    }
    if (!source.quizSets.length && source.quizzes.length) items.push({ key: "quizAll", kind: "quiz", title: "퀴즈 전체 문항", detail: `퀴즈 ${source.quizzes.length}문항` });
  }
  if (on.has("draw")) {
    // 준비 중(DRAFT)인 럭키드로우도 순서에 오른다: 「다음」이 먼저 진행 중으로 연다 (2026-12-22 만들고 바로 진행).
    for (const program of source.drawPrograms) {
      items.push({ key: `draw:${program.id}`, kind: "draw", title: program.name, detail: `럭키드로우 ${program.winners}/${program.quota}명` });
    }
  }
  if (on.has("poll")) for (const poll of source.polls) items.push({ key: `poll:${poll.id}`, kind: "poll", title: poll.title || "이름 없는 투표", detail: poll.ranking ? "순위 결과 보이기" : "투표 결과 보이기" });
  for (const notice of source.notices) if (notice.published) items.push({ key: `notice:${notice.id}`, kind: "notice", title: notice.title || "제목 없는 공지", detail: "공지 보이기" });
  for (const scene of source.scenes ?? []) items.push({ key: `scene:${scene.id}`, kind: "scene", title: scene.title || "제목 없는 장면", detail: "전광판 장면 보이기" });
  return items;
}

/** 저장한 순서가 먼저, 새로 생긴 항목은 만든 순서대로 뒤에. 사라진 항목은 건너뛴다. */
export function orderedItems(source: RunSource): RunItem[] {
  const all = candidateItems(source);
  const byKey = new Map(all.map((item) => [item.key, item]));
  const first = source.liveRun.order.flatMap((key) => (byKey.has(key) ? [byKey.get(key)!] : []));
  const seen = new Set(first.map((item) => item.key));
  return [...first, ...all.filter((item) => !seen.has(item.key))];
}

/** 진행 중인 퀴즈가 어느 항목인지(다른 곳에서 시작했어도 같은 항목이면 이어받는다). */
export function runningQuizKey(source: RunSource, items: RunItem[]): string | null {
  const live = source.quizLive;
  if (!live || !live.active) return null;
  const key = live.setId ? `quizSet:${live.setId}` : "quizAll";
  return items.some((item) => item.key === key) ? key : null;
}

/** 지금 항목: 퀴즈가 돌고 있으면 그 항목, 아니면 방금 만든 항목(focus), 저장한 항목(끝나지 않았을 때), 처음 안 끝난 항목 순. */
export function currentKey(source: RunSource, items: RunItem[]): string | null {
  const running = runningQuizKey(source, items);
  if (running) return running;
  const done = new Set(source.liveRun.done);
  // 칸 공개가 남은 추첨이 있으면 그것부터 끝낸다(서버도 다른 추첨을 막는다).
  const revealing = source.drawPrograms.some((program) => program.reveal);
  if (source.focus && !revealing && !done.has(source.focus) && items.some((item) => item.key === source.focus)) return source.focus;
  const stored = source.liveRun.current;
  if (stored && !done.has(stored) && items.some((item) => item.key === stored)) return stored;
  return items.find((item) => !done.has(item.key))?.key ?? null;
}

export function itemState(source: RunSource, items: RunItem[], key: string): RunState {
  if (source.liveRun.done.includes(key)) return "done";
  return currentKey(source, items) === key ? "current" : "ready";
}

export type RunAct =
  | { t: "quizStart"; setId: string | null }
  | { t: "quizNext" }
  | { t: "drawRun"; programId: string; revision: number; openModuleId?: string; /** 준비 중인 럭키드로우: 먼저 진행 중으로 연다. */ openProgram?: boolean }
  | { t: "drawReveal"; programId: string; outcomeId: string; expectedRevealed: number }
  | { t: "show"; display: Record<string, unknown>; openModuleId?: string }
  | { t: "finish" };

export type RunPlan = {
  /** 「다음 ▶ …」 뒤에 붙는 말. act가 null이면 누를 일이 없다. */
  label: string;
  act: RunAct | null;
  /** 이 누름이 끝나면 이 항목이 끝난다(퀴즈는 응답을 보고 정한다). */
  itemKey: string | null;
  hint?: string;
};

function revealLabel(by: "name" | "number", revealed: number, total: number): string {
  if (revealed === 0) return by === "name" ? "성 공개" : "첫 칸 공개";
  // 서버 순서: 첫 칸 → 마지막 칸 → 가운데 칸.
  if (revealed === 1 && total > 1) return by === "name" ? "마지막 글자 공개" : "마지막 칸 공개";
  return "다음 칸 공개";
}

/** 「다음」을 한 번 누르면 하는 일. */
export function planNext(source: RunSource): RunPlan {
  const items = orderedItems(source);
  const key = currentKey(source, items);
  const live = source.quizLive;
  // 목록에 없는 퀴즈 진행(전체 문항 진행인데 묶음이 생긴 경우 등)도 끝까지 넘길 수 있게 한다.
  if (!key && live?.active) return quizPlan(source, null);
  if (!key) return { label: items.length ? "모든 순서를 마쳤습니다" : "진행할 항목이 없습니다", act: null, itemKey: null };
  const item = items.find((entry) => entry.key === key)!;
  if (item.kind === "quiz") return quizPlan(source, item);
  if (item.kind === "draw") {
    const program = source.drawPrograms.find((entry) => `draw:${entry.id}` === key);
    if (!program) return { label: "다음 순서로", act: { t: "finish" }, itemKey: key };
    if (program.reveal) {
      const total = program.reveal.values.length;
      return { label: revealLabel(program.reveal.by, program.reveal.revealed, total), act: { t: "drawReveal", programId: program.id, outcomeId: program.reveal.outcomeId, expectedRevealed: program.reveal.revealed }, itemKey: key };
    }
    const hint = program.status === "CLOSED" && program.winners < program.quota ? "이 럭키드로우는 종료되어 있습니다. 럭키드로우 화면에서 다시 열어 주세요." : undefined;
    if (program.winners >= program.quota) return { label: "다음 순서로", act: { t: "finish" }, itemKey: key };
    return { label: program.winners === 0 ? "추첨하기" : "한 명 더 추첨", act: { t: "drawRun", programId: program.id, revision: program.revision, ...closedOpen(source, source.drawModuleOf?.[program.id]), ...(program.status === "DRAFT" ? { openProgram: true } : {}) }, itemKey: key, ...(hint ? { hint } : {}) };
  }
  if (item.kind === "poll") {
    const id = key.slice("poll:".length);
    const shown = source.display.type === "poll" && source.display.moduleId === id;
    return shown ? { label: "다음 순서로", act: { t: "finish" }, itemKey: key }
      : { label: source.polls.find((poll) => poll.id === id)?.ranking ? "순위 결과 보이기" : (source.closedModules ?? []).includes(id) ? "투표 띄우기" : "투표 결과 보이기", act: { t: "show", display: { type: "poll", moduleId: id }, ...closedOpen(source, id) }, itemKey: key };
  }
  if (item.kind === "scene") {
    const id = key.slice("scene:".length);
    const shown = source.display.type === "scene" && source.displaySnapshot.sceneId === id;
    return shown ? { label: "다음 순서로", act: { t: "finish" }, itemKey: key }
      : { label: "장면 보이기", act: { t: "show", display: { type: "scene", sceneId: id } }, itemKey: key };
  }
  const id = key.slice("notice:".length);
  const shown = source.display.type === "notice" && source.display.noticeId === id;
  return shown ? { label: "다음 순서로", act: { t: "finish" }, itemKey: key }
    : { label: "공지 보이기", act: { t: "show", display: { type: "notice", noticeId: id } }, itemKey: key };
}

// 무대 이벤트를 따로 열지 않아도 되게, 닫힌 모듈이면 「다음」이 먼저 연다 (owner 2026-12-21: 준비 단계 줄이기).
function closedOpen(source: RunSource, moduleId: string | undefined): { openModuleId?: string } {
  return moduleId && (source.closedModules ?? []).includes(moduleId) ? { openModuleId: moduleId } : {};
}

function quizPlan(source: RunSource, item: RunItem | null): RunPlan {
  const live = source.quizLive;
  const key = item?.key ?? null;
  if (live?.active) {
    if (live.phase === "INTRO") return { label: "첫 문제 보이기", act: { t: "quizNext" }, itemKey: key };
    if (live.phase === "QUESTION" || live.phase === "CLOSED") return { label: "정답 공개", act: { t: "quizNext" }, itemKey: key };
    // 전체 문항 진행은 시작한 뒤 추가된 문항이 대기열 끝에 붙는다.
    const more = !live.setId ? source.quizzes.filter((quiz) => !quiz.revealed && !live.moduleIds.includes(quiz.id)).length : 0;
    const last = live.index + 1 >= live.moduleIds.length && more === 0;
    return { label: last ? "퀴즈 마치기" : "다음 문제", act: { t: "quizNext" }, itemKey: key };
  }
  const setId = key && key.startsWith("quizSet:") ? key.slice("quizSet:".length) : null;
  return { label: "퀴즈 시작", act: { t: "quizStart", setId }, itemKey: key };
}

/** 항목을 끝냈을 때 저장할 값: 끝난 목록에 넣고, 지금 항목은 다음 안 끝난 항목(없으면 null). */
export function finishPatch(source: RunSource, key: string): { done: string[]; current: string | null } {
  const items = orderedItems(source);
  const done = source.liveRun.done.includes(key) ? source.liveRun.done : [...source.liveRun.done, key];
  const at = items.findIndex((item) => item.key === key);
  const rest = [...items.slice(at + 1), ...items.slice(0, Math.max(at, 0))];
  return { done, current: rest.find((item) => !done.includes(item.key))?.key ?? null };
}

/** 위·아래로 옮긴 전체 순서(항목 키 목록). 끝이면 null. */
export function movedOrder(items: RunItem[], key: string, by: -1 | 1): string[] | null {
  const list = items.map((item) => item.key);
  const at = list.indexOf(key);
  const to = at + by;
  if (at < 0 || to < 0 || to >= list.length) return null;
  [list[at], list[to]] = [list[to], list[at]];
  return list;
}

/** 서버가 알려 준 말을 운영자 말로: 추첨할 사람이 없을 때 등. */
export function friendlyRunError(status: number, code: string, message: string): string {
  if (code === "DRAW_REVEAL_PENDING") return "앞 사람의 칸 공개가 끝나지 않았습니다. 「다음」을 눌러 칸을 모두 공개하세요.";
  if (status === 409 && /참가자가 부족|대상 업체가 부족/.test(message)) return "추첨할 수 있는 참가자가 남아 있지 않습니다. 입장한 참가자와 당첨 제외 설정을 확인하세요.";
  if (status === 409 && /공개된 프로그램|공개한 공지|게시한 공지/.test(message)) return `${message} 프로그램·공지가 공개 상태인지 확인하세요.`;
  return message || "처리하지 못했습니다.";
}

export function parseRunSource(bootstrap: Record<string, unknown>, eventId: string, parsed: {
  features: string[];
  drawPrograms: Array<{ id: string; name: string; quota: number; winners: number; status: string; revision: number; reveal: { outcomeId: string; by: "name" | "number"; revealed: number; values: string[] } | null }>;
  display: { type: string; moduleId: string; noticeId: string };
}): RunSource | null {
  const workspace = record(record(bootstrap.workspaces)?.[eventId]);
  if (!workspace) return null;
  const display = record(workspace.display);
  const modules = (Array.isArray(workspace.modules) ? workspace.modules : []).flatMap((entry) => { const item = record(entry); return item ? [item] : []; });
  return {
    features: parsed.features,
    quizSets: parseQuizSets(workspace.quizSets),
    quizzes: modules.filter((item) => item.type === "quiz" && text(item.id)).map((item) => ({ id: text(item.id), revealed: item.revealed === true })),
    drawPrograms: parsed.drawPrograms,
    polls: modules.filter((item) => item.type === "poll" && text(item.id)).map((item) => ({ id: text(item.id), title: text(item.title), ranking: item.pollStyle === "ranking" })),
    sceneRaw: workspace.screenScenes,
    logoFileId: text(record(record(workspace.branding)?.logo)?.fileId),
    venueName: text(record(workspace.venue)?.name),
    scenes: (Array.isArray(workspace.screenScenes) ? workspace.screenScenes : []).flatMap((entry) => {
      const item = record(entry);
      return item && text(item.id) ? [{ id: text(item.id), title: text(item.title) }] : [];
    }),
    closedModules: modules.filter((item) => (item.type === "draw" || item.type === "poll") && text(item.id) && (item.published !== true || item.status === "DRAFT")).map((item) => text(item.id)),
    drawModuleOf: Object.fromEntries((Array.isArray(workspace.drawPrograms) ? workspace.drawPrograms : []).flatMap((entry) => {
      const item = record(entry);
      return item && text(item.id) && text(item.moduleId) ? [[text(item.id), text(item.moduleId)]] : [];
    })),
    notices: (Array.isArray(workspace.notices) ? workspace.notices : []).flatMap((entry) => {
      const item = record(entry);
      return item && text(item.id) ? [{ id: text(item.id), title: text(item.title), published: item.published === true }] : [];
    }),
    display: parsed.display,
    displaySnapshot: { type: text(display?.type), moduleId: text(display?.moduleId), noticeId: text(display?.noticeId), drawId: text(display?.drawId), ...(display?.type === "scene" ? { sceneId: text(display.sceneId) } : {}), at: text(display?.at), hidden: display?.hidden === true },
    quizLive: parseQuizLive(workspace.quizLive),
    liveRun: parseStoredRun(workspace.liveRun),
  };
}
