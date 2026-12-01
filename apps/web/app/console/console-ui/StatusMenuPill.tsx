/*
 * StatusMenuPill — the look of every pill that opens a menu (stage, intake, publish state), drawn once
 * (reopened 2026-12-02, owner: 상태 알약 통일). A StatusPill with the chevron INSIDE its right end; the caller's
 * button around it is the one 44px target. Tone and label come from the caller, the shape and the spacing from here.
 * Hook-free.
 */
import type { ReactNode } from "react";
import StatusPill, { type StatusPillTone } from "./StatusPill";
import styles from "./status-menu-pill.module.css";

export default function StatusMenuPill({ tone, dot, open, children }: {
  tone: StatusPillTone;
  dot?: boolean;
  /** The menu is open: the chevron turns up. */
  open: boolean;
  children: ReactNode;
}) {
  return (
    <StatusPill tone={tone} dot={dot}>
      {children}
      <span aria-hidden="true" className={styles.chevron} data-open={open ? "true" : undefined} />
    </StatusPill>
  );
}
