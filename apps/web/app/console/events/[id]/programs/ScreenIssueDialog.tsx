"use client";

// 스크린 주소 발급 창(발급·재발급 직후). 주소 원문은 이 창이 열려 있는 동안 props로만 존재한다: 저장소·쿠키·URL·로그에
// 두지 않으며(서버도 해시만 보관), 닫으면 사라진다. 다시 받으려면 재발급하고, 재발급은 기존 주소를 끊는다.

import QRCode from "react-qr-code";
import { useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import { ExternalLinkIcon } from "../../../console-ui/ConsoleIcons";
import styles from "./screens-panel.module.css";

export const SHOW_ONCE_NOTE = "이 주소는 지금만 보입니다. 다시 받으려면 재발급하세요(기존 주소는 해제)";
export const NO_ADDRESS_NOTE = "주소를 다시 표시할 수 없습니다. 재발급하세요";
export const QR_LABEL = "스크린 접속 · 참가자용 아님";

export type IssuedScreen = {
  name: string;
  /** null = 응답에 주소가 없었다(같은 요청의 재전송). */
  url: string | null;
  reissued: boolean;
  /** 닫은 뒤 초점이 돌아갈 스크린. */
  screenId?: string;
};

export default function ScreenIssueDialog({ issued, onClose }: { issued: IssuedScreen; onClose: () => void }) {
  const [copyMessage, setCopyMessage] = useState("");
  const addressRef = useRef<HTMLInputElement>(null);
  const { url } = issued;

  async function copyAddress() {
    if (!url) return;
    setCopyMessage("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(url);
      setCopyMessage("주소를 복사했습니다.");
    } catch {
      addressRef.current?.focus();
      addressRef.current?.select();
      setCopyMessage("주소를 자동으로 복사하지 못했습니다. 선택된 주소를 직접 복사해 주세요.");
    }
  }

  return (
    <ConsoleDialog
      title={issued.reissued ? "스크린 주소 재발급" : "스크린 주소"}
      titleId="screen-issue-title"
      presentation="modal"
      description={`‘${issued.name}’ ${issued.reissued ? "새 주소입니다. 기존 주소는 해제되었습니다." : "스크린을 만들었습니다."}`}
      onClose={onClose}
      footer={<ProductButton type="button" variant="ghost" onClick={onClose}>닫기</ProductButton>}
    >
      {url ? (
        <div className={styles.issue}>
          <label className={styles.issueLabel} htmlFor="screen-issue-url">스크린 주소</label>
          <input ref={addressRef} id="screen-issue-url" className={`product-native-field ${styles.issueUrl}`} type="url" value={url} readOnly
            onFocus={(event) => event.currentTarget.select()} aria-describedby="screen-issue-once" />
          <div className={styles.issueActions}>
            <ProductButton type="button" variant="ghost" onClick={() => void copyAddress()}>주소 복사</ProductButton>
            <ProductLink variant="ghost" href={url} target="_blank" rel="noopener noreferrer" prefetch={false}>
              새 창에서 열기<ExternalLinkIcon /><span className="sr-only"> (새 창)</span>
            </ProductLink>
          </div>
          <p className={styles.issueCopy} role="status" aria-live="polite">{copyMessage}</p>
          {/* 스크린 전용 QR: 점선 틀과 띠 문구로 참가자 티켓 QR과 구분한다. */}
          <figure className={styles.screenQr} aria-label={QR_LABEL}>
            <figcaption className={styles.screenQrBand}>{QR_LABEL}</figcaption>
            <div className={styles.screenQrFrame}>
              <QRCode value={url} size={176} level="Q" bgColor="#ffffff" fgColor="#16181c" title={`${issued.name} ${QR_LABEL}`} />
            </div>
          </figure>
          <p id="screen-issue-once" className={styles.issueOnce}><strong>{SHOW_ONCE_NOTE}</strong></p>
        </div>
      ) : (
        <ConsoleNotice tone="warning" role="status">{NO_ADDRESS_NOTE}</ConsoleNotice>
      )}
    </ConsoleDialog>
  );
}
