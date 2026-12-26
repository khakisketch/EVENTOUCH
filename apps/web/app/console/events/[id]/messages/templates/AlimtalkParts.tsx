"use client";

// 알림톡 말풍선(노란 머리글 + 본문 + 버튼)과 버튼 입력 칸. 템플릿 팝업과 보내기 화면의 미리보기가 같은 모양을 쓴다.
import { eulParticle } from "../../../../../../lib/korean-particle.cjs";
import type { ReactNode } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import { PlusIcon } from "../../../../console-ui/ConsoleIcons";
import { ALIMTALK_BUTTON_LIMIT, ALIMTALK_BUTTON_TARGETS, type TemplateButton } from "../shared/message-model";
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

type FieldProps = {
  buttons: readonly TemplateButton[];
  readOnly: boolean;
  error: string | null;
  onChange: (next: TemplateButton[]) => void;
};

export function AlimtalkButtonsField({ buttons, readOnly, error, onChange }: FieldProps) {
  const set = (at: number, patch: Partial<TemplateButton>) => onChange(buttons.map((button, index) => index === at ? { ...button, ...patch } : button));
  return (
    <div className={look.alimFields} role="group" aria-labelledby="template-buttons-label" aria-describedby={error ? "template-buttons-error" : undefined}>
      <span className={look.alimFieldsLabel} id="template-buttons-label">버튼 (선택)</span>
      {buttons.map((button, index) => (
        <div key={index} className={look.alimFieldRow}>
          <input id={`template-button-${index}`} aria-label={`버튼 ${index + 1} 이름`} maxLength={14} required readOnly={readOnly} placeholder="예: 입장 QR코드"
            value={button.name} onChange={(event) => set(index, { name: event.target.value })} />
          <select aria-label={`버튼 ${index + 1}${eulParticle(String(index + 1))} 누르면 열리는 화면`} disabled={readOnly} value={button.target}
            onChange={(event) => set(index, { target: event.target.value as TemplateButton["target"] })}>
            {ALIMTALK_BUTTON_TARGETS.map((target) => <option key={target.value} value={target.value}>{target.label}</option>)}
          </select>
          {readOnly ? null : <ProductButton type="button" variant="ghost" aria-label={`버튼 ${index + 1} 빼기`} onClick={() => onChange(buttons.filter((_, at) => at !== index))}>빼기</ProductButton>}
          {button.target === "URL" ? <input className={look.alimFieldUrl} aria-label={`버튼 ${index + 1} 주소`} type="url" maxLength={500} required readOnly={readOnly} placeholder="https://"
            value={button.url ?? ""} onChange={(event) => set(index, { url: event.target.value })} /> : null}
        </div>
      ))}
      {!readOnly && buttons.length < ALIMTALK_BUTTON_LIMIT ? <ProductButton type="button" variant="ghost" className={look.alimFieldAdd} icon={<PlusIcon />}
        onClick={() => onChange([...buttons, { name: "", target: "TICKET" }])}>버튼 추가</ProductButton> : null}
      {error ? <p className={look.alimFieldsError} id="template-buttons-error" role="alert">{error}</p> : null}
    </div>
  );
}
