import { ASSET_URLS, CANVAS, FONT_SIZE, type ReportElement, type ReportSlide } from "./report-slides.cjs";
import { photoFocusStyle } from "./photo-focus";
import { ordered, saysNothing } from "./report-slide-model.cjs";
import { ROUND_CORNER, SHAPE_PATHS } from "./slide-shapes.cjs";

// 2026-12-21 owner: 사진 보고서 「파일로 저장」 — 사진까지 담은 HTML 한 파일.
// 편집기·미리보기와 같은 좌표(퍼센트)로 그린 정적 문서이며, 사진은 data URL로 안에 담는다.
// 스크립트는 화면 폭에 맞춰 줄이는 일과 ←/→ 이동만 한다(글 입력을 받지 않는다).
// 글상자는 글에 딱 맞는 크기라 글꼴이 바뀌면 끝 낱말이 잘린다. 쓰는 글자만큼의 글꼴도 안에 담는다(fontRules).

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function safeColor(value: string | undefined, fallback: string): string {
  return typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value) ? value : fallback;
}

function elementCss(element: ReportElement): string {
  const style = element.style ?? {};
  const css = [`left:${element.x}%`, `top:${element.y}%`, `width:${element.w}%`, `height:${element.h}%`, `z-index:${element.z + 1}`];
  if (element.kind === "text") {
    css.push(`font-size:${Number(style.size ?? FONT_SIZE.default)}px`, `font-weight:${Number(style.weight ?? 400)}`, `color:${safeColor(style.color, "#262626")}`,
      `text-align:${style.align ?? "left"}`, `padding:${Number(style.pad ?? 0)}px`);
    if (style.italic) css.push("font-style:italic");
    if (style.leading) css.push(`line-height:${Number(style.leading)}`);
  }
  // 별·화살표 같은 도형은 색과 테두리를 shapeSvg가 그린다.
  if (element.kind === "shape" && SHAPE_PATHS[element.shape ?? "rect"]) return [...css, "overflow:visible"].join(";");
  if (style.fill && style.fill !== "none") css.push(`background:${safeColor(style.fill, "transparent")}`);
  if (style.line && style.line !== "none" && (style.lineWidth ?? 1) > 0) css.push(`border:${Number(style.lineWidth ?? 1)}px solid ${safeColor(style.line, "#BFBFBF")}`);
  if (element.kind === "shape" && element.shape === "ellipse") css.push("border-radius:50%");
  if (element.kind === "shape" && element.shape === "round") css.push(`border-radius:${ROUND_CORNER}px`);
  return css.join(";");
}

// 편집기(ReportSlide의 ShapeBody)와 같은 선.
function shapeSvg(element: ReportElement): string {
  const path = SHAPE_PATHS[element.shape ?? "rect"];
  if (!path) return "";
  const { fill, line, lineWidth = 1 } = element.style ?? {};
  const edge = Boolean(line && line !== "none" && lineWidth > 0);
  return `<svg class="s" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${path}" fill="${fill && fill !== "none" ? safeColor(fill, "none") : "none"}" stroke="${edge ? safeColor(line, "#BFBFBF") : "none"}" stroke-width="${edge ? Number(lineWidth) : 0}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}

function elementHtml(element: ReportElement, pageNumber: number, images: Record<string, string>): string {
  const valign = element.kind === "text" ? (element.style?.valign ?? "top") : "";
  if (element.kind === "text") {
    const text = (element.text ?? "").split("{{page}}").join(String(pageNumber));
    if (saysNothing(text) && !element.style?.fill && !element.style?.line) return "";
    return `<div class="el" data-valign="${valign}" style="${elementCss(element)}"><div class="t">${escapeHtml(text)}</div></div>`;
  }
  if (element.kind === "image") {
    const src = element.asset ? images[`asset:${element.asset}`] ?? ASSET_URLS[element.asset] : element.imageRef ? images[element.imageRef.fileId] : "";
    if (!src) return "";
    const alt = element.alt || element.label || element.imageRef?.name || (element.asset ? "MAI Partners" : "슬라이드 이미지");
    const { objectPosition, transform, transformOrigin } = photoFocusStyle(element);
    const spot = [objectPosition ? `object-position:${objectPosition}` : "", transform ? `transform:${transform};transform-origin:${transformOrigin}` : ""].filter(Boolean).join(";");
    return `<div class="el" style="${elementCss(element)}"><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" data-fit="${element.fit ?? "cover"}"${spot ? ` style="${spot}"` : ""}></div>`;
  }
  return `<div class="el" style="${elementCss(element)}">${shapeSvg(element)}</div>`;
}

export function buildReportHtml({ title, ratio, slides, images, fonts }: { title: string; ratio: string; slides: ReportSlide[]; images: Record<string, string>; /** fontRules가 준 글꼴. */ fonts: string }): string {
  const canvas = CANVAS[ratio] ?? CANVAS["16:9"];
  const sections = slides.map((slide, index) => {
    const body = ordered(slide).map((element) => elementHtml(element, index + 1, images)).join("");
    return `<section class="sheet" aria-label="${index + 1}쪽"><div class="frame"><div class="canvas"><div class="slide" style="background:${safeColor(slide.background, "#FFFFFF")}">${body}</div></div></div></section>`;
  }).join("\n");
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${fonts}
*{box-sizing:border-box}body{margin:0;background:#f0f0f0;font-family:"Pretendard Variable","Pretendard","Noto Sans KR","Malgun Gothic",sans-serif;font-feature-settings:"ss01","cv05";color:#262626}
h1{margin:0;padding:16px 24px;font-size:18px;background:#fff;border-bottom:1px solid #d9d9d9;word-break:keep-all}
main{display:grid;gap:24px;padding:24px;justify-items:center}
.sheet{width:min(100%,1100px);background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.18)}.sheet:focus-visible{outline:3px solid #1F5FA8;outline-offset:3px}
.frame{--s:1;position:relative;width:100%;height:calc(${canvas.height}px*var(--s));overflow:hidden}
.canvas{position:absolute;left:0;top:0;width:${canvas.width}px;height:${canvas.height}px;transform:scale(var(--s));transform-origin:top left}
.slide{position:relative;width:100%;height:100%;font-size:15px;line-height:1.45;letter-spacing:-.096px;word-break:keep-all;overflow-wrap:anywhere;overflow:hidden}
.el{position:absolute;display:flex;flex-direction:column;overflow:hidden}
.t{width:100%;white-space:pre-wrap;overflow:hidden}
.el[data-valign=middle] .t{margin-block:auto}.el[data-valign=bottom] .t{margin-top:auto}
.s{display:block;width:100%;height:100%;overflow:visible}
.el img{display:block;width:100%;height:100%}.el img[data-fit=cover]{object-fit:cover}.el img[data-fit=contain]{object-fit:contain}
@media print{body{background:#fff}h1{display:none}main{padding:0;gap:0}.sheet{width:100%;box-shadow:none;break-after:page}.slide{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<h1>${escapeHtml(title)}</h1>
<main aria-label="슬라이드">
${sections}
</main>
<script>
(function(){var frames=[].slice.call(document.querySelectorAll('.frame'));
function fit(){frames.forEach(function(f){f.style.setProperty('--s',f.clientWidth/${canvas.width});});}
fit();addEventListener('resize',fit);
var sheets=[].slice.call(document.querySelectorAll('.sheet'));sheets.forEach(function(s){s.tabIndex=0;});
var at=0;function go(n){at=Math.max(0,Math.min(sheets.length-1,n));sheets[at].scrollIntoView({block:'center'});sheets[at].focus({preventScroll:true});}
addEventListener('keydown',function(e){if(e.key==='ArrowRight'||e.key==='PageDown'){e.preventDefault();go(at+1);}else if(e.key==='ArrowLeft'||e.key==='PageUp'){e.preventDefault();go(at-1);}});
})();
</script>
</body></html>`;
}

/** 이 글을 그리는 데 쓰는 글꼴 조각들. 이 화면이 쓰는 @font-face에서 주소만 내용으로 바꾼다. */
export async function fontRules(text: string): Promise<string> {
  const letters = [...new Set(text)].map((letter) => letter.codePointAt(0) ?? 0);
  const draws = (rule: CSSFontFaceRule) => rule.style.getPropertyValue("unicode-range").split(",").some((range) => {
    const [from, to = from] = range.trim().slice(2).split("-").map((code) => parseInt(code, 16));
    return letters.some((letter) => letter >= from && letter <= to);
  });
  const sheets = [...document.styleSheets].filter((sheet) => sheet.href?.startsWith(window.location.origin));
  const faces = sheets.flatMap((sheet) => [...sheet.cssRules].flatMap((rule) => (rule instanceof CSSFontFaceRule && draws(rule) ? [{ rule, sheet: sheet.href! }] : [])));
  return (await Promise.all(faces.map(async ({ rule, sheet }) => {
    const address = /url\("([^"]+)"\)/.exec(rule.style.getPropertyValue("src"))?.[1] ?? "";
    const response = await fetch(new URL(address, sheet));
    if (!response.ok) throw new Error("font");
    return rule.cssText.replace(address, await blobToDataUrl(await response.blob()));
  }))).join("\n");
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
