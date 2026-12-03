"use strict";

// Synthetic print-label mock for the arrival transition tests only. It never calls
// window.print: the outcome comes from globalThis.__nametagOutcome ("sent" by default,
// "throw" to simulate a dialog crash). A throw settles as onAutoSettled(false), and the
// settle is deferred one frame like the real label (which measures layout first), so the
// mounted job is observable before the report unmounts it.
import { useEffect } from "react";

export default function NameTagPrintMock({ onAutoSettled }: { onAutoSettled?: (sent: boolean) => void }) {
  useEffect(() => {
    if (!onAutoSettled) return;
    const outcome = (globalThis as unknown as { __nametagOutcome?: string }).__nametagOutcome ?? "sent";
    const frame = requestAnimationFrame(() => {
      if (outcome === "throw") {
        try {
          throw new Error("dialog crashed");
        } catch {
          onAutoSettled(false);
        }
        return;
      }
      onAutoSettled(outcome === "sent");
    });
    return () => cancelAnimationFrame(frame);
  }, [onAutoSettled]);
  return <div data-nametag="mock" />;
}
