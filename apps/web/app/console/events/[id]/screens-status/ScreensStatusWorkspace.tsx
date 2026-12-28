"use client";

// 실시간 화면 보기(읽기 전용): 행사 대형 화면과 독립 스크린이 지금 무엇을 보여 주는지, 연결은 되어 있는지를 카드로 본다.
// 미리보기는 실제 장면 컴포넌트다. 행사 화면은 공개 대형 화면(/screen/:slug)을, 독립 스크린은 운영자 읽기(GET /api/events/:id/screens/:screenId/view)로
// 같은 장면을 그리는 /display/preview/... 를 iframe으로 띄운다. 토큰은 쓰지 않는다. 설정 변경은 대형 화면 서랍에서 한다.

import { roParticle } from "../../../../../lib/korean-particle.cjs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import StatusPill, { type StatusPillTone } from "../../../console-ui/StatusPill";
import { consoleFetch, subscribeConsoleFreshness } from "../../../../../lib/console-api";
import { useLiveReload } from "../../../../../lib/live-changes";
import { readLoaded } from "../../../console-ui/FeatureUseSwitch";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { readScreenContext } from "../content/notice-screen";
import ContentPicker from "../programs/ContentPicker";
import type { LiveDisplayOptions } from "../live/live-schedule";
import { screenLine, type ProgramScreen } from "../programs/program-display";
import { contentLabel, contentSetWrite, liveDesks, liveDrawPrograms, presenceChip, resultRows, type ConsoleScreen, type ScreenContent } from "../programs/screens-model";
import { UNCERTAIN_NOTE, useScreensView, useScreenWriter } from "../programs/use-screens";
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

function openScreenDrawer(eventId: string, tab?: "screens") {
  window.dispatchEvent(new CustomEvent("eventouch:open-screen-control", { detail: tab ? { eventId, tab } : { eventId } }));
}

/** 행사 대형 화면의 공개 주소(현재 origin 기준 절대 주소)와 복사 버튼. 주소는 토큰이 아니라 공개 slug다. */
function MainScreenAddress({ slug }: { slug: string }) {
  const [origin, setOrigin] = useState("");
  const [copy, setCopy] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const address = `${origin}/screen/${encodeURIComponent(slug)}`;
  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setCopy({ tone: "ok", text: "주소를 복사했습니다." });
    } catch { setCopy({ tone: "bad", text: "복사하지 못했습니다. 주소를 직접 선택해 복사하세요." }); }
  }
  return (
    <div className={styles.address}>
      <p className={styles.addressText} data-screen-address="main">{address}</p>
      <ProductButton type="button" variant="ghost" onClick={() => void copyAddress()}>주소 복사</ProductButton>
      {copy ? <p className={styles.note} role={copy.tone === "bad" ? "alert" : "status"} data-tone={copy.tone}>{copy.text}</p> : null}
    </div>
  );
}

export default function ScreensStatusWorkspace({ eventId }: { eventId: string }) {
  const [context, setContext] = useState<{ screen: ProgramScreen; workspace: Record<string, unknown> } | null>(null);
  const [contextRead, setContextRead] = useState<"loading" | "ready" | "error">("loading");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const active = useRef(true), reading = useRef(0);
  const screens = useScreensView(eventId, true, true);
  const writer = useScreenWriter(eventId);
  const [canChange, setCanChange] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, { tone: "ok" | "bad"; text: string }>>({});
  // 권한은 대형 화면 팝업과 같다(screen.content.set). 읽지 못하면 읽기 전용으로 둔다.
  useEffect(() => {
    let live = true;
    void readLoaded(eventId).then((loaded) => {
      if (live) setCanChange(Boolean(loaded && !loaded.archived && canWriteEvent({ role: loaded.role, userId: loaded.userId, memberships: loaded.memberships, eventId }, "screen.content.set")));
    }).catch(() => { if (live) setCanChange(false); });
    return () => { live = false; };
  }, [eventId]);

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

  useLiveReload(eventId, refreshContext, { always: true });

  const options = context?.screen.options ?? NO_OPTIONS;
  const desks = useMemo(() => liveDesks(context?.workspace ?? null), [context]);
  const programs = useMemo(() => liveDrawPrograms(context?.workspace ?? null, options), [context, options]);

  // ScreensPanel과 같은 쓰기 길(useScreenWriter: 영수증·불확실 잠금)과 같은 명령 본문(contentSetWrite: 예상 revision)을 쓴다.
  async function applyContent(screen: ConsoleScreen, content: ScreenContent, label: string) {
    setNotes((current) => { const { [screen.id]: _dropped, ...rest } = current; return rest; });
    const outcome = await writer.write(contentSetWrite([screen.id], screens.view?.screens ?? [], content));
    if (!outcome || outcome.kind === "uncertain") return;
    if (outcome.kind === "rejected") {
      const text = outcome.code === "SCREENS_CHANGED" || outcome.code === "SCREEN_CHANGED"
        ? "스크린이 그사이 바뀌어 적용하지 않았습니다. 새로 불러왔으니 확인한 뒤 다시 시도하세요."
        : outcome.message;
      setNotes((current) => ({ ...current, [screen.id]: { tone: "bad", text } }));
      await screens.reload();
      return;
    }
    const applied = resultRows(outcome.data, { [screen.id]: screen.name })[0]?.outcome === "applied";
    setNotes((current) => ({ ...current, [screen.id]: applied ? { tone: "ok", text: `‘${label}’${roParticle(label)} 바꿨습니다.` } : { tone: "bad", text: "스크린이 그사이 바뀌어 적용하지 않았습니다. 새로 불러왔습니다." } }));
    if (applied) setOpenId(null);
    await screens.reload();
  }

  const retry = () => { setContextRead("loading"); void refreshContext(); void screens.reload(); };

  if (screens.read === "forbidden") {
    return (
      <ConsolePage pageId="screensStatus" eventId={eventId}>
        <ConsoleStatePanel kind="failed" reason="forbidden" message="실시간 화면 보기는 조직 소유자 또는 이 행사의 운영 멤버만 볼 수 있습니다."
          actions={<ProductLink variant="secondary" href={`/console/events/${encodeURIComponent(eventId)}`}>행사 홈으로</ProductLink>} />
      </ConsolePage>
    );
  }
  if ((contextRead === "error" && !context) || (screens.read === "error" && !screens.view)) {
    return (
      <ConsolePage pageId="screensStatus" eventId={eventId}>
        <ConsoleStatePanel kind="failed" message="실시간 화면 보기를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요." reason="error" onRetry={retry} />
      </ConsolePage>
    );
  }
  if (!context || !screens.view) {
    return (
      <ConsolePage pageId="screensStatus" eventId={eventId}>
        <ConsoleStatePanel kind="loading" shape="cards" message="실시간 화면 보기를 불러오고 있습니다." />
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
          <p className={styles.note} data-screen-what="main">발표 화면(HDMI)과 아래 주소를 연 기기에 나오는 화면</p>
          <p className={styles.shows}>{line.kind === "on" || line.kind === "idle" ? <>지금 나오는 것: <strong>{line.name}</strong></> : line.name}</p>
          {screen.slug ? (
            <PreviewFrame src={`/screen/${encodeURIComponent(screen.slug)}`} title="행사 대형 화면 실시간 미리보기" />
          ) : <p className={styles.note} role="status">대형 화면 주소를 확인하는 중입니다.</p>}
          {screen.slug ? <MainScreenAddress slug={screen.slug} /> : null}
          {screen.slug ? (
            <div className={styles.foot}>
              <ProductLink variant="ghost" href={`/screen/${encodeURIComponent(screen.slug)}`} target={`eventouch-screen-${encodeURIComponent(screen.slug)}`}>대형 화면 열기</ProductLink>
              <ProductButton type="button" variant="ghost" aria-haspopup="dialog" onClick={() => openScreenDrawer(eventId)}>대형 화면 바꾸기</ProductButton>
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
              <p className={styles.note} data-screen-what="independent">「{item.name}」 주소로 따로 연결한 기기에만 나오는 화면</p>
              {/* 끊긴 화면의 내용은 지금 보이는 것이 아니라 다시 연결되면 나올 것이다. */}
              <p className={styles.shows}>{item.presence.state === "connected" ? "지금 나오는 것" : "연결되면 나올 것"}: <strong>{shows}</strong></p>
              <PreviewFrame src={`/display/preview/${encodeURIComponent(eventId)}/${encodeURIComponent(item.id)}`} title={`${item.name} 실시간 미리보기`} />
              <p className={styles.note} data-screen-address-note="independent">
                주소는 만들거나 재발급할 때 한 번만 보입니다. 잃어버렸으면 대형 화면 바꾸기 › 독립 스크린에서{" "}
                <ProductButton type="button" variant="ghost" className={styles.inlineLink} aria-haspopup="dialog" onClick={() => openScreenDrawer(eventId, "screens")}>주소를 재발급</ProductButton>하세요.
              </p>
              {canChange ? (
                <div className={styles.foot}>
                  <ProductButton type="button" variant="ghost" aria-expanded={openId === item.id} aria-controls={`screen-change-${item.id}`} onClick={() => setOpenId(openId === item.id ? null : item.id)}>화면 바꾸기</ProductButton>
                </div>
              ) : null}
              {canChange && openId === item.id ? (
                <div id={`screen-change-${item.id}`} className={styles.change}>
                  <ContentPicker idBase={`screen-change-${item.id}`} options={options} desks={desks} programs={programs} disabled={writer.locked || (item.revokedAt !== null)}
                    actionLabel="이 스크린에 적용" onSubmit={(content, label) => void applyContent(item, content, label)} />
                </div>
              ) : null}
              {writer.uncertain && openId === item.id ? <p className={styles.note} role="status">{UNCERTAIN_NOTE}</p> : null}
              {notes[item.id] ? <p className={styles.note} role={notes[item.id].tone === "bad" ? "alert" : "status"} data-tone={notes[item.id].tone}>{notes[item.id].text}</p> : null}
            </li>
          );
        })}
      </ul>
      {live.length === 0 ? (
        <ConsoleEmptyState kind="empty" size="sm" title="독립 스크린이 없습니다"
          description="별도 모니터에 다른 화면을 띄우려면 대형 화면 › 독립 스크린에서 추가하세요."
          action={<ProductButton type="button" variant="ghost" onClick={() => openScreenDrawer(eventId, "screens")}>독립 스크린 추가하러 가기</ProductButton>} />
      ) : null}
    </ConsolePage>
  );
}
