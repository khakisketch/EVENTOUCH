"use client";

// 라이브 이벤트 상세 (codex 시안 14·17·18·19): 머리(← 라이브 이벤트 | 종류 · 상태 칩 · 큰 제목 · 한 줄 설명 · 주 동작), 「송출 미리보기」, 응답 내려받기.
// 보기 전용 조각이다: 서버에서 읽은 값만 그리고, 쓰는 동작은 ProgramsWorkspace가 넘겨 준 콜백만 부른다.

import type { ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { BackIcon, DownloadIcon, InfoIcon } from "../../../console-ui/ConsoleIcons";
import { csvText } from "../../../../../lib/participant-export";
import { rankRows } from "../../../../../lib/poll-ranking";
import { quizAnswerList } from "../../../../../lib/quiz-answer";
import ProgramTypeIcon from "./ProgramIcons";
import styles from "./program-detail.module.css";

export type DetailModule = {
  id: string;
  type: string;
  title: string;
  status: string;
  revealed: boolean;
  options: string[];
  pollStyle: string;
  quizKind: string;
  answer: string;
  answers: string[];
  questions: string[];
  /** 응모 방식 간단 추첨(서버가 정한 값): 응모한 참가자 중에서 뽑는다. */
  entryMode?: "ENTRY" | null;
};
export type DetailResponse = { moduleId: string; answer: string; ratings: Record<string, unknown>; manualGrade?: "CORRECT" | "INCORRECT" | null; autoGrade?: boolean | null };
export type DetailQuestion = { text: string; name: string; approved: boolean; answer: string };

/** 시안의 종류 이름: 투표 · 퀴즈 · Q&A · 설문 · 간단 추첨 … */
export function detailKindLabel(module: Pick<DetailModule, "type" | "pollStyle">): string {
  switch (module.type) {
    case "poll": return module.pollStyle === "ranking" ? "득표순 보기" : "투표";
    case "quiz": return "퀴즈";
    case "qa": return "Q&A";
    case "survey": return "설문";
    case "draw": return "간단 추첨";
    case "photo": return "참여 사진";
    case "board": return "참여 게시판";
    default: return "이벤트";
  }
}

/** 상태 칩: 참가자에게 지금 무엇이 열려 있는지를 운영자의 말로. */
export function detailChip(module: Pick<DetailModule, "type" | "status" | "revealed" | "entryMode">): { label: string; tone: "live" | "wait" | "done" } {
  if (module.status === "DRAFT") return { label: "준비 중", tone: "wait" };
  if (module.status === "CLOSED") {
    if (module.type === "quiz" && module.revealed) return { label: "정답 공개됨", tone: "done" };
    if (module.type === "draw" && module.entryMode === "ENTRY") return { label: "응모 마감", tone: "done" };
    if (module.type === "qa") return { label: "질문 접수 마감", tone: "done" };
    return { label: "마감", tone: "done" };
  }
  if (module.status !== "OPEN") return { label: "확인 필요", tone: "wait" };
  if (module.type === "qa") return { label: "질문 접수 중", tone: "live" };
  if (module.type === "draw") return { label: module.entryMode === "ENTRY" ? "응모 중" : "추첨 진행 중", tone: "live" };
  if (module.type === "photo" || module.type === "board") return { label: "접수 중", tone: "live" };
  return { label: "응답 중", tone: "live" };
}

export function detailDescription(module: Pick<DetailModule, "type" | "status" | "entryMode" | "pollStyle">): string {
  switch (module.type) {
    case "poll": return module.status === "OPEN" ? "참가자가 보낸 응답을 실시간으로 집계하고 있습니다." : module.status === "CLOSED" ? "응답을 마감했습니다. 결과를 확인하고 화면에 띄울 수 있습니다." : "시작하면 참가자가 투표할 수 있습니다.";
    case "quiz": return "정답을 정하고 응답 마감 후 공개합니다.";
    case "qa": return "질문을 받아 승인한 뒤 답변합니다.";
    case "survey": return "만족도와 의견을 모아 보고서에 담습니다.";
    case "draw": return module.entryMode === "ENTRY" ? "응모한 참가자 중에서 당첨자를 뽑습니다." : "지금 입장 중인 참가자 중에서 당첨자를 뽑습니다.";
    case "photo": return "승인한 사진을 화면에 모아 보여 줍니다.";
    case "board": return "응원과 후기를 받아 공개할 글을 고릅니다.";
    default: return "";
  }
}

export function ProgramDetailHead(props: {
  module: DetailModule;
  titleId: string;
  /** 돌아갈 목록 이름: 포토 이벤트·행사 게시판 화면에서는 그 화면의 「전체 이벤트」로 돌아간다. */
  listName?: string;
  onBack: () => void;
  backDisabled: boolean;
  /** 오른쪽 위 동작들(응답 내려받기 · 마감 …). */
  actions: ReactNode;
}) {
  const chip = detailChip(props.module);
  return (
    <header className={styles.head} data-detail-head="">
      <div className={styles.crumbRow}>
        <nav className={styles.crumb} aria-label="현재 위치">
          <button type="button" className={styles.crumbBack} disabled={props.backDisabled} onClick={props.onBack}><BackIcon className={styles.crumbIcon} />{props.listName ?? "라이브 이벤트"}</button>
          <span className={styles.crumbDivider} aria-hidden="true" />
          <span className={styles.crumbHere}>{detailKindLabel(props.module)}</span>
        </nav>
        <span className={styles.chip} data-tone={chip.tone} data-detail-chip="">{chip.label}</span>
      </div>
      <div className={styles.titleRow}>
        <div className={styles.titleBlock}>
          <h3 className={styles.title} id={props.titleId} tabIndex={-1}>{props.module.title}</h3>
          <p className={styles.desc}>{detailDescription(props.module)}</p>
        </div>
        <div className={styles.actions}>{props.actions}</div>
      </div>
    </header>
  );
}

/** 응답 내려받기: 응답자 신원 없이 응답 내용만 담는 CSV(참가자 개인정보는 넣지 않는다). */
export function responsesCsv(module: DetailModule, responses: DetailResponse[]): string {
  const mine = responses.filter((response) => response.moduleId === module.id);
  if (module.type === "survey") {
    const names = module.questions.length ? module.questions : [...new Set(mine.flatMap((response) => Object.keys(response.ratings)))];
    return csvText([["번호", ...names], ...mine.map((response, index) => [String(index + 1), ...names.map((name) => String(response.ratings[name] ?? ""))])]);
  }
  if (module.type === "quiz") {
    const rightAnswers = new Set(quizAnswerList(module).map((value) => value.trim()));
    return csvText([["번호", "응답", "정답 여부"], ...mine.map((response, index) => {
      const graded = response.manualGrade ? response.manualGrade === "CORRECT" : typeof response.autoGrade === "boolean" ? response.autoGrade : rightAnswers.has(response.answer.trim());
      return [String(index + 1), response.answer, graded ? "정답" : "오답"];
    })]);
  }
  return csvText([["번호", "응답"], ...mine.map((response, index) => [String(index + 1), response.answer])]);
}

export function downloadTextFile(content: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function responsesFilename(eventName: string, title: string, now: Date = new Date()): string {
  // eslint-disable-next-line no-control-regex
  const clean = (value: string) => value.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  return `${clean(eventName) || "행사"}_${clean(title) || "응답"}_응답_${stamp}.csv`;
}

export function DownloadResponsesButton(props: { disabled: boolean; onDownload: () => void }) {
  return (
    <ProductButton type="button" variant="ghost" icon={<DownloadIcon />} disabled={props.disabled} onClick={props.onDownload}>응답 내려받기</ProductButton>
  );
}

export function StageBlock(props: { onAir: boolean; hasStage: boolean; note: string | null; children: ReactNode }) {
  return (
    <section className={styles.stageBlock} aria-label="송출 미리보기" data-stage-block="">
      <div className={styles.stageHead}>
        <h4 className={styles.stageTitle}>송출 미리보기</h4>
        <span className={styles.stageChip} data-on={props.onAir ? "true" : undefined}>{props.onAir ? "송출 중" : "송출 전"}</span>
      </div>
      {props.children}
      {props.note ? <p className={styles.stageNote}><InfoIcon />{props.note}</p> : null}
    </section>
  );
}

/** 대형 화면에 나갈 모양을 콘솔 안에서 미리 그린 것: 실제 화면과 같은 내용(제목·선택지·집계)이지만 색·장식은 간단히. */
export function StagePreview(props: {
  module: DetailModule;
  eventName: string;
  responses: DetailResponse[];
  questions: DetailQuestion[];
}) {
  const { module } = props;
  const mine = props.responses.filter((response) => response.moduleId === module.id);
  if (module.type === "poll") {
    const counts = module.options.map((option) => mine.filter((response) => response.answer === option).length);
    const total = mine.length;
    const rows = module.pollStyle === "ranking" ? rankRows(module.options, counts).map((row) => ({ name: row.name, count: row.count })) : module.options.map((name, index) => ({ name, count: counts[index] }));
    const top = Math.max(0, ...rows.map((row) => row.count));
    return (
      <div className={styles.stage} data-stage="poll">
        <p className={styles.stageKicker}>{props.eventName} <span aria-hidden="true">/</span> {module.pollStyle === "ranking" ? "득표순 보기" : "실시간 투표"}</p>
        <p className={styles.stageQuestion}>{module.title}</p>
        <ul className={styles.stageBars}>
          {rows.map((row) => {
            const percent = total ? Math.round((row.count / total) * 100) : 0;
            return (
              <li key={row.name}>
                <span className={styles.stageBarName}>{row.name}</span>
                <span className={styles.stageBarStat}>{row.count}표 <b>{percent}%</b></span>
                <span className={styles.stageBarTrack} aria-hidden="true"><i data-top={top > 0 && row.count === top ? "true" : undefined} style={{ width: `${percent}%` }} /></span>
              </li>
            );
          })}
        </ul>
        <p className={styles.stageFoot}>총 {total}표 · 1인 1표</p>
      </div>
    );
  }
  if (module.type === "quiz") {
    const letters = "ABCDEF";
    return (
      <div className={styles.stage} data-stage="quiz">
        <p className={styles.stageKicker}>{props.eventName} <span aria-hidden="true">/</span> 퀴즈</p>
        <p className={styles.stageQuestion}>{module.title}</p>
        {module.quizKind === "choice" ? (
          <ol className={styles.stageChoices}>
            {module.options.map((option, index) => <li key={option}><b>{letters[index] ?? index + 1}</b>{option}</li>)}
          </ol>
        ) : <p className={styles.stageFoot}>주관식 · 참가자가 답을 입력합니다.</p>}
        <p className={styles.stageFoot}>{module.revealed ? `정답 ${quizAnswerList(module).join(" · ")}` : "정답 비공개"}</p>
      </div>
    );
  }
  if (module.type === "qa") {
    const approved = props.questions.filter((question) => question.approved);
    const latest = approved[0] ?? null;
    return (
      <div className={styles.stage} data-stage="qa">
        <p className={styles.stageKicker}>{props.eventName} <span aria-hidden="true">/</span> Q&amp;A</p>
        {latest ? <>
          <p className={styles.stageQuestion}>Q. {latest.text}</p>
          {latest.answer ? <p className={styles.stageFoot}>A. {latest.answer}</p> : null}
        </> : <p className={styles.stageFoot}>승인한 질문이 아직 없습니다.</p>}
      </div>
    );
  }
  if (module.type === "draw") {
    return (
      <div className={styles.stage} data-stage="draw">
        <p className={styles.stageKicker}>{props.eventName} <span aria-hidden="true">/</span> 당첨자 발표</p>
        <p className={styles.stageQuestion}>{module.title}</p>
        <p className={styles.stageFoot}>당첨자를 공개하면 이 화면에 이름이 나옵니다.</p>
      </div>
    );
  }
  return (
    <div className={styles.stage} data-stage="other">
      <p className={styles.stageKicker}>{props.eventName}</p>
      <p className={styles.stageQuestion}>{module.title}</p>
      <span className={styles.stageIcon}><ProgramTypeIcon type={module.type} /></span>
    </div>
  );
}
