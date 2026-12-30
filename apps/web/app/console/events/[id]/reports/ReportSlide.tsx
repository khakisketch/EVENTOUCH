"use client";

import { memo, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import {
  ASSET_URLS, CANVAS, FONT_SIZE,
  type ReportElement, type ReportSlide as SlideData,
} from "../../../../../lib/report-slides.cjs";
import { elementLabel, fillsSlide, ordered, saysNothing, type Handle } from "../../../../../lib/report-slide-model.cjs";
import { photoFocusStyle } from "../../../../../lib/photo-focus";
import { ROUND_CORNER, SHAPE_PATHS } from "../../../../../lib/slide-shapes.cjs";
import { ImageToolIcon } from "./SlideToolIcons";
import type { SlideImageUrls } from "./use-slide-images";
import styles from "./report-slide.module.css";

// 2026-12-21 owner: 보고서 전체 자유 편집. One renderer for the editor canvas,
// the thumbnails, the preview tab and the print view: a slide is a list of
// positioned elements (percent of the slide), so what is edited is what prints.
// Brand defaults (MAI logo, orange #E76D26, "Thanks for Leading") live in the
// default elements of report-slide-layout.cjs, not here.

export type SlideMode = "edit" | "view";

export type ElementInteraction = {
  selectedId: string | null;
  onPointerDown: (event: PointerEvent<HTMLElement>, element: ReportElement, handle?: Handle) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>, element: ReportElement) => void;
  onFocus: (element: ReportElement) => void;
  onOpen: (element: ReportElement) => void;
  /** 한 번 누름(끌었는지는 부르는 쪽이 안다). 비어 있는 사진 칸이 바로 파일을 고르게 한다. */
  onPress?: (element: ReportElement) => void;
};

export type ReportSlideProps = {
  slide: SlideData;
  pageNumber: number;
  mode: SlideMode;
  imageUrls: SlideImageUrls;
  failedImages?: Record<string, true>;
  /** Edit mode only: selection, drag and keyboard handlers of the editor. */
  interaction?: ElementInteraction;
  /** Template previews: show empty photo frames as placeholders (never in print). */
  showEmptyFrames?: boolean;
  /** 전광판 장면: 자동으로 채우는 요소(QR·시간·장소·로고)를 그린다. 없으면 그 요소는 그리지 않는다. */
  renderLive?: (element: ReportElement) => ReactNode;
  /** 전광판 장면: 사진 테두리를 그리지 않고(인쇄물이 아니다), 글은 상자보다 길어도 자르지 않는다. */
  plain?: boolean;
  /** 장면의 바탕색 기본값(보고서는 흰색). */
  fallbackBackground?: string;
};

/** Scales the fixed logical canvas to the width of its container (print overrides --s in CSS). */
export function SlideFrame({ ratio, children, className }: { ratio: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const canvas = CANVAS[ratio] ?? CANVAS["16:9"];
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => { if (node.clientWidth > 0) setScale(node.clientWidth / canvas.width); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [canvas.width]);
  return (
    <div ref={ref} className={`${styles.frame} ${className ?? ""}`} data-ratio={ratio} data-slide-frame
      style={{ "--s": scale } as CSSProperties}>
      <div className={styles.canvas}>{children}</div>
    </div>
  );
}

const HANDLES: Handle[] = ["nw", "ne", "sw", "se"];

/** 빈 사진 칸에 따로 붙인 이름이 없을 때의 이름(report-slide-layout.cjs). */
const PLAIN_SLOT = "사진 넣기";

function boxStyle(element: ReportElement): CSSProperties {
  const style = element.style ?? {};
  const out: CSSProperties = {
    left: `${element.x}%`, top: `${element.y}%`, width: `${element.w}%`, height: `${element.h}%`, zIndex: element.z + 1,
  };
  if (element.kind === "text" || element.kind === "live") {
    out.fontSize = style.size ?? FONT_SIZE.default;
    out.fontWeight = style.weight ?? 400;
    out.color = style.color ?? "#262626";
    out.textAlign = style.align ?? "left";
    out.padding = style.pad ?? 0;
    if (style.italic) out.fontStyle = "italic";
    if (style.leading) out.lineHeight = style.leading;
  }
  if (typeof style.opacity === "number") out.opacity = style.opacity;
  // 별·화살표 같은 도형은 색과 테두리를 ShapeBody가 그린다.
  if (element.kind === "shape" && SHAPE_PATHS[element.shape ?? "rect"]) return out;
  if (style.fill && style.fill !== "none") out.background = style.fill;
  if (style.line && style.line !== "none" && (style.lineWidth ?? 1) > 0) out.border = `${style.lineWidth ?? 1}px solid ${style.line}`;
  if (element.kind === "shape" && element.shape === "ellipse") out.borderRadius = "50%";
  if (element.kind === "shape" && element.shape === "round") out.borderRadius = ROUND_CORNER;
  return out;
}

/** 사각형과 원 말고는 같은 선을 상자 크기에 맞춰 늘려 그린다. 테두리 굵기는 늘어나지 않는다. */
function ShapeBody({ element }: { element: ReportElement }) {
  const path = SHAPE_PATHS[element.shape ?? "rect"];
  if (!path) return null;
  const { fill, line, lineWidth = 1 } = element.style ?? {};
  const edge = Boolean(line && line !== "none" && lineWidth > 0);
  return (
    <svg className={styles.shape} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={path} fill={fill && fill !== "none" ? fill : "none"} stroke={edge ? line : "none"} strokeWidth={edge ? lineWidth : 0} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// Edit view only: a text that would be cut is flagged (never printed). A box follows its text while it is edited
// (use-text-fit), so this is left for a report box nobody has touched yet, and for a scene text taller than the screen.
function useOverflow(active: boolean, whole: boolean, deps: unknown[]) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!active) { setOver(false); return; }
    const box = outer.current;
    const text = inner.current;
    if (!box || !text) return;
    if (whole) { setOver(text.scrollHeight > (box.offsetParent?.clientHeight ?? Infinity)); return; }
    const computed = getComputedStyle(box);
    const room = box.clientHeight - parseFloat(computed.paddingTop) - parseFloat(computed.paddingBottom);
    // The line's own leading (about 0.45 of the font size) may be clipped without hiding any glyph.
    setOver(text.scrollHeight > room + parseFloat(computed.fontSize) * 0.45);
    // deps stand for the text and the box geometry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, whole, ...deps]);
  return { outer, inner, over };
}

function ElementView({ element, pageNumber, mode, imageUrls, failedImages, interaction, showEmptyFrames, renderLive, plain = false }: {
  element: ReportElement; pageNumber: number; mode: SlideMode; imageUrls: SlideImageUrls;
  failedImages?: Record<string, true>; interaction?: ElementInteraction; showEmptyFrames?: boolean;
  renderLive?: (element: ReportElement) => ReactNode; plain?: boolean;
}) {
  const edit = mode === "edit" && Boolean(interaction);
  const selected = edit && interaction?.selectedId === element.id;
  const text = element.kind === "text" ? (element.text ?? "").split("{{page}}").join(String(pageNumber)) : "";
  const { outer, inner, over } = useOverflow(edit && element.kind === "text" && text.length > 0, plain, [text, element.w, element.h, element.style?.size, element.style?.pad]);
  const ref = element.kind === "image" && !element.asset ? element.imageRef : null;
  const url = element.asset ? ASSET_URLS[element.asset] : ref ? imageUrls[ref.fileId] : undefined;
  const failed = ref ? failedImages?.[ref.fileId] : false;

  // Print and preview skip what has nothing to show: an empty text, a photo frame without a photo.
  if (!edit) {
    if (element.kind === "text" && saysNothing(text) && !element.style?.fill && !element.style?.line) return null;
    if (element.kind === "image" && !url && !ref && !showEmptyFrames) return null;
  }

  let body: ReactNode = null;
  if (element.kind === "live") {
    body = renderLive ? renderLive(element) : null;
  } else if (element.kind === "shape") {
    body = <ShapeBody element={element} />;
  } else if (element.kind === "text") {
    body = <div ref={inner} className={styles.elText}>{text || (edit ? <span className={styles.hint}>글을 입력하세요</span> : null)}</div>;
  } else if (element.kind === "image") {
    body = url
      ? (
        <span className={styles.photo} data-bare={element.asset || fillsSlide(element) ? 1 : undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={element.alt || element.label || ref?.name || (element.asset ? "MAI Partners" : "슬라이드 이미지")} data-fit={element.fit ?? "cover"} style={photoFocusStyle(element)} draggable={false} />
        </span>
      )
      : edit && !ref ? (
        <div className={styles.placeholder} data-press="">
          <ImageToolIcon />
          {element.label && element.label !== PLAIN_SLOT ? <span>{element.label}</span> : null}
          <b>사진 올리기</b>
        </div>
      ) : <div className={styles.placeholder}>{ref ? (failed ? "이미지를 불러오지 못했습니다" : "이미지를 불러오는 중") : (element.label ?? PLAIN_SLOT)}</div>;
  }

  const common = {
    className: styles.el,
    style: boxStyle(element),
    "data-kind": element.kind,
    "data-valign": element.kind === "text" ? (element.style?.valign ?? "top") : undefined,
    "data-el-id": element.id,
  };
  if (!edit || !interaction) {
    return <div {...common}>{body}</div>;
  }
  return (
    <div
      {...common}
      ref={outer}
      role="button"
      tabIndex={0}
      aria-label={elementLabel(element)}
      aria-pressed={selected}
      data-edit="1"
      data-selected={selected ? 1 : undefined}
      onPointerDown={(event) => interaction.onPointerDown(event, element)}
      onKeyDown={(event) => interaction.onKeyDown(event, element)}
      onFocus={() => interaction.onFocus(element)}
      onClick={() => interaction.onPress?.(element)}
      onDoubleClick={() => interaction.onOpen(element)}
    >
      {body}
      {over ? <span className={styles.overflowBadge}>{plain ? "글이 화면보다 깁니다" : "글이 넘칩니다"}</span> : null}
      {selected ? HANDLES.map((handle) => (
        <span key={handle} className={styles.handle} data-handle={handle} aria-hidden="true"
          onPointerDown={(event) => { event.stopPropagation(); interaction.onPointerDown(event, element, handle); }} />
      )) : null}
    </div>
  );
}

/** 보고서는 60장까지다. 한 쪽을 고칠 때 고치지 않은 쪽의 작은 미리보기까지 다시 그리지 않는다. */
export default memo(function ReportSlide({ slide, pageNumber, mode, imageUrls, failedImages, interaction, showEmptyFrames, renderLive, plain, fallbackBackground = "#FFFFFF" }: ReportSlideProps) {
  const elements = ordered(slide);
  return (
    <div className={styles.slide} data-mode={mode} data-kind={slide.kind} data-plain={plain ? "1" : undefined} style={{ background: slide.background ?? fallbackBackground }}>
      {elements.map((element) => (
        <ElementView key={element.id} element={element} pageNumber={pageNumber} mode={mode} imageUrls={imageUrls}
          failedImages={failedImages} interaction={interaction} showEmptyFrames={showEmptyFrames} renderLive={renderLive} plain={plain} />
      ))}
    </div>
  );
});
