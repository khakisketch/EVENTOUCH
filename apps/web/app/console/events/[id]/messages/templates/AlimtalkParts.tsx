"use client";

// 알림톡 말풍선(노란 머리글 + 본문 + 버튼). 템플릿 창과 보내기 화면의 미리보기가 같은 모양을 쓴다.
import type { ReactNode } from "react";
import type { TemplateButton } from "../shared/message-model";
import look from "../MessageScreens.module.css";

export function AlimtalkCard({ buttons, children }: { buttons: readonly TemplateButton[]; children: ReactNode }) {
  return (
    <div className={look.alimCard}>
      <div className={look.alimHead}>알림톡 도착</div>
      {children}
      {buttons.length ? <div className={look.alimButtons}>{buttons.map((button, index) => <span key={index}>{button.name.trim() || "버튼 이름"}</span>)}</div> : null}
    </div>
  );
}
