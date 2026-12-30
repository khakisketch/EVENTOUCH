"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { Ruler } from "../../../../../lib/report-pages";
import { FONT_SIZE, LEADING, type ReportElement, type ReportSlide } from "../../../../../lib/report-slides.cjs";
import { updateElement, type Handle } from "../../../../../lib/report-slide-model.cjs";
import { fitBox, holdBox, startBox, type Canvas, type FitBase, type Measure, type TextBox } from "../../../../../lib/slide-text-fit.cjs";

// 글상자가 글에 맞춰 늘고 준다(owner 2026-12-29). 규칙은 slide-text-fit.cjs, 여기서는 글이 차지하는 크기를 실제로 재서 넘긴다.
// 사진 보고서 편집기와 전광판 장면 편집기가 같이 쓴다.

/** 요소가 화면에 그리는 글. 글이 아닌 요소(사진·도형·QR·로고)는 null. */
export type WordsOf = (element: ReportElement) => string | null;

const NUMBERS = new Set(["x", "y", "w", "h"]);
const GROWS = new Set(["size", "weight", "italic", "pad", "leading"]);

let bench: HTMLElement | null = null;
/** 글을 재는 자리. 슬라이드 안에 넣고 재면 잴 때마다 콘솔 전체를 다시 배치한다(한 번에 50ms). 화면에서 떼어 둔 곳에 슬라이드의 글자 모양만 옮겨 와 잰다. */
function benchLike(root: HTMLElement): HTMLElement {
  if (!bench?.isConnected) {
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "all: initial; position: fixed; left: -30000px; top: 0; width: 1280px; height: 960px; contain: strict; visibility: hidden;";
    bench = document.createElement("div");
    host.attachShadow({ mode: "open" }).append(bench);
    document.body.append(host);
  }
  const { fontFamily, fontFeatureSettings, letterSpacing, textRendering } = getComputedStyle(root);
  Object.assign(bench.style, { fontFamily, fontFeatureSettings, letterSpacing, textRendering, lineHeight: String(LEADING.default) });
  return bench;
}

function rulerOf(root: HTMLElement, element: Pick<ReportElement, "kind" | "style" | "live">, words: string): Measure {
  const style = element.style ?? {};
  const desk = benchLike(root);
  const line = style.line && style.line !== "none" ? style.lineWidth ?? 1 : 0;
  return (width) => {
    const node = document.createElement("div");
    node.setAttribute("aria-hidden", "true");
    node.textContent = words;
    Object.assign(node.style, {
      position: "absolute", left: "0", top: "0", visibility: "hidden", boxSizing: "border-box", height: "auto", width: width === null ? "max-content" : `${width}px`,
      fontSize: `${style.size ?? FONT_SIZE.default}px`, fontWeight: String(style.weight ?? 400), fontStyle: style.italic ? "italic" : "normal", ...(style.leading ? { lineHeight: String(style.leading) } : {}),
      padding: `${style.pad ?? 0}px`, border: line ? `${line}px solid transparent` : "0",
      whiteSpace: element.live === "clock" ? "nowrap" : "pre-wrap", wordBreak: "keep-all", overflowWrap: "anywhere",
      // 자동으로 채우는 글(scene-stage.module.css의 .liveText)과 같은 자간·숫자 폭.
      ...(element.kind === "live" ? { letterSpacing: "0.02em", fontVariantNumeric: "tabular-nums" } : {}),
    });
    desk.append(node);
    const { width: wide, height } = node.getBoundingClientRect();
    node.remove();
    return { width: wide, height };
  };
}

/** 올린 PPT의 글(words)을 보고서의 글꼴로 놓을 때 쓰는 자. root는 화면에 떠 있는 슬라이드다. */
export async function pageRuler(root: HTMLElement, words: string): Promise<Ruler> {
  const { fontFamily } = getComputedStyle(root);
  // 글꼴은 쓰는 글자만큼 조각으로 온다. 끝내 못 받으면 지금 보이는 글꼴로 잰다.
  await Promise.race([
    Promise.all([400, 700, 800].map((weight) => document.fonts.load(`${weight} 24px ${fontFamily}`, words))).catch(() => undefined),
    new Promise((done) => { window.setTimeout(done, 3000); }),
  ]);
  const pen = document.createElement("canvas").getContext("2d");
  if (pen) pen.font = `100px ${fontFamily}`;
  const { fontBoundingBoxAscent: up = 95, fontBoundingBoxDescent: down = 24 } = pen?.measureText("가") ?? {};
  return { drop: (up - down) / 200, measure: (text, style, width) => rulerOf(root, { kind: "text", style }, text)(width) };
}

function boxOf(element: ReportElement): TextBox {
  return {
    x: element.x, y: element.y, w: element.w, h: element.h, align: element.style?.align ?? "left",
    // 시간과 장소는 상자 세로 가운데에 그려진다.
    valign: element.kind === "live" ? "middle" : element.style?.valign ?? "top",
  };
}

const keyOf = (element: ReportElement) => JSON.stringify([element.x, element.y, element.w, element.h, element.text, element.style]);
const find = (slide: ReportSlide, id: string) => slide.elements?.find((element) => element.id === id);

export function useTextFit(canvas: RefObject<HTMLElement | null>, wordsOf: WordsOf, onFonts: () => void) {
  // 마지막으로 맞춘 상자. 그 뒤로 다른 손길이 닿지 않았으면 처음 자리에서 다시 맞춘다: 20 → 200 → 20으로 바꿔도 제자리로 돌아온다.
  const last = useRef<{ id: string; key: string; base: FitBase } | null>(null);
  const words = useRef(wordsOf);
  words.current = wordsOf;

  function tools(element: ReportElement | undefined): { measure: Measure; size: Canvas } | null {
    const root = canvas.current?.querySelector<HTMLElement>("[data-mode]");
    const text = element ? words.current(element) : null;
    if (!element || !root || !root.offsetWidth || text === null) return null;
    return { measure: rulerOf(root, element, text), size: { width: root.offsetWidth, height: root.offsetHeight } };
  }

  function settle(slide: ReportSlide, id: string, base: FitBase): ReportSlide {
    const element = find(slide, id);
    const tool = tools(element);
    if (!tool) return slide;
    const { x, y, w, h } = fitBox(base, tool.size, tool.measure);
    const next = updateElement(slide, id, { x, y, w, h });
    const placed = find(next, id);
    if (placed) last.current = { id, key: keyOf(placed), base };
    return next;
  }

  /** 글·글자 크기를 바꾼다: 상자가 글을 따라간다. */
  function typed(slide: ReportSlide, id: string, patch: Partial<ReportElement>): ReportSlide {
    const before = find(slide, id);
    const next = updateElement(slide, id, patch);
    const tool = tools(before);
    if (!before || !tool) return next;
    const same = last.current?.id === id && last.current.key === keyOf(before);
    return settle(next, id, same ? last.current!.base : startBox(boxOf(before), tool.size, tool.measure));
  }

  /** 끌거나 숫자로 자리와 크기를 바꾼다: 글보다 작아지지 않는다. */
  function sized(slide: ReportSlide, id: string, rect: Partial<Pick<ReportElement, "x" | "y" | "w" | "h">>, handle?: Handle): ReportSlide {
    const next = updateElement(slide, id, rect);
    const element = find(next, id);
    const tool = tools(element);
    if (!element || !tool) return next;
    const { size = FONT_SIZE.default, pad = 0 } = element.style ?? {};
    return updateElement(next, id, holdBox(boxOf(element), handle, tool.size, tool.measure, ((size + pad * 2) / tool.size.width) * 100));
  }

  /** 새로 넣은 글: 처음부터 글에 딱 맞는 상자. */
  function fresh(slide: ReportSlide, id: string): ReportSlide {
    const element = find(slide, id);
    return element ? settle(slide, id, { ...boxOf(element), wide: true, floor: 0 }) : slide;
  }

  /** 속성 칸에서 온 바꿈을 알맞은 길로 보낸다. */
  function change(slide: ReportSlide, id: string, patch: Partial<ReportElement>): ReportSlide {
    const keys = Object.keys(patch);
    if (keys.length && keys.every((key) => NUMBERS.has(key))) return sized(slide, id, patch);
    if (patch.text !== undefined || Object.keys(patch.style ?? {}).some((key) => GROWS.has(key))) return typed(slide, id, patch);
    return updateElement(slide, id, patch);
  }

  /** 글꼴이 뒤늦게 도착했으면 마지막 상자를 다시 맞춘 슬라이드. 바뀔 것이 없으면 null. */
  function again(slide: ReportSlide): ReportSlide | null {
    const held = last.current;
    const element = held ? find(slide, held.id) : undefined;
    if (!held || !element || keyOf(element) !== held.key) return null;
    const next = settle(slide, held.id, held.base);
    const moved = find(next, held.id);
    return moved && keyOf(moved) !== keyOf(element) ? next : null;
  }

  // 처음 치는 글자의 글꼴은 조각으로 늦게 온다. 다른 글꼴로 잰 폭은 도착한 뒤 다시 잰다.
  const fonts = useRef(onFonts);
  fonts.current = onFonts;
  useEffect(() => {
    const done = () => fonts.current();
    document.fonts?.addEventListener("loadingdone", done);
    return () => document.fonts?.removeEventListener("loadingdone", done);
  }, []);

  return { change, sized, fresh, again };
}
