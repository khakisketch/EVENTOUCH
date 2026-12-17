"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * The old addresses that picked a tab by a `#hash` (`/content#content-program`, `/messages#templates-heading` …) still open the
 * screen they always opened, and then move to the address that screen has now (v1.2, owner 2026-12-17). A fragment never reaches
 * the server, so the move happens here, once, on the client: the query string is kept, and a target that names its own fragment
 * keeps it (`/messages#auto-notify-heading` → `/messages/templates#auto-notify-heading`). Nothing is rendered.
 */
export default function LegacyHashRedirect({ targets }: { targets: Readonly<Record<string, string>> }) {
  const router = useRouter();
  useEffect(() => {
    const target = targets[window.location.hash];
    if (!target) return;
    router.replace(`${target}${target.includes("?") ? "" : window.location.search}`);
  }, [router, targets]);
  return null;
}
