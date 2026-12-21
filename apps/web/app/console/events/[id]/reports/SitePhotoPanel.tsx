"use client";

import { useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { UploadIcon } from "../../../console-ui/ConsoleIcons";
import type { SlideImageRef } from "../../../../../lib/report-slides.cjs";
import styles from "./site-photo-panel.module.css";

export type PhotoSource = "UPLOAD" | "ATTENDEE_PHOTO";

type Props = {
  photos: SlideImageRef[];
  /** fileId → where the photo came from; a missing entry reads as 직접 올림. */
  sources: Record<string, PhotoSource>;
  /** fileId → object URL (loaded by the editor). */
  urls: Record<string, string>;
  failed: Record<string, true>;
  /** fileIds already placed on a slide of this deck. */
  usedIds: Set<string>;
  /** Null when the deck is locked: the panel then only lists the photos. */
  onInsert: ((photo: SlideImageRef) => void) | null;
  insertLabel: string;
  onUpload: (() => void) | null;
  uploading: boolean;
  uploadError: string | null;
  importHref: string;
};

/**
 * 07 사진 보고서의 오른쪽 「현장 사진」 판: 올리기 · 전체/선택한 사진 칩 · 출처가 보이는 사진 목록.
 * 「선택한 사진」 = 지금 이 보고서의 슬라이드에 넣은 사진. 목록의 사진을 누르면 슬라이드에 넣는다.
 */
export default function SitePhotoPanel({ photos, sources, urls, failed, usedIds, onInsert, insertLabel, onUpload, uploading, uploadError, importHref }: Props) {
  const [filter, setFilter] = useState<"all" | "used">("all");
  const used = photos.filter((photo) => usedIds.has(photo.fileId));
  const shown = filter === "used" ? used : photos;
  return (
    <section className={styles.panel} aria-label="현장 사진" data-site-photo-panel>
      <div className={styles.head}>
        <h3 className={styles.title}>현장 사진</h3>
        {onUpload ? <ProductButton type="button" variant="secondary" icon={<UploadIcon />} busy={uploading} disabled={uploading} onClick={onUpload}>올리기</ProductButton> : null}
      </div>
      {uploadError ? <p className={styles.error} role="alert">{uploadError}</p> : null}
      <div className={styles.chips} role="group" aria-label="사진 거르기">
        <button type="button" className={styles.chip} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>전체 {photos.length}</button>
        <button type="button" className={styles.chip} aria-pressed={filter === "used"} onClick={() => setFilter("used")}>선택한 사진 {used.length}</button>
      </div>
      {shown.length ? (
        <ul className={styles.list}>
          {shown.map((photo) => {
            const source = sources[photo.fileId] === "ATTENDEE_PHOTO" ? "참가자 사진 가져옴" : "직접 올림";
            const placed = usedIds.has(photo.fileId);
            const name = photo.name || "현장 사진";
            const body = (
              <>
                <span className={styles.thumb}>
                  {urls[photo.fileId]
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={urls[photo.fileId]} alt="" />
                    : <span>{failed[photo.fileId] ? "불러오기 실패" : "불러오는 중"}</span>}
                </span>
                <span className={styles.meta}>
                  <span className={styles.name}>{name}</span>
                  <span className={styles.source} data-source={sources[photo.fileId] === "ATTENDEE_PHOTO" ? "attendee" : "upload"}>{source}</span>
                </span>
                {placed ? <span className={styles.used}>✓ 사용 중</span> : onInsert ? <span className={styles.insert}>{insertLabel}</span> : null}
              </>
            );
            return (
              <li key={photo.fileId}>
                {onInsert
                  ? <button type="button" className={styles.item} aria-label={`${name} ${insertLabel}`} onClick={() => onInsert(photo)}>{body}</button>
                  : <div className={styles.item}>{body}</div>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={styles.empty}>{filter === "used" ? "슬라이드에 넣은 사진이 없습니다." : "올라온 현장 사진이 없습니다. 「올리기」로 사진을 올리거나 포토 참여에서 가져오세요."}</p>
      )}
      <ProductLink variant="ghost" href={importHref}>포토 참여 보기</ProductLink>
    </section>
  );
}
