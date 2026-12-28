"use client";

import ConsoleConfirm from "./ConsoleConfirm";

/** 적던 창을 닫으려 할 때 묻는 말. unsure: 보낸 요청이 저장됐는지 아직 모른다. */
export default function LeaveConfirm({ unsure = false, onLeave, onStay }: { unsure?: boolean; onLeave: () => void; onStay: () => void }) {
  return (
    <ConsoleConfirm
      question={unsure ? "확인하지 않고 닫을까요?" : "저장하지 않고 닫을까요?"}
      summary={unsure ? "이미 저장됐을 수 있습니다. 닫은 뒤 화면의 「처리 결과 확인」에서 볼 수 있습니다." : "적은 내용은 저장되지 않습니다."}
      confirmLabel="닫기"
      cancelLabel="계속하기"
      onConfirm={onLeave}
      onCancel={onStay}
    />
  );
}
