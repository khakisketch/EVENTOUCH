"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import ProductLink from "../../../ui/ProductLink";
import { useKeyboardInset } from "../../../../lib/use-keyboard-inset";
import { useStepTrail } from "../../../../lib/use-step-trail";
import { phoneWords } from "../../../../lib/phone-words";
import { organizerContactLine } from "../attendee-guidance";
import AttendeeStateMessage from "../ui/AttendeeStateMessage";
import BottomAction, { type BottomActionButton } from "../ui/BottomAction";
import { AskHead, AskTop, CodeAsk, FieldAsk, SendAsk, nextLabel } from "./ask-parts";
import { CODE_ASK, SEND_ASK, answerProblem, applyAsWords, asksOf, outcomeWords } from "./apply-model";
import { useApplication, type ApplicationStart } from "./use-application";
import styles from "./apply.module.css";

// 참가 신청: 이름 → 연락처 → 인증번호 → 나머지 항목 → 동의. 한 화면에 하나만 묻고, 답하면 다음으로 넘어간다(owner 2026-12-28).
// 보내고 다시 확인하는 일은 use-application이, 순서와 말은 apply-model이 맡는다.

export default function RegisterForm({ eventName, facts, ticketChoice, ...start }: ApplicationStart & {
  eventName: string;
  /** 언제 어디서 하는지. 첫 화면에만 보인다. */
  facts?: ReactNode;
  /** 이 브라우저에 이미 티켓이 있을 때 여는 길. 첫 화면에만 보인다. */
  ticketChoice?: ReactNode;
}) {
  const { slug, recoveryBlocked = false } = start;
  const base = `/event/${encodeURIComponent(slug)}`;
  const app = useApplication(start);
  useKeyboardInset();
  const { form, values, failure, submitting, verifying, retryPending, signupSuperseded } = app;
  const { consentText, consentVersion, recoveryContact, waitlist } = form;
  const asks = asksOf(form.fields, form.verificationRequired && !recoveryBlocked);
  const trail = useStepTrail(asks[0].id);
  const index = Math.max(0, asks.findIndex((item) => item.id === trail.at));
  const ask = asks[index];
  // 마지막 화면에서 답을 고치러 왔으면, 고친 뒤 남은 질문을 다시 지나지 않고 마지막 화면으로 간다. 양식이 바뀌어 한 번 더 보여 줄 항목(여기 담긴 것)에서만 멈춘다.
  const [fixing, setFixing] = useState<ReadonlySet<string> | null>(null);
  const busy = submitting || Boolean(verifying);
  const locked = retryPending || signupSuperseded;
  const outdated = failure?.field === "formVersion";
  const headingRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const verifyProblem = (at: "phone" | "code") => app.verifyFailure?.at === at ? app.verifyFailure.message : "";

  // 화면이 바뀔 때마다 맨 위에서 시작하고, 바로 적을 수 있게 칸에(없으면 질문에) 초점을 준다. 처음 열었을 때는 자판이 행사 안내를 가리지 않게 그대로 둔다.
  const screen = signupSuperseded ? "superseded" : retryPending ? "retry" : ask.id;
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    window.scrollTo(0, 0);
    (bodyRef.current?.querySelector<HTMLElement>("input:not([type=checkbox])") ?? headingRef.current)?.focus({ preventScroll: true });
  }, [screen]);
  // 이 화면에서 답을 고쳐야 하면 그 칸으로 간다.
  useEffect(() => {
    if (failure?.field || app.verifyFailure) bodyRef.current?.querySelector<HTMLElement>("input")?.focus({ preventScroll: true });
  }, [failure, app.verifyFailure]);

  function goNext() {
    const rest = asks.slice(index + 1).filter((item) => item.kind !== "code" || !app.verified);
    const next = fixing ? rest.find((item) => item.kind === "send" || (item.kind === "field" && (fixing.has(item.field.id) || answerProblem(item.field, values[item.field.id])))) : rest[0];
    const id = (next ?? rest[0]).id;
    if (id === SEND_ASK) setFixing(null);
    if (ask.kind === "code") trail.replace(id); else trail.forward(id);
  }
  function fix(id: string | null, again: ReadonlySet<string> = new Set()) {
    if (!id) return;
    setFixing(id === SEND_ASK ? null : again);
    trail.jump(id);
  }

  const sendsCode = ask.kind === "field" && ask.field.id === "phone" && asks[index + 1]?.kind === "code" && !app.verified && !app.codeSent;
  async function next() {
    if (busy) return;
    if (locked) { if (retryPending) fix(await app.submit()); return; }
    if (ask.kind === "field") {
      const problem = answerProblem(ask.field, values[ask.field.id]);
      if (problem) { app.refuse(ask.field.id, problem); return; }
      if (ask.field.id === "phone" && asks[index + 1]?.kind === "code" && !app.verified) {
        if (app.codeSent || await app.requestCode("phone")) trail.forward(CODE_ASK);
        return;
      }
      goNext();
      return;
    }
    if (ask.kind === "code") { if (await app.confirmCode(app.code)) goNext(); return; }
    if (outdated) { const found = await app.refreshForm(); if (found) fix(found.first, found.again); return; }
    fix(await app.submit());
  }
  function onSubmit(event: FormEvent) { event.preventDefault(); void next(); }
  function pick(value: string | boolean) {
    if (busy || locked || ask.kind !== "field") return;
    app.setValue(ask.field.id, value);
    goNext();
  }
  async function enterCode(typed: string) {
    const digits = typed.replace(/\D/g, "").slice(0, 6);
    app.setCode(digits);
    // Six digits are checked on their own; a failure leaves the digits in place.
    if (digits.length === 6 && await app.confirmCode(digits)) goNext();
  }

  // The rejection itself ("이미 등록된 연락처") is said once, by the field.
  // This is only the way on: open the ticket this browser already holds, or look for it.
  const duplicateRecovery = app.alreadyRegistered ? (
    <div className={styles.links} role="status">
      <ProductLink className="button button-secondary" href={`${base}/ticket`} prefetch={false}>내 티켓 열기</ProductLink>
      {recoveryBlocked ? <p className={styles.note}>{organizerContactLine(recoveryContact)}</p>
        : <ProductLink className={styles.quiet} href={`${base}/ticket/recover`}>다른 기기라면 연락처 인증으로 찾기</ProductLink>}
    </div>
  ) : null;

  const waiting: BottomActionButton | null = submitting ? { label: retryPending ? "신청 결과 확인 중입니다" : "신청 중입니다", type: "submit", disabled: true }
    : verifying ? { label: verifying === "request" ? "보내는 중입니다" : "확인 중입니다", type: "submit", disabled: true } : null;
  let action: BottomActionButton | null = null;
  let content: ReactNode;

  if (signupSuperseded) {
    action = recoveryBlocked ? { label: "행사 안내로", href: base } : { label: "내 티켓 찾기", href: `${base}/ticket/recover` };
    content = <AskHead headingRef={headingRef} sub={<><p>신청이 처리된 뒤 참가 정보가 바뀌었습니다.</p>{recoveryBlocked ? <p>{organizerContactLine(recoveryContact)}</p> : null}</>}>이전 신청 정보를 확인해 주세요</AskHead>;
  } else if (retryPending) {
    action = waiting ?? { label: "신청 결과 다시 확인", type: "submit" };
    content = (
      <>
        <AskHead headingRef={headingRef} sub={<p>이미 신청되었을 수 있습니다. 아래 버튼을 누르면 같은 신청을 다시 확인합니다. 두 번 신청되지 않습니다.</p>}>신청 결과를 확인하지 못했습니다</AskHead>
        <div className={styles.answer}>
          <p className={styles.note}>확인하기 전에는 이 페이지를 새로고침하거나 닫지 마세요. 계속 확인되지 않으면 {organizerContactLine(recoveryContact)}</p>
          <ProductLink className={styles.quiet} href={base} target="_blank" rel="noopener noreferrer">행사 안내 (새 탭)</ProductLink>
        </div>
      </>
    );
  } else if (ask.kind === "field") {
    const { field } = ask;
    const phone = field.id === "phone";
    const label = nextLabel(field, values[field.id], sendsCode);
    action = waiting ?? (label ? { label, type: "submit" } : null);
    content = (
      <FieldAsk field={field} value={values[field.id]} busy={busy} headingRef={headingRef}
        error={failure?.field === field.id ? failure.message : phone ? verifyProblem("phone") : ""}
        sub={trail.depth === 0
          // The product takes no payment: the organizer confirms a fee, so the guest is sent to them.
          ? `${outcomeWords(form)}${form.paymentPending ? ` 참가비는 주최 측에서 확인합니다. ${organizerContactLine(recoveryContact)}` : ""}`
          : phone && sendsCode ? "이 번호로 인증번호를 보냅니다." : undefined}
        onValue={(value) => app.setValue(field.id, value)} onPick={pick}>
        {phone ? duplicateRecovery : null}
        {/* 새로 고침 뒤에 다시 요청하면 잠시 기다리라는 답이 온다. 문자는 이미 와 있으니 바로 적게 한다. */}
        {phone && sendsCode && verifyProblem("phone") ? (
          <button type="button" className={styles.quiet} disabled={busy} onClick={() => { app.haveCode(); trail.forward(CODE_ASK); }}>이미 받은 인증번호 적기</button>
        ) : null}
      </FieldAsk>
    );
  } else if (ask.kind === "code") {
    const number = phoneWords(typeof values.phone === "string" ? values.phone : "");
    action = waiting ?? { label: "확인", type: "submit" };
    content = <CodeAsk number={number} uncertain={app.requestUncertain} value={app.code} error={verifyProblem("code")} busy={busy} contact={recoveryContact} headingRef={headingRef}
      onValue={(typed) => void enterCode(typed)} onAgain={() => void app.requestCode("code")} />;
  } else {
    action = waiting ?? (app.blocked ? { label: "행사 안내로", href: base }
      : outdated ? { label: "최신 신청 양식 불러오기", type: "submit" }
      : { label: waitlist ? "대기 신청하기" : "신청하기", type: "submit" });
    const problem = app.blocked ? <AttendeeStateMessage kind="error" title="지금은 연락처 인증을 할 수 없어 신청을 마칠 수 없습니다.">{organizerContactLine(recoveryContact)}</AttendeeStateMessage>
      : outdated ? (
        <div id="signup-form-changed" className={styles.answer} role="alert">
          <p className={styles.error}>{failure?.message}</p>
          <p className={styles.note}>적은 내용은 그대로 있습니다. 불러온 뒤 다시 동의해 주세요.</p>
          {app.formRefreshRequested ? <p className={styles.note} role="status">최신 내용을 확인하고 있습니다. 연결이 늦으면 다시 눌러 주세요.</p> : null}
          {app.formRefreshError ? <p className={styles.error}>{app.formRefreshError}</p> : null}
        </div>
      ) : failure && failure.field !== "consent" ? <p className={styles.error} role="alert">{failure.message}</p> : null;
    content = (
      <SendAsk consentText={consentText} consentVersion={consentVersion} contact={recoveryContact} applyAs={applyAsWords(values)} agreed={app.consent} busy={busy} headingRef={headingRef}
        error={failure?.field === "consent" ? failure.message : ""} onAgree={app.setConsent}>{problem}</SendAsk>
    );
  }

  return (
    <form className={styles.apply} onSubmit={onSubmit} noValidate data-ask={screen}>
      <AskTop place={locked ? undefined : { now: index + 1, all: asks.length }}
        back={locked ? undefined : (props) => trail.depth > 0
          ? <button type="button" {...props} aria-label="이전 질문" disabled={busy} onClick={trail.back} />
          : <Link {...props} aria-label="행사 안내로" href={base} />} />
      <div className={styles.body} key={screen} ref={bodyRef} data-moved={trail.depth > 0 || undefined}>
        {trail.depth === 0 && !locked ? (
          <>
            <div className={styles.event}><strong>{eventName}</strong>{facts}</div>
            {ticketChoice}
          </>
        ) : null}
        {app.formUpdated && !failure && !locked ? <AttendeeStateMessage kind="info" icon="refresh" title="최신 신청 양식을 불러왔습니다.">{ask.kind !== "send" ? "새로 생기거나 바뀐 항목에 답해 주세요." : consentText ? "동의 안내를 다시 읽고 동의해 주세요." : "적은 내용을 확인해 주세요."}</AttendeeStateMessage> : null}
        {content}
      </div>
      {/* The one strong action, fixed to the bottom of the phone column and kept above the keyboard. */}
      {action ? <BottomAction label="신청 진행" primary={action} /> : null}
    </form>
  );
}
