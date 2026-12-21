// What the venue screen shows, and which participation rows can be put on it.
// Pure reshaping of the operator bootstrap, with the choices and payloads of the
// 현장 모드 picker (live-schedule.ts: displayChoices, displayPayload,
// currentDisplayLabel), so a row sends the same display.set body the picker does.
// It adds no command and no data shape.

import { currentDisplayLabel, displayChoices, displayKey, displayPayload, quizRotates, readStageDraw, type LiveDisplay, type LiveDisplayOptions, type StageDraw } from "../live/live-schedule";

export type ProgramScreen = {
  slug: string;
  /** The 행사장 화면 feature is on; the server refuses display.set without it. */
  screenOn: boolean;
  hidden: boolean;
  displayAt: string;
  display: LiveDisplay;
  options: LiveDisplayOptions;
  /** A stage draw's own newest published result, by draw program id. */
  stageResults: Record<string, { moduleId: string; drawId: string }>;
  /** Which program the board's draw scene shows, and the server's stage spin (draw.spin.start). */
  stageDraw: StageDraw;
};

export type ScreenTarget = {
  /** The same key the picker and the stored output use ("poll|id", "draw|id|drawId"). */
  key: string;
  payload: Record<string, unknown>;
  /** Plain words for the result line and the recovery copy. */
  title: string;
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(record).filter((item): item is Record<string, unknown> => item !== null) : [];
}
function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

/** Reads the output the venue screen holds and what the picker would offer, as live-model.ts does. */
export function parseProgramScreen(event: Record<string, unknown>, workspace: Record<string, unknown>): ProgramScreen {
  const enabled = new Set(Array.isArray(event.features) ? event.features.filter((feature): feature is string => typeof feature === "string") : []);
  const questions = records(workspace.questions);
  const photos = records(workspace.photos);
  const display = record(workspace.display);
  const modules = records(workspace.modules);
  const options: LiveDisplayOptions = {
    notices: records(workspace.notices).flatMap((notice) => typeof notice.id === "string" ? [{ id: notice.id, title: text(notice.title), published: notice.published === true }] : []),
    modules: modules.flatMap((module) => {
      if (typeof module.id !== "string" || typeof module.type !== "string") return [];
      return [{
        enabled: enabled.has(module.type),
        id: module.id, title: text(module.title), type: module.type, published: module.published === true, revealed: module.revealed === true,
        status: text(module.status, "DRAFT"),
        ...(module.type === "qa" ? { approvedQuestions: enabled.has("qa") ? questions.filter((question) => question.approved === true && question.moduleId === module.id).length : 0 } : {}),
        draws: module.type === "draw" && enabled.has("draw") && module.status !== "DRAFT"
          ? records(module.drawHistory).flatMap((draw) => draw.published === true && typeof draw.id === "string" && draw.id
            ? [{ id: draw.id, name: text(draw.programName), at: text(draw.at) }] : [])
          : [],
      }];
    }),
    approvedPhotos: enabled.has("photo") ? photos.filter((photo) => photo.status === "APPROVED").length : 0,
    approvedQuestions: enabled.has("qa") ? questions.filter((question) => question.approved === true).length : 0,
    scenes: records(workspace.screenScenes).flatMap((scene) => typeof scene.id === "string" && scene.id ? [{ id: scene.id, title: text(scene.title) }] : []),
  };
  // A stage draw mirrors every run into its module's history as published, so its own
  // newest result is the first published entry carrying its program id.
  const stageResults: ProgramScreen["stageResults"] = {};
  if (enabled.has("draw")) {
    for (const program of records(workspace.drawPrograms)) {
      if (typeof program.id !== "string" || typeof program.moduleId !== "string") continue;
      const module = modules.find((item) => item.id === program.moduleId && item.type === "draw" && item.published === true && item.status !== "DRAFT");
      const result = records(module?.drawHistory).find((draw) => draw.published === true && draw.programId === program.id && typeof draw.id === "string" && draw.id);
      if (result) stageResults[program.id] = { moduleId: program.moduleId, drawId: String(result.id) };
    }
  }
  return {
    slug: text(event.slug),
    screenOn: enabled.has("screen"),
    hidden: display?.hidden === true,
    displayAt: text(display?.at),
    display: {
      type: text(display?.type) || "idle",
      moduleId: text(display?.moduleId),
      noticeId: text(display?.noticeId),
      drawId: display?.type === "draw" ? text(display.drawId) : "",
      ...(display?.type === "scene" ? { sceneId: text(display.sceneId) } : {}),
    },
    options,
    stageResults,
    stageDraw: readStageDraw(workspace),
  };
}

function targetFor(key: string, title: string): ScreenTarget | null {
  const payload = displayPayload(key);
  return payload ? { key, payload, title } : null;
}

/**
 * The output a participation row can put on the venue screen, or null when the picker would
 * not offer it (unpublished, switched off, a closed quiz, a Q&A without an approved question,
 * no result yet). Same rule as 현장 모드, because the choices come from the same function.
 */
export function moduleScreenTarget(screen: ProgramScreen, module: { id: string; type: string; title: string }): ScreenTarget | null {
  if (!screen.screenOn) return null;
  const choices = displayChoices(screen.options);
  const value = module.type === "photo" ? "photo|"
    : module.type === "draw" ? choices.find((choice) => choice.value.startsWith(`draw|${module.id}|`))?.value
    : ["poll", "quiz", "qa"].includes(module.type) ? `${module.type}|${module.id}` : undefined;
  if (!value || !choices.some((choice) => choice.value === value)) return null;
  return targetFor(value, module.title);
}

/** A stage draw row puts its own newest published result on the screen. */
export function stageScreenTarget(screen: ProgramScreen, programId: string, title: string): ScreenTarget | null {
  const result = screen.stageResults[programId];
  const module = result ? screen.options.modules.find((item) => item.id === result.moduleId) : undefined;
  if (!screen.screenOn || !result || !module || module.enabled === false || !module.draws.some((draw) => draw.id === result.drawId)) return null;
  return targetFor(`draw|${result.moduleId}|${result.drawId}`, title);
}

/** The venue screen shows this target right now. */
export function targetOnAir(screen: ProgramScreen, target: ScreenTarget): boolean {
  if (!screen.screenOn || quizRotates(screen.display, screen.options)) return false;
  if (displayKey(screen.display) === target.key) return true;
  // A stored draw output without a result id follows the module's newest published result.
  const [type, moduleId, drawId] = target.key.split("|");
  const first = type === "draw" ? screen.options.modules.find((item) => item.id === moduleId)?.draws[0] : undefined;
  return type === "draw" && screen.display.type === "draw" && screen.display.moduleId === moduleId && !screen.display.drawId && first?.id === drawId;
}

/**
 * This notice is the pinned output right now. 「기본 안내로 돌아가기」 asks it of the read made right
 * before sending, so a stale page never sends idle over a vote, quiz or draw that went on air since.
 */
export function noticePinned(screen: ProgramScreen, noticeId: string): boolean {
  return screen.screenOn && screen.display.type === "notice" && screen.display.noticeId === noticeId;
}

/** Bind the next command to the event output the operator actually reviewed. */
export function reviewedDisplaySnapshot(screen: ProgramScreen) {
  return { ...screen.display, at: screen.displayAt, hidden: screen.hidden };
}

/** The stored output is the same one in both reads (used to notice that someone else changed the screen). */
export function sameScreenOutput(a: ProgramScreen, b: ProgramScreen): boolean {
  return a.screenOn === b.screenOn && a.hidden === b.hidden && a.displayAt === b.displayAt && displayKey(a.display) === displayKey(b.display);
}

/** "Taking it off" is the picker's own idle output. */
export const SCREEN_IDLE_PAYLOAD = displayPayload("idle|") as Record<string, unknown>;

export type ScreenSubject =
  | { kind: "module"; id: string; type: string; /** Every photo program shares one "photo" output; only the first photo row stands for it. */ firstPhotoId?: string | null }
  | { kind: "stage"; programId: string }
  /** A row the screen never shows through display.set (rank vote, roulette, lucky number). */
  | { kind: "none" };

export type ScreenAirKind = "this" | "other" | "idle" | "notice";

/**
 * What the venue screen shows right now, set against the selected row. It reads only the stored output, never the
 * account's permission or whether the picker would offer the row, so a read-only account, an archived event, a closed
 * quiz or a type switched off while on air still names what is on air for a program row.
 * One limit: a stage draw row is matched through its published result, and the draw feature being off hides every result
 * (parseProgramScreen), so such a row reads "other" while its draw is on air.
 */
export function screenAirKind(screen: ProgramScreen, subject: ScreenSubject): ScreenAirKind {
  const { display } = screen;
  if (display.type === "idle") return "idle";
  if (display.type === "notice") return "notice";
  if (subject.kind === "none") return "other";
  if (subject.kind === "stage") {
    // Several stage programs may share one draw module: a stored output without a result id is the module's newest result,
    // so only the program that owns that result is on air (the same rule as targetOnAir).
    const result = screen.stageResults[subject.programId];
    if (!result || display.type !== "draw" || display.moduleId !== result.moduleId) return "other";
    const shown = display.drawId || screen.options.modules.find((item) => item.id === result.moduleId)?.draws[0]?.id;
    return shown === result.drawId ? "this" : "other";
  }
  if (subject.type === "photo") return display.type === "photo" && subject.id === subject.firstPhotoId ? "this" : "other";
  return display.type === subject.type && display.moduleId === subject.id ? "this" : "other";
}

/** The words for "대형 화면: …". */
export function screenNowLabel(screen: ProgramScreen): string {
  if (screen.display.type === "idle") return "기본 안내";
  return currentDisplayLabel(screen.display, screen.options);
}

/**
 * The stored output is something the audience screen can draw: the picker's own offer rule (published, switched on, a Q&A with an
 * approved question, a photo output with an approved photo), a stored draw result that still exists, a quiz that is not rotating away.
 * It reuses those rules instead of projecting the screen again; anything else makes the line say 송출 설정, not 현재 송출.
 */
function outputDrawable(screen: ProgramScreen): boolean {
  const { display, options } = screen;
  if (display.type === "idle") return true;
  // 퀴즈 순위: 서버가 순위가 있을 때만 받아 준다(QUIZ_RANK_EMPTY).
  if (display.type === "quizrank") return true;
  if (display.type === "quiz") return options.modules.some((module) => module.id === display.moduleId && module.type === "quiz") && !quizRotates(display, options);
  if (display.type === "draw") {
    const module = options.modules.find((item) => item.id === display.moduleId && item.type === "draw" && item.published && item.enabled !== false);
    return module !== undefined && (display.drawId ? module.draws.some((draw) => draw.id === display.drawId) : module.draws.length > 0);
  }
  return displayChoices(options).some((choice) => choice.value === displayKey(display));
}

/**
 * The line above the preview: what the audience screen is set to show, read from the stored output alone (never from the selected
 * program). `was` is the same fact as a confirmation's "before" phrase. A hidden screen says so instead of 현재 송출 and names the set
 * output behind the mask; an output the screen cannot draw (unpublished, switched off, nothing approved yet, unknown) is 송출 설정
 * with its name, so nothing claims what the audience sees; with the screen feature off nothing is on air at all.
 */
export type ScreenLine = { kind: "off" | "hidden" | "idle" | "on" | "unverified"; tag: string; name: string; was: string };
export function screenLine(screen: ProgramScreen): ScreenLine {
  const name = screenNowLabel(screen);
  const line = (kind: ScreenLine["kind"], tag: string, shown: string): ScreenLine => ({
    kind, tag, name: shown, was: kind === "on" || kind === "idle" ? `지금 대형 화면: ${shown}` : kind === "hidden" ? `지금 대형 화면: ${tag} · ${shown}` : `${tag}: ${shown}`,
  });
  if (!screen.screenOn) return line("off", "대형 화면 꺼짐", name);
  if (screen.hidden) return line("hidden", "화면 가림", `설정된 화면 · ${name}`);
  if (screen.display.type === "idle") return line("idle", "현재 송출", name);
  return outputDrawable(screen) ? line("on", "현재 송출", name) : line("unverified", "송출 설정", name);
}

/**
 * The button that puts a program on the screen names it. The quoted title plus the fixed noun 화면 keeps the particle right for
 * any last letter of the title (으로 always follows 화면); a title ending in a consonant never gets a vowel-ending particle.
 */
export function screenActionLabel(title: string, replacing: boolean): string {
  return replacing ? `‘${title}’ 화면으로 교체` : `‘${title}’ 화면 띄우기`;
}
