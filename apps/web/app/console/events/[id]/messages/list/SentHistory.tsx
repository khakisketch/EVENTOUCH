"use client";

// 보낸 내역(시안 08): 「알림톡 | 문자」로 나눈 표 하나. 줄에는 지금 할 것 하나만 버튼으로 보인다. 예약 취소·고치기와 사람별 결과는 「자세히」 창에 있고, 눌러야 나가는 예약만 「지금 보내기」가 앞에 온다.

import type { RefObject } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import ConsoleEmptyState from "../../../../console-ui/ConsoleEmptyState";
import ConsoleNotice from "../../../../console-ui/ConsoleNotice";
import CountTabs, { type CountTabItem } from "../../../../console-ui/CountTabs";
import FindField from "../../../../console-ui/FindField";
import RowMenu from "../../../../console-ui/RowMenu";
import { Seg } from "../../../../console-ui/Seg";
import StatusPill from "../../../../console-ui/StatusPill";
import type { CampaignActionInput } from "../shared/campaign-actions";
import type { Campaign } from "../shared/message-model";
import { sentListing, sentRow, type SentPick, type SentRow, type SentView } from "../shared/sent-model";
import styles from "./sent-history.module.css";

const count = (value: number): string => value.toLocaleString("ko-KR");
const FAMILY = { ALIMTALK: "알림톡", TEXT: "문자" } as const;

export default function SentHistory({ campaigns, event, view, onView, nowMs, blocked, inputOf, late, canWrite, lockReason, listRef, onOpen, onStage }: {
  campaigns: readonly Campaign[];
  event: { name: string; date: string };
  view: SentView;
  onView: (next: Partial<SentView>) => void;
  nowMs: number;
  blocked: ReadonlyMap<string, unknown>;
  inputOf: (campaign: Campaign) => CampaignActionInput;
  /** 시각이 지났는데 눌러야 나가는 예약. */
  late: readonly Campaign[];
  canWrite: boolean;
  lockReason: string | undefined;
  listRef: RefObject<HTMLTableSectionElement | null>;
  onOpen: (id: string) => void;
  onStage: (id: string, kind: "execute" | "cancel") => void;
}) {
  const { family, families, counts, found, shown, rest } = sentListing(campaigns, view, nowMs, blocked);
  const open = (next: Partial<SentView>) => onView({ limit: 10, ...next });

  if (!campaigns.length) return <ConsoleEmptyState title="아직 보낸 메시지가 없습니다" description={canWrite ? "「보내기」에서 첫 안내를 보내면 여기에 남습니다." : undefined} />;

  const chips: CountTabItem[] = [
    { key: "all", label: "전체", count: counts.all },
    { key: "scheduled", label: "예약", count: counts.scheduled },
    { key: "sent", label: "완료", count: counts.sent },
    { key: "failed", label: "실패·취소", count: counts.failed },
    ...(counts.attention || view.pick === "attention" ? [{ key: "attention", label: "확인 필요", count: counts.attention, tone: "wait" as const }] : []),
  ];

  const row = (campaign: Campaign, item: SentRow) => {
    const button = (label: string, press: () => void, disabled = false) => (
      <ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${item.title} ${label}`} disabled={disabled} title={disabled ? lockReason : undefined} onClick={press}>{label}</ProductButton>
    );
    return (
      <tr key={item.id} role="row" id={`campaign-${item.id}`} tabIndex={-1} data-history-row={campaign.status}>
        <th role="rowheader" scope="row" className={styles.name}>
          <b>{item.title}</b>
          {item.line || item.photo ? <small>{[item.photo ? "사진 문자" : "", item.line].filter(Boolean).join(" · ")}</small> : null}
        </th>
        <td role="cell" className={styles.people} data-history-count="">{item.people}</td>
        <td role="cell" className={styles.when} data-history-time="">{item.instant ? <time dateTime={item.instant}>{item.when}</time> : item.when}</td>
        <td role="cell" className={styles.state} data-history-status="">
          <StatusPill tone={item.pill.tone} dot>{item.pill.label}</StatusPill>
          {item.unsure ? <StatusPill tone="wait" dot>처리됐는지 확인 필요</StatusPill> : item.more ? <small>{item.more}</small> : null}
        </td>
        <td role="cell" className={styles.actions}>
          <div>
            {item.main === "send" ? button("지금 보내기", () => onStage(item.id, "execute"), item.sendDisabled) : button(item.main === "why" ? "이유 보기" : "자세히", () => onOpen(item.id))}
            {item.menu.length ? <RowMenu name={item.title} items={[
              { key: "look", label: "자세히", onSelect: () => onOpen(item.id) },
              { key: "cancel", label: "예약 취소", danger: true, disabled: item.cancelDisabled, onSelect: () => onStage(item.id, "cancel") },
            ]} /> : null}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className={styles.page} data-sent-history={family}>
      {late.length && view.pick !== "attention" ? (
        <ConsoleNotice tone="warning" role="status" roleOn="body" id="message-overdue-alert" action={{ label: "확인하기", onClick: () => open({ pick: "attention", query: "", channel: late[0].channel === "ALIMTALK" ? "ALIMTALK" : "TEXT" }) }}>
          {`예약 시각이 지났는데 아직 보내지 않은 메시지가 ${count(late.length)}건 있습니다. 「지금 보내기」를 눌러야 나갑니다.`}
        </ConsoleNotice>
      ) : null}
      <div className={styles.bar}>
        <Seg label="무엇으로 보냈는지" value={family} onChange={(channel) => open({ channel, pick: "all" })}
          options={families.map((one) => ({ value: one.value, name: `${FAMILY[one.value]} ${count(one.count)}`, note: one.value !== family && one.buckets.attention ? `확인 필요 ${count(one.buckets.attention)}` : undefined }))} />
        <FindField id="message-history-search" label="제목으로 찾기" placeholder="제목 찾기" value={view.query} onValue={(query) => open({ query })} />
      </div>
      <CountTabs ariaLabel="상태" value={view.pick} items={chips} onChange={(key) => open({ pick: key as SentPick })} />
      <span className="sr-only" role="status">{`${count(found)}건`}</span>
      {shown.length ? (
        <table role="table" className={styles.table} aria-label={`보낸 ${FAMILY[family]}`}>
          <thead role="rowgroup"><tr role="row">{["제목", "받는 사람", "보낸 때", "상태"].map((label) => <th key={label} role="columnheader" scope="col">{label}</th>)}<th role="columnheader" scope="col"><span className="sr-only">할 일</span></th></tr></thead>
          <tbody role="rowgroup" ref={listRef}>{shown.map((campaign) => row(campaign, sentRow(campaign, inputOf(campaign), event)))}</tbody>
        </table>
      ) : (
        <ConsoleEmptyState kind={counts.all ? "filtered" : "empty"} title={!counts.all ? `아직 보낸 ${FAMILY[family]}${family === "ALIMTALK" ? "이" : "가"} 없습니다` : view.query.trim() ? "찾는 제목이 없습니다" : view.pick === "attention" ? "확인할 메시지가 없습니다" : view.pick === "scheduled" ? "예약한 메시지가 없습니다" : view.pick === "failed" ? "실패하거나 취소한 메시지가 없습니다" : "조건에 맞는 메시지가 없습니다"}
          action={counts.all ? <ProductButton id="message-history-reset" type="button" variant="secondary" onClick={() => open({ pick: "all", query: "" })}>전체 보기</ProductButton> : undefined} />
      )}
      {rest ? <ProductButton id="campaign-history-more" type="button" variant="secondary" className={styles.more} onClick={() => onView({ limit: view.limit + 10 })}>{`이전 내역 더 보기 (${count(rest)})`}</ProductButton> : null}
    </div>
  );
}
