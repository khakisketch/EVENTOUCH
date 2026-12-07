"use client";

import { useEffect, useState, type RefObject } from "react";

export type ScrollEdge = "" | "start" | "end" | "both";

// Which edges of a horizontally scrolling row still have content beyond them: "end" (more to the right), "start"
// (more to the left), "both", or "" when the row does not overflow. Re-measured on scroll and whenever the row or
// one of its children changes size, so a row that fits shows nothing. Spread it on the scroller as
// `data-edge={edge || undefined}` with the global `scroll-edge-cue` class (fade) inside a `scroll-edge-frame` wrapper
// (chevron). Reading it never changes scrolling, touch or keyboard behaviour.
export function useScrollEdgeCue<T extends HTMLElement>(ref: RefObject<T | null>): ScrollEdge {
  const [edge, setEdge] = useState<ScrollEdge>("");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const overflowing = el.scrollWidth - el.clientWidth > 1;
      const start = overflowing && el.scrollLeft > 1;
      const end = overflowing && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      const next: ScrollEdge = start && end ? "both" : end ? "end" : start ? "start" : "";
      setEdge((current) => (current === next ? current : next));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => {
        el.removeEventListener("scroll", measure);
        window.removeEventListener("resize", measure);
      };
    }
    const resize = new ResizeObserver(measure);
    const watch = () => {
      resize.disconnect();
      resize.observe(el);
      for (const child of Array.from(el.children)) resize.observe(child);
    };
    watch();
    const mutation = new MutationObserver(() => { watch(); measure(); });
    mutation.observe(el, { childList: true });
    return () => {
      el.removeEventListener("scroll", measure);
      resize.disconnect();
      mutation.disconnect();
    };
  }, [ref]);
  return edge;
}
