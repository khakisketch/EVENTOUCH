"use client";

import { createPortal } from "react-dom";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import SitePhotoPanel, { type AttendeePhoto, type PhotoSource } from "./SitePhotoPanel";
import { PlusIcon } from "../../../console-ui/ConsoleIcons";
import { consoleFetch } from "../../../../../lib/console-api";
import {
  ADD_KIND_HINTS, ADD_KINDS, ALT_MAX, EVIDENCE_KEYS, FONT_SIZE, KINDS, MAX_ELEMENTS, MAX_SLIDES, PALETTE, RATIOS, snapshotEvidence,
  type ElementStyle, type ReportElement, type ReportSlide as SlideData, type SlideImageRef,
} from "../../../../../lib/report-slides.cjs";
import {
  addBlankSlide, addElement, addTemplateSlide, clamp, commit, createHistory, duplicateElement, duplicateSlide, elementLabel, moveElement, moveSlide,
  redo, removeElement, removeSlide, reorderElement, resetSlideLayout, resizeElement, resizeRect, moveRect, setBackground, undo, updateElement,
  type Handle, type History,
} from "../../../../../lib/report-slide-model.cjs";
import { buildDefaultSlide, buildDefaultSlides } from "../../../../../lib/report-slide-layout.cjs";
import ReportSlide, { SlideFrame, type ElementInteraction } from "./ReportSlide";
import { slideFileIds, useSlideImages } from "./use-slide-images";
import {
  ChevronLeftToolIcon, ChevronRightToolIcon, ImageToolIcon, PaletteToolIcon, RedoToolIcon, ResetToolIcon, ShapeToolIcon, TextToolIcon, UndoToolIcon,
} from "./SlideToolIcons";
import styles from "./report-slide-editor.module.css";

// 2026-12-21 owner: 보고서 전체 자유 편집 (reverses the 2026-12-18 fixed slots).
// Every slide is a list of elements: text boxes, photos and shapes that can be
// moved, resized, added and deleted. Desktop edits; a phone shows the deck read-only.

const ACCEPTED = new Map([["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]);
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const DRAG_THRESHOLD = 3;

export type EvidenceByKind = Record<string, SlideImageRef[]>;

type Props = {
  eventId: string;
  slides: SlideData[];
  ratio: string;
  snapshot: unknown;
  /** Live evidence photos per section (the picker); the frozen snapshot refs are merged in. */
  evidence: EvidenceByKind;
  /** fileId → 출처(직접 올림/참가자 사진 가져옴): 「현장 사진」 판의 출처 표시. */
  evidenceSources?: Record<string, PhotoSource>;
  /** 올린 사진을 현장 사진으로 등록한다(없으면 슬라이드에만 넣는다). 실패하면 문장을 돌려준다. */
  onRegisterPhoto?: (ref: SlideImageRef) => Promise<string | null>;
  /** 승인한 참가자 사진과 그 가져오기(「참가자 사진 가져오기」). */
  attendeePhotos?: AttendeePhoto[];
  onImportAttendee?: (photoIds: string[]) => Promise<string | null>;
  readOnly: boolean;
  disabled?: boolean;
  /** Report creation time and event name: the cover text of a reset slide. */
  createdAt?: string;
  eventName?: string;
  onSlides: (slides: SlideData[]) => void;
  onRatio: (ratio: string) => void;
  /** 보기 화면의 「＋ 슬라이드 추가」: 편집을 연 뒤 추가 창을 띄운다. */
  onAddRequest?: () => void;
  /** 지금 보는 쪽(0부터): 「화면으로 열기」가 그 쪽부터 열린다. */
  onActive?: (index: number) => void;
  /** 「예시 복원」 버튼을 옮겨 그릴 자리(전체 화면 편집의 위 바). 없으면 도구줄에 둔다. */
  restoreSlot?: HTMLElement | null;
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

type Picker = { mode: "new" } | { mode: "replace"; id: string } | null;
type Drag = {
  id: string; handle?: Handle; startX: number; startY: number; unitX: number; unitY: number;
  rect: { x: number; y: number; w: number; h: number }; moved: boolean; slideId: string;
};

const WEIGHT_LABELS: Array<[number, string]> = [[400, "보통"], [700, "굵게"], [800, "아주 굵게"]];
const ALIGN_LABELS: Array<[string, string]> = [["left", "왼쪽"], ["center", "가운데"], ["right", "오른쪽"]];
const VALIGN_LABELS: Array<[string, string]> = [["top", "위"], ["middle", "가운데"], ["bottom", "아래"]];

function swatchName(color: string): string {
  const names: Record<string, string> = {
    "#262626": "먹색", "#7F7F7F": "회색", "#404040": "진회색", "#BFBFBF": "연회색", "#F5F5F5": "아주 연한 회색", "#FFFFFF": "흰색", "#E76D26": "오렌지", "#1F5FA8": "파랑",
  };
  return names[color] ?? color;
}

function Swatches({ label, value, allowNone, onPick }: { label: string; value: string | undefined; allowNone?: boolean; onPick: (color: string) => void }) {
  return (
    <div className={styles.swatchGroup} role="group" aria-label={label}>
      <span className={styles.fieldLabel}>{label}</span>
      <div className={styles.swatches}>
        {allowNone ? (
          <button type="button" className={styles.swatch} data-none="1" aria-pressed={!value || value === "none"} aria-label={`${label} 없음`} onClick={() => onPick("none")} />
        ) : null}
        {PALETTE.map((color) => (
          <button key={color} type="button" className={styles.swatch} style={{ background: color }} aria-pressed={value?.toUpperCase() === color}
            aria-label={`${label} ${swatchName(color)}`} onClick={() => onPick(color)} />
        ))}
      </div>
    </div>
  );
}

export default function ReportSlideEditor({
  eventId, slides, ratio, snapshot, evidence, evidenceSources = {}, onRegisterPhoto, attendeePhotos, onImportAttendee, readOnly, disabled = false, createdAt = "", eventName = "", onSlides, onRatio, onAddRequest, onActive, restoreSlot,
}: Props) {
  const narrow = useNarrow();
  const [active, setActive] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picker, setPicker] = useState<Picker>(null);
  const [deleting, setDeleting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const pendingAdd = useRef(false);
  const [pickKind, setPickKind] = useState<string>("blank");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [, bump] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const historyRef = useRef<History<SlideData[]>>(createHistory<SlideData[]>());
  const slidesRef = useRef(slides);
  const dragRef = useRef<Drag | null>(null);
  const ratioId = useId();
  const locked = readOnly || disabled;
  const editing = !locked && !narrow;
  slidesRef.current = slides;

  const index = Math.min(active, slides.length - 1);
  const slide = slides[index];
  const selected = slide?.elements?.find((element) => element.id === selectedId) ?? null;

  // Photos offered for a new or replaced photo: every site-photo section, then the frozen refs.
  const trayPhotos = useMemo(() => {
    const merged = new Map<string, SlideImageRef>();
    for (const section of EVIDENCE_KEYS) {
      for (const ref of [...(evidence[section] ?? []), ...snapshotEvidence(snapshot, section)]) if (!merged.has(ref.fileId)) merged.set(ref.fileId, ref);
    }
    return [...merged.values()];
  }, [evidence, snapshot]);
  const usedIds = useMemo(() => new Set(slideFileIds(slides)), [slides]);
  const { urls, failed } = useSlideImages(eventId, slideFileIds(slides), narrow ? [] : trayPhotos.map((photo) => photo.fileId));

  // 「슬라이드 추가」 창의 틀 미리보기: 창을 열었을 때만 만든다.
  const templatePreviews = useMemo(() => {
    const out: Record<string, SlideData> = {};
    if (!adding) return out;
    for (const kind of ADD_KINDS) {
      out[kind] = kind === "blank"
        ? { id: "preview-blank", kind: "blank", background: "#FFFFFF", elements: [] }
        : buildDefaultSlide(kind, snapshot, { id: `preview-${kind}`, ratio, createdAt, eventName }) as SlideData;
    }
    return out;
  }, [adding, snapshot, ratio, createdAt, eventName]);

  // ---- state changes: every one goes through history -------------------------

  function apply(next: SlideData[], key = "") {
    historyRef.current = commit(historyRef.current, slidesRef.current, key);
    slidesRef.current = next;
    onSlides(next);
    bump((value) => value + 1);
  }

  function change(next: SlideData, key = "") {
    apply(slidesRef.current.map((item, i) => (i === index ? next : item)), key);
  }

  function undoStep() {
    const result = undo(historyRef.current, slidesRef.current);
    if (!result) return;
    historyRef.current = result.history;
    slidesRef.current = result.value;
    onSlides(result.value);
    setNotice("되돌렸습니다.");
    bump((value) => value + 1);
  }

  function redoStep() {
    const result = redo(historyRef.current, slidesRef.current);
    if (!result) return;
    historyRef.current = result.history;
    slidesRef.current = result.value;
    onSlides(result.value);
    setNotice("다시 실행했습니다.");
    bump((value) => value + 1);
  }

  useEffect(() => {
    if (index !== active) setActive(index);
  }, [index, active]);

  useEffect(() => { onActive?.(index); }, [index, onActive]);

  // 보기에서 「슬라이드 추가」를 눌러 편집이 열리면 곧바로 추가 창을 띄운다.
  useEffect(() => {
    if (pendingAdd.current && !locked && !narrow) { pendingAdd.current = false; setPickKind("blank"); setAdding(true); }
  }, [locked, narrow]);

  // A selected element that no longer exists (undo, slide change) is dropped.
  useEffect(() => {
    if (selectedId && slide && !slide.elements?.some((element) => element.id === selectedId)) setSelectedId(null);
  }, [selectedId, slide]);

  function focusElement(id: string) {
    window.requestAnimationFrame(() => {
      canvasRef.current?.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    });
  }

  // ---- slides ------------------------------------------------------------------

  function selectSlide(next: number) {
    setActive(Math.max(0, Math.min(slides.length - 1, next)));
    setSelectedId(null);
    setPicker(null);
  }

  function addSlide() {
    const result = addBlankSlide(slides, index);
    if (result.index < 0) return;
    apply(result.slides);
    selectSlide(result.index);
    setNotice(`${result.index + 1}쪽에 빈 슬라이드를 추가했습니다.`);
  }

  // 2026-12-21 owner: 사진 보고서를 codex 시안대로 — 「+ 슬라이드 추가」는 빈 슬라이드와 틀 종류를 고르는 창을 연다.
  function addTemplate(kind: string) {
    setAdding(false);
    if (kind === "blank") { addSlide(); return; }
    const result = addTemplateSlide(slides, index, kind, snapshot, { ratio, createdAt, eventName });
    if (result.index < 0) return;
    apply(result.slides);
    selectSlide(result.index);
    setNotice(`${result.index + 1}쪽에 ${KINDS[kind]?.label ?? "슬라이드"} 슬라이드를 추가했습니다.`);
  }

  function copySlide() {
    const result = duplicateSlide(slides, index);
    if (result.index < 0) return;
    apply(result.slides);
    selectSlide(result.index);
    setNotice(`${index + 1}쪽을 복제했습니다.`);
  }

  function shiftSlide(delta: number) {
    const result = moveSlide(slides, index, delta);
    if (result.index === index) return;
    apply(result.slides);
    setActive(result.index);
    setNotice(`${result.index + 1}쪽으로 옮겼습니다.`);
  }

  function dropSlide() {
    const result = removeSlide(slides, index);
    setDeleting(false);
    if (result.slides === slides) return;
    apply(result.slides);
    selectSlide(result.index);
    setNotice("슬라이드를 삭제했습니다. 저장하기 전에는 되돌릴 수 있습니다.");
  }

  // 「예시 복원」: 덱 전체를 처음 틀(기본 16장)로. 저장하기 전에는 서버에 반영되지 않고 Ctrl+Z로 되돌릴 수 있다.
  function restoreDeck() {
    setRestoring(false);
    apply(buildDefaultSlides(snapshot, { createdAt, eventName, ratio }) as SlideData[]);
    setActive(0);
    setSelectedId(null);
    setNotice("처음 16장으로 복원했습니다. 저장하기 전에는 서버에 반영되지 않습니다.");
  }

  function resetSlide() {
    setResetting(false);
    apply(resetSlideLayout(slides, index, snapshot, { ratio, createdAt, eventName }));
    setSelectedId(null);
    setNotice("기본 배치로 되돌렸습니다.");
  }

  // ---- elements ----------------------------------------------------------------

  function addNew(kind: "text" | "image" | "shape", init: Partial<ReportElement> = {}) {
    if (!slide) return;
    const result = addElement(slide, kind, init);
    if (!result.id) { setNotice(`한 슬라이드에는 요소를 ${MAX_ELEMENTS}개까지 넣을 수 있습니다.`); return; }
    change(result.slide);
    setSelectedId(result.id);
    setNotice(kind === "text" ? "글상자를 추가했습니다." : kind === "image" ? "사진 칸을 추가했습니다." : "도형을 추가했습니다.");
    focusElement(result.id);
  }

  function patchSelected(patch: Partial<ReportElement>, key = "") {
    if (!slide || !selected) return;
    change(updateElement(slide, selected.id, patch), key);
  }

  function patchStyle(style: ElementStyle, key = "") {
    patchSelected({ style }, key || `style-${selected?.id}-${Object.keys(style).join(",")}`);
  }

  function dropElement(id: string) {
    if (!slide) return;
    const target = slide.elements?.find((element) => element.id === id);
    change(removeElement(slide, id));
    setSelectedId(null);
    setNotice(`${target ? elementLabel(target) : "요소"}를 지웠습니다. 되돌리려면 Ctrl+Z를 누르세요.`);
    window.requestAnimationFrame(() => canvasRef.current?.focus());
  }

  function copyElement(id: string) {
    if (!slide) return;
    const result = duplicateElement(slide, id);
    if (!result.id) { setNotice(`한 슬라이드에는 요소를 ${MAX_ELEMENTS}개까지 넣을 수 있습니다.`); return; }
    change(result.slide);
    setSelectedId(result.id);
    focusElement(result.id);
  }

  function pickPhoto(ref: SlideImageRef) {
    // 판에서 바로 누르면: 고른 사진 칸이 있으면 그 사진을 바꾸고, 없으면 새 사진으로 넣는다.
    const target: Picker = picker ?? (selected?.kind === "image" ? { mode: "replace", id: selected.id } : { mode: "new" });
    if (target.mode === "replace") {
      if (slide) change(updateElement(slide, target.id, { imageRef: ref, asset: undefined }));
    } else {
      // A new photo is placed 60% of the slide tall, at its own proportions.
      const canvas = ratio === "4:3" ? { w: 1280, h: 960 } : { w: 1280, h: 720 };
      const aspect = ref.width && ref.height ? ref.width / ref.height : 4 / 3;
      const height = 60;
      const width = clamp(((height / 100) * canvas.h * aspect / canvas.w) * 100, 10, 80);
      addNew("image", { imageRef: ref, fit: "cover", w: width, h: height, x: (100 - width) / 2, y: 20 });
    }
    setPicker(null);
  }

  async function upload(file: File) {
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
      if (onRegisterPhoto) {
        const registered = await onRegisterPhoto(ref);
        if (registered) { setUploadError(registered); return; }
      }
      pickPhoto(ref);
    } catch {
      setUploadError("연결하지 못했습니다. 다시 시도하세요.");
    } finally {
      setUploading(false);
    }
  }

  // ---- pointer and keyboard on the canvas ----------------------------------------

  function onPointerDown(event: PointerEvent<HTMLElement>, element: ReportElement, handle?: Handle) {
    setSelectedId(element.id);
    if (!editing || event.button !== 0 || !slide) return;
    const frame = (event.currentTarget as HTMLElement).closest("[data-slide-frame]") as HTMLElement | null;
    const box = frame?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-el-id]")?.focus({ preventScroll: true });
    const drag: Drag = {
      id: element.id, handle, startX: event.clientX, startY: event.clientY,
      unitX: 100 / box.width, unitY: 100 / box.height,
      rect: { x: element.x, y: element.y, w: element.w, h: element.h }, moved: false, slideId: slide.id,
    };
    dragRef.current = drag;
    const move = (ev: globalThis.PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      const dx = ev.clientX - current.startX;
      const dy = ev.clientY - current.startY;
      if (!current.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      current.moved = true;
      const pctX = dx * current.unitX;
      const pctY = dy * current.unitY;
      const rect = current.handle ? resizeRect(current.rect, current.handle, pctX, pctY) : moveRect(current.rect, pctX, pctY);
      const list = slidesRef.current;
      const at = list.findIndex((item) => item.id === current.slideId);
      if (at < 0) return;
      apply(list.map((item, i) => (i === at ? updateElement(item, current.id, rect) : item)), `drag-${current.id}`);
    };
    const stop = () => {
      dragRef.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  function openElement(element: ReportElement) {
    if (!editing) return;
    if (element.kind === "text") textRef.current?.focus();
    else if (element.kind === "image" && !element.asset) { setUploadError(null); setPicker({ mode: "replace", id: element.id }); }
  }

  function onElementKeyDown(event: KeyboardEvent<HTMLElement>, element: ReportElement) {
    if (!editing || !slide) return;
    const step = event.shiftKey ? 5 : 1;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (event.key in arrows && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const [dx, dy] = arrows[event.key];
      // Alt resizes from the bottom-right corner instead of moving.
      change(event.altKey ? resizeElement(slide, element.id, "se", dx, dy) : moveElement(slide, element.id, dx, dy), `key-${element.id}`);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      dropElement(element.id);
    } else if (event.key === "Enter") {
      event.preventDefault();
      openElement(element);
    } else if (event.key === "Escape") {
      setSelectedId(null);
    }
  }

  const interaction: ElementInteraction = {
    selectedId,
    onPointerDown,
    onKeyDown: onElementKeyDown,
    onFocus: (element) => setSelectedId(element.id),
    onOpen: openElement,
  };

  function onEditorKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!editing) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redoStep(); else undoStep();
    } else if (mod && event.key.toLowerCase() === "y") {
      event.preventDefault();
      redoStep();
    }
  }

  const canUndo = historyRef.current.past.length > 0;
  const canRedo = historyRef.current.future.length > 0;
  const kindLabel = slide ? KINDS[slide.kind]?.label ?? "슬라이드" : "";

  if (!slide) return null;

  // ---- phone / read-only ---------------------------------------------------------

  const preview = (
    <ol className={styles.previewList} aria-label="슬라이드 미리보기">
      {slides.map((item, i) => (
        <li key={item.id} className={styles.previewItem}>
          <p className={styles.previewTitle}>{i + 1}. {KINDS[item.kind]?.label ?? "슬라이드"}</p>
          <div className={styles.canvasWrap}>
            <SlideFrame ratio={ratio}>
              <ReportSlide slide={item} pageNumber={i + 1} mode="view" imageUrls={urls} failedImages={failed} />
            </SlideFrame>
          </div>
        </li>
      ))}
    </ol>
  );

  if (narrow) {
    return (
      <div className={styles.editor}>
        {!readOnly ? <p className={styles.note} role="note">슬라이드 편집은 넓은 화면(태블릿·PC)에서 할 수 있습니다. 여기서는 미리보기만 보입니다.</p> : null}
        {preview}
      </div>
    );
  }

  const style: ElementStyle = selected?.style ?? {};
  const restoreButton = (
    <ProductButton type="button" variant="ghost" icon={<ResetToolIcon />} title="처음 16장으로 복원" disabled={locked} onClick={() => setRestoring(true)}>예시 복원</ProductButton>
  );

  return (
    <>
    <div className={styles.editor} onKeyDown={onEditorKeyDown}>
      <div className={styles.toolbar} role="toolbar" aria-label="슬라이드 도구">
        <div className={styles.ratioSwitch} role="radiogroup" aria-label="문서 비율">
          {([["16:9", "가로형 16:9"], ["4:3", "표준형 4:3"]] as const).map(([value, label]) => (
            <label key={value} className={styles.ratioOption} data-checked={ratio === value ? "true" : undefined}>
              <input type="radio" name={`${ratioId}-ratio`} value={value} checked={ratio === value} disabled={locked} onChange={() => onRatio(value)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {!locked ? (
          <div className={styles.toolGroup} role="group" aria-label="넣기">
            <ProductButton type="button" variant="ghost" icon={<TextToolIcon />} title="글상자 넣기" onClick={() => addNew("text")}>글상자</ProductButton>
            <ProductButton type="button" variant="ghost" icon={<ImageToolIcon />} title="사진 넣기" onClick={() => { setUploadError(null); setPicker({ mode: "new" }); window.requestAnimationFrame(() => document.querySelector("[data-site-photo-panel]")?.scrollIntoView({ block: "nearest" })); }}>사진</ProductButton>
            <ProductButton type="button" variant="ghost" icon={<ShapeToolIcon />} title="도형 넣기" onClick={() => addNew("shape")}>도형</ProductButton>
            <ProductButton type="button" variant="ghost" icon={<PlusIcon />} title="슬라이드 추가" disabled={slides.length >= MAX_SLIDES} onClick={() => { setPickKind("blank"); setAdding(true); }}>슬라이드 추가</ProductButton>
            <ProductButton type="button" variant="ghost" icon={<PaletteToolIcon />} title="배경색 고르기" onClick={() => { setSelectedId(null); setPicker(null); window.requestAnimationFrame(() => document.getElementById(`${ratioId}-bg`)?.scrollIntoView({ block: "nearest" })); }}>배경</ProductButton>
          </div>
        ) : null}
        {!locked ? (
          <div className={styles.toolGroup} role="group" aria-label="실행 취소">
            <ProductButton type="button" variant="ghost" icon={<UndoToolIcon />} title="되돌리기 (Ctrl+Z)" disabled={!canUndo} onClick={undoStep} aria-keyshortcuts="Control+Z">되돌리기</ProductButton>
            <ProductButton type="button" variant="ghost" icon={<RedoToolIcon />} title="다시 실행 (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redoStep} aria-keyshortcuts="Control+Shift+Z">다시 실행</ProductButton>
            {restoreSlot === undefined ? restoreButton : null}
          </div>
        ) : null}
        <p className={styles.count}>{slides.length}장 · 최대 {MAX_SLIDES}장</p>
      </div>

      <p className={styles.srOnly} role="status" aria-live="polite">{notice}</p>
      {readOnly ? <p className={styles.note} role="note">공유 완료 버전이거나 편집 중이 아닙니다. 고치려면 「슬라이드 편집」을 누르세요.</p> : null}

      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} />

      <div className={styles.workbench} data-readonly={readOnly ? "true" : undefined}>
        <nav className={styles.rail} aria-label="슬라이드 목록">
          <p className={styles.railHead}>슬라이드 {slides.length}</p>
          <ol className={styles.thumbs}>
            {slides.map((item, i) => (
              <li key={item.id}>
                <button type="button" className={styles.thumb} data-active={i === index ? "true" : undefined}
                  aria-label={`${i + 1}쪽(${KINDS[item.kind]?.label ?? "슬라이드"}) 보기`} aria-current={i === index ? "true" : undefined}
                  onClick={() => selectSlide(i)}>
                  <span className={styles.thumbNo} aria-hidden="true">{i + 1}</span>
                  <span className={styles.thumbFrame} aria-hidden="true">
                    <SlideFrame ratio={ratio}>
                      <ReportSlide slide={item} pageNumber={i + 1} mode="view" imageUrls={urls} failedImages={failed} showEmptyFrames={!locked} />
                    </SlideFrame>
                  </span>
                  <span className={styles.thumbLabel}>{KINDS[item.kind]?.label ?? "슬라이드"}</span>
                </button>
              </li>
            ))}
          </ol>
          {!readOnly ? (
            <div className={styles.railActions} role="group" aria-label="슬라이드 관리">
              <ProductButton type="button" variant="ghost" icon={<PlusIcon />} className={styles.addSlide} disabled={locked || slides.length >= MAX_SLIDES} onClick={() => { setPickKind("blank"); setAdding(true); }}>슬라이드 추가</ProductButton>
              <div className={styles.railTools}>
                <ProductButton type="button" variant="ghost" disabled={locked || slides.length >= MAX_SLIDES} onClick={copySlide}>복제</ProductButton>
                <ProductButton type="button" variant="ghost" disabled={locked || index === 0} onClick={() => shiftSlide(-1)}>위로</ProductButton>
                <ProductButton type="button" variant="ghost" disabled={locked || index === slides.length - 1} onClick={() => shiftSlide(1)}>아래로</ProductButton>
                <ProductButton type="button" variant="destructive" disabled={locked || slides.length <= 1} onClick={() => setDeleting(true)}>삭제</ProductButton>
              </div>
            </div>
          ) : null}
        </nav>

        <section className={styles.stage} aria-label={`${index + 1}쪽 ${kindLabel}`}>
          {deleting ? (
            <ConsoleConfirm tone="danger" summary={`${index + 1}쪽 ${kindLabel} 슬라이드를 삭제합니다. 저장하기 전에는 Ctrl+Z로 되돌릴 수 있습니다.`}
              confirmLabel="슬라이드 삭제" onConfirm={dropSlide} onCancel={() => setDeleting(false)} />
          ) : null}
          {restoring ? (
            <ConsoleConfirm tone="danger" summary="슬라이드 전체를 처음 16장으로 되돌립니다. 지금까지 고친 글·사진·순서가 사라집니다. 저장하기 전에는 서버에 반영되지 않고 Ctrl+Z로 되돌릴 수 있습니다."
              confirmLabel="예시로 복원" onConfirm={restoreDeck} onCancel={() => setRestoring(false)} />
          ) : null}
          {resetting ? (
            <ConsoleConfirm tone="danger" summary={`${index + 1}쪽을 처음 배치로 되돌립니다. 이 슬라이드에서 고친 글·사진·위치가 기본값으로 바뀝니다. 저장하기 전에는 Ctrl+Z로 되돌릴 수 있습니다.`}
              confirmLabel="기본 배치로 되돌리기" onConfirm={resetSlide} onCancel={() => setResetting(false)} />
          ) : null}
          <div className={styles.canvasWrap} ref={canvasRef} tabIndex={-1}
            onPointerDown={(event) => { if (editing && event.target === event.currentTarget) setSelectedId(null); }}>
            <SlideFrame ratio={ratio}>
              <ReportSlide slide={slide} pageNumber={index + 1} mode={editing ? "edit" : "view"} imageUrls={urls} failedImages={failed}
                interaction={editing ? interaction : undefined} />
            </SlideFrame>
          </div>
          {editing && !slide.elements?.length ? (
            <p className={styles.note} role="note">비어 있는 슬라이드입니다. 위의 글상자·사진·도형 버튼으로 채우세요.</p>
          ) : null}
          <p className={styles.stageMeta}>{index + 1} / {slides.length}장 · {ratio}{editing ? " · 항목을 선택하면 오른쪽에서 수정할 수 있어요." : ""}</p>
          {!editing ? (
            <div className={styles.viewNav} role="group" aria-label="슬라이드 넘기기">
              <ProductButton type="button" variant="ghost" icon={<ChevronLeftToolIcon />} disabled={index === 0} onClick={() => selectSlide(index - 1)}>이전</ProductButton>
              {onAddRequest ? <ProductButton type="button" variant="ghost" icon={<PlusIcon />} disabled={disabled} onClick={() => { pendingAdd.current = true; onAddRequest(); }}>슬라이드 추가</ProductButton> : null}
              <ProductButton type="button" variant="ghost" endContent={<ChevronRightToolIcon />} disabled={index >= slides.length - 1} onClick={() => selectSlide(index + 1)}>다음</ProductButton>
            </div>
          ) : null}
          {editing ? <p className={styles.help}>요소를 눌러 고르고 끌어 옮깁니다. 모서리를 끌면 크기가 바뀝니다. 키보드: 방향키 1%(Shift 5%) 이동, Alt+방향키 크기, Delete 지우기, Enter 내용 고치기.</p> : null}
        </section>

        {editing ? (
          <aside className={styles.panel} aria-label={selected ? `${elementLabel(selected)} 속성` : "슬라이드 속성"}>
            <SitePhotoPanel photos={trayPhotos} sources={evidenceSources} urls={urls} failed={failed} usedIds={usedIds}
              attendeePhotos={attendeePhotos} onImportAttendee={onImportAttendee} eventId={eventId}
              onInsert={pickPhoto} insertLabel={selected?.kind === "image" ? "이 칸에 넣기" : "슬라이드에 넣기"}
              onUpload={() => { setUploadError(null); fileInput.current?.click(); }} uploading={uploading} uploadError={uploadError}
              importHref={`/console/events/${encodeURIComponent(eventId)}/programs/photo`} />

            {selected ? (
              <div className={styles.fields}>
                <p className={styles.panelTitle}>{elementLabel(selected, 14)}</p>
                {selected.kind === "text" ? (
                  <>
                    <label className={styles.fieldRow}>
                      <span className={styles.fieldLabel}>내용</span>
                      <textarea ref={textRef} value={selected.text ?? ""} maxLength={2000} rows={5}
                        onChange={(event) => patchSelected({ text: event.target.value }, `text-${selected.id}`)} />
                    </label>
                    <div className={styles.pair}>
                      <label className={styles.fieldRow}>
                        <span className={styles.fieldLabel}>크기</span>
                        <input type="number" inputMode="numeric" min={FONT_SIZE.min} max={FONT_SIZE.max} step={1} value={style.size ?? FONT_SIZE.default}
                          onChange={(event) => { const size = Math.round(Number(event.target.value)); if (Number.isFinite(size)) patchStyle({ size: clamp(size, FONT_SIZE.min, FONT_SIZE.max) }, `size-${selected.id}`); }} />
                      </label>
                      <label className={styles.fieldRow}>
                        <span className={styles.fieldLabel}>굵기</span>
                        <select value={style.weight ?? 400} onChange={(event) => patchStyle({ weight: Number(event.target.value) })}>
                          {WEIGHT_LABELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                    </div>
                    <div className={styles.pair}>
                      <label className={styles.fieldRow}>
                        <span className={styles.fieldLabel}>가로 정렬</span>
                        <select value={style.align ?? "left"} onChange={(event) => patchStyle({ align: event.target.value as ElementStyle["align"] })}>
                          {ALIGN_LABELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                      <label className={styles.fieldRow}>
                        <span className={styles.fieldLabel}>세로 정렬</span>
                        <select value={style.valign ?? "top"} onChange={(event) => patchStyle({ valign: event.target.value as ElementStyle["valign"] })}>
                          {VALIGN_LABELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                    </div>
                    <Swatches label="글자색" value={style.color ?? "#262626"} onPick={(color) => patchStyle({ color })} />
                    <Swatches label="상자 색" value={style.fill} allowNone onPick={(fill) => patchStyle({ fill })} />
                  </>
                ) : null}
                {selected.kind === "image" ? (
                  <>
                    {!selected.asset ? (
                      <ProductButton type="button" variant="ghost" onClick={() => { setUploadError(null); setPicker({ mode: "replace", id: selected.id }); }}>
                        {selected.imageRef ? "사진 교체" : "사진 넣기"}
                      </ProductButton>
                    ) : <p className={styles.help}>MAI Partners 기본 로고입니다.</p>}
                    <label className={styles.fieldRow}>
                      <span className={styles.fieldLabel}>맞춤</span>
                      <select value={selected.fit ?? "cover"} onChange={(event) => patchSelected({ fit: event.target.value as "cover" | "contain" })}>
                        <option value="cover">칸을 가득 채우기</option>
                        <option value="contain">사진 전체 보이기</option>
                      </select>
                    </label>
                    <label className={styles.fieldRow}>
                      <span className={styles.fieldLabel}>사진 설명</span>
                      <textarea value={selected.alt ?? ""} maxLength={ALT_MAX} rows={2} aria-describedby={`${ratioId}-alt-help`}
                        onChange={(event) => patchSelected({ alt: event.target.value }, `alt-${selected.id}`)} />
                    </label>
                    <p className={styles.help} id={`${ratioId}-alt-help`}>사진을 볼 수 없는 분께 읽어 주는 글입니다. 어떤 장면인지 짧게 적으세요.</p>
                    {selected.imageRef ? <ProductButton type="button" variant="ghost" onClick={() => patchSelected({ imageRef: null })}>사진 빼기</ProductButton> : null}
                  </>
                ) : null}
                {selected.kind === "shape" ? (
                  <>
                    <label className={styles.fieldRow}>
                      <span className={styles.fieldLabel}>모양</span>
                      <select value={selected.shape ?? "rect"} onChange={(event) => patchSelected({ shape: event.target.value as "rect" | "ellipse" })}>
                        <option value="rect">사각형</option>
                        <option value="ellipse">원</option>
                      </select>
                    </label>
                    <Swatches label="채우기" value={style.fill} allowNone onPick={(fill) => patchStyle({ fill })} />
                    <Swatches label="테두리" value={style.line} allowNone onPick={(line) => patchStyle({ line })} />
                  </>
                ) : null}
                <fieldset className={styles.fieldSet}>
                  <legend>위치와 크기 (%)</legend>
                  <div className={styles.quad}>
                    {([["x", "가로 위치"], ["y", "세로 위치"], ["w", "너비"], ["h", "높이"]] as const).map(([key, label]) => (
                      <label key={key} className={styles.fieldRow}>
                        <span className={styles.fieldLabel}>{label}</span>
                        <input type="number" inputMode="decimal" min={0} max={100} step={1} value={selected[key]}
                          onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) patchSelected({ [key]: value }, `rect-${selected.id}-${key}`); }} />
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className={styles.orderRow} role="group" aria-label="겹침 순서">
                  <ProductButton type="button" variant="ghost" onClick={() => change(reorderElement(slide, selected.id, "forward"))}>앞으로</ProductButton>
                  <ProductButton type="button" variant="ghost" onClick={() => change(reorderElement(slide, selected.id, "backward"))}>뒤로</ProductButton>
                  <ProductButton type="button" variant="ghost" onClick={() => change(reorderElement(slide, selected.id, "front"))}>맨 앞</ProductButton>
                  <ProductButton type="button" variant="ghost" onClick={() => change(reorderElement(slide, selected.id, "back"))}>맨 뒤</ProductButton>
                </div>
                <div className={styles.orderRow}>
                  <ProductButton type="button" variant="ghost" onClick={() => copyElement(selected.id)}>요소 복제</ProductButton>
                  <ProductButton type="button" variant="destructive" onClick={() => dropElement(selected.id)}>요소 지우기</ProductButton>
                </div>
              </div>
            ) : (
              <div className={styles.fields} id={`${ratioId}-bg`}>
                <p className={styles.panelTitle}>{index + 1}쪽 {kindLabel}</p>
                <p className={styles.help}>슬라이드의 글상자·사진을 눌러 고르면 여기서 고칩니다.</p>
                <Swatches label="배경색" value={slide.background ?? "#FFFFFF"} onPick={(color) => change(setBackground(slide, color), `bg-${slide.id}`)} />
                <ProductButton type="button" variant="ghost" onClick={() => setResetting(true)}>기본 배치로 되돌리기</ProductButton>
              </div>
            )}
          </aside>
        ) : !narrow ? (
          <aside className={styles.panel} aria-label="현장 사진 목록" data-readonly-photos>
            <SitePhotoPanel photos={trayPhotos} sources={evidenceSources} urls={urls} failed={failed} usedIds={usedIds}
              onInsert={null} insertLabel="" onUpload={null} uploading={false} uploadError={null}
              importHref={`/console/events/${encodeURIComponent(eventId)}/programs/photo`} />
          </aside>
        ) : null}
      </div>
    </div>
      {restoreSlot ? createPortal(restoreButton, restoreSlot) : null}
      {/* Outside the editor box: its container query would otherwise become the dialog's containing block. */}
      {adding ? (
        <ConsoleDialog title="슬라이드 추가" titleId="report-add-slide-title" presentation="modal" wide onClose={() => setAdding(false)}
          description="틀을 고르면 지금 쪽 다음에 들어갑니다. 넣은 뒤 글과 사진을 고칩니다.">
          <div className={styles.addTop}>
            <div className={styles.ratioSwitch} role="radiogroup" aria-label="문서 비율">
              {([["16:9", "가로형 16:9"], ["4:3", "표준형 4:3"]] as const).map(([value, label]) => (
                <label key={value} className={styles.ratioOption} data-checked={ratio === value ? "true" : undefined}>
                  <input type="radio" name={`${ratioId}-add-ratio`} value={value} checked={ratio === value} disabled={locked} onChange={() => onRatio(value)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
          <ul className={styles.kindGrid} role="radiogroup" aria-label="슬라이드 틀">
            {ADD_KINDS.map((kind) => {
              const preview = templatePreviews[kind];
              const checked = pickKind === kind;
              return (
                <li key={kind}>
                  <label className={styles.kindCard} data-kind={kind} data-checked={checked ? "true" : undefined}>
                    <input type="radio" className={styles.kindRadio} name={`${ratioId}-kind`} value={kind} checked={checked} onChange={() => setPickKind(kind)} />
                    <span className={styles.kindThumb} aria-hidden="true">
                      {preview ? (
                        <SlideFrame ratio={ratio}>
                          <ReportSlide slide={preview} pageNumber={index + 2} mode="view" imageUrls={urls} failedImages={failed} showEmptyFrames />
                        </SlideFrame>
                      ) : null}
                    </span>
                    <span className={styles.kindName}>{KINDS[kind]?.label ?? kind}{checked ? <span className={styles.kindChosen}> · 선택됨</span> : null}</span>
                    <span className={styles.help}>{ADD_KIND_HINTS[kind]}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <p className={styles.addWhere} role="status">현재 {index + 1}번 슬라이드 다음에 추가됩니다.</p>
          <div className={styles.addActions}>
            <ProductButton type="button" variant="ghost" onClick={() => setAdding(false)}>취소</ProductButton>
            <ProductButton type="button" variant="primary" icon={<PlusIcon />} disabled={locked || slides.length >= MAX_SLIDES} onClick={() => addTemplate(pickKind)}>
              {KINDS[pickKind]?.label ?? "슬라이드"} 추가
            </ProductButton>
          </div>
        </ConsoleDialog>
      ) : null}
    </>
  );
}
