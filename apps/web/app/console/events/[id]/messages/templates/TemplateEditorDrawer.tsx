"use client";

// W17/W20 템플릿 편집기 드로어: 템플릿 목록 + 편집기·저장/보관·복구.
// 표시와 콜백만 받는다. 초안·쓰기·영수증 ref와 모든 명령은 페이지 수준에
// 두고, 드로어를 닫아도 상태가 유지된다(선례: list/CampaignDetailDrawer).
// 작성 페이지에서도 같은 드로어를 연다: 초안·선택 유지(UX-CONTRACT :164).

import ProductButton from "../../../../../ui/ProductButton";
import ValidatedForm from "../../../../../ui/ValidatedForm";
import ConsoleChoiceGroup from "../../../../console-ui/ConsoleChoiceGroup";
import ConsoleConfirm from "../../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../../console-ui/ConsoleDialog";
import ConsoleFormActions from "../../../../console-ui/ConsoleFormActions";
import ConsoleNotice from "../../../../console-ui/ConsoleNotice";
import { PencilIcon, PlusIcon } from "../../../../console-ui/ConsoleIcons";
import {
  FIELD_LABELS,
  TEMPLATE_CHANNEL_CHOICES,
  TEMPLATE_VARIABLE_NAMES,
  familyLabel,
  type Template,
  type TemplateAttempt,
  type TemplateDraft,
} from "../shared/message-model";
import { confirmLines } from "../shared/message-summary";
import uiStyles from "../../../../console-ui/console-ui.module.css";
import styles from "../MessagingWorkspace.module.css";
import type { FormEvent } from "react";

export type TemplateEditorDrawerProps = {
  templates: Template[];
  templateDraft: TemplateDraft;
  editingArchived: boolean;
  templateQuery: string;
  templateScope: string;
  templateNotice: string | null;
  templateError: string | null;
  templateFieldError: { field: string; message: string } | null;
  pendingTemplate: TemplateAttempt | null;
  otherTemplateReceipt: boolean;
  refreshingOtherTemplate: boolean;
  checkingTemplate: boolean;
  abandonTemplateConfirm: boolean;
  templateArchiveConfirm: Template | null;
  templateEditConfirm: Template | null;
  templateResetConfirm: boolean;
  messagesLocked: boolean;
  messagesLockReason: string | undefined;
  busyAction: string | null;
  templateRecoveryLocked: boolean;
  onClose: () => void;
  onQueryChange: (value: string) => void;
  onScopeChange: (value: string) => void;
  onResetFilters: () => void;
  onUseTemplate: (template: Template) => void;
  onRequestEdit: (template: Template) => void;
  onConfirmEdit: () => void;
  onCancelEditConfirm: () => void;
  onRequestNew: () => void;
  onClearDraft: () => void;
  onCancelResetConfirm: () => void;
  onArchiveToggle: (template: Template) => void;
  onArchiveConfirm: (template: Template) => void;
  onArchiveConfirmCancel: () => void;
  onDraftChange: (next: TemplateDraft) => void;
  onInsertVariable: (name: string) => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onCheckSave: () => void;
  onRetryPending: () => void;
  onAbandonRequest: () => void;
  onConfirmAbandon: () => void;
  onCancelAbandon: () => void;
};

export default function TemplateEditorDrawer({
  templates,
  templateDraft,
  editingArchived,
  templateQuery,
  templateScope,
  templateNotice,
  templateError,
  templateFieldError,
  pendingTemplate,
  otherTemplateReceipt,
  refreshingOtherTemplate,
  checkingTemplate,
  abandonTemplateConfirm,
  templateArchiveConfirm,
  templateEditConfirm,
  templateResetConfirm,
  messagesLocked,
  messagesLockReason,
  busyAction,
  templateRecoveryLocked,
  onClose,
  onQueryChange,
  onScopeChange,
  onResetFilters,
  onUseTemplate,
  onRequestEdit,
  onConfirmEdit,
  onCancelEditConfirm,
  onRequestNew,
  onClearDraft,
  onCancelResetConfirm,
  onArchiveToggle,
  onArchiveConfirm,
  onArchiveConfirmCancel,
  onDraftChange,
  onInsertVariable,
  onSave,
  onCheckSave,
  onRetryPending,
  onAbandonRequest,
  onConfirmAbandon,
  onCancelAbandon,
}: TemplateEditorDrawerProps) {
  const activeTemplates = templates.filter(template => !template.archived);
  const templateSearch = templateQuery.trim().normalize("NFKC").toLocaleLowerCase("ko-KR");
  const visibleTemplates = templates.filter(template =>
    (templateScope === "ALL" || (templateScope === "ARCHIVED" ? template.archived : !template.archived)) &&
    (!templateSearch || `${template.name} ${template.body}`.normalize("NFKC").toLocaleLowerCase("ko-KR").includes(templateSearch)));
  return (
    <ConsoleDialog presentation="drawer" title="템플릿" titleId="templates-heading"
      busy={busyAction !== null} canClose={() => pendingTemplate === null} onClose={onClose}
      footer={<ProductButton type="button" variant="ghost" disabled={busyAction !== null} onClick={onClose}>닫기</ProductButton>}>
      {templateNotice ? <ConsoleNotice tone="success" role="status">{templateNotice}</ConsoleNotice> : null}
      {templateError && !pendingTemplate ? <ConsoleNotice tone="danger" role="alert">{templateError}</ConsoleNotice> : null}
      {pendingTemplate ? <section className={styles.sendRecovery} aria-labelledby="template-recovery-heading">
        <h2 id="template-recovery-heading" tabIndex={-1}>{pendingTemplate.command === "template.save" ? "템플릿 저장 확인 필요" : pendingTemplate.payload.archived ? "템플릿 보관 확인 필요" : "템플릿 복원 확인 필요"}</h2>
        <p>변경이 이미 반영됐을 수 있습니다. 서버 처리 확인은 변경 요청을 다시 보내지 않습니다.</p>
        {templateError ? <p role="alert">{templateError}</p> : null}
        <div className={styles.sendRecoveryActions}>
          <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingTemplate || abandonTemplateConfirm} onClick={onCheckSave}>{checkingTemplate ? "확인 중…" : "서버 처리 확인"}</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingTemplate || abandonTemplateConfirm || messagesLocked} onClick={onRetryPending}>같은 요청 다시 시도</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={busyAction !== null || checkingTemplate || abandonTemplateConfirm} onClick={onAbandonRequest}>확인 전 그만두기</ProductButton>
        </div>
        {abandonTemplateConfirm ? <ConsoleConfirm summary="이미 반영된 변경은 취소되지 않습니다. 확인을 그만두고 목록을 확인할까요?" confirmLabel="확인 그만두기" onConfirm={onConfirmAbandon} onCancel={onCancelAbandon} /> : null}
      </section> : otherTemplateReceipt ? <ConsoleNotice tone="warning" role="status">이전 템플릿 변경 결과를 화면 위의 ‘처리 결과 확인’에서 먼저 확인하세요.</ConsoleNotice> : null}
      {refreshingOtherTemplate ? <ConsoleNotice tone="info" role="status">최신 템플릿 목록을 불러오고 있습니다.</ConsoleNotice> : null}
      <div className={styles.templateManager} id="template-details" data-empty={templates.length === 0 ? true : undefined}>
        <div className={styles.templateLibraryTools}>
          <label><span className="sr-only">템플릿 이름·내용 검색</span><input id="template-search" type="search" maxLength={120} placeholder="이름·내용으로 템플릿 찾기" value={templateQuery} onChange={event => onQueryChange(event.target.value)} /></label>
          <label><span className="sr-only">템플릿 상태</span><select id="template-scope" value={templateScope} onChange={event => onScopeChange(event.target.value)}>
            <option value="ACTIVE">사용 중 ({activeTemplates.length})</option><option value="ARCHIVED">보관됨 ({templates.length - activeTemplates.length})</option><option value="ALL">전체 ({templates.length})</option>
          </select></label>
          <span role="status" aria-live="polite">{visibleTemplates.length}개</span>
        </div>
        {templateArchiveConfirm ? <div className={styles.templateArchiveReview}>
          <ConsoleConfirm summary={confirmLines(`〈${templateArchiveConfirm.name}〉 템플릿을 보관할까요?\n\n새 메시지의 선택 목록에서 숨깁니다. 기존 발송 기록과 등록된 예약은 바뀌지 않으며 보관 목록에서 복원할 수 있습니다. 작성 중인 내용은 이 화면에 유지합니다.`)} confirmLabel="템플릿 보관" busy={busyAction !== null || templateRecoveryLocked || messagesLocked} onConfirm={() => onArchiveConfirm(templateArchiveConfirm)} onCancel={onArchiveConfirmCancel} />
        </div> : null}
        <div className={styles.templateListPanel}>
          {visibleTemplates.length ? <ul className={styles.templateList} tabIndex={0} aria-label="메시지 템플릿 목록">
            {visibleTemplates.map(template => <li key={template.id} className={styles.templateRow} data-template-id={template.id}>
              <div className={styles.templateSummary}>
                <strong>{template.name}</strong><span>{familyLabel(template.channel)}</span>
                {template.description ? <small>{template.description}</small> : null}
                {template.archived ? <small>보관됨</small> : null}
                {template.channel === "ALIMTALK" ? <small>승인 ID {template.solapiTemplateId ? "등록됨" : "미등록"}</small> : null}
              </div>
              <div className={styles.templateActions}>
                {!template.archived ? <ProductButton type="button" variant="secondary" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={() => onUseTemplate(template)}>사용</ProductButton> : null}
                <ProductButton type="button" variant="secondary" disabled={template.archived || templateRecoveryLocked || busyAction !== null} onClick={() => onRequestEdit(template)} icon={<PencilIcon />}>{messagesLocked ? "내용 보기" : "편집"}</ProductButton>
                <ProductButton type="button" variant="secondary" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={() => onArchiveToggle(template)}>{template.archived ? "복원" : "보관"}</ProductButton>
              </div>
            </li>)}
          </ul> : <div className={styles.templateLibraryEmpty}>
            <p className={styles.help}>{templates.length === 0 ? "자주 쓰는 안내를 저장해 두면 다음 발송에 다시 사용할 수 있습니다." : templateScope === "ARCHIVED" && !templateSearch ? "보관된 템플릿이 없습니다. 사용하지 않는 문구를 보관하면 여기에 표시됩니다." : "조건에 맞는 템플릿이 없습니다."}</p>
            {templates.length > 0 ? <ProductButton type="button" className={styles.textButton} variant="ghost" onClick={onResetFilters}>검색·필터 초기화</ProductButton> : null}
          </div>}
        </div>

        <ValidatedForm className={uiStyles.formStack} onSubmit={onSave}>
          {templateEditConfirm ? <ConsoleConfirm summary={`작성 중인 내용을 비우고 〈${templateEditConfirm.name}〉 템플릿을 편집할까요?`} confirmLabel="선택한 템플릿 편집" onConfirm={onConfirmEdit} onCancel={onCancelEditConfirm} /> : null}
          {templateResetConfirm ? <ConsoleConfirm summary="작성 중인 템플릿 내용을 비우고 새로 작성할까요? 저장된 템플릿은 바뀌지 않습니다." confirmLabel="내용 비우고 새로 작성" onConfirm={onClearDraft} onCancel={onCancelResetConfirm} /> : null}
          {editingArchived ? <div className={styles.templateLibraryEmpty}><p className={styles.help}>보관된 템플릿입니다. 입력은 유지하며 복원한 뒤 수정할 수 있습니다.</p><ProductButton type="button" variant="secondary" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={onRequestNew}>새 템플릿 작성</ProductButton></div> : null}
          <fieldset className={styles.composeLock} disabled={messagesLocked || templateRecoveryLocked || busyAction === "template" || editingArchived}>
          <h3>{messagesLocked ? "템플릿 내용" : templateDraft.id ? "템플릿 수정" : "새 템플릿"}</h3>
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
            <p className={styles.help} id="template-description-help">보낼 때 템플릿 카드에 한 줄로 보입니다. 받는 사람에게는 나가지 않습니다.</p>
          </div>
          <div>
            <ConsoleChoiceGroup layout="compare" id="template-channel" label="보내는 방법" value={templateDraft.channel === "ALIMTALK" ? "ALIMTALK" : "SMS"}
              options={TEMPLATE_CHANNEL_CHOICES} invalid={templateFieldError?.field === "channel"}
              describedBy={templateFieldError?.field === "channel" ? "template-channel-error" : undefined}
              onChange={(channel) => onDraftChange({ ...templateDraft, channel })} />
            {templateFieldError?.field === "channel" ? <p className={styles.fieldError} id="template-channel-error" role="alert">{templateFieldError.message}</p> : null}
          </div>
          {templateDraft.channel === "ALIMTALK" ? (
            <div>
              <label htmlFor="template-solapi-id">공급사 승인 ID (Solapi)</label>
              <input
                id="template-solapi-id"
                maxLength={120}
                required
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
              maxLength={2000}
              required
              rows={3}
              value={templateDraft.body}
              aria-invalid={templateFieldError?.field === "body"}
              aria-describedby={templateFieldError?.field === "body" ? "template-body-error template-variables" : "template-variables"}
              onChange={(event) => onDraftChange({ ...templateDraft, body: event.target.value })}
            />
            <div className={styles.varChips} role="group" aria-label="변수 넣기">
              {TEMPLATE_VARIABLE_NAMES.map(name => <button key={name} type="button" className={styles.varChip} disabled={messagesLocked || templateRecoveryLocked || busyAction === "template" || editingArchived} onClick={() => onInsertVariable(name)}>{`{{${name}}}`}</button>)}
            </div>
            <p className={styles.help} id="template-variables">위 변수를 누르면 커서 위치에 들어갑니다. 받는 사람마다 이름·행사 정보로 바뀝니다. 럭키번호는 추첨·투표에서 먼저 발급하세요.</p>
            {templateDraft.channel === "ALIMTALK" ? <p className={styles.help}>공급사(Solapi)에서 승인받은 ID와 문구를 확인해 등록하세요. 승인 문구의 {"#{이름}"} 같은 변수는 위의 {"{{이름}}"} 형식으로 입력하며, 변수명은 제공된 개인화 정보와 같아야 합니다.</p> : null}
            {templateFieldError?.field === "body" ? <p className={styles.fieldError} id="template-body-error" role="alert">{templateFieldError.message}</p> : null}
          </div>
          {templateFieldError && !FIELD_LABELS[templateFieldError.field] ? <p className={styles.fieldError} role="alert">{templateFieldError.message}</p> : null}
          <ConsoleFormActions>
            <ProductButton variant="primary" type="submit" disabled={busyAction !== null || messagesLocked} title={messagesLocked ? messagesLockReason : undefined}>
              {busyAction === "template" ? "저장 중…" : templateDraft.id ? "템플릿 저장" : "템플릿 추가"}
            </ProductButton>
            {templateDraft.id ? (
              <ProductButton type="button" className={styles.textButton} variant="ghost" onClick={onRequestNew} icon={<PlusIcon />}>새로 작성</ProductButton>
            ) : null}
          </ConsoleFormActions>
          </fieldset>
        </ValidatedForm>
      </div>
    </ConsoleDialog>
  );
}
