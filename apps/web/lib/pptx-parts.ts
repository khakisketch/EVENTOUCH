// PPTX를 그리기 전에 손본다: 그림에 쓰지 않는 것을 빼고, 읽는 도구(pptx-renderer)가 모르는 꼴을 아는 꼴로 바꾼다.

import type { PptxFiles } from "@aiden0z/pptx-renderer";
import { zipWithout } from "./zip-entries";

// 동영상·소리, 그리고 차트·표에 딸린 엑셀 파일. 동영상의 첫 장면과 엑셀 표의 모양은 그림으로 따로 들어 있다.
const UNUSED = /^ppt\/(?:embeddings\/|media\/[^/]+\.(?:mp4|m4v|mov|qt|avi|wmv|asf|mpe?g|webm|mkv|3gp|mp3|m4a|wav|wma|aac|aiff?|au|ogg|midi?)$)/i;
/** 홍보 영상이 든 수백 MB 파일도 읽을 수 있게 한다. */
export const lightDeck = (file: Blob): Promise<Blob> => zipWithout(file, (path) => UNUSED.test(path));

/** 축 이름이 여러 단계 꼴로 적힌 차트: 읽는 도구가 이 꼴을 몰라 이름을 비운다. 맨 안쪽 단계가 실제 이름이다. */
const plainNames = (xml: string): string => xml.replace(/<c:multiLvlStrRef>([\s\S]*?)<\/c:multiLvlStrRef>/g, (whole, inside: string) => {
  const names = /<c:lvl>([\s\S]*?)<\/c:lvl>/.exec(inside)?.[1];
  return names ? `<c:strRef><c:f/><c:strCache>${/<c:ptCount[^>]*>/.exec(inside)?.[0] ?? ""}${names}</c:strCache></c:strRef>` : whole;
});
/** 차트의 글자: 읽는 도구는 pt로 적힌 크기를 px로 써서 4분의 3 크기로 그린다. 그만큼 크게 적어 둔다. 크기를 적지 않은 차트는 10pt다. */
const chartText = (xml: string): string => xml
  .replace(/<\/c:chart>(?![\s\S]*<c:txPr>)/, '$&<c:txPr><a:bodyPr/><a:p><a:pPr><a:defRPr sz="1000"/></a:pPr></a:p></c:txPr>')
  .replace(/\bsz="(\d+)"/g, (_, size: string) => `sz="${Math.round(Number(size) * 4 / 3)}"`);

const MOVIE = /<a:(?:videoFile|quickTimeFile)\b/;
/** 그림 칸을 재생 칸으로 만드는 표시. 떼면 동영상은 첫 장면이, 소리는 아이콘이 여느 그림처럼 그려진다. */
const PLAYS = /<a:(videoFile|quickTimeFile|audioFile|wavAudioFile)\b(?:[^>]*\/>|[\s\S]*?<\/a:\1>)/g;

/** 「그림으로 채운 도형」에서는 읽는 도구가 투명도와 벡터 원본을 무시한다(그림 칸에서는 지킨다). 캔바는 사진을 모두 이렇게 넣고, PowerPoint에서도 사진을 흐리게 깔 때 이렇게 한다. 채운 그림을 같은 자리의 그림 칸으로 떼어 그 도형 바로 밑에 깐다. */
const pictureFills = (xml: string): string => xml.replace(/<p:sp(?:\s[^>]*)?>[\s\S]*?<\/p:sp>/g, (shape) => {
  const [, about, place, fill] = /(<p:cNvPr\b[\s\S]*?)<p:cNvSpPr[\s\S]*?<p:spPr[^>]*>((?:(?!<\/p:spPr>)[\s\S])*?)<a:blipFill[^>]*>([\s\S]*?)<\/a:blipFill>/.exec(shape) ?? [];
  if (!place?.includes("<a:xfrm") || !/<a:alphaModFix|:svgBlip/.test(fill)) return shape;
  return `<p:pic><p:nvPicPr>${about}<p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill>${fill}</p:blipFill><p:spPr>${place}</p:spPr></p:pic>${shape.replace(/<a:blipFill[^>]*>[\s\S]*?<\/a:blipFill>/, "<a:noFill/>")}`;
});

/** 브라우저가 모르는 그림. 앞의 넷은 PNG로 바꿀 수 있고, 나머지는 비워 두고 알린다. */
const UNSEEN = "emf|wmf|emz|wmz|tiff?|pict|pct|eps|pdf";
const UNSEEN_FILE = new RegExp(`\\.(?:${UNSEEN})$`, "i");
const UNSEEN_LINK = new RegExp(`(Target="[^"]*\\.(?:${UNSEEN}))"`, "gi");
/** 아무것도 없는 1x1 PNG. */
const BLANK = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII="), (letter) => letter.charCodeAt(0));
type ToPng = (metafile: Uint8Array) => Promise<Uint8Array | null>;
/** 모르는 그림을 PNG로 바꿔 두고(lib/metafile.ts), 바꾸지 못한 것의 이름을 돌려준다. */
async function drawUnseen(parts: PptxFiles, toPng: ToPng, signal?: AbortSignal): Promise<string[]> {
  const lost: string[] = [];
  for (const [name, bytes] of [...parts.media].filter(([path]) => UNSEEN_FILE.test(path))) {
    const png = await toPng(bytes).catch(() => null);
    signal?.throwIfAborted();
    if (!png) lost.push(`${name.split("/").pop()}.png`);
    parts.media.set(`${name}.png`, png ?? BLANK);
    parts.media.delete(name);
  }
  for (const rels of [parts.slideRels, parts.slideLayoutRels, parts.slideMasterRels, parts.chartRels]) {
    for (const [path, xml] of rels ?? []) rels?.set(path, xml.replace(UNSEEN_LINK, '$1.png"'));
  }
  return lost;
}

// 읽는 도구가 PowerPoint와 다르게 그리는 것: 여러 단으로 나눈 글, 위아래로 둥글린 것 말고 다르게 휜 글자.
const UNLIKE = /\bnumCol="(?:[2-9]|1\d)"|<a:prstTxWarp prst="(?!text(?:NoShape|Plain|ArchUp|ArchDown)")/;

const relsOf = (path: string): string => path.replace(/([^/]+)$/, "_rels/$1.rels");
/** 배경이 다르게 그려지는 쪽: 테마에 든 그림 배경은 색만 칠해지고, 두 색으로 물들인 배경 사진은 본래 색으로 나온다. */
function oddBackgrounds(parts: PptxFiles): (slidePath: string) => boolean {
  const pictured = [...parts.themes.values()].flatMap((theme) => {
    const fills = /<a:bgFillStyleLst>([\s\S]*?)<\/a:bgFillStyleLst>/.exec(theme)?.[1] ?? "";
    return [...fills.matchAll(/<a:(solidFill|gradFill|pattFill|blipFill)\b[\s\S]*?<\/a:\1>/g)].flatMap(([, kind], index) => (kind === "blipFill" ? [`idx="${1001 + index}"`] : []));
  });
  const backOf = (xml?: string): string | undefined => /<p:bg>[\s\S]*?<\/p:bg>/.exec(xml ?? "")?.[0];
  const under = (rels: ReadonlyMap<string, string>, path: string, kind: string): string => `ppt/${new RegExp(`Target="[^"]*?(${kind}/[^"]+)"`).exec(rels.get(relsOf(path)) ?? "")?.[1]}`;
  return (path) => {
    const layout = under(parts.slideRels, path, "slideLayouts");
    const back = backOf(parts.slides.get(path)) ?? backOf(parts.slideLayouts.get(layout)) ?? backOf(parts.slideMasters.get(under(parts.slideLayoutRels, layout, "slideMasters"))) ?? "";
    return back.includes("<a:duotone") || pictured.some((index) => back.includes(index));
  };
}

export type SlideFacts = { /** 동영상이 있다. */ movie: boolean; /** PowerPoint와 다르게 그려지는 것이 있다. */ rough: boolean };

/** 그릴 수 있게 손보고, 쪽마다 알려 줄 것을 답하는 함수를 돌려준다(쪽 = ppt/slides/slide1.xml). */
export async function readyParts(parts: PptxFiles, toPng: ToPng, signal?: AbortSignal): Promise<(slidePath: string) => SlideFacts> {
  for (const [name, xml] of parts.charts) parts.charts.set(name, chartText(plainNames(xml)));
  const lost = await drawUnseen(parts, toPng, signal);
  const misses = (rels?: string): boolean => lost.some((name) => rels?.includes(`/${name}"`));
  const everywhere = [...parts.slideLayoutRels.values(), ...parts.slideMasterRels.values()].some(misses);
  const oddBack = oddBackgrounds(parts);
  const facts = new Map<string, SlideFacts>();
  for (const [path, xml] of parts.slides) {
    facts.set(path, { movie: MOVIE.test(xml), rough: UNLIKE.test(xml) || everywhere || misses(parts.slideRels.get(relsOf(path))) || oddBack(path) });
    parts.slides.set(path, xml.replace(PLAYS, ""));
  }
  for (const layer of [parts.slides, parts.slideLayouts, parts.slideMasters]) for (const [path, xml] of layer) layer.set(path, pictureFills(xml));
  return (path) => facts.get(path) ?? { movie: false, rough: false };
}
