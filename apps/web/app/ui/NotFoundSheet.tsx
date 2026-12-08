import Link from "next/link";
import type { ReactNode } from "react";
import styles from "../auth-entry.module.css";
import sheet from "./not-found-sheet.module.css";

// The account frame (dark brand band over a white sheet, shared with /login and
// /invite) for an address the product does not serve, so a lost visitor still sees
// the product and one way forward. `home` links the wordmark; attendees who followed
// a text message get no product link, only the reason and what to do about it.
export default function NotFoundSheet({ label, title, children, home }: {
  label: string;
  title: string;
  children: ReactNode;
  home?: string;
}) {
  return (
    <main id="main-content" tabIndex={-1} className={`site-page auth-page not-found-page ${styles.entry}`}>
      <header className="auth-brand">
        <p className="auth-promise">모집부터 결과까지, 행사 운영을 한곳에서.</p>
        {home
          ? <Link className="wordmark" href={home}>EVENTOUCH<span aria-hidden="true">{label}</span></Link>
          : <span className="wordmark">EVENTOUCH<span aria-hidden="true">{label}</span></span>}
      </header>
      <section className={`auth-card ${sheet.sheet}`} aria-labelledby="not-found-title">
        <h1 id="not-found-title">{title}</h1>
        {children}
      </section>
    </main>
  );
}
