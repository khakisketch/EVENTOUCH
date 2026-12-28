"use client";

// 2026-12-23 owner: 오른쪽 드로어가 아니라 다른 만들기 창처럼 가운데 팝업으로 연다.
// W17/W20 템플릿 편집기: 편집기·저장/보관·복구만 든다. 목록은
// templates/TemplateLibraryList가 탭에 평면으로 둔다(보관 확인만 양쪽에).
// 표시와 콜백만 받는다. 초안·쓰기·영수증 ref와 모든 명령은 페이지 수준에
// 두고, 드로어를 닫아도 상태가 유지된다(선례: list/CampaignDetailDrawer).
// 작성 페이지에서도 같은 드로어를 연다: 초안·선택 유지(UX-CONTRACT :164).
// 미확인 영수증(pendingTemplate)은 오버레이와 함께 유지된다: 드로어를 닫았다
// 다시 열어도 복구 패널이 그대로 있다(3-4 K19·K21: 영수증은 드로어 수명에
// 묶이지 않는다). 본문 커서는 ref prop으로 잇는다: 변수 칩이 워크스페이스의
// insertTemplateVariable(커서 위치 삽입)을 그대로 쓴다.

import ProductButton from "../../../../../ui/ProductButton";
import ValidatedForm from "../../../../../ui/ValidatedForm";
import ConsoleChoiceGroup from "../../../../console-ui/ConsoleChoiceGroup";
import ConsoleConfirm from "../../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../../console-ui/ConsoleDialog";
import ConsoleFormActions from "../../../../console-ui/ConsoleFormActions";
import ConsoleNotice from "../../../../console-ui/ConsoleNotice";
import { PlusIcon } from "../../../../console-ui/ConsoleIcons";
import {
  ALIMTALK_CATEGORIES,
  ALIMTALK_STARTERS,
  FIELD_LABELS,
  TEMPLATE_CHANNEL_CHOICES,
  TEMPLATE_VARIABLE_NAMES,
  campaignFieldsOf,
  type AlimtalkStarter,
  type Template,
  type TemplateAttempt,
  type TemplateDraft,
} from "../shared/message-model";
import { AlimtalkButtonsField, AlimtalkCard, AlimtalkFieldAdder } from "./AlimtalkParts";
import look from "../MessageScreens.module.css";
import styles from "../MessagingWorkspace.module.css";
import uiStyles from "../../../../console-ui/console-ui.module.css";
import { useState, type FormEvent, type RefObject } from "react";

export type TemplateEditorDrawerProps = {
  /** 미확인 저장/보관 시도. 닫기 게이트와 푸터를 같은 값으로 잠근다. */
  pendingTemplate: TemplateAttempt | null;
  templateDraft: TemplateDraft;
  /** The wording with this event's values filled in, for the 알림톡 preview. */
  previewText: string;
  editingArchived: boolean;
  /** Kakao is reading this wording, so it cannot change now. */
  reviewLocked: boolean;
  /** The saved template can be sent to Kakao for review now. */
  canRequestReview: boolean;
  templateError: string | null;
  templateFieldError: { field: string; message: string } | null;
  templateNotice: string | null;
  otherTemplateReceipt: boolean;
  refreshingOtherTemplate: boolean;
  checkingTemplate: boolean;
  abandonTemplateConfirm: boolean;
  templateEditConfirm: Template | null;
  templateResetConfirm: boolean;
  messagesLocked: boolean;
  messagesLockReason: string | undefined;
  busyAction: string | null;
  templateRecoveryLocked: boolean;
  /** 본문 textarea의 실제 DOM ref. 변수 삽입이 커서 위치에 들어가도록 잇는다. */
  bodyRef: RefObject<HTMLTextAreaElement | null>;
  onClose: () => void;
  onDraftChange: (next: TemplateDraft) => void;
  onInsertVariable: (name: string) => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onCheckSave: () => void;
  onRetryPending: () => void;
  onAbandonRequest: () => void;
  onConfirmAbandon: () => void;
  onCancelAbandon: () => void;
  onConfirmEdit: () => void;
  onCancelEditConfirm: () => void;
  onRequestNew: () => void;
  onClearDraft: () => void;
  onCancelResetConfirm: () => void;
  onRequestReview: () => void;
};

export default function TemplateEditorDrawer({
  pendingTemplate,
  templateDraft,
  previewText,
  editingArchived,
  reviewLocked,
  canRequestReview,
  templateError,
  templateFieldError,
  templateNotice,
  otherTemplateReceipt,
  refreshingOtherTemplate,
  checkingTemplate,
  abandonTemplateConfirm,
  templateEditConfirm,
  templateResetConfirm,
  messagesLocked,
  messagesLockReason,
  busyAction,
  templateRecoveryLocked,
  bodyRef,
  onClose,
  onDraftChange,
  onInsertVariable,
  onSave,
  onCheckSave,
  onRetryPending,
  onAbandonRequest,
  onConfirmAbandon,
  onCancelAbandon,
  onConfirmEdit,
  onCancelEditConfirm,
  onRequestNew,
  onClearDraft,
  onCancelResetConfirm,
  onRequestReview,
}: TemplateEditorDrawerProps) {
  const closeLocked = pendingTemplate !== null;
  const alimtalk = templateDraft.channel === "ALIMTALK";
  const buttons = templateDraft.buttons ?? [];
  // A changed version of an approved wording: it stays an alimtalk and has no approval ID of its own yet.
  const revision = Boolean(templateDraft.replaces);
  const fields = alimtalk ? campaignFieldsOf(templateDraft.body) : [];
  // A template approved outside this product has its buttons there; only ones written here are edited here.
  const ownButtons = reviewLocked || !templateDraft.solapiTemplateId.trim();
  const [starterConfirm, setStarterConfirm] = useState<AlimtalkStarter | null>(null);
  const applyStarter = (starter: AlimtalkStarter) => {
    setStarterConfirm(null);
    const ownName = templateDraft.name.trim() && !ALIMTALK_STARTERS.some((item) => item.name === templateDraft.name);
    onDraftChange({ ...templateDraft, name: ownName ? templateDraft.name : starter.name, category: starter.category, body: starter.body, buttons: starter.buttons.map((button) => ({ ...button })) });
  };
  const pickStarter = (starter: AlimtalkStarter) => {
    const untouched = !templateDraft.body.trim() && !buttons.length || ALIMTALK_STARTERS.some((item) => item.body === templateDraft.body && JSON.stringify(item.buttons) === JSON.stringify(buttons));
    if (untouched) applyStarter(starter);
    else setStarterConfirm(starter);
  };
  // The buttons sit in the popup footer, outside the locked fieldset, so they carry the same lock themselves.
  const actionsLocked = busyAction !== null || messagesLocked || templateRecoveryLocked || editingArchived;
  return (
    <ConsoleDialog wide stickyChrome title={templateDraft.id || revision ? "템플릿 고치기" : "새 템플릿"} titleId="template-editor-heading"
      busy={busyAction !== null} canClose={() => !closeLocked} onClose={onClose}
      footer={(
        <ConsoleFormActions>
          <div className={styles.templateActions}>
            <ProductButton variant={canRequestReview ? "secondary" : "primary"} type="submit" form="template-editor-form" disabled={actionsLocked} title={messagesLocked ? messagesLockReason : undefined}>
              {busyAction === "template" ? "저장 중…" : templateDraft.id || revision ? "템플릿 저장" : "템플릿 추가"}
            </ProductButton>
            {canRequestReview ? <ProductButton type="button" variant="primary" disabled={actionsLocked} onClick={onRequestReview}>승인 요청</ProductButton> : null}
            {templateDraft.id ? (
              <ProductButton type="button" className={styles.textButton} variant="ghost" disabled={actionsLocked} onClick={onRequestNew} icon={<PlusIcon />}>새로 작성</ProductButton>
            ) : null}
          </div>
        </ConsoleFormActions>
      )}>
      {templateNotice ? <ConsoleNotice id="template-editor-notice" tone="success" role="status">{templateNotice}</ConsoleNotice> : null}
      {templateError && !pendingTemplate ? <ConsoleNotice id="template-editor-error" tone="danger" role="alert">{templateError}</ConsoleNotice> : null}
      {pendingTemplate ? <section className={styles.sendRecovery} aria-labelledby="template-recovery-heading">
        <h2 id="template-recovery-heading" tabIndex={-1}>{pendingTemplate.command === "template.save" ? "템플릿 저장 확인 필요" : pendingTemplate.command !== "template.archive" ? "승인 요청 확인 필요" : pendingTemplate.payload.archived ? "템플릿 끄기 확인 필요" : "템플릿 켜기 확인 필요"}</h2>
        <p>변경이 이미 반영됐을 수 있습니다. 서버 처리 확인은 변경 요청을 다시 보내지 않습니다.</p>
        {templateError ? <p role="alert">{templateError}</p> : null}
        <div className={styles.sendRecoveryActions}>
          <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingTemplate || abandonTemplateConfirm} onClick={onCheckSave}>{checkingTemplate ? "확인 중…" : "서버 처리 확인"}</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingTemplate || abandonTemplateConfirm || messagesLocked} onClick={onRetryPending}>같은 요청 다시 시도</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingTemplate || abandonTemplateConfirm} onClick={onAbandonRequest}>확인 전 그만두기</ProductButton>
        </div>
        {abandonTemplateConfirm ? <ConsoleConfirm summary="이미 반영된 변경은 취소되지 않습니다. 확인을 그만두고 목록을 확인할까요?" confirmLabel="확인 그만두기" onConfirm={onConfirmAbandon} onCancel={onCancelAbandon} /> : null}
      </section> : otherTemplateReceipt ? <ConsoleNotice tone="warning" role="status">이전 템플릿 변경 결과를 화면 위의 ‘처리 결과 확인’에서 먼저 확인하세요.</ConsoleNotice> : null}
      {revision && !reviewLocked ? <ConsoleNotice tone="info" id="template-revision-note">승인된 문구를 고치면 카카오 승인을 다시 받습니다. 승인될 때까지는 지금 문구로 계속 보낼 수 있고, 승인되면 고친 문구로 저절로 바뀝니다.</ConsoleNotice> : null}
      {refreshingOtherTemplate ? <ConsoleNotice tone="info" role="status">최신 템플릿 목록을 불러오고 있습니다.</ConsoleNotice> : null}
      <div className={alimtalk ? look.templateLayout : undefined}>
      <ValidatedForm id="template-editor-form" className={uiStyles.formStack} onSubmit={onSave}>
        {templateEditConfirm ? <ConsoleConfirm summary={`작성 중인 내용을 비우고 〈${templateEditConfirm.name}〉 템플릿을 편집할까요?`} confirmLabel="선택한 템플릿 편집" onConfirm={onConfirmEdit} onCancel={onCancelEditConfirm} /> : null}
        {templateResetConfirm ? <ConsoleConfirm summary="작성 중인 템플릿 내용을 비우고 새로 작성할까요? 저장된 템플릿은 바뀌지 않습니다." confirmLabel="내용 비우고 새로 작성" onConfirm={onClearDraft} onCancel={onCancelResetConfirm} /> : null}
        {editingArchived ? <div className={styles.templateLibraryEmpty}><p className={styles.help}>꺼 둔 템플릿입니다. 목록에서 켠 뒤 고칠 수 있습니다.</p><ProductButton type="button" variant="secondary" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={onRequestNew}>새 템플릿 작성</ProductButton></div> : null}
        <fieldset className={`${styles.composeLock} ${styles.templateFields}`} disabled={messagesLocked || templateRecoveryLocked || busyAction === "template" || editingArchived}>
        <h3 className="sr-only">{messagesLocked ? "템플릿 내용" : templateDraft.id || revision ? "템플릿 고치기" : "새 템플릿"}</h3>
        <div>
          <label htmlFor="template-name">템플릿 이름</label>
          <input
            id="template-name"
            maxLength={80}
            required
            value={templateDraft.name}
            aria-invalid={templateFieldError?.field === "name"}
            aria-describedby={templateFieldError?.field === "name" ? "template-name-error" : undefined}
            onChange={(event) => onDraftChange({ ...templateDraft, name: event.target.value })}
          />
          {templateFieldError?.field === "name" ? <p className={styles.fieldError} id="template-name-error" role="alert">{templateFieldError.message}</p> : null}
        </div>
        <div>
          <label htmlFor="template-description">설명 (선택)</label>
          <input
            id="template-description"
            maxLength={80}
            value={templateDraft.description}
            placeholder="예: 입장 전날 저녁에 보내는 기본 안내"
            aria-describedby="template-description-help"
            onChange={(event) => onDraftChange({ ...templateDraft, description: event.target.value })}
          />
          <p className={styles.help} id="template-description-help">목록에서 알아보기 위한 말입니다. 받는 사람에게는 나가지 않습니다.</p>
        </div>
        {revision ? null : <div>
          <ConsoleChoiceGroup layout="compare" id="template-channel" label="보내는 방법" value={templateDraft.channel === "ALIMTALK" ? "ALIMTALK" : "SMS"}
            options={TEMPLATE_CHANNEL_CHOICES} invalid={templateFieldError?.field === "channel"}
            describedBy={templateFieldError?.field === "channel" ? "template-channel-error" : undefined}
            onChange={(channel) => onDraftChange({ ...templateDraft, channel })} />
          {templateFieldError?.field === "channel" ? <p className={styles.fieldError} id="template-channel-error" role="alert">{templateFieldError.message}</p> : null}
        </div>}
        {alimtalk && !templateDraft.id && !revision ? (
          <div className={look.alimFields} role="group" aria-labelledby="template-starters-label">
            <span className={look.alimFieldsLabel} id="template-starters-label">기본 문구로 시작</span>
            <div className={look.starters}>
              {ALIMTALK_STARTERS.map((starter) => (
                <button key={starter.key} type="button" className={look.starter} aria-pressed={templateDraft.body === starter.body} onClick={() => pickStarter(starter)}>
                  <b>{starter.name}</b><span>{starter.hint}</span>
                </button>
              ))}
            </div>
            {starterConfirm ? <ConsoleConfirm summary={`쓰던 내용과 버튼을 〈${starterConfirm.name}〉 기본 문구로 바꿀까요?`} confirmLabel="기본 문구로 바꾸기" onConfirm={() => applyStarter(starterConfirm)} onCancel={() => setStarterConfirm(null)} /> : null}
          </div>
        ) : null}
        {templateDraft.channel === "ALIMTALK" ? (
          <div>
            <label htmlFor="template-category">안내 종류</label>
            <select id="template-category" value={templateDraft.category ?? ALIMTALK_CATEGORIES[0].value} onChange={(event) => onDraftChange({ ...templateDraft, category: event.target.value })}>
              {ALIMTALK_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </div>
        ) : null}
        {templateDraft.channel === "ALIMTALK" && !revision ? (
          <div>
            <label htmlFor="template-solapi-id">이미 승인받은 템플릿 ID (있을 때만)</label>
            <input
              id="template-solapi-id"
              maxLength={120}
              readOnly={reviewLocked}
              value={templateDraft.solapiTemplateId}
              aria-invalid={templateFieldError?.field === "solapiTemplateId"}
              aria-describedby={templateFieldError?.field === "solapiTemplateId" ? "template-solapi-id-error" : undefined}
              onChange={(event) => onDraftChange({ ...templateDraft, solapiTemplateId: event.target.value })}
            />
            {templateFieldError?.field === "solapiTemplateId" ? <p className={styles.fieldError} id="template-solapi-id-error" role="alert">{templateFieldError.message}</p> : null}
          </div>
        ) : null}
        <div>
          <label htmlFor="template-body">메시지 내용</label>
          <textarea data-resize-none="true"
            id="template-body"
            ref={bodyRef}
            maxLength={2000}
            required
            readOnly={reviewLocked}
            rows={templateDraft.channel === "ALIMTALK" ? 9 : 3}
            value={templateDraft.body}
            aria-invalid={templateFieldError?.field === "body"}
            aria-describedby={templateFieldError?.field === "body" ? "template-body-error template-variables" : "template-variables"}
            onChange={(event) => onDraftChange({ ...templateDraft, body: event.target.value })}
          />
          <div className={styles.varChips} role="group" aria-label="변수 넣기">
            {TEMPLATE_VARIABLE_NAMES.map(name => <button key={name} type="button" className={styles.varChip} disabled={messagesLocked || templateRecoveryLocked || busyAction === "template" || editingArchived || reviewLocked} onClick={() => onInsertVariable(name)}>{name === "티켓링크" ? "티켓 링크" : name}</button>)}
          </div>
          <p className={styles.help} id="template-variables">누르면 커서 자리에 들어가고, 보낼 때 받는 사람에 맞게 바뀝니다.</p>
          {templateDraft.channel === "ALIMTALK" ? <p className={styles.help}>{reviewLocked ? "카카오가 확인하고 있어 지금은 바꿀 수 없습니다. 결과가 나오면 저절로 표시되고, 그 뒤에 고칠 수 있습니다." : "저장한 뒤 「승인 요청」을 누르면 카카오가 문구를 확인합니다."}{fields.length ? ` 보낼 때 채울 칸: ${fields.map((field) => field.label).join(" · ")}` : ""}</p> : null}
          {templateFieldError?.field === "body" ? <p className={styles.fieldError} id="template-body-error" role="alert">{templateFieldError.message}</p> : null}
        </div>
        {alimtalk && !reviewLocked ? <AlimtalkFieldAdder disabled={actionsLocked} onAdd={onInsertVariable} /> : null}
        {alimtalk && ownButtons ? <AlimtalkButtonsField buttons={buttons} readOnly={reviewLocked} error={templateFieldError?.field === "buttons" ? templateFieldError.message : null}
          onChange={(next) => onDraftChange({ ...templateDraft, buttons: next })} /> : null}
        {templateFieldError && !FIELD_LABELS[templateFieldError.field] ? <p className={styles.fieldError} role="alert">{templateFieldError.message}</p> : null}
        </fieldset>
      </ValidatedForm>
      {alimtalk ? <aside className={look.templatePreview} aria-label="받는 사람 화면 미리보기">
        <AlimtalkCard buttons={ownButtons ? buttons : []}>
          <p className={look.bubble}>{previewText || <span className={look.bubbleEmpty}>내용을 쓰면 여기에 보입니다.</span>}</p>
        </AlimtalkCard>
      </aside> : null}
      </div>
    </ConsoleDialog>
  );
}
