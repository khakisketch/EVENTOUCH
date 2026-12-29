// 「화면 꾸미기」의 값과 미리보기 자료. 화면을 그리지 않는 순수 함수만 둔다(테스트가 그대로 불러온다).
// 저장 모양과 이름표는 server/live-style.js, TV·휴대폰이 그것을 어떻게 입히는지는 lib/live-style.ts와 lib/wheel-look.ts가 정한다.

import type { LegacyLook } from "../../../../../lib/live-style";

export type LiveStyleImage = { fileId: string; name?: string } | null;
export type LiveStyleDraft = {
  title: string; guide: string; logo: LiveStyleImage; textColor: string; bgColor: string; bgImage: LiveStyleImage; accentColor: string; cellShape: "" | "round" | "square";
  /** 룰렛에만 있는 것: 돌림판 버튼의 글과 칸을 차례로 칠할 색. */ button: string; wheelColors: string[] | null;
};
export type LiveStyleStored = { revision: number; default: LiveStyleDraft; programs: Record<string, LiveStyleDraft> };

export const EMPTY_LOOK: LiveStyleDraft = { title: "", guide: "", logo: null, textColor: "", bgColor: "", bgImage: null, accentColor: "", cellShape: "", button: "", wheelColors: null };
const HEX = /^#[0-9a-f]{6}$/i;

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);

function draftOf(value: unknown): LiveStyleDraft {
  const source = record(value) ?? {};
  const text = (key: string) => (typeof source[key] === "string" ? (source[key] as string) : "");
  const color = (key: string) => (HEX.test(text(key)) ? text(key).toLowerCase() : "");
  const image = (key: string): LiveStyleImage => {
    const found = record(source[key]);
    return found && typeof found.fileId === "string" && found.fileId ? { fileId: found.fileId, name: typeof found.name === "string" ? found.name : "" } : null;
  };
  const colors = Array.isArray(source.wheelColors) ? source.wheelColors.filter((item): item is string => typeof item === "string" && HEX.test(item)).map((item) => item.toLowerCase()) : [];
  const shape = text("cellShape");
  return {
    title: text("title"), guide: text("guide"), logo: image("logo"), textColor: color("textColor"), bgColor: color("bgColor"), bgImage: image("bgImage"),
    accentColor: color("accentColor"), cellShape: shape === "round" || shape === "square" ? shape : "", button: text("button"), wheelColors: colors.length >= 2 ? colors : null,
  };
}

export function parseStoredLiveStyle(value: unknown): LiveStyleStored {
  const source = record(value) ?? {};
  const programs: Record<string, LiveStyleDraft> = {};
  for (const [id, style] of Object.entries(record(source.programs) ?? {})) programs[id] = draftOf(style);
  return { revision: typeof source.revision === "number" && Number.isSafeInteger(source.revision) ? source.revision : 0, default: draftOf(source.default), programs };
}

export function sameLook(a: LiveStyleDraft, b: LiveStyleDraft): boolean {
  const key = (look: LiveStyleDraft) => JSON.stringify([look.title, look.guide, look.logo?.fileId ?? "", look.textColor, look.bgColor, look.bgImage?.fileId ?? "", look.accentColor, look.cellShape, look.button, look.wheelColors]);
  return key(a) === key(b);
}

/** 화면 꾸미기가 생기기 전에 추첨·퀴즈에 따로 정해 둔 색. 정한 것이 없으면 null. */
export function oldColors(workspace: Loose): { draw: Loose | null; quiz: Loose | null } {
  const draw = record(workspace.drawStyle) ?? {};
  const quiz = record(workspace.quizConfig) ?? {};
  return { draw: draw.textColor || draw.bgColor || draw.bgImage ? draw : null, quiz: quiz.textColor || quiz.bgColor ? quiz : null };
}

/** 그 옛 색을 화면이 읽는 모양으로(lib/live-style.ts resolveLiveStyle). */
export function oldLook(workspace: Loose, fileBase: string): LegacyLook {
  const { draw, quiz } = oldColors(workspace);
  const color = (value: unknown) => (typeof value === "string" && HEX.test(value) ? value.toLowerCase() : "");
  const photo = record(draw?.bgImage)?.fileId;
  return {
    draw: draw ? { textColor: color(draw.textColor), bgColor: color(draw.bgColor), bgImage: typeof photo === "string" && photo ? `${fileBase}/${encodeURIComponent(photo)}` : "" } : null,
    quiz: quiz ? { menuTitle: "", textColor: color(quiz.textColor), bgColor: color(quiz.bgColor) } : null,
  };
}

/** 서버가 TV와 휴대폰에 내보내는 모양(server/public-events.js publicLiveStyle). */
export function publicLook(look: LiveStyleDraft): Loose {
  const image = (value: LiveStyleImage) => (value ? { fileId: value.fileId, name: value.name ?? "", type: "image/png", size: 0 } : null);
  return Object.fromEntries(Object.entries({ ...look, logo: image(look.logo), bgImage: image(look.bgImage) }).filter(([, value]) => value));
}

/** live.style.save에 보낼 값. 빈 칸은 「원래대로」다. 돌림판 색과 버튼 글은 룰렛에만 보낸다. */
export function lookPatch(look: LiveStyleDraft, wheel = false): Loose {
  const file = (value: LiveStyleImage) => (value ? { fileId: value.fileId } : null);
  return {
    title: look.title.trim() || null, guide: look.guide.trim() || null, textColor: look.textColor || null, bgColor: look.bgColor || null, accentColor: look.accentColor || null, cellShape: look.cellShape || null,
    logo: file(look.logo), bgImage: file(look.bgImage), ...(wheel ? { button: look.button.trim() || null, wheelColors: look.wheelColors } : {}),
  };
}

/** 미리보기에 그릴 장면. 제목과 보기는 그 이벤트의 것이고, 없으면 보기로 든 말이다. 받은 표 수는 늘 지어낸 값이다. */
export type PreviewScene = {
  type: "idle" | "draw" | "quiz" | "poll" | "vote" | "qa" | "survey" | "roulette"; id?: string; title?: string; /** 문제의 보기, 투표의 항목, 룰렛의 경품. */ options?: string[];
  /** 주관식 문제. */ typed?: boolean; /** 표가 많은 순서로 보이는 투표. */ ranking?: boolean; /** 그 문제가 든 퀴즈. */ quiz?: { setId: string; title: string; total: number };
};
const TITLE: Record<PreviewScene["type"], string> = { idle: "", draw: "럭키드로우", quiz: "이 행사가 처음 열린 해는?", poll: "가장 좋았던 순서는?", vote: "투표", qa: "질문과 답변", survey: "만족도 평가", roulette: "룰렛" };
const OPTIONS: Partial<Record<PreviewScene["type"], string[]>> = { quiz: ["2019년", "2021년", "2023년", "2025년"], poll: ["첫 번째", "두 번째", "세 번째"], vote: ["첫 번째", "두 번째", "세 번째"] };
const COUNTS = [8, 5, 3, 2];

/** 미리보기의 TV가 읽는 자료: 서버의 공개 읽기와 같은 모양이다. scope는 「default」(행사 전체)이거나 이벤트의 이름표다. */
export function previewPayload({ eventName, eventDate, scene, stored, scope, draft, old }: {
  eventName: string; eventDate: string; scene: PreviewScene; stored: LiveStyleStored; scope: string; draft: LiveStyleDraft; /** 옛 색(drawStyle, quizConfig)까지 보일 때. */ old?: { drawStyle?: unknown; quizConfig?: unknown };
}) {
  const id = scene.id || `preview-${scene.type}`;
  const title = scene.title || TITLE[scene.type];
  const options = scene.options?.length ? scene.options : scene.typed ? [] : OPTIONS[scene.type] ?? [];
  const counts = options.map((_, index) => COUNTS[index] ?? 1);
  const programs = Object.fromEntries(Object.entries(stored.programs).map(([key, look]) => [key, publicLook(look)]));
  if (scope !== "default") programs[scope] = publicLook(draft);
  const module = ["draw", "quiz", "poll", "qa", "survey"].includes(scene.type);
  return {
    event: { id: "preview", name: eventName || "행사 이름", date: eventDate || "2026-01-01", features: ["screen", "draw", "quiz", "poll", "vote", "qa", "survey"] },
    workspace: {
      venue: { name: "" }, notices: [{ id: "n1", title: "공지 미리보기", body: "행사장 안내 문구가 이렇게 보입니다." }], program: [],
      modules: module ? [{
        id, type: scene.type, title, status: "OPEN", published: true, options, counts: scene.type === "poll" ? counts : [], drawHistory: [],
        ...(scene.type === "quiz" && !scene.typed ? { quizKind: "choice" } : {}), ...(scene.ranking ? { pollStyle: "ranking" } : {}),
      }] : [],
      display: scene.type === "idle" ? { type: "idle", moduleId: null } : { type: scene.type, moduleId: module ? id : null, ready: scene.type === "draw", programId: "", ...(scene.type === "roulette" ? { rouletteId: scene.id ?? "", name: scene.title ?? "" } : {}) },
      ...(scene.type === "vote" ? { voteBoard: { title, status: "OPEN", pickCount: 1, resultsPublished: true, voters: 18, options: options.map((name, index) => ({ name, count: counts[index] })) } } : {}),
      ...(scene.type === "roulette" ? { stageWheel: { name: title, status: "OPEN", open: true, prizes: options.map((label, index) => ({ id: String(index), tier: index + 1, label })) } } : {}),
      ...(scene.type === "quiz" && scene.quiz ? { quizLive: { active: true, phase: "QUESTION", index: 0, total: scene.quiz.total, moduleIds: [id], moduleId: id, revision: 1, setTitle: scene.quiz.title, ...(scene.quiz.setId ? { setId: scene.quiz.setId } : {}) } } : {}),
      liveStyle: { default: publicLook(scope === "default" ? draft : stored.default), programs },
      drawPrograms: [], luckyDigits: 3, quizConfig: record(old?.quizConfig) ?? { menuTitle: "퀴즈", textColor: "", bgColor: "" }, ...(old?.drawStyle ? { drawStyle: old.drawStyle } : {}), branding: { logo: null },
    },
  };
}
