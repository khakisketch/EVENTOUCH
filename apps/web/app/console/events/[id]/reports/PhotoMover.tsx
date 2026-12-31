"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { MinusIcon, PlusIcon } from "../../../console-ui/ConsoleIcons";
import { CENTERED, dragPhoto, photoBox, pullPhotoCorner, zoomPhoto, type Size } from "../../../../../lib/photo-focus";
import { PHOTO_ZOOM_MAX, type PhotoFocus, type ReportElement, type ReportSlide } from "../../../../../lib/report-slides.cjs";
import { updateElement, type Handle, type History } from "../../../../../lib/report-slide-model.cjs";
import { arrowDelta, followPointer } from "./slide-interaction";
import { ImageToolIcon, MoveToolIcon } from "./SlideToolIcons";
import S from "./photo-mover.module.css";

// 사진 움직이기(owner 2026-12-30: 「캔바나 미리캔바스처럼 고정된 프레임에 사진을 움직일 수 있게」).
// 칸은 그대로 두고 칸 안의 사진만 끌고 키운다. 칸 밖으로 나간 부분은 흐리게 보인다. 사진 보고서 편집기와 전광판 장면 편집기가 같이 쓴다.
// 움직이는 대로 슬라이드에 적는다: 「완료」를 누르지 않고 저장해도 보이던 그대로 남고, 「취소」만 처음 자리로 되돌린다.

const CORNERS: Handle[] = ["nw", "ne", "sw", "se"];
const ZOOM_STEP = 0.1;

/** 움직이기 한 번. was·history = 시작할 때의 사진과 되돌리기 기록, mine = 마지막으로 적은 기록, alone = 그사이 다른 것은 바뀌지 않았다. */
type Kept<T> = { was: Pick<ReportElement, "fit" | "focus">; history: History<T>; mine: History<T>; alone: boolean; key: string };

export type PhotoMove = {
  /** 움직이는 중인 사진 칸. 없으면 null. */
  cell: ReportElement | null;
  size: Size | null;
  onSize: (size: Size) => void;
  start: (element: ReportElement) => void;
  change: (next: (focus: PhotoFocus, cell: Size, photo: Size) => PhotoFocus) => void;
  done: () => void;
  cancel: () => void;
};

/** 칸에 들어 있는 사진(기본 로고는 아니다). */
const isPhoto = (element: ReportElement | null): element is ReportElement => Boolean(element?.kind === "image" && element.imageRef && !element.asset);
/** 다 불러온 사진만 움직인다. */
export const isMovable = (element: ReportElement | null, url: string | undefined): element is ReportElement => Boolean(url) && isPhoto(element);

export function usePhotoMove<T>({ selected, url, editing, canvas, history, read, write, onEnd }: {
  selected: ReportElement | null;
  /** 고른 사진의 주소. 아직 못 받았으면 없다. */
  url: string | undefined;
  editing: boolean;
  canvas: Size;
  history: RefObject<History<T>>;
  /** 지금 슬라이드. */
  read: () => ReportSlide | undefined;
  /** 슬라이드를 바꾸고 되돌리기에 남긴다. */
  write: (slide: ReportSlide, key: string) => void;
  onEnd: (element: ReportElement, kept: boolean) => void;
}): PhotoMove {
  const [moving, setMoving] = useState<{ id: string; fileId: string } | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const kept = useRef<Kept<T> | null>(null);
  // 다른 것을 고르거나, 사진이 바뀌거나, 저장하느라 편집이 멈추면 움직이기도 끝난다. 옮긴 자리는 남는다.
  const cell = editing && moving && selected && selected.id === moving.id && selected.imageRef?.fileId === moving.fileId && selected.fit !== "contain" && isMovable(selected, url) ? selected : null;
  const over = Boolean(moving && !cell);
  useEffect(() => { if (over) { kept.current = null; setMoving(null); setSize(null); } }, [over]);

  /** 이 칸만 고친다. 얼마나 오래 움직이든 되돌리기는 한 걸음이다(기록은 1초 안의 것만 묶으므로 때를 새로 적는다). */
  function put(id: string, patch: Partial<ReportElement>) {
    const slide = read();
    const mine = kept.current;
    if (!slide || !mine) return;
    // 그사이 다른 것이 바뀌었다(올리던 사진이 다른 칸에 들어왔다).
    if (history.current !== mine.mine) mine.alone = false;
    else if (mine.mine !== mine.history) history.current = { ...history.current, at: Date.now() };
    write(updateElement(slide, id, patch), mine.key);
    mine.mine = history.current;
  }

  function end(keep: boolean) {
    const mine = kept.current;
    if (!mine || !cell) return;
    // 취소하면 처음 자리로 돌아가고, 되돌리기에도 아무것도 남기지 않는다.
    if (!keep && history.current !== mine.history) {
      put(cell.id, mine.was);
      if (mine.alone) history.current = mine.history;
    }
    kept.current = null;
    setMoving(null);
    setSize(null);
    onEnd(cell, keep);
  }

  return {
    cell,
    size,
    onSize: setSize,
    start(element) {
      kept.current = { was: { fit: element.fit, focus: element.focus }, history: history.current, mine: history.current, alone: true, key: `focus-${element.id}-${Date.now()}` };
      setMoving({ id: element.id, fileId: element.imageRef?.fileId ?? "" });
      setSize(null);
      // 「사진 전체 보이기」인 사진은 칸을 채운 다음부터 움직일 수 있다.
      if (element.fit === "contain") put(element.id, { fit: "cover", focus: undefined });
    },
    change(next) {
      const now = kept.current && cell ? read()?.elements?.find((element) => element.id === cell.id) : null;
      if (!now || !size) return;
      const focus = now.focus ?? CENTERED;
      const to = next(focus, { width: (now.w / 100) * canvas.width, height: (now.h / 100) * canvas.height }, size);
      if (to.x !== focus.x || to.y !== focus.y || to.zoom !== focus.zoom) put(now.id, { focus: to });
    },
    done: () => end(true),
    cancel: () => end(false),
  };
}

/** 슬라이드 위에 덮는 층: 칸 밖의 흐린 사진, 사진의 테두리와 모서리, 칸의 테두리. 칸 안은 아래 슬라이드가 그린 그대로다. */
export function PhotoMover({ move, url, canvas, shiftStep = 5 }: { move: PhotoMove; url: string; canvas: Size; /** Shift와 방향키 한 번(퍼센트). */ shiftStep?: number }) {
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);
  const element = move.cell;
  if (!element) return null;
  const cell = { width: (element.w / 100) * canvas.width, height: (element.h / 100) * canvas.height };
  const focus = element.focus ?? CENTERED;
  const box = move.size ? photoBox(cell, move.size, focus) : null;
  const pct = (part: number, whole: number) => `${(part / whole) * 100}%`;

  function drag(event: PointerEvent<HTMLElement>, handle?: Handle) {
    const wide = sheet.current?.getBoundingClientRect().width;
    if (event.button !== 0 || !wide) return;
    event.preventDefault();
    event.stopPropagation();
    root.current?.focus({ preventScroll: true });
    const unit = canvas.width / wide;
    followPointer(event, (dx, dy) => move.change((_, frame, photo) => (handle ? pullPhotoCorner(frame, photo, focus, handle, dx * unit, dy * unit) : dragPhoto(frame, photo, focus, dx * unit, dy * unit))));
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const arrow = arrowDelta(event, 1, shiftStep);
    if (arrow) move.change((now, frame, photo) => dragPhoto(frame, photo, now, (arrow[0] / 100) * canvas.width, (arrow[1] / 100) * canvas.height));
    else if (event.key === "Enter") move.done();
    else if (event.key === "Escape") move.cancel();
    else if ((event.key === "+" || event.key === "=" || event.key === "-") && !event.ctrlKey && !event.metaKey) stepZoom(move, event.key === "-" ? -1 : 1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  let photoStyle: CSSProperties = { visibility: "hidden" }, ring: string | undefined;
  if (box) {
    const left = (element.x / 100) * canvas.width + box.left, top = (element.y / 100) * canvas.height + box.top;
    photoStyle = { left: pct(left, canvas.width), top: pct(top, canvas.height), width: pct(box.width, canvas.width), height: pct(box.height, canvas.height) };
    // 흐리게 보일 곳: 사진에서 칸 자리를 뺀 나머지(칸 안은 아래 슬라이드가 그대로 보인다). 슬라이드 밖으로는 나가지 않는다.
    const frame = (x: number, y: number, right: number, bottom: number) => [[x, y], [right, y], [right, bottom], [x, bottom], [x, y]].map(([across, down]) => `${pct(across, box.width)} ${pct(down, box.height)}`).join(", ");
    const outer = frame(Math.max(0, -left), Math.max(0, -top), Math.min(box.width, canvas.width - left), Math.min(box.height, canvas.height - top));
    ring = `polygon(evenodd, ${outer}, ${frame(-box.left, -box.top, cell.width - box.left, cell.height - box.top)})`;
  }
  return (
    <div className={S.mover} ref={root} role="application" tabIndex={0} data-photo-mover="" aria-label="사진 움직이기. 방향키로 옮기고, 더하기와 빼기로 크기를 바꿉니다. Enter 완료, Esc 취소."
      onKeyDown={onKeyDown} onPointerDown={(event) => { if (event.button === 0) { event.preventDefault(); move.done(); } }}>
      <div className={S.sheet} ref={sheet}>
        <div className={S.photo} style={photoStyle} data-moving-photo="" onPointerDown={(event) => drag(event)}>
          <span className={S.ghost} style={{ clipPath: ring }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" draggable={false} decoding="async" onLoad={(event) => { const { naturalWidth: width, naturalHeight: height } = event.currentTarget; if (width && height) move.onSize({ width, height }); }} />
          </span>
          {CORNERS.map((corner) => <span key={corner} className={S.knob} data-corner={corner} aria-hidden="true" onPointerDown={(event) => drag(event, corner)} />)}
        </div>
        <div className={S.cell} data-moving-cell="" style={{ left: `${element.x}%`, top: `${element.y}%`, width: `${element.w}%`, height: `${element.h}%` }} />
      </div>
    </div>
  );
}

const zoomOf = (move: PhotoMove) => move.cell?.focus?.zoom ?? 1;
const stepZoom = (move: PhotoMove, by: number) => move.change((focus, cell, photo) => zoomPhoto(cell, photo, focus, focus.zoom + by * ZOOM_STEP));

/** 슬라이드 바로 아래의 막대. 사진을 고르면 「사진 움직이기 | 사진 바꾸기」, 움직이는 중이면 「크기 | 취소 | 완료」. 고른 것이 사진이 아니면 없다. */
export function PhotoBar({ move, element, url, onReplace }: { move: PhotoMove; element: ReportElement | null; url: string | undefined; onReplace: (id: string) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const moving = Boolean(move.cell);
  useEffect(() => { if (moving) bar.current?.scrollIntoView({ block: "nearest" }); }, [moving]);
  if (!isPhoto(element)) return null;
  const zoom = zoomOf(move);
  return (
    <div className={S.bar} ref={bar} role="group" aria-label={moving ? "사진 움직이기" : "고른 사진"} data-photo-bar={moving ? "move" : "pick"}
      onKeyDown={(event) => { if (moving && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); move.cancel(); } }}>
      {moving ? (
        <>
          <span className={S.name} aria-hidden="true">크기</span>
          <ProductButton type="button" variant="ghost" icon={<MinusIcon />} aria-label="사진 작게" disabled={zoom <= 1} onClick={() => stepZoom(move, -1)} />
          <input className={S.range} type="range" min={1} max={PHOTO_ZOOM_MAX} step={0.01} value={zoom} aria-label="사진 크기" aria-valuetext={`${Math.round(zoom * 100)}%`}
            onChange={(event) => { const to = Number(event.target.value); move.change((focus, cell, photo) => zoomPhoto(cell, photo, focus, to)); }} />
          <ProductButton type="button" variant="ghost" icon={<PlusIcon />} aria-label="사진 크게" disabled={zoom >= PHOTO_ZOOM_MAX} onClick={() => stepZoom(move, 1)} />
          <span className={S.rule} aria-hidden="true" />
          <ProductButton type="button" variant="ghost" onClick={move.cancel}>취소</ProductButton>
          <ProductButton type="button" variant="secondary" onClick={move.done}>완료</ProductButton>
        </>
      ) : (
        <>
          {isMovable(element, url) ? <ProductButton type="button" variant="secondary" icon={<MoveToolIcon />} onClick={() => move.start(element)}>사진 움직이기</ProductButton> : null}
          <ProductButton type="button" variant="ghost" icon={<ImageToolIcon />} onClick={() => onReplace(element.id)}>사진 바꾸기</ProductButton>
        </>
      )}
    </div>
  );
}
