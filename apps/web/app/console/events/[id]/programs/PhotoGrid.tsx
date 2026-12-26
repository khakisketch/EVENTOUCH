"use client";

import { useEffect, useMemo, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import type { Photo } from "./ProgramsWorkspace";
import styles from "./programs.module.css";
import gridStyles from "./photo-grid.module.css";

const PAGE_SIZE = 10;
type Filter = "all" | "PENDING" | "APPROVED" | "HIDDEN";
type Status = "APPROVED" | "HIDDEN";

export function photoStatusLabel(status: string): string {
  switch (status) {
    case "APPROVED": return "승인됨";
    case "HIDDEN": return "숨김";
    case "PENDING": return "대기 중";
    default: return "상태 확인 필요";
  }
}

/** 김가나 → 김*나, 이다 → 이*, 한 글자는 그대로. The full name stays in the tooltip for the operator. */
export function maskedName(name: string): string {
  const chars = [...name.trim()];
  if (chars.length <= 1) return name;
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}${"*".repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}

function clock(at: string): string {
  const time = Date.parse(at);
  if (!Number.isFinite(time)) return "";
  return new Date(time).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/**
 * 참가자 사진 격자 (시안 05). 상태 칩(전체·새 사진·확인한 사진·숨김)과 정렬, 여러 장 선택,
 * 「크게 보기」, 선택 바의 「사진 보고서로 가져오기」. 장별 승인·숨기기·원본 저장과 ZIP은 그대로다.
 */
export default function PhotoList(props: {
  photos: Photo[];
  busy: string | null;
  locked: boolean;
  featureOn: boolean;
  eventId: string;
  pending: { id: string; status: Status } | null;
  filter: Filter;
  onFilterChange: (filter: Filter) => void;
  onRequestModerate: (photo: Photo, status: Status) => void;
  onConfirmModerate: (photo: Photo, status: Status) => void;
  onCancelModerate: () => void;
  /** The 「참가자 사진」 tab: its rows and status line carry the review ids, so focus and links find this list and not the event card's. */
  review?: boolean;
  /** Files the chosen (approved) photos into the report photo box; resolves to an error message or null. */
  onImport?: (photoIds: string[]) => Promise<string | null>;
}) {
  const { filter, onFilterChange } = props;
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [newestFirst, setNewestFirst] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [zoom, setZoom] = useState<Photo | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const [imported, setImported] = useState("");
  const photoUrl = (fileId: string) => `/api/events/${encodeURIComponent(props.eventId)}/files/${encodeURIComponent(fileId)}`;
  const known = useMemo(() => new Set(props.photos.map((photo) => photo.id)), [props.photos]);
  useEffect(() => { setSelected((current) => current.filter((id) => known.has(id))); }, [known]);

  const approvedPhotos = props.photos.filter((photo) => photo.status === "APPROVED" && photo.fileId);
  if (!props.photos.length) return <p className={styles.help} data-photo-empty="true">아직 참가자가 올린 사진이 없습니다. 사진이 올라오면 여기서 승인하거나 숨길 수 있습니다.</p>;
  const pendingCount = props.photos.filter((photo) => photo.status === "PENDING").length;
  const hiddenCount = props.photos.filter((photo) => photo.status === "HIDDEN").length;
  const filtered = props.photos.filter((photo) => (filter === "all" ? true : photo.status === filter))
    .slice().sort((a, b) => (newestFirst ? Date.parse(b.at) - Date.parse(a.at) : Date.parse(a.at) - Date.parse(b.at)) || 0);
  const shown = filtered.slice(0, limit);
  const remaining = filtered.length - shown.length;
  const byId = new Map(props.photos.map((photo) => [photo.id, photo]));
  const chosen = selected.map((id) => byId.get(id)).filter((photo): photo is Photo => Boolean(photo));
  const importable = chosen.filter((photo) => photo.status === "APPROVED" && photo.fileId);
  const skipped = chosen.length - importable.length;
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);

  async function runImport() {
    if (!props.onImport || !consent || !importable.length) return;
    setImporting(true);
    setImportError("");
    const error = await props.onImport(importable.map((photo) => photo.id));
    setImporting(false);
    if (error) { setImportError(error); return; }
    setImported(`사진 ${importable.length}장을 사진 보고서로 가져왔습니다.`);
    setImportOpen(false);
    setConsent(false);
    setSelected([]);
  }

  return (
    <>
      <div className={styles.photoArchiveTools}>
        <p className={styles.help}>승인된 참가자 사진만 ZIP에 담습니다. 검토 대기·반려 사진은 제외되며, 1,000장·512MB를 넘으면 개별 원본을 저장하세요.</p>
        {approvedPhotos.length ? (
          <a
            className="product-action product-link" data-action-variant="secondary" data-native-control="download"
            href={`/api/events/${encodeURIComponent(props.eventId)}/attendee-photos.zip`}
          >
            승인 사진 ZIP 다운로드 ({approvedPhotos.length}장)
          </a>
        ) : (
          <span className={styles.itemMeta}>다운로드할 승인 사진이 없습니다.</span>
        )}
      </div>
      <p className={styles.srOnlyStatus} role="status" {...(props.review ? { id: "review-drawer-status", tabIndex: -1 } : {})}>대기 {pendingCount}건 · 전체 조건 {filtered.length}건 중 {shown.length}건 표시</p>
      <div className={gridStyles.toolbar}>
        <div className={styles.photoFilterChips} role="group" aria-label="사진 상태별 보기" data-photo-filter="chips">
          {([
            { value: "all", label: "전체", count: props.photos.length },
            { value: "PENDING", label: "새 사진", count: pendingCount },
            { value: "APPROVED", label: "확인한 사진", count: props.photos.filter((photo) => photo.status === "APPROVED").length },
            { value: "HIDDEN", label: "숨김", count: hiddenCount },
          ] as const).map((chip) => (
            <button
              key={chip.value}
              type="button"
              className={styles.photoFilterChip}
              aria-pressed={filter === chip.value}
              onClick={() => { onFilterChange(chip.value); setLimit(PAGE_SIZE); }}
            >
              {chip.label} {chip.count}
            </button>
          ))}
        </div>
        <label className={gridStyles.sort}>
          <span className="sr-only">정렬</span>
          <select value={newestFirst ? "new" : "old"} onChange={(event) => setNewestFirst(event.target.value === "new")}>
            <option value="new">최신순</option>
            <option value="old">오래된순</option>
          </select>
        </label>
      </div>
      {imported ? <p className={gridStyles.imported} role="status">{imported}</p> : null}
      <ul className={styles.photoGrid} data-photo-grid="true">
        {shown.map((photo) => {
          const isSelected = selected.includes(photo.id);
          return (
            <li key={photo.id} id={`${props.review ? "review" : "moderation"}-photo-${photo.id}`} tabIndex={-1} className={`${styles.photoCard} ${gridStyles.card}`} data-photo-status={photo.status} data-selected={isSelected || undefined}>
              <div className={gridStyles.frame}>
                {photo.fileId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={photoUrl(photo.fileId)}
                    alt={photo.caption || "참가자가 공유한 사진"}
                    className={styles.photoCardImage}
                    loading="lazy"
                    decoding="async"
                  />
                ) : <span className={styles.photoCardImage} aria-hidden="true" />}
                <label className={gridStyles.check}>
                  <input type="checkbox" checked={isSelected} onChange={() => toggle(photo.id)} />
                  <span className="sr-only">{photo.caption || "참가자 사진"} 선택</span>
                </label>
              </div>
              <div className={gridStyles.meta}>
                <p className={styles.photoCardText}>
                  <strong>{photo.caption || "설명 없음"}</strong>
                  <span title={photo.name}>{[clock(photo.at), maskedName(photo.name)].filter(Boolean).join(" · ")} · {photoStatusLabel(photo.status)}</span>
                </p>
                {photo.fileId ? (
                  <button type="button" className={gridStyles.zoom} aria-label={`${photo.caption || "사진"} 크게 보기`} onClick={() => setZoom(photo)}>
                    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
                  </button>
                ) : null}
              </div>
              <div className={styles.photoCardActions}>
                <ProductButton
                  type="button"
                  variant={photo.status === "PENDING" ? "primary" : "secondary"}
                  disabled={props.busy !== null || props.locked || !props.featureOn || photo.status === "APPROVED"}
                  onClick={() => props.onRequestModerate(photo, "APPROVED")}
                >
                  승인
                </ProductButton>
                <ProductButton
                  type="button"
                  variant="secondary"
                  disabled={props.busy !== null || props.locked || !props.featureOn || photo.status === "HIDDEN"}
                  onClick={() => props.onRequestModerate(photo, "HIDDEN")}
                >
                  숨기기
                </ProductButton>
                {photo.status === "APPROVED" && photo.fileId ? (
                  <a
                    className="product-action product-link" data-action-variant="ghost" data-native-control="download"
                    href={photoUrl(photo.fileId)}
                    download={photo.fileName || "photo"}
                  >
                    원본 저장
                  </a>
                ) : null}
              </div>
              {props.pending?.id === photo.id ? (
                <ConsoleConfirm
                  summary={`이 사진을 ${props.pending.status === "APPROVED" ? "승인할" : "숨길"}까요?`}
                  confirmLabel={`${props.pending.status === "APPROVED" ? "승인한" : "숨긴"}다`}
                  busy={props.busy !== null}
                  onConfirm={() => props.onConfirmModerate(photo, props.pending?.status ?? "APPROVED")}
                  onCancel={props.onCancelModerate}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      {filtered.length === 0 ? <p className={styles.help}>조건에 맞는 사진이 없습니다.</p> : null}
      {remaining > 0 ? (
        <p className={styles.moreRow}>
          <ProductButton
            type="button"
            variant="secondary"
            onClick={() => {
              const nextIndex = limit;
              setLimit((current) => current + PAGE_SIZE);
              const next = filtered[nextIndex];
              window.setTimeout(() => {
                if (next) document.getElementById(`moderation-photo-${next.id}`)?.focus({ preventScroll: false });
              }, 0);
            }}
          >
            더 보기 ({remaining})
          </ProductButton>
        </p>
      ) : null}
      {props.onImport ? (
        <>
          <div className={gridStyles.selectBar} data-active={chosen.length > 0 || undefined} role="region" aria-label="선택한 사진">
            <p><strong>{chosen.length ? `사진 ${chosen.length}장 선택` : "사진을 골라 보고서로 가져오세요"}</strong>
              {chosen.length ? <ProductButton type="button" variant="ghost" onClick={() => setSelected([])}>선택 해제</ProductButton> : null}
            </p>
            <ProductButton type="button" variant="primary" disabled={!importable.length || props.locked || props.busy !== null}
              onClick={() => { setImportError(""); setImported(""); setConsent(false); setImportOpen(true); }}>
              사진 보고서로 가져오기
            </ProductButton>
          </div>
          <p className={gridStyles.note}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" strokeLinecap="round" /></svg>
            보고서에 사용할 권한과 참가자의 동의를 확인하세요. 선택한 사진은 외부에 공개되지 않습니다.
          </p>
        </>
      ) : null}
      {zoom ? (
        <ConsoleDialog title={zoom.caption || "참가자 사진"} description={[clock(zoom.at), maskedName(zoom.name), photoStatusLabel(zoom.status)].filter(Boolean).join(" · ")} onClose={() => setZoom(null)} wide>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img decoding="async" className={gridStyles.zoomImage} src={photoUrl(zoom.fileId)} alt={zoom.caption || "참가자가 공유한 사진"} />
        </ConsoleDialog>
      ) : null}
      {importOpen ? (
        <ConsoleDialog title="사진 보고서로 가져오기" busy={importing} onClose={() => { if (!importing) setImportOpen(false); }}
          description={`승인한 사진 ${importable.length}장을 사진 보고서의 사진 보관함으로 가져옵니다.${skipped ? ` 승인하지 않은 ${skipped}장은 제외됩니다.` : ""}`}
          footer={(
            <>
              <ProductButton type="button" variant="ghost" disabled={importing} onClick={() => setImportOpen(false)}>취소</ProductButton>
              <ProductButton type="button" variant="primary" disabled={!consent || importing || !importable.length} onClick={() => void runImport()}>
                {importing ? "가져오는 중…" : `${importable.length}장 가져오기`}
              </ProductButton>
            </>
          )}>
          <label className={gridStyles.consent}>
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>보고서에 사용할 권한과 참가자의 동의를 확인했습니다.</span>
          </label>
          <p className={styles.help}>가져온 사진에는 참가자 이름이 붙지 않으며 외부에 공개되지 않습니다. 이미 가져온 사진은 다시 담기지 않습니다.</p>
          {importError ? <p role="alert" className={gridStyles.error}>{importError}</p> : null}
        </ConsoleDialog>
      ) : null}
    </>
  );
}
