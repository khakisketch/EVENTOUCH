"use client";

// 경품 지급(시안 12): 추첨에 당첨됐거나 부스를 완주한 사람에게 경품을 건네고 「수령 처리」를 누른다.
// 먼저 풀어야 할 것(받을 사람 정하기, 참가 상태 확인)이 맨 위에 오고, 건넬 것과 끝난 것이 뒤따른다.
// 온 사람은 티켓 QR로 바로 찾는다: 「티켓 QR 찍기」의 카메라나, 이 화면 어디에서든 QR 스캐너로(owner 2026-12-29).

import { useCallback, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import ConsoleAvatar from "../../../console-ui/ConsoleAvatar";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { GiftIcon, SearchIcon, TicketIcon } from "../../../console-ui/ConsoleIcons";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import CountTabs from "../../../console-ui/CountTabs";
import FindField from "../../../console-ui/FindField";
import RowMenu, { type RowMenuItem } from "../../../console-ui/RowMenu";
import StatusPill from "../../../console-ui/StatusPill";
import PageNotices from "../PageNotices";
import { useBoardData, type BoardData } from "../live-board/use-board-data";
import { useMore } from "../use-more";
import { blockWords, findPrizes, prizeFactsOf, prizeWords, ticketOf, type Prize, type PrizeGroup } from "./reward-model";
import RewardSteps, { type RewardAt } from "./RewardSteps";
import TicketSteps, { type TicketAt } from "./TicketSteps";
import { useTicketScanner } from "./use-ticket-scanner";
import styles from "./rewards.module.css";

const POLL_MS = 60000;
/** 한 번에 그리는 줄 수. */
const PAGE = 50;
const FIND = "reward-find";
type Show = "all" | PrizeGroup;
/** 확인 필요와 취소는 있을 때만 고를 수 있다. */
const GROUPS: ReadonlyArray<{ key: PrizeGroup; label: string; rare?: boolean }> = [
  { key: "attention", label: "확인 필요", rare: true }, { key: "waiting", label: "지급 대기" }, { key: "received", label: "수령 완료" }, { key: "cancelled", label: "취소", rare: true },
];

export default function RewardsHome({ eventId }: { eventId: string }) {
  const { state, reload, stale } = useBoardData(eventId, "경품 받을 사람을 불러오지 못했습니다.", POLL_MS);
  if (state.kind === "ready") return <Ready key={eventId} eventId={eventId} data={state} stale={stale} reload={reload} />;
  return (
    <ConsolePage pageId="rewards" eventId={eventId}>
      {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="list" message="경품 받을 사람을 불러오고 있습니다." /> : <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={reload} />}
    </ConsolePage>
  );
}

function Ready({ eventId, data, stale, reload }: { eventId: string; data: Extract<BoardData, { kind: "ready" }>; stale: boolean; reload: () => void }) {
  const { model, event, workspace } = data;
  const facts = prizeFactsOf(event, workspace);
  const [picked, setPicked] = useState<Show>("all");
  const [find, setFind] = useState("");
  const shown = useMore(PAGE);
  const [at, setAt] = useState<RewardAt | null>(null);
  const [done, setDone] = useState("");
  const [ticket, setTicket] = useState<TicketAt | null>(null);
  const [warn, setWarn] = useState("");
  const holding = useRef(false);
  const hold = useCallback((on: boolean) => { holding.current = on; if (!on) setWarn(""); }, []);

  const archived = facts.stage === "ARCHIVED";
  const canEdit = !archived && canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, "reward.fulfill");
  const count = (group: PrizeGroup) => facts.prizes.filter((prize) => prize.group === group).length;
  const groups = GROUPS.filter((group) => !group.rare || count(group.key) > 0);
  const show: Show = groups.some((group) => group.key === picked) ? picked : "all";
  const found = findPrizes(facts.prizes, find);
  const list = show === "all" ? found : found.filter((prize) => prize.group === show);

  const ask = (what: RewardAt["do"], prize: Prize) => { setDone(""); setAt({ do: what, id: prize.id }); };
  const pick = (next: Show) => { setPicked(next); shown.reset(); };
  const visit = (next: TicketAt | null) => { setWarn(""); setTicket(next); };
  useTicketScanner(canEdit && !at, (code) => {
    if (ticket?.step === "found" && ticketOf(ticket.code) === ticketOf(code)) return;
    // 건넬 경품을 보이는 중이면 그 사람부터 끝낸다: 그냥 넘어가면 건네고도 「수령 처리」를 빠뜨린다.
    if (holding.current) { setWarn("이 사람부터 처리해 주세요. 건너뛰려면 창을 닫고 다시 찍으세요."); return; }
    setFind("");
    setDone("");
    visit({ step: "found", code, back: ticket ? ticket.step === "scan" || ticket.back : false });
  });

  /** 줄 오른쪽: 지금 할 일 하나(없으면 상태)와 나머지 ⋯. */
  const tools = (prize: Prize) => {
    const name = `${prize.owner}의 ${prize.prize}`;
    const press = (label: string, what: RewardAt["do"]) => <ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${name} ${label}`} data-reward-press={what} onClick={() => ask(what, prize)}>{label}</ProductButton>;
    const settled = prize.state === "received" || prize.state === "cancelled";
    const items: RowMenuItem[] = [
      { key: "history", label: "처리 기록", onSelect: () => ask("history", prize) },
      ...(canEdit && prize.state === "received" ? [{ key: "undo", label: "수령 취소", danger: true, onSelect: () => ask("undo", prize) }] : []),
      ...(canEdit && !settled ? [{ key: "cancel", label: "경품 취소", danger: true, onSelect: () => ask("cancel", prize) }] : []),
    ];
    return (
      <>
        {prize.state === "received" ? <StatusPill tone="ok" dot>수령 완료</StatusPill>
          : prize.state === "cancelled" ? <StatusPill>취소</StatusPill>
            : prize.state === "blocked" && prize.known ? <ProductLink variant="secondary" aria-label={`${prize.owner} 참가자 보기`} href={`/console/events/${encodeURIComponent(eventId)}/participants?query=${encodeURIComponent(prize.who)}`}>참가자 보기</ProductLink>
              : canEdit && prize.state === "hand" ? press("수령 처리", "receive")
                : canEdit && prize.state === "pick" ? press("받을 사람 정하기", "pick")
                  : <StatusPill tone={prize.group === "waiting" ? "wait" : "danger"}>{prize.group === "waiting" ? "지급 대기" : "확인 필요"}</StatusPill>}
        {items.length > 1 ? <RowMenu name={name} items={items} /> : <ProductButton type="button" variant="ghost" aria-haspopup="dialog" aria-label={`${name} 처리 기록`} onClick={() => ask("history", prize)}>기록</ProductButton>}
      </>
    );
  };

  const empty = () => {
    if (!facts.prizes.length) return <ConsoleEmptyState icon={<GiftIcon />} title="아직 경품 받을 사람이 없습니다" description="추첨에 당첨되거나 부스를 완주한 사람이 여기에 나옵니다." />;
    if (find.trim()) {
      return found.length ? <ConsoleEmptyState kind="filtered" icon={<SearchIcon />} title="여기에는 찾는 경품이 없습니다" description={`전체에서는 ${found.length.toLocaleString("ko-KR")}건을 찾았습니다.`} action={<ProductButton type="button" variant="secondary" onClick={() => pick("all")}>전체에서 보기</ProductButton>} />
        : <ConsoleEmptyState kind="filtered" icon={<SearchIcon />} title="찾는 경품이 없습니다" description="이름이나 소속, 경품 이름을 다시 확인해 주세요." action={<ProductButton type="button" variant="secondary" onClick={() => setFind("")}>검색어 지우기</ProductButton>} />;
    }
    return <ConsoleEmptyState icon={<GiftIcon />} title={show === "waiting" ? "지급할 경품이 남아 있지 않습니다" : "아직 받아 간 사람이 없습니다"} />;
  };

  return (
    <ConsolePage pageId="rewards" eventId={eventId} headerActions={canEdit ? (
      <ProductButton type="button" variant="primary" icon={<TicketIcon />} aria-haspopup="dialog" data-reward-scan="" onClick={() => { setDone(""); visit({ step: "scan" }); }}>티켓 QR 찍기</ProductButton>
    ) : undefined}>
      <PageNotices done={done} onClear={() => setDone("")} stale={stale} onReload={reload} archived={archived} locked={!canEdit && "수령 처리를 하려면"} />
      <div className={styles.page} data-rewards="">
        {facts.prizes.length ? (
          <div className={styles.bar}>
            <CountTabs ariaLabel="경품 상태" value={show} onChange={(key) => pick(key as Show)}
              items={[{ key: "all", label: "전체", count: facts.prizes.length }, ...groups.map((group) => ({ key: group.key, label: group.label, count: count(group.key) }))]} />
            <FindField id={FIND} label="참가자·소속·경품으로 찾기" placeholder="참가자·소속·경품 찾기" value={find} onValue={(value) => { setFind(value); shown.reset(); }} />
          </div>
        ) : null}
        {list.length ? (
          <ul ref={shown.list} className={styles.rows} aria-label="경품 받을 사람">
            {list.slice(0, shown.limit).map((prize) => {
              const block = blockWords(prize);
              return (
                <li key={prize.id} data-reward={prize.id} data-state={prize.state}>
                  <ConsoleAvatar name={prize.known || prize.company ? prize.who : "?"} size="lg" tone={prize.state === "cancelled" ? "neutral" : "wait"} />
                  <div className={styles.who}>
                    <p><b>{prize.who}</b>{prize.company && prize.company !== prize.who ? <small>{prize.company}</small> : null}</p>
                    <p className={styles.what}>{prizeWords(prize)}</p>
                    {block ? <p className={styles.block} data-todo={prize.state === "pick" || prize.state === "gift" || undefined}>{block}</p> : null}
                  </div>
                  <div className={styles.tools}>{tools(prize)}</div>
                </li>
              );
            })}
          </ul>
        ) : empty()}
        {list.length > shown.limit ? <ProductButton type="button" variant="secondary" className={styles.more} onClick={shown.more}>{`${(list.length - shown.limit).toLocaleString("ko-KR")}건 더 보기`}</ProductButton> : null}
      </div>
      {at ? <RewardSteps key={at.id} eventId={eventId} facts={facts} at={at} setAt={setAt} onChanged={reload} onDone={setDone} /> : null}
      {ticket && canEdit ? (
        <TicketSteps eventId={eventId} facts={facts} at={ticket} setAt={visit} warn={warn} onHold={hold} onChanged={reload} onDone={setDone}
          onFind={facts.prizes.length ? () => { visit(null); window.setTimeout(() => document.getElementById(FIND)?.focus(), 60); } : undefined} />
      ) : null}
    </ConsolePage>
  );
}
