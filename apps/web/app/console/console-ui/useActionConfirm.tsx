"use client";

import { useState, type ReactNode } from "react";
import ConsoleConfirm from "./ConsoleConfirm";

export type ActionAsk = {
  /** 묻는 말. 없으면 summary에서 물음표로 끝나는 문장이 묻는 말이 된다. */
  question?: string;
  summary: ReactNode;
  confirmLabel: string;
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
        question={pending.question}
        summary={pending.summary}
        confirmLabel={pending.confirmLabel}
        tone={pending.danger ? "danger" : "default"}
        onConfirm={() => { setPending(null); pending.run(); }}
        onCancel={() => setPending(null)}
      />
    ) : null,
  };
}
