import { contrastRatio, readableInk } from "./attendee-home";

// Look of the live-event screens (venue board and independent screens). One event default plus an optional
// override per event; an empty field falls back, in order: the event's own override, the quiz it belongs to, the
// default, then the older settings (draw style for draw scenes, quiz colours for quiz scenes; the quiz menu title stays
// in the quiz opening scene itself, which is the title a scene shows when this one is empty). The server validates and
// stores the values and names the overrides (server/live-style.js); this only reads the public projection and decides
// what a scene shows. A roulette's override also dresses its page on the phones (lib/wheel-look.ts).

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
  /** Roulettes only: the words on the wheel's button and the colours its slices take in turn. */
  button: string;
  wheelColors: string[] | null;
};

export type LiveStyleView = { default: LiveStyleFields; programs: Record<string, LiveStyleFields> };
export type LegacyLook = {
  draw?: { textColor: string; bgColor: string; bgImage: string } | null;
  quiz?: { menuTitle: string; textColor: string; bgColor: string } | null;
};

export const EMPTY_LIVE_STYLE: LiveStyleFields = { title: "", guide: "", logo: "", textColor: "", bgColor: "", bgImage: "", accentColor: "", cellShape: "", button: "", wheelColors: null };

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
  const slices = Array.isArray(source.wheelColors) ? source.wheelColors.filter((item): item is string => typeof item === "string" && HEX.test(item)).map((item) => item.toLowerCase()) : [];
  return {
    title: text("title", 40),
    guide: text("guide", 80),
    logo: fileUrl(slug, source.logo, fileBase),
    textColor: color("textColor"),
    bgColor: color("bgColor"),
    bgImage: fileUrl(slug, source.bgImage, fileBase),
    accentColor: color("accentColor"),
    cellShape: source.cellShape === "round" || source.cellShape === "square" ? source.cellShape : "",
    button: text("button", 8),
    wheelColors: slices.length >= 2 ? slices.slice(0, 6) : null,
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

/** What one scene shows: its own override (moduleId), over the quiz it is asked in (group), over the default, over the older draw/quiz settings. */
export type StyledScene = { kind: SceneKind; moduleId: string | null; group?: string };
export function resolveLiveStyle(view: LiveStyleView | null, scene: StyledScene, legacy: LegacyLook = {}): LiveStyleFields {
  const out: LiveStyleFields = { ...EMPTY_LIVE_STYLE };
  const layers: Array<Partial<LiveStyleFields>> = [];
  if (scene.kind === "draw" && legacy.draw) layers.push({ textColor: legacy.draw.textColor, bgColor: legacy.draw.bgColor, bgImage: legacy.draw.bgImage });
  if (scene.kind === "quiz" && legacy.quiz) layers.push({ textColor: legacy.quiz.textColor, bgColor: legacy.quiz.bgColor });
  if (view) {
    layers.push(view.default);
    for (const id of [scene.group, scene.moduleId]) { const own = id ? view.programs[id] : undefined; if (own) layers.push(own); }
  }
  for (const layer of layers) {
    // An event's own background replaces what lies under every event: its colour the picture, its picture the words' colour picked for another ground.
    if (layer !== view?.default && layer.bgColor && !layer.bgImage) out.bgImage = "";
    if (layer !== view?.default && layer.bgImage) out.textColor = "";
    for (const key of Object.keys(out) as Array<keyof LiveStyleFields>) {
      const value = layer[key];
      if (value) (out as Record<string, unknown>)[key] = value;
    }
  }
  return out;
}

export function liveStyleIsEmpty(style: LiveStyleFields): boolean {
  return (Object.keys(EMPTY_LIVE_STYLE) as Array<keyof LiveStyleFields>).every((key) => !style[key]);
}

const WHITE = "#ffffff";
/** Words read from this contrast on (WCAG AA), marks and bars from the lower one. */
export const READS = 4.5;
export const APART = 3;
/** The original ground and accent of a scene (tokens.css --cobalt and --brand-on-cobalt; draw-stage.module.css --draw-bg-mid and --draw-brass). */
export const ORIGINAL: Record<SceneKind, { ground: string; accent: string }> = {
  draw: { ground: "#191329", accent: "#b58b43" }, quiz: { ground: "#1538bc", accent: "#f3a28c" }, other: { ground: "#1538bc", accent: "#f3a28c" },
};

/** Stands for a picture under its dark film when a colour has to be judged on it. */
export const FILM = "#3d3d3d";

/** The words' colour over a ground: the chosen one while it reads there, else one that does. */
export function inkOver(textColor: string, ground: string): string {
  return textColor && contrastRatio(textColor, ground) >= READS ? textColor : readableInk(ground).toLowerCase();
}

/** The words' colour of a scene. A picture lies under a dark film, so the original light words read on it. */
export function sceneInk(style: LiveStyleFields, kind: SceneKind): string {
  return style.bgImage ? style.textColor || WHITE : inkOver(style.textColor, style.bgColor || ORIGINAL[kind].ground);
}

/** A ground too light for white words: bars, pills and lines take the dark ink too ([data-ground] in board-stage and draw-stage.module.css). */
export function lightGround(style: LiveStyleFields): boolean {
  return !style.bgImage && style.bgColor !== "" && contrastRatio(style.bgColor, WHITE) < READS;
}

/** The accent keeps apart from the ground: the chosen one, else the original, the darker brand oranges, or the words' colour. */
export function sceneAccent(style: LiveStyleFields, kind: SceneKind): string {
  const { ground, accent } = ORIGINAL[kind];
  if (style.bgImage || kind === "draw") return style.accentColor || accent;
  return [style.accentColor, accent, "#ea552e", "#a93917"].find((color) => color && contrastRatio(color, style.bgColor || ground) >= APART) ?? sceneInk(style, kind);
}

/** Inline CSS variables and colours for a scene: only what differs from the original. Draw scenes keep their own palette variables. */
export function liveStyleCss(style: LiveStyleFields, kind: SceneKind): Record<string, string> {
  const css: Record<string, string> = {};
  const ink = sceneInk(style, kind);
  if (style.textColor || ink !== WHITE) {
    if (kind === "draw") Object.assign(css, { "--stage-ink": ink, "--stage-gold-bright": ink, "--stage-muted": ink });
    else Object.assign(css, { "--board-ink": ink, "--board-body": ink, "--side-muted": ink, color: ink });
  }
  if (style.bgColor) {
    // The stage lights are plum, brass and rose; over a chosen colour they turn plain, so the colour stays the one picked.
    if (kind === "draw") Object.assign(css, { "--draw-bg-edge": style.bgColor, "--draw-bg-mid": style.bgColor, "--draw-bg-far": style.bgColor, "--draw-glow": "rgb(255 255 255 / 12%)", "--draw-glow-warm": "transparent", "--draw-glow-rose": "transparent" });
    else css.background = style.bgColor;
  }
  if (style.bgImage) {
    // Dark enough that the stage's large white words read (3:1) even over a white photo.
    css.backgroundImage = `linear-gradient(rgb(0 0 0 / 45%), rgb(0 0 0 / 45%)), url("${style.bgImage}")`;
    css.backgroundSize = "cover";
    css.backgroundPosition = "center";
  }
  const accent = sceneAccent(style, kind);
  if (accent !== ORIGINAL[kind].accent) css[kind === "draw" ? "--draw-brass" : "--brand"] = accent;
  return css;
}
