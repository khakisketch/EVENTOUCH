"use client";

// 라이브 이벤트 현황의 「화면 연결」 접힌 상자(owner 2026-12-22: 첫 방문 연결 방법 팝업은 없앴다).
// HDMI는 발표 화면 창을 이 노트북의 다른 모니터로 열고(실행 팝업의 「발표 화면」도 같은 창을 연다),
// 주소(URL)는 다른 기기가 여는 행사 대형 화면 주소와 연결한 독립 스크린의 상태를 보인다.

import { useEffect, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import StatusPill from "../../../console-ui/StatusPill";
import { connectionLabel } from "../screens-status/ScreensStatusWorkspace";
import { contentLabel, type ConsoleScreen } from "../programs/screens-model";
import type { LiveDisplayOptions } from "../live/live-schedule";
import styles from "./live-board.module.css";

type WindowSlot = { left: number; top: number; width: number; height: number };

/** Window Management API로 다른 모니터 자리를 찾는다. 권한이 없거나 모니터가 하나면 null. */
async function secondaryScreenSlot(): Promise<WindowSlot | null> {
  try {
    const api = window as unknown as { getScreenDetails?: () => Promise<{ screens: Array<Record<string, number | boolean>>; currentScreen: unknown }> };
    if (typeof api.getScreenDetails !== "function") return null;
    const details = await api.getScreenDetails();
    const other = details.screens.find((screen) => screen !== details.currentScreen && screen.isInternal !== true) ?? details.screens.find((screen) => screen !== details.currentScreen);
    if (!other) return null;
    const num = (value: number | boolean | undefined, fallback: number) => (typeof value === "number" ? value : fallback);
    return { left: num(other.availLeft, num(other.left, 0)), top: num(other.availTop, num(other.top, 0)), width: num(other.availWidth, num(other.width, 1280)), height: num(other.availHeight, num(other.height, 720)) };
  } catch { return null; }
}

// 이 탭이 연 발표 화면 창 하나. 현황 페이지와 실행 팝업이 같은 창을 쓴다(두 번 열지 않는다).
let presentation: Window | null = null;

export function presentationOpen(): boolean { return Boolean(presentation && !presentation.closed); }

/** 발표 화면(/screen/<주소>)을 새 창으로 연다. 이미 열려 있으면 그대로 둔다. 막히면 blocked. */
export async function openPresentation(slug: string, focus = false): Promise<{ blocked: boolean; placed: boolean; already: boolean }> {
  if (presentation && !presentation.closed) { if (focus) presentation.focus(); return { blocked: false, placed: false, already: true }; }
  const slot = await secondaryScreenSlot();
  const features = slot ? `popup=yes,left=${slot.left},top=${slot.top},width=${slot.width},height=${slot.height}` : "popup=yes,width=1280,height=720";
  presentation = window.open(`/screen/${encodeURIComponent(slug)}`, "eventouch-run-screen", features);
  return { blocked: !presentation, placed: Boolean(presentation && slot), already: false };
}

/** HDMI 연결: 발표 화면(/screen/<주소>)을 새 창으로 연다. */
export function HdmiPanel({ slug }: { slug: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setIsOpen(presentationOpen()), 1500);
    return () => window.clearInterval(timer);
  }, []);
  async function open() {
    const result = await openPresentation(slug, true);
    if (result.already) return;
    setBlocked(result.blocked);
    setPlaced(result.placed);
    setIsOpen(!result.blocked);
  }
  return (
    <section className={styles.panel} aria-labelledby="run-hdmi-heading" data-run-panel="hdmi">
      <div className={styles.panelHead}>
        <h3 id="run-hdmi-heading" className={styles.panelTitle}>HDMI 화면</h3>
        <StatusPill tone={isOpen ? "ok" : "neutral"} dot size="sm">{isOpen ? "발표 화면 열림" : "발표 화면 닫힘"}</StatusPill>
      </div>
      <ProductButton type="button" variant="ghost" onClick={() => void open()}>{isOpen ? "발표 화면으로 이동" : "발표 화면 열기"}</ProductButton>
      {blocked ? <ConsoleNotice tone="warning" role="alert">브라우저가 새 창을 막았습니다. 주소창 오른쪽의 팝업 허용을 누른 뒤 다시 열어 주세요.</ConsoleNotice> : null}
      {isOpen && !placed ? <p className={styles.muted} role="status">새 창을 HDMI 화면으로 옮기고 「전체화면」을 누르세요.</p> : null}
      {isOpen && placed ? <p className={styles.muted} role="status">다른 모니터에 열었습니다. 「전체화면」을 눌러 주세요.</p> : null}
    </section>
  );
}

/** 주소 연결: 대형 화면 주소와 연결한 독립 스크린. */
export function UrlPanel({ eventId, slug, screens, options, nowMs }: { eventId: string; slug: string; screens: ConsoleScreen[] | null; options: LiveDisplayOptions; nowMs: number }) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState<"ok" | "bad" | null>(null);
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const address = `${origin}/screen/${encodeURIComponent(slug)}`;
  async function copy() {
    try { await navigator.clipboard.writeText(address); setCopied("ok"); } catch { setCopied("bad"); }
  }
  const live = (screens ?? []).filter((item) => !item.revokedAt && item.presence.state !== "revoked");
  return (
    <section className={styles.panel} aria-labelledby="run-url-heading" data-run-panel="url">
      <div className={styles.panelHead}>
        <h3 id="run-url-heading" className={styles.panelTitle}>연결한 화면</h3>
        <ProductLink variant="ghost" size="sm" href={`/console/events/${encodeURIComponent(eventId)}/screens-status`}>실시간 화면 보기</ProductLink>
      </div>
      <ul className={styles.screenList}>
        <li className={styles.screenRow} data-run-screen="main">
          <span className={styles.screenName}>행사 대형 화면</span>
          <span className={styles.screenAddress}>{address}</span>
          <ProductButton type="button" variant="ghost" size="sm" onClick={() => void copy()}>주소 복사</ProductButton>
        </li>
        {live.map((item) => {
          const connection = connectionLabel(item, nowMs);
          return (
            <li key={item.id} className={styles.screenRow} data-run-screen="independent">
              <span className={styles.screenName}>{item.name}</span>
              <StatusPill tone={connection.tone} dot size="sm" title={connection.hint}>{connection.label}</StatusPill>
              <span className={styles.screenShows}>{contentLabel(item.content, options, [], [], false, item.contentAt)}</span>
            </li>
          );
        })}
      </ul>
      {copied ? <p className={styles.muted} role={copied === "bad" ? "alert" : "status"}>{copied === "ok" ? "주소를 복사했습니다." : "복사하지 못했습니다. 주소를 직접 선택해 복사하세요."}</p> : null}
      {screens === null ? <p className={styles.muted}>연결한 화면을 확인하는 중입니다.</p> : null}
      {screens !== null && live.length === 0 ? <p className={styles.muted}>따로 연결한 독립 스크린은 없습니다. 위 주소를 다른 기기에서 열면 대형 화면이 나옵니다.</p> : null}
      <p className={styles.muted}>독립 스크린의 주소는 만들 때 한 번만 보입니다. 잃어버렸으면 실시간 화면 보기에서 다시 받으세요.</p>
    </section>
  );
}
