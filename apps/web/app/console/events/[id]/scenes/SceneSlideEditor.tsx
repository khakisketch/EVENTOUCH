"use client";

// 전광판 장면 편집기 (owner 2026-12-22: 「전광판 장면」을 PPT처럼 — 사진 보고서 슬라이드 편집기와 같은 수준).
// 장면 하나는 16:9 슬라이드 한 장이다. 글상자·사진·도형과 자동으로 채워지는 요소(QR·현재 시간·장소 이름·로고)를
// 끌어 놓고 크기를 바꾸고, 겹침 순서·배경·되돌리기를 보고서 편집기와 같은 부품으로 다룬다.
// 요소 모델·조작(report-slide-model.cjs), 그리는 곳(ReportSlide), 속성 칸(SlideElementFields), 끌기(slide-interaction)는 보고서와 공용이다.
// 글상자는 글과 글자 크기를 따라 스스로 늘고(use-text-fit), 큰 사진은 줄여서 올린다. 로고가 없으면 여기서 올려 행사 로고로 쓴다(owner 2026-12-29).
// 저장·화면에 띄우기·순서는 위 바와 왼쪽 목록을 가진 SceneDeck 이 보낸다.

import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { randomCommandId } from "../../../../../lib/command-id";
import { CANVAS, type ReportElement, type ReportSlide as SlideData, type SlideImageRef } from "../../../../../lib/report-slides.cjs";
import {
  NEW_TEXT, addElement, clamp, commit, createHistory, duplicateElement, elementLabel, moveRect, redo, removeElement, resizeRect, setBackground, undo, updateElement,
  type Handle, type History,
} from "../../../../../lib/report-slide-model.cjs";
import { LIVE_LABELS, MAX_SCENE_ELEMENTS, SCENE_NAME_MAX, inkFor, type LiveKind } from "../../../../../lib/scene-elements.cjs";
import { SCENE_DEFAULT_BACKGROUND, SCENE_PALETTE } from "../../../../../lib/screen-scenes";
import { shapeBox, type ShapeChoice } from "../../../../../lib/slide-shapes.cjs";
import StepDialog from "../../../console-ui/StepDialog";
import { eventFileUrl, fitPicture, uploadEventFile, uploadPicture } from "../event-files";
import ReportSlide, { SlideFrame, type ElementInteraction } from "../reports/ReportSlide";
import ShapePicker from "../reports/ShapePicker";
import SlideElementFields, { Swatches } from "../reports/SlideElementFields";
import { ImageToolIcon, PaletteToolIcon, RedoToolIcon, ShapeToolIcon, TextToolIcon, UndoToolIcon } from "../reports/SlideToolIcons";
import { PhotoBar, PhotoMover, isMovable, usePhotoMove } from "../reports/PhotoMover";
import { arrowDelta, beginElementDrag, photoCellAt, useDeleteKey, useNarrow } from "../reports/slide-interaction";
import { usePictureDrop } from "../reports/use-picture-drop";
import { useTextFit } from "../reports/use-text-fit";
import editorStyles from "../reports/report-slide-editor.module.css";
import SceneStage, { sceneRenderLive, sceneImageUrls, type SceneLiveContext } from "../../../../screen/[slug]/scene-stage";
import styles from "./scene-editor.module.css";

export type SceneDraft = {
  id: string | null;
  revision: number;
  template: string;
  name: string;
  slide: SlideData;
};

const PICTURES = "image/png,image/jpeg,image/webp";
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
  clock: { x: 66, y: 4, w: 29, h: 10, live: "clock", style: { size: 44, weight: 800, align: "right" } },
  venue: { x: 5, y: 88, w: 55, h: 8, live: "venue", style: { size: 33, weight: 700, align: "left" } },
  logo: { x: 5, y: 4, w: 20, h: 10, live: "logo" },
};

export default function SceneSlideEditor({ eventId, draft, onDraft, context, usedPhotos, onLogo, onClose, blocked = false }: {
  eventId: string;
  draft: SceneDraft;
  onDraft: (draft: SceneDraft) => void;
  /** 자동 요소가 그릴 값(로고·장소·QR 주소). */
  context: Omit<SceneLiveContext, "editing" | "clockText">;
  /** 다른 장면에서 이미 쓴 사진: 다시 올리지 않고 넣을 수 있다. */
  usedPhotos: SlideImageRef[];
  /** 올린 그림을 행사 로고로 저장한다. 저장하지 못했으면 그 까닭. */
  onLogo: (fileId: string) => Promise<string>;
  /** 위에 다른 창이 떠 있다: 끌어다 놓은 파일은 그 창이 받는다. */
  blocked?: boolean;
  /** 좁은 화면(미리보기만)에서 보이는 닫기. */
  onClose: () => void;
}) {
  const narrow = useNarrow();
  const editing = !narrow;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState("");
  const [picking, setPicking] = useState(false);
  // 고른 로고(쓸지 묻는 중)와, 방금 저장한 로고(행사를 다시 읽기 전까지 이것으로 보인다).
  const [logoFile, setLogoFile] = useState<{ file: File; url: string; commandId: string } | null>(null);
  const [logoNow, setLogoNow] = useState("");
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState("");
  const [announce, setAnnounce] = useState("");
  const [, bump] = useState(0);
  const historyRef = useRef<History<SceneDraft>>(createHistory<SceneDraft>());
  const draftRef = useRef(draft);
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  // 사진을 넣을 칸(없으면 새로 넣는다). 올리는 동안 다른 요소를 골라도 바뀌지 않는다.
  const replaceId = useRef<string | null>(null);
  const dragged = useRef(false);
  const alive = useRef(true);
  const uid = useId();
  const slide = draft.slide;
  const selected = slide.elements?.find((element) => element.id === selectedId) ?? null;
  draftRef.current = draft;

  const fileBase = `/api/events/${encodeURIComponent(eventId)}/files`;
  const imageUrls = useMemo(() => sceneImageUrls(slide.elements ?? [], fileBase), [slide.elements, fileBase]);
  const logoUrl = logoNow || context.logoUrl;
  const liveContext = useMemo<SceneLiveContext>(() => ({ ...context, logoUrl, editing: true, noLogo: "로고 올리기" }), [context, logoUrl]);
  const renderLive = useMemo(() => sceneRenderLive(liveContext), [liveContext]);
  const full = (slide.elements?.length ?? 0) >= MAX_SCENE_ELEMENTS;

  const fit = useTextFit(canvasRef, (element) => (element.kind === "text" ? element.text || NEW_TEXT
    : element.live === "clock" ? "00:00" : element.live === "venue" ? context.venueName || LIVE_LABELS.venue : null), () => {
    const next = fit.again(draftRef.current.slide);
    if (!next) return;
    draftRef.current = { ...draftRef.current, slide: next };
    onDraft(draftRef.current);
  });
  usePictureDrop(editing && !picking && !logoFile && !blocked, (file, at) => void upload(file, photoCellAt(at, slide, photoMove.cell) ?? (selected?.kind === "image" && !selected.imageRef ? selected.id : null)));
  const photoUrl = selected?.imageRef ? imageUrls[selected.imageRef.fileId] : undefined;
  const photoMove = usePhotoMove<SceneDraft>({
    selected, url: photoUrl, editing, canvas: CANVAS["16:9"], history: historyRef, read: () => draftRef.current.slide, write: applySlide,
    onEnd: (element, kept) => { focusElement(element.id); setAnnounce(kept ? "사진을 놓았습니다." : "사진을 처음 자리로 되돌렸습니다."); },
  });
  useDeleteKey(rootRef, editing && !photoMove.cell, () => { if (selected) dropElement(selected.id); });
  // 다른 장면으로 넘어간 뒤 끝난 올리기가 그 장면을 덮어쓰지 않게 한다.
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => () => { if (logoFile) URL.revokeObjectURL(logoFile.url); }, [logoFile]);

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
    // 사진을 움직이는 중에 되돌리면 그 움직임 하나가 되돌아간다(「취소」와 같다).
    if (photoMove.cell) { if (direction === "undo") photoMove.cancel(); return; }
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
    const result = addElement(draftRef.current.slide, kind, init, MAX_SCENE_ELEMENTS);
    if (!result.id) { setAnnounce(`한 장면에는 요소를 ${MAX_SCENE_ELEMENTS}개까지 넣을 수 있습니다.`); return; }
    applySlide(kind === "text" || init.live === "clock" ? fit.fresh(result.slide, result.id) : result.slide);
    setSelectedId(result.id);
    setAnnounce(`${label || "요소"}${eulParticle(label || "요소")} 추가했습니다.`);
    // 글상자는 바로 글을 칠 수 있게 글 칸으로, 나머지는 방향키로 옮길 수 있게 그 요소로.
    if (kind === "text") window.requestAnimationFrame(() => textRef.current?.focus());
    else focusElement(result.id);
  }

  function addLive(live: LiveKind) {
    const init = LIVE_INIT[live];
    addNew("live", live === "clock" || live === "venue" ? { ...init, style: { ...init.style, color: ink } } : init, LIVE_LABELS[live]);
  }

  function addShape(choice: ShapeChoice) {
    setPicking(false);
    addNew("shape", { ...shapeBox(choice.key, CANVAS["16:9"]), style: { fill: "#E76D26" } }, choice.name);
  }

  function patchSelected(patch: Partial<ReportElement>, key = "") {
    if (!selected) return;
    applySlide(fit.change(draftRef.current.slide, selected.id, patch), key);
  }

  function dropElement(id: string) {
    const target = slide.elements?.find((element) => element.id === id);
    applySlide(removeElement(slide, id));
    setSelectedId(null);
    setAnnounce(`${target ? elementLabel(target) : "요소"}${eulParticle(target ? elementLabel(target) : "요소")} 지웠습니다. 되돌리려면 Ctrl+Z를 누르세요.`);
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

  function placePhoto(ref: SlideImageRef, target: string | null) {
    const current = draftRef.current.slide;
    if (target && current.elements?.some((element) => element.id === target)) {
      applySlide(updateElement(current, target, { imageRef: ref, focus: undefined }));
      setSelectedId(target);
      setAnnounce("사진을 바꿨습니다. 아래 사진 설명도 적어 주세요.");
      return;
    }
    const aspect = ref.width && ref.height ? ref.width / ref.height : 4 / 3;
    const height = 60;
    const width = clamp(((height / 100) * 720 * aspect / 1280) * 100, 10, 80);
    addNew("image", { imageRef: ref, fit: "cover", w: width, h: height, x: (100 - width) / 2, y: 20, label: ref.name.slice(0, 60), alt: "" }, "사진");
  }

  async function upload(file: File, target: string | null) {
    if (uploading) return;
    setUploading(true);
    setProblem("");
    try {
      const picture = await uploadPicture(eventId, file, { webp: true, sharp: true });
      if (alive.current) placePhoto(picture, target);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "사진을 올리지 못했습니다. 다시 골라 주세요.");
    } finally { setUploading(false); }
  }

  function choosePhoto(replace: string | null) {
    setProblem("");
    replaceId.current = replace;
    fileInput.current?.click();
  }

  // ---- 로고: 한 번 올리면 이 행사의 모든 TV 화면이 같이 쓴다 ------------------------------------

  async function pickLogo(file: File) {
    setProblem("");
    setLogoError("");
    try {
      const fitted = await fitPicture(file);
      if (alive.current) setLogoFile({ file: fitted, url: URL.createObjectURL(fitted), commandId: randomCommandId() });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "로고를 읽지 못했습니다. 다른 그림을 골라 주세요.");
    }
  }

  async function saveLogo() {
    if (!logoFile || logoBusy) return;
    setLogoBusy(true);
    setLogoError("");
    try {
      const { fileId } = await uploadEventFile(eventId, logoFile.file, logoFile.commandId);
      const refused = await onLogo(fileId);
      if (!alive.current) return;
      if (refused) { setLogoError(refused); return; }
      setLogoNow(eventFileUrl(eventId, fileId));
      setLogoFile(null);
      const placed = draftRef.current.slide.elements?.find((element) => element.live === "logo");
      if (placed) setSelectedId(placed.id); else addLive("logo");
      setAnnounce("행사 로고로 저장했습니다.");
    } catch (error) {
      setLogoError(error instanceof Error ? error.message : "로고를 저장하지 못했습니다. 다시 눌러 주세요.");
    } finally { setLogoBusy(false); }
  }

  // ---- 끌기와 키보드 ---------------------------------------------------------------------

  function onPointerDown(event: PointerEvent<HTMLElement>, element: ReportElement, handle?: Handle) {
    setSelectedId(element.id);
    dragged.current = Boolean(handle);
    if (!editing || event.button !== 0) return;
    beginElementDrag(event, { x: element.x, y: element.y, w: element.w, h: element.h }, handle, (rect) => {
      dragged.current = true;
      applySlide(fit.sized(draftRef.current.slide, element.id, rect, handle), `drag-${element.id}`);
    });
  }

  /** 아직 비어 있는 사진 칸·로고 자리. 한 번만 눌러도 그림을 고르는 창이 열린다. */
  function bare(element: ReportElement): boolean {
    return element.kind === "image" ? !element.imageRef : element.live === "logo" && !logoUrl;
  }

  function openElement(element: ReportElement) {
    if (!editing) return;
    if (element.kind === "text") textRef.current?.focus();
    else if (element.live === "logo") logoInput.current?.click();
    else if (element.kind === "image" && !element.imageRef) choosePhoto(element.id);
    else if (isMovable(element, imageUrls[element.imageRef?.fileId ?? ""])) photoMove.start(element);
  }

  function onElementKeyDown(event: KeyboardEvent<HTMLElement>, element: ReportElement) {
    if (!editing) return;
    // 방향키는 1%, Shift 와 함께면 10% 씩. Alt 와 함께면 오른쪽 아래 모서리를 옮겨 크기를 바꾼다.
    const delta = arrowDelta(event, 1, 10);
    if (delta) {
      event.preventDefault();
      const [dx, dy] = delta;
      const rect = { x: element.x, y: element.y, w: element.w, h: element.h };
      applySlide(event.altKey ? fit.sized(slide, element.id, resizeRect(rect, "se", dx, dy), "se") : updateElement(slide, element.id, moveRect(rect, dx, dy)), `key-${element.id}`);
    } else if (event.key === "Enter") {
      event.preventDefault();
      openElement(element);
    } else if (event.key === "Escape") {
      setSelectedId(null);
    }
  }

  const interaction: ElementInteraction = { selectedId: photoMove.cell ? null : selectedId, onPointerDown, onKeyDown: onElementKeyDown, onFocus: (element) => setSelectedId(element.id),
    onOpen: (element) => { if (!bare(element)) openElement(element); }, onPress: (element) => { if (!dragged.current && bare(element)) openElement(element); } };

  function onEditorKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!editing) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === "z") { event.preventDefault(); step(event.shiftKey ? "redo" : "undo"); }
    else if (mod && key === "y") { event.preventDefault(); step("redo"); }
  }

  const canUndo = historyRef.current.past.length > 0;
  const canRedo = !photoMove.cell && historyRef.current.future.length > 0;
  // 밝은 배경에 흰 글을 넣으면 보이지 않는다.
  const ink = inkFor(slide.background ?? SCENE_DEFAULT_BACKGROUND) === "dark" ? "#262626" : "#FFFFFF";

  if (narrow) {
    return (
      <div className={editorStyles.editor} data-scene-editor data-narrow="true">
        <p className={editorStyles.note} role="note">장면 편집은 넓은 화면(태블릿·PC)에서 할 수 있습니다. 여기서는 미리보기만 보입니다.</p>
        <SceneStage elements={slide.elements ?? []} background={slide.background ?? "#1b2a4a"} imageUrls={imageUrls} context={context} />
        <ProductButton type="button" variant="ghost" onClick={onClose}>닫기</ProductButton>
      </div>
    );
  }

  return (
    <>
    <div className={editorStyles.editor} ref={rootRef} onKeyDown={onEditorKeyDown} data-scene-editor>
      <div className={editorStyles.toolbar} role="toolbar" aria-label="장면 도구">
        <div className={editorStyles.toolGroup} role="group" aria-label="넣기">
          <ProductButton type="button" variant="ghost" icon={<TextToolIcon />} title="글상자 넣기" aria-label="글상자 넣기" disabled={full} onClick={() => addNew("text", { style: { size: 56, weight: 800, color: ink } }, "글상자")}>글상자</ProductButton>
          <ProductButton type="button" variant="ghost" icon={<ImageToolIcon />} title="사진 넣기" aria-label="사진 넣기" disabled={full || uploading} onClick={() => choosePhoto(null)}>사진</ProductButton>
          <ProductButton type="button" variant="ghost" icon={<ShapeToolIcon />} title="도형 넣기" aria-label="도형 넣기" disabled={full} onClick={() => setPicking(true)}>도형</ProductButton>
        </div>
        <div className={editorStyles.toolGroup} role="group" aria-label="자동으로 채워지는 요소">
          {LIVE_TOOLS.map((tool) => (
            <ProductButton key={tool.live} type="button" variant="ghost" title={tool.hint} aria-label={tool.hint} disabled={full} onClick={() => { if (tool.live === "logo" && !logoUrl) { setProblem(""); logoInput.current?.click(); } else addLive(tool.live); }}>{tool.label}</ProductButton>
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
      <input ref={fileInput} type="file" accept={PICTURES} hidden aria-label="장면에 넣을 사진 고르기"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file, replaceId.current); }} />
      <input ref={logoInput} type="file" accept={PICTURES} hidden aria-label="행사 로고 고르기"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void pickLogo(file); }} />

      <div className={styles.workbench}>
        <section className={editorStyles.stage} aria-label="장면 화면">
          {problem ? <p className={editorStyles.problem} role="alert">{problem}</p> : null}
          <div className={editorStyles.canvasWrap} ref={canvasRef} tabIndex={-1} data-moving={photoMove.cell ? "" : undefined}
            onPointerDown={(event) => { if (!(event.target as Element).closest("[data-edit], [data-photo-mover]")) setSelectedId(null); }}>
            <SlideFrame ratio="16:9">
              <ReportSlide slide={slide} pageNumber={1} mode="edit" imageUrls={imageUrls} interaction={interaction} renderLive={renderLive} plain showEmptyFrames fallbackBackground="#1b2a4a" />
            </SlideFrame>
            {photoMove.cell && photoUrl ? <PhotoMover move={photoMove} url={photoUrl} canvas={CANVAS["16:9"]} shiftStep={10} /> : null}
            {uploading ? <p className={editorStyles.uploading} role="status">사진을 올리고 있습니다…</p> : null}
          </div>
          <PhotoBar move={photoMove} element={selected} url={photoUrl} onReplace={choosePhoto} />
          {!slide.elements?.length ? <p className={editorStyles.note} role="note">비어 있는 장면입니다. 위의 글상자·사진·도형 버튼으로 채우세요.</p> : null}
          <p className={editorStyles.help}>
            요소를 눌러 고르고 끌어 옮깁니다. 모서리를 끌면 크기가 바뀝니다. 키보드: 방향키 1%(Shift 10%) 이동, Alt+방향키 크기, Delete 지우기, Enter 내용 고치기, Ctrl+Z 되돌리기.
          </p>
        </section>

        <aside className={editorStyles.panel} aria-label={selected ? `${elementLabel(selected)} 속성` : "장면 속성"}>
          {selected ? (
            <SlideElementFields slide={slide} selected={selected} idPrefix={uid} textRef={textRef} scene logo={{ shown: Boolean(logoUrl), onChoose: () => logoInput.current?.click() }}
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
                    <button type="button" className={editorStyles.trayPhoto} aria-label={`${photo.name || "올린 사진"} 넣기`} onClick={() => placePhoto(photo, selected?.kind === "image" && !selected.imageRef ? selected.id : null)}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`${fileBase}/${encodeURIComponent(photo.fileId)}`} alt="" loading="lazy" decoding="async" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className={editorStyles.help}>사진은 끌어다 놓거나 붙여 넣어도 됩니다. 큰 사진은 알아서 줄여 올립니다. 이 행사의 대형 화면에만 나갑니다.</p>
        </aside>
      </div>
    </div>
    {/* 편집기 상자 밖에 둔다: 안에 두면 상자의 컨테이너 폭이 창의 기준이 된다. */}
    {picking ? <ShapePicker onPick={addShape} onClose={() => setPicking(false)} /> : null}
    {logoFile ? (
      <StepDialog stepKey="scene-logo" small question="이 로고를 쓸까요?" sub="행사 로고로 저장합니다. 추첨·퀴즈 같은 다른 TV 화면에도 이 로고가 나옵니다." busy={logoBusy} error={logoError}
        onClose={() => setLogoFile(null)} secondary={{ label: "다른 그림 고르기", onPress: () => logoInput.current?.click() }} primary={{ label: "로고로 쓰기", onPress: () => void saveLogo() }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.logo} style={{ background: slide.background ?? SCENE_DEFAULT_BACKGROUND }} src={logoFile.url} alt="고른 로고" decoding="async" />
      </StepDialog>
    ) : null}
    </>
  );
}

/** 새 장면·열린 장면의 기본 바탕. */
export function emptySlide(background: string, elements: ReportElement[]): SlideData {
  return { id: "scene", kind: "scene", background, elements };
}

