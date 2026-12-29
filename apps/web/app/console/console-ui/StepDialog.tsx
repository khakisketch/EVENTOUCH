"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { saysUnsure } from "../../../lib/unsure-words";
import ProductButton from "../../ui/ProductButton";
import { useConsoleDraftGuard } from "../console-draft-guard";
import ConsoleDialog from "./ConsoleDialog";
import { BackIcon, XIcon } from "./ConsoleIcons";
import styles from "./step-dialog.module.css";

// 한 화면에 하나만 묻는 가운데 팝업(DESIGN.md 「하나씩 묻기」). 답하면 다음 질문으로 넘어간다.
// 만들기·설정·띄우기·진행·지우기 확인이 모두 이 틀을 쓴다. 질문이 바뀌어도 창 크기는 그대로다.
// 상태·저장·실행은 부르는 쪽이 갖고, 여기는 틀(머리·진행 줄·질문·버튼)과 초점만 맡는다.

export type StepAction = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  icon?: ReactNode;
  /** 이 창을 떠나 다른 화면으로 간다: 적은 것이 있으면 ✕와 똑같이 먼저 묻는다. */
  leaves?: boolean;
};

export type StepQuit = { question: string; sub: string; stay: string; leave: string };

/** 적은 것이 있는데 닫으려 할 때 묻는 말. */
export const QUIT_MAKING: StepQuit = {
  question: "그만 만들까요?",
  sub: "적은 내용은 저장되지 않습니다.",
  stay: "계속 만들기",
  leave: "그만 만들기",
};
export const QUIT_EDITING: StepQuit = {
  question: "그만 고칠까요?",
  sub: "바꾼 내용은 저장되지 않습니다.",
  stay: "계속 고치기",
  leave: "그만 고치기",
};
/** 보낸 요청이 저장됐는지 모르는 채 닫으려 할 때 묻는 말. */
export const QUIT_UNSURE: StepQuit = {
  question: "확인하지 않고 닫을까요?",
  sub: "이미 저장됐을 수 있습니다. 닫아도 서버의 처리는 취소되지 않습니다.",
  stay: "계속 확인하기",
  leave: "닫기",
};

type StepDialogProps = {
  /** 질문이 바뀌면 달라지는 값. 바뀔 때 맨 위로 올리고 첫 칸(없으면 질문)에 초점을 준다. */
  stepKey: string;
  question: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
  /** 0~1. 없으면 진행 줄을 그리지 않는다. */
  progress?: number;
  onBack?: () => void;
  onClose: () => void;
  /** 적은 내용이 저장되지 않은 채 닫으려 하면 같은 창에서 한 번 묻는다. 없어도 보낸 요청의 결과를 모르면(error) QUIT_UNSURE로 묻는다. */
  quit?: StepQuit | null;
  busy?: boolean;
  error?: string;
  /** 막지는 않지만 알고 눌러야 하는 것. 까닭(error)이 있으면 그것만 보인다. */
  warn?: ReactNode;
  primary?: StepAction & { danger?: boolean };
  secondary?: StepAction;
  link?: StepAction;
  /** 예·아니요만 묻는 작은 창. */
  small?: boolean;
  /** 미리보기를 옆에 두는 넓은 창. */
  wide?: boolean;
  /** 안에 다른 폼이 있으면 false. Enter로 넘어가지 않고 버튼만 쓴다. */
  form?: boolean;
  /** 하던 일을 멈추고 먼저 묻는 창(ConsoleConfirm). 보조 기술에 alertdialog로 알린다. */
  alert?: boolean;
};

const FIRST_FIELD = "input:not([type=hidden]):not([type=file]):not(:disabled), textarea:not(:disabled), select:not(:disabled)";

export default function StepDialog({
  stepKey, question, sub, children, progress, onBack, onClose, quit: whenLeft = null, busy = false, error = "", warn,
  primary, secondary, link, small = false, wide = false, form = true, alert = false,
}: StepDialogProps) {
  const id = useId();
  const headingId = `step-${id}`;
  const subId = `step-sub-${id}`;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  /** 무엇을 누르고 묻는 중인지. 그만두면 그 일을 한다. */
  const [asking, setAsking] = useState<"" | "close" | "primary" | "link">("");
  const quit = saysUnsure(error) && whenLeft?.question !== QUIT_UNSURE.question ? QUIT_UNSURE : whenLeft;
  const quitting = asking !== "" && quit !== null;
  // 창을 닫을 때 물을 것이 있으면, 새로고침하거나 탭을 닫을 때도 브라우저가 묻는다(owner 2026-11-28).
  useConsoleDraftGuard(quit !== null, quit?.sub);

  useEffect(() => { setAsking(""); }, [stepKey]);

  // 질문이 바뀔 때마다 새 화면처럼 맨 위에서 시작하고, 바로 적거나 고를 수 있게 초점을 옮긴다.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    body.scrollTop = 0;
    // 그림을 보며 이것저것 고르는 넓은 창은 제목에서 시작한다: 칸 하나가 먼저 골라진 것처럼 보이지 않고, 휴대폰의 자판도 열리지 않는다.
    const first = quitting || (wide && !form) ? null : body.querySelector<HTMLElement>(FIRST_FIELD);
    // 찾는 칸은 적어야 하는 칸이 아니다: 읽기만 하는 창과, 자판이 목록을 가리는 휴대폰에서는 제목에서 시작한다.
    const finding = first?.matches("[type=search]") && (!form || window.matchMedia("(pointer: coarse)").matches);
    ((finding ? null : first) ?? headingRef.current)?.focus({ preventScroll: true });
  }, [stepKey, quitting, wide, form]);

  function canClose(): boolean {
    if (!quit) return true;
    // 닫기·바깥 누르기·Escape는 먼저 묻는다. 묻는 중에 Escape를 누르면 하던 일로 돌아간다.
    setAsking((now) => (now ? "" : "close"));
    return false;
  }
  function leave() { if (canClose()) onClose(); }
  const press = (action: StepAction, from: "primary" | "link") => { if (action.leaves && quit) setAsking(from); else action.onPress(); };
  const left = asking === "primary" ? primary?.onPress : asking === "link" ? link?.onPress : onClose;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    if (quitting) { setAsking(""); return; }
    if (primary && !primary.disabled) press(primary, "primary");
  }

  // 「취소」·「그대로 두기」가 닫는 일이면 ✕와 똑같이 묻는다.
  const shownSecondary: StepAction | undefined = quitting ? { label: quit.stay, onPress: () => setAsking("") }
    : secondary && secondary.onPress === onClose ? { ...secondary, onPress: leave } : secondary;
  const foot = quitting || primary || secondary || link;
  const frame = { className: styles.frame, "data-small": small ? "ask" : quitting ? "quit" : undefined, "data-wide": (wide && !quitting) || undefined, "data-step": stepKey, "data-step-dialog": "" };
  const inside = (
    <>
      <div className={styles.head}>
        {onBack && !quitting ? (
          <button type="button" className={styles.iconButton} onClick={onBack} disabled={busy} aria-label="이전 질문"><BackIcon /></button>
        ) : <span aria-hidden="true" />}
        <button type="button" className={styles.iconButton} onClick={leave} disabled={busy} aria-label="닫기"><XIcon /></button>
      </div>
      {progress !== undefined && !quitting ? (
        <div className={styles.progress} role="progressbar" aria-label="진행" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <span style={{ inlineSize: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` }} />
        </div>
      ) : null}
      <div className={styles.body} ref={bodyRef}>
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className={styles.question}>{quitting ? quit.question : question}</h2>
        {quitting || sub ? <div id={subId} className={styles.sub}>{quitting ? quit.sub : sub}</div> : null}
        {children ? <div className={styles.content} hidden={quitting}>{children}</div> : null}
        {error && !quitting ? <p className={styles.error} role="alert">{error}</p> : warn && !quitting ? <p className={styles.error} data-warn="" role="status">{warn}</p> : null}
      </div>
      {foot ? (
        <div className={styles.foot}>
          <div className={styles.actions} data-two={Boolean(shownSecondary && (quitting || primary)) || undefined}>
            {shownSecondary ? (
              <button type="button" className={styles.plain} onClick={shownSecondary.onPress} disabled={busy || shownSecondary.disabled}>{shownSecondary.label}</button>
            ) : null}
            {quitting ? (
              <ProductButton type="button" variant="primary" size="lg" className={styles.main} onClick={left}>{quit.leave}</ProductButton>
            ) : primary ? (
              <ProductButton type={form ? "submit" : "button"} variant={primary.danger ? "destructive" : "primary"} size="lg" className={styles.main}
                icon={primary.icon} busy={busy} disabled={primary.disabled} onClick={form ? undefined : () => press(primary, "primary")}>{primary.label}</ProductButton>
            ) : null}
          </div>
          {link && !quitting ? <button type="button" className={styles.link} onClick={() => press(link, "link")} disabled={busy || link.disabled}>{link.label}</button> : null}
        </div>
      ) : null}
    </>
  );

  return (
    <ConsoleDialog presentation="steps" title={question} titleId={headingId} descriptionId={sub || quitting ? subId : undefined}
      onClose={onClose} busy={busy} canClose={canClose} initialFocusRef={headingRef} shows={quitting ? "quit" : stepKey} wide={wide && !quitting} alert={alert}>
      {form ? <form {...frame} onSubmit={submit} noValidate>{inside}</form> : <div {...frame}>{inside}</div>}
    </ConsoleDialog>
  );
}
