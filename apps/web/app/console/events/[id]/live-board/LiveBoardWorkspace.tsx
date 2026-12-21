"use client";

// 라이브 이벤트 현황 (owner 2026-12-22: 「라이브 진행」을 걷어 냈다 — 「지금은 너무 복잡하다」).
// 맨 위에 지금 행사 대형 화면에 무엇이 떠 있는지 한 줄, 그 아래 준비된 이벤트 카드(종류·이름·상태·실행).
// 카드를 누르면 「어느 화면에 띄울까요?」 팝업 → 「실행」 → 같은 팝업이 조작 패널이 된다(LaunchDialog). 만들기·설정은 「라이브 이벤트」 탭에서 한다.
// 화면 연결(발표 화면 열기·주소 복사·연결한 스크린 상태)은 아래 접힌 상자에 둔다.

import { useCallback, useEffect, useMemo, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import StatusPill from "../../../console-ui/StatusPill";
import ProgramTypeIcon from "../programs/ProgramIcons";
import { currentDisplayLabel } from "../live/live-schedule";
import { useScreensView } from "../programs/use-screens";
import { connectionLabel } from "../screens-status/ScreensStatusWorkspace";
import { CARD_ICON, CARD_KIND_LABEL, CARD_STATE_LABEL, boardCards, onAirCard, type BoardCard } from "./live-board-model";
import LaunchDialog, { type DrawRunSlot, type ScreenChoice } from "./LaunchDialog";
import { HdmiPanel, UrlPanel } from "./ScreenConnection";
import { useBoardData } from "./use-board-data";
import { useRunCommand } from "./use-run-command";
import DrawRunControls from "../draws/DrawRunControls";
import styles from "./live-board.module.css";

const POLL_MS = 5000;
const FAILED = "라이브 이벤트 현황을 불러오지 못했습니다.";

export default function LiveBoardWorkspace({ eventId, drawRunSlot: drawRunSlotProp }: { eventId: string; drawRunSlot?: DrawRunSlot }) {
  // 경품 추첨 카드의 조작은 「돌리기 → 멈추기」(draws/DrawRunControls, 당첨은 서버가 확정).
  const drawRunSlot: DrawRunSlot = drawRunSlotProp ?? ((slot) => <DrawRunControls eventId={eventId} programId={slot.programId} onDone={slot.onDone} />);
  const { state, reload } = useBoardData(eventId, FAILED, POLL_MS);
  const screensRead = useScreensView(eventId, true, true);
  const send = useRunCommand(eventId);
  const [openKey, setOpenKey] = useState<string | null>(null);
  // 팝업을 새로 열 때마다 바뀌는 번호: 장면 ←/→로 조작 패널이 다른 카드로 옮겨 가도 팝업은 다시 그려지지 않는다(조작 패널 유지).
  const [openSeq, setOpenSeq] = useState(0);
  const openCard = useCallback((key: string) => { setOpenSeq((value) => value + 1); setOpenKey(key); }, []);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  // 만들기 화면의 「만들고 지금 진행」이 `?item=<카드 키>`로 넘긴 카드는 실행 팝업을 바로 연다.
  useEffect(() => {
    const url = new URL(window.location.href);
    const item = url.searchParams.get("item");
    if (!item) return;
    openCard(item);
    url.searchParams.delete("item");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [openCard]);

  const refresh = useCallback(() => { reload(); void screensRead.reload(); }, [reload, screensRead]);

  const ready = state.kind === "ready" ? state : null;
  const screens: ScreenChoice[] = useMemo(() => {
    const list = screensRead.read === "ready" && screensRead.view ? screensRead.view.screens : [];
    return list.filter((item) => !item.revokedAt && item.presence.state !== "revoked").map((item) => ({
      id: item.id, name: item.name, revision: item.revision,
      display: item.content.kind === "program" ? item.content.display : null, quiz: item.content.kind === "quiz",
      connection: connectionLabel(item, nowMs),
    }));
  }, [screensRead.read, screensRead.view, nowMs]);
  const cards = useMemo(() => (ready ? boardCards(ready.source, screens) : []), [ready, screens]);

  if (state.kind === "loading") {
    return (
      <ConsolePage pageId="liveBoard" eventId={eventId}>
        <ConsoleStatePanel kind="loading" shape="cards" message="라이브 이벤트 현황을 불러오고 있습니다." />
      </ConsolePage>
    );
  }
  if (state.kind === "failed" || !ready) {
    return (
      <ConsolePage pageId="liveBoard" eventId={eventId}>
        <ConsoleStatePanel kind="failed" message={state.kind === "failed" ? state.message : FAILED} reason={state.kind === "failed" ? state.reason : undefined} onRetry={reload} />
      </ConsolePage>
    );
  }

  const { model, source } = ready;
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const who = { role: model.role, userId: model.userId, memberships: model.memberships, eventId };
  const screenOn = model.features.includes("screen");
  const canRun = canWriteEvent(who, "module.status") && (!screenOn || canWriteEvent(who, "display.set"));
  const airCard = onAirCard(cards, source);
  const rawNow = currentDisplayLabel(model.display, model.displayOptions);
  const idle = model.display.type === "idle";
  const nowText = airCard ? `${CARD_KIND_LABEL[airCard.kind]} · ${airCard.title}`
    : idle ? "대기 화면 · 띄운 이벤트가 없습니다"
    : source.quizLive?.active && source.quizLive.phase === "INTRO" ? "퀴즈 시작 안내" : rawNow;
  const open = openKey ? cards.find((card) => card.key === openKey) ?? null : null;

  return (
    <ConsolePage pageId="liveBoard" eventId={eventId} eventName={model.eventName || undefined}>
      <div className={styles.board} data-live-board="">
        {screenOn ? (
          <p className={styles.now} data-live-board-now="">
            <span className={styles.nowDot} data-idle={airCard ? undefined : "true"} aria-hidden="true" />
            <span className={styles.nowLabel}>지금 대형 화면</span>
            <strong className={styles.nowWhat}>{nowText}</strong>
            {model.screenHidden ? <StatusPill tone="on-dark-wait" size="sm">가려 둠</StatusPill> : null}
            {airCard ? <ProductButton type="button" variant="ghost" className={styles.nowAction} aria-haspopup="dialog" onClick={() => openCard(airCard.key)}>조작하기</ProductButton> : null}
          </p>
        ) : <ConsoleNotice tone="info" role="status">대형 화면 기능이 꺼져 있어 참가자 휴대폰에서만 진행합니다. 대형 화면을 쓰려면 기본 설정에서 켜세요.</ConsoleNotice>}
        {!canRun ? <ConsoleNotice tone="info" role="status">이 계정에는 진행 권한이 없어 조회만 할 수 있습니다. 필요하면 담당 행사 운영자에게 요청하세요.</ConsoleNotice> : null}

        {cards.length === 0 ? (
          <ConsoleEmptyState kind="empty" title="아직 준비된 라이브 이벤트가 없습니다"
            description="투표·퀴즈·럭키드로우 같은 이벤트를 만들면 여기에 카드로 올라오고, 누르면 바로 실행합니다."
            action={<ProductLink variant="primary" href={`${base}/programs`}>라이브 이벤트에서 만들기</ProductLink>} />
        ) : (
          <ul className={styles.grid} aria-label="준비된 이벤트">
            {cards.map((card) => <BoardCardButton key={card.key} card={card} onOpen={() => openCard(card.key)} />)}
          </ul>
        )}

        {screenOn && model.eventSlug ? (
          <details className={styles.connect} data-live-board-connect="">
            <summary>화면 연결 · 발표 화면 열기와 대형 화면 주소</summary>
            <div className={styles.connectBody}>
              <HdmiPanel slug={model.eventSlug} />
              <UrlPanel eventId={eventId} slug={model.eventSlug} screens={screensRead.read === "ready" && screensRead.view ? screensRead.view.screens : null} options={model.displayOptions} nowMs={nowMs} />
            </div>
          </details>
        ) : null}
      </div>
      {open ? (
        <LaunchDialog key={openSeq} eventId={eventId} eventSlug={model.eventSlug} card={open} source={source} screens={screens} screenOn={screenOn} canRun={canRun}
          send={send} onChanged={refresh} onFollow={setOpenKey} onClose={() => setOpenKey(null)} drawRunSlot={drawRunSlot} />
      ) : null}
    </ConsolePage>
  );
}

function BoardCardButton({ card, onOpen }: { card: BoardCard; onOpen: () => void }) {
  const run = card.reach === "stage" ? "진행 화면으로" : card.state === "ready" ? "실행" : "조작하기";
  return (
    <li>
      <button type="button" className={styles.card} data-state={card.state} data-reach={card.reach} data-board-card={card.key} aria-haspopup="dialog" onClick={onOpen}
        aria-label={`${CARD_KIND_LABEL[card.kind]} ${card.title}, ${CARD_STATE_LABEL[card.state]}, ${run}`}>
        <span className={styles.cardIcon}><ProgramTypeIcon type={CARD_ICON[card.kind]} state={card.state === "done" ? "done" : card.state === "ready" ? "prep" : "live"} /></span>
        <span className={styles.cardKind}>{CARD_KIND_LABEL[card.kind]}</span>
        <span className={styles.cardTitle}>{card.title}</span>
        <span className={styles.cardDetail}>{card.detail}</span>
        <span className={styles.cardFoot}>
          <span className={styles.chip} data-state={card.state}>{CARD_STATE_LABEL[card.state]}</span>
          <span className={styles.cardRun} aria-hidden="true">{run}</span>
        </span>
      </button>
    </li>
  );
}
