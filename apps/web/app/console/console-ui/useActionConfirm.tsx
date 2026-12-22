"use client";

import { useState, type ReactNode } from "react";
import ConsoleConfirm from "./ConsoleConfirm";

export type ActionAsk = {
  summary: ReactNode;
  confirmLabel: string;
  title?: string;
  danger?: boolean;
  /** Called once, after the operator confirms. */
  run: () => void;
};

// Owner decision 2026-12-22: a button that carries something out asks first in a popup. `ask` opens it,
// `dialog` is rendered once by the caller, outside any collapsible container.
export function useActionConfirm(): { ask: (next: ActionAsk) => void; dialog: ReactNode } {
  const [pending, setPending] = useState<ActionAsk | null>(null);
  return {
    ask: setPending,
    dialog: pending ? (
      <ConsoleConfirm
        presentation="dialog"
        dialogTitle={pending.title ?? pending.confirmLabel}
        summary={pending.summary}
        confirmLabel={pending.confirmLabel}
        tone={pending.danger ? "danger" : "default"}
        onConfirm={() => { setPending(null); pending.run(); }}
        onCancel={() => setPending(null)}
      />
    ) : null,
  };
}
