// PPT·PDF의 한 쪽을 그림 한 장으로 바꾼다 (owner 2026-12-29: 가지고 있는 PPT를 그대로 올리기).
// 파일은 이 브라우저 안에서만 읽고 어디로도 보내지 않는다. 읽는 도구(pptx-renderer · pdf.js)는 그런 파일을 골랐을 때만 내려받는다.
// 제품의 보안 규칙을 넓히지 않는다: 일꾼(Worker)을 띄우지 않고, blob 주소를 fetch로 읽지 않는다(connect-src 'self').

import type { SlideNode } from "@aiden0z/pptx-renderer";

/** 한 쪽. title = 그 쪽의 제목(PPT의 제목 칸), 없으면 빈 글자. rough = 차트가 있다: PPT의 차트는 PowerPoint와 다르게 그려진다(축 이름·범례 색). */
export type SlidePage = { file: File; title: string; rough: boolean };
export type SlidesRead = { pages: SlidePage[]; /** 파일에 들어 있는 쪽수. */ total: number };
type Reading = { room: number; signal?: AbortSignal; onPage?: (done: number, total: number) => void };

// TV 한 화면(1920 x 1080)에 맞춘다.
const BOX = { width: 1920, height: 1080 };
const PDF_ADVICE = "PowerPoint에서 PDF로 저장한 뒤 그 파일을 골라 주세요.";

const stem = (name: string): string => name.replace(/\.[a-z0-9]+$/i, "");
const pause = (): Promise<void> => new Promise((resolve) => { window.setTimeout(resolve); });

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; scale: number } {
  const scale = Math.min(BOX.width / width, BOX.height / height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  return { canvas, scale };
}

/** WEBP를 만들지 못하는 브라우저에서는 PNG로 준다(올릴 때 한도에 맞춰 줄인다). */
async function pictureOf(canvas: HTMLCanvasElement, name: string): Promise<File> {
  for (const type of ["image/webp", "image/png"]) {
    const blob = await new Promise<Blob | null>((done) => { canvas.toBlob(done, type, 0.92); });
    if (blob && blob.type === type) return new File([blob], `${name}.${type.slice(6)}`, { type });
  }
  throw new Error("canvas");
}

// ---- PPT ---------------------------------------------------------------------

function titleOf(nodes: readonly SlideNode[]): string {
  for (const node of nodes) {
    if (!["title", "ctrTitle"].includes(node.placeholder?.type ?? "") || !("textBody" in node)) continue;
    const words = (node.textBody?.paragraphs ?? []).map((line) => line.runs.map((run) => run.text).join("")).join(" ").replace(/\s+/g, " ").trim();
    if (words) return words;
  }
  return "";
}

/** 축 이름이 여러 단계 꼴로 적힌 차트: 읽는 도구가 이 꼴을 몰라 이름을 비운다. 맨 안쪽 단계가 실제 이름이다. */
const plainNames = (xml: string): string => xml.replace(/<c:multiLvlStrRef>([\s\S]*?)<\/c:multiLvlStrRef>/g, (whole, inside: string) => {
  const names = /<c:lvl>([\s\S]*?)<\/c:lvl>/.exec(inside)?.[1];
  return names ? `<c:strRef><c:f/><c:strCache>${/<c:ptCount[^>]*>/.exec(inside)?.[0] ?? ""}${names}</c:strCache></c:strRef>` : whole;
});

type Labelled = { label?: Record<string, unknown> };
type ChartOption = { animation?: boolean; series?: Array<Labelled & { type?: string; radius?: unknown; data?: Array<Labelled & { itemStyle?: { color?: unknown } }> }> };

let ready = false;
/** 앱의 다른 곳에서는 이 차트 도구를 쓰지 않는다. */
async function chartTool() {
  const charts = await import("echarts/core");
  if (!ready) charts.registerPreprocessor((raw) => {
    const option = raw as ChartOption;
    // 차트는 움직이며 나타난다. 찍을 것이므로 처음부터 다 그려지게 한다.
    option.animation = false;
    // 도넛 차트의 숫자는 PowerPoint에서 언제나 고리 위에 있다. 밖에 두면 칸 밖으로 나가 잘린다.
    const rings = Array.isArray(option.series) ? option.series.filter((series) => series.type === "pie" && Array.isArray(series.radius)) : [];
    for (const at of rings.flatMap((ring) => [ring, ...(ring.data ?? [])])) if (at.label) at.label = { ...at.label, position: "inside" };
  });
  ready = true;
  return charts;
}

/** 원형 차트의 범례 색을 조각 색과 맞춘다: 읽는 도구는 조각마다 따로 정한 색을 범례에 옮기지 않는다. */
function matchLegends(page: HTMLElement, chartOf: (dom: HTMLElement) => { getOption: () => unknown } | undefined): void {
  for (const legend of page.querySelectorAll(".pptx-chart-custom-legend")) {
    const dom = legend.parentElement?.querySelector<HTMLElement>("[_echarts_instance_]");
    const option = (dom ? chartOf(dom)?.getOption() : undefined) as ChartOption | undefined;
    if (option?.series?.[0]?.type !== "pie") continue;
    option.series[0].data?.forEach((slice, index) => {
      const color = slice?.itemStyle?.color;
      if (typeof color === "string") legend.children[index]?.querySelector("svg > *")?.setAttribute("fill", color);
    });
  }
}

/** 그림 주소(blob:)를 그림 자체(data:)로 바꾼다. SVG 그림 안에서는 바깥 주소를 읽을 수 없다. */
async function inlined(url: string): Promise<string> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const [width, height] = [image.naturalWidth || BOX.width, image.naturalHeight || BOX.height];
  const shrink = Math.min(1, 2400 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * shrink));
  canvas.height = Math.max(1, Math.round(height * shrink));
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/webp", 0.95);
}

/** 그려 놓은 쪽을 그대로 찍는다: 모양을 SVG 한 장에 담아 큰 크기로 다시 그린다. */
async function photograph(slide: HTMLElement, width: number, height: number, name: string): Promise<File> {
  const copy = slide.cloneNode(true) as HTMLElement;
  // 차트는 canvas에 그려진다. 복사본에는 그림이 따라오지 않는다.
  const drawn = slide.querySelectorAll("canvas");
  copy.querySelectorAll("canvas").forEach((blank, index) => {
    const image = document.createElement("img");
    image.src = drawn[index].toDataURL();
    image.style.cssText = blank.style.cssText;
    blank.replaceWith(image);
  });
  let markup = new XMLSerializer().serializeToString(copy);
  for (const url of new Set(markup.match(/blob:[^"')\s&<]+/g) ?? [])) {
    // 읽지 못한 그림 하나 때문에 그 쪽을 버리지 않는다.
    const data = await inlined(url).catch(() => "data:,");
    markup = markup.split(url).join(data);
  }
  const { canvas } = canvasOf(width, height);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${width} ${height}"><foreignObject width="${width}" height="${height}">${markup}</foreignObject></svg>`)}`;
  await image.decode();
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  return pictureOf(canvas, name);
}

async function readPptx(file: File, { room, signal, onPage }: Reading): Promise<SlidesRead> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  // 옛 .ppt와 암호가 걸린 PPTX는 같은 겉모양(OLE)이다.
  if (head[0] === 0xd0 && head[1] === 0xcf) throw new Error(`${file.name} 파일은 옛 PPT 형식이거나 암호가 걸려 있습니다. ${PDF_ADVICE}`);
  const [{ PptxViewer, buildPresentation, parseZip, RECOMMENDED_ZIP_LIMITS }, charts] = await Promise.all([import("@aiden0z/pptx-renderer"), chartTool()]);
  // 화면 밖에서 그린다. 콘솔의 글꼴·줄바꿈 규칙이 섞이지 않게 따로 떼어 놓는다.
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  host.style.cssText = "all: initial; position: fixed; left: -30000px; top: 0; display: block; pointer-events: none;";
  document.body.append(host);
  const stage = document.createElement("div");
  host.attachShadow({ mode: "open" }).append(stage);
  const viewer = new PptxViewer(stage, { fitMode: "none", pdfjs: false });
  try {
    const parts = await parseZip(await file.arrayBuffer(), RECOMMENDED_ZIP_LIMITS);
    for (const [name, xml] of parts.charts) parts.charts.set(name, plainNames(xml));
    viewer.load(buildPresentation(parts));
    const [width, height] = [viewer.slideWidth, viewer.slideHeight];
    // PowerPoint에서 숨긴 쪽은 발표할 때도 나오지 않는다.
    const slides = (viewer.presentationData?.slides ?? []).map((slide, index) => ({ index, title: titleOf(slide.nodes ?? []), hidden: slide.hidden === true })).filter((slide) => !slide.hidden);
    const pages: SlidePage[] = [];
    for (const [at, slide] of slides.slice(0, room).entries()) {
      signal?.throwIfAborted();
      onPage?.(at, Math.min(slides.length, room));
      const page = document.createElement("div");
      page.style.cssText = `width: ${width}px; height: ${height}px;`;
      stage.append(page);
      const handle = viewer.renderSlideToContainer(slide.index, page, 1);
      try {
        await handle?.ready;
        await pause();
        matchLegends(page, charts.getInstanceByDom);
        pages.push({ file: await photograph(page, width, height, `${stem(file.name)} ${at + 1}`), title: slide.title, rough: page.querySelector("canvas") !== null });
      } finally { handle?.dispose(); page.remove(); }
    }
    return { pages, total: slides.length };
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(`${file.name} 파일을 읽지 못했습니다. ${PDF_ADVICE}`);
  } finally { viewer.destroy(); host.remove(); }
}

// ---- PDF ---------------------------------------------------------------------

async function readPdf(file: File, { room, signal, onPage }: Reading): Promise<SlidesRead> {
  const [pdf, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs")]);
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
  const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: "/pdf-cmaps/", cMapPacked: true, useWasm: false, verbosity: 0 });
  try {
    const book = await task.promise;
    const pages: SlidePage[] = [];
    for (let at = 0; at < Math.min(book.numPages, room); at += 1) {
      signal?.throwIfAborted();
      onPage?.(at, Math.min(book.numPages, room));
      const page = await book.getPage(at + 1);
      const natural = page.getViewport({ scale: 1 });
      const { canvas, scale } = canvasOf(natural.width, natural.height);
      await page.render({ canvas, viewport: page.getViewport({ scale }), background: "#ffffff" }).promise;
      pages.push({ file: await pictureOf(canvas, `${stem(file.name)} ${at + 1}`), title: "", rough: false });
      page.cleanup();
      await pause();
    }
    return { pages, total: book.numPages };
  } catch (error) {
    if (signal?.aborted) throw error;
    const locked = error instanceof Error && error.name === "PasswordException";
    throw new Error(locked ? `${file.name} 파일에 암호가 걸려 있습니다. 암호를 푼 뒤 골라 주세요.` : `${file.name} 파일을 읽지 못했습니다. PDF로 다시 저장한 뒤 골라 주세요.`);
  } finally { await task.destroy().catch(() => undefined); }
}

/** 한 쪽이 그림 한 장이 된다. room보다 많으면 앞에서부터 읽는다. */
export function readSlides(file: File, reading: Reading): Promise<SlidesRead> {
  return /\.pdf$/i.test(file.name) || file.type === "application/pdf" ? readPdf(file, reading) : readPptx(file, reading);
}
