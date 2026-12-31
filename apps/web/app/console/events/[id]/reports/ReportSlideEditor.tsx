"use client";

import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { createPortal } from "react-dom";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice } from "../../../console-ui/StepParts";
import SitePhotoPanel, { type AttendeePhoto, type PhotoSource } from "./SitePhotoPanel";
import { PlusIcon, SlideFileIcon, SlidePlusIcon } from "../../../console-ui/ConsoleIcons";
import { consoleFetch } from "../../../../../lib/console-api";
import { fitImage } from "../../../../../lib/image-fit";
import { SCREEN_FILES } from "../../../../../lib/screen-files";
import {
  ADD_KIND_HINTS, ADD_KINDS, CANVAS, EVIDENCE_KEYS, KINDS, MAX_ELEMENTS, MAX_SLIDES, snapshotEvidence,
  type ReportElement, type ReportSlide as SlideData, type SlideImageRef,
} from "../../../../../lib/report-slides.cjs";
import {
  NEW_TEXT, addBlankSlide, addElement, addTemplateSlide, clamp, commit, createHistory, duplicateElement, duplicateSlide, elementLabel, fillsSlide, moveRect, moveSlide,
  redo, removeElement, removeSlide, resetSlideLayout, resizeRect, setBackground, slideName, undo, updateElement,
  type Handle, type History,
} from "../../../../../lib/report-slide-model.cjs";
import { buildDefaultSlide, buildDefaultSlides } from "../../../../../lib/report-slide-layout.cjs";
import { shapeBox, type ShapeChoice } from "../../../../../lib/slide-shapes.cjs";
import { PhotoBar, PhotoMover, isMovable, usePhotoMove } from "./PhotoMover";
import ReportPages from "./ReportPages";
import ReportSlide, { SlideFrame, type ElementInteraction } from "./ReportSlide";
import ShapePicker from "./ShapePicker";
import SlideElementFields, { Swatches } from "./SlideElementFields";
import { placeSitePhotos, putPhotos, sectionOf } from "../../../../../lib/report-site-photos.cjs";
import { slideFileIds, useSlideImages } from "./use-slide-images";
import { beginElementDrag, photoCellAt, useDeleteKey, useNarrow } from "./slide-interaction";
import { usePictureDrop } from "./use-picture-drop";
import { pageRuler, useTextFit } from "./use-text-fit";
import {
  ChevronLeftToolIcon, ChevronRightToolIcon, ImageToolIcon, PaletteToolIcon, RedoToolIcon, ResetToolIcon, ShapeToolIcon, TextToolIcon, UndoToolIcon,
} from "./SlideToolIcons";
import styles from "./report-slide-editor.module.css";

// 2026-12-21 owner: 보고서 전체 자유 편집 (reverses the 2026-12-18 fixed slots).
// Every slide is a list of elements: text boxes, photos and shapes that can be
// moved, resized, added and deleted. Desktop edits; a phone shows the deck read-only.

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
  /** fileId → 출처(직접 올림/참가자 사진 가져옴): 「현장 사진」 판의 출처 표시. */
  evidenceSources?: Record<string, PhotoSource>;
  /** 올린 사진을 현장 사진으로 등록한다(없으면 슬라이드에만 넣는다). 실패하면 문장을 돌려준다. */
  onRegisterPhoto?: (ref: SlideImageRef, section: string) => Promise<string | (() => void)>;
  /** 승인한 참가자 사진과 그 가져오기(「참가자 사진 가져오기」). */
  attendeePhotos?: AttendeePhoto[];
  onImportAttendee?: (photoIds: string[], section: string) => Promise<string | { refs: SlideImageRef[]; added: () => void }>;
  /** Site photos that found no room in the deck (60 slides). */
  unplacedPhotos?: number;
  readOnly: boolean;
  /** 고칠 수 없는 까닭과 할 일. 화면에 이미 까닭이 적혀 있으면(보관한 행사 등) 넘기지 않는다. */
  readOnlyNote?: string;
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

/** 아직 비어 있는 사진 칸. 한 번만 눌러도 사진을 고르는 창이 열린다. */
const bare = (element: ReportElement): boolean => element.kind === "image" && !element.asset && !element.imageRef;

/** 되돌리기의 한 단계: 슬라이드와 문서 비율은 함께 돌아온다. */
type Deck = { slides: SlideData[]; ratio: string };

export default function ReportSlideEditor({
  eventId, slides, ratio, snapshot, evidence, evidenceSources = {}, onRegisterPhoto, attendeePhotos, onImportAttendee, unplacedPhotos = 0, readOnly, readOnlyNote, disabled = false, createdAt = "", eventName = "", onSlides, onRatio, onAddRequest, onActive, restoreSlot,
}: Props) {
  const narrow = useNarrow();
  const [active, setActive] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** 지우기 전에 묻는 중인 것. page = 올린 쪽의 바탕 그림을 고른 채 지우기 키를 눌렀다. */
  const [deleting, setDeleting] = useState<"" | "slide" | "page">("");
  const [resetting, setResetting] = useState(false);
  /** 「슬라이드 추가」: 무엇을 넣을지 먼저 묻고(ask), 빈 슬라이드나 틀이면 고르는 창(frames). 파일을 고르면 files. */
  const [adding, setAdding] = useState<"" | "ask" | "frames">("");
  const [files, setFiles] = useState<File[] | null>(null);
  const [restoring, setRestoring] = useState(false);
  const pendingAdd = useRef(false);
  const [pickKind, setPickKind] = useState<string>("blank");
  const [picking, setPicking] = useState(false);
  /** 올리고 있는 사진의 수. 여러 칸에 잇달아 올릴 수 있다. */
  const [uploads, setUploads] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [, bump] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  /** 고르는 사진이 들어갈 칸(없으면 새 사진). shared = 「현장 사진」 판에서 올린다. */
  const photoFor = useRef<{ cell: string | null; shared: boolean }>({ cell: null, shared: false });
  const dragged = useRef(false);
  const pagesInput = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const historyRef = useRef<History<Deck>>(createHistory<Deck>());
  const slidesRef = useRef(slides);
  const alive = useRef(true);
  const ratioId = useId();
  const locked = readOnly || disabled;
  const editing = !locked && !narrow;
  slidesRef.current = slides;

  const index = Math.min(active, slides.length - 1);
  const shownAt = useRef(index);
  shownAt.current = index;
  const slide = slides[index];
  const selected = slide?.elements?.find((element) => element.id === selectedId) ?? null;
  /** 고른 사진 칸. 올린 쪽의 바탕 그림은 누르기만 해도 골라지므로, 판의 사진으로 갈아 끼우지 않는다. */
  const photoCell = selected?.kind === "image" && !fillsSlide(selected) ? selected : null;
  const emptyCell = photoCell && bare(photoCell) ? photoCell.id : null;

  // Photos offered for a new or replaced photo: every site-photo section, then the frozen refs.
  const trayPhotos = useMemo(() => {
    const merged = new Map<string, SlideImageRef>();
    for (const section of EVIDENCE_KEYS) {
      for (const ref of [...(evidence[section] ?? []), ...snapshotEvidence(snapshot, section)]) if (!merged.has(ref.fileId)) merged.set(ref.fileId, ref);
    }
    return [...merged.values()];
  }, [evidence, snapshot]);
  const usedIds = useMemo(() => new Set(slideFileIds(slides)), [slides]);
  const { urls, failed } = useSlideImages(eventId, slideFileIds(slides), editing ? trayPhotos.map((photo) => photo.fileId) : []);

  // 「슬라이드 추가」 창의 틀 미리보기: 창을 열었을 때만 만든다.
  const templatePreviews = useMemo(() => {
    const out: Record<string, SlideData> = {};
    if (adding !== "frames") return out;
    for (const kind of ADD_KINDS) {
      out[kind] = kind === "blank"
        ? { id: "preview-blank", kind: "blank", background: "#FFFFFF", elements: [] }
        : buildDefaultSlide(kind, snapshot, { id: `preview-${kind}`, ratio, createdAt, eventName }) as SlideData;
    }
    return out;
  }, [adding, snapshot, ratio, createdAt, eventName]);

  // 글상자는 글과 글자 크기를 따라 스스로 늘어난다(owner 2026-12-29).
  const fit = useTextFit(canvasRef, (element) => (element.kind === "text" ? (element.text || NEW_TEXT).split("{{page}}").join(String(index + 1)) : null), () => {
    const current = slidesRef.current[index];
    const next = current ? fit.again(current) : null;
    if (!next) return;
    slidesRef.current = slidesRef.current.map((item, i) => (i === index ? next : item));
    onSlides(slidesRef.current);
  });
  usePictureDrop(editing && !picking && !adding && !files, (file, at) => { if (contentTypeOf(file)) void upload(file, photoCellAt(at, slide, photoMove.cell) ?? emptyCell); else setFiles([file]); });
  const canvas = CANVAS[ratio] ?? CANVAS["16:9"];
  const photoUrl = photoCell?.imageRef ? urls[photoCell.imageRef.fileId] : undefined;
  const photoMove = usePhotoMove<Deck>({
    selected: photoCell, url: photoUrl, editing, canvas, history: historyRef, read: () => slidesRef.current[index], write: (next, key) => change(next, key),
    onEnd: (element, kept) => { focusElement(element.id); setNotice(kept ? "사진을 놓았습니다. 저장해야 보고서에 반영됩니다." : "사진을 처음 자리로 되돌렸습니다."); },
  });
  // 고른 글·사진·도형을 지운다. 고른 것이 없으면(목록에서 쪽을 눌렀거나 빈 바탕을 눌렀으면) 지금 쪽을 지울지 묻는다(owner 2026-12-30).
  // 올린 쪽은 어디를 눌러도 바탕 그림이 골라지므로, 그 그림이 아니라 쪽을 지우는 것으로 듣는다.
  useDeleteKey(rootRef, editing && !photoMove.cell, (from) => {
    const chosen = railRef.current?.contains(from) ? null : selected;
    if (chosen && (!fillsSlide(chosen) || slides.length < 2)) dropElement(chosen.id);
    else if (slides.length > 1 && !from.closest("aside, [role=toolbar]")) setDeleting(chosen ? "page" : "slide");
  });
  // 다른 보고서로 넘어간 뒤에 끝난 올리기가 그 보고서를 건드리지 않게 한다.
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // ---- state changes: every one goes through history -------------------------

  /** shape = 함께 바뀌는 문서 비율. */
  function apply(next: SlideData[], key = "", shape = ratio) {
    historyRef.current = commit(historyRef.current, { slides: slidesRef.current, ratio }, key);
    slidesRef.current = next;
    if (shape !== ratio) onRatio(shape);
    onSlides(next);
    bump((value) => value + 1);
  }

  function change(next: SlideData, key = "", at = index) {
    apply(slidesRef.current.map((item, i) => (i === at ? next : item)), key);
  }

  const reshape = (shape: string) => { if (shape !== ratio) apply(slidesRef.current, "", shape); };

  // Photos onto the open slide when it belongs to a site-photo section: its photo grid makes room for them.
  function placeOnSlide(refs: SlideImageRef[], at = index): boolean {
    const current = slidesRef.current[at];
    if (!current) return false;
    const used = new Set(slideFileIds(slidesRef.current));
    const result = putPhotos(current, refs.filter((ref) => !used.has(ref.fileId)));
    if (result.slide === current) return false;
    change(result.slide, "", at);
    setNotice("사진을 이 슬라이드에 넣었습니다. 저장해야 보고서에 반영됩니다.");
    return true;
  }

  async function importPhotos(photoIds: string[]): Promise<string | null> {
    if (!onImportAttendee) return null;
    const result = await onImportAttendee(photoIds, sectionOf(slide?.kind ?? "") ?? "PARTICIPANT_BOOTH");
    if (typeof result === "string") return result;
    if (sectionOf(slide?.kind ?? "")) placeOnSlide(result.refs);
    result.added();
    return null;
  }

  function travel(result: ReturnType<typeof undo<Deck>>, words: string) {
    if (!result) return;
    historyRef.current = result.history;
    slidesRef.current = result.value.slides;
    if (result.value.ratio !== ratio) onRatio(result.value.ratio);
    onSlides(result.value.slides);
    setNotice(words);
    bump((value) => value + 1);
  }
  // 사진을 움직이는 중에 되돌리면 그 움직임 하나가 되돌아간다(「취소」와 같다).
  const undoStep = () => (photoMove.cell ? photoMove.cancel() : travel(undo(historyRef.current, { slides: slidesRef.current, ratio }), "되돌렸습니다."));
  const redoStep = () => { if (!photoMove.cell) travel(redo(historyRef.current, { slides: slidesRef.current, ratio }), "다시 실행했습니다."); };

  useEffect(() => {
    if (index !== active) setActive(index);
  }, [index, active]);

  useEffect(() => { onActive?.(index); }, [index, onActive]);

  // 보기에서 「슬라이드 추가」를 눌러 편집이 열리면 곧바로 추가 창을 띄운다.
  useEffect(() => {
    if (pendingAdd.current && !locked && !narrow) { pendingAdd.current = false; setAdding("ask"); }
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
    setActive(Math.max(0, Math.min(slidesRef.current.length - 1, next)));
    setSelectedId(null);
  }

  function addSlide() {
    const result = addBlankSlide(slides, index);
    if (result.index < 0) return;
    apply(result.slides);
    selectSlide(result.index);
    setNotice(`${result.index + 1}쪽에 빈 슬라이드를 추가했습니다.`);
  }

  // 2026-12-30 owner: 가지고 있는 PPT를 올려 고친다. 지금 쪽 다음에 넣거나, 지금 슬라이드를 모두 이것으로 바꾼다(문서 비율도 그 파일에 맞춘다).
  function addPages(pages: SlideData[], swap?: string) {
    const before = slidesRef.current;
    const at = swap ? 0 : index + 1;
    const next = swap ? pages : [...before.slice(0, at), ...pages, ...before.slice(at)];
    setFiles(null);
    apply(next, "", swap);
    selectSlide(at);
    setNotice(`${swap ? `슬라이드를 올린 ${pages.length}쪽으로 바꿨습니다.` : `${at + 1}쪽부터 ${pages.length}쪽을 넣었습니다.`} 저장하기 전에는 되돌릴 수 있습니다.`);
  }

  // 2026-12-21 owner: 사진 보고서를 codex 시안대로 — 빈 슬라이드와 틀 종류를 고르는 창.
  function addTemplate(kind: string) {
    setAdding("");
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
    setDeleting("");
    if (result.slides === slides) return;
    apply(result.slides);
    selectSlide(result.index);
    setNotice("슬라이드를 삭제했습니다. 저장하기 전에는 되돌릴 수 있습니다.");
    // 지운 쪽의 단추는 사라졌다. 이어서 지우거나 옮길 수 있게 지금 쪽으로 초점을 옮긴다.
    window.requestAnimationFrame(() => railRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus());
  }

  // 「예시 복원」: 덱 전체를 처음 틀(기본 16장)로. 저장하기 전에는 서버에 반영되지 않고 Ctrl+Z로 되돌릴 수 있다.
  function restoreDeck() {
    setRestoring(false);
    apply(placeSitePhotos(buildDefaultSlides(snapshot, { createdAt, eventName, ratio }) as SlideData[], evidence, {}, { snapshot, ratio }).slides);
    setActive(0);
    setSelectedId(null);
    setNotice("처음 16장으로 복원했습니다. 저장하기 전에는 서버에 반영되지 않습니다.");
  }

  function resetSlide() {
    setResetting(false);
    const reset = resetSlideLayout(slides, index, snapshot, { ratio, createdAt, eventName });
    const used = new Set(slideFileIds(reset));
    const own = (evidence[sectionOf(reset[index].kind) ?? ""] ?? []).filter((ref) => !used.has(ref.fileId));
    apply(reset.map((item, i) => (i === index ? putPhotos(item, own).slide : item)));
    setSelectedId(null);
    setNotice("기본 배치로 되돌렸습니다.");
  }

  // ---- elements ----------------------------------------------------------------

  function addNew(kind: "text" | "image" | "shape", init: Partial<ReportElement> = {}, at = index) {
    const current = slidesRef.current[at];
    if (!current) return;
    const result = addElement(current, kind, init);
    if (!result.id) { setNotice(`한 슬라이드에는 요소를 ${MAX_ELEMENTS}개까지 넣을 수 있습니다.`); return; }
    change(kind === "text" ? fit.fresh(result.slide, result.id) : result.slide, "", at);
    if (at !== shownAt.current) return;
    setSelectedId(result.id);
    setNotice(kind === "text" ? "글상자를 추가했습니다." : kind === "image" ? "사진 칸을 추가했습니다." : "도형을 추가했습니다.");
    // 글상자는 바로 글을 칠 수 있게 글 칸으로, 나머지는 방향키로 옮길 수 있게 그 요소로.
    if (kind === "text") window.requestAnimationFrame(() => textRef.current?.focus());
    else focusElement(result.id);
  }

  function addShape(choice: ShapeChoice) {
    setPicking(false);
    addNew("shape", shapeBox(choice.key, CANVAS[ratio] ?? CANVAS["16:9"]));
  }

  function patchSelected(patch: Partial<ReportElement>, key = "") {
    const current = slidesRef.current[index];
    if (!current || !selected) return;
    change(fit.change(current, selected.id, patch), key);
  }

  function dropElement(id: string) {
    if (!slide) return;
    const target = slide.elements?.find((element) => element.id === id);
    change(removeElement(slide, id));
    setSelectedId(null);
    setNotice(`${target ? elementLabel(target) : "요소"}${eulParticle(target ? elementLabel(target) : "요소")} 지웠습니다. 되돌리려면 Ctrl+Z를 누르세요.`);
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

  /** 사진을 고른 칸(chosen)에 넣는다. 고른 칸이 없으면 그 쪽의 첫 빈 사진 칸에, 빈 칸도 없으면 자리를 만들어 넣는다. */
  function putPhoto(ref: SlideImageRef, chosen: string | null, at = index) {
    const current = slidesRef.current[at];
    const cells = current?.elements ?? [];
    const cell = cells.find((element) => element.id === chosen) ?? cells.filter(bare).sort((a, b) => a.y - b.y || a.x - b.x)[0];
    if (cell) {
      change(updateElement(current, cell.id, { imageRef: ref, asset: undefined, focus: undefined }), "", at);
      if (at === shownAt.current) setSelectedId(cell.id);
      setNotice("사진을 넣었습니다. 저장해야 보고서에 반영됩니다.");
    } else if (!placeOnSlide([ref], at)) {
      // A new photo is placed 60% of the slide tall, at its own proportions.
      const aspect = ref.width && ref.height ? ref.width / ref.height : 4 / 3;
      const height = 60;
      const width = clamp(((height / 100) * canvas.height * aspect / canvas.width) * 100, 10, 80);
      addNew("image", { imageRef: ref, fit: "cover", w: width, h: height, x: (100 - width) / 2, y: 20 }, at);
    }
  }

  /** 사진 파일을 고르는 창을 연다. */
  function choosePhoto(cell: string | null, shared = false) {
    setUploadError(null);
    photoFor.current = { cell, shared };
    fileInput.current?.click();
  }

  async function upload(picked: File, cell: string | null, shared = false) {
    let contentType = contentTypeOf(picked);
    if (!contentType) { setUploadError("PNG, JPG, WEBP 이미지만 올릴 수 있습니다."); return; }
    const own = slide;
    setUploads((count) => count + 1);
    setUploadError(null);
    try {
      let file = picked;
      if (file.size > MAX_UPLOAD_BYTES) {
        // 휴대폰 원본처럼 큰 사진은 알아서 줄여 올린다.
        const fitted = await fitImage(new File([file], file.name, { type: contentType }), MAX_UPLOAD_BYTES);
        if ("error" in fitted) { setUploadError(fitted.error); return; }
        file = fitted.file;
        contentType = file.type;
      }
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
      // 메인 무대 슬라이드에서 올린 사진은 메인 무대 사진으로 남는다. 키 비주얼이나 시간표처럼 구역이 없는 쪽의 그림은 현장 사진이 아니다.
      const section = sectionOf(own.kind) ?? (shared ? "SPACE" : null);
      const registered = onRegisterPhoto && section ? await onRegisterPhoto(ref, section) : null;
      if (typeof registered === "string") { setUploadError(registered); return; }
      if (!alive.current) return;
      const at = slidesRef.current.findIndex((item) => item.id === own.id);
      if (at >= 0) putPhoto(ref, cell, at);
      registered?.();
    } catch {
      setUploadError("연결하지 못했습니다. 다시 시도하세요.");
    } finally {
      setUploads((count) => count - 1);
    }
  }

  // ---- pointer and keyboard on the canvas ----------------------------------------

  function onPointerDown(event: PointerEvent<HTMLElement>, element: ReportElement, handle?: Handle) {
    setSelectedId(element.id);
    dragged.current = Boolean(handle);
    if (!editing || event.button !== 0 || !slide) return;
    const slideId = slide.id;
    beginElementDrag(event, { x: element.x, y: element.y, w: element.w, h: element.h }, handle, (rect) => {
      dragged.current = true;
      const list = slidesRef.current;
      const at = list.findIndex((item) => item.id === slideId);
      if (at < 0) return;
      apply(list.map((item, i) => (i === at ? fit.sized(item, element.id, rect, handle) : item)), `drag-${element.id}`);
    });
  }

  function openElement(element: ReportElement) {
    if (!editing) return;
    if (element.kind === "text") textRef.current?.focus();
    // 빈 칸은 사진을 고르고, 사진이 든 칸은 그 사진을 움직인다. 올린 쪽의 바탕 그림은 두 번 눌러도 그대로다: 그림에 남은 글을 고치려고 누른 것이다.
    else if (bare(element)) choosePhoto(element.id);
    else if (!fillsSlide(element) && isMovable(element, urls[element.imageRef?.fileId ?? ""])) photoMove.start(element);
  }

  function onElementKeyDown(event: KeyboardEvent<HTMLElement>, element: ReportElement) {
    if (!editing || !slide) return;
    const step = event.shiftKey ? 5 : 1;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (event.key in arrows && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const [dx, dy] = arrows[event.key];
      // Alt resizes from the bottom-right corner instead of moving.
      const rect = { x: element.x, y: element.y, w: element.w, h: element.h };
      change(event.altKey ? fit.sized(slide, element.id, resizeRect(rect, "se", dx, dy), "se") : updateElement(slide, element.id, moveRect(rect, dx, dy)), `key-${element.id}`);
    } else if (event.key === "Enter") {
      event.preventDefault();
      openElement(element);
    } else if (event.key === "Escape") {
      setSelectedId(null);
    }
  }

  const interaction: ElementInteraction = {
    selectedId: photoMove.cell ? null : selectedId,
    onPointerDown,
    onKeyDown: onElementKeyDown,
    onFocus: (element) => setSelectedId(element.id),
    onOpen: (element) => { if (!bare(element)) openElement(element); },
    onPress: (element) => { if (!dragged.current && bare(element)) openElement(element); },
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
  const canRedo = !photoMove.cell && historyRef.current.future.length > 0;
  const kindLabel = slide ? slideName(slide) : "";

  if (!slide) return null;

  // ---- phone / read-only ---------------------------------------------------------

  const preview = (
    <ol className={styles.previewList} aria-label="슬라이드 미리보기">
      {slides.map((item, i) => (
        <li key={item.id} className={styles.previewItem}>
          <p className={styles.previewTitle}>{i + 1}. {slideName(item)}</p>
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

  const restoreButton = (
    <ProductButton type="button" variant="ghost" icon={<ResetToolIcon />} title="처음 16장으로 복원" disabled={locked} onClick={() => setRestoring(true)}>예시 복원</ProductButton>
  );

  return (
    <>
    <div className={styles.editor} ref={rootRef} onKeyDown={onEditorKeyDown}>
      <div className={styles.toolbar} role="toolbar" aria-label="슬라이드 도구">
        <div className={styles.ratioSwitch} role="radiogroup" aria-label="문서 비율">
          {([["16:9", "가로형 16:9"], ["4:3", "표준형 4:3"]] as const).map(([value, label]) => (
            <label key={value} className={styles.ratioOption} data-checked={ratio === value ? "true" : undefined}>
              <input type="radio" name={`${ratioId}-ratio`} value={value} checked={ratio === value} disabled={locked} onChange={() => reshape(value)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {!locked ? (
          <div className={styles.toolGroup} role="group" aria-label="넣기">
            <ProductButton type="button" variant="ghost" icon={<TextToolIcon />} title="글상자 넣기" onClick={() => addNew("text")}>글상자</ProductButton>
            <ProductButton type="button" variant="ghost" icon={<ImageToolIcon />} title="사진 넣기" onClick={() => choosePhoto(emptyCell)}>사진</ProductButton>
            <ProductButton type="button" variant="ghost" icon={<ShapeToolIcon />} title="도형 넣기" onClick={() => setPicking(true)}>도형</ProductButton>
            <ProductButton type="button" variant="ghost" icon={<PlusIcon />} title="슬라이드 추가" disabled={slides.length >= MAX_SLIDES} onClick={() => setAdding("ask")}>슬라이드 추가</ProductButton>
            <ProductButton type="button" variant="ghost" icon={<PaletteToolIcon />} title="배경색 고르기" onClick={() => { setSelectedId(null); window.requestAnimationFrame(() => document.getElementById(`${ratioId}-bg`)?.scrollIntoView({ block: "nearest" })); }}>배경</ProductButton>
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
      {readOnly && readOnlyNote ? <p className={styles.note} role="note">{readOnlyNote}</p> : null}

      {editing && unplacedPhotos > 0 ? <p className={styles.note} role="status">슬라이드가 {MAX_SLIDES}장이라 현장 사진 {unplacedPhotos}장은 넣지 못했습니다.</p> : null}

      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file, photoFor.current.cell, photoFor.current.shared); }} />

      <div className={styles.workbench} data-readonly={readOnly ? "true" : undefined}>
        <nav className={styles.rail} ref={railRef} aria-label="슬라이드 목록">
          <p className={styles.railHead}>슬라이드 {slides.length}</p>
          <ol className={styles.thumbs}>
            {slides.map((item, i) => (
              <li key={item.id}>
                <button type="button" className={styles.thumb} data-active={i === index ? "true" : undefined}
                  aria-current={i === index ? "true" : undefined}
                  onClick={() => selectSlide(i)}>
                  <span className={styles.thumbNo}>{i + 1}<span className="sr-only">쪽</span></span>
                  <span className={styles.thumbFrame} aria-hidden="true">
                    <SlideFrame ratio={ratio}>
                      <ReportSlide slide={item} pageNumber={i + 1} mode="view" imageUrls={urls} failedImages={failed} showEmptyFrames={!locked} />
                    </SlideFrame>
                  </span>
                  <span className={styles.thumbLabel}>{slideName(item)}</span>
                </button>
              </li>
            ))}
          </ol>
          {!readOnly ? (
            <div className={styles.railActions} role="group" aria-label="슬라이드 관리">
              <ProductButton type="button" variant="ghost" icon={<PlusIcon />} className={styles.addSlide} disabled={locked || slides.length >= MAX_SLIDES} onClick={() => setAdding("ask")}>슬라이드 추가</ProductButton>
              <div className={styles.railTools}>
                <ProductButton type="button" variant="ghost" disabled={locked || slides.length >= MAX_SLIDES} onClick={copySlide}>복제</ProductButton>
                <ProductButton type="button" variant="ghost" disabled={locked || index === 0} onClick={() => shiftSlide(-1)}>위로</ProductButton>
                <ProductButton type="button" variant="ghost" disabled={locked || index === slides.length - 1} onClick={() => shiftSlide(1)}>아래로</ProductButton>
                <ProductButton type="button" variant="destructive" disabled={locked || slides.length <= 1} onClick={() => setDeleting("slide")}>삭제</ProductButton>
              </div>
            </div>
          ) : null}
        </nav>

        <section className={styles.stage} aria-label={`${index + 1}쪽 ${kindLabel}`}>
          {deleting ? (
            <ConsoleConfirm tone="danger" summary={`${index + 1}쪽 ${kindLabel} 슬라이드를 지울까요? 저장하기 전에는 Ctrl+Z로 되돌릴 수 있습니다.`}
              confirmLabel="지우기" onConfirm={dropSlide} onCancel={() => setDeleting("")}
              other={deleting === "page" && selected ? { label: "바탕 그림만 지우기", onPress: () => { setDeleting(""); dropElement(selected.id); } } : undefined} />
          ) : null}
          {restoring ? (
            <ConsoleConfirm tone="danger" summary="슬라이드를 처음 16장으로 되돌릴까요? 지금까지 고친 글과 사진, 순서가 사라집니다. 저장하기 전에는 Ctrl+Z로 되돌릴 수 있습니다."
              confirmLabel="처음으로 되돌리기" onConfirm={restoreDeck} onCancel={() => setRestoring(false)} />
          ) : null}
          {resetting ? (
            <ConsoleConfirm tone="danger" summary={`${index + 1}쪽을 처음 배치로 되돌릴까요? 이 슬라이드에서 고친 글과 사진, 위치가 사라집니다. 저장하기 전에는 Ctrl+Z로 되돌릴 수 있습니다.`}
              confirmLabel="처음으로 되돌리기" onConfirm={resetSlide} onCancel={() => setResetting(false)} />
          ) : null}
          {uploadError ? <p className={styles.problem} role="alert">{uploadError}</p> : null}
          <div className={styles.canvasWrap} ref={canvasRef} tabIndex={-1} data-moving={photoMove.cell ? "" : undefined}
            onPointerDown={(event) => { if (editing && !(event.target as Element).closest("[data-edit], [data-photo-mover]")) setSelectedId(null); }}>
            <SlideFrame ratio={ratio}>
              <ReportSlide slide={slide} pageNumber={index + 1} mode={editing ? "edit" : "view"} imageUrls={urls} failedImages={failed}
                interaction={editing ? interaction : undefined} />
            </SlideFrame>
            {photoMove.cell && photoUrl ? <PhotoMover move={photoMove} url={photoUrl} canvas={canvas} /> : null}
            {uploads ? <p className={styles.uploading} role="status">사진을 올리고 있습니다…</p> : null}
          </div>
          {editing ? <PhotoBar move={photoMove} element={photoCell} url={photoUrl} onReplace={choosePhoto} /> : null}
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
          {editing ? <p className={styles.help}>회색 사진 칸을 누르면 사진을 올립니다. 글과 사진은 눌러 고르고, 끌어 옮기고, 모서리를 끌어 크기를 바꿉니다. 키보드: Del 지우기(고른 것이 없으면 지금 쪽), 방향키 1%(Shift 5%) 이동, Alt+방향키 크기, Enter 내용 고치기.</p> : null}
        </section>

        {editing ? (
          <aside className={styles.panel} aria-label={selected ? `${elementLabel(selected)} 속성` : "슬라이드 속성"}>
            <SitePhotoPanel photos={trayPhotos} sources={evidenceSources} urls={urls} failed={failed} usedIds={usedIds}
              attendeePhotos={attendeePhotos} onImportAttendee={onImportAttendee ? importPhotos : undefined} eventId={eventId}
              onInsert={(photo) => putPhoto(photo, photoCell?.id ?? null)} insertLabel={photoCell ? "이 칸에 넣기" : "슬라이드에 넣기"}
              onUpload={() => choosePhoto(emptyCell, true)} uploading={uploads > 0}
              importHref={`/console/events/${encodeURIComponent(eventId)}/programs/photo`} />

            {selected ? (
              <SlideElementFields slide={slide} selected={selected} idPrefix={ratioId} textRef={textRef}
                onPatch={patchSelected} onSlide={(next) => change(next)} onCopy={copyElement} onDrop={dropElement}
                onReplacePhoto={() => choosePhoto(selected.id)} />
            ) : (
              <div className={styles.fields} id={`${ratioId}-bg`}>
                <p className={styles.panelTitle}>{index + 1}쪽 {kindLabel}</p>
                <p className={styles.help}>슬라이드의 글상자·사진을 눌러 고르면 여기서 고칩니다.</p>
                <Swatches label="배경색" value={slide.background ?? "#FFFFFF"} onPick={(color) => change(setBackground(slide, color), `bg-${slide.id}`)} />
                {slide.elements?.some(fillsSlide) ? null : <ProductButton type="button" variant="ghost" onClick={() => setResetting(true)}>기본 배치로 되돌리기</ProductButton>}
              </div>
            )}
          </aside>
        ) : null}
      </div>
    </div>
      {restoreSlot ? createPortal(restoreButton, restoreSlot) : null}
      {/* Outside the editor box: its container query would otherwise become the dialog's containing block. */}
      {picking ? <ShapePicker onPick={addShape} onClose={() => setPicking(false)} /> : null}
      <input ref={pagesInput} type="file" multiple accept={SCREEN_FILES} hidden
        onChange={(event) => { const picked = [...(event.target.files ?? [])]; event.target.value = ""; if (picked.length) { setAdding(""); setFiles(picked); } }} />
      {adding === "ask" ? (
        <StepDialog stepKey="add" small question="무엇을 넣을까요?" onClose={() => setAdding("")}>
          <StepChoice title="가지고 있는 PPT·그림" note="PPT, PDF, 사진 파일을 올립니다" icon={<SlideFileIcon />} go flat data-choice="files" onPress={() => pagesInput.current?.click()} />
          <StepChoice title="빈 슬라이드나 틀" note="빈 쪽이나 사진과 글 틀에서 고릅니다" icon={<SlidePlusIcon />} go flat data-choice="frames" onPress={() => { setPickKind("blank"); setAdding("frames"); }} />
        </StepDialog>
      ) : null}
      {files ? (
        <ReportPages eventId={eventId} files={files} slides={slides} ratio={ratio} ruler={(words) => pageRuler(canvasRef.current!.querySelector<HTMLElement>("[data-mode]")!, words)}
          onClose={() => setFiles(null)} onPlace={addPages} />
      ) : null}
      {adding === "frames" ? (
        <ConsoleDialog title="슬라이드 추가" titleId="report-add-slide-title" wide onBack={() => setAdding("ask")} onClose={() => setAdding("")}
          description="틀을 고르면 지금 쪽 다음에 들어갑니다. 넣은 뒤 글과 사진을 고칩니다.">
          <div className={styles.addTop}>
            <div className={styles.ratioSwitch} role="radiogroup" aria-label="문서 비율">
              {([["16:9", "가로형 16:9"], ["4:3", "표준형 4:3"]] as const).map(([value, label]) => (
                <label key={value} className={styles.ratioOption} data-checked={ratio === value ? "true" : undefined}>
                  <input type="radio" name={`${ratioId}-add-ratio`} value={value} checked={ratio === value} disabled={locked} onChange={() => reshape(value)} />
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
            <ProductButton type="button" variant="ghost" onClick={() => setAdding("")}>취소</ProductButton>
            <ProductButton type="button" variant="primary" icon={<PlusIcon />} disabled={locked || slides.length >= MAX_SLIDES} onClick={() => addTemplate(pickKind)}>
              {KINDS[pickKind]?.label ?? "슬라이드"} 추가
            </ProductButton>
          </div>
        </ConsoleDialog>
      ) : null}
    </>
  );
}
