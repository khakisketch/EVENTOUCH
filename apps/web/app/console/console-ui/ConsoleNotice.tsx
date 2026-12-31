/*
 * ConsoleNotice — the one notice shape of the console (2026-12-02, W18).
 * A status mark (icon, or a StatusPill passed as `lead`), one sentence, and at most one
 * text-style action at the right (a phone moves it under the sentence). No tinted
 * blue slab, no grey button. The mark is a shape per tone, so meaning never rests on
 * colour alone. Role and live-region behaviour belong to the caller: pass `role` to keep
 * what the old markup had (`roleOn="body"` puts it on the sentence alone), leave it out for a plain note. `detail` is an optional second
 * line (folded by `detailHidden`) for the quieter explanation behind a "자세히" action.
 */
import type { ReactNode } from "react";
import ProductButton from "../../ui/ProductButton";
import ProductLink from "../../ui/ProductLink";
import styles from "./console-notice.module.css";

export type ConsoleNoticeTone = "info" | "warning" | "success" | "danger";

type ActionBase = { label: string; id?: string; "aria-expanded"?: boolean; "aria-controls"?: string };
/** A link cannot be disabled: leave the action out when it does not apply. */
export type ConsoleNoticeAction = ActionBase & ({ onClick: () => void; disabled?: boolean; href?: never } | { href: string; onClick?: never; disabled?: never });

type ConsoleNoticeProps = {
  tone?: ConsoleNoticeTone;
  /** What the old markup had: "status", "alert" or "note". Omitted = no role. */
  role?: "status" | "alert" | "note";
  /** Where `role` sits. "notice" (default) is the whole box; "body" keeps the action and the mark out of the live region. */
  roleOn?: "notice" | "body";
  id?: string;
  className?: string;
  /** Replaces the tone icon, e.g. a StatusPill. */
  lead?: ReactNode;
  children: ReactNode;
  action?: ConsoleNoticeAction;
  detail?: ReactNode;
  detailId?: string;
  detailHidden?: boolean;
};

function ToneIcon({ tone }: { tone: ConsoleNoticeTone }) {
  return (
    <svg className={styles.icon} aria-hidden="true" focusable="false" viewBox="0 0 24 24" data-notice-icon={tone}>
      {tone === "info" ? <><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 7.6v.4" /></> : null}
      {tone === "warning" ? <><path d="M12 3.5 21.5 20h-19z" /><path d="M12 10v4.5" /><path d="M12 17.2v.3" /></> : null}
      {tone === "success" ? <><circle cx="12" cy="12" r="9" /><path d="m8 12.4 2.8 2.8L16.2 9.6" /></> : null}
      {tone === "danger" ? <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5" /><path d="M12 16.2v.3" /></> : null}
    </svg>
  );
}

export default function ConsoleNotice({
  tone = "info", role, roleOn = "notice", id, className, lead, children, action, detail, detailId, detailHidden,
}: ConsoleNoticeProps) {
  return (
    <div id={id} role={roleOn === "notice" ? role : undefined} className={[styles.notice, className].filter(Boolean).join(" ")} data-console-notice={tone}>
      <span className={styles.lead} data-lead={lead ? "custom" : "icon"}>{lead ?? <ToneIcon tone={tone} />}</span>
      <div className={styles.body} role={roleOn === "body" ? role : undefined}>{children}</div>
      {action ? (
        <div className={styles.action} data-brief={action.label.length <= 2 || undefined}>
          {action.href !== undefined
            ? <ProductLink variant="ghost" id={action.id} href={action.href} aria-expanded={action["aria-expanded"]} aria-controls={action["aria-controls"]}>{action.label}</ProductLink>
            : <ProductButton type="button" variant="ghost" id={action.id} disabled={action.disabled} aria-expanded={action["aria-expanded"]} aria-controls={action["aria-controls"]} onClick={action.onClick}>{action.label}</ProductButton>}
        </div>
      ) : null}
      {detail ? <div id={detailId} className={styles.detail} hidden={detailHidden}>{detail}</div> : null}
    </div>
  );
}
