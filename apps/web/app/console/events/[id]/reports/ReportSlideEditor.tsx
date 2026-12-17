"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, UploadIcon } from "../../../console-ui/ConsoleIcons";
import { consoleFetch } from "../../../../../lib/console-api";
import {
  KINDS, MAX_SLIDES, RATIOS, blankSlide, reviewTargets, snapshotEvidence,
  type ReportSlide as SlideData, type SlideImageRef,
} from "../../../../../lib/report-slides.cjs";
import ReportSlide, { SlideFrame } from "./ReportSlide";
import { slideFileIds, useSlideImages } from "./use-slide-images";
import styles from "./report-slide-editor.module.css";

const ACCEPTED = new Map([["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]);
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export type EvidenceByKind = Record<string, SlideImageRef[]>;

type Props = {
  eventId: string;
  slides: SlideData[];
  ratio: string;
  snapshot: unknown;
  /** Live evidence photos per section (the picker); the frozen snapshot refs are merged in. */
  evidence: EvidenceByKind;
  readOnly: boolean;
  disabled?: boolean;
  onSlides: (slides: SlideData[]) => void;
  onRatio: (ratio: string) => void;
};

function contentTypeOf(file: File): string {
  if (ACCEPTED.has(file.type)) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "png") return "image/png";
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "webp") return "image/webp";
  return "";
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 720px)");
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

type Picker = { slideId: string; slot: number } | null;

export default function ReportSlideEditor({ eventId, slides, ratio, snapshot, evidence, readOnly, disabled = false, onSlides, onRatio }: Props) {
  const narrow = useNarrow();
  const [active, setActive] = useState(0);
  const [picker, setPicker] = useState<Picker>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const templateId = useId();
  const ratioId = useId();
  const locked = readOnly || disabled;

  const pickerSlide = picker ? slides.find((slide) => slide.id === picker.slideId) ?? null : null;
  const trayPhotos = useMemo(() => {
    const section = pickerSlide ? KINDS[pickerSlide.kind]?.images.evidence : undefined;
    if (!section) return [];
    const merged = new Map<string, SlideImageRef>();
    for (const ref of [...(evidence[section] ?? []), ...snapshotEvidence(snapshot, section)]) if (!merged.has(ref.fileId)) merged.set(ref.fileId, ref);
    return [...merged.values()];
  }, [pickerSlide, evidence, snapshot]);
  const { urls, failed } = useSlideImages(eventId, slideFileIds(slides), trayPhotos.map((photo) => photo.fileId));

  function update(next: SlideData[]) {
    onSlides(next);
  }

  function replace(id: string, slide: SlideData) {
    update(slides.map((item) => (item.id === id ? slide : item)));
  }

  function setImage(slideId: string, slot: number, ref: SlideImageRef | null) {
    const slide = slides.find((item) => item.id === slideId);
    if (!slide) return;
    const images = [...slide.images];
    images[slot] = ref;
    replace(slideId, { ...slide, images });
  }

  function addAfter(index: number) {
    if (slides.length >= MAX_SLIDES) return;
    const fresh = blankSlide(slides[index].kind);
    const next = [...slides.slice(0, index + 1), fresh, ...slides.slice(index + 1)];
    update(next);
    setActive(index + 1);
  }

  function move(index: number, delta: number) {
    const to = index + delta;
    if (to < 0 || to >= slides.length) return;
    const next = [...slides];
    [next[index], next[to]] = [next[to], next[index]];
    update(next);
    setActive(to);
  }

  function remove(id: string) {
    if (slides.length <= 1) return;
    const next = slides.filter((slide) => slide.id !== id);
    // A 총평 row belongs to a slide that is gone.
    const alive = new Set(reviewTargets(next).map((target) => target.id));
    update(next.map((slide) => slide.reviewRows
      ? { ...slide, reviewRows: Object.fromEntries(Object.entries(slide.reviewRows).filter(([key]) => alive.has(key))) }
      : slide));
    setDeleting(null);
    setPicker(null);
    setActive((current) => Math.max(0, Math.min(current, next.length - 1)));
  }

  function goTo(index: number) {
    const target = Math.max(0, Math.min(slides.length - 1, index));
    setActive(target);
    document.getElementById(`slide-edit-${slides[target].id}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
    const thumb = stripRef.current?.children[target] as HTMLElement | undefined;
    thumb?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }

  async function upload(file: File) {
    if (!picker) return;
    const target = picker;
    const contentType = contentTypeOf(file);
    if (!contentType) { setUploadError("PNG, JPG, WEBP 이미지만 올릴 수 있습니다."); return; }
    if (file.size > MAX_UPLOAD_BYTES) { setUploadError("8MB 이하의 이미지를 올려 주세요."); return; }
    setUploading(true);
    setUploadError(null);
    try {
      const query = new URLSearchParams({ name: file.name, commandId: `slide-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}` });
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/files?${query.toString()}`, {
        method: "POST", headers: { "content-type": contentType }, body: file,
      });
      const data = await response.json().catch(() => null) as { file?: Record<string, unknown>; error?: unknown } | null;
      const info = data?.file;
      if (!response.ok || !info || typeof info.fileId !== "string" || !info.fileId) {
        setUploadError(typeof data?.error === "string" ? data.error : "이미지를 올리지 못했습니다. 다시 시도하세요.");
        return;
      }
      const ref: SlideImageRef = { fileId: info.fileId, name: typeof info.name === "string" ? info.name : file.name };
      if (typeof info.width === "number" && typeof info.height === "number") { ref.width = info.width; ref.height = info.height; }
      setImage(target.slideId, target.slot, ref);
      setPicker(null);
    } catch {
      setUploadError("연결하지 못했습니다. 다시 시도하세요.");
    } finally {
      setUploading(false);
    }
  }

  const slotControls = (slide: SlideData) => (slot: number) => (
    <ProductButton type="button" variant="secondary" size="sm" disabled={locked}
      aria-label={`${KINDS[slide.kind].label} 이미지 ${slot + 1} ${slide.images[slot] ? "바꾸기" : "넣기"}`}
      onClick={() => { setUploadError(null); setPicker({ slideId: slide.id, slot }); }}>
      {slide.images[slot] ? "사진 바꾸기" : "사진 넣기"}
    </ProductButton>
  );

  return (
    <div className={styles.editor}>
      <div className={styles.toolbar}>
        <div className={styles.toolField}>
          <label htmlFor={templateId}>템플릿</label>
          <select id={templateId} value="default" disabled aria-describedby={`${templateId}-help`} onChange={() => undefined}>
            <option value="default">기본 템플릿</option>
          </select>
          <span id={`${templateId}-help`} className="sr-only">다른 템플릿은 추후 추가됩니다.</span>
        </div>
        <div className={styles.toolField}>
          <label htmlFor={ratioId}>문서 비율</label>
          <select id={ratioId} value={ratio} disabled={locked} onChange={(event) => onRatio(event.target.value)}>
            {RATIOS.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </div>
        <p className={styles.count}>{slides.length}장 · 최대 {MAX_SLIDES}장</p>
      </div>

      <div className={styles.strip} role="group" aria-label="슬라이드 목록">
        <ProductButton type="button" variant="ghost" aria-label="이전 슬라이드" disabled={active <= 0} onClick={() => goTo(active - 1)}>◀</ProductButton>
        <div className={styles.thumbs} ref={stripRef}>
          {slides.map((slide, index) => (
            <button key={slide.id} type="button" className={styles.thumb} data-active={index === active ? "true" : undefined}
              aria-label={`${index + 1}쪽 ${KINDS[slide.kind].label}으로 이동`} aria-current={index === active ? "true" : undefined}
              onClick={() => goTo(index)}>
              <span className={styles.thumbFrame} aria-hidden="true">
                <SlideFrame ratio={ratio}>
                  <ReportSlide slide={slide} slides={slides} ratio={ratio} mode="view" pageNumber={index + 1} snapshot={snapshot} imageUrls={urls} failedImages={failed} />
                </SlideFrame>
              </span>
              <span className={styles.thumbLabel}>{index + 1}. {KINDS[slide.kind].label}</span>
            </button>
          ))}
        </div>
        <ProductButton type="button" variant="ghost" aria-label="다음 슬라이드" disabled={active >= slides.length - 1} onClick={() => goTo(active + 1)}>▶</ProductButton>
      </div>

      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} />

      <ol className={styles.list}>
        {slides.map((slide, index) => {
          const def = KINDS[slide.kind];
          const slotLabel = picker && picker.slideId === slide.id
            ? def.images.labels?.[picker.slot] ?? `이미지 ${picker.slot + 1}` : "";
          return (
            <li key={slide.id} id={`slide-edit-${slide.id}`} className={styles.item} data-active={index === active ? "true" : undefined}>
              <div className={styles.itemHead}>
                <h4 className={styles.itemTitle}><span>{index + 1}</span> {def.label}</h4>
                {readOnly ? null : (
                  <div className={styles.itemActions}>
                    <ProductButton type="button" variant="ghost" icon={<PlusIcon />} disabled={locked || slides.length >= MAX_SLIDES} onClick={() => addAfter(index)}>페이지 추가</ProductButton>
                    <ProductButton type="button" variant="ghost" icon={<ArrowUpIcon />} disabled={locked || index === 0} onClick={() => move(index, -1)}>위로</ProductButton>
                    <ProductButton type="button" variant="ghost" icon={<ArrowDownIcon />} disabled={locked || index === slides.length - 1} onClick={() => move(index, 1)}>아래로</ProductButton>
                    <ProductButton type="button" variant="destructive" disabled={locked || slides.length <= 1} onClick={() => setDeleting(slide.id)}>삭제</ProductButton>
                  </div>
                )}
              </div>
              {deleting === slide.id ? (
                <ConsoleConfirm tone="danger" summary={`${index + 1}쪽 ${def.label} 슬라이드를 삭제합니다. 저장하기 전에는 되돌릴 수 있습니다.`}
                  confirmLabel="슬라이드 삭제" onConfirm={() => remove(slide.id)} onCancel={() => setDeleting(null)} />
              ) : null}
              <div className={styles.canvasWrap}>
                <SlideFrame ratio={ratio}>
                  <ReportSlide slide={slide} slides={slides} ratio={ratio} pageNumber={index + 1} snapshot={snapshot} imageUrls={urls} failedImages={failed}
                    mode={locked || narrow ? "view" : "edit"} onChange={(next) => replace(slide.id, next)} slotControls={slotControls(slide)} />
                </SlideFrame>
              </div>
              {narrow && !locked ? (
                <SlideFields slide={slide} slides={slides} onChange={(next) => replace(slide.id, next)}
                  onPick={(slot) => { setUploadError(null); setPicker({ slideId: slide.id, slot }); }} />
              ) : null}
              {picker && picker.slideId === slide.id && !locked ? (
                <div className={styles.picker} role="group" aria-label={`${slotLabel} 사진 선택`}>
                  <p className={styles.pickerTitle}>{slotLabel}</p>
                  <div className={styles.pickerActions}>
                    <ProductButton type="button" variant="secondary" icon={<UploadIcon />} busy={uploading} disabled={uploading} onClick={() => fileInput.current?.click()}>사진 올리기</ProductButton>
                    {slide.images[picker.slot]
                      ? <ProductButton type="button" variant="ghost" disabled={uploading} onClick={() => { setImage(slide.id, picker.slot, null); setPicker(null); }}>빼기</ProductButton>
                      : null}
                    <ProductButton type="button" variant="ghost" onClick={() => setPicker(null)}>닫기</ProductButton>
                  </div>
                  {uploadError ? <p className={styles.pickerError} role="alert">{uploadError}</p> : null}
                  {def.images.evidence ? (
                    <div>
                      <p className={styles.pickerHelp}>현장 사진에서 고르기</p>
                      {trayPhotos.length ? (
                        <ul className={styles.tray}>
                          {trayPhotos.map((photo) => (
                            <li key={photo.fileId}>
                              <button type="button" className={styles.trayPhoto} aria-label={`${photo.name || "현장 사진"} 선택`}
                                onClick={() => { setImage(slide.id, picker.slot, photo); setPicker(null); }}>
                                {urls[photo.fileId]
                                  // eslint-disable-next-line @next/next/no-img-element
                                  ? <img src={urls[photo.fileId]} alt="" />
                                  : <span>{failed[photo.fileId] ? "불러오기 실패" : "불러오는 중"}</span>}
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : <p className={styles.pickerHelp}>이 슬라이드의 현장 사진이 없습니다. 현장 사진 화면에서 올리거나 사진 올리기를 사용하세요.</p>}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// Phone layout: the slide above is a scaled-down picture, the same fixed slots
// are edited here as a plain labelled form.
function SlideFields({ slide, slides, onChange, onPick }: { slide: SlideData; slides: SlideData[]; onChange: (next: SlideData) => void; onPick: (slot: number) => void }) {
  const def = KINDS[slide.kind];
  const targets = def.review ? reviewTargets(slides) : [];
  return (
    <div className={styles.fields}>
      {def.fields.map((field) => (
        <label key={field.key} className={styles.fieldRow}>
          <span>{field.label}</span>
          {field.box
            ? <textarea value={slide.texts[field.key] ?? ""} maxLength={field.max} rows={5} onChange={(event) => onChange({ ...slide, texts: { ...slide.texts, [field.key]: event.target.value } })} />
            : <input value={slide.texts[field.key] ?? ""} maxLength={field.max} onChange={(event) => onChange({ ...slide, texts: { ...slide.texts, [field.key]: event.target.value } })} />}
        </label>
      ))}
      {slide.rows && def.table ? (
        <fieldset className={styles.fieldSet}>
          <legend>{def.table.header.join(" / ")}</legend>
          {slide.rows.map((row, r) => (
            <div key={r} className={styles.rowPair}>
              {row.map((cell, c) => (
                <input key={c} value={cell} maxLength={300} aria-label={`${def.table?.header[c]} ${r + 1}행`}
                  onChange={(event) => onChange({ ...slide, rows: slide.rows?.map((item, i) => (i === r ? item.map((value, j) => (j === c ? event.target.value : value)) : item)) })} />
              ))}
            </div>
          ))}
        </fieldset>
      ) : null}
      {def.review ? (
        <fieldset className={styles.fieldSet}>
          <legend>부분별 평가</legend>
          {targets.map((target) => (
            <div key={target.id} className={styles.rowGroup}>
              <strong>{target.label}</strong>
              {[0, 1].map((c) => (
                <input key={c} value={slide.reviewRows?.[target.id]?.[c] ?? ""} maxLength={300} placeholder={def.review?.header[c + 1]} aria-label={`${target.label} ${def.review?.header[c + 1]}`}
                  onChange={(event) => {
                    const row = [...(slide.reviewRows?.[target.id] ?? ["", ""])] as [string, string];
                    row[c] = event.target.value;
                    onChange({ ...slide, reviewRows: { ...(slide.reviewRows ?? {}), [target.id]: row } });
                  }} />
              ))}
            </div>
          ))}
        </fieldset>
      ) : null}
      {def.images.max > 0 ? (
        <fieldset className={styles.fieldSet}>
          <legend>이미지</legend>
          {slide.images.map((image, slot) => (
            <div key={slot} className={styles.slotRow}>
              <span>{def.images.labels?.[slot] ?? `이미지 ${slot + 1}`}{image ? ` · ${image.name || "선택됨"}` : " · 비어 있음"}</span>
              {def.images.captions ? (
                <input value={slide.captions?.[slot] ?? ""} maxLength={60} placeholder="이미지 이름" aria-label={`이미지 ${slot + 1} 이름`}
                  onChange={(event) => { const captions = [...(slide.captions ?? [])]; captions[slot] = event.target.value; onChange({ ...slide, captions }); }} />
              ) : null}
              <ProductButton type="button" variant="secondary" onClick={() => onPick(slot)}>{image ? "사진 바꾸기" : "사진 넣기"}</ProductButton>
            </div>
          ))}
        </fieldset>
      ) : null}
    </div>
  );
}
