"use client";

import type { ReactNode } from "react";
import { splitAsk } from "./split-ask";
import StepDialog from "./StepDialog";

// 실행하기 전에 한 번 묻는 창(owner 2026-12-22: 모든 실행은 먼저 묻는다). 예·아니요를 묻는 창은 「하나씩 묻기」의
// 작은 창 하나뿐이라 어느 화면에서 물어도 모양이 같다(owner 2026-12-28). 브라우저 기본 확인 창은 쓰지 않는다.
type ConsoleConfirmProps = {
  /** 묻는 말. 없으면 summary에서 물음표로 끝나는 문장이 묻는 말이 된다. */
  question?: string;
  /** 알아 둘 것. 「지울까요? 되돌릴 수 없습니다.」처럼 묻는 말까지 한 줄로 적어도 된다. */
  summary: ReactNode;
  /** 실행하기 전에 함께 정할 것 하나(예: 「행사장 화면에도 표시」). */
  detail?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** 같은 일을 다르게 하는 길. 두 단추 아래에 글자로 놓인다. */
  other?: { label: string; onPress: () => void };
  busy?: boolean;
  /** 실행하지 못한 까닭. 창을 연 채 다시 누를 수 있을 때만 준다. */
  error?: string | null;
  /** 되돌리기 어려운 일은 붉은 단추다. */
  tone?: "default" | "danger";
  onConfirm: () => void;
  onCancel: () => void;
};

export default function ConsoleConfirm({
  question, summary, detail, confirmLabel, cancelLabel = "취소", other, busy = false, error, tone = "default", onConfirm, onCancel,
}: ConsoleConfirmProps) {
  const split = question === undefined && typeof summary === "string" ? splitAsk(summary) : { question: "", rest: summary };
  return (
    <StepDialog
      stepKey="confirm"
      small
      alert
      form={false}
      question={question ?? (split.question || confirmLabel)}
      sub={split.rest || undefined}
      busy={busy}
      error={error ?? undefined}
      onClose={onCancel}
      secondary={{ label: cancelLabel, onPress: onCancel }}
      primary={{ label: confirmLabel, danger: tone === "danger", onPress: onConfirm }}
      link={other}
    >
      {detail || undefined}
    </StepDialog>
  );
}
