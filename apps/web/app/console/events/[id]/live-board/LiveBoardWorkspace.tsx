"use client";

// 라이브 이벤트 현황 (owner 2026-12-22: 「라이브 진행」을 걷어 냈고, 「라이브 이벤트」 묶음은 이 한 화면이다 — 탭 막대 없음).
// 맨 위에 지금 행사 대형 화면과 참가자 휴대폰에 무엇이 떠 있는지 한 줄씩, 그 아래 준비된 이벤트 카드(종류·이름·상태).
// 카드를 누르면 「어느 화면에 띄울까요?」 팝업(여러 화면을 함께 고른다) → 「실행」 → 같은 팝업이 조작 패널이 된다(LaunchDialog).
// 「만들기」와 카드 아래 「설정」은 다른 화면으로 가지 않고 이 화면 위 팝업(EventEditor)으로 연다. 「삭제」는 삭제 확인 팝업으로 묻는다.
// 화면 연결(발표 화면 열기·주소 복사·연결한 스크린 상태)은 아래 접힌 상자에 둔다.

import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { useCallback, useEffect, useMemo, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { PlusIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import StatusPill from "../../../console-ui/StatusPill";
import ProgramTypeIcon from "../programs/ProgramIcons";
import { currentDisplayLabel } from "../live/live-schedule";
import { useScreensView } from "../programs/use-screens";
import { followingCount } from "../programs/screens-model";
import { connectionLabel } from "../screens-status/ScreensStatusWorkspace";
import {
  CARD_ICON, CARD_KIND_LABEL, CARD_STATE_LABEL, CREATE_CHOICES, boardCards, cardName, friendlyError, onAirCard, phonesCard, removeSpec,
  type BoardCard, type RemoveSpec,
} from "./live-board-model";
import EventEditor, { editorOf, type EditorKind, type EditorTarget } from "./EventEditor";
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
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const [removing, setRemoving] = useState<{ card: BoardCard; spec: RemoveSpec } | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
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

  const { model, source, workspace } = ready;
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const who = { role: model.role, userId: model.userId, memberships: model.memberships, eventId };
  const screenOn = model.features.includes("screen");
  const canRun = canWriteEvent(who, "module.status") && (!screenOn || canWriteEvent(who, "display.set"));
  const canManage = canWriteEvent(who, "module.save");
  const airCard = onAirCard(cards, source);
  const phoneCard = phonesCard(cards, source);
  const rawNow = currentDisplayLabel(model.display, model.displayOptions);
  const idle = model.display.type === "idle";
  const nowText = airCard ? (airCard.kind === "quiz" && model.display.type === "quizrank" ? `퀴즈 순위 · ${airCard.title}` : cardName(airCard))
    : idle ? "대기 화면 · 띄운 이벤트가 없습니다"
    : source.quizLive?.active && source.quizLive.phase === "INTRO" ? "퀴즈 시작 안내" : rawNow;
  const open = openKey ? cards.find((card) => card.key === openKey) ?? null : null;
  const createChoices = CREATE_CHOICES.filter((choice) => model.features.includes(choice.feature));

  async function confirmRemove() {
    if (!removing || removeBusy) return;
    const { card, spec } = removing;
    setRemoveBusy(true);
    try {
      for (const step of spec.steps) {
        if (!("command" in step)) continue;
        const outcome = await send(step.command, step.payload);
        if (!outcome.ok) { setMessage({ tone: "danger", text: friendlyError(outcome.status, outcome.code, outcome.message) }); return; }
      }
      if (openKey === card.key) setOpenKey(null);
      setMessage({ tone: "success", text: `‘${card.title}’${eulParticle(card.title)} 삭제했습니다.` });
    } finally {
      setRemoveBusy(false);
      setRemoving(null);
      refresh();
    }
  }

  return (
    <ConsolePage pageId="liveBoard" eventId={eventId} eventName={model.eventName || undefined}
      headerActions={canManage && createChoices.length ? (
        <ProductButton type="button" variant="primary" icon={<PlusIcon />} aria-haspopup="dialog" onClick={() => setCreating(true)} data-live-board-create="">만들기</ProductButton>
      ) : undefined}>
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
        {phoneCard ? (
          <p className={styles.phonesNow} data-live-board-phones="">
            <span className={styles.nowLabel}>지금 참가자 휴대폰</span>
            <strong className={styles.nowWhat}>{cardName(phoneCard)}</strong>
            <ProductButton type="button" variant="ghost" aria-haspopup="dialog" onClick={() => openCard(phoneCard.key)}>조작하기</ProductButton>
          </p>
        ) : null}
        {!canRun ? <ConsoleNotice tone="info" role="status">이 계정에는 진행 권한이 없어 조회만 할 수 있습니다. 필요하면 담당 행사 운영자에게 요청하세요.</ConsoleNotice> : null}
        <div aria-live="polite" aria-atomic="true">
          {message ? <ConsoleNotice tone={message.tone} role={message.tone === "danger" ? "alert" : "status"} action={{ label: "닫기", onClick: () => setMessage(null) }}>{message.text}</ConsoleNotice> : null}
        </div>

        {cards.length === 0 ? (
          <ConsoleEmptyState kind="empty" title="아직 준비된 라이브 이벤트가 없습니다"
            description="투표·퀴즈·경품 추첨 같은 이벤트를 만들면 여기에 카드로 올라오고, 누르면 바로 실행합니다."
            action={canManage && createChoices.length ? <ProductButton type="button" variant="primary" icon={<PlusIcon />} onClick={() => setCreating(true)}>라이브 이벤트 만들기</ProductButton> : undefined} />
        ) : (
          <ul className={styles.grid} aria-label="준비된 이벤트">
            {cards.map((card) => (
              <BoardCardItem key={card.key} card={card} onOpen={() => openCard(card.key)} onSettings={canManage && editorOf(card) ? () => setEditing(editorOf(card)) : undefined}
                onRemove={canManage && removeSpec(card, source) ? () => { const spec = removeSpec(card, source); if (spec) setRemoving({ card, spec }); } : undefined} />
            ))}
          </ul>
        )}

        <nav className={styles.manage} aria-label="라이브 이벤트 관리 화면" data-live-board-manage="">
          <ProductLink variant="ghost" href={`${base}/programs`}>전체 이벤트 목록</ProductLink>
          {model.features.includes("reward") ? <ProductLink variant="ghost" href={`${base}/rewards`}>경품 지급</ProductLink> : null}
          {screenOn ? <ProductLink variant="ghost" href={`${base}/screens-status`}>실시간 화면 보기</ProductLink> : null}
        </nav>

        {screenOn && model.eventSlug ? (
          <details className={styles.connect} data-live-board-connect="" open>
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
          following={screensRead.read === "ready" && screensRead.view ? followingCount(screensRead.view.screens) : 0}
          send={send} onChanged={refresh} onFollow={setOpenKey} onClose={() => setOpenKey(null)} drawRunSlot={drawRunSlot}
          replacing={{ main: airCard && airCard.key !== open.key ? airCard.title : undefined, phones: phoneCard && phoneCard.key !== open.key ? phoneCard.title : undefined }}
          onSettings={canManage && editorOf(open) ? () => { setOpenKey(null); setEditing(editorOf(open)); } : undefined}
          onLuckyDraw={canManage ? () => { setOpenKey(null); setEditing({ kind: "draw", key: null, lucky: true }); } : undefined} />
      ) : null}
      {editing ? (
        <EventEditor key={`${editing.kind}:${editing.key ?? "new"}`} target={editing} eventId={eventId} workspace={workspace} model={model} source={source} send={send}
          onChanged={refresh} onNotice={(value) => setMessage({ tone: "success", text: value })} onClose={() => { setEditing(null); refresh(); }}
          onDraw={() => setEditing({ kind: "draw", key: null, lucky: true })}
          onSaved={(value, launchKey) => { setEditing(null); setMessage({ tone: "success", text: value }); refresh(); if (launchKey) openCard(launchKey); }} />
      ) : null}
      {creating ? (
        <ConsoleDialog title="무엇을 만들까요?" onClose={() => setCreating(false)} footer={<ProductButton type="button" variant="ghost" onClick={() => setCreating(false)}>닫기</ProductButton>}>
          <div className={styles.createGroups} data-live-board-create-list="">
            {[...new Set(createChoices.map((choice) => choice.group))].map((group) => (
              <section key={group} className={styles.createGroup} aria-label={group}>
                <h3 className={styles.createGroupTitle}>{group}</h3>
                <ul className={styles.createList}>
                  {createChoices.filter((choice) => choice.group === group).map((choice) => (
                    <li key={choice.id}>
                      <button type="button" className={styles.createItem} data-create-kind={choice.id} onClick={() => { setCreating(false); setEditing({ kind: choice.id as EditorKind, key: null }); }}>
                        <ProgramTypeIcon type={choice.icon} small />
                        <span className={styles.pickText}>
                          <span className={styles.pickTitle}>{choice.label}</span>
                          <span className={styles.pickHint}>{choice.hint}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </ConsoleDialog>
      ) : null}
      {removing ? (
        <ConsoleConfirm presentation="dialog" tone="danger" dialogTitle="삭제 확인" summary={removing.spec.summary} confirmLabel="삭제" busy={removeBusy}
          onConfirm={() => void confirmRemove()} onCancel={() => { if (!removeBusy) setRemoving(null); }} />
      ) : null}
    </ConsolePage>
  );
}

function BoardCardItem({ card, onOpen, onSettings, onRemove }: { card: BoardCard; onOpen: () => void; onSettings?: () => void; onRemove?: () => void }) {
  const run = card.state === "ready" ? "실행" : "조작하기";
  return (
    <li className={styles.card} data-state={card.state} data-reach={card.reach} data-board-card={card.key}>
      <button type="button" className={styles.cardMain} aria-haspopup="dialog" onClick={onOpen}>
        <span className={styles.cardIcon}><ProgramTypeIcon type={CARD_ICON[card.kind]} state={card.state === "done" ? "done" : card.state === "ready" ? "prep" : "live"} /></span>
        {/* 이름이 종류와 같으면(「경품 추첨」·「럭키번호」) 같은 말을 두 번 적지 않는다. 자리는 그대로 둔다. */}
        <span className={styles.cardKind} aria-hidden={card.title === CARD_KIND_LABEL[card.kind] ? true : undefined}>{card.title === CARD_KIND_LABEL[card.kind] ? "\u00a0" : CARD_KIND_LABEL[card.kind]}</span>
        <span className={styles.cardTitle}>{card.title}</span>
        <span className={styles.cardDetail}>{card.detail}</span>
        <span className={styles.cardFoot}>
          <span className={styles.chip} data-state={card.state}>{CARD_STATE_LABEL[card.state]}</span>
          <span className={styles.cardRun}>{run}</span>
        </span>
      </button>
      <span className={styles.cardTools}>
        {onSettings ? <ProductButton type="button" variant="ghost" aria-label={`${card.title} 설정`} aria-haspopup="dialog" onClick={onSettings} data-board-settings="">설정</ProductButton> : null}
        {onRemove ? <ProductButton type="button" variant="ghost" className={styles.cardRemove} aria-label={`${card.title} 삭제`} aria-haspopup="dialog" onClick={onRemove} data-board-remove="">삭제</ProductButton> : null}
      </span>
    </li>
  );
}
