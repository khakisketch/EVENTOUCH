// Look of the live-event screens (venue board and independent screens). One event default plus an optional
// override per program; an empty field falls back, in order: program override, event default, then the older
// settings (draw style for draw scenes, quiz colours for quiz scenes; the quiz menu title stays in the quiz
// opening scene itself, which is the title a scene shows when this one is empty). The server validates and stores the
// values (server/live-style.js); this only reads the public projection and decides what a scene shows.

export type LiveStyleFields = {
  title: string;
  guide: string;
  /** Public file URL of the logo; empty when none. */
  logo: string;
  textColor: string;
  bgColor: string;
  bgImage: string;
  accentColor: string;
  cellShape: "" | "round" | "square";
};

export type LiveStyleView = { default: LiveStyleFields; programs: Record<string, LiveStyleFields> };
export type LegacyLook = {
  draw?: { textColor: string; bgColor: string; bgImage: string } | null;
  quiz?: { menuTitle: string; textColor: string; bgColor: string } | null;
};

export const EMPTY_LIVE_STYLE: LiveStyleFields = { title: "", guide: "", logo: "", textColor: "", bgColor: "", bgImage: "", accentColor: "", cellShape: "" };

const HEX = /^#[0-9a-f]{6}$/i;
const FILE_ID = /^[A-Za-z0-9_-]{1,160}$/;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function fileUrl(slug: string, value: unknown, fileBase?: string): string {
  const image = record(value);
  const id = image && typeof image.fileId === "string" ? image.fileId : "";
  return FILE_ID.test(id) ? `${fileBase ?? `/api/public/events/${encodeURIComponent(slug)}/files`}/${encodeURIComponent(id)}` : "";
}

/** fileBase: where the files are read from; the console preview reads the operator route, boards the public one. */
export function parseLiveStyleFields(slug: string, value: unknown, fileBase?: string): LiveStyleFields {
  const source = record(value) ?? {};
  const text = (key: string, max: number) => (typeof source[key] === "string" ? Array.from(source[key] as string).slice(0, max).join("") : "");
  const color = (key: string) => (typeof source[key] === "string" && HEX.test(source[key] as string) ? (source[key] as string).toLowerCase() : "");
  return {
    title: text("title", 40),
    guide: text("guide", 80),
    logo: fileUrl(slug, source.logo, fileBase),
    textColor: color("textColor"),
    bgColor: color("bgColor"),
    bgImage: fileUrl(slug, source.bgImage, fileBase),
    accentColor: color("accentColor"),
    cellShape: source.cellShape === "round" || source.cellShape === "square" ? source.cellShape : "",
  };
}

export function parseLiveStyle(slug: string, value: unknown, fileBase?: string): LiveStyleView | null {
  const source = record(value);
  if (!source) return null;
  const programs: Record<string, LiveStyleFields> = {};
  for (const [id, style] of Object.entries(record(source.programs) ?? {}).slice(0, 100)) programs[id] = parseLiveStyleFields(slug, style, fileBase);
  return { default: parseLiveStyleFields(slug, source.default, fileBase), programs };
}

export type SceneKind = "draw" | "quiz" | "other";

/** What one scene shows: the program override over the event default over the older draw/quiz settings. */
export function resolveLiveStyle(view: LiveStyleView | null, scene: { kind: SceneKind; moduleId: string | null }, legacy: LegacyLook = {}): LiveStyleFields {
  const out: LiveStyleFields = { ...EMPTY_LIVE_STYLE };
  const layers: Array<Partial<LiveStyleFields>> = [];
  if (scene.kind === "draw" && legacy.draw) layers.push({ textColor: legacy.draw.textColor, bgColor: legacy.draw.bgColor, bgImage: legacy.draw.bgImage });
  if (scene.kind === "quiz" && legacy.quiz) layers.push({ textColor: legacy.quiz.textColor, bgColor: legacy.quiz.bgColor });
  if (view) {
    layers.push(view.default);
    const own = scene.moduleId ? view.programs[scene.moduleId] : undefined;
    if (own) layers.push(own);
  }
  for (const layer of layers) {
    for (const key of Object.keys(out) as Array<keyof LiveStyleFields>) {
      const value = layer[key];
      if (value) (out as Record<string, string>)[key] = value;
    }
  }
  return out;
}

export function liveStyleIsEmpty(style: LiveStyleFields): boolean {
  return (Object.keys(EMPTY_LIVE_STYLE) as Array<keyof LiveStyleFields>).every((key) => !style[key]);
}

/** Inline CSS variables and colours for a scene. Draw scenes keep their own palette variables. */
export function liveStyleCss(style: LiveStyleFields, kind: SceneKind): Record<string, string> {
  const css: Record<string, string> = {};
  if (style.textColor) {
    if (kind === "draw") Object.assign(css, { "--stage-ink": style.textColor, "--stage-gold-bright": style.textColor, "--stage-muted": style.textColor });
    else Object.assign(css, { "--board-ink": style.textColor, "--board-body": style.textColor, "--side-muted": style.textColor, color: style.textColor });
  }
  if (style.bgColor) {
    if (kind === "draw") Object.assign(css, { "--draw-bg-edge": style.bgColor, "--draw-bg-mid": style.bgColor, "--draw-bg-far": style.bgColor });
    else css.background = style.bgColor;
  }
  if (style.bgImage) {
    css.backgroundImage = `linear-gradient(rgb(0 0 0 / 38%), rgb(0 0 0 / 38%)), url("${style.bgImage}")`;
    css.backgroundSize = "cover";
    css.backgroundPosition = "center";
  }
  if (style.accentColor) Object.assign(css, kind === "draw" ? { "--draw-brass": style.accentColor } : { "--brand": style.accentColor });
  return css;
}
