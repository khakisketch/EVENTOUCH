import { useState } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import styles from "../MessagingWorkspace.module.css";

// This is only a lookup aid. The reference is neither proof of provider
// acceptance nor authority to unlock or resend an unresolved submission.
function LockedProviderReference({ name, phone, reference }: { name: string; phone: string; reference: string | null }) {
  const [copied, setCopied] = useState<"" | "success" | "failed">("");
  async function copyReference() {
    if (!reference) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(reference);
      setCopied("success");
    } catch {
      setCopied("failed");
    }
  }
  return <details className={styles.providerReference}>
    <summary data-disclosure-indicator="">공급사 대조 정보</summary>
    <div>
      <p>발송 당시 연락처 · {phone || "확인할 수 없음"}</p>
      {reference ? <>
        <p>공급사 요청에 사용되는 대조 ID</p>
        <textarea aria-label={`${name} ${phone || "연락처 확인 불가"} 대조 ID`} readOnly rows={2} value={reference} onFocus={(event) => event.currentTarget.select()} />
        <ProductButton type="button" variant="secondary" aria-label={`${name} ${phone || "연락처 확인 불가"} 대조 ID 복사`} onClick={() => void copyReference()}>대조 ID 복사</ProductButton>
        <p role="status">{copied === "success" ? "대조 ID를 복사했습니다." : copied === "failed" ? "복사하지 못했습니다. 위 대조 ID를 직접 선택해 복사하세요." : ""}</p>
        <p>이 값은 요청에 사용되는 대조 ID이며, 전송이나 접수의 증거가 아닙니다. 발송 종료와 접수 여부를 각각 확인하세요.</p>
      </> : <p>이전 발송의 참조 정보를 확인할 수 없습니다. 운영 담당자에게 문의하세요.</p>}
    </div>
  </details>;
}

export default LockedProviderReference;
