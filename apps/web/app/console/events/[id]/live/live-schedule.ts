// Pure helpers for the 현장 모드 screen: the day's cue order, which cue is on
// now, and the venue-display choices. No imports so the contract test can
// transpile and run it directly. The cue logic follows the 운영 현황 runbook
// (EventOverview.tsx: sorted by start, matched against the browser clock) and
// adds one rule: a cue with no end time runs until the next cue starts, so a
// start-only schedule still moves forward instead of staying "upcoming" forever.

export type LiveProgram = { id: string; title: string; date: string; start: string; end: string; place: string };
export type LiveCueStatus = "done" | "current" | "next" | "upcoming";
export type LiveCue = LiveProgram & { status: LiveCueStatus };

export function localDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function timeInMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

/**
 * The event day's full order with a status per cue. Today's cues are judged
 * against `now`; a past day is all done, a future day all upcoming. Exactly one
 * cue is "next" (the first one still ahead), so the right pane can name it.
 * When no cue carries the event date but some carry today's, today's are used,
 * which is the case when the stage was moved to 진행 중 on a different day.
 */
export function liveCues(programs: LiveProgram[], eventDate: string, now: Date): { date: string; cues: LiveCue[] } {
  const today = localDateKey(now);
  let date = /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? eventDate : today;
  if (!programs.some((program) => program.date === date) && programs.some((program) => program.date === today)) date = today;
  const minuteNow = now.getHours() * 60 + now.getMinutes();
  const isToday = date === today;
  const isPast = date < today;
  const ordered = programs
    .filter((program) => program.date === date)
    .slice()
    .sort((left, right) =>
      (timeInMinutes(left.start) ?? -1) - (timeInMinutes(right.start) ?? -1) ||
      left.title.localeCompare(right.title, "ko"));
  let nextTaken = false;
  const cues = ordered.map((program, index): LiveCue => {
    let status: LiveCueStatus = isPast ? "done" : "upcoming";
    if (isToday) {
      const start = timeInMinutes(program.start);
      const explicitEnd = timeInMinutes(program.end);
      const following = ordered.slice(index + 1).map((item) => timeInMinutes(item.start)).find((value): value is number => value !== null && (start === null || value > start));
      // An open-ended cue ends where the next one begins; the last one stays on.
      if (start === null || start > minuteNow) status = "upcoming";
      else if (explicitEnd !== null) status = explicitEnd < minuteNow ? "done" : "current";
      else status = following !== undefined && following <= minuteNow ? "done" : "current";
    }
    if (status === "upcoming" && !nextTaken) { status = "next"; nextTaken = true; }
    return { ...program, status };
  });
  return { date, cues };
}

function squash(value: string): string {
  return value.toLowerCase().replace(/[\s·・\-–—_()[\]{}.,:;!?'"“”‘’]+/g, "");
}

/**
 * A participation event belongs to a cue when the two titles contain one
 * another (e.g. cue "오프닝 OX 퀴즈" and event "OX 퀴즈"). Participation events
 * carry no schedule time of their own, so a title is the only honest link.
 */
export function titlesMatch(left: string, right: string): boolean {
  const a = squash(left);
  const b = squash(right);
  if (a.length < 2 || b.length < 2) return false;
  return a.includes(b) || b.includes(a);
}

export type LiveDisplay = { type: string; moduleId: string; noticeId: string; drawId: string; /** 전광판 장면을 띄운 때만. */ sceneId?: string };
export type LiveDisplayDraw = { id: string; name: string; at: string };
export type LiveDisplayOptions = {
  notices: Array<{ id: string; title: string; published: boolean }>;
  modules: Array<{ id: string; title: string; type: string; published: boolean; revealed: boolean; draws: LiveDisplayDraw[]; /** Its feature is on; missing counts as on. */ enabled?: boolean; /** Participation state; the quiz problem scene needs OPEN. */ status?: string; /** Q&A only: this program's approved questions. */ approvedQuestions?: number }>;
  approvedPhotos: number;
  approvedQuestions: number;
  /** 콘솔에서 만든 전광판 장면(없으면 빈 목록). */
  scenes?: Array<{ id: string; title: string }>;
};

export function displayKey(display: LiveDisplay): string {
  const target = display.type === "notice" ? display.noticeId : display.type === "scene" ? display.sceneId ?? "" : display.moduleId;
  return display.drawId ? `${display.type}|${target}|${display.drawId}` : `${display.type}|${target}`;
}

/**
 * The display.set payload for one picker value ("type|target|drawId"). The one place that
 * turns a choice into a command body, shared by 현장 모드 and 참여 프로그램.
 */
export function displayPayload(choice: string): Record<string, unknown> | null {
  const [type, target, drawId] = choice.split("|");
  if (!type) return null;
  const payload: Record<string, unknown> = { type };
  if (type === "notice") payload.noticeId = target;
  else if (type === "scene") payload.sceneId = target;
  else if (type !== "idle" && type !== "photo" && type !== "quizrank") payload.moduleId = target;
  if (type === "draw") payload.drawId = drawId;
  return payload;
}

const DRAW_TIME_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function drawDisplayLabel(draw: LiveDisplayDraw, moduleTitle: string): string {
  const parsed = Date.parse(draw.at);
  const at = Number.isFinite(parsed) ? DRAW_TIME_FORMAT.format(parsed) : "시각 미확인";
  return `럭키드로우 결과 · ${draw.name || moduleTitle} · ${at}`;
}

type DisplayChoice = { value: string; label: string; /** Its feature is switched off: shown only to name what is on air. */ off?: boolean };

function collectChoices(options: LiveDisplayOptions, includeOff: boolean): DisplayChoice[] {
  // The first choice is the screen's rotation, not a blank screen: notices and
  // programs keep cycling, so it is named for what it does (2026-11-29 review).
  const choices: DisplayChoice[] = [{ value: "idle|", label: "자동 순환 (공지 · 프로그램)" }];
  for (const notice of options.notices) {
    if (notice.published) choices.push({ value: `notice|${notice.id}`, label: `공지 · ${notice.title}` });
  }
  for (const module of options.modules) {
    if (!module.published) continue;
    const off = module.enabled === false;
    // The server only outputs a module whose feature is on (setDisplay), so the picker
    // skips leftovers of a switched-off feature; the on-air label still names them.
    if (off && !includeOff) continue;
    const mark = off ? { off: true } : {};
    if (module.type === "poll") choices.push({ value: `poll|${module.id}`, label: `투표 · ${module.title}`, ...mark });
    // One quiz output, two scenes from the server's revealed flag: the problem
    // scene while it takes responses, the answer scene once revealed.
    if (module.type === "quiz" && module.revealed) choices.push({ value: `quiz|${module.id}`, label: `퀴즈 정답 · ${module.title}`, ...mark });
    else if (module.type === "quiz" && module.status === "OPEN") choices.push({ value: `quiz|${module.id}`, label: `퀴즈 문제 · ${module.title} (참여 중)`, ...mark });
    if (module.type === "draw" && module.draws[0]) choices.push({ value: `draw|${module.id}|${module.draws[0].id}`, label: drawDisplayLabel(module.draws[0], module.title), ...mark });
    if (module.type === "qa" && ((module.approvedQuestions ?? options.approvedQuestions) > 0 || includeOff)) choices.push({ value: `qa|${module.id}`, label: `Q&A · ${module.title}`, ...mark });
  }
  for (const scene of options.scenes ?? []) choices.push({ value: `scene|${scene.id}`, label: `장면 · ${scene.title || "제목 없는 장면"}` });
  if (options.approvedPhotos > 0 || includeOff) choices.push({ value: "photo|", label: options.approvedPhotos > 0 ? `사진 · 승인 ${options.approvedPhotos}장` : "사진" });
  return choices;
}

/** Output choices mirror the server contract: unpublished, unrevealed or switched-off things are not offered. */
export function displayChoices(options: LiveDisplayOptions): Array<{ value: string; label: string }> {
  return collectChoices(options, false).map(({ value, label }) => ({ value, label }));
}

/** What the venue screen shows now, in words. */
export function currentDisplayLabel(display: LiveDisplay, options: LiveDisplayOptions): string {
  if (display.type === "idle") return "유휴 화면";
  // 퀴즈 순위 공개: 프로그램 하나가 아니라 행사 전체 퀴즈의 정답 수 순위다.
  if (display.type === "quizrank") return "퀴즈 순위";
  // A quiz already on air keeps its public response count after closing.
  const quiz = display.type === "quiz" ? options.modules.find((module) => module.id === display.moduleId && module.type === "quiz") : undefined;
  if (quiz?.published && quiz.enabled !== false && !quiz.revealed && quiz.status === "CLOSED") return `퀴즈 · ${quiz.title} · 응답 마감`;
  const choices = collectChoices(options, true);
  const drawModule = display.type === "draw"
    ? options.modules.find((module) => module.id === display.moduleId && module.type === "draw" && module.published)
    : undefined;
  const draw = display.drawId ? drawModule?.draws.find((item) => item.id === display.drawId) : drawModule?.draws[0];
  if (draw && drawModule) return drawDisplayLabel(draw, drawModule.title);
  if (display.type === "draw" && display.drawId) return "기본 화면 · 선택한 럭키드로우 결과 출력 불가";
  const onAir = choices.find((choice) => choice.value === displayKey(display));
  if (!onAir) return "출력 확인 필요";
  return onAir.off ? `${onAir.label} · 기능 꺼짐` : onAir.label;
}

/** 추첨 실행이 왜 막히는지 한 줄로. 당첨 인원이 괜찮으면 null. received 는 받은 응답 수(0이면 상한 비교를 건너뜀). */
export const DRAW_COUNT_MAX = 20;
export function drawCountIssue(raw: string, received: number): string | null {
  const text = raw.trim();
  if (text === "") return "당첨 인원을 숫자로 입력하세요.";
  const count = Number(text);
  if (!Number.isInteger(count)) return "당첨 인원은 1, 2, 3처럼 정수로 입력하세요.";
  if (count < 1) return "당첨 인원은 1명 이상이어야 합니다.";
  if (count > DRAW_COUNT_MAX) return `한 번에 최대 ${DRAW_COUNT_MAX}명까지 뽑을 수 있습니다.`;
  if (received > 0 && count > received) return `받은 응답 ${received}건보다 많이 뽑을 수 없습니다. 인원을 줄여 주세요.`;
  return null;
}

/**
 * A stored output that names a quiz is only a pointer. The venue screen draws the
 * published quiz through voting, close and reveal. Only a public result can be shown.
 */
export function quizRotates(display: LiveDisplay, options: LiveDisplayOptions): boolean {
  if (display.type !== "quiz") return false;
  const quiz = options.modules.find((module) => module.id === display.moduleId && module.type === "quiz");
  if (!quiz) return false;
  if (!quiz.published) return true;
  return quiz.enabled === false || (!quiz.revealed && quiz.status !== "OPEN" && quiz.status !== "CLOSED");
}

type QuizLike = { id: string; status: string; revealed: boolean };

export type QuizScreenMode =
  /** The screen feature is off: nothing here touches a screen. */
  | "off"
  /** The stored output is this quiz: its scene changes with the quiz. */
  | "same"
  /** Another output is on air and this operator may replace it. */
  | "replace"
  /** The rotation is on air and this operator may replace it. */
  | "idle"
  /** Another output or the rotation, and this operator may not change the output. */
  | "locked";

export type QuizScene = "problem" | "answer" | "closed" | "rotation";

export function quizScreenMode(module: QuizLike, display: LiveDisplay, screenOn: boolean, canDisplay: boolean): QuizScreenMode {
  if (!screenOn) return "off";
  if (display.type === "quiz" && display.moduleId === module.id) return "same";
  if (!canDisplay) return "locked";
  return display.type === "idle" ? "idle" : "replace";
}

/** The scene the venue screen really draws for a quiz that is the stored output. */
export function quizScene(module: QuizLike): QuizScene {
  return module.revealed ? "answer" : module.status === "OPEN" ? "problem" : module.status === "CLOSED" ? "closed" : "rotation";
}

/**
 * What a confirmation was opened against. A confirmation sends nothing when any
 * of these differ at click time: the words it showed no longer describe the
 * result. This is a UI guard, not a compare-and-set; the server stays the judge.
 */
export type QuizPin = { moduleId: string; status: string; revealed: boolean; output: string; mode: QuizScreenMode };

export function quizPin(module: QuizLike, display: LiveDisplay, screenOn: boolean, canDisplay: boolean): QuizPin {
  return { moduleId: module.id, status: module.status, revealed: module.revealed, output: displayKey(display), mode: quizScreenMode(module, display, screenOn, canDisplay) };
}

/**
 * Whether a reveal confirmation starts with "행사장 화면에도 정답 표시" on. First open: on where a
 * replacement is offered. After a change re-opened the confirmation, an explicit choice carries over
 * only when the old confirmation offered a replacement too; a replacement that was not offered before
 * starts off, so a changed output is never replaced without the operator choosing it.
 */
export function quizRevealShow(pin: QuizPin, previous?: { pin?: QuizPin; showOnScreen: boolean }): boolean {
  const offers = (mode: QuizScreenMode) => mode === "replace" || mode === "idle";
  if (!offers(pin.mode)) return false;
  if (!previous) return true;
  return previous.pin && offers(previous.pin.mode) ? previous.showOnScreen : false;
}

export function quizPinsMatch(left: QuizPin, right: QuizPin): boolean {
  return left.moduleId === right.moduleId && left.status === right.status && left.revealed === right.revealed
    && left.output === right.output && left.mode === right.mode;
}

/** How a re-read requested by a confirmation stands: none asked, waiting, failed, or answered. */
export type QuizReread = "none" | "reading" | "failed" | "done";
export type QuizGuard = "ok" | "reading" | "failed" | "changed" | "reread";

export function quizGuard(pinned: QuizPin, current: QuizPin, reread: QuizReread): QuizGuard {
  if (reread === "reading") return "reading";
  if (reread === "failed") return "failed";
  if (!quizPinsMatch(pinned, current)) return "changed";
  return reread === "done" ? "reread" : "ok";
}

/** Data this old is not trusted for a consequential click (polling runs every 10s while visible). */
export const QUIZ_STALE_MS = 25000;

// ── 추첨 회전(draw.spin.start, RT-06) ──
// 회전은 행사 대형 화면이 그 프로그램의 추첨 장면을 가리지 않고 보일 때만 시작할 수 있다(server/draw-spin.js와 같은 규칙).
// 준비 화면이면 그 프로그램, 결과 화면이면 보이는 결과(지정 결과 또는 가장 새 공개 결과)가 그 프로그램의 것이어야 한다.
// 운영 bootstrap만 읽는다. 새 데이터 모양은 서버의 drawSpin { programId, moduleId, startedAt, expiresAt, remainingMs } 하나다.
// 끝나는 순간은 이 기기 시계로 잰다: 받은 순간 + 서버가 잰 남은 시간(remainingMs). 기기 시계가 틀려도 버튼이 맞게 바뀐다.
export type StageDraw = {
  /** The draw program whose scene the venue board's draw output shows ("" when none or unknown). */
  shownProgramId: string;
  /** startedAt names the spin a stop or cancel acts on (expectedSpin); localEndsMs is its end on this device's clock. */
  spin: { programId: string; moduleId: string; startedAt: string; expiresAt: string; localEndsMs: number } | null;
};

function plainRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** receivedAtMs: this device's clock when the bootstrap arrived (call once per read). */
export function readStageDraw(workspace: Record<string, unknown>, receivedAtMs: number = Date.now()): StageDraw {
  const display = plainRecord(workspace.display);
  let shownProgramId = "";
  if (display && display.type === "draw") {
    const drawId = typeof display.drawId === "string" ? display.drawId : "";
    if (display.ready === true && !drawId) shownProgramId = typeof display.programId === "string" ? display.programId : "";
    else {
      const module = (Array.isArray(workspace.modules) ? workspace.modules : []).map(plainRecord)
        .find((item) => item !== null && item.id === display.moduleId && item.type === "draw");
      const history = (Array.isArray(module?.drawHistory) ? module.drawHistory : []).map(plainRecord)
        .filter((item): item is Record<string, unknown> => item !== null && item.published === true);
      const shown = drawId ? history.find((item) => item.id === drawId) : history[0];
      shownProgramId = typeof shown?.programId === "string" ? shown.programId : "";
    }
  }
  const spin = plainRecord(workspace.drawSpin);
  if (!spin || typeof spin.programId !== "string" || !spin.programId || typeof spin.moduleId !== "string" ||
      typeof spin.startedAt !== "string" || !spin.startedAt || typeof spin.expiresAt !== "string" || !Number.isFinite(Date.parse(spin.expiresAt))) {
    return { shownProgramId, spin: null };
  }
  const remainingMs = typeof spin.remainingMs === "number" && Number.isFinite(spin.remainingMs) && spin.remainingMs >= 0 ? spin.remainingMs : null;
  return {
    shownProgramId,
    spin: {
      programId: spin.programId, moduleId: spin.moduleId, startedAt: spin.startedAt, expiresAt: spin.expiresAt,
      localEndsMs: remainingMs !== null ? receivedAtMs + remainingMs : Date.parse(spin.expiresAt),
    },
  };
}

/** The venue board shows this program's draw scene, unmasked: a spin may start. */
export function boardShowsProgram(board: { screenOn: boolean; hidden: boolean; display: LiveDisplay; stageDraw: StageDraw }, program: { id: string; moduleId: string }): boolean {
  return board.screenOn && !board.hidden && board.display.type === "draw" && board.display.moduleId === program.moduleId &&
    board.stageDraw.shownProgramId === program.id;
}

/** This program is spinning on the stage right now (the server's spin, before its end). nowMs is this device's clock. */
export function programSpinning(stageDraw: StageDraw, programId: string, nowMs: number): boolean {
  return stageDraw.spin !== null && stageDraw.spin.programId === programId && stageDraw.spin.localEndsMs > nowMs;
}

/** The spin a 「멈추고 추첨」 or 「회전 취소」 acts on (draw.program.run expectedSpin, draw.spin.cancel startedAt). */
export function spinTarget(stageDraw: StageDraw, programId: string): { programId: string; startedAt: string } | null {
  return stageDraw.spin && stageDraw.spin.programId === programId ? { programId, startedAt: stageDraw.spin.startedAt } : null;
}
