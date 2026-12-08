import Link from "next/link";
import type { ReactNode } from "react";
import styles from "../../auth-entry.module.css";
import ProductLink from "../../ui/ProductLink";

export function InviteFrame({ children }: { children: ReactNode }) {
  return (
    <main id="main-content" tabIndex={-1} className={`site-page auth-page invite-page ${styles.entry}`}>
      <header className="auth-brand">
        <p className="auth-promise">모집부터 결과까지, 행사 운영을 한곳에서.</p>
        <Link className="wordmark" href="/">EVENTOUCH<span aria-hidden="true">팀 초대 수락</span></Link>
      </header>
      {children}
    </main>
  );
}

// A link cut short by a mail app, or one the server does not know: say what likely happened and what to do,
// instead of the product-wide "page not found". Rendered by the segment's not-found boundary, so the response
// keeps its 404 status.
export function InviteMissing() {
  return (
    <InviteFrame>
      <section className="auth-card invite-card" aria-label="팀 초대 수락">
        <h1>초대 링크를 확인할 수 없습니다</h1>
        <p>메일의 링크를 끝까지 다시 열거나 운영자에게 새 초대를 요청하세요.</p>
        <p>
          <ProductLink variant="primary" href="/login">로그인으로</ProductLink>
        </p>
      </section>
    </InviteFrame>
  );
}
