"use client";

// 라이브 진행의 「행사장 화면 연결」: 처음 한 번 연결 방법(HDMI·주소·둘 다)을 고르고, 고른 방법에 필요한 것만 보인다.
// HDMI는 발표 화면 창을 이 노트북의 다른 모니터로 열고, 주소(URL)는 다른 기기가 여는 주소와 연결 상태를 보인다.
// 고른 방법은 이 브라우저에만 기억한다(localStorage). 서버 값이 아니다.

import { useCallback, useEffect, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import StatusPill from "../../../console-ui/StatusPill";
import { connectionLabel } from "../screens-status/ScreensStatusWorkspace";
import { contentLabel, type ConsoleScreen } from "../programs/screens-model";
import type { LiveDisplayOptions } from "../live/live-schedule";
import styles from "./live-run.module.css";

export type ConnectionMode = "hdmi" | "url" | "both";

export const CONNECTION_LABEL: Record<ConnectionMode, string> = { hdmi: "HDMI 선으로 연결", url: "주소(URL)로 연결", both: "HDMI와 주소 둘 다" };

function storageKey(eventId: string): string { return `eventouch:liveRun:connection:${eventId}`; }

/** undefined = 아직 읽는 중, null = 고른 적 없음. */
export function useConnectionMode(eventId: string) {
  const [mode, setMode] = useState<ConnectionMode | null | undefined>(undefined);
  useEffect(() => {
    let stored: string | null = null;
    try { stored = window.localStorage.getItem(storageKey(eventId)); } catch { stored = null; }
    setMode(stored === "hdmi" || stored === "url" || stored === "both" ? stored : null);
  }, [eventId]);
  const choose = useCallback((next: ConnectionMode) => {
    try { window.localStorage.setItem(storageKey(eventId), next); } catch { /* 저장이 막혀도 이번 화면에서는 쓴다 */ }
    setMode(next);
  }, [eventId]);
  return { mode, choose };
}

const OPTIONS: Array<{ mode: ConnectionMode; title: string; hint: string }> = [
  { mode: "hdmi", title: "HDMI 선으로 연결", hint: "이 노트북에 프로젝터·TV를 꽂았습니다" },
  { mode: "url", title: "주소(URL)로 연결", hint: "다른 PC·스마트TV·태블릿에서 주소를 엽니다" },
  { mode: "both", title: "둘 다", hint: "HDMI 화면도 쓰고, 주소로 여는 화면도 있습니다" },
];

export function ConnectionDialog({ current, onChoose, onClose }: { current: ConnectionMode | null; onChoose: (mode: ConnectionMode) => void; onClose: () => void }) {
  return (
    <ConsoleDialog title="행사장 화면을 어떻게 연결하셨나요?" onClose={onClose} description="한 번만 고르면 됩니다. 나중에 「바꾸기」로 다시 고를 수 있습니다.">
      <ul className={styles.options}>
        {OPTIONS.map((option) => (
          <li key={option.mode}>
            <ProductButton type="button" variant="ghost" className={styles.option} aria-pressed={current === option.mode} onClick={() => onChoose(option.mode)}>
              <span className={styles.optionTitle}>{option.title}</span>
              <span className={styles.optionHint}>{option.hint}</span>
            </ProductButton>
          </li>
        ))}
      </ul>
    </ConsoleDialog>
  );
}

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

/** HDMI 연결: 발표 화면(/screen/<주소>)을 새 창으로 연다. */
export function HdmiPanel({ slug }: { slug: string }) {
  const handle = useRef<Window | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setIsOpen(Boolean(handle.current && !handle.current.closed)), 1500);
    return () => window.clearInterval(timer);
  }, []);
  async function open() {
    if (handle.current && !handle.current.closed) { handle.current.focus(); return; }
    const slot = await secondaryScreenSlot();
    const features = slot ? `popup=yes,left=${slot.left},top=${slot.top},width=${slot.width},height=${slot.height}` : "popup=yes,width=1280,height=720";
    const opened = window.open(`/screen/${encodeURIComponent(slug)}`, "eventouch-run-screen", features);
    handle.current = opened;
    setBlocked(!opened);
    setPlaced(Boolean(opened && slot));
    setIsOpen(Boolean(opened));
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
        <ProductLink variant="ghost" size="sm" href={`/console/events/${encodeURIComponent(eventId)}/screens-status`}>대형 화면 현황</ProductLink>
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
      <p className={styles.muted}>독립 스크린의 주소는 만들 때 한 번만 보입니다. 잃어버렸으면 대형 화면 현황에서 다시 받으세요.</p>
    </section>
  );
}
