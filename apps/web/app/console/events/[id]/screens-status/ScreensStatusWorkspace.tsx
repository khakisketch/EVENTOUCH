"use client";

// 대형 화면 현황(읽기 전용): 행사 대형 화면과 독립 스크린이 지금 무엇을 보여 주는지, 연결은 되어 있는지를 카드로 본다.
// 미리보기는 실제 장면 컴포넌트다. 행사 화면은 공개 대형 화면(/screen/:slug)을, 독립 스크린은 운영자 읽기(GET /api/events/:id/screens/:screenId/view)로
// 같은 장면을 그리는 /display/preview/... 를 iframe으로 띄운다. 토큰은 쓰지 않는다. 설정 변경은 대형 화면 서랍에서 한다.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import StatusPill, { type StatusPillTone } from "../../../console-ui/StatusPill";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { readScreenContext } from "../content/notice-screen";
import type { LiveDisplayOptions } from "../live/live-schedule";
import { screenLine, type ProgramScreen } from "../programs/program-display";
import { contentLabel, liveDesks, liveDrawPrograms, presenceChip, type ConsoleScreen } from "../programs/screens-model";
import { useScreensView } from "../programs/use-screens";
import styles from "./screens-status.module.css";

const NO_OPTIONS: LiveDisplayOptions = { notices: [], modules: [], approvedPhotos: 0, approvedQuestions: 0 };
const CONTEXT_REFRESH_MS = 20_000;
const CLOCK_MS = 15_000;

/** 「마지막 확인 n분 전」. 한 시간 넘으면 시간 단위. 시각을 모르면 빈 문자열. */
export function sinceLabel(iso: string | null, nowMs: number): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return "";
  const minutes = Math.max(0, Math.floor((nowMs - at) / 60000));
  if (minutes < 1) return "마지막 확인 1분 미만 전";
  if (minutes < 60) return `마지막 확인 ${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `마지막 확인 ${hours}시간 전` : `마지막 확인 ${Math.floor(hours / 24)}일 전`;
}

/** 연결 상태 문구: 연결됨 / 연결 끊김 · 마지막 확인 n분 전 / 미접속. */
export function connectionLabel(screen: Pick<ConsoleScreen, "presence" | "revokedAt">, nowMs: number): { tone: StatusPillTone; label: string; hint: string } {
  const chip = presenceChip(screen);
  if (screen.revokedAt || screen.presence.state === "revoked") return { tone: "neutral", label: chip.label, hint: chip.hint };
  if (screen.presence.state === "connected") return { tone: "ok", label: "연결됨", hint: chip.hint };
  if (screen.presence.state === "lost") {
    const since = sinceLabel(screen.presence.lastSeenAt, nowMs);
    return { tone: "wait", label: since ? `연결 끊김 · ${since}` : "연결 끊김", hint: chip.hint };
  }
  return { tone: "neutral", label: "미접속", hint: chip.hint };
}

function PreviewFrame({ src, title }: { src: string; title: string }) {
  return (
    <div className={styles.frameFit}>
      <DeviceFrame variant="screen" fixed maxDisplayWidth={960} scrollLabel={title}>
        <iframe className={styles.preview} src={src} title={title} tabIndex={-1} loading="lazy" />
      </DeviceFrame>
    </div>
  );
}

function openScreenDrawer(eventId: string) {
  window.dispatchEvent(new CustomEvent("eventouch:open-screen-control", { detail: { eventId, tab: "screens" } }));
}

export default function ScreensStatusWorkspace({ eventId }: { eventId: string }) {
  const [context, setContext] = useState<{ screen: ProgramScreen; workspace: Record<string, unknown> } | null>(null);
  const [contextRead, setContextRead] = useState<"loading" | "ready" | "error">("loading");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const active = useRef(true), reading = useRef(0);
  const screens = useScreensView(eventId, true, true);

  const refreshContext = useCallback(async () => {
    const seq = ++reading.current;
    const result = await readScreenContext(eventId, consoleFetch);
    if (!active.current || reading.current !== seq) return;
    if (result) { setContext(result); setContextRead("ready"); }
    else setContextRead((current) => (current === "ready" ? current : "error"));
  }, [eventId]);
  useEffect(() => {
    active.current = true;
    void refreshContext();
    const unsubscribe = subscribeConsoleFreshness(() => { void refreshContext(); });
    const timer = window.setInterval(() => { void refreshContext(); }, CONTEXT_REFRESH_MS);
    const clock = window.setInterval(() => setNowMs(Date.now()), CLOCK_MS);
    return () => { active.current = false; ++reading.current; unsubscribe(); window.clearInterval(timer); window.clearInterval(clock); };
  }, [refreshContext]);

  const options = context?.screen.options ?? NO_OPTIONS;
  const desks = useMemo(() => liveDesks(context?.workspace ?? null), [context]);
  const programs = useMemo(() => liveDrawPrograms(context?.workspace ?? null, options), [context, options]);

  const retry = () => { setContextRead("loading"); void refreshContext(); void screens.reload(); };

  if (screens.read === "forbidden") {
    return (
      <ConsolePage pageId="screensStatus" eventId={eventId}>
        <ConsoleStatePanel kind="failed" reason="forbidden" message="대형 화면 현황은 조직 소유자 또는 이 행사의 운영 멤버만 볼 수 있습니다."
          actions={<ProductLink variant="secondary" href={`/console/events/${encodeURIComponent(eventId)}`}>참가자 현황으로</ProductLink>} />
      </ConsolePage>
    );
  }
  if ((contextRead === "error" && !context) || (screens.read === "error" && !screens.view)) {
    return (
      <ConsolePage pageId="screensStatus" eventId={eventId}>
        <ConsoleStatePanel kind="failed" message="대형 화면 현황을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요." reason="error" onRetry={retry} />
      </ConsolePage>
    );
  }
  if (!context || !screens.view) {
    return (
      <ConsolePage pageId="screensStatus" eventId={eventId}>
        <ConsoleStatePanel kind="loading" shape="cards" message="대형 화면 현황을 불러오고 있습니다." />
      </ConsolePage>
    );
  }

  const screen = context.screen;
  if (!screen.screenOn) {
    return (
      <ConsolePage pageId="screensStatus" eventId={eventId}>
        <ConsoleEmptyState kind="empty" title="대형 화면 기능이 꺼져 있습니다" description="기능을 켜면 대형 화면과 독립 스크린이 보여 주는 화면을 여기서 실시간으로 볼 수 있습니다."
          action={<ProductLink variant="secondary" href={`/console/events/${encodeURIComponent(eventId)}/settings#settings-features`}>기본 설정에서 켜기</ProductLink>} />
      </ConsolePage>
    );
  }

  const line = screenLine(screen);
  const mainTone: StatusPillTone = line.kind === "on" || line.kind === "idle" ? "ok" : line.kind === "off" ? "neutral" : "wait";
  const live = screens.view.screens.filter((item) => !item.revokedAt && item.presence.state !== "revoked");
  const contextReady = contextRead === "ready";

  return (
    <ConsolePage pageId="screensStatus" eventId={eventId}>
      <ul className={styles.grid} aria-label="화면별 현재 모습">
        <li className={styles.card} data-screen-card="main">
          <div className={styles.head}>
            <h2 className={styles.name}>행사 대형 화면</h2>
            <StatusPill tone={mainTone} dot size="sm">{line.tag}</StatusPill>
          </div>
          <p className={styles.shows}>{line.name}</p>
          {screen.slug ? (
            <PreviewFrame src={`/screen/${encodeURIComponent(screen.slug)}`} title="행사 대형 화면 실시간 미리보기" />
          ) : <p className={styles.note} role="status">대형 화면 주소를 확인하는 중입니다.</p>}
          {screen.slug ? (
            <div className={styles.foot}>
              <ProductLink variant="ghost" href={`/screen/${encodeURIComponent(screen.slug)}`} target={`eventouch-screen-${encodeURIComponent(screen.slug)}`}>대형 화면 열기</ProductLink>
            </div>
          ) : null}
        </li>
        {live.map((item) => {
          const connection = connectionLabel(item, nowMs);
          const shows = contentLabel(item.content, options, desks, programs, contextReady, item.contentAt);
          return (
            <li key={item.id} className={styles.card} data-screen-card="independent">
              <div className={styles.head}>
                <h2 className={styles.name}>{item.name}</h2>
                <StatusPill tone={connection.tone} dot size="sm" title={connection.hint}>{connection.label}</StatusPill>
              </div>
              <p className={styles.shows}>{shows}</p>
              <PreviewFrame src={`/display/preview/${encodeURIComponent(eventId)}/${encodeURIComponent(item.id)}`} title={`${item.name} 실시간 미리보기`} />
            </li>
          );
        })}
      </ul>
      {live.length === 0 ? (
        <ConsoleEmptyState kind="empty" size="sm" title="독립 스크린이 없습니다"
          description="별도 모니터에 다른 화면을 띄우려면 대형 화면 › 독립 스크린에서 추가하세요."
          action={<ProductButton type="button" variant="ghost" onClick={() => openScreenDrawer(eventId)}>독립 스크린 추가하러 가기</ProductButton>} />
      ) : null}
    </ConsolePage>
  );
}
