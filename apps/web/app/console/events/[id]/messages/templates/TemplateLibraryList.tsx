"use client";

// 저장한 템플릿 카드(2026-12-23 owner 시안): 이름·상태·문구와 단추(이걸로 보내기·고치기·삭제)를 카드에 그대로 둔다.
// 표시와 콜백만 받는다. 목록 상태·쓰기·영수증은 페이지 수준에 둔다.

import ProductButton from "../../../../../ui/ProductButton";
import ConsoleEmptyState from "../../../../console-ui/ConsoleEmptyState";
import { SearchIcon } from "../../../../console-ui/ConsoleIcons";
import StatusPill from "../../../../console-ui/StatusPill";
import {
  alimtalkReviewView,
  familyLabel,
  type Template,
} from "../shared/message-model";
import look from "../MessageScreens.module.css";

/** 찾기 칸은 한눈에 다 보이지 않을 만큼 많을 때만 둔다. */
const SEARCH_FROM = 7;

export type TemplateLibraryListProps = {
  templates: Template[];
  templateQuery: string;
  templateScope: string;
  messagesLocked: boolean;
  busyAction: string | null;
  templateRecoveryLocked: boolean;
  onQueryChange: (value: string) => void;
  onScopeChange: (value: string) => void;
  onResetFilters: () => void;
  onUseTemplate: (template: Template) => void;
  onRequestEdit: (template: Template) => void;
  onArchiveToggle: (template: Template) => void;
  onReviewRequest: (template: Template) => void;
  onReviewCheck: (template: Template) => void;
};

function readableBody(body: string): string {
  return body.replace(/\{\{([^{}]+)\}\}/g, (_match, name: string) => (name === "티켓링크" ? "티켓 링크" : name));
}

export default function TemplateLibraryList({
  templates,
  templateQuery,
  templateScope,
  messagesLocked,
  busyAction,
  templateRecoveryLocked,
  onQueryChange,
  onScopeChange,
  onResetFilters,
  onUseTemplate,
  onRequestEdit,
  onArchiveToggle,
  onReviewRequest,
  onReviewCheck,
}: TemplateLibraryListProps) {
  const active = templates.filter(template => !template.archived);
  const removed = templates.filter(template => template.archived);
  // 마지막 지운 템플릿을 되살리면 「지운 템플릿」 단추가 사라지므로 쓰는 템플릿으로 돌아온다.
  const showRemoved = templateScope === "ARCHIVED" && removed.length > 0;
  const scope = showRemoved ? removed : active;
  const search = templateQuery.trim().normalize("NFKC").toLocaleLowerCase("ko-KR");
  const visibleTemplates = scope.filter(template => !search || `${template.name} ${template.body}`.normalize("NFKC").toLocaleLowerCase("ko-KR").includes(search));
  const locked = messagesLocked || templateRecoveryLocked || busyAction !== null;
  const searchable = scope.length >= SEARCH_FROM || Boolean(search);
  return (
    <div className={look.templates} id="template-details" data-empty={templates.length === 0 ? true : undefined}>
      {removed.length || searchable ? <div className={look.listTools}>
        {removed.length ? <div className={look.chips} role="group" aria-label="템플릿 좁혀 보기" id="template-scope">
          <button type="button" className={look.chip} aria-pressed={!showRemoved} onClick={() => onScopeChange("ACTIVE")}>쓰는 템플릿 {active.length}</button>
          <button type="button" className={look.chip} aria-pressed={showRemoved} onClick={() => onScopeChange("ARCHIVED")}>지운 템플릿 {removed.length}</button>
        </div> : null}
        {searchable ? <label className={look.search}><span className="sr-only">템플릿 이름·내용으로 찾기</span><SearchIcon /><input id="template-search" type="search" maxLength={120} placeholder="이름·내용 찾기" value={templateQuery} onChange={event => onQueryChange(event.target.value)} /></label> : null}
        <span className="sr-only" role="status">{visibleTemplates.length}개</span>
      </div> : null}
      {visibleTemplates.length ? <ul className={look.cards} aria-label="저장한 템플릿">
        {visibleTemplates.map(template => {
          const review = template.channel === "ALIMTALK" ? alimtalkReviewView(template) : null;
          const usable = !review || Boolean(template.solapiTemplateId);
          const tone = template.archived ? "neutral" : usable ? "ok" : review?.tone === "danger" ? "danger" : review?.tone === "info" ? "info" : "neutral";
          return <li key={template.id} className={look.templateCard} data-template-id={template.id}>
            <div className={look.cardHead}>
              <h3>{template.name}</h3>
              <StatusPill tone={tone}>{template.archived ? "지움" : usable ? "사용 가능" : review?.label}</StatusPill>
            </div>
            <p className={look.cardKind}>{familyLabel(template.channel)}{template.description ? ` · ${template.description}` : ""}</p>
            {!template.archived && review && !usable && template.review?.reason ? <p className={look.cardReason}>{template.review.reason}</p> : null}
            <p className={look.cardBody}>{readableBody(template.body)}</p>
            {template.buttons.length ? <p className={look.cardKind}>버튼: {template.buttons.map(button => button.name).join(" · ")}</p> : null}
            <div className={look.cardActions}>
              {template.archived ? <ProductButton type="button" variant="secondary" disabled={locked} onClick={() => onArchiveToggle(template)}>되살리기</ProductButton> : <>
                {usable ? <ProductButton type="button" variant="secondary" disabled={locked} onClick={() => onUseTemplate(template)}>이걸로 보내기</ProductButton>
                  : review?.canCheck ? <ProductButton type="button" variant="secondary" disabled={locked} onClick={() => onReviewCheck(template)}>승인 확인</ProductButton>
                  : review?.canRequest ? <ProductButton type="button" variant="secondary" disabled={locked} onClick={() => onReviewRequest(template)}>검수 요청</ProductButton> : null}
                <ProductButton type="button" variant="secondary" disabled={templateRecoveryLocked || busyAction !== null} aria-haspopup="dialog" onClick={() => onRequestEdit(template)}>{messagesLocked || review?.locked ? "내용 보기" : "고치기"}</ProductButton>
                <ProductButton type="button" variant="secondary" disabled={locked} onClick={() => onArchiveToggle(template)}>삭제</ProductButton>
              </>}
            </div>
          </li>;
        })}
      </ul> : search ? <ConsoleEmptyState kind="filtered" title="조건에 맞는 템플릿이 없습니다." action={<ProductButton type="button" variant="secondary" onClick={onResetFilters}>전체 보기</ProductButton>} />
        : <ConsoleEmptyState title="저장한 템플릿이 없습니다." description="자주 보내는 문구를 「새 템플릿」으로 저장해 두면 보낼 때 골라 쓸 수 있습니다." />}
    </div>
  );
}
