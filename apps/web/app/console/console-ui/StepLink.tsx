"use client";

// 링크와 QR을 건네는 화면(신청 링크, 다른 기기에서 출입구 열기)의 QR·주소와 「복사」 버튼.

import { useEffect, useState } from "react";
import QRCode from "react-qr-code";
import { copyText } from "../../../lib/copy-text";
import type { StepAction } from "./StepDialog";
import styles from "./step-dialog.module.css";

export function StepLink({ url, title }: { url: string; /** QR이 무엇인지: 보조 기술이 읽는다. */ title: string }) {
  return (
    <>
      <div className={styles.qr}>{url ? <QRCode value={url} size={200} level="M" bgColor="#ffffff" fgColor="#16181c" title={title} /> : null}</div>
      <p className={styles.url}>{url || "주소를 불러오고 있습니다."}</p>
    </>
  );
}

/** 누르면 복사하고 잠깐 「복사했습니다」로 바뀐다. */
export function useCopyAction(url: string, label: string, onError: (message: string) => void): StepAction {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return {
    label: copied ? "복사했습니다" : label, disabled: !url,
    onPress: () => void copyText(url).then((done) => { setCopied(done); onError(done ? "" : "복사하지 못했습니다. 주소를 직접 골라 복사해 주세요."); }),
  };
}
