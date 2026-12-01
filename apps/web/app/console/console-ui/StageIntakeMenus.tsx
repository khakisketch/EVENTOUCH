"use client";

import { eventStageLabel } from "../../event-stage";
import ConsoleStatusMenu, { type StatusMenuItem } from "./ConsoleStatusMenu";
import { stageTransitionGuard } from "./stage-guards";
import StatusPill, { type StatusPillTone } from "./StatusPill";
import styles from "./console-status-menu.module.css";

const STAGE_ORDER = ["DRAFT", "READY", "LIVE", "ENDED", "ARCHIVED"];

/** Stage pill colour: live reads as the brand, ended as ink, planning as info. */
export function stageTone(stage: string): StatusPillTone {
  switch (stage) {
    case "LIVE": return "live";
    case "READY": return "info";
    case "ENDED": return "ink";
    default: return "neutral";
  }
}

// What each stage means, and what the next move changes. Every line restates a rule that the settings screen,
// the server's stage gates or the attendee page already enforce; nothing here decides anything.
const STAGE_MEANING: Record<string, string> = {
  DRAFT: "기획 단계예요. 참가자 페이지는 아직 공개되지 않아요.",
  READY: "운영 준비 단계예요. 참가자 페이지가 공개돼요.",
  LIVE: "행사가 진행 중이에요. 입장 처리와 스탬프 인증은 이 단계에서만 받을 수 있어요.",
  ENDED: "행사가 끝났어요. 참가자 변경이 막히고 결과 보고서를 만들 수 있어요.",
  ARCHIVED: "보관된 행사는 읽기 전용이에요.",
};
const STAGE_NEXT: Record<string, string> = {
  READY: "운영 준비로 바꾸면 참가자 페이지가 공개되고, 게시된 신청서가 있으면 접수가 열려요.",
  LIVE: "진행 중으로 바꾸면 입장 데스크에서 입장 처리를 시작할 수 있어요.",
  ENDED: "종료로 바꾸면 참가자 변경이 막히고 되돌릴 수 없어요. 확인을 두 번 거쳐요.",
  ARCHIVED: "보관하면 수정, 메시지 발송, 보고서 정정이 영구히 잠겨요.",
};

/**
 * The stage pill. With a next stage and someone allowed to move it, the pill is a menu that states the current
 * stage, the next move and its consequence, and leads to the confirmed transition in 행사 설정 (the one place that
 * runs it). Without either it is the plain pill.
 */
export function StageMenu({ stage, base, openEntryDeskCount, registrationOpen, openModules, archiveDataUnavailable, canChange }: {
  stage: string;
  base: string;
  openEntryDeskCount: number;
  registrationOpen: boolean;
  /** Participation modules currently OPEN; any of them blocks archiving. */
  openModules: number;
  /** The archive preconditions could not be read, so archiving is blocked until they can. */
  archiveDataUnavailable: boolean;
  canChange: boolean;
}) {
  const known = STAGE_ORDER.includes(stage);
  const index = STAGE_ORDER.indexOf(stage);
  const next = index >= 0 && index < STAGE_ORDER.length - 1 ? STAGE_ORDER[index + 1] : null;
  const pill = <StatusPill tone={stageTone(stage)} dot={stage === "LIVE"}>{known ? eventStageLabel(stage) : "단계 미정"}</StatusPill>;
  if (!canChange || !known || !next) return pill;
  // The same rule 행사 설정 applies before it lets the move start (console-ui/stage-guards.ts).
  const blockedBy = stageTransitionGuard({ next, openEntryDeskCount, archiveDataUnavailable, registrationOpen, openModules });
  const guard = blockedBy === "NO_ENTRY_DESK"
    ? "진행 중으로 바꾸려면 입장 데스크를 하나 이상 가동하세요."
    : blockedBy === "ARCHIVE_DATA_UNAVAILABLE"
      ? "보관 전제 조건을 확인할 수 없어 보관할 수 없어요. 다시 확인해도 계속되면 조직 관리자에게 문의하세요."
      : blockedBy === "ARCHIVE_OPEN_WORK"
        ? "보관하려면 접수를 닫고 진행 중인 참여 프로그램을 모두 닫아야 해요."
        : undefined;
  const items: StatusMenuItem[] = [];
  if (blockedBy === "NO_ENTRY_DESK") {
    items.push({ key: "desk", href: `${base}/operations`, label: "입장 데스크 열기", hint: "데스크를 가동하면 진행 중으로 바꿀 수 있어요" });
  }
  items.push(guard
    ? { key: "next", href: `${base}/settings#settings-stage`, label: "전환 조건 확인", hint: guard }
    : { key: "next", href: `${base}/settings#settings-stage`, label: `${eventStageLabel(next)} 단계로 전환`, hint: "행사 설정에서 확인하고 전환해요" });
  return (
    <ConsoleStatusMenu
      kind="stage"
      menuLabel="단계 메뉴"
      trigger={pill}
      title={`진행 단계 · ${eventStageLabel(stage)}`}
      lines={[STAGE_MEANING[stage] ?? "", STAGE_NEXT[next] ?? ""].filter(Boolean)}
      guard={guard}
      items={items}
    />
  );
}

/** What the public can do, not the stored flag: a published form needs READY or LIVE to take applications. */
export function intakeLabel(stage: string, registrationOpen: boolean): string {
  if (["READY", "LIVE"].includes(stage) && registrationOpen) return "접수 중";
  if (stage === "DRAFT") return "접수 공개 전";
  if (["ENDED", "ARCHIVED"].includes(stage)) return "접수 종료";
  return STAGE_ORDER.includes(stage) ? "접수 닫힘" : "접수 상태 확인 필요";
}

/**
 * The intake pill. A menu when the viewer may change intake: it says whether applications are being taken and
 * leads to the guarded step in 행사 설정 (close with confirm, or publish the form to open). Opening needs a
 * published form, so without one the menu gives the reason and "설정에서 게시".
 */
export function IntakeMenu({ stage, base, registrationOpen, publishedVersion, canChange, canChangeStage }: {
  stage: string;
  base: string;
  registrationOpen: boolean;
  publishedVersion: number;
  /** May this viewer close or publish intake (the participants permission)? */
  canChange: boolean;
  /** May this viewer move the stage (the settings permission)? The stage shortcut below needs it, not the intake right. */
  canChangeStage: boolean;
}) {
  const label = intakeLabel(stage, registrationOpen);
  const accepting = ["READY", "LIVE"].includes(stage) && registrationOpen;
  const pill = <span className={`${styles.intakePill} ${accepting ? styles.intakeOpen : styles.intakeClosed}`}>{label}</span>;
  const settings = `${base}/settings#settings-intake`;
  if (!canChange || stage === "ARCHIVED" || !STAGE_ORDER.includes(stage)) return pill;
  const published = publishedVersion > 0;

  let lines: string[];
  let guard: string | undefined;
  let items: StatusMenuItem[];
  if (accepting) {
    lines = [`신청서 v${publishedVersion}으로 접수 중이에요.`, "접수를 닫으면 새 신청을 받지 않아요. 이미 신청한 분의 티켓은 그대로예요."];
    items = [{ key: "close", href: settings, label: "접수 닫기", hint: "행사 설정에서 확인하고 닫아요" }];
  } else if (stage === "ENDED") {
    if (!registrationOpen) return pill;
    lines = ["종료된 행사에서는 신청을 받을 수 없어요.", "보관하려면 접수 설정을 닫아야 해요."];
    items = [{ key: "close", href: settings, label: "접수 닫기", hint: "행사 설정에서 확인하고 닫아요" }];
  } else if (stage === "DRAFT") {
    lines = registrationOpen
      ? ["신청서가 게시돼 접수 대기 중이에요.", "기획 단계에서는 공개 페이지가 열리지 않아요. 운영 준비로 바꾸면 접수가 열려요."]
      : ["기획 단계에서는 공개 페이지가 열리지 않아요.", "접수를 열려면 신청서를 게시하고 운영 준비로 바꾸세요."];
    guard = published || registrationOpen ? undefined : "신청서가 게시돼 있어야 접수를 열 수 있어요.";
    items = registrationOpen
      ? (canChangeStage ? [{ key: "stage", href: `${base}/settings#settings-stage`, label: "운영 준비 단계로 전환", hint: "행사 설정에서 확인하고 전환해요" }] : [])
      : [{ key: "publish", href: settings, label: "설정에서 게시", hint: "신청서를 게시하면 접수가 설정돼요" }];
  } else {
    lines = ["접수가 닫혀 있어요.", "접수를 열면 참가자 페이지에 신청 버튼이 나타나요."];
    guard = published ? undefined : "신청서가 게시돼 있어야 접수를 열 수 있어요.";
    items = [published
      ? { key: "open", href: settings, label: "설정에서 접수 열기", hint: "신청서를 다시 게시하면 접수가 열려요" }
      : { key: "publish", href: settings, label: "설정에서 게시", hint: "신청서를 게시하면 접수가 열려요" }];
  }
  return <ConsoleStatusMenu kind="intake" menuLabel="접수 메뉴" trigger={pill} title={`참가 접수 · ${label}`} lines={lines} guard={guard} items={items} />;
}
