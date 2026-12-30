// Phone photos are routinely larger than the 600KB the notice picture limit
// allows. This shrinks a picture in the browser (longest side, then JPEG
// quality) until it fits, and leaves a file that already fits untouched. The
// original is never uploaded in that case, and a picture that cannot be
// shrunk enough is refused so the operator sees why instead of a server 413.

export const NOTICE_IMAGE_MAX_BYTES = 600000;
const TYPES = ["image/png", "image/jpeg", "image/webp"];

export type FitResult = { file: File } | { error: string };
export type FitOptions = {
  // MMS only accepts JPEG: a small PNG/WEBP is converted instead of passed through.
  requireJpeg?: boolean;
  // A see-through picture (a logo, a cut-out) keeps its clear background, in a format the server takes.
  keepClear?: "png" | "webp";
  // A picture that fills a TV: up to 1920 px, as WEBP where the browser can write it, so small letters stay sharp.
  sharp?: boolean;
  // A camera photo the client keeps (report, print, ZIP): only as small as the limit needs, up to 4096 px.
  photo?: boolean;
  // The receiver limits the pixels as well (a photo message): a light picture that is wider or taller is shrunk too.
  within?: { width: number; height: number };
};

// "200KB" / "600KB" for a byte limit, "3.5MB" for a file size.
export function formatImageBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${(Math.round(bytes / 100_000) / 10).toString()}MB`;
  return `${Math.max(1, Math.round(bytes / 1000))}KB`;
}

function blobOf(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function scaled(bitmap: ImageBitmap, longest: number): HTMLCanvasElement {
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const EXTENSION: Record<string, string> = { "image/png": "png", "image/webp": "webp" };

// Whether any part of the picture is see-through, looked at on a small copy.
function isClear(bitmap: ImageBitmap): boolean {
  const canvas = document.createElement("canvas");
  canvas.width = 48;
  canvas.height = 48;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return false;
  context.drawImage(bitmap, 0, 0, 48, 48);
  const { data } = context.getImageData(0, 0, 48, 48);
  for (let at = 3; at < data.length; at += 4) if (data[at] < 250) return true;
  return false;
}

export async function fitImage(file: File, maxBytes = NOTICE_IMAGE_MAX_BYTES, options: FitOptions = {}): Promise<FitResult> {
  const limit = formatImageBytes(maxBytes);
  if (!TYPES.includes(file.type)) return { error: "PNG, JPG, WEBP 이미지만 넣을 수 있습니다." };
  const { within } = options;
  const light = file.size > 0 && file.size <= maxBytes && (!options.requireJpeg || file.type === "image/jpeg");
  if (light && !within) return { file };
  if (typeof createImageBitmap !== "function") return light ? { file } : { error: `이미지가 너무 큽니다. ${limit} 이하로 줄여서 올려주세요.` };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { error: "이미지를 읽지 못했습니다. 다른 파일을 선택하세요." };
  }
  try {
    if (light && within && bitmap.width <= within.width && bitmap.height <= within.height) return { file };
    // A tight limit (MMS 200KB) needs smaller steps than a picture for a notice or a TV does.
    const tight = maxBytes < 400000;
    if (options.sharp) {
      for (const longest of [1920, 1600, 1280]) {
        const canvas = scaled(bitmap, longest);
        for (const quality of [0.92, 0.84, 0.74]) {
          const blob = await blobOf(canvas, "image/webp", quality);
          if (blob?.type === "image/webp" && blob.size <= maxBytes) return { file: new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "image"}.webp`, { type: blob.type }) };
        }
      }
    }
    const type = options.keepClear && file.type !== "image/jpeg" && isClear(bitmap) ? `image/${options.keepClear}` : "image/jpeg";
    const sizes = options.photo ? [4096, 3200, 2560, 1920] : tight ? [1280, 1024, 800, 640, 480] : type === "image/jpeg" ? [1600, 1280, 1024, 800] : [1600, 1280, 1024, 800, 640, 480, 320];
    // PNG has no quality to turn down: only its size can shrink.
    const qualities = type === "image/png" ? [1] : options.photo ? [0.92, 0.84] : tight ? [0.8, 0.7, 0.6, 0.5, 0.4] : [0.86, 0.74, 0.62];
    for (const longest of sizes) {
      const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height), within ? Math.min(within.width / bitmap.width, within.height / bitmap.height) : 1);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) break;
      // JPEG has no alpha: a transparent PNG would turn black without a base.
      if (type === "image/jpeg") {
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of qualities) {
        const blob = await blobOf(canvas, type, quality);
        if (blob && blob.size <= maxBytes) {
          const name = file.name.replace(/\.[^.]+$/, "") || "image";
          return { file: new File([blob], `${name}.${EXTENSION[blob.type] ?? "jpg"}`, { type: blob.type || type }) };
        }
      }
    }
  } finally {
    bitmap.close();
  }
  return { error: `이미지를 ${limit} 이하로 줄이지 못했습니다. 더 작은 이미지를 선택하세요.` };
}
