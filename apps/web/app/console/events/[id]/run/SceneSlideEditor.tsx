"use client";

// 전광판 장면 편집기 (owner 2026-12-22: 「전광판 장면」을 PPT처럼 — 사진 보고서 슬라이드 편집기와 같은 수준).
// 장면 하나는 16:9 슬라이드 한 장이다. 글상자·사진·도형과 자동으로 채워지는 요소(QR·현재 시간·장소 이름·로고)를
// 끌어 놓고 크기를 바꾸고, 겹침 순서·배경·되돌리기를 보고서 편집기와 같은 부품으로 다룬다.
// 요소 모델·조작(report-slide-model.cjs), 그리는 곳(ReportSlide), 속성 칸(SlideElementFields), 끌기(slide-interaction)는 보고서와 공용이다.
// 저장·화면에 띄우기는 부모(SceneStudio)가 scene.save · display.set 으로 보낸다.

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { consoleFetch } from "../../../../../lib/console-api";
import { randomCommandId } from "../../../../../lib/command-id";
import type { ReportElement, ReportSlide as SlideData, SlideImageRef } from "../../../../../lib/report-slides.cjs";
import {
  addElement, clamp, commit, createHistory, duplicateElement, elementLabel, moveElement, redo, removeElement, resizeElement, setBackground, undo, updateElement,
  type Handle, type History,
} from "../../../../../lib/report-slide-model.cjs";
import { LIVE_LABELS, MAX_SCENE_ELEMENTS, SCENE_NAME_MAX, type LiveKind } from "../../../../../lib/scene-elements.cjs";
import { SCENE_PALETTE } from "../../../../../lib/screen-scenes";
import ReportSlide, { SlideFrame, type ElementInteraction } from "../reports/ReportSlide";
import SlideElementFields, { Swatches } from "../reports/SlideElementFields";
import { ImageToolIcon, PaletteToolIcon, RedoToolIcon, ShapeToolIcon, TextToolIcon, UndoToolIcon } from "../reports/SlideToolIcons";
import { arrowDelta, beginElementDrag, useNarrow } from "../reports/slide-interaction";
import editorStyles from "../reports/report-slide-editor.module.css";
import SceneStage, { sceneRenderLive, sceneImageUrls, type SceneLiveContext } from "../../../../screen/[slug]/scene-stage";
import styles from "./scene-studio.module.css";

export type SceneDraft = {
  id: string | null;
  revision: number;
  template: string;
  name: string;
  slide: SlideData;
};

const IMAGE_MAX = 499999;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];
const SCENE_COLOR_NAMES = Object.fromEntries(SCENE_PALETTE.map((item) => [item.value, item.label]));
const SCENE_COLORS = SCENE_PALETTE.map((item) => item.value);
const LIVE_TOOLS: ReadonlyArray<{ live: LiveKind; label: string; hint: string }> = [
  { live: "qr", label: "QR", hint: "참가자 QR 넣기" },
  { live: "clock", label: "시간", hint: "현재 시간 넣기" },
  { live: "venue", label: "장소", hint: "장소 이름 넣기" },
  { live: "logo", label: "로고", hint: "행사 로고 넣기" },
];
const LIVE_INIT: Record<LiveKind, Partial<ReportElement>> = {
  qr: { x: 80, y: 62, w: 14, h: 25, live: "qr", style: { fill: "#FFFFFF", pad: 12 } },
  clock: { x: 66, y: 4, w: 29, h: 10, live: "clock", style: { size: 44, weight: 800, color: "#FFFFFF", align: "right" } },
  venue: { x: 5, y: 88, w: 55, h: 8, live: "venue", style: { size: 33, weight: 700, color: "#FFFFFF", align: "left" } },
  logo: { x: 5, y: 4, w: 20, h: 10, live: "logo" },
};

export default function SceneSlideEditor({ eventId, draft, onDraft, context, usedPhotos, dirty, busy, canShow, saveHint, error, onSave, onShow, onClose, onNotice }: {
  eventId: string;
  draft: SceneDraft;
  onDraft: (draft: SceneDraft) => void;
  /** 자동 요소가 그릴 값(로고·장소·QR 주소). */
  context: Omit<SceneLiveContext, "editing" | "clockText">;
  /** 다른 장면에서 이미 쓴 사진: 다시 올리지 않고 넣을 수 있다. */
  usedPhotos: SlideImageRef[];
  dirty: boolean;
  busy: boolean;
  canShow: boolean;
  saveHint: string | null;
  error: string | null;
  onSave: () => void;
  onShow: () => void;
  onClose: () => void;
  onNotice: (text: string) => void;
}) {
  const narrow = useNarrow();
  const editing = !narrow;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replaceId, setReplaceId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [, bump] = useState(0);
  const historyRef = useRef<History<SceneDraft>>(createHistory<SceneDraft>());
  const draftRef = useRef(draft);
  const canvasRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const uid = useId();
  const slide = draft.slide;
  const selected = slide.elements?.find((element) => element.id === selectedId) ?? null;
  draftRef.current = draft;

  const fileBase = `/api/events/${encodeURIComponent(eventId)}/files`;
  const imageUrls = useMemo(() => sceneImageUrls(slide.elements ?? [], fileBase), [slide.elements, fileBase]);
  const liveContext = useMemo<SceneLiveContext>(() => ({ ...context, editing: true }), [context]);
  const renderLive = useMemo(() => sceneRenderLive(liveContext), [liveContext]);
  const full = (slide.elements?.length ?? 0) >= MAX_SCENE_ELEMENTS;

  // 새 장면·다른 장면을 열면 되돌리기 기록과 선택을 비운다(부모가 key 로 다시 만든다).
  useEffect(() => {
    if (selectedId && !slide.elements?.some((element) => element.id === selectedId)) setSelectedId(null);
  }, [selectedId, slide]);

  function applySlide(next: SlideData, key = "") {
    historyRef.current = commit(historyRef.current, draftRef.current, key);
    const value = { ...draftRef.current, slide: next };
    draftRef.current = value;
    onDraft(value);
    bump((n) => n + 1);
  }
  function setName(name: string) {
    historyRef.current = commit(historyRef.current, draftRef.current, "name");
    const value = { ...draftRef.current, name };
    draftRef.current = value;
    onDraft(value);
    bump((n) => n + 1);
  }
  function step(direction: "undo" | "redo") {
    const result = (direction === "undo" ? undo : redo)(historyRef.current, draftRef.current);
    if (!result) return;
    historyRef.current = result.history;
    draftRef.current = result.value;
    onDraft(result.value);
    setAnnounce(direction === "undo" ? "되돌렸습니다." : "다시 실행했습니다.");
    bump((n) => n + 1);
  }

  function focusElement(id: string) {
    window.requestAnimationFrame(() => {
      canvasRef.current?.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    });
  }

  function addNew(kind: "text" | "image" | "shape" | "live", init: Partial<ReportElement> = {}, label = "") {
    const result = addElement(slide, kind, init, MAX_SCENE_ELEMENTS);
    if (!result.id) { setAnnounce(`한 장면에는 요소를 ${MAX_SCENE_ELEMENTS}개까지 넣을 수 있습니다.`); return; }
    applySlide(result.slide);
    setSelectedId(result.id);
    setAnnounce(`${label || "요소"}를 추가했습니다.`);
    focusElement(result.id);
  }

  function patchSelected(patch: Partial<ReportElement>, key = "") {
    if (!selected) return;
    applySlide(updateElement(slide, selected.id, patch), key);
  }

  function dropElement(id: string) {
    const target = slide.elements?.find((element) => element.id === id);
    applySlide(removeElement(slide, id));
    setSelectedId(null);
    setAnnounce(`${target ? elementLabel(target) : "요소"}를 지웠습니다. 되돌리려면 Ctrl+Z를 누르세요.`);
    window.requestAnimationFrame(() => canvasRef.current?.focus());
  }

  function copyElement(id: string) {
    const result = duplicateElement(slide, id);
    if (!result.id || (slide.elements?.length ?? 0) >= MAX_SCENE_ELEMENTS) { setAnnounce(`한 장면에는 요소를 ${MAX_SCENE_ELEMENTS}개까지 넣을 수 있습니다.`); return; }
    applySlide(result.slide);
    setSelectedId(result.id);
    focusElement(result.id);
  }

  // ---- 사진 --------------------------------------------------------------------------

  function placePhoto(ref: SlideImageRef) {
    const target = replaceId ?? (selected?.kind === "image" && !selected.imageRef ? selected.id : null);
    setReplaceId(null);
    if (target) {
      applySlide(updateElement(slide, target, { imageRef: ref }));
      setSelectedId(target);
      setAnnounce("사진을 바꿨습니다. 아래 사진 설명도 적어 주세요.");
      return;
    }
    const aspect = ref.width && ref.height ? ref.width / ref.height : 4 / 3;
    const height = 60;
    const width = clamp(((height / 100) * 720 * aspect / 1280) * 100, 10, 80);
    addNew("image", { imageRef: ref, fit: "cover", w: width, h: height, x: (100 - width) / 2, y: 20, label: ref.name.slice(0, 60), alt: "" }, "사진");
  }

  async function upload(file: File) {
    if (!ACCEPTED.includes(file.type)) { setUploadError("PNG, JPG, WEBP 이미지만 올릴 수 있습니다."); return; }
    if (file.size > IMAGE_MAX) { setUploadError("이미지는 500KB보다 작아야 합니다."); return; }
    setUploading(true);
    setUploadError(null);
    try {
      const response = await consoleFetch(`${fileBase}?name=${encodeURIComponent(file.name)}&commandId=${encodeURIComponent(randomCommandId())}`,
        { method: "POST", headers: { "content-type": file.type }, body: file });
      const data = (await response.json().catch(() => null)) as { file?: Record<string, unknown>; error?: unknown } | null;
      const info = data?.file;
      const fileId = typeof info?.fileId === "string" ? info.fileId : "";
      if (!response.ok || !/^[A-Za-z0-9_-]{1,160}$/.test(fileId)) { setUploadError(typeof data?.error === "string" ? data.error : "이미지를 올리지 못했습니다. 다시 시도하세요."); return; }
      const ref: SlideImageRef = { fileId, name: typeof info?.name === "string" ? info.name : file.name };
      if (typeof info?.width === "number" && typeof info?.height === "number") { ref.width = info.width; ref.height = info.height; }
      placePhoto(ref);
    } catch {
      setUploadError("이미지를 올리지 못했습니다. 연결을 확인하세요.");
    } finally { setUploading(false); }
  }

  function choosePhoto(replace: string | null) {
    setUploadError(null);
    setReplaceId(replace);
    fileInput.current?.click();
  }

  // ---- 끌기와 키보드 ---------------------------------------------------------------------

  function onPointerDown(event: PointerEvent<HTMLElement>, element: ReportElement, handle?: Handle) {
    setSelectedId(element.id);
    if (!editing || event.button !== 0) return;
    beginElementDrag(event, { x: element.x, y: element.y, w: element.w, h: element.h }, handle, (rect) => {
      const current = draftRef.current;
      applySlide(updateElement(current.slide, element.id, rect), `drag-${element.id}`);
    });
  }

  function openElement(element: ReportElement) {
    if (!editing) return;
    if (element.kind === "text") textRef.current?.focus();
    else if (element.kind === "image") choosePhoto(element.id);
  }

  function onElementKeyDown(event: KeyboardEvent<HTMLElement>, element: ReportElement) {
    if (!editing) return;
    // 방향키는 1%, Shift 와 함께면 10% 씩. Alt 와 함께면 오른쪽 아래 모서리를 옮겨 크기를 바꾼다.
    const delta = arrowDelta(event, 1, 10);
    if (delta) {
      event.preventDefault();
      const [dx, dy] = delta;
      applySlide(event.altKey ? resizeElement(slide, element.id, "se", dx, dy) : moveElement(slide, element.id, dx, dy), `key-${element.id}`);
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

  const interaction: ElementInteraction = { selectedId, onPointerDown, onKeyDown: onElementKeyDown, onFocus: (element) => setSelectedId(element.id), onOpen: openElement };

  function onEditorKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!editing) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === "z") { event.preventDefault(); step(event.shiftKey ? "redo" : "undo"); }
    else if (mod && key === "y") { event.preventDefault(); step("redo"); }
  }

  const canUndo = historyRef.current.past.length > 0;
  const canRedo = historyRef.current.future.length > 0;

  if (narrow) {
    return (
      <div className={editorStyles.editor} data-scene-editor data-narrow="true">
        <p className={editorStyles.note} role="note">장면 편집은 넓은 화면(태블릿·PC)에서 할 수 있습니다. 여기서는 미리보기만 보입니다.</p>
        <SceneStage elements={slide.elements ?? []} background={slide.background ?? "#1b2a4a"} imageUrls={imageUrls} context={{ ...context, clockText: "14:30" }} />
        <ProductButton type="button" variant="ghost" onClick={onClose}>닫기</ProductButton>
      </div>
    );
  }

  return (
    <div className={editorStyles.editor} onKeyDown={onEditorKeyDown} data-scene-editor>
      <div className={editorStyles.toolbar} role="toolbar" aria-label="장면 도구">
        <div className={editorStyles.toolGroup} role="group" aria-label="넣기">
          <ProductButton type="button" variant="ghost" icon={<TextToolIcon />} title="글상자 넣기" aria-label="글상자 넣기" disabled={full} onClick={() => addNew("text", { text: "글을 입력하세요", style: { size: 56, weight: 800, color: "#FFFFFF" } }, "글상자")}>글상자</ProductButton>
          <ProductButton type="button" variant="ghost" icon={<ImageToolIcon />} title="사진 넣기" aria-label="사진 넣기" disabled={full || uploading} onClick={() => choosePhoto(null)}>사진</ProductButton>
          <ProductButton type="button" variant="ghost" icon={<ShapeToolIcon />} title="도형 넣기" aria-label="도형 넣기" disabled={full} onClick={() => addNew("shape", { style: { fill: "#E76D26" } }, "도형")}>도형</ProductButton>
        </div>
        <div className={editorStyles.toolGroup} role="group" aria-label="자동으로 채워지는 요소">
          {LIVE_TOOLS.map((tool) => (
            <ProductButton key={tool.live} type="button" variant="ghost" title={tool.hint} aria-label={tool.hint} disabled={full} onClick={() => addNew("live", LIVE_INIT[tool.live], LIVE_LABELS[tool.live])}>{tool.label}</ProductButton>
          ))}
        </div>
        <div className={editorStyles.toolGroup} role="group" aria-label="배경과 실행 취소">
          <ProductButton type="button" variant="ghost" icon={<PaletteToolIcon />} title="배경색 고르기" aria-label="배경색 고르기" onClick={() => { setSelectedId(null); window.requestAnimationFrame(() => document.getElementById(`${uid}-bg`)?.scrollIntoView({ block: "nearest" })); }}>배경</ProductButton>
          <ProductButton type="button" variant="ghost" icon={<UndoToolIcon />} title="되돌리기 (Ctrl+Z)" aria-label="되돌리기" aria-keyshortcuts="Control+Z" disabled={!canUndo} onClick={() => step("undo")}>되돌리기</ProductButton>
          <ProductButton type="button" variant="ghost" icon={<RedoToolIcon />} title="다시 실행 (Ctrl+Shift+Z)" aria-label="다시 실행" aria-keyshortcuts="Control+Shift+Z" disabled={!canRedo} onClick={() => step("redo")}>다시 실행</ProductButton>
        </div>
        <p className={editorStyles.count}>요소 {slide.elements?.length ?? 0}개 · 최대 {MAX_SCENE_ELEMENTS}개</p>
      </div>

      <p className={editorStyles.srOnly} role="status" aria-live="polite">{announce}</p>
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="장면에 넣을 사진 고르기"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} />

      <div className={styles.workbench}>
        <section className={editorStyles.stage} aria-label="장면 화면">
          <div className={editorStyles.canvasWrap} ref={canvasRef} tabIndex={-1}
            onPointerDown={(event) => { if (event.target === event.currentTarget) setSelectedId(null); }}>
            <SlideFrame ratio="16:9">
              <ReportSlide slide={slide} pageNumber={1} mode="edit" imageUrls={imageUrls} interaction={interaction} renderLive={renderLive} plain showEmptyFrames fallbackBackground="#1b2a4a" />
            </SlideFrame>
          </div>
          {!slide.elements?.length ? <p className={editorStyles.note} role="note">비어 있는 장면입니다. 위의 글상자·사진·도형 버튼으로 채우세요.</p> : null}
          <p className={editorStyles.help}>
            요소를 눌러 고르고 끌어 옮깁니다. 모서리를 끌면 크기가 바뀝니다. 키보드: 방향키 1%(Shift 10%) 이동, Alt+방향키 크기, Delete 지우기, Enter 내용 고치기, Ctrl+Z 되돌리기.
          </p>
        </section>

        <aside className={editorStyles.panel} aria-label={selected ? `${elementLabel(selected)} 속성` : "장면 속성"}>
          {selected ? (
            <SlideElementFields slide={slide} selected={selected} idPrefix={uid} textRef={textRef} scene
              onPatch={patchSelected} onSlide={(next) => applySlide(next)} onCopy={copyElement} onDrop={dropElement}
              onReplacePhoto={() => choosePhoto(selected.id)} />
          ) : (
            <div className={editorStyles.fields} id={`${uid}-bg`}>
              <label className={editorStyles.fieldRow}>
                <span className={editorStyles.fieldLabel}>장면 이름</span>
                <input type="text" value={draft.name} maxLength={SCENE_NAME_MAX} autoComplete="off" placeholder="비워 두면 첫 글에서 따옵니다"
                  onChange={(event) => setName(event.target.value)} />
              </label>
              <Swatches label="배경색" value={slide.background ?? "#1b2a4a"} colors={SCENE_COLORS} names={SCENE_COLOR_NAMES}
                onPick={(color) => applySlide(setBackground(slide, color), `bg-${slide.id}`)} />
              <p className={editorStyles.help}>장면의 글상자·사진을 눌러 고르면 여기서 고칩니다.</p>
            </div>
          )}
          {usedPhotos.length ? (
            <div className={editorStyles.picker} role="group" aria-label="이미 올린 사진">
              <span className={editorStyles.fieldLabel}>이미 올린 사진</span>
              <ul className={editorStyles.tray}>
                {usedPhotos.map((photo) => (
                  <li key={photo.fileId}>
                    <button type="button" className={editorStyles.trayPhoto} aria-label={`${photo.name || "올린 사진"} 넣기`} onClick={() => placePhoto(photo)}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`${fileBase}/${encodeURIComponent(photo.fileId)}`} alt="" loading="lazy" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {uploading ? <p className={editorStyles.help} role="status">사진을 올리는 중입니다…</p> : null}
          {uploadError ? <p className={editorStyles.error} role="alert">{uploadError}</p> : null}
          <p className={editorStyles.help}>JPG·PNG·WEBP, 500KB 미만. 올린 사진은 이 행사의 대형 화면에만 나갑니다.</p>
        </aside>
      </div>

      {saveHint ? <p className={editorStyles.help} role="status">{saveHint}</p> : null}
      {error ? <p className={editorStyles.error} role="alert">{error}</p> : null}
      <div className={styles.editorActions}>
        <ProductButton type="button" variant="ghost" disabled={busy} onClick={onClose}>{dirty ? "저장하지 않고 닫기" : "닫기"}</ProductButton>
        {canShow ? <ProductButton type="button" variant="ghost" disabled={busy || dirty || draft.id === null} onClick={onShow} title={dirty || draft.id === null ? "저장한 뒤에 띄울 수 있습니다" : undefined}>대형 화면에 띄우기</ProductButton> : null}
        <ProductButton type="button" variant="primary" busy={busy} disabled={busy || Boolean(saveHint) || !dirty} onClick={onSave}>저장</ProductButton>
      </div>
    </div>
  );
}

/** 새 장면·열린 장면의 기본 바탕. */
export function emptySlide(background: string, elements: ReportElement[]): SlideData {
  return { id: "scene", kind: "scene", background, elements };
}

