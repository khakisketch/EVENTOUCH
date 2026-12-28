"use client";

// 행사 파일 올리기 한 길: 응답만 놓치면 같은 commandId로 한 번 더 보낸다(서버가 처음 올린 파일을 그대로 돌려준다).

import { consoleFetch } from "../../../../lib/console-api";
import { randomCommandId } from "../../../../lib/command-id";
import { fitImage } from "../../../../lib/image-fit";

export type EventFile = { fileId: string; name: string };

const FILE_ID = /^[A-Za-z0-9_-]{1,160}$/;
/** 일정·행사장·TV 사진의 서버 한도(500KB 미만). */
export const PICTURE_MAX = 499999;

export function eventFileUrl(eventId: string, fileId: string): string {
  return `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(fileId)}`;
}

/** 올리지 못하면 사람이 읽을 말로 된 Error를 던진다. */
export async function uploadEventFile(eventId: string, file: File): Promise<EventFile> {
  const url = `/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(file.name)}&commandId=${encodeURIComponent(randomCommandId())}`;
  for (let left = 1; ; left -= 1) {
    let status = 0;
    try {
      const response = await consoleFetch(url, { method: "POST", headers: { "content-type": file.type }, body: file });
      const data = (await response.json().catch(() => null)) as { file?: { fileId?: unknown; name?: unknown }; error?: unknown } | null;
      status = response.status;
      const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
      if (response.ok && FILE_ID.test(fileId)) return { fileId, name: typeof data?.file?.name === "string" ? data.file.name : file.name };
      if (status < 500 && ![408, 425, 429].includes(status)) throw new Refused(typeof data?.error === "string" ? data.error : "사진을 올리지 못했습니다.");
    } catch (error) {
      if (error instanceof Refused) throw new Error(error.message);
    }
    if (left <= 0) throw new Error("사진을 올리지 못했습니다. 연결을 확인하고 다시 골라 주세요.");
    await new Promise((resolve) => { window.setTimeout(resolve, 1200); });
  }
}

class Refused extends Error {}

/** 사진을 한도에 맞춰 줄여서 올린다. jpeg이면 WEBP도 JPG로 바꾼다(TV·일정·안내도는 PNG·JPG만 받는다). */
export async function uploadPicture(eventId: string, file: File, options: { max?: number; webp?: boolean } = {}): Promise<EventFile> {
  const fitted = await fitImage(file, options.max ?? PICTURE_MAX, { requireJpeg: options.webp !== true && file.type === "image/webp" });
  if ("error" in fitted) throw new Error(fitted.error);
  return uploadEventFile(eventId, fitted.file);
}
