// EMF·WMF: 엑셀에서 붙인 표, 회사 로고, 옛 클립아트에 많은 윈도우 그림. 브라우저는 이 꼴을 몰라서 PNG로 그려 준다.
// 그리는 도구(emf-converter)는 그런 그림이 든 PPT를 골랐을 때만 내려받는다.

import type { MetafileInfo } from "emf-converter";

const LONGEST = 2400;
type Part = { x: number; y: number; w: number; h: number };
const WHOLE: Part = { x: 0, y: 0, w: 1, h: 1 };

/** 도구는 실제로 그려진 자리(bounds)를 내놓고, PowerPoint는 파일에 적어 둔 자리(frame)를 상자에 맞춘다. 그려진 그림에서 적어 둔 자리가 어디인지 비율로 답한다. */
export function framePart({ format, bounds, frame, dpi }: Pick<MetafileInfo, "format" | "bounds" | "frame" | "dpi">): Part {
  if (format === "wmf" || !frame) return WHOLE;
  const [width, height] = [bounds.right - bounds.left + 1, bounds.bottom - bounds.top + 1];
  // frame은 0.01mm로 적혀 있다.
  const [left, top, right, bottom] = [frame.left * dpi.x, frame.top * dpi.y, frame.right * dpi.x, frame.bottom * dpi.y].map((at) => at / 2540);
  const part = { x: (left - bounds.left) / width, y: (top - bounds.top) / height, w: (right - left) / width, h: (bottom - top) / height };
  // 두 자리가 크게 어긋나면 적어 둔 값이 잘못된 것이다. 그려진 그대로 쓴다.
  return part.w > 0.25 && part.w < 4 && part.h > 0.25 && part.h < 4 && Math.abs(part.x) < 2 && Math.abs(part.y) < 2 ? part : WHOLE;
}

/** 그리지 못하면 null. */
export async function metafilePng(bytes: Uint8Array, signal?: AbortSignal): Promise<Uint8Array | null> {
  const { convertMetafileToImageData, getMetafileInfo } = await import("emf-converter");
  const info = await getMetafileInfo(bytes);
  if (!info) return null;
  const part = framePart(info);
  // 이 도구의 벡터(SVG) 출력은 표의 줄을 엉뚱한 자리에 긋는다. 크게 그린 점 그림은 PowerPoint와 같다.
  const image = await convertMetafileToImageData(bytes, {
    dpiScale: 4, maxWidth: Math.round(LONGEST / Math.max(1, part.w)), maxHeight: Math.round(LONGEST / Math.max(1, part.h)),
    gdiAntialias: true, ansiCodePage: 949, oemCodePage: 949, timeoutMs: 8000, signal,
  });
  if (!image) return null;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * part.w));
  canvas.height = Math.max(1, Math.round(image.height * part.h));
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), -Math.round(image.width * part.x), -Math.round(image.height * part.y));
  const png = await new Promise<Blob | null>((done) => { canvas.toBlob(done, "image/png"); });
  return png && new Uint8Array(await png.arrayBuffer());
}
