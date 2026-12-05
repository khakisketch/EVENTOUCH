"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { watchScreenReturn } from "../../../lib/refresh-on-return";
import { withRequestDeadline } from "../../../lib/request-deadline";

// Server renders this tab has already shown. Seeing one again means the router
// brought back a kept copy.
const shownRenders = new Set<number>();

// The guide is rendered on the server, so a screen left open would keep showing
// the notices it was opened with. Draws nothing.
export default function GuideAutoRefresh({ slug, renderedAt }: { slug: string; renderedAt: number }) {
  const router = useRouter();
  useEffect(() => {
    const restored = shownRenders.has(renderedAt);
    shownRenders.add(renderedAt);
    return watchScreenReturn({
      restored,
      win: window,
      doc: document,
      canLoad: () => withRequestDeadline(async (signal) => {
        const response = await fetch(`/api/public/events/${encodeURIComponent(slug)}`, { cache: "no-store", signal });
        if (!response.ok) return false;
        const data = (await response.json()) as { event?: unknown };
        return Boolean(data.event);
      }),
      refresh: () => router.refresh(),
    });
  }, [router, slug, renderedAt]);
  return null;
}
