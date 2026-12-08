import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import AccountBackLink from "../AccountBackLink";
import styles from "../../auth-entry.module.css";
import EmailVerification from "./EmailVerification";
import LoginHistory from "./LoginHistory";

export const metadata: Metadata = { title: "내 계정 이메일 인증 · EVENTOUCH" };

// The holder's own mailbox proof: signed-in only, global identity scope, no
// organization settings surface. The auth shell matches /login so keyboard,
// focus, and contrast behavior stay identical across entry points.
export default function AccountEmailPage() {
  return (
    <main id="main-content" tabIndex={-1} className={`site-page auth-page account-email-page ${styles.entry}`}>
      <header className="auth-brand">
        <p className="auth-promise">모집부터 결과까지, 행사 운영을 한곳에서.</p>
        <Link className="wordmark" href="/console">EVENTOUCH<span aria-hidden="true">내 계정 이메일 인증</span></Link>
      </header>
      <section className="auth-card" aria-label="내 계정 이메일 인증">
        <h1>내 계정 이메일 인증</h1>
        <Suspense fallback={<p className="loading-state" role="status">인증 상태를 확인하고 있습니다.</p>}>
          <EmailVerification />
        </Suspense>
        <section aria-labelledby="account-history-title">
          <h2 id="account-history-title" className="sr-only">최근 로그인 기록</h2>
          <LoginHistory />
        </section>
        <AccountBackLink />
      </section>
    </main>
  );
}
