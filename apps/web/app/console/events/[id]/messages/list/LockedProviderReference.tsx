"use client";

import { useState } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import styles from "./sent-history.module.css";

// 결과를 알려 주지 않는 발송 연결에서, 끝났는지 모르는 보내기를 업체에 물어볼 때 쓰는 번호. 이 번호가 있다고 업체가 받았다는 뜻은 아니고, 다시 보내도 된다는 뜻도 아니다.
export default function LockedProviderReference({ name, phone, reference }: { name: string; phone: string; reference: string | null }) {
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
  const who = `${name} ${phone || "연락처 확인 불가"}`;
  return (
    <details className={styles.reference}>
      <summary data-disclosure-indicator="">업체에 물어볼 때 쓸 번호</summary>
      {reference ? (
        <>
          <p>보낼 때의 연락처: {phone || "확인할 수 없음"}</p>
          <textarea aria-label={`${who} 업체에 물어볼 번호`} readOnly rows={2} value={reference} onFocus={(event) => event.currentTarget.select()} />
          <ProductButton type="button" variant="secondary" aria-label={`${who} 번호 복사`} onClick={() => void copyReference()}>번호 복사</ProductButton>
          <p role="status">{copied === "success" ? "번호를 복사했습니다." : copied === "failed" ? "복사하지 못했습니다. 위 번호를 직접 골라 복사해 주세요." : ""}</p>
          <p>업체가 받았다는 증거는 아닙니다. 업체 화면에서 이 번호로 찾아 확인해 주세요.</p>
        </>
      ) : <p>이 보내기의 번호가 남아 있지 않습니다. 서버 관리자에게 물어봐 주세요.</p>}
    </details>
  );
}
