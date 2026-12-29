// 직접 꾸민 화면으로 만들 파일을 한꺼번에 읽는다: 그림, 그림이 든 ZIP, PPT·PDF(lib/slide-files.ts).
// 캔바·미리캔버스는 여러 쪽을 그림으로 내려받으면 ZIP 하나로 주므로, 풀지 않고 그대로 고를 수 있게 한다.
// 압축은 브라우저가 가진 DecompressionStream으로 푼다. 그림이 아닌 파일은 건너뛴다.

export type NamedPicture = { name: string; file: File; /** PPT의 차트가 있어 PowerPoint와 조금 다르다. */ rough?: boolean };
export type PicturesRead = {
  pictures: NamedPicture[];
  /** 그림이 아니어서 뺀 파일. */ skipped: string[];
  /** 읽지 못한 까닭과 할 일. */ problems: string[];
  /** 더 넣을 수 없어 뺀 장 수. */ over: number;
  /** PPT에서 온 것이 있다. */ fromPpt: boolean;
};

const TYPE_OF: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
/** 고를 수 있는 파일. */
export const SCREEN_FILES = ".pptx,.ppt,.pdf,.png,.jpg,.jpeg,.webp,.zip,image/png,image/jpeg,image/webp,application/pdf";
const SLIDES = new Set(["pptx", "ppt", "ppsx", "potx", "pdf"]);
/** 우리가 읽지 못하는 발표 파일: PDF로 저장하면 된다. */
const OTHER_SLIDES = new Set(["key", "odp", "hwp", "hwpx", "show", "doc", "docx"]);
const ONE_MAX = 60_000_000;
const ALL_MAX = 400_000_000;

const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? "";
const extensionOf = (name: string): string => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "").toLowerCase();
const stem = (name: string): string => baseName(name).replace(/\.[a-z0-9]+$/i, "").replace(/\s+/g, " ").trim();
const inOrder = new Intl.Collator("ko", { numeric: true, sensitivity: "base" });

export const isZip = (file: File): boolean => extensionOf(file.name) === "zip" || /zip/i.test(file.type);

function entryName(bytes: Uint8Array, utf8: boolean): string {
  if (utf8) return new TextDecoder().decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("euc-kr").decode(bytes); }
}

/** 적힌 크기보다 크게 풀리는 파일은 멈춘다. */
async function unpack(packed: Blob, size: number): Promise<Blob> {
  const reader = packed.stream().pipeThrough(new DecompressionStream("deflate-raw") as unknown as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > size) { await reader.cancel(); throw new Error("size"); }
    parts.push(value);
  }
  return new Blob(parts);
}

const UNREADABLE = "ZIP 파일을 읽지 못했습니다. 압축을 푼 뒤 그림을 골라 주세요.";

/** ZIP 안의 그림들. 파일 이름에 적힌 차례(1, 2, … 10)로 준다. */
export async function picturesInZip(zip: File): Promise<{ pictures: NamedPicture[]; skipped: string[] }> {
  const tailAt = Math.max(0, zip.size - 65557);
  const tail = new DataView(await zip.slice(tailAt).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error(UNREADABLE);
  const [count, listSize, listAt] = [tail.getUint16(end + 10, true), tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)];
  if (listAt + listSize > zip.size) throw new Error(UNREADABLE);
  const list = new DataView(await zip.slice(listAt, listAt + listSize).arrayBuffer());
  const pictures: NamedPicture[] = [];
  const skipped: string[] = [];
  let total = 0;
  for (let at = 0, seen = 0; seen < count && at + 46 <= list.byteLength; seen += 1) {
    if (list.getUint32(at, true) !== 0x02014b50) throw new Error(UNREADABLE);
    const [flags, method, packedSize, size, nameSize, extraSize, noteSize, headAt] = [
      list.getUint16(at + 8, true), list.getUint16(at + 10, true), list.getUint32(at + 20, true), list.getUint32(at + 24, true),
      list.getUint16(at + 28, true), list.getUint16(at + 30, true), list.getUint16(at + 32, true), list.getUint32(at + 42, true),
    ];
    const path = entryName(new Uint8Array(list.buffer, list.byteOffset + at + 46, nameSize), (flags & 0x800) !== 0);
    at += 46 + nameSize + extraSize + noteSize;
    const name = baseName(path);
    const type = TYPE_OF[extensionOf(name)];
    // 폴더, 맥이 함께 넣는 숨은 파일, 그림이 아닌 파일.
    if (!name || name.startsWith(".") || path.startsWith("__MACOSX/") || !type) continue;
    total += size;
    if ((flags & 1) !== 0 || size > ONE_MAX || total > ALL_MAX || (method !== 0 && method !== 8)) { skipped.push(name); continue; }
    try {
      const head = new DataView(await zip.slice(headAt, headAt + 30).arrayBuffer());
      if (head.getUint32(0, true) !== 0x04034b50) throw new Error("head");
      const from = headAt + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      const packed = zip.slice(from, from + packedSize);
      const body = method === 0 ? packed : await unpack(packed, size);
      if (body.size !== size) throw new Error("size");
      pictures.push({ name, file: new File([body], name, { type }) });
    } catch { skipped.push(name); }
  }
  pictures.sort((a, b) => inOrder.compare(a.name, b.name));
  return { pictures, skipped };
}

const clip = (name: string): string => Array.from(name.trim()).slice(0, 60).join("");
/** 목록에 적을 이름: 「1.png」처럼 숫자만 있는 이름은 ZIP 이름이나 「그림」을 앞에 붙인다. */
function nameOf(file: string, group: string): string {
  const own = stem(file);
  return clip(own && !/^[\d\s()_-]+$/.test(own) ? own : `${group || "그림"} ${own}`);
}

/** 고른 파일들(그림·ZIP·PPT·PDF)을 화면으로 만들 차례대로 읽는다. room = 더 만들 수 있는 화면 수. */
export async function readPictures(files: readonly File[], room: number, reading: { signal?: AbortSignal; onPage?: (done: number, total: number) => void } = {}): Promise<PicturesRead> {
  const read: PicturesRead = { pictures: [], skipped: [], problems: [], over: 0, fromPpt: false };
  const add = (found: NamedPicture[], total = found.length) => {
    const left = Math.max(0, room - read.pictures.length);
    read.pictures.push(...found.slice(0, left));
    read.over += Math.max(0, total - left);
  };
  for (const file of [...files].sort((a, b) => inOrder.compare(a.name, b.name))) {
    reading.signal?.throwIfAborted();
    const extension = extensionOf(file.name);
    const type = TYPE_OF[extension] ?? (Object.values(TYPE_OF).includes(file.type) ? file.type : "");
    try {
      if (type) add([{ name: nameOf(file.name, ""), file: file.type === type ? file : new File([file], file.name, { type }) }]);
      else if (isZip(file)) {
        const inside = await picturesInZip(file);
        add(inside.pictures.map((item) => ({ ...item, name: nameOf(item.name, stem(file.name)) })));
        read.skipped.push(...inside.skipped);
      } else if (SLIDES.has(extension) || file.type === "application/pdf") {
        const { readSlides } = await import("./slide-files");
        const slides = await readSlides(file, { ...reading, room: Math.max(0, room - read.pictures.length) });
        add(slides.pages.map((page) => ({ name: clip(page.title || stem(page.file.name)), file: page.file, rough: page.rough })), slides.total);
        if (extension !== "pdf") read.fromPpt = true;
      } else if (OTHER_SLIDES.has(extension)) read.problems.push(`${file.name} 파일은 PDF로 저장한 뒤 골라 주세요.`);
      else read.skipped.push(file.name);
    } catch (error) {
      if (reading.signal?.aborted) throw error;
      read.problems.push(error instanceof Error && error.message ? error.message : `${file.name} 파일을 읽지 못했습니다.`);
    }
  }
  return read;
}
