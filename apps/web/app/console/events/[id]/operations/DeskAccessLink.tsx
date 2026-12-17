"use client";

import QRCode from "react-qr-code";
import { useEffect, useRef, useState } from "react";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ProductButton from "../../../../ui/ProductButton";
import { DESK_ACCESS_BANNER, deskAccessUrl } from "./desk-access";
import styles from "./desk-access-link.module.css";

// 데스크 상세에 놓는 「운영자용 접속 주소」. 이 주소를 연 노트북은 운영자 로그인을 거쳐 이 데스크의 체크In/Out 펄스 화면으로 들어온다
// (권한은 서버가 계정마다 확인한다). 참가자 안내판(DeskPoster)이나 티켓 QR과 다른 모양으로 그려 현장에서 섞이지 않게 한다.
export default function DeskAccessLink({ eventId, deskId, deskName, action, publicBase = null }: {
  eventId: string; deskId: string; deskName: string; action: "IN" | "OUT"; publicBase?: string | null;
}) {
  const [base, setBase] = useState(publicBase ?? "");
  // 서버 렌더에는 주소가 없으니 연 곳(origin)은 마운트 뒤에 채운다.
  useEffect(() => { setBase(publicBase ?? window.location.origin); }, [publicBase]);
  const url = base ? deskAccessUrl(base, eventId, { id: deskId, action }) : "";
  const [status, setStatus] = useState("");
  const [manual, setManual] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const qrButtonRef = useRef<HTMLButtonElement>(null);
  const qrWasOpen = useRef(false);
  // 자동 복사가 막히면 선택된 주소 칸을 보인다. QR 서랍이 열려 있으면 모달 뒤가 아니라 서랍 안에 보인다.
  // 닫힌 서랍은 열었던 「접속 QR」 버튼으로 포커스를 돌려준다(안쪽 주소 칸이 아니라).
  useEffect(() => {
    if (qrOpen) { qrWasOpen.current = true; if (manual) { fieldRef.current?.focus(); fieldRef.current?.select(); } return; }
    if (qrWasOpen.current) { qrWasOpen.current = false; qrButtonRef.current?.focus(); return; }
    if (manual) { fieldRef.current?.focus(); fieldRef.current?.select(); }
  }, [manual, qrOpen]);

  async function copy() {
    if (!url) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(url);
      setManual(false);
      setStatus("접속 주소를 복사했습니다.");
    } catch {
      setManual(true);
      setStatus("자동 복사하지 못했습니다. 선택된 주소를 직접 복사해 주세요.");
    }
  }

  const direction = action === "OUT" ? "퇴장" : "입장";
  const manualField = (
    <input ref={fieldRef} className={styles.url} type="text" readOnly value={url} aria-label="복사할 접속 주소"
      onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.currentTarget.select()} />
  );
  return (
    <section className={styles.section} aria-label={`${deskName} 접속 주소`}>
      <p className={styles.heading}>운영자용 접속 주소</p>
      <p className={styles.note}>{DESK_ACCESS_BANNER}. 이 주소를 연 노트북은 로그인한 뒤 {deskName}({direction})으로 바로 들어옵니다. 현장 운영 권한이 있는 운영자 계정이나 이 데스크에 배정된 스태프 계정으로 로그인하며, 노트북을 바꿔도 같은 주소를 쓰면 됩니다. 로그인 뒤 조직을 고르라고 하면 조직을 먼저 고른 다음 이 주소를 다시 여세요.</p>
      {manual && !qrOpen ? manualField : <p className={styles.url} data-desk-access-url="">{url}</p>}
      <div className={styles.actions}>
        <ProductButton type="button" variant="ghost" disabled={!url} onClick={() => void copy()}>주소 복사</ProductButton>
        <ProductButton ref={qrButtonRef} type="button" variant="ghost" disabled={!url} aria-haspopup="dialog" aria-expanded={qrOpen} onClick={() => { setStatus(""); setQrOpen(true); }}>접속 QR</ProductButton>
      </div>
      {status ? <p className={styles.status} role="status">{status}</p> : null}
      {qrOpen && url ? (
        <ConsoleDialog title="데스크 접속 QR" presentation="drawer" stickyChrome
          onClose={() => setQrOpen(false)}
          footer={<ProductButton type="button" variant="ghost" onClick={() => void copy()}>주소 복사</ProductButton>}>
          <p className={styles.banner} role="note">{DESK_ACCESS_BANNER}</p>
          <p className={styles.note}>{deskName} · {direction} 데스크를 운영자 노트북에서 여는 QR입니다.</p>
          {manual ? manualField : null}
          <div className={styles.frame} data-desk-access-qr="">
            <div className={styles.qr}><QRCode value={url} size={220} level="Q" bgColor="#ffffff" fgColor="#16181c" title={`${deskName} 운영자 접속 QR`} /></div>
            <p className={styles.frameName}>{deskName} · {direction}</p>
            <p className={styles.frameNote}>참가자에게 보여 주는 QR이 아닙니다. 운영 노트북 카메라나 휴대폰으로 읽어 로그인 화면으로 들어옵니다.</p>
          </div>
          {status ? <p className={styles.status} role="status">{status}</p> : null}
        </ConsoleDialog>
      ) : null}
    </section>
  );
}
