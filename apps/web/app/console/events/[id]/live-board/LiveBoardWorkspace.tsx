"use client";

// 이벤트 진행 (owner 2026-12-28): 만든 이벤트가 카드로 놓이고, 카드의 버튼 하나로 띄우고 진행하고 끝낸다.
// 만들기 → 어느 화면에 띄울까요? → 진행 → 내리기가 한 창에서 이어진다(EventFlow). 화면만 따로 다루는 메뉴나 상자는 두지 않는다.

import { useCallback, useEffect, useMemo, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { MonitorIcon, PlusIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import RowMenu, { type RowMenuItem } from "../../../console-ui/RowMenu";
import PageNotices from "../PageNotices";
import { placeWords, targetNames, tvState } from "../to-screen/to-screen-model";
import { useTvs, type Tvs } from "../to-screen/use-tvs";
import OpenTvWall from "../tvs/OpenTvWall";
import { wallTvs } from "../tvs/tv-wall-model";
import EventFlow, { flowFor, type Flow } from "./EventFlow";
import { boardCards, idOf, lookOf, removeSpec, shownTargets, type BoardCard, type BoardSource } from "./live-board-model";
import { KIND_LOOK } from "./kinds";
import { useBoardData } from "./use-board-data";
import styles from "./live-board.module.css";

const POLL_MS = 5000;
const FAILED = "이벤트를 불러오지 못했습니다.";

/** 참가가 확정된 사람 수. */
function confirmedPeople(workspace: Record<string, unknown>): number {
  const people = Array.isArray(workspace.participants) ? (workspace.participants as Array<Record<string, unknown> | null>) : [];
  return people.filter((person) => person && String(person.status ?? "").toUpperCase() === "APPROVED" && person.cancelled !== true && person.erased !== true).length;
}

export default function LiveBoardWorkspace({ eventId }: { eventId: string }) {
  const { state, reload, stale } = useBoardData(eventId, FAILED, POLL_MS);
  const tvs = useTvs(eventId);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [notice, setNotice] = useState("");
  const [wanted, setWanted] = useState<{ item: string } | "make" | null>(null);
  // 다른 화면에서 `?item=<카드 키>`로 오면 그 이벤트를, `?make=1`이면 만들기를 바로 연다(할 수 있는 사람인지 읽은 뒤에).
  useEffect(() => {
    const url = new URL(window.location.href);
    const item = url.searchParams.get("item");
    const make = url.searchParams.get("make");
    if (!item && !make) return;
    setWanted(item ? { item } : "make");
    url.searchParams.delete("item");
    url.searchParams.delete("make");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);
  const ready = state.kind === "ready" ? state : null;
  const cards = useMemo(() => (ready ? boardCards(ready.source, tvs.screens) : []), [ready, tvs.screens]);
  const stage = String(ready?.event.stage ?? "").toUpperCase();
  const archived = stage === "ARCHIVED";
  const may = (command: string) => ready !== null && !archived && canWriteEvent({ role: ready.model.role, userId: ready.model.userId, memberships: ready.model.memberships, eventId }, command);
  const canRun = may("module.status") && may("display.set");
  const canManage = may("module.save");
  const canLook = may("live.style.save");
  useEffect(() => {
    if (!wanted || !ready) return;
    setWanted(null);
    if (wanted === "make") { if (canManage) setFlow({ at: "make" }); return; }
    const card = cards.find((item) => item.key === wanted.item);
    // 카드의 버튼과 같은 조건: 진행할 수 없으면 끝난 이벤트의 결과만 연다.
    if (card && (canRun || card.state === "done")) setFlow(flowFor(card));
  }, [wanted, ready, cards, canRun, canManage]);
  const open = useCallback((next: Flow) => { setNotice(""); setFlow(next); }, []);

  if (state.kind === "loading") {
    return <ConsolePage pageId="liveBoard" eventId={eventId}><ConsoleStatePanel kind="loading" shape="cards" message="이벤트를 불러오고 있습니다." /></ConsolePage>;
  }
  if (!ready) {
    return (
      <ConsolePage pageId="liveBoard" eventId={eventId}>
        <ConsoleStatePanel kind="failed" message={state.kind === "failed" ? state.message : FAILED} reason={state.kind === "failed" ? state.reason : undefined} onRetry={reload} />
      </ConsolePage>
    );
  }

  const { model, source, workspace } = ready;
  const mainOn = Boolean(tvs.view?.main.connected) || source.display.type !== "idle" || tvs.screens.some((screen) => screen.follow);
  const lead = cards.find((card) => card.state === "onAir");
  const hasTvs = tvs.view !== null && wallTvs(tvs.view).length > 0;
  // 제목 옆에 버튼이 둘이면 휴대폰에서는 「라이브」 「만들기」로 줄여 적는다: 제목이 잘리지 않고 탭 자리도 다른 탭과 같다. 읽어 주는 이름은 그대로다.
  const tight = hasTvs && canManage && cards.length > 0;
  const make = <ProductButton type="button" variant={cards.length ? "secondary" : "primary"} icon={<PlusIcon />} className={tight ? styles.tight : undefined} aria-haspopup="dialog" onClick={() => open({ at: "make" })} data-live-board-create=""><span className={tight ? styles.long : undefined}>이벤트 </span>만들기</ProductButton>;
  const wall = hasTvs ? <OpenTvWall eventId={eventId} tight={tight} /> : null;
  return (
    <ConsolePage pageId="liveBoard" eventId={eventId} headerActions={wall || (canManage && cards.length) ? <>{wall}{canManage && cards.length ? make : null}</> : undefined}>
      <div className={styles.board} data-live-board="">
        <PageNotices done={notice} onClear={() => setNotice("")} stale={stale} onReload={reload} archived={archived} locked={!canRun && "진행하려면"} />
        {stage === "ENDED" && canRun ? <ConsoleNotice tone="info">끝난 행사라 TV에는 띄울 수 없습니다. 결과는 계속 볼 수 있습니다.</ConsoleNotice> : null}
        {cards.length === 0 ? (
          <ConsoleEmptyState kind="empty" title="아직 만든 이벤트가 없습니다" description={archived || stage === "ENDED" ? undefined : "추첨, 퀴즈, 투표를 만들면 TV와 참가자 휴대폰에 바로 띄울 수 있습니다."} action={canManage ? make : undefined} />
        ) : (
          <ul className={styles.grid} aria-label="이벤트">
            {cards.map((card) => <EventCard key={card.key} card={card} source={source} tvs={tvs} lead={card === lead} archived={archived} canRun={canRun} canManage={canManage} canLook={canLook} open={open} />)}
          </ul>
        )}
      </div>
      {flow ? (
        <EventFlow eventId={eventId} flow={flow} setFlow={setFlow} model={model} source={source} workspace={workspace} cards={cards} tvs={tvs} mainOn={mainOn} people={confirmedPeople(workspace)}
          ended={stage === "ENDED"} canRun={canRun} canSpin={may("draw.spin.start")} canManage={canManage} reload={reload} onNotice={setNotice} />
      ) : null}
    </ConsolePage>
  );
}

function EventCard({ card, source, tvs, lead, archived, canRun, canManage, canLook, open }: {
  card: BoardCard; source: BoardSource; tvs: Tvs; /** 화면마다 주황 버튼은 하나: 맨 앞의 나오는 이벤트에만 둔다. */ lead: boolean; /** 보관한 행사에서는 아무것도 진행되지 않는다. */ archived: boolean; canRun: boolean; canManage: boolean; canLook: boolean; open: (flow: Flow) => void;
}) {
  const shown = shownTargets(card, source, tvs.screens);
  const cut = tvs.list.filter((tv) => tvState(tv) !== "on" && shown.some((item) => item.kind === "screen" && item.id === tv.id));
  const steady = targetNames(shown.filter((item) => item.kind !== "screen" || !cut.some((tv) => tv.id === item.id)), tvs.screens);
  const look = KIND_LOOK[card.kind];
  const answers = card.kind !== "scene" && card.kind !== "rank" && card.kind !== "lucky" && card.kind !== "quiz";
  const items: RowMenuItem[] = [
    ...(canManage && card.kind !== "rank" && card.kind !== "lucky" ? [{ key: "edit", label: "고치기", onSelect: () => open(card.kind === "scene" ? { at: "scene", startId: idOf(card.key) } : { at: "edit", key: card.key }) }] : []),
    ...(canLook && lookOf(card, source) ? [{ key: "look", label: "화면 꾸미기", onSelect: () => open({ at: "look", key: card.key }) }] : []),
    ...(canRun && shown.length && (card.tv || card.phones) && card.state !== "done" ? [{ key: "where", label: "다른 화면에도 띄우기", onSelect: () => open({ at: "where", key: card.key }) }] : []),
    ...(answers && card.state !== "done" && card.now ? [{ key: "result", label: "결과 보기", onSelect: () => open({ at: "result", key: card.key }) }] : []),
    ...(canManage && removeSpec(card, source) ? [{ key: "remove", label: "지우기", danger: true, onSelect: () => open({ at: "delete", key: card.key }) }] : []),
  ];
  const press = card.state === "done" ? "결과 보기" : card.state === "ready" ? "화면에 띄우기" : "계속 진행";
  return (
    <li className={styles.card} data-state={card.state} data-board-card={card.key}>
      <div className={styles.cardTop}>
        <span className={styles.cardIcon} data-tone={look.tone} aria-hidden="true">{look.icon}</span>
        {items.length === 1 ? <ProductButton type="button" variant="ghost" aria-label={`${card.title} ${items[0].label}`} onClick={items[0].onSelect}>{items[0].label}</ProductButton> : <RowMenu name={card.title} items={items} />}
      </div>
      <h2 className={styles.cardTitle}>{card.title}</h2>
      <p className={styles.cardDetail}>{card.detail}</p>
      {steady.length || (card.now && !cut.length) ? <p className={styles.cardNow} data-on={steady.length ? "" : undefined}>{[steady.length ? `${placeWords(steady)}에 나오는 중` : archived ? "" : "진행 중", card.now].filter(Boolean).join(" · ")}</p> : null}
      {cut.length ? <p className={styles.cardNow} data-off="">{placeWords(cut.map((tv) => tv.name))} 연결 끊김</p> : null}
      {canRun || card.state === "done" ? (
        <ProductButton type="button" variant={lead ? "primary" : "secondary"} className={styles.cardPress} icon={card.state === "ready" ? <MonitorIcon /> : undefined} aria-haspopup="dialog" aria-label={`${card.title} ${press}`} data-board-press=""
          onClick={() => open(flowFor(card))}>{press}</ProductButton>
      ) : null}
    </li>
  );
}
