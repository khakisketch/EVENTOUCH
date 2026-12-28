"use client";

// 인쇄해서 붙이는 QR 안내판: 출입구 하나, 부스 하나 또는 여러 곳. 여는 버튼은 부르는 화면이 갖고, 여기는 미리보기 팝업과 종이를 그린다.
// 종이 크기는 인쇄 창에서 고르고, 안내판은 그 크기에 맞춰 커지고 작아진다(owner 2026-11-25).

import QRCode from "react-qr-code";
import { useRef, useState, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import { ExternalLinkIcon } from "../../../console-ui/ConsoleIcons";
import ProductButton from "../../../../ui/ProductButton";
import styles from "./desk-poster.module.css";

const NO_PRINT = "인쇄 창을 열지 못했습니다. 브라우저 인쇄 기능을 확인한 뒤 다시 시도해 주세요.";
const eventUrl = (publicBase: string | null, slug: string, rest: string): string => new URL(`${publicBase ?? window.location.origin}/event/${encodeURIComponent(slug)}/${rest}`).href;

/** children = 팝업 안에 보이는 것, sheets = 실제로 인쇄되는 종이들. */
function PosterDialog({ title, description, onClose, children, sheets, notes, action }: {
  title: string; description: string; onClose: () => void; children: ReactNode; sheets: ReactNode; notes?: ReactNode; action?: ReactNode;
}) {
  const [error, setError] = useState("");
  function print() {
    setError("");
    try { window.print(); } catch { setError(NO_PRINT); }
  }
  return (
    <>
      <ConsoleDialog title={title} description={description} presentation="popup" stickyChrome onClose={onClose}
        footer={<>{action}<ProductButton type="button" variant="primary" onClick={print}>인쇄하기</ProductButton></>}>
        {children}
        {notes}
        {error ? <p role="alert">{error}</p> : null}
      </ConsoleDialog>
      {createPortal(sheets, document.body)}
    </>
  );
}

const Preview = ({ children }: { children: ReactNode }) => <section className={styles.preview} aria-label="안내판 미리보기">{children}</section>;
const Sheet = ({ children }: { children: ReactNode }) => <article className={styles.printSheet}>{children}</article>;

function GateSheet({ eventName, name, url, nametag }: { eventName: string; name: string; url: string; nametag: boolean }) {
  return (
    <>
      <p className={styles.desk}>{name}</p>
      <h1 className={styles.title}>입장·퇴장<br />여기를 찍으세요</h1>
      <div className={styles.qr}><QRCode value={url} size={320} level="Q" bgColor="#ffffff" fgColor="#16181c" title={`${name} 입장 접수 QR`} /></div>
      <p className={styles.event}>{eventName}</p>
      <ol className={styles.steps}>
        <li>카메라로 찍기</li>
        <li>화면의 버튼 누르기</li>
        <li>{nametag ? "입장 때 명찰 받기" : "입장 때 확인 받기"}</li>
      </ol>
      <p className={styles.fine}>휴대폰이 어려우면 직원에게 이름을 말씀해 주세요.</p>
    </>
  );
}

/** 출입구 안내판. QR은 그 출입구의 도착 화면을 연다. */
export function GatePoster({ eventName, slug, gateId, gateName, nametag, publicBase = null, onClose }: {
  eventName: string; slug: string; gateId: string; gateName: string; nametag: boolean; publicBase?: string | null; onClose: () => void;
}) {
  const url = eventUrl(publicBase, slug, `arrive?desk=${encodeURIComponent(gateId)}`);
  const sheet = <GateSheet eventName={eventName} name={gateName} url={url} nametag={nametag} />;
  return (
    <PosterDialog title={`${gateName} 안내판`} description="용지 크기는 인쇄 창에서 고르세요." onClose={onClose} sheets={<Sheet>{sheet}</Sheet>}
      notes={<a className={styles.openLink} href={url} target="_blank" rel="noopener noreferrer">참가자가 보는 화면 열어 보기<ExternalLinkIcon /></a>}>
      <Preview>{sheet}</Preview>
    </PosterDialog>
  );
}

export type PosterBooth = { id: string; name: string; zone?: string | null };

// 부스 이름은 운영자가 적으므로 긴 이름은 글자를 줄여 종이 밖으로 넘치지 않게 한다(desk-poster.module.css).
function titleLength(name: string) {
  const count = [...name].length;
  return count > 28 ? "xlong" : count > 16 ? "long" : count > 8 ? "medium" : "short";
}

function BoothSheet({ eventName, booth, url, qr }: { eventName: string; booth: PosterBooth; url: string; qr?: Ref<HTMLDivElement> }) {
  return (
    <>
      <p className={styles.desk}>부스 인증</p>
      <h1 className={styles.title} data-length={titleLength(booth.name)}>{booth.name}</h1>
      <p className={styles.event}>{[eventName, booth.zone].filter(Boolean).join(" · ")}</p>
      <div className={`${styles.qr} ${styles.boothQr}`} ref={qr}>
        <QRCode value={url} size={320} level="Q" bgColor="#ffffff" fgColor="#16181c" title={`${booth.name} 인증 QR`} />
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

/** 부스 QR 안내판. 하나면 미리보기와 PNG 저장, 여러 곳이면 부스마다 한 장씩 함께 인쇄한다. QR은 부스의 고정 링크이고, 여는 것만으로는 인증되지 않는다. */
export function BoothPosters({ eventName, slug, booths, publicBase = null, all, onClose }: {
  eventName: string; slug: string; booths: PosterBooth[]; publicBase?: string | null; /** 하나를 보다가 다른 부스까지 한꺼번에 인쇄하러 가는 길. */ all?: { label: string; onPress: () => void }; onClose: () => void;
}) {
  const [error, setError] = useState("");
  const qrBox = useRef<HTMLDivElement | null>(null);
  const urlOf = (booth: PosterBooth) => eventUrl(publicBase, slug, `home?view=stamp&booth=${encodeURIComponent(booth.id)}`);
  const sheets = <>{booths.map((booth) => <Sheet key={booth.id}><BoothSheet eventName={eventName} booth={booth} url={urlOf(booth)} /></Sheet>)}</>;
  const only = booths.length === 1 ? booths[0] : null;
  if (!only) {
    return (
      <PosterDialog title="QR 안내판 모두 인쇄" description={`부스 ${booths.length}곳의 안내판을 한 장씩 인쇄합니다. 인쇄 창에서 A4 세로를 고르세요.`} onClose={onClose} sheets={sheets}>
        <ul className={styles.allList}>{booths.map((booth) => <li key={booth.id}><strong>{booth.name}</strong>{booth.zone ? <span>{booth.zone}</span> : null}</li>)}</ul>
      </PosterDialog>
    );
  }
  return (
    <PosterDialog title={`${only.name} QR 안내판`} description="부스에 붙일 안내판입니다. 인쇄 창에서 A4 세로를 고르세요." onClose={onClose} sheets={sheets}
      action={<ProductButton type="button" variant="secondary" onClick={() => savePng(qrBox.current, only.name, setError)}>PNG 저장</ProductButton>}
      notes={<>
        <p className={styles.printNote}>이 부스의 QR은 바뀌지 않습니다. 다시 인쇄해도 이미 붙인 안내판을 그대로 쓸 수 있습니다.</p>
        {all ? <ProductButton type="button" variant="ghost" onClick={all.onPress}>{all.label}</ProductButton> : null}
        {error ? <p role="alert">{error}</p> : null}
      </>}>
      <Preview><BoothSheet eventName={eventName} booth={only} url={urlOf(only)} qr={qrBox} /></Preview>
    </PosterDialog>
  );
}

// 그려진 QR(SVG)을 캔버스로 옮겨 PNG로 저장한다. 디자인 파일에 넣어 쓴다.
function savePng(box: HTMLDivElement | null, name: string, onError: (message: string) => void) {
  onError("");
  const svg = box?.querySelector("svg");
  if (!svg) { onError("QR을 찾지 못했습니다. 다시 열어 주세요."); return; }
  const failed = () => onError("PNG를 만들지 못했습니다.");
  const size = 1024;
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = size; canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) { failed(); return; }
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size, size);
    // 둘레에 흰 여백을 남겨야 인쇄하거나 끼워 넣은 PNG도 읽힌다.
    const margin = Math.round(size / 12);
    context.drawImage(image, margin, margin, size - margin * 2, size - margin * 2);
    canvas.toBlob((blob) => {
      if (!blob) { failed(); return; }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 60) || "부스"}-QR.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }, "image/png");
  };
  image.onerror = failed;
  const clone = svg.cloneNode(true) as SVGElement;
  clone.setAttribute("width", String(size));
  clone.setAttribute("height", String(size));
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
}
