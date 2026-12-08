// What the venue screen shows, and which participation rows can be put on it.
// Pure reshaping of the operator bootstrap, with the choices and payloads of the
// 현장 모드 picker (live-schedule.ts: displayChoices, displayPayload,
// currentDisplayLabel), so a row sends the same display.set body the picker does.
// It adds no command and no data shape.

import { currentDisplayLabel, displayChoices, displayKey, displayPayload, quizRotates, type LiveDisplay, type LiveDisplayOptions } from "../live/live-schedule";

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
    },
    options,
    stageResults,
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
