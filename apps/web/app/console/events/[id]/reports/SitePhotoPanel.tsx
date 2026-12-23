"use client";

import { useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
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
  /** 승인한 참가자 사진(가져오기 후보). 없으면 가져오기 버튼을 그리지 않는다. */
  attendeePhotos?: AttendeePhoto[];
  /** 고른 참가자 사진을 사진 보고서 보관함으로 가져온다. 오류 문장 또는 null. */
  onImportAttendee?: (photoIds: string[]) => Promise<string | null>;
  eventId?: string;
};

export type AttendeePhoto = { id: string; fileId: string; caption: string; imported: boolean };

/**
 * 07 사진 보고서의 오른쪽 「현장 사진」 판: 올리기 · 전체/선택한 사진 칩 · 출처가 보이는 사진 목록.
 * 「선택한 사진」 = 지금 이 보고서의 슬라이드에 넣은 사진. 목록의 사진을 누르면 슬라이드에 넣는다.
 */
export default function SitePhotoPanel({ photos, sources, urls, failed, usedIds, onInsert, insertLabel, onUpload, uploading, uploadError, importHref, attendeePhotos, onImportAttendee, eventId = "" }: Props) {
  const [filter, setFilter] = useState<"all" | "used">("all");
  const [importOpen, setImportOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const [importDone, setImportDone] = useState("");
  const candidates = (attendeePhotos ?? []).filter((photo) => !photo.imported);
  const canImport = Boolean(onImportAttendee);
  async function runImport() {
    if (!onImportAttendee || !consent || !picked.length) return;
    setImporting(true);
    setImportError("");
    const error = await onImportAttendee(picked);
    setImporting(false);
    if (error) { setImportError(error); return; }
    setImportDone(`참가자 사진 ${picked.length}장을 가져왔습니다. 목록에서 슬라이드에 넣을 수 있습니다.`);
    setImportOpen(false);
    setPicked([]);
    setConsent(false);
  }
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
                    ? <img src={urls[photo.fileId]} alt="" loading="lazy" decoding="async" />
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
      {canImport ? (
        <ProductButton type="button" variant="secondary" disabled={!candidates.length} title={candidates.length ? undefined : "가져올 수 있는 승인 사진이 없습니다. 포토 참여에서 사진을 승인하세요."}
          onClick={() => { setImportError(""); setImportDone(""); setImportOpen(true); }}>
          참가자 사진 가져오기{candidates.length ? ` (${candidates.length})` : ""}
        </ProductButton>
      ) : null}
      {importDone ? <p className={styles.empty} role="status">{importDone}</p> : null}
      <ProductLink variant="ghost" href={importHref}>포토 참여 보기</ProductLink>
      {importOpen ? (
        <ConsoleDialog title="참가자 사진 가져오기" busy={importing} onClose={() => { if (!importing) setImportOpen(false); }}
          description="포토 참여에서 승인한 사진 중 보고서에 쓸 사진을 고르세요."
          footer={(
            <>
              <ProductButton type="button" variant="ghost" disabled={importing} onClick={() => setImportOpen(false)}>취소</ProductButton>
              <ProductButton type="button" variant="primary" disabled={!consent || importing || !picked.length} onClick={() => void runImport()}>
                {importing ? "가져오는 중…" : `${picked.length}장 가져오기`}
              </ProductButton>
            </>
          )}>
          <ul className={styles.importGrid}>
            {candidates.map((photo) => {
              const on = picked.includes(photo.id);
              return (
                <li key={photo.id}>
                  <label className={styles.importItem} data-on={on ? "true" : undefined}>
                    <input type="checkbox" checked={on} onChange={() => setPicked((current) => on ? current.filter((id) => id !== photo.id) : [...current, photo.id])} />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(photo.fileId)}`} alt={photo.caption || "참가자가 공유한 사진"} loading="lazy" decoding="async" />
                    <span>{photo.caption || "제목 없음"}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <label className={styles.consent}>
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>보고서에 사용할 권한과 참가자의 동의를 확인했습니다.</span>
          </label>
          <p className={styles.empty}>가져온 사진에는 참가자 이름이 붙지 않으며 외부에 공개되지 않습니다. 이미 가져온 사진은 다시 담기지 않습니다.</p>
          {importError ? <p role="alert" className={styles.error}>{importError}</p> : null}
        </ConsoleDialog>
      ) : null}
    </section>
  );
}
