"use client";

// 보낸 내역의 「자세히」·「이유 보기」 창. 맨 위에 지금 어떻게 됐는지 한 문장, 그 아래 까닭과 할 일, 보낸 때와 방법, 사람마다의 결과, 오른쪽에 보낸 모습이 있다.
// 되돌릴 수 없는 일은 이 창이 물러난 뒤 예·아니요 창이 묻는다: 창은 늘 하나만 떠 있고, 닫으면 이 창으로 돌아온다.
// 쓰기와 응답 확인은 페이지가 갖는다: 창을 닫아도 처리 결과 확인은 남는다.

import { useEffect, useRef, useState, type ReactNode } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import ProductLink from "../../../../../ui/ProductLink";
import ConsoleChoiceGroup from "../../../../console-ui/ConsoleChoiceGroup";
import ConsoleConfirm from "../../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../../console-ui/ConsoleDialog";
import ConsoleNotice from "../../../../console-ui/ConsoleNotice";
import FindField from "../../../../console-ui/FindField";
import StatusPill from "../../../../console-ui/StatusPill";
import { eventFileUrl } from "../../event-files";
import { useMore } from "../../use-more";
import messageLook from "../MessageScreens.module.css";
import { campaignActions, type CampaignActionInput } from "../shared/campaign-actions";
import { alimtalkDate, canReloadCampaign, eventVariables, previewMessageExample, type Campaign, type ProviderCheckAttempt } from "../shared/message-model";
import { filledWords, sentFacts, sentNotes, sentPeople, sentRow, sentStory } from "../shared/sent-model";
import { slotParts } from "../shared/slot-words";
import { AlimtalkCard } from "../templates/AlimtalkParts";
import LockedProviderReference from "./LockedProviderReference";
import RecipientChangeReview from "./RecipientChangeReview";
import styles from "./sent-history.module.css";

const PAGE = 10;

export type SentAsk = { title: string; summary: ReactNode; confirmLabel: string; cancelLabel?: string; danger?: boolean; busy: boolean };
export type SupplierCheck = {
  attempt: ProviderCheckAttempt | null;
  choice: "ACCEPTED" | "NOT_ACCEPTED" | "";
  asking: boolean;
  error: string | null;
  onOpen: (campaign: Campaign, participantId: string, name: string) => void;
  onChoose: (choice: "ACCEPTED" | "NOT_ACCEPTED" | "") => void;
  onAsk: () => void;
  onLater: () => void;
  onRun: (attempt: ProviderCheckAttempt) => void;
};

export default function SentDetail({ campaign, eventId, event, input, busyAction, autoReady, observedAt, notice, problem, ask, check, onClose, onStage, onConfirm, onCancelAsk, onSync, onCopy, onEdit, onRefresh }: {
  campaign: Campaign;
  eventId: string;
  /** 아직 나가지 않은 문구의 예에 채우는 행사 값. */
  event: { name: string; date: string; start?: string; end?: string; venue?: string };
  /** 목록의 줄과 같은 조건을 쓴다. */
  input: CampaignActionInput;
  busyAction: string | null;
  /** 서버가 예약을 스스로 보낼 수 있다. */
  autoReady: boolean;
  observedAt: string;
  notice: { message: string; kind: "success" | "warning" } | null;
  problem: string | null;
  ask: SentAsk | null;
  check: SupplierCheck;
  onClose: () => void;
  onStage: (kind: "retry" | "execute" | "cancel") => void;
  onConfirm: () => void;
  onCancelAsk: () => void;
  /** auto: 창을 열 때 저절로 묻는 것. */
  onSync: (campaign: Campaign, auto?: boolean) => void;
  onCopy: (campaign: Campaign) => void;
  onEdit: (campaign: Campaign) => void;
  onRefresh: () => void;
}) {
  // 도착 결과를 저절로 확인하지 않는 서버도 있다: 창을 열면 그 건만 한 번 묻는다(메시지는 나가지 않는다).
  const asked = useRef<Set<string>>(new Set());
  const askFor = campaign.status === "SENDING" && !campaign.genericTransport && !input.messagesLocked && !input.otherHistoryReceipt && busyAction === null && !ask
    && !input.syncAmbiguous && !input.retryAmbiguous && !input.cancelAmbiguous ? campaign.id : null;
  useEffect(() => {
    if (!askFor || asked.current.has(askFor)) return;
    asked.current.add(askFor);
    onSync(campaign, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askFor]);

  if (ask) return <ConsoleConfirm question={ask.title} summary={ask.summary} confirmLabel={ask.confirmLabel} cancelLabel={ask.cancelLabel} tone={ask.danger ? "danger" : undefined} busy={ask.busy} onConfirm={onConfirm} onCancel={onCancelAsk} />;

  const { blocked, messagesLocked, otherHistoryReceipt, retryAmbiguous, syncAmbiguous, cancelAmbiguous } = input;
  const actions = campaignActions(campaign, input);
  const row = sentRow(campaign, input, event);
  const reloadable = canReloadCampaign(campaign);
  const story = sentStory(campaign, { nowMs: input.nowMs, blocked, autoReady });
  const notes = sentNotes(campaign, { nowMs: input.nowMs, blocked, reloadable });
  const waiting = campaign.status === "SCHEDULED";
  /** 지금 보낼 수 없다: 까닭은 위에 적혀 있고, 풀리면 「지금 보내기」가 다시 나온다. */
  const held = !retryAmbiguous && (Boolean(blocked) || campaign.smsTextProblemCount > 0 || campaign.smsTextProblemUnknown);
  const canRetry = retryAmbiguous ? !waiting : campaign.status === "NEEDS_CONNECTION" && !row.broken;
  const canSync = !campaign.genericTransport && (campaign.status === "SENDING" || campaign.status === "PARTIAL");
  const again = "같은 요청 다시 시도";

  const footer = messagesLocked ? undefined : (
    <>
      {actions.canCancel ? (
        <ProductButton type="button" variant="destructive" aria-haspopup="dialog" disabled={actions.cancelDisabled} onClick={() => onStage("cancel")}>
          {busyAction === `cancel:${campaign.id}` ? "취소하는 중…" : cancelAmbiguous ? again : waiting ? "예약 취소" : "보내기 취소"}
        </ProductButton>
      ) : null}
      {canSync ? (
        <ProductButton type="button" variant="secondary" disabled={actions.writeDisabled || retryAmbiguous || cancelAmbiguous} onClick={() => onSync(campaign)}>
          {busyAction === `sync:${campaign.id}` ? "확인하는 중…" : syncAmbiguous ? again : "도착 결과 확인"}
        </ProductButton>
      ) : null}
      {waiting ? <ProductButton type="button" variant="secondary" aria-haspopup="dialog" disabled={actions.writeDisabled} onClick={() => onEdit(campaign)}>예약 고치기</ProductButton>
        : <ProductButton type="button" variant="secondary" disabled={actions.writeDisabled} onClick={() => onCopy(campaign)}>이 내용으로 새로 쓰기</ProductButton>}
      {held ? null : actions.canExecute ? (
        <ProductButton type="button" variant="primary" aria-haspopup="dialog" disabled={actions.executeDisabled} onClick={() => onStage("execute")}>
          {busyAction === `retry:${campaign.id}` ? "보내는 중…" : retryAmbiguous ? again : "지금 보내기"}
        </ProductButton>
      ) : canRetry ? (
        <ProductButton type="button" variant="primary" aria-haspopup="dialog" disabled={actions.writeDisabled || syncAmbiguous || cancelAmbiguous} onClick={() => onStage("retry")}>
          {busyAction === `retry:${campaign.id}` ? "보내는 중…" : retryAmbiguous ? again : "다시 보내기"}
        </ProductButton>
      ) : null}
    </>
  );

  return (
    <ConsoleDialog wide title={campaign.title} titleId={`campaign-detail-${campaign.id}`} busy={busyAction !== null} onClose={onClose} footer={footer}>
      <div className={styles.detail} data-sent-detail={campaign.id}>
        <div className={styles.told}>
          {notice ? <ConsoleNotice tone={notice.kind} role="status">{notice.message}</ConsoleNotice> : null}
          {problem ? <ConsoleNotice tone="danger" role="alert">{problem}</ConsoleNotice> : null}
          {row.unsure && !problem ? <ConsoleNotice tone="warning" role="status">앞서 누른 일이 처리됐는지 확인하지 못했습니다. 「{again}」를 눌러 주세요. 두 번 처리되지 않습니다.</ConsoleNotice> : null}
          {otherHistoryReceipt && !messagesLocked ? <ConsoleNotice tone="warning">다른 일의 처리 결과를 먼저 확인해야 누를 수 있습니다. 이 창을 닫으면 화면 위쪽에 있습니다.</ConsoleNotice> : null}
        </div>
        <div className={styles.facts}>
          <div className={styles.story} role="status">
            <StatusPill tone={row.pill.tone} dot>{row.pill.label}</StatusPill>
            {story ? <p>{story}</p> : null}
          </div>
          {notes.length ? (
            <ul className={styles.notes}>
              {notes.map((note) => (
                <li key={note.key}>{note.text}{note.link ? <> <ProductLink className={styles.link} href={`/console/events/${encodeURIComponent(eventId)}/participants${note.link === "tickets" ? "?ticket=review" : ""}`}>{note.link === "tickets" ? "티켓을 확인할 참가자 보기" : "참가자 명단 보기"}</ProductLink></> : null}</li>
              ))}
            </ul>
          ) : null}
          {blocked?.reason === "RECIPIENT_CHANGED" ? <RecipientChangeReview key={`${eventId}:${campaign.id}`} eventId={eventId} campaignId={campaign.id} observedAt={observedAt} onRefresh={onRefresh} /> : null}
          <dl className={styles.list}>{sentFacts(campaign).map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>
          <People campaign={campaign} locked={messagesLocked || otherHistoryReceipt || busyAction !== null} hidden={messagesLocked} check={check} />
        </div>
        <Look campaign={campaign} eventId={eventId} event={event} />
      </div>
    </ConsoleDialog>
  );
}

/** 받는 사람과 결과: 실패한 사람이 먼저다. 많으면 이름으로 찾는다. */
function People({ campaign, locked, hidden, check }: { campaign: Campaign; locked: boolean; /** 볼 수만 있다. */ hidden: boolean; check: SupplierCheck }) {
  const [query, setQuery] = useState("");
  const shown = useMore(PAGE);
  const people = sentPeople(campaign);
  const word = query.trim().normalize("NFKC").toLocaleLowerCase("ko-KR");
  const found = word ? people.filter((person) => person.name.normalize("NFKC").toLocaleLowerCase("ko-KR").includes(word)) : people;
  const generic = campaign.genericTransport;
  return (
    <section className={styles.receivers} aria-labelledby={`campaign-people-${campaign.id}`}>
      <h3 id={`campaign-people-${campaign.id}`}>받는 사람 {campaign.recipientIds.length.toLocaleString("ko-KR")}명</h3>
      {people.length > PAGE ? <FindField label="이름으로 찾기" placeholder="이름 찾기" value={query} onValue={(value) => { setQuery(value); shown.reset(); }} /> : null}
      {found.length ? (
        <ul ref={shown.list}>
          {found.slice(0, shown.limit).map((person) => (
            <li key={person.key} data-sent-person={person.id}>
              <div><b>{person.name}</b>{person.why ? <small>{person.why}</small> : null}</div>
              {person.when ? <time dateTime={person.delivery.at}>{person.when}</time> : null}
              {person.pill ? <StatusPill tone={person.pill.tone}>{person.pill.label}</StatusPill> : null}
              {generic && campaign.genericSubmissionUnconfirmed && campaign.genericAttemptActive !== false && person.delivery.status === "SENDING" ? <LockedProviderReference name={person.name} phone={person.delivery.snapshotPhone} reference={person.delivery.reference} /> : null}
              {generic && campaign.genericAttemptActive === false && person.delivery.status === "SENDING" && !person.delivery.manualProviderReview && !hidden && !(check.attempt?.payload.id === campaign.id && check.attempt.payload.participantId === person.id)
                ? <ProductButton id={`provider-check-trigger-${campaign.id}-${person.id}`} type="button" variant="ghost" disabled={Boolean(check.attempt) || locked} aria-label={`${person.name}님의 결과를 발송 업체에서 확인해 적기`} onClick={() => check.onOpen(campaign, person.id, person.name)}>업체에서 확인한 결과 적기</ProductButton> : null}
            </li>
          ))}
        </ul>
      ) : <p className={styles.quiet}>{word ? "찾는 이름이 없습니다." : "사람별 기록이 없습니다."}</p>}
      {found.length > shown.limit ? <ProductButton type="button" variant="secondary" onClick={shown.more}>{`${(found.length - shown.limit).toLocaleString("ko-KR")}명 더 보기`}</ProductButton> : null}
      {check.attempt?.payload.id === campaign.id ? <Checked attempt={check.attempt} check={check} busy={locked} /> : null}
    </section>
  );
}

/** 결과를 알려 주지 않는 발송 연결(일반 HTTP): 업체 화면에서 직접 본 결과를 적어 둔다. */
function Checked({ attempt, check, busy }: { attempt: ProviderCheckAttempt; check: SupplierCheck; busy: boolean }) {
  return (
    <section className={styles.checked} aria-label="업체에서 확인한 결과 적기">
      <h4 id="provider-check-heading" tabIndex={-1}>{attempt.name}님에게 간 것을 업체에서 확인하셨나요?</h4>
      <p>발송 업체가 받았는지 직접 본 것만 적어 주세요. 업체 목록에 없다는 것만으로는 안 받은 것이라고 할 수 없습니다. 메시지는 다시 나가지 않습니다.</p>
      <p>업체에서 찾을 번호 <code>{`${attempt.payload.id}:${attempt.payload.participantId}`}</code></p>
      <ConsoleChoiceGroup id="provider-check-outcome" label="업체에서 본 결과" value={check.choice} disabled={Boolean(attempt.uncertain) || busy} options={[{ value: "ACCEPTED", label: "업체가 받았음" }, { value: "NOT_ACCEPTED", label: "업체가 받지 않았음" }]}
        onChange={(value) => check.onChoose(value === "ACCEPTED" || value === "NOT_ACCEPTED" ? value : "")} />
      {check.error ? <p role="alert">{check.error}</p> : null}
      {attempt.uncertain ? <ProductButton type="button" variant="secondary" disabled={busy} onClick={() => check.onRun(attempt)}>같은 요청 다시 시도</ProductButton> : (
        <div>
          <ProductButton type="button" variant="ghost" disabled={busy} onClick={check.onLater}>나중에 적기</ProductButton>
          <ProductButton type="button" variant="secondary" aria-haspopup="dialog" disabled={!check.choice || busy} onClick={check.onAsk}>결과 적기</ProductButton>
        </div>
      )}
      {!attempt.uncertain && check.asking && check.choice ? (
        <ConsoleConfirm question={`${attempt.name}님의 것을 「업체가 ${check.choice === "ACCEPTED" ? "받았음" : "받지 않았음"}」으로 적을까요?`} summary="운영자가 직접 확인했다는 기록입니다. 휴대폰에 도착했다는 뜻은 아닙니다." confirmLabel="적기" busy={busy}
          onCancel={check.onLater} onConfirm={() => check.onRun({ ...attempt, payload: { ...attempt.payload, outcome: check.choice as "ACCEPTED" | "NOT_ACCEPTED" } })} />
      ) : null}
    </section>
  );
}

/** 보낸 모습. 아직 나가지 않은 것은 첫 사람의 이름을 넣어 보이고, 나간 것은 사람마다 다른 자리를 칠해 보인다(그때의 값은 기록에 없다). */
function Look({ campaign, eventId, event }: { campaign: Campaign; eventId: string; event: { name: string; date: string; start?: string; end?: string; venue?: string } }) {
  const [broken, setBroken] = useState(false);
  const kakao = campaign.channel === "ALIMTALK";
  const pending = campaign.status === "SCHEDULED" || campaign.status === "NEEDS_CONNECTION";
  const first = campaign.deliveries[0]?.name;
  const parts = slotParts(campaign.body, filledWords(campaign, event));
  const bubble = (
    <p className={messageLook.bubble}>
      {!campaign.body ? "남아 있는 내용이 없습니다."
        : pending ? previewMessageExample(campaign.body, event.name, kakao ? alimtalkDate(event.date) : event.date, first || undefined, { ...eventVariables(campaign.body, event), ...campaign.variables })
          : parts.map((part, index) => (part.slot ? <mark key={index}>{part.text}</mark> : part.text))}
    </p>
  );
  const each = !pending && parts.some((part) => part.slot);
  return (
    <figure className={styles.look} data-kakao={kakao || undefined}>
      <figcaption>{pending ? (first ? `${first}님에게는 이렇게 갑니다` : "받는 사람에게 이렇게 갑니다") : campaign.status === "CANCELLED" ? "보내려던 내용" : campaign.status === "SIMULATED" ? "연습한 내용" : "보낸 내용"}</figcaption>
      {campaign.imageFileId && !broken
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={eventFileUrl(eventId, campaign.imageFileId)} alt={`첨부 사진: ${campaign.imageName || "사진 1장"}`} onError={() => setBroken(true)} />
        : campaign.imageName || campaign.imageFileId ? <p className={styles.quiet}>{`첨부 사진: ${campaign.imageName || "사진 1장"}`}</p> : null}
      {kakao ? <AlimtalkCard buttons={campaign.buttons}>{bubble}</AlimtalkCard> : bubble}
      {each ? <p className={styles.quiet}>색칠한 자리에는 받는 사람마다 자기 것이 들어갑니다.</p> : null}
    </figure>
  );
}
