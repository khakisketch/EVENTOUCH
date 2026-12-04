"use client";

// The common head of the attendee-screen previews (행사 페이지 안내 내용 · 화면 디자인, and the 신청 양식 tab
// that reuses it): a title, 「크게 보기」 and two segmented choices. 「편집 중 | 게시본」 says whose data the
// phone draws; 「첫 방문 | 등록 후」 says who is looking (a visitor without a ticket, or a registered
// attendee). Each choice is a radio group (one tab stop, arrows move) and only changes the read-only
// preview: it never writes. A tab whose preview cannot offer a choice disables it and says why
// (`publishedDisabled`, `audienceDisabled`), the same way a locked write is shown elsewhere.

import { useId } from "react";
import { Seg } from "./Seg";
import styles from "./preview-head.module.css";

export type PreviewSource = "draft" | "published";
export type PreviewAudience = "first" | "registered";

type Props = {
  title?: string;
  source: PreviewSource;
  onSource: (source: PreviewSource) => void;
  audience: PreviewAudience;
  onAudience: (audience: PreviewAudience) => void;
  /** Disabled with its reason as the tooltip (no published data to draw). */
  publishedDisabled?: string;
  audienceDisabled?: string;
  /** One row: no title, a disabled audience choice is left out, 크게 보기 sits beside the choices. */
  compact?: boolean;
  onExpand?: () => void;
  /** "dark" sits on the full-view stage. */
  tone?: "light" | "dark";
};

export default function PreviewHead({ title = "참가자 화면", source, onSource, audience, onAudience, publishedDisabled, audienceDisabled, compact = false, onExpand, tone = "light" }: Props) {
  const publishedReasonId = useId();
  const audienceReasonId = useId();
  const expandButton = onExpand ? <button type="button" className={styles.expand} onClick={onExpand}>크게 보기<span aria-hidden="true">›</span></button> : null;
  return (
    <div className={styles.head} data-tone={tone}>
      {/* The full-view stage already carries its own dialog title, so the dark head leaves the title out. */}
      {!compact && (tone === "light" || onExpand) ? (
        <div className={styles.titleRow}>
          {tone === "light" ? <p className={styles.title}>{title}</p> : null}
          {expandButton}
        </div>
      ) : null}
      <div className={styles.choices}>
        <div title={publishedDisabled}>
          <Seg label="미리보기 기준" value={source} onChange={onSource} describedBy={publishedDisabled ? publishedReasonId : undefined}
            options={[{ value: "draft", name: "편집 중" }, { value: "published", name: "게시본", disabled: Boolean(publishedDisabled) }]} />
          {publishedDisabled ? <span id={publishedReasonId} className="sr-only">게시본: {publishedDisabled}</span> : null}
        </div>
        {compact && audienceDisabled ? null : <div title={audienceDisabled}>
          <Seg label="미리보기 대상" value={audience} onChange={onAudience} disabled={Boolean(audienceDisabled)} describedBy={audienceDisabled ? audienceReasonId : undefined}
            options={[{ value: "first", name: "첫 방문" }, { value: "registered", name: "등록 후" }]} />
          {audienceDisabled ? <span id={audienceReasonId} className="sr-only">{audienceDisabled}</span> : null}
        </div>}
        {compact ? expandButton : null}
      </div>
    </div>
  );
}
