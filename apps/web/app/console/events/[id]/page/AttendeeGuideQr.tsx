"use client";

// 행사 안내 페이지(/event/{slug})를 건네는 창: QR과 주소, 복사, 열어 보기, A4 안내판 인쇄. 신청 링크 창(form/IntakeSteps)과 같은 모양이다.

import QRCode from "react-qr-code";
import { useState } from "react";
import { createPortal } from "react-dom";
import StepDialog from "../../../console-ui/StepDialog";
import { StepLink, useCopyAction } from "../../../console-ui/StepLink";
import styles from "./attendee-guide-qr.module.css";

/** publicBase = 참가자에게 알리는 주소. 없으면 콘솔을 연 주소를 쓴다(둘이 같을 때만 맞다). */
export default function AttendeeGuideQr({ eventName, slug, publicBase, onClose }: { eventName: string; slug: string; publicBase: string | null; onClose: () => void }) {
  const [error, setError] = useState("");
  const url = new URL(`${publicBase ?? window.location.origin}/event/${encodeURIComponent(slug)}`).href;
  const copy = useCopyAction(url, "주소 복사", setError);
  const print = () => {
    try { window.print(); } catch { setError("인쇄 창을 열지 못했습니다. 브라우저의 인쇄 기능을 확인해 주세요."); }
  };
  return (
    <>
      <StepDialog stepKey="guide-link" question="행사 안내 링크와 QR" sub="입구에 안내판을 붙이면 참가자가 휴대폰으로 행사 안내를 엽니다." error={error} onClose={onClose}
        secondary={copy}
        primary={{ label: "안내판 인쇄", onPress: print }}
        link={{ label: "행사 안내 열어 보기", onPress: () => { window.open(url, "_blank", "noopener"); } }}>
        <StepLink url={url} title={`${eventName} 행사 안내 QR`} />
      </StepDialog>
      {createPortal(
        <article className={styles.printSheet}>
          <header>
            <h1>{eventName}</h1>
            <p>휴대폰 카메라로 QR을 찍으면 행사 안내가 열립니다.</p>
          </header>
          <div className={styles.printQrFrame}>
            <QRCode value={url} size={320} level="Q" title={`${eventName} 행사 안내 QR`} />
          </div>
          <p>{url}</p>
        </article>,
        document.body
      )}
    </>
  );
}
