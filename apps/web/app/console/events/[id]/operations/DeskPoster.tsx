"use client";

import QRCode from "react-qr-code";
import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import { ExternalLinkIcon } from "../../../console-ui/ConsoleIcons";
import ProductButton from "../../../../ui/ProductButton";
import styles from "./desk-poster.module.css";

// The sign for one entry desk: its QR opens the arrival page for that desk. The paper size is
// whatever the print dialog says; the layout scales to it (owner decision 2026-11-25).
function PosterSheet({ eventName, deskName, url, nametag }: { eventName: string; deskName: string; url: string; nametag: boolean }) {
  return (
    <>
      <p className={styles.desk}>{deskName}</p>
      <h1 className={styles.title}>입장·퇴장<br />여기를 찍으세요</h1>
      <div className={styles.qr}><QRCode value={url} size={320} level="Q" bgColor="#ffffff" fgColor="#16181c" title={`${deskName} 입장 접수 QR`} /></div>
      <p className={styles.event}>{eventName}</p>
      <ol className={styles.steps}>
        <li>카메라로 찍기</li>
        <li>화면의 버튼 누르기</li>
        <li>{nametag ? "입장 때 명찰 받기" : "입장 때 확인 받기"}</li>
      </ol>
      <p className={styles.fine}>휴대폰이 어려우면 데스크에서 이름을 말씀해 주세요.</p>
    </>
  );
}

function PosterDialog({ title, description, onClose, children, notes, action }: {
  title: string; description: string; onClose: () => void; children: ReactNode; notes?: ReactNode; action?: ReactNode;
}) {
  const [error, setError] = useState("");
  function print() {
    setError("");
    try {
      window.print();
    } catch {
      setError("인쇄 창을 열지 못했습니다. 브라우저 인쇄 기능을 확인한 뒤 다시 시도해 주세요.");
    }
  }
  return (
    <>
      <ConsoleDialog title={title} description={description} presentation="drawer" stickyChrome
        onClose={onClose}
        footer={<>{action}<ProductButton type="button" variant="primary" onClick={print}>인쇄하기</ProductButton></>}>
        <section className={styles.preview} aria-label="안내판 미리보기">{children}</section>
        {notes}
        {error ? <p role="alert">{error}</p> : null}
      </ConsoleDialog>
      {createPortal(<article className={styles.printSheet}>{children}</article>, document.body)}
    </>
  );
}

export default function DeskPoster({ eventName, slug, deskId, deskName, nametag, publicBase = null, trigger }: {
  eventName: string; slug: string; deskId: string; deskName: string; nametag: boolean; publicBase?: string | null;
  trigger: (open: () => void) => ReactNode;
}) {
  const [url, setUrl] = useState("");
  function open() {
    const base = publicBase ?? window.location.origin;
    setUrl(new URL(`${base}/event/${encodeURIComponent(slug)}/arrive?desk=${encodeURIComponent(deskId)}`).href);
  }
  return (
    <>
      {trigger(open)}
      {url ? (
        <PosterDialog title={`${deskName} 안내판`} description="용지 크기는 인쇄 창에서 고르세요." onClose={() => setUrl("")}
          notes={<a className={styles.openLink} href={url} target="_blank" rel="noopener noreferrer">접수 화면 열어 보기<ExternalLinkIcon /></a>}>
          <PosterSheet eventName={eventName} deskName={deskName} url={url} nametag={nametag} />
        </PosterDialog>
      ) : null}
    </>
  );
}

// A booth name is typed by the operator, so the print title steps down with its length instead of
// spilling past the sheet (A4/A5 print scale by vmin, see desk-poster.module.css).
function titleLength(name: string) {
  const count = [...name].length;
  return count > 28 ? "xlong" : count > 16 ? "long" : count > 8 ? "medium" : "short";
}

export function BoothPoster({ eventName, slug, boothId, boothName, zone, publicBase = null }: {
  eventName: string; slug: string; boothId: string; boothName: string; zone?: string | null; publicBase?: string | null;
}) {
  // The QR is a fixed link to this booth's page. Opening the link only shows the booth; the
  // certification is sent when the attendee taps 인증하기.
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const qrBox = useRef<HTMLDivElement | null>(null);
  function open() {
    const base = publicBase ?? window.location.origin;
    setUrl(new URL(`${base}/event/${encodeURIComponent(slug)}/home?view=stamp&booth=${encodeURIComponent(boothId)}`).href);
  }
  // Serialises the rendered SVG onto a canvas (no new dependency) so the QR can go into a design file.
  function savePng() {
    setError("");
    const svg = qrBox.current?.querySelector("svg");
    if (!svg) { setError("QR을 찾지 못했습니다. 다시 열어 주세요."); return; }
    const size = 1024;
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = size; canvas.height = size;
      const context = canvas.getContext("2d");
      if (!context) { setError("PNG를 만들지 못했습니다."); return; }
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, size, size);
      // Keep a white quiet zone around the code so a printed or placed PNG still scans.
      const margin = Math.round(size / 12);
      context.drawImage(image, margin, margin, size - margin * 2, size - margin * 2);
      canvas.toBlob((blob) => {
        if (!blob) { setError("PNG를 만들지 못했습니다."); return; }
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `${boothName.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 60) || "부스"}-QR.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }, "image/png");
    };
    image.onerror = () => setError("PNG를 만들지 못했습니다.");
    const clone = svg.cloneNode(true) as SVGElement;
    clone.setAttribute("width", String(size));
    clone.setAttribute("height", String(size));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
  }
  return (
    <>
      <ProductButton type="button" variant="ghost" aria-label={`${boothName} QR 안내판 인쇄`} onClick={open}>QR 안내판</ProductButton>
      {url ? (
        <PosterDialog title={`${boothName} QR 안내판`} description="부스에 붙일 안내판입니다. 인쇄 창에서 A4 세로를 선택하세요."
          onClose={() => setUrl("")}
          action={<ProductButton type="button" variant="secondary" onClick={savePng}>PNG 저장</ProductButton>}
          notes={<>
            <p className={styles.printNote}>QR은 이 부스의 고정 링크입니다. 다시 인쇄해도 이전 안내판의 QR은 유효합니다. 필요 없는 안내판은 회수해 주세요. 링크를 열거나 미리보기·인쇄를 해도 부스 인증 기록은 남지 않습니다.</p>
            {error ? <p role="alert">{error}</p> : null}
          </>}>
          <p className={styles.desk}>부스 인증</p>
          <h1 className={styles.title} data-length={titleLength(boothName)}>{boothName}</h1>
          <p className={styles.event}>{[eventName, zone].filter(Boolean).join(" · ")}</p>
          <div className={`${styles.qr} ${styles.boothQr}`} ref={qrBox}>
            <QRCode value={url} size={320} level="Q" bgColor="#ffffff" fgColor="#16181c" title={`${boothName} 인증 QR`} />
          </div>
          <ol className={styles.steps}>
            <li>휴대폰 카메라로 QR 찍기</li>
            <li>열린 화면에서 「인증하기」 누르기</li>
            <li>인증 결과 확인하기</li>
          </ol>
          <p className={styles.fine}>카메라가 열리지 않거나 인증이 안 되면 스태프에게 알려 주세요.</p>
        </PosterDialog>
      ) : null}
    </>
  );
}

function BoothSheet({ eventName, boothName, zone, url }: { eventName: string; boothName: string; zone?: string | null; url: string }) {
  return (
    <>
      <p className={styles.desk}>부스 인증</p>
      <h1 className={styles.title} data-length={titleLength(boothName)}>{boothName}</h1>
      <p className={styles.event}>{[eventName, zone].filter(Boolean).join(" · ")}</p>
      <div className={`${styles.qr} ${styles.boothQr}`}>
        <QRCode value={url} size={320} level="Q" bgColor="#ffffff" fgColor="#16181c" title={`${boothName} 인증 QR`} />
      </div>
      <ol className={styles.steps}>
        <li>휴대폰 카메라로 QR 찍기</li>
        <li>열린 화면에서 「인증하기」 누르기</li>
        <li>인증 결과 확인하기</li>
      </ol>
      <p className={styles.fine}>카메라가 열리지 않거나 인증이 안 되면 스태프에게 알려 주세요.</p>
    </>
  );
}

/** 「인증용 QR 인쇄」: one sheet per booth that attendees scan themselves, printed together (the same fixed links as each booth's own 안내판). */
export function BoothPostersAll({ eventName, slug, booths, publicBase = null }: {
  eventName: string; slug: string; booths: Array<{ id: string; name: string; zone?: string | null }>; publicBase?: string | null;
}) {
  const [base, setBase] = useState<string | null>(null);
  const [error, setError] = useState("");
  const urlOf = (id: string) => new URL(`${base}/event/${encodeURIComponent(slug)}/home?view=stamp&booth=${encodeURIComponent(id)}`).href;
  function print() {
    setError("");
    try { window.print(); } catch { setError("인쇄 창을 열지 못했습니다. 브라우저 인쇄 기능을 확인한 뒤 다시 시도해 주세요."); }
  }
  return (
    <>
      <ProductButton type="button" variant="ghost" disabled={!booths.length} onClick={() => setBase(publicBase ?? window.location.origin)}>인증용 QR 인쇄</ProductButton>
      {base ? (
        <>
          <ConsoleDialog title="인증용 QR 인쇄" description={`참가자가 직접 스캔하는 부스 ${booths.length}곳의 안내판을 한 번에 인쇄합니다. 인쇄 창에서 A4 세로를 선택하세요.`}
            presentation="drawer" stickyChrome onClose={() => setBase(null)}
            footer={<ProductButton type="button" variant="primary" onClick={print}>인쇄하기</ProductButton>}>
            <ul className={styles.allList}>
              {booths.map((booth) => <li key={booth.id}><strong>{booth.name}</strong>{booth.zone ? <span>{booth.zone}</span> : null}</li>)}
            </ul>
            <p className={styles.printNote}>부스마다 한 장씩 인쇄됩니다. QR은 각 부스의 고정 링크이고, 인쇄해도 부스 인증 기록은 남지 않습니다.</p>
            {error ? <p role="alert">{error}</p> : null}
          </ConsoleDialog>
          {createPortal(<>{booths.map((booth) => (
            <article key={booth.id} className={styles.printSheet}>
              <BoothSheet eventName={eventName} boothName={booth.name} zone={booth.zone} url={urlOf(booth.id)} />
            </article>
          ))}</>, document.body)}
        </>
      ) : null}
    </>
  );
}
