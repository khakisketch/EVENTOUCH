import type React from "react";
import stageStyles from "./board-stage.module.css";
import type { QuizLiveView, QuizPhase } from "./quiz-board-keys";
import { QuizOptionGrid } from "./board-engage";

// Live quiz scenes for the venue board. Everything here reads the public
// projection only: a question never carries its answer before REVEAL.

type QuizModuleView = {
  id: string; type: string; title: string; answer: string; answers: string[]; revealed: boolean; responseCount: number;
  /** 객관식이면 "choice": 보기는 options, 정답 공개 뒤에만 보기별 응답 수(counts). */
  quizKind?: string; options?: string[]; counts?: number[];
};
type QuizSceneData = {
  modules: QuizModuleView[];
  logo: string;
  quizConfig: { menuTitle: string; textColor: string; bgColor: string };
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function str(value: unknown): string { return typeof value === "string" ? value : ""; }
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Parsed once from the public workspace; the stream never contains answers before reveal. */
export function quizBoardFields(slug: string, eventId: unknown, workspace: { quizLive?: unknown; quizConfig?: unknown; branding?: unknown }): {
  eventId: string; logo: string; quizLive: QuizLiveView | null; quizConfig: { menuTitle: string; textColor: string; bgColor: string };
} {
  const live = record(workspace.quizLive);
  const config = record(workspace.quizConfig);
  const logoFile = str(record(record(workspace.branding).logo).fileId);
  const moduleIds = Array.isArray(live.moduleIds) ? live.moduleIds.filter((id): id is string => typeof id === "string") : [];
  return {
    eventId: typeof eventId === "string" ? eventId : "",
    logo: logoFile ? `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(logoFile)}` : "",
    quizLive: typeof live.phase === "string" && Number.isSafeInteger(live.revision)
      ? {
          phase: live.phase,
          index: Number.isSafeInteger(live.index) ? Number(live.index) : 0,
          total: Number.isSafeInteger(live.total) ? Number(live.total) : moduleIds.length,
          moduleIds,
          moduleId: typeof live.moduleId === "string" ? live.moduleId : null,
          revision: Number(live.revision),
          ...(str(live.setTitle) ? { setTitle: str(live.setTitle) } : {}),
        }
      : null,
    quizConfig: {
      menuTitle: str(config.menuTitle),
      textColor: HEX.test(str(config.textColor)) ? str(config.textColor) : "",
      bgColor: HEX.test(str(config.bgColor)) ? str(config.bgColor) : "",
    },
  };
}

export function quizLiveSelected(
  data: QuizSceneData,
  live: QuizLiveView,
  view: { phase: QuizPhase; index: number } | null,
  hint: string | null,
): {
  key: string; title: string; body: React.ReactNode; join?: boolean; joinPurpose?: "page"; lead?: React.ReactNode;
  quiz?: { scale: string; state: "open" | "closed" | "revealed" };
} | null {
  // Only these four are scenes; an ended quiz is not one (the board returns to its own output).
  if (!["INTRO", "QUESTION", "CLOSED", "REVEAL"].includes(live.phase)) return null;
  const phase = view ? view.phase : live.phase;
  const index = view ? view.index : live.index;
  const style = {
    ...(data.quizConfig.textColor ? { "--quiz-text": data.quizConfig.textColor } : {}),
    ...(data.quizConfig.bgColor ? { "--quiz-bg": data.quizConfig.bgColor } : {}),
  } as React.CSSProperties;
  const note = hint ? <p className={stageStyles.quizSceneHint} role="status">{hint}</p> : null;
  if (phase === "INTRO") {
    // The quiz being run names itself, as on the phones (EngageClient); the menu name is for a quiz with no name of its own.
    const title = live.setTitle || data.quizConfig.menuTitle || "퀴즈";
    return {
      key: "quiz-intro",
      title,
      join: true,
      lead: <span className="display-live">곧 시작합니다</span>,
      body: (
        <div className={stageStyles.quizScene} style={style} data-quiz-scene="intro">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {data.logo ? <img className={stageStyles.quizSceneLogo} src={data.logo} alt="" decoding="async" /> : null}
          <p>휴대폰으로 참여할 준비를 해 주세요</p>
          {note}
        </div>
      ),
    };
  }
  const module = data.modules.find((item) => item.id === live.moduleIds[index] && item.type === "quiz");
  if (!module) return null;
  const length = Array.from(module.title).length;
  const scale = length <= 22 ? "m" : length <= 56 ? "l" : length <= 110 ? "xl" : "xxl";
  // Only a revealed quiz carries answers publicly; otherwise there is nothing to show.
  const revealed = phase === "REVEAL" && module.revealed;
  const closed = phase === "CLOSED" || (phase === "REVEAL" && !revealed);
  const answers = module.answers.length ? module.answers : module.answer ? [module.answer] : [];
  return {
    key: `quiz-${module.id}`,
    title: module.title,
    join: !closed,
    joinPurpose: revealed ? "page" : undefined,
    quiz: { scale, state: revealed ? "revealed" : closed ? "closed" : "open" },
    lead: <span className="display-live">{`${live.setTitle ? `${live.setTitle} · ` : ""}${index + 1}/${live.total} · ${revealed ? "정답 공개" : closed ? "응답 마감" : "답변 받는 중"}`}</span>,
    body: (
      <div className={`${stageStyles.quizSlot} ${stageStyles.quizScene}`} style={style} data-quiz-scene={revealed ? "reveal" : closed ? "closed" : "question"}>
        <p className={stageStyles.quizSlotLabel} data-quiz-slot="label">{revealed ? "정답" : `${module.responseCount}명 응답`}</p>
        {module.quizKind === "choice" ? (
          <QuizOptionGrid options={module.options ?? []} answers={revealed ? answers : null} counts={revealed ? module.counts : undefined} />
        ) : (
          <p className={stageStyles.quizSlotValue} data-quiz-slot="value" data-answer={revealed && answers.join(" · ").length > 48 ? "l" : "s"}>
            {revealed ? answers.join(" · ") : closed ? "정답 공개 전입니다" : "휴대폰으로 답변하세요"}
          </p>
        )}
        {note}
      </div>
    ),
  };
}
