"use client";

// 행사 파일 올리기 한 길: 응답만 놓치면 같은 commandId로 한 번 더 보낸다(서버가 처음 올린 파일을 그대로 돌려준다).

import { consoleFetch } from "../../../../lib/console-api";
import { randomCommandId } from "../../../../lib/command-id";
import { fitImage } from "../../../../lib/image-fit";
import { csvText } from "../../../../lib/participant-export";

export type EventFile = { fileId: string; name: string };
/** 올린 사진. 크기를 알면 사진 비율대로 놓을 수 있다. */
export type EventPicture = EventFile & { width?: number; height?: number };

const FILE_ID = /^[A-Za-z0-9_-]{1,160}$/;
/** 일정·행사장·TV 사진의 서버 한도(500KB 미만). */
export const PICTURE_MAX = 499999;

export function eventFileUrl(eventId: string, fileId: string): string {
  return `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(fileId)}`;
}

/** 올리지 못하면 사람이 읽을 말로 된 Error를 던진다. 나중에 다시 올릴 수 있는 화면은 같은 commandId를 넘긴다: 처음 것이 올라갔으면 그 파일을 돌려받는다. */
export async function uploadEventFile(eventId: string, file: File, commandId = randomCommandId()): Promise<EventPicture> {
  const url = `/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(file.name)}&commandId=${encodeURIComponent(commandId)}`;
  for (let left = 1; ; left -= 1) {
    let status = 0;
    try {
      const response = await consoleFetch(url, { method: "POST", headers: { "content-type": file.type }, body: file });
      const data = (await response.json().catch(() => null)) as { file?: { fileId?: unknown; name?: unknown; size?: unknown; width?: unknown; height?: unknown }; error?: unknown } | null;
      status = response.status;
      const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
      // 내용이 없거나 크기가 다르면 이 파일의 답이 아니다(현장 와이파이의 안내 화면도 200으로 온다): 같은 번호로 한 번 더 묻는다.
      if (response.ok && FILE_ID.test(fileId) && [undefined, file.size].includes(data?.file?.size as number | undefined)) {
        const { name, width, height } = data?.file ?? {};
        return { fileId, name: typeof name === "string" ? name : file.name, ...(typeof width === "number" && typeof height === "number" ? { width, height } : {}) };
      }
      if (!response.ok && status < 500 && ![408, 425, 429].includes(status)) throw new Refused(typeof data?.error === "string" ? data.error : "사진을 올리지 못했습니다.");
    } catch (error) {
      if (error instanceof Refused) throw new Error(error.message);
    }
    if (left <= 0) throw new Error("사진을 올리지 못했습니다. 연결을 확인하고 다시 골라 주세요.");
    await new Promise((resolve) => { window.setTimeout(resolve, 1200); });
  }
}

class Refused extends Error {}

/** 사진을 한도에 맞춰 줄인다. webp가 아니면 WEBP를 JPG·PNG로 바꾼다(TV·일정·안내도는 PNG·JPG만 받는다). 투명한 그림은 투명한 채로 둔다. */
export async function fitPicture(file: File, options: { max?: number; webp?: boolean; /** TV를 가득 채우는 그림: 작은 글자까지 또렷하게. */ sharp?: boolean; /** 고객이 간직할 현장 사진: 한도에 맞을 만큼만 줄인다. */ photo?: boolean } = {}): Promise<File> {
  const fitted = await fitImage(file, options.max ?? PICTURE_MAX, { requireJpeg: options.webp !== true && file.type === "image/webp", keepClear: options.webp ? "webp" : "png", sharp: options.webp && options.sharp, photo: options.photo });
  if ("error" in fitted) throw new Error(fitted.error);
  return fitted.file;
}

/** 사진을 한도에 맞춰 줄여서 올린다. */
export async function uploadPicture(eventId: string, file: File, options: { max?: number; webp?: boolean; sharp?: boolean } = {}): Promise<EventPicture> {
  return uploadEventFile(eventId, await fitPicture(file, options));
}

/** 브라우저가 파일로 받게 한다. */
export function saveFile(url: string, name = ""): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

/** 표를 엑셀이나 CSV 파일로 받는다. 모든 칸을 글자로 넣어 「=」로 시작하는 값도 수식이 되지 않는다. */
export async function saveTable(rows: string[][], name: string, sheet: string, kind: "xlsx" | "csv"): Promise<void> {
  let file: Blob;
  if (kind === "csv") file = new Blob([csvText(rows)], { type: "text/csv;charset=utf-8" });
  else {
    const XLSX = await import("xlsx");
    const table = XLSX.utils.aoa_to_sheet(rows);
    table["!cols"] = rows[0].map((head) => ({ wch: Math.max(14, Math.min(28, head.length * 2 + 4)) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, table, sheet);
    const bytes: ArrayBuffer = XLSX.write(book, { bookType: "xlsx", type: "array" });
    file = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  const url = URL.createObjectURL(file);
  saveFile(url, name);
  // 받기가 시작된 뒤에 놓아준다. 바로 놓으면 받지 못하는 브라우저가 있다.
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** 사진 묶음(ZIP) 내려받기. 만들 수 없으면(너무 많음, 원본 없음, 권한 없음) 화면을 벗어나지 않고 까닭을 돌려준다. 받기 시작하면 빈 글자. */
export async function saveZip(url: string): Promise<string> {
  try {
    const response = await consoleFetch(url, { cache: "no-store" });
    if (!response.ok) {
      const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
      return typeof data?.error === "string" ? data.error : "사진 묶음을 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.";
    }
    // 만들 수 있다는 것만 확인하고 끊는다. 실제 파일은 브라우저가 아래에서 직접 받는다(큰 묶음을 메모리에 담지 않는다).
    await response.body?.cancel();
  } catch { return "사진 묶음을 만들지 못했습니다. 연결을 확인하고 다시 눌러 주세요."; }
  saveFile(url);
  return "";
}
