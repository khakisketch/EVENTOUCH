"use client";

import { useCallback, useSyncExternalStore } from "react";

const query = (maxWidth: number) => `(max-width: ${maxWidth}px)`;

/**
 * True on phones (the shell's 768px line). A screen whose header buttons do not fit one phone line uses it to move
 * its secondary buttons into one 「더 보기」 menu: the phone header's buttons row is exactly one line (V3.3, one y for
 * the tabs under it), so a header never wraps its buttons. A wide table passes its own line: on a tablet held upright
 * the side menu leaves it about 500px.
 */
export default function usePhoneViewport(maxWidth = 768): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const media = window.matchMedia(query(maxWidth));
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [maxWidth]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query(maxWidth)).matches, () => false);
}
