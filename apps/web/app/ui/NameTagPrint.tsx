"use client";

import ProductButton from "./ProductButton";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import styles from "./name-tag-print.module.css";
import { nameTagBadge } from "../../lib/nametag-badge";

export type NameTagIdentity = {
  name: string;
  company: string;
  eventName: string;
  context?: string;
};

const PAPER = {
  a4: "A4 · 잘라 쓰는 명찰",
  label90: "라벨 90 × 60 mm",
  label100: "라벨 100 × 70 mm",
} as const;
type Paper = keyof typeof PAPER;
export type NameTagPaper = Paper;
export const NAMETAG_PAPERS = PAPER;
// Printer-side choices of this computer (paper size, print on entry). Nothing about a
// person, event or organization is stored.
const PAPER_PREFERENCE = "eventouch.nametag-paper";
const AUTO_PREFERENCE = "eventouch.nametag-auto";

function isPaper(value: string | null): value is Paper {
  return value !== null && Object.hasOwn(PAPER, value);
}

export function readNameTagPreferences(): { auto: boolean; paper: Paper } {
  try {
    const paper = window.localStorage.getItem(PAPER_PREFERENCE);
    // The browser cannot see a printer, so automatic printing is off until a staff member turns it
    // on at this computer (2026-11-29); the choice, on or off, is remembered.
    return { auto: window.localStorage.getItem(AUTO_PREFERENCE) === "on", paper: isPaper(paper) ? paper : "a4" };
  } catch {
    return { auto: false, paper: "a4" };
  }
}

export function saveNameTagPreference(next: { auto?: boolean; paper?: Paper }) {
  try {
    if (next.paper) window.localStorage.setItem(PAPER_PREFERENCE, next.paper);
    if (next.auto !== undefined) window.localStorage.setItem(AUTO_PREFERENCE, next.auto ? "on" : "off");
  } catch {
    // The choice still applies until the page is closed.
  }
}

export default function NameTagPrint({ identity, onClose, resolveIdentity, onAutoSettled, onPrintAttempt }: {
  identity: NameTagIdentity;
  onClose?: () => void;
  // 인쇄 창을 열려고 `window.print()`를 부른 뒤 알린다. 종이가 나왔다는 뜻이 아니고(취소·프린터 없음일 수 있다), 어떤 명령도 보내지 않는다.
  onPrintAttempt?: () => void;
  resolveIdentity?: (signal: AbortSignal) => Promise<NameTagIdentity>;
  // Print once, as soon as the latest identity is confirmed, and report whether it went out.
  onAutoSettled?: (sent: boolean) => void;
}) {
  const [paper, setPaper] = useState<Paper>("a4");
  const [fits, setFits] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(Boolean(resolveIdentity));
  const [verified, setVerified] = useState<NameTagIdentity | null>(resolveIdentity ? null : identity);
  const verifiedRef = useRef<NameTagIdentity | null>(resolveIdentity ? null : identity);
  const resolverRef = useRef(resolveIdentity);
  resolverRef.current = resolveIdentity;
  const requestRef = useRef<AbortController | null>(null);
  const paperId = useId();
  const previewRef = useRef<HTMLElement>(null);
  const artworkRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const focusOnOpen = Boolean(onClose);

  // A staff label must not fall back to an old roster when the latest read
  // fails. The name and check-in result remain outside this component.
  useEffect(() => {
    if (resolverRef.current) void verify(false);
    return () => { requestRef.current?.abort(); requestRef.current = null; };
    // A new preview is mounted for each scan; the latest resolver is kept in a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (focusOnOpen) previewRef.current?.focus();
  }, [focusOnOpen]);

  useEffect(() => {
    if (resolverRef.current) return;
    verifiedRef.current = identity;
    setVerified(identity);
  }, [identity.name, identity.company, identity.eventName, identity.context]);

  useEffect(() => { setPaper(readNameTagPreferences().paper); }, []);

  useEffect(() => {
    const artwork = artworkRef.current;
    const text = textRef.current;
    if (!artwork || !text) return;
    function measure() {
      if (!artwork || !artwork.clientWidth) return;
      setFits(paper === "a4" || (artwork.scrollHeight <= artwork.clientHeight + 1 && artwork.scrollWidth <= artwork.clientWidth + 1));
    }
    const observer = new ResizeObserver(measure);
    observer.observe(artwork);
    observer.observe(text);
    measure();
    return () => observer.disconnect();
  }, [paper, verified?.name, verified?.company, verified?.eventName, verified?.context]);

  useEffect(() => {
    const finishPrint = () => {
      document.body.classList.remove("nametag-printing");
      setPrinting(false);
    };
    window.addEventListener("afterprint", finishPrint);
    return () => {
      window.removeEventListener("afterprint", finishPrint);
      document.body.classList.remove("nametag-printing");
    };
  }, []);

  function openPrint(): boolean {
    if (printing || !fits) return false;
    setError("");
    // Mount the isolated output before opening the native print dialog. Each
    // attempt re-arms it, including after cancelling or printing once.
    flushSync(() => setPrinting(true));
    document.body.classList.add("nametag-printing");
    try {
      window.print();
      onPrintAttempt?.();
      return true;
    } catch {
      document.body.classList.remove("nametag-printing");
      setPrinting(false);
      setError("인쇄 창을 열지 못했습니다. 이 브라우저의 인쇄 기능을 확인한 뒤 다시 시도하세요.");
      return false;
    }
  }

  async function verify(thenPrint: boolean) {
    const resolver = resolverRef.current;
    if (!resolver || requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setChecking(true);
    setError("");
    try {
      const latest = await resolver(controller.signal);
      if (controller.signal.aborted || requestRef.current !== controller) return;
      const changed = JSON.stringify(latest) !== JSON.stringify(verifiedRef.current);
      verifiedRef.current = latest;
      setVerified(latest);
      if (thenPrint && changed) {
        setError("참가자 정보가 바뀌었습니다. 미리보기를 확인한 뒤 다시 인쇄해 주세요.");
      } else if (thenPrint) {
        openPrint();
      }
    } catch (failure) {
      if (controller.signal.aborted || requestRef.current !== controller) return;
      verifiedRef.current = null;
      setVerified(null);
      setError(failure instanceof Error ? failure.message : "최신 참가자 정보를 확인하지 못했습니다. 다시 확인해 주세요.");
    } finally {
      if (requestRef.current === controller) { requestRef.current = null; setChecking(false); }
    }
  }

  function print() {
    if (checking || printing || !fits || !verified) return;
    if (resolverRef.current) void verify(true);
    else openPrint();
  }

  const autoSettledRef = useRef(false);
  useEffect(() => {
    if (!onAutoSettled || autoSettledRef.current || checking) return;
    if (!verified) {
      if (error) { autoSettledRef.current = true; onAutoSettled(false); }
      return;
    }
    // Two frames: the saved paper size is applied and the label is laid out before measuring.
    let second = 0;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => {
        const artwork = artworkRef.current;
        const room = paper === "a4" || Boolean(artwork && artwork.scrollHeight <= artwork.clientHeight + 1 && artwork.scrollWidth <= artwork.clientWidth + 1);
        if (room && !fits) return; // the fit flag is about to catch up; this effect runs again then
        autoSettledRef.current = true;
        if (room) {
          const invoked = openPrint();
          onAutoSettled(invoked);
        } else {
          onAutoSettled(false);
        }
      });
    });
    return () => { window.cancelAnimationFrame(first); window.cancelAnimationFrame(second); };
    // openPrint and the callback are read from the render that owns these values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checking, verified, error, paper, fits]);

  // The badge layout applies to the 90 × 60 mm label only; the 100 × 70 mm label and A4 keep their markup as it was.
  // It must sit on both the preview artwork and the printed artwork, so one flag feeds both.
  const { tier, badge, wideCompany } = nameTagBadge(paper === "label90" ? verified : null);
  const labelText = (
    <>
      <p className={styles.event}>{verified?.eventName}</p>
      <p className={styles.name} data-long={(verified?.name.length || 0) > 14 || undefined} data-tier={tier || undefined}>{verified?.name}</p>
      {verified?.company ? <p className={styles.company} data-long={verified.company.length > 38 || undefined} data-wide={wideCompany || undefined}>{verified.company}</p> : null}
      {verified?.context ? <p className={styles.context}>{verified.context}</p> : null}
    </>
  );

  return (
    <section className={styles.preview} aria-label="명찰 미리보기" ref={previewRef} tabIndex={-1} data-paper={paper}>
      {onClose ? <h3 className={styles.title}>명찰 미리보기</h3> : null}
      <div className={styles.paperChoice}>
        <label htmlFor={paperId}>용지 규격</label>
        <select id={paperId} value={paper} onChange={(event) => {
          const next = event.target.value;
          if (!isPaper(next)) return;
          setPaper(next);
          saveNameTagPreference({ paper: next });
          setError("");
        }}>
          {Object.entries(PAPER).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {verified ? <div className={styles.artworkFrame}>
        <div className={styles.artwork} ref={artworkRef} data-badge={badge || undefined}>
          <div className={styles.artworkText} ref={textRef}>{labelText}</div>
        </div>
      </div> : null}
      {checking ? <p className={styles.help} role="status">최신 참가자 정보를 확인하고 있습니다.</p> : null}
      <p className={styles.help}>인쇄 창에서 같은 용지 규격과 100% 배율을 확인하세요.</p>
      {!fits ? <p className={styles.warning} role="status">문구가 라벨에 모두 들어가지 않습니다. 큰 라벨이나 A4를 선택하세요.</p> : null}
      {error ? <p className={styles.warning} role="alert">{error}</p> : null}
      <div className={styles.actions} data-end={onClose ? undefined : ""}>
        {resolveIdentity && !verified && !checking ? <ProductButton type="button" className="button button-secondary" onClick={() => void verify(false)}>최신 정보 다시 확인</ProductButton> : null}
        <ProductButton type="button" className="button button-primary" disabled={!verified || !fits || printing || checking} onClick={print}>인쇄하기</ProductButton>
        {onClose ? <ProductButton type="button" className="button button-secondary" onClick={onClose}>닫기</ProductButton> : null}
      </div>
      {printing ? createPortal(
        <div className={styles.printRoot} data-paper={paper} data-nametag-output="">
          <div className={styles.artworkFrame}>
            <div className={styles.artwork} data-badge={badge || undefined}><div className={styles.artworkText}>{labelText}</div></div>
          </div>
        </div>,
        document.body
      ) : null}
    </section>
  );
}
