"use client";

import type { RefObject } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { ALT_MAX, FONT_SIZE, PALETTE, type ElementStyle, type ReportElement, type ReportSlide as SlideData } from "../../../../../lib/report-slides.cjs";
import { clamp, elementLabel, reorderElement } from "../../../../../lib/report-slide-model.cjs";
import styles from "./report-slide-editor.module.css";

// 속성 칸: 사진 보고서 편집기와 전광판 장면 편집기가 같이 쓰는, 고른 요소 하나의 글·사진·도형·위치·겹침 고치기.
// 값은 모두 부모가 쥔다(되돌리기 기록도 부모의 것): 여기서는 patch 와 슬라이드 교체만 올려 보낸다.

const WEIGHT_LABELS: Array<[number, string]> = [[400, "보통"], [700, "굵게"], [800, "아주 굵게"]];
const ALIGN_LABELS: Array<[string, string]> = [["left", "왼쪽"], ["center", "가운데"], ["right", "오른쪽"]];
const VALIGN_LABELS: Array<[string, string]> = [["top", "위"], ["middle", "가운데"], ["bottom", "아래"]];

export function swatchName(color: string): string {
  const names: Record<string, string> = {
    "#262626": "먹색", "#7F7F7F": "회색", "#404040": "진회색", "#BFBFBF": "연회색", "#F5F5F5": "아주 연한 회색", "#FFFFFF": "흰색", "#E76D26": "오렌지", "#1F5FA8": "파랑",
  };
  return names[color] ?? color;
}

export function Swatches({ label, value, allowNone, colors = PALETTE, names, onPick }: {
  label: string; value: string | undefined; allowNone?: boolean;
  /** 고를 수 있는 색(기본은 보고서 팔레트)과 그 이름. */
  colors?: readonly string[]; names?: Record<string, string>;
  onPick: (color: string) => void;
}) {
  return (
    <div className={styles.swatchGroup} role="group" aria-label={label}>
      <span className={styles.fieldLabel}>{label}</span>
      <div className={styles.swatches}>
        {allowNone ? (
          <button type="button" className={styles.swatch} data-none="1" aria-pressed={!value || value === "none"} aria-label={`${label} 없음`} onClick={() => onPick("none")} />
        ) : null}
        {colors.map((color) => (
          <button key={color} type="button" className={styles.swatch} style={{ background: color }} aria-pressed={value?.toUpperCase() === color.toUpperCase()}
            aria-label={`${label} ${names?.[color] ?? swatchName(color)}`} onClick={() => onPick(color)} />
        ))}
      </div>
    </div>
  );
}

const LIVE_HELP: Record<string, string> = {
  qr: "참가자 페이지로 가는 QR을 화면이 그립니다. 정사각형으로 놓으면 가장 잘 읽힙니다.",
  clock: "화면이 열려 있는 동안 현재 시간(시:분)이 저절로 바뀝니다.",
  venue: "행사에 적은 장소 이름이 들어갑니다.",
  logo: "행사 정보에 올린 로고가 들어갑니다. 올려 둔 로고가 없으면 비어 보입니다.",
};

export default function SlideElementFields({ slide, selected, idPrefix, textRef, scene = false, onPatch, onSlide, onCopy, onDrop, onReplacePhoto }: {
  slide: SlideData;
  selected: ReportElement;
  idPrefix: string;
  textRef?: RefObject<HTMLTextAreaElement | null>;
  /** 전광판 장면이면 도형 불투명도 칸을 더한다. */
  scene?: boolean;
  onPatch: (patch: Partial<ReportElement>, key?: string) => void;
  onSlide: (slide: SlideData) => void;
  onCopy: (id: string) => void;
  onDrop: (id: string) => void;
  onReplacePhoto: () => void;
}) {
  const style: ElementStyle = selected.style ?? {};
  const patchSelected = onPatch;
  const patchStyle = (next: ElementStyle, key = "") => onPatch({ style: next }, key || `style-${selected.id}-${Object.keys(next).join(",")}`);
  return (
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
              <ProductButton type="button" variant="ghost" onClick={onReplacePhoto}>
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
              <textarea value={selected.alt ?? ""} maxLength={ALT_MAX} rows={2} aria-describedby={`${idPrefix}-alt-help`}
                onChange={(event) => patchSelected({ alt: event.target.value }, `alt-${selected.id}`)} />
            </label>
            <p className={styles.help} id={`${idPrefix}-alt-help`}>사진을 볼 수 없는 분께 읽어 주는 글입니다. 어떤 장면인지 짧게 적으세요.</p>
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
              {scene ? (
                <label className={styles.fieldRow}>
                  <span className={styles.fieldLabel}>불투명도 (%)</span>
                  <input type="number" inputMode="numeric" min={5} max={100} step={5} value={Math.round((style.opacity ?? 1) * 100)}
                    onChange={(event) => { const pct = Number(event.target.value); if (Number.isFinite(pct)) patchStyle({ opacity: clamp(pct, 5, 100) / 100 }, `opacity-${selected.id}`); }} />
                </label>
              ) : null}
          </>
        ) : null}
        {selected.kind === "live" ? (
          <>
            <p className={styles.help}>{LIVE_HELP[selected.live ?? "clock"]}</p>
            {selected.live === "clock" || selected.live === "venue" ? (
              <>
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
                <label className={styles.fieldRow}>
                  <span className={styles.fieldLabel}>가로 정렬</span>
                  <select value={style.align ?? "left"} onChange={(event) => patchStyle({ align: event.target.value as ElementStyle["align"] })}>
                    {ALIGN_LABELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <Swatches label="글자색" value={style.color ?? "#262626"} onPick={(color) => patchStyle({ color })} />
              </>
            ) : null}
            {selected.live === "qr" || selected.live === "logo" ? <Swatches label="바탕 색" value={style.fill} allowNone onPick={(fill) => patchStyle({ fill })} /> : null}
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
          <ProductButton type="button" variant="ghost" onClick={() => onSlide(reorderElement(slide, selected.id, "forward"))}>앞으로</ProductButton>
          <ProductButton type="button" variant="ghost" onClick={() => onSlide(reorderElement(slide, selected.id, "backward"))}>뒤로</ProductButton>
          <ProductButton type="button" variant="ghost" onClick={() => onSlide(reorderElement(slide, selected.id, "front"))}>맨 앞</ProductButton>
          <ProductButton type="button" variant="ghost" onClick={() => onSlide(reorderElement(slide, selected.id, "back"))}>맨 뒤</ProductButton>
        </div>
        <div className={styles.orderRow}>
          <ProductButton type="button" variant="ghost" onClick={() => onCopy(selected.id)}>요소 복제</ProductButton>
          <ProductButton type="button" variant="destructive" onClick={() => onDrop(selected.id)}>요소 지우기</ProductButton>
        </div>
      </div>
  );
}
