"use client";

import { memo, useMemo } from "react";
import DisplayBoard, { StateTile, type ExternalBoardFeed } from "../../screen/[slug]/DisplayBoard";
import stageStyles from "../../screen/[slug]/board-stage.module.css";
import { useScreenWakeLock } from "../../../lib/use-screen-wake-lock";
import { selectView, useScreenFeed, type Envelope, type ScreenView } from "./screen-feed";
import { AttendanceScene, CheckinScene, QuizWaitScene, TimetableScene, WelcomeScene } from "./ScreenScenes";
import PressButton from "./PressButton";
import { useScreenPress } from "./use-screen-press";
import type { BoardPress } from "../../../lib/screen-press";
import TvReturn, { useTvHere } from "../../tv/TvReturn";

// 독립 스크린(/display/[token]): 주소가 곧 권한이다. 서버가 허용 목록으로 만든 공개 봉투만 받아 그린다.
// 할 수 있는 조작은 하나다: 그 화면에 나오는 경품 추첨을 돌리고 멈추기, 룰렛 돌리기(use-screen-press.ts, 소유자 2026-12-30).
// 저장이 없다(로컬·세션 저장소를 쓰지 않는다). 상태 전달은 screen-feed.ts가 맡고, 이 파일은 그리기만 한다.
// 번호로 연결한 TV(/tv)의 화면이 지워지면 새 번호를 받으러 돌아가는 일과, 이 화면이 이미 이 창에 나온다고 다른 창에 답하는 일은 app/tv/TvReturn.tsx가 맡는다.

// 기존 전광판은 payload만 받는 읽기 전용 보드로 쓴다(폴링은 피드가 맡는다).
const Board = memo(DisplayBoard);

const STANDBY_COPY = {
  "not-ready": { title: "행사 준비 중입니다", line: "행사가 시작되면 이 화면에 안내가 나옵니다.", tone: "info" },
  "feature-off": { title: "행사장 화면 출력이 꺼져 있습니다", line: "화면을 켜면 행사 안내가 표시됩니다.", tone: "info" },
  "desk-missing": { title: "입장 안내를 준비하고 있습니다", line: "잠시 후 화면이 표시됩니다.", tone: "info" },
  stale: { title: "연결을 확인하고 있습니다", line: "잠시 후 화면이 표시됩니다.", tone: "info" },
} as const;

// 마지막 화면을 남기지 않는 중립 무대. 해제·종료·대기가 모두 같은 바탕을 쓴다.
function StandbyStage({ view }: { view: Exclude<ScreenView, { kind: "scene" }> }) {
  if (view.kind === "loading") {
    return (
      <p className={`${stageStyles.stateStage} ${stageStyles.stateLoading}`} role="status">
        <StateTile tone="neutral" loading />
        화면을 준비하고 있습니다.
      </p>
    );
  }
  if (view.kind === "unavailable") {
    return (
      <section className={stageStyles.stateStage} aria-label="화면 오류">
        <StateTile tone="info" />
        <p role="status">잠시 후 화면이 표시됩니다.</p>
      </section>
    );
  }
  if (view.kind === "terminal") {
    return view.reason === "revoked" ? (
      <section className={stageStyles.stateStage} data-state="revoked" aria-labelledby="screen-state-heading">
        <StateTile tone="danger" />
        <h1 id="screen-state-heading">이 화면의 연결이 끝났습니다</h1>
        <p>주소 끝을 /tv로 바꿔 열면 다시 연결할 수 있습니다.</p>
      </section>
    ) : (
      <section className={stageStyles.stateStage} data-state="ended" aria-labelledby="screen-state-heading">
        <StateTile tone="neutral" />
        <h1 id="screen-state-heading">행사가 종료되었습니다</h1>
      </section>
    );
  }
  const copy = STANDBY_COPY[view.reason === "stale" ? "stale" : view.reason];
  return (
    <section className={stageStyles.stateStage} data-state={view.reason} aria-labelledby="screen-state-heading">
      <StateTile tone={copy.tone} />
      <h1 id="screen-state-heading">{copy.title}</h1>
      <p>{copy.line}</p>
    </section>
  );
}

const BOARD_KINDS = new Set(["follow", "rotation", "program", "quiz"]);

function BoardScene({ envelope, stale, offsetMs, lastGoodMs, publicBase, press }: {
  envelope: Envelope; stale: boolean; offsetMs: number; lastGoodMs: number; publicBase: string | null; press: BoardPress | null;
}) {
  const board = envelope.board!;
  const slug = typeof board.event.slug === "string" ? board.event.slug : "";
  // 내용이 바뀔 때(h)와 연결 상태가 바뀔 때만 새 값이다. 메시지마다 바뀌는 시계 값은 그때 읽는다.
  const feed = useMemo<ExternalBoardFeed>(
    () => ({ payload: board, key: envelope.h, stale, offsetMs, lastGoodMs }),
    [board, envelope.h, stale],
  );
  return <Board slug={slug} publicBase={publicBase} external={feed} readOnly press={press} />;
}

// 한 장면을 그린다. 독립 스크린 주소(ScreenDisplay)와 운영자 현황의 미리보기가 같은 그리기를 쓴다. press는 실제 주소에만 있다: 미리보기는 누를 수 없다.
export function ScreenStage({ view, publicBase = null, press = null }: { view: ScreenView; publicBase?: string | null; press?: BoardPress | null }) {
  if (view.kind !== "scene") return <StandbyStage view={view} />;
  const { envelope, stale, items, offsetMs, lastGoodMs } = view;
  const kind = envelope.screen.kind;
  if (BOARD_KINDS.has(kind) && envelope.board) {
    return <BoardScene envelope={envelope} stale={stale} offsetMs={offsetMs} lastGoodMs={lastGoodMs} publicBase={publicBase} press={press} />;
  }
  if (kind === "quiz" && envelope.quizWait) {
    return <QuizWaitScene data={envelope.quizWait} stale={stale} lastGoodMs={lastGoodMs} offsetMs={offsetMs} />;
  }
  if (kind === "checkins" && envelope.checkins) {
    return <CheckinScene data={envelope.checkins} items={items} stale={stale} lastGoodMs={lastGoodMs} offsetMs={offsetMs} />;
  }
  if (kind === "attendance" && envelope.attendance) {
    return <AttendanceScene data={envelope.attendance} stale={stale} lastGoodMs={lastGoodMs} offsetMs={offsetMs} />;
  }
  if (kind === "timetable" && envelope.timetable) {
    return <TimetableScene data={envelope.timetable} stale={stale} lastGoodMs={lastGoodMs} offsetMs={offsetMs} />;
  }
  if (envelope.welcome) return <WelcomeScene data={envelope.welcome} stale={stale} lastGoodMs={lastGoodMs} offsetMs={offsetMs} />;
  return <StandbyStage view={{ kind: "unavailable" }} />;
}

export default function ScreenDisplay({ token, publicBase = null }: { token: string; publicBase?: string | null }) {
  // A venue screen stays lit for the whole event.
  useScreenWakeLock(true);
  useTvHere(token);
  const view = selectView(useScreenFeed(token));
  const press = useScreenPress(token, view);
  return (
    <>
      <ScreenStage view={view} publicBase={publicBase} press={press} />
      <PressButton press={press} />
      {view.kind === "terminal" && view.reason === "revoked" ? <TvReturn token={token} /> : null}
    </>
  );
}
