"use client";

// W17 템플릿 목록: 탭에 평면으로 두는 목록 표시(검색·범위·보관/복원·「사용」).
// 표시와 콜백만 받는다. 목록 상태·쓰기·영수증은 페이지 수준에 둔다.

import ProductButton from "../../../../../ui/ProductButton";
import ConsoleConfirm from "../../../../console-ui/ConsoleConfirm";
import { PencilIcon } from "../../../../console-ui/ConsoleIcons";
import {
  alimtalkReviewView,
  familyLabel,
  type Template,
} from "../shared/message-model";
import { confirmLines } from "../shared/message-summary";
import styles from "../MessagingWorkspace.module.css";

export type TemplateLibraryListProps = {
  templates: Template[];
  templateQuery: string;
  templateScope: string;
  templateArchiveConfirm: Template | null;
  messagesLocked: boolean;
  busyAction: string | null;
  templateRecoveryLocked: boolean;
  onQueryChange: (value: string) => void;
  onScopeChange: (value: string) => void;
  onRequestNew: () => void;
  onResetFilters: () => void;
  onUseTemplate: (template: Template) => void;
  onRequestEdit: (template: Template) => void;
  onArchiveToggle: (template: Template) => void;
  onArchiveConfirm: (template: Template) => void;
  onArchiveConfirmCancel: () => void;
  onReviewRequest: (template: Template) => void;
  onReviewCheck: (template: Template) => void;
};

export default function TemplateLibraryList({
  templates,
  templateQuery,
  templateScope,
  templateArchiveConfirm,
  messagesLocked,
  busyAction,
  templateRecoveryLocked,
  onQueryChange,
  onScopeChange,
  onRequestNew,
  onResetFilters,
  onUseTemplate,
  onRequestEdit,
  onArchiveToggle,
  onArchiveConfirm,
  onArchiveConfirmCancel,
  onReviewRequest,
  onReviewCheck,
}: TemplateLibraryListProps) {
  const activeTemplates = templates.filter(template => !template.archived);
  const templateSearch = templateQuery.trim().normalize("NFKC").toLocaleLowerCase("ko-KR");
  const visibleTemplates = templates.filter(template =>
    (templateScope === "ALL" || (templateScope === "ARCHIVED" ? template.archived : !template.archived)) &&
    (!templateSearch || `${template.name} ${template.body}`.normalize("NFKC").toLocaleLowerCase("ko-KR").includes(templateSearch)));
  return (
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
        {templates.length > 0 ? <div className={styles.templateNew}><ProductButton type="button" variant="secondary" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={onRequestNew}>새 템플릿 만들기</ProductButton></div> : null}
        {visibleTemplates.length ? <ul className={styles.templateList} tabIndex={0} aria-label="메시지 템플릿 목록">
          {visibleTemplates.map(template => {
            const review = template.channel === "ALIMTALK" ? alimtalkReviewView(template) : null;
            const locked = messagesLocked || templateRecoveryLocked || busyAction !== null;
            return <li key={template.id} className={styles.templateRow} data-template-id={template.id}>
            <div className={styles.templateSummary}>
              <strong>{template.name}</strong><span>{familyLabel(template.channel)}</span>
              {template.description ? <small>{template.description}</small> : null}
              {template.archived ? <small>보관됨</small> : null}
              {review ? <small className={styles.reviewState} data-tone={review.tone}>{review.label}</small> : null}
              {review && !template.solapiTemplateId && template.review?.reason ? <small className={styles.reviewReason}>{template.review.reason}</small> : null}
              {template.body ? <p className={styles.templateBodyPreview}>{template.body}</p> : null}
            </div>
            <div className={styles.templateActions}>
              {!template.archived && review?.canRequest ? <ProductButton type="button" variant="primary" disabled={locked} onClick={() => onReviewRequest(template)}>검수 요청</ProductButton> : null}
              {!template.archived && review?.canCheck ? <ProductButton type="button" variant="secondary" disabled={locked} onClick={() => onReviewCheck(template)}>승인 확인</ProductButton> : null}
              {!template.archived && (!review || template.solapiTemplateId) ? <ProductButton type="button" variant="secondary" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={() => onUseTemplate(template)}>사용</ProductButton> : null}
              <ProductButton type="button" variant="ghost" disabled={template.archived || templateRecoveryLocked || busyAction !== null} onClick={() => onRequestEdit(template)} icon={<PencilIcon />}>{messagesLocked ? "내용 보기" : "편집"}</ProductButton>
              <ProductButton type="button" variant="ghost" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={() => onArchiveToggle(template)}>{template.archived ? "복원" : "보관"}</ProductButton>
            </div>
          </li>;
          })}
        </ul> : <div className={styles.templateLibraryEmpty}>
          <p className={styles.help}>{templates.length === 0 ? "자주 쓰는 안내를 저장해 두면 다음 발송에 다시 사용할 수 있습니다." : templateScope === "ARCHIVED" && !templateSearch ? "보관된 템플릿이 없습니다. 사용하지 않는 문구를 보관하면 여기에 표시됩니다." : "조건에 맞는 템플릿이 없습니다."}</p>
          {templates.length === 0 ? <ProductButton type="button" variant="secondary" disabled={messagesLocked || templateRecoveryLocked || busyAction !== null} onClick={onRequestNew}>새 템플릿 만들기</ProductButton> : null}
          {templates.length > 0 ? <ProductButton type="button" className={styles.textButton} variant="ghost" onClick={onResetFilters}>검색·필터 초기화</ProductButton> : null}
        </div>}
      </div>
    </div>
  );
}
