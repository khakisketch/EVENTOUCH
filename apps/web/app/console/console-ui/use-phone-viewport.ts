"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 768px)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/**
 * True on phones (the shell's 768px line). A screen whose header buttons do not fit one phone line uses it to move
 * its secondary buttons into one 「더 보기」 menu: the phone header's buttons row is exactly one line (V3.3, one y for
 * the tabs under it), so a header never wraps its buttons.
 */
export default function usePhoneViewport(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
}
