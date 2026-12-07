"use client";

import { useEffect, useState } from "react";
import { useLinkStatus } from "next/link";

/** The one polite live region of the console shell (ConsoleShell draws it); a pending link writes into it, never into its own name. */
export const NAV_STATUS_ID = "console-nav-status";
const SHOW_AFTER_MS = 150;

/**
 * Pending cue for a console link (2026-12-08). The previous screen stays up while the next one is on its way (there is no
 * route-level fallback), so the link that was pressed says so: a thin bar on it (`.nav-link-pending` in globals.css) and one
 * quiet status sentence for assistive technology. Both appear only after SHOW_AFTER_MS, in script rather than in CSS, so a
 * fast move shows nothing even with reduced motion (which turns CSS delays off). The sentence goes to the shell's live region
 * instead of into the link, so the link's name never changes. Fixed size and absolutely placed: nothing shifts. Must sit
 * inside the `Link`. `edge` runs the bar the full width of a segment or row; the default insets it under a menu label.
 */
export default function NavLinkPending({ edge }: { edge?: boolean }) {
  const { pending } = useLinkStatus();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!pending) { setShown(false); return; }
    const timer = window.setTimeout(() => setShown(true), SHOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [pending]);
  useEffect(() => {
    if (!shown) return;
    const region = document.getElementById(NAV_STATUS_ID);
    if (region) region.textContent = "화면을 불러오는 중";
    return () => { if (region) region.textContent = ""; };
  }, [shown]);
  return <span className="nav-link-pending" data-edge={edge ? "true" : undefined} data-pending={shown ? "true" : undefined} aria-hidden="true" />;
}
