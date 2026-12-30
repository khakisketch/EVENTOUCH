// 올린 파일의 한 쪽을 보고서 슬라이드 한 장으로 놓는다 (owner 2026-12-30). 맨 뒤에 바탕 그림, 그 위에 PPT에서 떼어 낸 글(slide-words.ts)이 글상자로 얹힌다.
// 보고서는 PPT와 글꼴이 달라 그대로 옮기면 줄이 달라진다. 보고서의 글꼴로 재어(ruler) 원래의 줄 수와 칸에 맞춘다. DOM은 쓰지 않는다.

import { CANVAS, CAPTION_MAX, FONT_SIZE, LEADING, newSlideId, type ElementStyle, type ReportElement, type ReportSlide, type SlideImageRef } from "./report-slides.cjs";
import { clamp, clampRect } from "./report-slide-model.cjs";
import type { NamedPicture } from "./screen-files";
import type { Look, PageWords } from "./slide-words";

export type Ruler = {
  /** 글이 차지하는 크기(px). 폭이 null이면 줄을 바꾸지 않는다. */
  measure: (text: string, style: ElementStyle, width: number | null) => { width: number; height: number };
  /** 줄 한가운데에서 글자가 서 있는 밑선까지(글자 크기의 몇 배). */
  drop: number;
};
/** 쪽의 px을 슬라이드의 px로 옮기는 배율과 자리. */
type Spot = { scale: number; x: number; y: number };
type Placed = { text: string; style: ElementStyle; x: number; y: number; w: number; h: number };

/** 재는 것과 그리는 것 사이의 반올림(px). 글상자를 고칠 때의 상자(slide-text-fit.cjs)와 같은 폭이 된다. */
const SLACK = 2;
/** 글꼴이 넓어 줄이 늘어날 때 글자를 줄이는 한계. */
const LEAST = 0.8;
/** 쪽 번호 자리에는 두 자리 숫자가 들어간다고 본다. */
const shown = (text: string): string => text.split("{{page}}").join("00");

const styleOf = (look: Look, size: number): ElementStyle => ({
  size, ...(look.weight === 400 ? {} : { weight: look.weight }), color: look.color, ...(look.italic ? { italic: true } : {}), ...(look.fill ? { fill: look.fill } : {}),
});

/** 맞을 때까지 한 단계씩 줄인 글자 크기(정수). */
function sizeFor(want: number, fits: (size: number) => boolean): number {
  let size = clamp(Math.round(want), FONT_SIZE.min, FONT_SIZE.max);
  while (size > FONT_SIZE.min && size > want * LEAST && !fits(size)) size -= 1;
  return size;
}

/** 한 줄에 크기나 색이 다른 글이 이어진 것: 조각마다 글상자가 되고, 보고서의 글꼴로 다시 붙여 놓는다. */
function placeLine(words: PageWords, spot: Spot, ruler: Ruler): Placed[] {
  const [left, room] = [spot.x + words.left * spot.scale, words.room * spot.scale];
  const base = spot.y + words.first * spot.scale;
  // 앞뒤의 빈칸까지 잰다.
  const widthOf = (text: string, style: ElementStyle) => (text ? ruler.measure(`|${shown(text)}|`, style, null).width - ruler.measure("||", style, null).width : 0);
  const sized = (ratio: number) => words.pieces.map(({ text, look }) => {
    const style = styleOf(look, clamp(Math.round(look.size * spot.scale * ratio), FONT_SIZE.min, FONT_SIZE.max));
    return { text, style, width: widthOf(text, style) };
  });
  const widest = Math.max(room, words.width * spot.scale) + 1;
  let pieces = sized(1);
  const lengthOf = () => pieces.reduce((sum, piece) => sum + piece.width, 0);
  if (lengthOf() > widest) pieces = sized(Math.max(LEAST, widest / lengthOf()));
  let at = words.align === "center" ? left + (room - lengthOf()) / 2 : words.align === "right" ? left + room - lengthOf() : left;
  return pieces.flatMap(({ text, style, width }) => {
    const own = text.trim();
    const x = at + widthOf(text.slice(0, text.length - text.trimStart().length), style);
    at += width;
    const size = style.size ?? FONT_SIZE.default;
    const h = size * LEADING.default;
    return own ? [{ text: own, style, x, y: base - ruler.drop * size - h / 2, w: ruler.measure(shown(own), style, null).width + SLACK, h }] : [];
  });
}

function placeText(words: PageWords, spot: Spot, ruler: Ruler): Placed[] {
  if (words.pieces.length > 1) return placeLine(words, spot, ruler);
  const [{ text, look }] = words.pieces;
  const [left, room] = [spot.x + words.left * spot.scale, words.room * spot.scale];
  const told = text.split("\n").length;
  // 칸의 폭에서 줄이 바뀌던 글은 그 폭을 지키고, 아닌 글은 글에 맞춘 상자가 된다.
  const wraps = words.lines > told;
  const rowsAt = (size: number) => (wraps ? Math.max(1, Math.round(ruler.measure(shown(text), { ...styleOf(look, size), leading: 1 }, room).height / size)) : told);
  const size = sizeFor(look.size * spot.scale, (at) => (wraps ? rowsAt(at) <= words.lines : ruler.measure(shown(text), styleOf(look, at), null).width <= Math.max(room, words.width * spot.scale) + 1));
  const rows = rowsAt(size);
  const step = words.lines > 1 ? ((words.last - words.first) * spot.scale) / (words.lines - 1) : size * LEADING.default;
  // 끝내 줄이 늘어난 글은 줄 간격을 좁혀 원래 높이에 넣는다.
  const leading = rows > 1 ? Math.round(clamp((step * Math.min(1, words.lines / rows)) / size, Math.max(LEADING.min, rows > words.lines ? 1.1 : 0), LEADING.max) * 100) / 100 : LEADING.default;
  const line = size * leading;
  const spare = Math.max(0, words.lines - rows) * step;
  const w = wraps ? room : ruler.measure(shown(text), styleOf(look, size), null).width + SLACK;
  return [{
    text, style: { ...styleOf(look, size), ...(words.align === "left" ? {} : { align: words.align }), ...(words.valign === "top" ? {} : { valign: words.valign }), ...(rows > 1 ? { leading } : {}) },
    x: words.align === "center" ? left + (room - w) / 2 : words.align === "right" ? left + room - w : left,
    y: spot.y + words.first * spot.scale - ruler.drop * size - line / 2 + (words.valign === "middle" ? spare / 2 : words.valign === "bottom" ? spare : 0),
    w, h: rows * line,
  }];
}

/** 서버는 이름의 길이를 length로 센다. 그림 글자(😀)는 둘로 세므로 반으로 잘리지 않게 줄인다. */
function short(name: string): string {
  let out = "";
  for (const letter of name) {
    if (out.length + letter.length > CAPTION_MAX) break;
    out += letter;
  }
  return out;
}

/** 쪽 하나를 슬라이드 하나로. 비율이 다른 쪽은 자르지 않고 가운데에 놓는다. */
export function slideOfPage(page: Pick<NamedPicture, "name" | "width" | "height" | "words">, ratio: string, picture: SlideImageRef, ruler: Ruler): ReportSlide {
  const canvas = CANVAS[ratio] ?? CANVAS["16:9"];
  const width = page.width ?? picture.width ?? canvas.width;
  const height = page.height ?? picture.height ?? canvas.height;
  const scale = Math.min(canvas.width / width, canvas.height / height);
  const spot = { scale, x: (canvas.width - width * scale) / 2, y: (canvas.height - height * scale) / 2 };
  // 비율이 거의 같으면 가장자리에 흰 선이 남지 않게 가득 채운다.
  const whole = Math.abs(width / height / (canvas.width / canvas.height) - 1) < (page.words?.length ? 0.003 : 0.03);
  const texts = (page.words ?? []).flatMap((words) => placeText(words, spot, ruler));
  return {
    id: newSlideId(), kind: "blank", background: "#FFFFFF",
    elements: [
      { id: "el-1", kind: "image", x: 0, y: 0, w: 100, h: 100, z: 0, fit: whole ? "cover" : "contain", imageRef: picture, label: short(page.name) },
      ...texts.map(({ text, style, x, y, w, h }, index): ReportElement => ({
        id: `el-${index + 2}`, kind: "text", z: index + 1, text, style,
        ...clampRect({ x: (x / canvas.width) * 100, y: (y / canvas.height) * 100, w: (w / canvas.width) * 100, h: (h / canvas.height) * 100 }),
      })),
    ],
  };
}

/** 이 쪽들에 맞는 문서 비율: 더 많은 쪽이 가까운 것. 반반이면 지금 비율(ratio)을 지킨다. */
export function ratioOf(pages: readonly Pick<NamedPicture, "width" | "height">[], ratio: string): string {
  const shapes = pages.flatMap(({ width, height }) => (width && height ? [width / height] : []));
  const narrow = shapes.filter((shape) => Math.abs(shape - 4 / 3) < Math.abs(shape - 16 / 9)).length;
  if (narrow * 2 === shapes.length) return ratio;
  return narrow * 2 > shapes.length ? "4:3" : "16:9";
}
