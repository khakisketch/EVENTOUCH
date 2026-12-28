"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { storeTicket } from "../../../../lib/attendee-ticket-storage";
import { rememberApplied } from "../../../../lib/attendee-ticket-identity";
import { randomCommandId } from "../../../../lib/command-id";
import { useUnsavedNavigationGuard } from "../../../../lib/use-unsaved-navigation-guard";
import { postAttendeeRequest } from "../attendee-request";
import { signupAvailability } from "../signup-availability";
import { askIdOf, asksOf, digitsOf, firstOpenAsk, type Answer, type Answers } from "./apply-model";
import { parseRegisterData } from "./register-data";
import type { PublishedField } from "./register-data";

// 참가 신청을 보내는 일: 인증번호, 신청, 답을 놓쳤을 때 같은 신청으로 다시 확인하기, 양식이 바뀌었을 때 다시 읽기.
// 한 화면에 무엇을 물을지는 RegisterForm이 정하고, 여기는 어느 질문으로 가야 하는지만 돌려준다.

export type ApplicationStart = {
  slug: string;
  // The desk whose poster led here (on-site signup).
  deskId?: string;
  fields: PublishedField[];
  // Without SMS, the original browser tab may be the only way back.
  recoveryBlocked?: boolean;
  recoveryContact?: string;
  consentText: string;
  consentVersion: number;
  formVersion: number;
  verificationRequired: boolean;
  // Approval-gated events issue the entry QR only after an operator
  // approves: the lead must promise a receipt, not an immediate ticket.
  approvalRequired?: boolean;
  // Capacity is reached and approval-gated signups still queue: the form says
  // so first and the outcome becomes "waiting list", not "ticket".
  waitlist?: boolean;
  // Paid-flow events (v1-excluded from payment UI, but the server still
  // lands these signups payment-pending): same receipt promise.
  paymentPending?: boolean;
};

export type Failure = { message: string; field?: string };

/** 인증이 막힌 까닭과 그것을 말할 화면(연락처를 적는 곳, 번호를 적는 곳). */
export type VerifyFailure = { at: "phone" | "code"; message: string };

const NOT_CONFIRMED = "인증 결과를 확인하지 못했습니다. 번호가 이미 사용됐을 수 있습니다. 다시 확인하거나 새 인증번호를 받으세요.";

export function useApplication(initial: ApplicationStart) {
  const { slug, recoveryBlocked = false, deskId } = initial;
  const [form, setForm] = useState(() => ({ fields: initial.fields, consentText: initial.consentText,
    consentVersion: initial.consentVersion, formVersion: initial.formVersion,
    verificationRequired: initial.verificationRequired, recoveryContact: initial.recoveryContact ?? "",
    approvalRequired: initial.approvalRequired === true, paymentPending: initial.paymentPending === true, waitlist: initial.waitlist === true }));
  const { fields, consentText, consentVersion, formVersion, verificationRequired } = form;
  const router = useRouter();
  // Keep the entire original request in memory, not in browser storage: its
  // id can replay a ticket and the body contains personal information.
  const attemptRef = useRef<{ body: Record<string, unknown> } | null>(null);
  const submitGateRef = useRef(false);
  const protectAttemptRef = useRef(false);
  const [values, setValues] = useState<Answers>({});
  const [consent, setConsentState] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [formUpdated, setFormUpdated] = useState(false);
  const [formRefreshRequested, setFormRefreshRequested] = useState(false);
  const [formRefreshError, setFormRefreshError] = useState("");
  const [formClosed, setFormClosed] = useState(false);
  const [formRefreshNeedsNewVersion, setFormRefreshNeedsNewVersion] = useState(true);
  const formRefreshRef = useRef<AbortController | null>(null);
  const currentFormRef = useRef({ formVersion, consentVersion });
  currentFormRef.current = { formVersion, consentVersion };
  // Registering twice is a common, recoverable situation: the attendee needs
  // the way back to their ticket, not only the rejection.
  const [alreadyRegistered, setAlreadyRegistered] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryPending, setRetryPending] = useState(false);
  const [signupSuperseded, setSignupSuperseded] = useState(false);
  // Phone-ownership proof for verified-only events. The grant is bound to
  // the exact digits shown; editing the number afterwards voids it.
  const [grant, setGrant] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [requestUncertain, setRequestUncertain] = useState(false);
  const [confirmationUncertain, setConfirmationUncertain] = useState(false);
  const [code, setCodeState] = useState("");
  const [verifyFailure, setVerifyFailure] = useState<VerifyFailure | null>(null);
  const [verifying, setVerifying] = useState<"" | "request" | "confirm">("");
  const verificationVersionRef = useRef(0);
  const verificationBusyRef = useRef(false);

  useEffect(() => {
    return () => { formRefreshRef.current?.abort(); formRefreshRef.current = null; };
  }, []);

  const hasInput = consent || code.trim() !== "" || Object.values(values).some((value) =>
    typeof value === "string" ? value.trim() !== "" : value === true
  );
  useUnsavedNavigationGuard((hasInput && !signupSuperseded) || retryPending || submitting || Boolean(verifying),
    retryPending || submitting
      ? "신청 결과를 확인 중입니다. 이동해도 서버 처리는 취소되지 않으며, 원래 입력을 다시 보낼 수 없을 수 있습니다."
      : "작성 중인 신청 내용이 있습니다. 이동하면 저장하지 않은 입력이 사라집니다.");
  useEffect(() => {
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      if (!protectAttemptRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, []);

  /** 다른 번호를 인증한 것이 되지 않게, 보낸 번호와 받은 증명을 함께 버린다. */
  function forgetVerification() {
    verificationVersionRef.current += 1;
    setGrant("");
    setCodeSent(false);
    setCodeState("");
    setRequestUncertain(false);
    setConfirmationUncertain(false);
  }

  function setValue(id: string, value: Answer) {
    if (submitting || retryPending || signupSuperseded) return;
    setValues((previous) => ({ ...previous, [id]: value }));
    setFailure((current) => current?.field === id ? null : current);
    if (id === "phone") {
      setAlreadyRegistered(false);
      setVerifyFailure(null);
      if (digitsOf(value) !== digitsOf(values.phone)) forgetVerification();
    }
  }
  const setConsent = (value: boolean) => {
    setConsentState(value);
    setFailure((current) => current?.field === "consent" ? null : current);
  };
  const setCode = (value: string) => { setCodeState(value); setVerifyFailure(null); };
  const refuse = (field: string, message: string) => setFailure({ field, message });

  /** 인증번호를 보냈거나 보냈을 수 있으면 true: 번호를 적는 질문으로 간다. */
  async function requestCode(at: VerifyFailure["at"]): Promise<boolean> {
    if (verifying || verificationBusyRef.current) return false;
    const phone = typeof values.phone === "string" ? values.phone : "";
    const version = verificationVersionRef.current;
    verificationBusyRef.current = true;
    setVerifying("request");
    setVerifyFailure(null);
    try {
      const { res, data } = await postAttendeeRequest<{ ok?: unknown; error?: unknown }>(
        `/api/public/events/${encodeURIComponent(slug)}/verification/request`, { phone, purpose: "ENROLL" }
      );
      if (version !== verificationVersionRef.current) return false;
      if (!res.ok) {
        if (res.status >= 500 || [408, 425].includes(res.status)) {
          setCodeSent(true); setRequestUncertain(true);
          return true;
        }
        setVerifyFailure({ at, message: requestUncertain
          ? `이전 요청의 발송 여부는 아직 확인되지 않았습니다. ${typeof data?.error === "string" ? data.error : "잠시 후 다시 시도하세요."}`
          : typeof data?.error === "string" ? data.error : "인증번호를 보내지 못했습니다." });
        return false;
      }
      setCodeSent(true);
      if (data?.ok !== true) { setRequestUncertain(true); return true; }
      setRequestUncertain(false);
      setConfirmationUncertain(false);
      setCodeState("");
      return true;
    } catch {
      if (version !== verificationVersionRef.current) return false;
      setCodeSent(true); setRequestUncertain(true);
      return true;
    } finally {
      verificationBusyRef.current = false;
      setVerifying("");
    }
  }

  /** 전에 받은 번호가 있다(새로 고침 뒤, 잠시 뒤에 다시 보내라는 답을 받았을 때). 보내지 않고 번호를 적으러 간다. */
  function haveCode() {
    setCodeSent(true); setRequestUncertain(true); setVerifyFailure(null);
  }

  async function confirmCode(enteredCode: string): Promise<boolean> {
    if (verifying || verificationBusyRef.current) return false;
    if (!/^\d{6}$/.test(enteredCode)) { setVerifyFailure({ at: "code", message: "문자로 받은 6자리 숫자를 모두 적어 주세요." }); return false; }
    const phone = typeof values.phone === "string" ? values.phone : "";
    const version = verificationVersionRef.current;
    verificationBusyRef.current = true;
    setVerifying("confirm");
    setVerifyFailure(null);
    try {
      const { res, data } = await postAttendeeRequest<{
        error?: unknown;
        grant?: unknown;
      }>(`/api/public/events/${encodeURIComponent(slug)}/verification/confirm`, { phone, code: enteredCode });
      if (version !== verificationVersionRef.current) return false;
      if (!res.ok || typeof data?.grant !== "string" || !data.grant) {
        if (confirmationUncertain || res.ok || res.status >= 500 || [408, 425, 429].includes(res.status)) {
          setConfirmationUncertain(true);
          setVerifyFailure({ at: "code", message: NOT_CONFIRMED });
          return false;
        }
        setVerifyFailure({ at: "code", message: typeof data?.error === "string" ? data.error : "인증번호를 확인하세요." });
        return false;
      }
      setGrant(data.grant);
      setConfirmationUncertain(false);
      return true;
    } catch {
      if (version === verificationVersionRef.current) {
        setConfirmationUncertain(true);
        setVerifyFailure({ at: "code", message: NOT_CONFIRMED });
      }
      return false;
    } finally {
      verificationBusyRef.current = false;
      setVerifying("");
    }
  }

  /** 최신 양식을 다시 읽는다. 맞는 답은 그대로 두고, 다시 봐야 하는 첫 질문을 돌려준다. */
  async function refreshForm(): Promise<string | null> {
    // Never replace the body of an unconfirmed signup. A later click may
    // cancel a slow refresh and try again without losing the current inputs.
    if (protectAttemptRef.current || retryPending || submitting) return null;
    formRefreshRef.current?.abort();
    const controller = new AbortController();
    formRefreshRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    const current = () => formRefreshRef.current === controller;
    setFormRefreshRequested(true);
    setFormRefreshError("");
    try {
      const response = await fetch(`/api/public/events/${encodeURIComponent(slug)}`, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("unavailable");
      const next = parseRegisterData(await response.json());
      if (!next) throw new Error("invalid");
      if (!current()) return null;
      const nextAvailability = signupAvailability({ stage: next.stage, registrationOpen: next.registrationOpen, full: next.full, approvalRequired: next.approvalRequired });
      if (nextAvailability.kind !== "open" || next.publishedVersion < 1) {
        setFormClosed(true);
        setFormRefreshError(`${nextAvailability.kind !== "open" ? nextAvailability.title : "지금은 신청 접수 기간이 아닙니다."} 적은 내용은 이 화면에 남아 있습니다.`);
        return null;
      }
      if (next.publishedVersion < formVersion || (formRefreshNeedsNewVersion && next.publishedVersion === formVersion)) {
        setFormRefreshError("최신 변경 사항을 아직 확인하지 못했습니다. 잠시 후 다시 시도하세요.");
        return null;
      }
      const nextFields = next.fields;
      const oldTypes = new Map(fields.map((field) => [field.id, field.type]));
      const nextValues: Answers = Object.fromEntries(nextFields.flatMap((field) => {
        const value = values[field.id];
        if (oldTypes.get(field.id) !== field.type || value === undefined ||
            (field.type === "select" && typeof value === "string" && value !== "" && !field.options.includes(value))) return [];
        return [[field.id, value]];
      }));
      setValues(nextValues);
      const keepsGrant = verificationRequired === next.verificationRequired && Boolean(grant);
      if (verificationRequired !== next.verificationRequired) { forgetVerification(); setVerifyFailure(null); }
      setForm({ fields: nextFields, consentText: next.consentText, consentVersion: next.consentVersion,
        formVersion: next.publishedVersion, verificationRequired: next.verificationRequired,
        recoveryContact: next.recoveryContact, approvalRequired: next.approvalRequired, paymentPending: next.paymentPending, waitlist: nextAvailability.waitlist });
      setConsentState(false);
      setFormClosed(false);
      setFailure(null);
      setFormUpdated(true);
      return firstOpenAsk(asksOf(nextFields, next.verificationRequired && !recoveryBlocked), nextValues, keepsGrant, new Set(oldTypes.keys()));
    } catch {
      if (current()) setFormRefreshError("최신 양식을 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도하세요.");
      return null;
    } finally {
      window.clearTimeout(timeout);
      if (current()) { formRefreshRef.current = null; setFormRefreshRequested(false); }
    }
  }

  /** 신청을 보낸다. 고쳐야 할 답이 있으면 그 질문을 돌려준다. */
  async function submit(): Promise<string | null> {
    if (submitGateRef.current || formClosed || (verificationRequired && recoveryBlocked)) return null;
    if (!retryPending && verificationRequired && !grant) {
      setVerifyFailure({ at: "phone", message: "연락처 인증을 먼저 완료하세요." });
      return askIdOf("phone");
    }
    if (!retryPending && consentText && !consent) {
      setFailure({ field: "consent", message: "동의해야 신청할 수 있습니다." });
      return null;
    }
    submitGateRef.current = true;
    setSubmitting(true);
    setFailure(null);
    setAlreadyRegistered(false);
    let navigating = false;
    try {
      if (!attemptRef.current) {
        const body: Record<string, unknown> = {};
        for (const field of fields) {
          const value = values[field.id];
          if (field.type === "checkbox") {
            body[field.id] = value === true;
          } else if (typeof value === "string" && value !== "") {
            body[field.id] = value;
          }
        }
        // The envelope goes in last so no answer can overwrite its keys.
        body.commandId = randomCommandId();
        body.formVersion = formVersion;
        body.consent = consentText ? consent : undefined;
        if (verificationRequired) body.verificationGrant = grant;
        if (deskId) body.deskId = deskId;
        attemptRef.current = { body };
      }
      protectAttemptRef.current = true;
      const { res, data } = await postAttendeeRequest<{
        error?: unknown;
        field?: unknown;
        code?: unknown;
        participant?: { ticket?: unknown } | null;
        arrival?: unknown;
      }>(`/api/events/${encodeURIComponent(slug)}/signup`, attemptRef.current.body);
      if (!res.ok) {
        if (data?.code === "SIGNUP_RESULT_SUPERSEDED") {
          attemptRef.current = null;
          protectAttemptRef.current = false;
          setRetryPending(false);
          setSignupSuperseded(true);
          return null;
        }
        // Receipt lookup precedes this specific server verdict. If the same
        // request had committed it would replay; this 409 proves the old
        // form request did not commit, even after an earlier lost response.
        if (res.status === 409 && data?.code === "SIGNUP_FORM_CHANGED") {
          const submittedVersion = attemptRef.current?.body.formVersion;
          attemptRef.current = null;
          protectAttemptRef.current = false;
          setRetryPending(false);
          // A refresh may already have arrived while the request was in
          // flight. Keep its inputs but require a fresh consent immediately.
          if (submittedVersion !== currentFormRef.current.formVersion) {
            setConsentState(false);
            setFailure(null);
            setFormUpdated(true);
            return null;
          }
          setFormUpdated(false);
          setFormRefreshRequested(false);
          setFormRefreshNeedsNewVersion(true);
          setFormRefreshError("");
          setFailure({ field: "formVersion", message: "신청 양식 또는 동의 안내가 변경되었습니다. 최신 내용을 확인해 주세요." });
          return null;
        }
        // A proxy timeout, 5xx, rate limit, or an error on a later retry does
        // not prove the original request failed. Keep the exact request.
        const rejected = res.status >= 400 && res.status < 500 && ![408, 425, 429].includes(res.status);
        if (retryPending || !rejected) {
          setRetryPending(true);
          return null;
        }
        attemptRef.current = null;
        protectAttemptRef.current = false;
        if (data?.code === "SIGNUP_VERIFICATION_REQUIRED") {
          forgetVerification();
          if (!verificationRequired) {
            setFormRefreshNeedsNewVersion(false);
            setFormRefreshError("");
            setFailure({ field: "formVersion", message: "참가 신청의 인증 조건이 바뀌었습니다. 최신 내용을 확인해 주세요." });
            return null;
          }
        }
        const message =
          typeof data?.error === "string" ? data.error : "신청을 저장하지 못했습니다";
        setAlreadyRegistered(/이미 등록|중복/.test(message));
        const errorField = typeof data?.field === "string" ? data.field : undefined;
        const asked = fields.some((field) => field.id === errorField);
        setFailure({ message, field: asked || (errorField === "consent" && consentText) ? errorField : undefined });
        return asked && errorField ? askIdOf(errorField) : null;
      }
      const ticket = data?.participant?.ticket;
      if (typeof ticket !== "string" || !ticket) {
        setRetryPending(true);
        return null;
      }
      // The bearer travels in memory and in this one navigation only. The
      // ticket page consumes it once and cleans the address right away.
      // `registered=1` rides the same navigation so the ticket screen can
      // read this arrival as a fresh completion receipt; it is cleaned
      // together with the bearer and never persists.
      protectAttemptRef.current = false;
      rememberApplied(slug);
      navigating = true;
      // Signed up at a desk poster: the signup was also the arrival, so show the desk pass.
      if (deskId && data?.arrival) {
        storeTicket(slug, ticket);
        router.push(`/event/${encodeURIComponent(slug)}/arrive?desk=${encodeURIComponent(deskId)}`);
        return null;
      }
      router.push(`/event/${encodeURIComponent(slug)}/ticket?ticket=${encodeURIComponent(ticket)}&registered=1`);
      return null;
    } catch {
      if (attemptRef.current) {
        protectAttemptRef.current = true;
        setRetryPending(true);
      }
      else setFailure({ message: "신청을 시작하지 못했습니다. 브라우저를 확인한 뒤 다시 시도하세요." });
      return null;
    } finally {
      if (!navigating) {
        submitGateRef.current = false;
        setSubmitting(false);
      }
    }
  }

  return {
    form, values, consent, code, failure, verifyFailure, alreadyRegistered, formClosed, formUpdated, formRefreshRequested, formRefreshError,
    retryPending, signupSuperseded, submitting, verifying, verified: Boolean(grant), codeSent, requestUncertain,
    /** 신청을 받을 수 없는 상태: 인증이 꼭 필요한데 문자를 보낼 수 없다. */
    blocked: verificationRequired && recoveryBlocked,
    setValue, setConsent, setCode, refuse, requestCode, haveCode, confirmCode, refreshForm, submit,
  };
}

export type Application = ReturnType<typeof useApplication>;
