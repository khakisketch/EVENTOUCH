"use client";

// W16 발송 상세 드로어: 행에서 열린 개별 발송의 정보·결과·내용과
// 실행·재시도·결과 확인·취소·다시 작성을 한 곳에 둔다. 표 행에는
// 바로 실행 버튼을 두지 않는다(Q4). 쓰기·영수증 상태는 페이지 수준에
// 두고, 드로어는 표시와 콜백만 받는다(닫아도 영수증이 유지된다, K19).
// W20: 되돌릴 수 없는 동작의 확인은 실제 모달 하나다. 드로어를 내리고
// 모달을 올린 뒤 닫으면 드로어로 복귀한다(중첩 포커스 트랩 없음).

import { useEffect, useRef, type ReactNode } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import ProductLink from "../../../../../ui/ProductLink";
import ConsoleConfirm from "../../../../console-ui/ConsoleConfirm";
import ConsoleChoiceGroup from "../../../../console-ui/ConsoleChoiceGroup";
import ConsoleDialog from "../../../../console-ui/ConsoleDialog";
import ConsoleEmptyState from "../../../../console-ui/ConsoleEmptyState";
import ConsoleNotice from "../../../../console-ui/ConsoleNotice";
import StatusPill from "../../../../console-ui/StatusPill";
import LockedProviderReference from "./LockedProviderReference";
import RecipientChangeReview from "./RecipientChangeReview";
import {
  hasValidScheduledInstant,
} from "../../../../../../lib/message-attention";
import {
  type Campaign,
  canReloadCampaign,
  channelLabel,
  deliveryStatusLabel,
  eventOffsetLabel,
  formatDate,
  formatSavedSchedule,
  isOverdue,
  messageStatusLabel,
  campaignStatusView,
  deliveryStatusView,
  previewMessageExample,
  scheduleModeNotice,
  statusTone,
} from "../shared/message-model";
import { confirmLines } from "../shared/message-summary";
import styles from "../MessagingWorkspace.module.css";

type CampaignDetailDrawerProps = {
  campaign: Campaign | undefined;
  eventId: string;
  eventName: string;
  nowMs: number;
  observedAt: string;
  blockedById: ReadonlyMap<string, { id: string; reason: string; missing: number }>;
  messagesLocked: boolean;
  messagesLockReason: string | undefined;
  busyAction: string | null;
  otherHistoryReceipt: boolean;
  ambiguousRetryIds: readonly string[];
  ambiguousSyncIds: readonly string[];
  ambiguousCancelIds: readonly string[];
  providerCheck: { eventId: string; id: string; name: string; uncertain: boolean; payload: { id: string; participantId: string; outcome: "ACCEPTED" | "NOT_ACCEPTED"; expectedSubmissionId: string | null } } | null;
  providerCheckChoice: "ACCEPTED" | "NOT_ACCEPTED" | "";
  providerCheckConfirm: boolean;
  providerCheckError: string | null;
  notice: { message: string; kind: "success" | "warning" } | null;
  actionError: string | null;
  // Irreversible-action confirm is an actual modal (W20): it replaces the
  // confirm inside the drawer instead of stacking a second dialog on top,
  // so Esc closes one surface and Tab never double-traps.
  confirm: { kind: "retry" | "execute" | "cancel"; title: string; summary: ReactNode; confirmLabel: string; cancelLabel?: string; busy: boolean } | null;
  onClose: () => void;
  onStageHistory: (kind: "retry" | "execute" | "cancel") => void;
  onConfirmHistory: () => void;
  onCancelConfirm: () => void;
  onSync: (campaign: Campaign) => void;
  onCopy: (campaign: Campaign) => void;
  onEditReservation: (campaign: Campaign) => void;
  onRefresh: () => void;
  onOpenProviderCheck: (campaign: Campaign, participantId: string, name: string) => void;
  onChooseProviderCheck: (choice: "ACCEPTED" | "NOT_ACCEPTED" | "") => void;
  onConfirmProviderCheck: () => void;
  onDeferProviderCheck: () => void;
  onRetryProviderCheck: (attempt: { eventId: string; id: string; name: string; uncertain: boolean; payload: { id: string; participantId: string; outcome: "ACCEPTED" | "NOT_ACCEPTED"; expectedSubmissionId: string | null } }) => void;
};

// The drawer re-opens on the same record after a refresh (K19: receipts
// survive the drawer), so the caller keeps the id and derives the record.
export default function CampaignDetailDrawer({
  campaign,
  eventId,
  eventName,
  nowMs,
  observedAt,
  blockedById,
  messagesLocked,
  messagesLockReason,
  busyAction,
  otherHistoryReceipt,
  ambiguousRetryIds,
  ambiguousSyncIds,
  ambiguousCancelIds,
  providerCheck,
  providerCheckChoice,
  providerCheckConfirm,
  providerCheckError,
  notice,
  actionError,
  confirm,
  onClose,
  onStageHistory,
  onConfirmHistory,
  onCancelConfirm,
  onSync,
  onCopy,
  onEditReservation,
  onRefresh,
  onOpenProviderCheck,
  onChooseProviderCheck,
  onConfirmProviderCheck,
  onDeferProviderCheck,
  onRetryProviderCheck,
}: CampaignDetailDrawerProps) {
  // 자동 결과 확인이 꺼진 서버에서도 발송 상세를 열면 그 건만 한 번 조회한다(실발송 없음, 같은 message.sync 경로).
  const autoSynced = useRef<Set<string>>(new Set());
  const autoSyncId = campaign && !campaign.genericTransport && campaign.status === "SENDING" && !messagesLocked &&
    !otherHistoryReceipt && busyAction === null && !confirm && !ambiguousSyncIds.includes(campaign.id) &&
    !ambiguousRetryIds.includes(campaign.id) && !ambiguousCancelIds.includes(campaign.id) ? campaign.id : null;
  useEffect(() => {
    if (!campaign || !autoSyncId || autoSynced.current.has(autoSyncId)) return;
    autoSynced.current.add(autoSyncId);
    onSync(campaign);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSyncId]);
  const staged = campaign && confirm ? { campaign, confirm } : null;
  if (staged) {
    // W20 irreversible-action modal: the drawer steps down while the confirm
    // is up, so only one dialog traps focus. Closing the modal returns the
    // operator to the drawer row.
    return (
      <ConsoleDialog title={staged.confirm.title} onClose={onCancelConfirm} busy={staged.confirm.busy}>
        <ConsoleConfirm
          summary={staged.confirm.summary}
          confirmLabel={staged.confirm.confirmLabel}
          cancelLabel={staged.confirm.cancelLabel}
          busy={staged.confirm.busy}
          onConfirm={onConfirmHistory}
          onCancel={onCancelConfirm}
        />
      </ConsoleDialog>
    );
  }
  if (!campaign) return null;
  const blocked = blockedById.get(campaign.id);
  const recipientChanged = blocked?.reason === "RECIPIENT_CHANGED";
  const charsetBlocked = blocked?.reason === "SMS_CHARSET_UNSUPPORTED" || blocked?.reason === "SMS_CHARSET_REVIEW_UNAVAILABLE" || campaign.smsTextProblemCount > 0 || campaign.smsTextProblemUnknown;
  const resultMatchUnconfirmed = campaign.deliveries.some(delivery => delivery.resultMatchUnconfirmed);
  const reloadable = canReloadCampaign(campaign);
  const invalidSchedule = (campaign.status === "SCHEDULED" || Boolean(campaign.scheduled)) && !hasValidScheduledInstant(campaign.scheduled);
  const canSync = !campaign.genericTransport && (campaign.status === "SENDING" || campaign.status === "PARTIAL");
  const canCancel = campaign.status === "SCHEDULED" || campaign.status === "NEEDS_CONNECTION";
  const retryAmbiguous = ambiguousRetryIds.includes(campaign.id);
  const canRetry = retryAmbiguous ? campaign.status !== "SCHEDULED" : campaign.status === "NEEDS_CONNECTION" && !invalidSchedule;
  const due = hasValidScheduledInstant(campaign.scheduled) && Date.parse(campaign.scheduled) <= nowMs;
  const canExecute = campaign.status === "SCHEDULED" && (due || retryAmbiguous);
  const syncAmbiguous = ambiguousSyncIds.includes(campaign.id);
  const cancelAmbiguous = ambiguousCancelIds.includes(campaign.id);
  const overdue = campaign.status === "SCHEDULED" && isOverdue(campaign, nowMs);
  const writeDisabled = busyAction !== null || messagesLocked || otherHistoryReceipt;

  return (
    <ConsoleDialog presentation="drawer" title="메시지 상세" titleId={`campaign-detail-${campaign.id}`}
      busy={busyAction !== null} onClose={onClose}
      footer={<>
        <span className={styles.detailClose}><ProductButton type="button" variant="ghost" disabled={busyAction !== null} onClick={onClose}>닫기</ProductButton></span>
          {canExecute ? (
            <ProductButton type="button" variant="secondary" disabled={writeDisabled || syncAmbiguous || cancelAmbiguous || (Boolean(blocked) && !retryAmbiguous)} aria-describedby={blocked ? `campaign-blocked-${campaign.id}` : undefined} title={messagesLocked ? messagesLockReason : blocked && !retryAmbiguous ? "사유를 확인하고 해결한 뒤 상태를 새로고침하세요." : undefined} onClick={() => onStageHistory("execute")}>
              {busyAction === `retry:${campaign.id}` ? "실행 중…" : retryAmbiguous ? "같은 요청 다시 시도" : "발송 실행"}
            </ProductButton>
          ) : null}
          {canRetry ? (
            <ProductButton type="button" variant="secondary" disabled={writeDisabled || syncAmbiguous || cancelAmbiguous || ((Boolean(blocked) || charsetBlocked) && !retryAmbiguous)} aria-describedby={blocked ? `campaign-blocked-${campaign.id}` : undefined} title={messagesLocked ? messagesLockReason : blocked && !retryAmbiguous ? "사유를 확인하고 해결한 뒤 상태를 새로고침하세요." : undefined} onClick={() => onStageHistory("retry")}>
              {busyAction === `retry:${campaign.id}` ? "재시도 중…" : retryAmbiguous ? "같은 요청 다시 시도" : "재시도"}
            </ProductButton>
          ) : null}
          {canSync ? (
            <ProductButton type="button" variant="ghost" disabled={writeDisabled || retryAmbiguous || cancelAmbiguous} title={messagesLocked ? messagesLockReason : undefined} onClick={() => onSync(campaign)}>
              {busyAction === `sync:${campaign.id}` ? "확인 중…" : syncAmbiguous ? "같은 요청 다시 확인" : "결과 새로고침"}
            </ProductButton>
          ) : null}
          {canCancel ? (
            <ProductButton type="button" variant="destructive" disabled={writeDisabled || retryAmbiguous || syncAmbiguous || (blocked?.reason === "AUDIT_UNAVAILABLE" && !cancelAmbiguous)} title={messagesLocked ? messagesLockReason : blocked?.reason === "AUDIT_UNAVAILABLE" && !cancelAmbiguous ? "행사 활동 기록을 확인한 뒤 취소할 수 있습니다." : undefined} aria-describedby={blocked && blocked.reason === "AUDIT_UNAVAILABLE" ? `campaign-blocked-${campaign.id}` : undefined} onClick={() => onStageHistory("cancel")}>
              {busyAction === `cancel:${campaign.id}` ? "취소 중…" : cancelAmbiguous ? "같은 요청 다시 시도" : campaign.status === "SCHEDULED" ? "예약 취소" : "발송 취소"}
            </ProductButton>
          ) : null}
          {campaign.status === "SCHEDULED" ? (
            <ProductButton type="button" variant="ghost" disabled={writeDisabled || otherHistoryReceipt} title={messagesLocked ? messagesLockReason : "기존 예약을 취소한 뒤 다시 작성합니다(서버에 수정 명령이 없음)"} onClick={() => onEditReservation(campaign)}>예약 수정</ProductButton>
          ) : reloadable ? (
            <ProductButton type="button" variant="secondary" disabled={writeDisabled || otherHistoryReceipt} title={messagesLocked ? messagesLockReason : undefined} onClick={() => onCopy(campaign)}>내용·대상 불러오기</ProductButton>
          ) : (
            <ProductButton type="button" variant={canExecute || canRetry || canSync || canCancel ? "ghost" : "primary"} disabled={writeDisabled || otherHistoryReceipt} title={messagesLocked ? messagesLockReason : "내용만 가져오고 받는 사람은 비운다"} onClick={() => onCopy(campaign)}>이 내용으로 새로 작성</ProductButton>
          )}
      </>}>
      <div className={styles.detailBody}>
        {notice ? <ConsoleNotice tone={notice.kind} role="status">{notice.message}</ConsoleNotice> : null}
        {actionError ? <ConsoleNotice tone="danger" role="alert">{actionError}</ConsoleNotice> : null}
        <p className={styles.detailStatusRow} role="status">
          <StatusPill tone={resultMatchUnconfirmed ? "wait" : statusTone(campaign.status)}>
            {campaign.submissionUnconfirmed ? "공급사 접수 미확인" : resultMatchUnconfirmed ? "수신자 결과 확인 필요" : campaign.status === "SENT" && campaign.providerKind !== "solapi" ? "발송 기록 · 전달 근거 미확인" : messageStatusLabel(campaign.status)}
          </StatusPill>
          {!campaign.submissionUnconfirmed && !resultMatchUnconfirmed ? campaignStatusView(campaign.status).sub ? <span className={styles.campaignHint}>{campaignStatusView(campaign.status).sub}</span> : null : null}
          {overdue ? <StatusPill tone="wait">{campaign.simulate ? "실행 시점 지남·수동 실행 필요" : "실행 시점 지남·상태 확인"}</StatusPill> : null}
        </p>
        <h3 className={styles.detailTitle}>{campaign.title}</h3>
        <dl className={styles.detailFacts}>
          <div><dt>보내는 방법</dt><dd>{channelLabel(campaign.channel)} · {campaign.scheduled ? (campaign.scheduleMode === "AUTO" && !campaign.simulate ? "예약(자동 실행)" : "예약(수동 실행)") : campaign.simulate ? "모의" : "즉시"}</dd></div>
          <div><dt>요청 시각</dt><dd>{formatDate(campaign.at)}</dd></div>
          {campaign.scheduled || campaign.status === "SCHEDULED" ? <div><dt>예약 시각</dt><dd>{formatSavedSchedule(campaign.scheduled)}</dd></div> : null}
          {campaign.scheduleAnchor ? <div><dt>예약 기준</dt><dd>{eventOffsetLabel(campaign.scheduleAnchor)} · 행사 날짜가 바뀌면 함께 이동</dd></div> : null}
          {campaign.imageName ? <div><dt>첨부 이미지</dt><dd>{campaign.imageName}</dd></div> : null}
          {campaign.attempts > 1 ? <div><dt>시도</dt><dd>{campaign.attempts}회</dd></div> : null}
        </dl>
        {campaign.scheduleFollow === "MOVED" ? <p className={styles.campaignHint} role="note">행사 날짜가 바뀌어 예약 시각을 함께 옮겼습니다. 위 예약 시각을 확인하세요.</p> : null}
        {campaign.scheduleFollow === "CANCELLED_PAST" && campaign.status === "CANCELLED" ? <p className={styles.campaignHint} role="note">행사 날짜가 바뀌어 새 예약 시각이 이미 지났기 때문에 발송하지 않고 취소했습니다. 필요하면 새로 예약하세요.</p> : null}
        {campaign.status === "SCHEDULED" && campaign.simulate ? <p className={styles.campaignHint}>모의 예약·전달 없음. 직접 실행 필요.</p> : null}
        {campaign.status === "SCHEDULED" && !campaign.simulate && campaign.scheduleMode !== "AUTO" && !overdue ? <p className={styles.campaignHint}>예약됨 · 직접 실행 필요.</p> : null}
        {["SCHEDULED", "NEEDS_CONNECTION"].includes(campaign.status) && invalidSchedule ? <p className={styles.campaignHint} role="note">예약 시각 확인 필요.</p> : null}
        {blocked ? <p className={styles.campaignHint} role="note" id={`campaign-blocked-${campaign.id}`}>
          {recipientChanged
            ? "수신자의 이름·참가 상태·그룹·연락처가 달라졌거나 확인할 수 없습니다. 기존 요청을 취소한 뒤 내용·대상을 불러와 다시 검토하세요."
            : blocked.reason === "LUCKY_NUMBER_MISSING"
            ? `수신자 ${blocked.missing}명의 럭키번호가 배정되지 않았습니다. 번호를 배정한 뒤 다시 확인하세요.`
            : blocked.reason === "TICKET_UNAVAILABLE"
            ? `티켓을 사용할 수 없는 수신자가 ${blocked.missing}명입니다. 티켓을 확인한 뒤 다시 실행하세요.`
            : blocked.reason === "TICKET_RECIPIENTS_UNAVAILABLE" ? "수신자와 티켓 상태를 확인할 수 없습니다. 기존 요청을 취소하고 대상을 다시 선택하세요."
            : blocked.reason === "SMS_CHARSET_UNSUPPORTED" ? `수신자 ${blocked.missing}명의 문자에 지원하지 않는 문자 또는 제어문자가 있습니다. ${campaign.status === "SCHEDULED" ? "예약을 취소한 뒤 안전하게 확인된 경우에만 내용·대상을 불러올 수 있습니다." : "기존 발송 요청의 내용을 확인하고, 접수 여부가 불확실하면 공급사에서 먼저 확인하세요."}`
            : blocked.reason === "SMS_CHARSET_REVIEW_UNAVAILABLE" ? "수신자별 문자 내용을 확인할 수 없습니다. 기존 내용을 확인하고 운영 담당자와 대상을 다시 확인하세요. 접수 여부가 불확실하면 공급사에서 먼저 확인하세요."
            : blocked.reason === "AUDIT_UNAVAILABLE" ? "행사 활동 기록을 확인할 수 없어 예약 발송과 취소를 할 수 있습니다. 조직 관리자에게 문의하세요."
            : blocked.reason === "INVALID_SCHEDULE" ? "예약 시각을 확인할 수 없습니다. 예약을 취소하고 다시 등록하세요."
            : blocked.reason === "NO_PUBLIC_ORIGIN" ? "티켓 링크의 공개 주소가 설정되지 않았습니다. 운영 담당자에게 공개 주소 설정을 요청하세요."
            : "발송을 실행하기 전 확인이 필요합니다. 발송 상태를 확인하고 운영 담당자에게 문의하세요."}
          {blocked.reason === "TICKET_UNAVAILABLE" || blocked.reason === "TICKET_RECIPIENTS_UNAVAILABLE" ? <> <ProductLink variant="secondary" href={`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`}>티켓 확인이 필요한 참가자 보기</ProductLink></> : null}
        </p> : null}
        {!campaign.simulate && ["SCHEDULED", "NEEDS_CONNECTION"].includes(campaign.status) && !campaign.recipientRoutingReviewed && !blocked ? <p className={styles.campaignHint} role="note">이전 발송 요청은 예약 당시의 참가 상태와 그룹을 확인할 수 없어 변경 여부를 자동으로 비교하지 않습니다. {campaign.status === "SCHEDULED" && campaign.scheduleMode === "AUTO" ? "자동 실행 시에도 이 비교 없이 발송될 수 있으므로 참가자 명단을 확인하세요." : "발송 실행 전에 참가자 명단을 직접 확인하세요."} <ProductLink variant="secondary" href={`/console/events/${encodeURIComponent(eventId)}/participants`}>참가자 명단 보기</ProductLink></p> : null}
        {recipientChanged ? <RecipientChangeReview key={`${eventId}:${campaign.id}`} eventId={eventId} campaignId={campaign.id} observedAt={observedAt} onRefresh={onRefresh} /> : null}
        {["SCHEDULED", "NEEDS_CONNECTION"].includes(campaign.status) && invalidSchedule ? (
          <p className={styles.campaignHint} role="note">예약 날짜 또는 시간대를 확인할 수 없습니다. {campaign.status === "SCHEDULED" ? "예약" : "발송 요청"}을 취소한 뒤 시각을 확인하여 다시 등록하세요.</p>
        ) : null}
        {campaign.status === "SCHEDULED" && !due && !blocked && hasValidScheduledInstant(campaign.scheduled) ? (
          <p className={styles.campaignHint}>
            {campaign.simulate
              ? "예약 시각 이후 발송 실행을 눌러야 기록됩니다. 실행해도 수신자에게 전달되지 않습니다."
              : scheduleModeNotice(campaign.scheduleMode)}
          </p>
        ) : null}
        {campaign.status === "SCHEDULED" && overdue && !blocked ? (
          <p className={styles.campaignHint}>
            {campaign.simulate
              ? "예약 시각이 지났습니다. 발송 실행을 눌러 모의 기록을 남기세요. 실행해도 수신자에게 전달되지 않습니다."
              : campaign.scheduleMode === "AUTO" ? "예약 시각이 지났습니다. 발송 상태와 자동 실행 설정을 확인하세요." : "예약 시각이 지났습니다. 발송 실행을 눌러 주세요."}
          </p>
        ) : null}
        <section className={styles.detailSection}>
        <h4 className={styles.detailHeading}>받는 사람 {campaign.recipientIds.length}명</h4>
        {["SENDING", "ACCEPTED", "SENT", "PARTIAL", "FAILED"].includes(campaign.status) && campaign.deliveries.length ? (
          <p className={styles.campaignHint}>
            {!campaign.genericTransport && campaign.acceptedCount !== null ? `공급사 접수 ${campaign.acceptedCount}명 · ` : ""}
            {campaign.genericTransport ? `공급사 접수 ${campaign.deliveries.filter(delivery => delivery.status === "ACCEPTED").length}명 · 미접수 ${campaign.deliveries.filter(delivery => delivery.status === "FAILED").length}명 · 접수 미확인 ${campaign.deliveries.filter(delivery => delivery.status === "SENDING").length}명.` : `${campaign.providerKind === "solapi" ? "도착 완료" : "전달 근거 미확인"} ${campaign.deliveries.filter(delivery => delivery.status === "SENT").length}명 · 실패 ${campaign.deliveries.filter(delivery => delivery.status === "FAILED").length}명 · 도착 확인 중 ${campaign.deliveries.filter(delivery => delivery.status !== "SENT" && delivery.status !== "FAILED").length}명.`}
            {campaign.genericTransport ? " 이 연결에서는 실제 단말 전달을 조회하지 않습니다." : ""}
            {campaign.submissionUnconfirmed
              ? campaign.genericTransport ? " 공급사 접수 여부는 직접 확인해야 합니다. 중복 발송하지 마세요." : " 공급사 응답을 확인하지 못했습니다. 결과 새로고침은 접수 내역만 다시 조회합니다."
              : resultMatchUnconfirmed ? " 공급사 내역과 명단의 연락처를 확인하세요."
              : campaign.status === "SENDING" ? " 발송은 완료됐고 통신사 도착 확인이 남았습니다. 결과 새로고침으로 다시 조회하세요." : null}
          </p>
        ) : null}
        {campaign.status === "NEEDS_CONNECTION" && !invalidSchedule ? (
          <p className={styles.campaignHint}>공급사 연결 전입니다. 재시도해도 연결되지 않으면 실제로 전송되지 않습니다.</p>
        ) : null}
        {campaign.status === "SENDING" && campaign.recipientChangeCount > 0 ? (
          <p className={styles.campaignHint}>수신자 변경으로 재제출을 중단했습니다. 이전 요청의 접수 여부는 발송 공급사에서 확인하세요.</p>
        ) : null}
        {(campaign.ticketLinkProblemCount > 0 || campaign.ticketLinkProblemUnknown) && ["SENDING", "FAILED"].includes(campaign.status) ? <p className={styles.campaignHint} role="note">
          {campaign.ticketLinkProblemUnknown ? "수신자와 티켓 상태를 확인할 수 없어" : `사용할 수 없는 티켓이 ${campaign.ticketLinkProblemCount}명 있어`}
          {campaign.status === "SENDING" ? " 추가 재제출을 중단했습니다. 이전 요청은 접수됐을 수 있으므로 발송 공급사에서 확인하세요." : " 발송하지 않았습니다. 티켓을 확인한 뒤 새 발송을 검토하세요."}{" "}
          <ProductLink variant="secondary" href={`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`}>티켓 확인이 필요한 참가자 보기</ProductLink>
        </p> : null}
        {campaign.alimtalkUnsupported ? <p className={styles.campaignHint} role="note">현재 발송 연결은 승인된 알림톡 템플릿을 지원하지 않아 발송하지 않았습니다. 알림톡을 지원하는 발송 연결을 확인하세요.</p> : null}
        {campaign.mmsUnsupported ? <p className={styles.campaignHint} role="note">현재 발송 연결은 사진 문자를 지원하지 않아 발송하지 않았습니다. 사진 문자 발송이 가능한 연결을 확인하세요.</p> : null}
        {campaign.personalizedTextTooLongCount > 0 ? <p className={styles.campaignHint} role="note">수신자 {campaign.personalizedTextTooLongCount}명의 개인화된 문자 내용이 발송 한도를 넘어 전송하지 않았습니다. 내용을 줄인 뒤 다시 검토하세요.</p> : null}
        {campaign.smsTextProblemCount > 0 || campaign.smsTextProblemUnknown ? <p className={styles.campaignHint} role="note">{campaign.smsTextProblemUnknown ? "수신자별 문자 내용을 확인할 수 없어 발송을 보류했습니다." : `수신자 ${campaign.smsTextProblemCount}명의 문자에 지원하지 않는 문자 또는 제어문자가 있어 발송을 보류했습니다.`} {reloadable ? "기존 발송의 내용과 대상을 불러와 수정한 뒤 새 요청으로 검토하세요." : "기존 내용을 확인하고, 접수 여부가 불확실하면 공급사에서 먼저 확인하세요."}</p> : null}
        {campaign.genericTransport && campaign.genericSubmissionUnconfirmed && campaign.genericAttemptActive !== false ? <p className={styles.campaignHint} role="note">이전 발송 작업이 끝났는지 확인할 수 없어 수동 기록을 잠갔습니다. 공급사 내역과 서버 운영 상태를 확인하세요.</p> : null}
        {!campaign.genericTransport && campaign.providerKind !== "solapi" && campaign.deliveries.some(delivery => delivery.status === "SENT") ? <p className={styles.campaignHint} role="note">이전 기록의 발송 연결과 전달 근거를 확인할 수 없습니다. 공급사 내역을 확인하세요.</p> : null}
        <details className={styles.deliveries}>
          <summary>수신자별 처리 상태{campaign.deliveries.length !== campaign.recipientIds.length ? <span>{campaign.deliveries.length}명</span> : null}</summary>
          {campaign.deliveries.length ? (
            <ul>
              {campaign.deliveries.map((delivery, index) => (
                <li key={`${delivery.participantId}-${index}`}>
                  <span className={styles.deliveryName}>{delivery.name || "이름 미등록"}</span>
                  <StatusPill tone={statusTone(delivery.status)}>{delivery.manualProviderReview ? `운영자 기록 · ${delivery.manualProviderReview === "ACCEPTED" ? "공급사 접수" : "공급사 미접수"}` : delivery.status === "SENT" && campaign.providerKind !== "solapi" ? "전달 근거 미확인" : delivery.resultMatchUnconfirmed ? "결과 연결 미확인" : deliveryStatusLabel(delivery.status, delivery.error, delivery.statusCode)}</StatusPill>
                  {!delivery.manualProviderReview && !delivery.resultMatchUnconfirmed && deliveryStatusView(delivery.status).sub ? <span className={styles.campaignHint}>{deliveryStatusView(delivery.status).sub}</span> : null}
                  {campaign.status === "SCHEDULED" && hasValidScheduledInstant(campaign.scheduled)
                    ? <time dateTime={campaign.scheduled}>예약 {formatDate(campaign.scheduled)}</time>
                    : <time dateTime={delivery.at || undefined}>{formatDate(delivery.at)}</time>}
                  {campaign.genericTransport && campaign.genericSubmissionUnconfirmed && campaign.genericAttemptActive !== false && delivery.status === "SENDING" ? <LockedProviderReference name={delivery.name} phone={delivery.snapshotPhone} reference={delivery.reference} /> : null}
                  {campaign.genericTransport && campaign.genericAttemptActive === false && delivery.status === "SENDING" && !delivery.manualProviderReview && !messagesLocked && !(providerCheck?.payload.id === campaign.id && providerCheck?.payload.participantId === delivery.participantId) ? <ProductButton id={`provider-check-trigger-${campaign.id}-${delivery.participantId}`} type="button" variant="ghost" disabled={Boolean(providerCheck) || otherHistoryReceipt || busyAction !== null} onClick={() => onOpenProviderCheck(campaign, delivery.participantId, delivery.name)}>{`${delivery.name} 공급사 확인 기록`}</ProductButton> : null}
                </li>
              ))}
            </ul>
          ) : (
            <ConsoleEmptyState kind="filtered" title="표시할 수신 처리 내역이 없습니다." />
          )}
        </details>
        {providerCheck?.payload.id === campaign.id ? <section aria-label="공급사 확인 결과 기록" className={styles.providerCheck}>
          <h4 id="provider-check-heading" tabIndex={-1}>공급사 확인 결과 기록</h4>
          <p><strong>{providerCheck.name}</strong> · 공급사 참조 ID <code>{`${providerCheck.payload.id}:${providerCheck.payload.participantId}`}</code></p>
          <p>공급사에서 최종 접수 또는 미접수를 직접 확인한 결과만 기록하세요. 목록에 보이지 않는 것만으로 미접수를 확정할 수 없습니다. 실제 단말 전달을 확인하는 기능은 아닙니다.</p>
          <ConsoleChoiceGroup id="provider-check-outcome" label="공급사에서 확인한 결과" value={providerCheckChoice} disabled={Boolean(providerCheck.uncertain) || busyAction !== null} options={[
            { value: "ACCEPTED", label: "공급사 접수 확인" }, { value: "NOT_ACCEPTED", label: "공급사 미접수 확인" },
          ]} onChange={(value) => onChooseProviderCheck(value === "ACCEPTED" || value === "NOT_ACCEPTED" ? value : "")} />
          {providerCheckError ? <p role="alert">{providerCheckError}</p> : null}
          {providerCheck.uncertain ? <ProductButton type="button" variant="ghost" disabled={busyAction !== null} onClick={() => onRetryProviderCheck(providerCheck)}>같은 요청 다시 확인</ProductButton> : <>
            <ProductButton type="button" variant="secondary" disabled={!providerCheckChoice || busyAction !== null} onClick={onConfirmProviderCheck}>기록 내용 확인</ProductButton>{" "}
            <ProductButton type="button" variant="ghost" disabled={busyAction !== null} onClick={onDeferProviderCheck}>나중에 확인</ProductButton>
            {providerCheckConfirm && providerCheckChoice ? <ConsoleConfirm summary={confirmLines(`${providerCheck.name}님의 공급사 ${providerCheckChoice === "ACCEPTED" ? "접수" : "미접수"}를 직접 확인했나요?\n\n이 결과는 운영자 확인 기록이며 실제 단말 전달을 뜻하지 않습니다. 이 동작은 메시지를 다시 보내지 않습니다.`)} confirmLabel="확인 결과 기록" busy={busyAction !== null} onCancel={() => onDeferProviderCheck()} onConfirm={() => onRetryProviderCheck({ ...providerCheck, payload: { ...providerCheck.payload, outcome: providerCheckChoice } })} /> : null}
          </>}
        </section> : null}
        </section>
        <section className={styles.detailSection}>
        <h4 className={styles.detailHeading}>메시지 내용</h4>
        {campaign.status === "SCHEDULED" && campaign.body ? <p className={styles.finalBody}>{previewMessageExample(campaign.body, eventName, "")}</p> : null}
        {(charsetBlocked || campaign.submissionUnconfirmed || campaign.deliveryUnconfirmed || campaign.status === "CANCELLED") && campaign.body && campaign.status !== "SCHEDULED" ? <details className={styles.deliveries}><summary>기존 내용 보기</summary><p className={styles.finalBody}>{campaign.body}</p>{!reloadable ? <p className={styles.campaignHint}>접수 여부를 확인할 수 없으면 공급사에서 먼저 확인하세요. 이 내용 보기는 발송하지 않습니다.</p> : null}</details> : null}
        {campaign.status !== "SCHEDULED" && !(charsetBlocked || campaign.submissionUnconfirmed || campaign.deliveryUnconfirmed || campaign.status === "CANCELLED") && campaign.body ? <p className={styles.finalBody}>{campaign.body}</p> : null}
        </section>
        {(retryAmbiguous || syncAmbiguous || cancelAmbiguous) ? <ConsoleNotice tone="warning" role="status">이전 작업 처리 확인 필요: 응답을 확인하지 못했습니다. 같은 요청으로 다시 시도하세요.</ConsoleNotice> : null}
      </div>
    </ConsoleDialog>
  );
}
