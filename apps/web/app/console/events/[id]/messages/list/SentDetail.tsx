"use client";

// 보낸 내역에서 누른 메시지(owner 시안 2026-12-29 1안). 예약이면 줄을 눌러 바로 고치고, 보낸 것이면 어떻게 됐는지와 실패한 사람·이유를 본다.
// 되돌릴 수 없는 일은 이 창이 물러난 뒤 예·아니요 창이 묻는다: 창은 늘 하나만 떠 있고, 닫으면 이 창으로 돌아온다.
// 쓰기와 응답 확인은 페이지가 갖는다: 창을 닫아도 처리 결과 확인은 남는다.

import { useEffect, useRef, useState, type ReactNode } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import ProductLink from "../../../../../ui/ProductLink";
import ConsoleChoiceGroup from "../../../../console-ui/ConsoleChoiceGroup";
import ConsoleConfirm from "../../../../console-ui/ConsoleConfirm";
import FindField from "../../../../console-ui/FindField";
import StepDialog, { type StepAction } from "../../../../console-ui/StepDialog";
import { StepLine } from "../../../../console-ui/StepParts";
import { eventFileUrl } from "../../event-files";
import { useMore } from "../../use-more";
import { campaignActions, type CampaignActionInput } from "../shared/campaign-actions";
import MessageLook from "../shared/MessageLook";
import { canReloadCampaign, type Campaign, type ProviderCheckAttempt } from "../shared/message-model";
import { brokenTime, canAskArrival, filledWords, oneReason, sentNotes, sentPeople, sentRow, sentWords, type SentNote, type SentPerson } from "../shared/sent-model";
import { subjectWords } from "../shared/slot-words";
import LockedProviderReference from "./LockedProviderReference";
import RecipientChangeReview from "./RecipientChangeReview";
import rows from "../shared/message-row.module.css";
import styles from "./sent-history.module.css";

const PAGE = 10;
const AGAIN = "같은 요청 다시 시도";
const NOTE_LINK: Record<NonNullable<SentNote["link"]>, string> = { tickets: "티켓을 확인할 참가자 보기", roster: "참가자 명단 보기", connect: "카카오 채널 연결하기", templates: "「템플릿 설정」 열기" };

export type SentAsk = { title: string; summary: ReactNode; confirmLabel: string; cancelLabel?: string; danger?: boolean; busy: boolean };
export type SentEdit = "who" | "when" | "fallback" | "fix";
export type SupplierCheck = {
  attempt: ProviderCheckAttempt | null;
  choice: "ACCEPTED" | "NOT_ACCEPTED" | "";
  asking: boolean;
  error: string | null;
  onOpen: (campaign: Campaign, participantId: string, name: string) => void;
  onChoose: (choice: "ACCEPTED" | "NOT_ACCEPTED" | "") => void;
  onAsk: () => void;
  /** 확인 창에서 돌아온다: 고른 것은 그대로다. */
  onBack: () => void;
  onLater: () => void;
  onRun: (attempt: ProviderCheckAttempt) => void;
};

export default function SentDetail({ campaign, eventId, event, everyone, input, busyAction, autoReady, alimtalkReady, observedAt, notice, problem, ask, check, canFix, onClose, onStage, onConfirm, onCancelAsk, onSync, onCopy, onEdit, onRefresh }: {
  campaign: Campaign;
  eventId: string;
  /** 문구의 자리에 채워 읽는 행사 값. */
  event: { name: string; date: string; start?: string; end?: string; venue?: string };
  /** 지금 참가 확정된 사람. */
  everyone: ReadonlySet<string>;
  /** 목록의 줄과 같은 조건을 쓴다. */
  input: CampaignActionInput;
  busyAction: string | null;
  /** 서버가 예약을 스스로 보낼 수 있다. */
  autoReady: boolean;
  /** 카카오 채널이 연결되어 있다. */
  alimtalkReady: boolean;
  observedAt: string;
  notice: { message: string; kind: "success" | "warning" } | null;
  problem: string | null;
  ask: SentAsk | null;
  check: SupplierCheck;
  /** 이 예약의 내용에 고칠 것이 있다(승인받은 알림톡에서 적은 칸이 없으면 없다). */
  canFix: boolean;
  onClose: () => void;
  onStage: (kind: "retry" | "execute" | "cancel") => void;
  onConfirm: () => void;
  onCancelAsk: () => void;
  /** auto: 창을 열 때 저절로 묻는 것. */
  onSync: (campaign: Campaign, auto?: boolean) => void;
  onCopy: (campaign: Campaign) => void;
  onEdit: (campaign: Campaign, step: SentEdit) => void;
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
  const noting = check.attempt?.payload.id === campaign.id ? check.attempt : null;
  if (noting && !noting.uncertain && check.asking && check.choice) {
    const outcome = check.choice;
    return <ConsoleConfirm question={`${noting.name}님의 것을 「업체가 ${outcome === "ACCEPTED" ? "받았음" : "받지 않았음"}」으로 적을까요?`} summary="운영자가 직접 확인했다는 기록입니다. 휴대폰에 도착했다는 뜻은 아닙니다." confirmLabel="적기" busy={busyAction !== null}
      onCancel={check.onBack} onConfirm={() => check.onRun({ ...noting, payload: { ...noting.payload, outcome } })} />;
  }

  const { blocked, messagesLocked, otherHistoryReceipt, retryAmbiguous, syncAmbiguous, cancelAmbiguous } = input;
  const actions = campaignActions(campaign, input);
  const row = sentRow(campaign, input, everyone);
  const waiting = campaign.status === "SCHEDULED";
  const editable = waiting && !actions.cancelDisabled && !actions.ambiguous;
  const { sub, facts } = sentWords(campaign, { nowMs: input.nowMs, blocked, autoReady, everyone, editable });
  const reloadable = canReloadCampaign(campaign);
  const notes = sentNotes(campaign, { nowMs: input.nowMs, blocked, reloadable, alimtalkReady });
  /** 지금 보낼 수 없다: 이유는 아래에 적혀 있고, 풀리면 「지금 보내기」가 다시 나온다. */
  const held = !retryAmbiguous && (Boolean(blocked) || campaign.smsTextProblemCount > 0 || campaign.smsTextProblemUnknown);
  const canRetry = retryAmbiguous ? !waiting : campaign.status === "NEEDS_CONNECTION" && !brokenTime(campaign);
  const syncing = busyAction === `sync:${campaign.id}`;

  const copy: StepAction = { label: "이 내용으로 새로 보내기", disabled: actions.writeDisabled, onPress: () => onCopy(campaign) };
  // 아무에게도 가지 않았으면 다음에 할 일은 새로 보내는 것이다.
  const afresh = campaign.status === "FAILED" && reloadable;
  const primary: StepAction | undefined = messagesLocked ? undefined : afresh ? copy : held ? undefined
    : actions.canExecute ? { label: retryAmbiguous ? AGAIN : "지금 보내기", disabled: actions.executeDisabled, onPress: () => onStage("execute") }
      : canRetry ? { label: retryAmbiguous ? AGAIN : "다시 보내기", disabled: actions.writeDisabled || syncAmbiguous || cancelAmbiguous, onPress: () => onStage("retry") } : undefined;
  const secondary: StepAction | undefined = messagesLocked ? undefined
    : actions.canCancel || cancelAmbiguous ? { label: cancelAmbiguous ? AGAIN : waiting ? "예약 취소" : "보내기 취소", disabled: actions.cancelDisabled, onPress: () => onStage("cancel") } : afresh ? undefined : copy;
  const link: StepAction | undefined = messagesLocked ? undefined
    : canAskArrival(campaign) || syncAmbiguous ? { label: syncing ? "도착했는지 확인하는 중…" : syncAmbiguous ? AGAIN : "도착 결과 확인", disabled: actions.writeDisabled || retryAmbiguous || cancelAmbiguous, onPress: () => onSync(campaign) }
      : actions.canCancel && !waiting ? copy : undefined;

  const warn = row.unsure ? `앞서 누른 일이 처리됐는지 확인하지 못했습니다. 「${AGAIN}」를 눌러 주세요. 두 번 처리되지 않습니다.`
    : otherHistoryReceipt && !messagesLocked ? "다른 일의 처리 결과를 먼저 확인해야 누를 수 있습니다. 이 창을 닫으면 화면 위쪽에 있습니다." : undefined;
  const kakao = campaign.channel === "ALIMTALK";
  const filled = filledWords(campaign, event);
  const people = sentPeople(campaign, input.nowMs);
  const trouble = people.filter((person) => person.pill?.tone === "danger" || person.pill?.tone === "wait").length;
  // 예약은 「받는 사람」 줄을 누르면 고른 사람이 보인다. 한 사람에게 보냈으면 이름과 결과가 위에 이미 있다(직접 확인해 적은 것만 따로 보인다).
  const why = oneReason(campaign);
  const said = people.length === 0 || (people.length === 1 && (!trouble || why !== "") && !people[0].delivery.manualProviderReview);
  const names = editable || said ? null : <People campaign={campaign} people={people} why={why} trouble={trouble} locked={messagesLocked || otherHistoryReceipt || busyAction !== null} hidden={messagesLocked} check={check} />;

  return (
    <StepDialog stepKey={`sent-${campaign.id}`} form={false} question={row.title} sub={<span aria-live="polite">{sub}</span>} busy={busyAction !== null && !syncing} error={problem ?? ""} warn={warn} onClose={onClose} primary={primary} secondary={secondary} link={link}>
      {notice ? <p className={styles.told} data-tone={notice.kind === "success" ? "ok" : "wait"} role="status">{notice.message}</p> : null}
      <div className={styles.facts} data-sent-detail={campaign.id}>
        {facts.map((fact) => <StepLine key={fact.key} label={fact.label} value={fact.value} onPress={editable && (fact.key === "who" || fact.key === "when" || fact.key === "fallback") ? () => onEdit(campaign, fact.key as SentEdit) : undefined} />)}
      </div>
      {notes.length ? (
        <ul className={styles.notes}>
          {notes.map((note) => (
            <li key={note.key}>{note.text}{note.link ? <> <ProductLink className={styles.link} href={note.link === "connect" ? "/console/team#team-operations" : note.link === "templates" ? `/console/events/${encodeURIComponent(eventId)}/messages/templates` : `/console/events/${encodeURIComponent(eventId)}/participants${note.link === "tickets" ? "?ticket=review" : ""}`}>{NOTE_LINK[note.link]}</ProductLink></> : null}</li>
          ))}
        </ul>
      ) : null}
      {blocked?.reason === "RECIPIENT_CHANGED" ? <RecipientChangeReview key={`${eventId}:${campaign.id}`} eventId={eventId} campaignId={campaign.id} observedAt={observedAt} onRefresh={onRefresh} /> : null}
      {trouble ? names : null}
      <MessageLook title={campaign.status === "CANCELLED" ? "보내려던 내용" : campaign.status === "SIMULATED" ? "연습한 내용" : undefined} kakao={kakao} subject={subjectWords(campaign.channel, campaign.title, campaign.body, filled)} body={campaign.body} filled={filled} buttons={campaign.buttons} empty="남아 있는 내용이 없습니다."
        photo={campaign.imageFileId ? eventFileUrl(eventId, campaign.imageFileId) : undefined} photoName={campaign.imageName} onEdit={editable && canFix ? () => onEdit(campaign, "fix") : undefined} />
      {trouble ? null : names}
    </StepDialog>
  );
}

/** 사람마다의 결과. 실패하거나 확인할 사람은 바로 보이고, 나머지는 누르면 나온다: 못 받았다는 사람을 이름으로 찾을 수 있다. */
function People({ campaign, people, why, trouble, locked, hidden, check }: { campaign: Campaign; people: readonly SentPerson[]; /** 위에 이미 적은 이유: 이름마다 되풀이하지 않는다. */ why: string; trouble: number; locked: boolean; /** 볼 수만 있다. */ hidden: boolean; check: SupplierCheck }) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const shown = useMore(PAGE);
  const panel = useRef<HTMLElement>(null);
  // 누른 버튼이 사라지므로 새로 나온 첫 줄(찾는 칸)로 초점을 옮긴다.
  useEffect(() => {
    if (!all) return;
    const row = panel.current?.querySelector<HTMLElement>("input, li");
    if (row && row.tagName === "LI") row.tabIndex = -1;
    row?.focus();
  }, [all]);
  const word = query.trim().normalize("NFKC").toLocaleLowerCase("ko-KR");
  const found = !all ? people.slice(0, trouble) : word ? people.filter((person) => person.name.normalize("NFKC").toLocaleLowerCase("ko-KR").includes(word)) : people;
  const generic = campaign.genericTransport;
  const more = found.length - shown.limit;
  return (
    <section ref={panel} className={styles.receivers} aria-label="받는 사람마다의 결과">
      {all && people.length > PAGE ? <FindField label="이름으로 찾기" placeholder="이름 찾기" value={query} onValue={(value) => { setQuery(value); shown.reset(); }} /> : null}
      {found.length ? (
        <ul ref={shown.list}>
          {found.slice(0, shown.limit).map((person) => (
            <li key={person.key} data-sent-person={person.id}>
              <div><b>{person.name}</b>{(person.why && person.why !== why) || person.when ? <small>{(person.why !== why && person.why) || <time dateTime={person.delivery.at}>{person.when}</time>}</small> : null}</div>
              {person.pill ? <span className={rows.state} data-tone={person.pill.tone}>{person.pill.label}</span> : null}
              {generic && campaign.genericSubmissionUnconfirmed && campaign.genericAttemptActive !== false && person.delivery.status === "SENDING" ? <LockedProviderReference name={person.name} phone={person.delivery.snapshotPhone} reference={person.delivery.reference} /> : null}
              {generic && campaign.genericAttemptActive === false && person.delivery.status === "SENDING" && !person.delivery.manualProviderReview && !hidden && !(check.attempt?.payload.id === campaign.id && check.attempt.payload.participantId === person.id)
                ? <ProductButton id={`provider-check-trigger-${campaign.id}-${person.id}`} type="button" variant="ghost" disabled={Boolean(check.attempt) || locked} aria-label={`${person.name}님의 결과를 발송 업체에서 확인해 적기`} onClick={() => check.onOpen(campaign, person.id, person.name)}>업체에서 확인한 결과 적기</ProductButton> : null}
            </li>
          ))}
        </ul>
      ) : word ? <p className={styles.quiet}>찾는 이름이 없습니다.</p> : null}
      {more > 0 ? <button type="button" className={styles.more} onClick={shown.more}>{`${more.toLocaleString("ko-KR")}명 더 보기`}</button>
        : !all && people.length > trouble ? <button type="button" className={styles.more} data-sent-people="" onClick={() => setAll(true)}>{`${trouble ? "나머지" : "받는 사람"} ${(people.length - trouble).toLocaleString("ko-KR")}명 보기`}</button> : null}
      {check.attempt?.payload.id === campaign.id ? <Checked attempt={check.attempt} check={check} busy={locked} /> : null}
    </section>
  );
}

/** 결과를 알려 주지 않는 발송 연결(일반 HTTP): 업체 화면에서 직접 본 결과를 적어 둔다. */
function Checked({ attempt, check, busy }: { attempt: ProviderCheckAttempt; check: SupplierCheck; busy: boolean }) {
  return (
    <section className={styles.checked} aria-label="업체에서 확인한 결과 적기">
      <h3 id="provider-check-heading" tabIndex={-1}>{attempt.name}님에게 간 것을 업체에서 확인하셨나요?</h3>
      <p>발송 업체가 받았는지 직접 본 것만 적어 주세요. 업체 목록에 없다는 것만으로는 안 받은 것이라고 할 수 없습니다. 메시지는 다시 나가지 않습니다.</p>
      <p>업체에서 찾을 번호 <code>{`${attempt.payload.id}:${attempt.payload.participantId}`}</code></p>
      <ConsoleChoiceGroup id="provider-check-outcome" label="업체에서 본 결과" value={check.choice} disabled={Boolean(attempt.uncertain) || busy} options={[{ value: "ACCEPTED", label: "업체가 받았음" }, { value: "NOT_ACCEPTED", label: "업체가 받지 않았음" }]}
        onChange={(value) => check.onChoose(value === "ACCEPTED" || value === "NOT_ACCEPTED" ? value : "")} />
      {check.error ? <p role="alert">{check.error}</p> : null}
      {attempt.uncertain ? <ProductButton type="button" variant="secondary" disabled={busy} onClick={() => check.onRun(attempt)}>{AGAIN}</ProductButton> : (
        <div>
          <ProductButton type="button" variant="ghost" disabled={busy} onClick={check.onLater}>나중에 적기</ProductButton>
          <ProductButton type="button" variant="secondary" aria-haspopup="dialog" disabled={!check.choice || busy} onClick={check.onAsk}>결과 적기</ProductButton>
        </div>
      )}
    </section>
  );
}
