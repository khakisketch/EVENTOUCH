"use client";

import ValidatedForm from "../../ui/ValidatedForm";


import { useCallback, useEffect, useRef, useState } from "react";
import ProductLink from "../../ui/ProductLink";
import ProductButton from "../../ui/ProductButton";
import { useUnsavedNavigationGuard } from "../../../lib/use-unsaved-navigation-guard";
import { useTransitionFocus } from "../../../lib/use-transition-focus";

// The holder's own mailbox proof ("이메일+수동 예외"의 자동 복구 절반).
//
// A signed-in holder requests a link to their OWN stored address (the server
// re-checks the current password first and never redirects mail elsewhere),
// then confirms the mailed token here while still signed in as the same
// account. Only then may the address receive future recovery mail. Invitation
// acceptance never counts: invitation links are bearer-delivered without
// mailbox proof, so every account starts unverified.
//
// Honest states, never a dead end without a reason: delivery-off shows the
// 503 EMAIL_NOT_CONFIGURED as a disabled panel (not a spinner, not a fake
// send); locked holders with no proven channel read the manual-process
// limitation instead of a promise. No storage, no org headers — this is
// global identity traffic on the holder's own account.
type Status =
  | { kind: "checking" }
  | { kind: "signin" }
  | { kind: "failed"; message: string }
  | {
      kind: "ready";
      verified: boolean;
      verifiedAt: string | null;
      emailMasked: string;
      deliveryConnected: boolean;
      deliveryMock: boolean;
    };

export default function EmailVerification() {
  const [status, setStatus] = useState<Status>({ kind: "checking" });
  const [currentPassword, setCurrentPassword] = useState("");
  const [mailed, setMailed] = useState(false);
  const [confirmToken, setConfirmToken] = useState("");
  const [hasConfirmLink, setHasConfirmLink] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [requestUncertain, setRequestUncertain] = useState(false);
  const [confirmUncertain, setConfirmUncertain] = useState(false);
  const gateRef = useRef(false);
  const failureRef = useRef<HTMLParagraphElement>(null);
  const tokenDraftRef = useRef({ token: "", working: false });

  useUnsavedNavigationGuard(
    !(status.kind === "ready" && status.verified) && Boolean(currentPassword || confirmToken || working),
    "입력한 정보와 인증 링크는 이 화면에만 보관됩니다."
  );

  useEffect(() => {
    if (failure) failureRef.current?.focus();
  }, [failure]);

  useEffect(() => {
    tokenDraftRef.current = { token: confirmToken, working };
  }, [confirmToken, working]);

  const refresh = useCallback(async (): Promise<boolean | null> => {
    setStatus({ kind: "checking" });
    setFailure(null);
    try {
      const me = await fetch("/api/auth/me", { cache: "no-store" });
      if (me.status === 401) {
        setStatus({ kind: "signin" });
        return null;
      }
      // Only a definitive auth denial signs out: a 500, gateway failure, or
      // any other transport problem is a retryable failure, never proof that
      // a healthy session is unauthenticated.
      if (!me.ok) {
        setStatus({ kind: "failed", message: "인증 상태를 확인하지 못했습니다. 연결을 확인하고 다시 시도하세요." });
        return null;
      }
      const res = await fetch("/api/auth/email/status", { cache: "no-store" });
      if (res.status === 401) {
        setStatus({ kind: "signin" });
        return null;
      }
      const data = (await res.json().catch(() => null)) as {
        verified?: unknown;
        verifiedAt?: unknown;
        emailMasked?: unknown;
        delivery?: { connected?: unknown; mode?: unknown };
      } | null;
      if (!res.ok || !data || typeof data.verified !== "boolean" ||
          (data.verified && (typeof data.verifiedAt !== "string" || !Number.isFinite(Date.parse(data.verifiedAt)))) ||
          typeof data.emailMasked !== "string" || typeof data.delivery?.connected !== "boolean") {
        // Transport/server failure is a retryable failure, not a signed-out
        // session: never present a healthy session as unauthenticated.
        setStatus({ kind: "failed", message: "인증 상태를 확인하지 못했습니다. 연결을 확인하고 다시 시도하세요." });
        return null;
      }
      setStatus({
        kind: "ready",
        verified: data.verified === true,
        verifiedAt: typeof data.verifiedAt === "string" ? data.verifiedAt : null,
        emailMasked: typeof data.emailMasked === "string" ? data.emailMasked : "",
        deliveryConnected: data.delivery?.connected === true,
        deliveryMock: data.delivery?.mode === "mock",
      });
      if (data.verified) {
        setCurrentPassword("");
        setConfirmToken("");
        setHasConfirmLink(false);
        setConfirmUncertain(false);
        setRequestUncertain(false);
      }
      return data.verified;
    } catch {
      setStatus({ kind: "failed", message: "연결하지 못했습니다. 다시 시도하세요." });
      return null;
    }
  }, []);

  async function checkCurrentVerification() {
    const verified = await refresh();
    if (verified === false) {
      setFailure("현재 인증되지 않았습니다. 요청이 계속 처리 중일 수 있으니 잠시 후 다시 확인하거나 인증을 다시 시도하세요.");
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A mailed link lands here with a fragment bearer (#t=): move it into tab
  // memory and strip the fragment at once. Fragments never leave the client,
  // so the server, proxy logs, and Referer never see the token. A hashchange
  // listener covers same-tab mailed-link clicks, which do not remount the
  // page. Signed-out visitors are asked to sign in and reopen the original
  // link from their mailbox; the fragment is stripped from this tab too.
  useEffect(() => {
    const read = () => {
      const match = /^#t=([A-Za-z0-9_-]{32,128})$/.exec(window.location.hash);
      if (!match) {
        if (window.location.hash) {
          window.history.replaceState(null, "", "/account/email");
        }
        return;
      }
      const previous = tokenDraftRef.current;
      if (previous.working) {
        window.history.replaceState(null, "", "/account/email");
        setFailure("요청을 처리하고 있습니다. 결과를 확인한 뒤 새 링크를 다시 여세요.");
        return;
      }
      if (previous.token === match[1]) {
        window.history.replaceState(null, "", "/account/email");
        return;
      }
      if (previous.token && !window.confirm("새 인증 링크를 열면 입력한 토큰이 바뀝니다. 계속할까요?")) {
        window.history.replaceState(null, "", "/account/email");
        return;
      }
      setConfirmToken(match[1]);
      setHasConfirmLink(true);
      window.history.replaceState(null, "", "/account/email");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  async function onRequest(event: React.FormEvent) {
    event.preventDefault();
    if (gateRef.current || working) return;
    gateRef.current = true;
    setWorking(true);
    setFailure(null);
    setOutcome(null);
    try {
      const res = await fetch("/api/auth/email/verify/request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: unknown; already?: unknown; expiresAt?: unknown; error?: unknown; code?: unknown } | null;
      if (!res.ok) {
        if (requestUncertain || res.status >= 500 || res.status === 408 || res.status === 425) {
          setRequestUncertain(true);
          setFailure("인증 메일 요청 결과를 확인하지 못했습니다. 메일이 도착했을 수 있으니 받은 편지함을 확인하세요.");
          return;
        }
        // Server wording is never rendered: the status decides a fixed, actionable message.
        setFailure(
          res.status === 401
            ? "현재 비밀번호를 확인하세요. 계속 안 되면 다시 로그인한 뒤 시도하세요."
            : res.status === 429
              ? "요청이 많습니다. 잠시 후 다시 시도하세요."
              : res.status === 503
                ? "지금은 인증 메일을 보낼 수 없습니다. 잠시 후 다시 시도하세요."
                : "인증 메일을 보내지 못했습니다. 입력을 확인한 뒤 다시 시도하세요."
        );
        return;
      }
      if (data?.ok !== true || (data.already !== true &&
          (typeof data.expiresAt !== "string" || !Number.isFinite(Date.parse(data.expiresAt))))) {
        setRequestUncertain(true);
        setFailure("인증 메일 요청 결과를 확인하지 못했습니다. 메일이 도착했을 수 있으니 받은 편지함을 확인하세요.");
        return;
      }
      setRequestUncertain(false);
      setCurrentPassword("");
      if (data.already === true) {
        setOutcome("이미 인증된 이메일입니다.");
        await refresh();
        return;
      }
      setMailed(true);
      setOutcome(status.kind === "ready" && status.deliveryMock
        ? "모의 인증 요청을 기록했습니다. 실제 메일은 발송되지 않습니다."
        : "인증 메일을 보냈습니다. 메일의 링크는 60분 안에 이 로그인 상태에서 열어주세요.");
    } catch {
      setRequestUncertain(true);
      setFailure("인증 메일 요청 결과를 확인하지 못했습니다. 메일이 도착했을 수 있으니 받은 편지함을 확인하세요.");
    } finally {
      gateRef.current = false;
      setWorking(false);
    }
  }

  async function onConfirm(event: React.FormEvent) {
    event.preventDefault();
    if (gateRef.current || working || !confirmToken.trim()) return;
    gateRef.current = true;
    setWorking(true);
    setFailure(null);
    setOutcome(null);
    try {
      const res = await fetch("/api/auth/email/verify/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: confirmToken.trim() }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: unknown; verified?: unknown; error?: unknown } | null;
      if (!res.ok) {
        if (confirmUncertain || res.status >= 500 || res.status === 408 || res.status === 425) {
          setConfirmUncertain(true);
          setFailure("이메일 인증 결과를 확인하지 못했습니다. 링크가 이미 사용되었을 수 있으니 인증 상태를 확인하세요.");
          return;
        }
        setFailure(
          res.status === 401
            ? "로그인이 끝났습니다. 다시 로그인한 뒤 메일의 링크를 다시 여세요."
            : res.status === 409
              ? "이미 사용된 링크이거나 계정 이메일이 바뀌었습니다. 인증 메일을 다시 요청하세요."
              : res.status === 410
                ? "인증 링크가 만료되었습니다. 인증 메일을 다시 요청하세요."
                : res.status === 429
                  ? "요청이 많습니다. 잠시 후 다시 시도하세요."
                  : res.status === 503
                    ? "지금은 인증을 처리할 수 없습니다. 잠시 후 다시 시도하세요."
                    : "인증 링크를 확인하세요. 링크가 맞지 않거나 이미 지워졌습니다."
        );
        return;
      }
      if (data?.ok !== true || data.verified !== true) {
        setConfirmUncertain(true);
        setFailure("이메일 인증 결과를 확인하지 못했습니다. 링크가 이미 사용되었을 수 있으니 인증 상태를 확인하세요.");
        return;
      }
      setConfirmUncertain(false);
      setConfirmToken("");
      setHasConfirmLink(false);
      setMailed(false);
      setOutcome("이메일 인증을 마쳤습니다.");
      await refresh();
    } catch {
      setConfirmUncertain(true);
      setFailure("이메일 인증 결과를 확인하지 못했습니다. 링크가 이미 사용되었을 수 있으니 인증 상태를 확인하세요.");
    } finally {
      gateRef.current = false;
      setWorking(false);
    }
  }

  const showConfirm = mailed || hasConfirmLink || confirmToken !== "";
  const stage = status.kind === "checking" ? null
    : status.kind !== "ready" ? status.kind
    : status.verified ? "verified"
    : !status.deliveryConnected && !showConfirm ? "unavailable"
    : showConfirm ? "confirm" : "request";
  const stageRef = useTransitionFocus(stage);

  if (status.kind === "checking") {
    return <p className="loading-state" role="status">인증 상태를 확인하고 있습니다.</p>;
  }

  if (status.kind === "signin") {
    return (
      <div className="auth-form">
        {failure ? <p role="alert" ref={failureRef} tabIndex={-1}>{failure}</p> : null}
        <p className="auth-help" role="status" ref={stageRef} tabIndex={-1}>
          이메일 인증은 로그인한 본인만 할 수 있습니다. 먼저 로그인한 뒤 메일의
          링크를 다시 열어주세요.
        </p>
        <p className="auth-help">
          <ProductLink href="/login">로그인으로 이동</ProductLink>
        </p>
      </div>
    );
  }

  if (status.kind === "failed") {
    return (
      <div className="auth-form">
        <p role="alert" ref={stageRef} tabIndex={-1}>{status.message}</p>
        <p className="auth-help">
          로그인 상태는 그대로입니다. 네트워크 문제일 수 있으니 다시 확인하세요.
        </p>
        <ProductButton type="button" variant="primary" onClick={() => { void refresh(); }}>
          인증 상태 다시 확인
        </ProductButton>
      </div>
    );
  }

  if (status.verified) {
    return (
      <div className="auth-form">
        <p role="status" ref={stageRef} tabIndex={-1}>{outcome ? `${outcome} ` : ""}인증됨 · {status.emailMasked}</p>
        {status.verifiedAt ? (
          <p className="auth-help">인증 시각: {new Date(status.verifiedAt).toLocaleString("ko-KR")}</p>
        ) : null}
        <p className="auth-help">
          {!status.deliveryConnected
            ? "이 주소는 인증되었지만 이메일 발송이 설정되지 않아 지금은 복구 메일을 보낼 수 없습니다."
            : status.deliveryMock
              ? "지금은 복구 메일이 실제로 발송되지 않습니다."
              : "비밀번호를 잊으면 로그인 화면에서 이 주소로 복구 메일을 요청할 수 있습니다."}
        </p>
      </div>
    );
  }

  // Delivery is required to request a NEW mail, not to confirm one already
  // issued. Keep link mode even if the user edits the token field to empty
  // (showConfirm above).
  if (!status.deliveryConnected && !showConfirm) {
    return (
      <div className="auth-form">
        <p role="alert" ref={stageRef} tabIndex={-1}>
          현재 이메일 발송이 설정되지 않아 인증 메일을 보낼 수 없습니다. 관리자에게 문의하세요.
        </p>
        <p className="auth-help">
          사전에 인증하지 않은 채 잠긴 계정은 별도 본인확인 절차가 정해질 때까지
          조직 관리자에게 문의하세요.
        </p>
      </div>
    );
  }

  return (
    <>
      {outcome ? <p role="status">{outcome}</p> : null}
      {!showConfirm ? (
        <ValidatedForm className="auth-form" onSubmit={onRequest}>
          <p className="auth-help" role="status" ref={stageRef} tabIndex={-1}>
            {status.emailMasked} 주소가 본인의 것인지 확인합니다. 현재 비밀번호를
            입력하면 이 주소로만 인증 메일이 갑니다. 초대를 수락한 것만으로는
            인증되지 않습니다.
          </p>
          {/* Lets a password manager tie the password to its account; empty because only a masked address is known here. */}
          <input type="text" name="username" autoComplete="username" value="" readOnly tabIndex={-1} aria-hidden="true" className="sr-only" />
          <div className="form-field">
            <label htmlFor="verify-current-password">현재 비밀번호</label>
            <input
              id="verify-current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              readOnly={working}
              aria-describedby={failure ? "verify-request-error" : undefined}
              required
            />
          </div>
          {failure ? <p role="alert" id="verify-request-error" ref={failureRef} tabIndex={-1}>{failure}</p> : null}
          {requestUncertain ? (
            <>
              <ProductButton type="button" variant="primary" disabled={working} onClick={() => { setMailed(true); setFailure(null); }}>
                받은 인증 링크 사용
              </ProductButton>
              <p className="auth-help">다시 요청하면 인증 메일이 추가로 발송될 수 있습니다.</p>
            </>
          ) : null}
          {/* 요청 결과를 모를 때는 이미 도착했을 수 있는 메일의 링크를 쓰는 쪽이 주 행동이고, 다시 보내기는 보조다(메일이 추가로 나간다). */}
          <ProductButton type="submit" variant={requestUncertain ? "secondary" : "primary"} disabled={working}>
            {working ? "보내는 중입니다" : "인증 메일 보내기"}
          </ProductButton>
          {status.deliveryMock ? (
            <p className="auth-help" role="note">
              지금은 인증 메일이 실제로 발송되지 않습니다.
            </p>
          ) : null}
          <p className="auth-help">
            사전에 인증하지 않은 채 잠긴 계정은 별도 본인확인 절차가 정해질 때까지
            조직 관리자에게 문의하세요.
          </p>
        </ValidatedForm>
      ) : (
        <ValidatedForm className="auth-form" onSubmit={onConfirm}>
          <p className="auth-help" role="status" ref={stageRef} tabIndex={-1}>
            메일의 링크로 이 화면이 열렸다면 아래 버튼을 눌러 인증을 마치세요.
            토큰만 복사했다면 아래에 직접 입력해도 됩니다. 링크는 60분 동안
            한 번만 쓸 수 있습니다.
          </p>
          <div className="form-field">
            <label htmlFor="verify-token">인증 토큰</label>
            <input
              id="verify-token"
              type="text"
              autoComplete="off"
              inputMode="text"
              value={confirmToken}
              onChange={(event) => setConfirmToken(event.target.value)}
              readOnly={working}
              aria-describedby={failure ? "verify-confirm-error" : undefined}
              required
            />
          </div>
          {failure ? <p role="alert" id="verify-confirm-error" ref={failureRef} tabIndex={-1}>{failure}</p> : null}
          {confirmUncertain ? (
            <ProductButton type="button" variant="primary" disabled={working} onClick={() => { void checkCurrentVerification(); }}>
              인증 상태 확인
            </ProductButton>
          ) : null}
          <ProductButton type="submit" variant={confirmUncertain ? "secondary" : "primary"} disabled={working}>
            {working ? "확인 중입니다" : "이메일 인증하기"}
          </ProductButton>
          {status.deliveryConnected ? (
            <p className="auth-help">
              메일이 오지 않으면 스팸함을 확인한 뒤 잠시 후 다시 요청하세요.{" "}
              <ProductButton
                type="button"
                variant="ghost"
                className="auth-help-link"
                disabled={working}
                onClick={() => {
                  if (working || gateRef.current) return;
                  if (confirmToken && !window.confirm("입력한 인증 토큰을 지우고 새 메일을 요청할까요? 인증 상태는 먼저 확인할 수 있습니다.")) return;
                  setMailed(false);
                  setConfirmToken("");
                  setHasConfirmLink(false);
                  setConfirmUncertain(false);
                  setFailure(null);
                  setOutcome(null);
                }}
              >
                다시 보내기
              </ProductButton>
            </p>
          ) : (
            <p className="auth-help">현재 이메일 발송을 사용할 수 없어 새 메일을 요청할 수 없습니다.</p>
          )}
        </ValidatedForm>
      )}
    </>
  );
}
