"use client";

// 보낸 내역(owner 시안 2026-12-29 1안): 「알림톡 | 문자」 아래에 「보낼 예정」과 「보냄」. 줄을 누르면 팝업에서 보고 고친다. 줄에는 버튼이 없다.

import ConsoleEmptyState from "../../../../console-ui/ConsoleEmptyState";
import { ImageIcon, MessageIcon, TalkIcon } from "../../../../console-ui/ConsoleIcons";
import ConsoleNotice from "../../../../console-ui/ConsoleNotice";
import FindField from "../../../../console-ui/FindField";
import { Seg } from "../../../../console-ui/Seg";
import { useMore } from "../../use-more";
import type { CampaignActionInput } from "../shared/campaign-actions";
import MessageRow, { MessageGroup } from "../shared/MessageRow";
import type { Campaign } from "../shared/message-model";
import { sentListing, sentRow, type SentView } from "../shared/sent-model";
import styles from "./sent-history.module.css";

const PAGE = 10;
const count = (value: number): string => value.toLocaleString("ko-KR");
const FAMILY = { ALIMTALK: "알림톡", TEXT: "문자" } as const;

export default function SentHistory({ campaigns, everyone, view, onView, nowMs, blocked, inputOf, late, canWrite, freshId, onOpen }: {
  campaigns: readonly Campaign[];
  /** 지금 참가 확정된 사람. */
  everyone: ReadonlySet<string>;
  view: SentView;
  onView: (next: Partial<SentView>) => void;
  nowMs: number;
  blocked: ReadonlyMap<string, unknown>;
  inputOf: (campaign: Campaign) => CampaignActionInput;
  /** 시각이 지났는데 눌러야 나가는 예약. */
  late: readonly Campaign[];
  canWrite: boolean;
  /** 방금 이 화면에서 보내거나 예약한 것. */
  freshId: string;
  onOpen: (id: string) => void;
}) {
  const shown = useMore(PAGE);
  if (!campaigns.length) return <ConsoleEmptyState title="아직 보낸 메시지가 없습니다" description={canWrite ? "「메시지 보내기」로 첫 안내를 보내면 여기에 남습니다." : undefined} />;

  const { family, families, waiting, sent, searchable } = sentListing(campaigns, view, nowMs, blocked);
  const change = (next: Partial<SentView>) => { shown.reset(); onView(next); };
  const row = (campaign: Campaign) => {
    const item = sentRow(campaign, inputOf(campaign), everyone);
    const kakao = campaign.channel === "ALIMTALK", photo = campaign.channel === "MMS";
    return (
      <MessageRow key={item.id} id={`campaign-${item.id}`} press={{ "data-history-row": campaign.status }} go fresh={item.id === freshId} icon={kakao ? <TalkIcon /> : photo ? <ImageIcon /> : <MessageIcon />} tone={kakao ? "kakao" : "info"}
        title={<>{photo ? <span className="sr-only">사진 문자 </span> : null}{item.title}</>} state={item.pill} stateData={{ "data-history-status": "" }} onPress={() => onOpen(item.id)}
        note={<><span data-history-count="">{item.people} · </span><span data-history-time="">{item.instant ? <time dateTime={item.instant}>{item.when}</time> : item.when}</span></>} />
    );
  };
  const nothing = view.query.trim() ? "찾는 제목이 없습니다" : view.attention ? `확인할 ${FAMILY[family]}${family === "ALIMTALK" ? "이" : "가"} 없습니다` : `아직 보낸 ${FAMILY[family]}${family === "ALIMTALK" ? "이" : "가"} 없습니다`;

  return (
    <div className={styles.page} data-sent-history={family}>
      {late.length ? (
        <ConsoleNotice tone="warning" role="status" roleOn="body" id="message-overdue-alert" action={{ label: "확인하기", onClick: () => onOpen(late[0].id) }}>
          {`예약 시각이 지났는데 아직 보내지 않은 메시지가 ${count(late.length)}건 있습니다. 「지금 보내기」를 눌러야 나갑니다.`}
        </ConsoleNotice>
      ) : null}
      <div className={styles.bar}>
        <Seg label="무엇으로 보냈는지" value={family} onChange={(channel) => change({ channel, query: "" })}
          options={families.map((one) => ({ value: one.value, name: `${FAMILY[one.value]} ${count(one.count)}`, note: one.value !== family && one.attention ? `확인 필요 ${count(one.attention)}` : undefined }))} />
        {searchable || view.query ? <FindField id="message-history-search" label="제목으로 찾기" placeholder="제목 찾기" value={view.query} onValue={(query) => change({ query })} /> : null}
      </div>
      {view.attention ? <p className={styles.only}><span role="status">확인할 메시지만 보고 있습니다.</span><button id="message-history-all" type="button" onClick={() => change({ attention: false })}>모두 보기</button></p> : null}
      {waiting.length ? <MessageGroup id="scheduled-heading" title="보낼 예정">{waiting.map(row)}</MessageGroup> : null}
      {sent.length ? (
        <MessageGroup id="sent-heading" title="보냄" list={shown.list}
          after={sent.length > shown.limit ? <button id="campaign-history-more" type="button" className={styles.more} onClick={shown.more}>{`이전 내역 더 보기 (${count(sent.length - shown.limit)})`}</button> : null}>
          {sent.slice(0, shown.limit).map(row)}
        </MessageGroup>
      ) : null}
      {!waiting.length && !sent.length ? <ConsoleEmptyState title={nothing} /> : null}
    </div>
  );
}
