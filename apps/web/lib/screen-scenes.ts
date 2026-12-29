// 전광판 장면: 콘솔이 저장한 값(workspace.screenScenes)과 대형 화면이 받는 공개 모양(workspace.scenes)을 읽는 한 곳.
// 서버 규칙은 server/screen-scenes.js 와 같다(모양 4가지, 제목 60자, 설명 300자, 최대 30개, 배경색 #RRGGBB).

import { legacyElements, LIVE_KINDS, SCENE_ELEMENT_KINDS, type SceneElement } from "./scene-elements.cjs";

export type { SceneElement, LiveKind } from "./scene-elements.cjs";
/** 시작 틀 4가지와 빈 장면. 저장한 뒤에는 요소(elements)가 정본이고 이 값은 어느 틀로 시작했는지만 남긴다. */
export type SceneTemplate = "welcome" | "notice" | "break" | "image" | "blank";
export type SceneShow = { logo: boolean; qr: boolean; clock: boolean; venue: boolean };
export type SceneImage = { fileId: string; name: string };
export type SceneRecord = {
  id: string;
  template: SceneTemplate;
  title: string;
  body: string;
  background: string;
  image: SceneImage | null;
  show: SceneShow;
  /** 화면에 그리는 요소. 고정 칸으로 저장된 옛 장면은 읽을 때 같은 모습의 요소로 바뀐다(free=false). */
  elements: SceneElement[];
  free: boolean;
  revision: number;
};

export const SCENE_TEMPLATES: ReadonlyArray<{ value: SceneTemplate; label: string; hint: string }> = [
  { value: "welcome", label: "환영 인사", hint: "큰 인사말과 한두 줄 안내, 참가 QR을 함께 보여 줍니다." },
  { value: "notice", label: "안내 공지", hint: "와이파이 안내처럼 알려 줄 내용을 크게 보여 줍니다." },
  { value: "break", label: "일정·휴식", hint: "쉬는 시간과 다음 일정을 현재 시간과 함께 보여 줍니다." },
  { value: "image", label: "이미지 전체", hint: "그림 한 장을 화면 가득 보여 주고, 글은 아래에 덧붙입니다." },
];
export const SCENE_TEMPLATE_LABEL: Record<SceneTemplate, string> = { welcome: "환영 인사", notice: "안내 공지", break: "일정·휴식", image: "이미지 전체", blank: "빈 장면" };
export const SCENE_TITLE_MAX = 60;
export const SCENE_BODY_MAX = 300;
export const SCENES_MAX = 100;
export const SCENE_DEFAULT_BACKGROUND = "#1b2a4a";
/** 배경 팔레트: 어두운 무대 화면에서 흰 글자가 잘 읽히는 색 위주. */
export const SCENE_PALETTE: ReadonlyArray<{ value: string; label: string }> = [
  { value: "#1b2a4a", label: "남색" },
  { value: "#14532d", label: "숲 초록" },
  { value: "#7c2d12", label: "벽돌 주황" },
  { value: "#581c87", label: "보라" },
  { value: "#111827", label: "먹색" },
  { value: "#f8fafc", label: "밝은 흰색" },
];
export const SCENE_TOGGLES: ReadonlyArray<{ key: keyof SceneShow; label: string }> = [
  { key: "logo", label: "행사 로고" },
  { key: "qr", label: "참가자 QR" },
  { key: "clock", label: "현재 시간" },
  { key: "venue", label: "장소 이름" },
];

const HEX = /^#[0-9a-f]{6}$/i;
const TEMPLATES = new Set<string>([...SCENE_TEMPLATES.map((item) => item.value), "blank"]);
const ELEMENT_KINDS = new Set<string>(SCENE_ELEMENT_KINDS);
const LIVE = new Set<string>(LIVE_KINDS);

function parseElements(value: unknown): SceneElement[] {
  const out: SceneElement[] = [];
  for (const raw of Array.isArray(value) ? value : []) {
    const el = record(raw);
    if (!el || typeof el.id !== "string" || !el.id || typeof el.kind !== "string" || !ELEMENT_KINDS.has(el.kind)) continue;
    if (["x", "y", "w", "h"].some((key) => typeof el[key] !== "number" || !Number.isFinite(el[key] as number))) continue;
    if (el.kind === "live" && !LIVE.has(String(el.live))) continue;
    out.push({ ...el, z: typeof el.z === "number" ? el.z : out.length } as SceneElement);
  }
  return out;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function parseScene(value: unknown): SceneRecord | null {
  const source = record(value);
  if (!source || typeof source.id !== "string" || !source.id || typeof source.template !== "string" || !TEMPLATES.has(source.template)) return null;
  const image = record(source.image);
  const show = record(source.show) ?? {};
  const base = {
    id: source.id,
    template: source.template as SceneTemplate,
    title: typeof source.title === "string" ? source.title : "",
    body: typeof source.body === "string" ? source.body : "",
    background: typeof source.background === "string" && HEX.test(source.background) ? source.background.toLowerCase() : SCENE_DEFAULT_BACKGROUND,
    image: image && typeof image.fileId === "string" && image.fileId ? { fileId: image.fileId, name: typeof image.name === "string" ? image.name : "" } : null,
    show: { logo: show.logo === true, qr: show.qr === true, clock: show.clock === true, venue: show.venue === true },
  };
  // 서버(server/screen-scenes.js)와 같은 변환: 요소가 없으면 고정 칸 값으로 같은 모습의 요소를 만든다.
  const free = Array.isArray(source.elements);
  return {
    ...base,
    elements: free ? parseElements(source.elements) : legacyElements(base),
    free,
    revision: Number.isSafeInteger(source.revision) && Number(source.revision) >= 0 ? Number(source.revision) : 1,
  };
}

export function parseScenes(value: unknown): SceneRecord[] {
  return (Array.isArray(value) ? value : []).flatMap((item) => { const scene = parseScene(item); return scene ? [scene] : []; });
}

/** 배경색 위에서 읽히는 글자색: 밝은 배경은 먹색, 어두운 배경은 흰색. */
export function sceneInkFor(background: string): "light" | "dark" {
  if (!HEX.test(background)) return "light";
  const channel = (offset: number) => {
    const value = parseInt(background.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance > 0.4 ? "dark" : "light";
}
