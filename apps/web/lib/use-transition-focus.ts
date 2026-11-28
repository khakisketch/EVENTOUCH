"use client";
import { useEffect, useRef } from "react";

// A screen that swaps one block for another (request -> sent, form -> done)
// replaces the element that had focus. Give the leading message of each block
// `tabIndex={-1}` and this ref; focus moves there when `stage` changes after
// the first shown block. `null` (still loading) neither focuses nor resets.
export function useTransitionFocus<T extends HTMLElement = HTMLParagraphElement>(stage: string | null) {
  const ref = useRef<T>(null);
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (stage === null) return;
    if (previous.current !== null && previous.current !== stage) ref.current?.focus();
    previous.current = stage;
  }, [stage]);
  return ref;
}
