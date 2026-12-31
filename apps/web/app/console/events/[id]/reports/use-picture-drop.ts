"use client";

import { useEffect, useRef } from "react";

const hasFiles = (data: DataTransfer | null) => Boolean(data && Array.from(data.types).includes("Files"));
const pictureOf = (data: DataTransfer | null) => Array.from(data?.files ?? []).find((file) => file.type.startsWith("image/")) ?? data?.files?.[0] ?? null;

/**
 * 편집기에 사진 파일을 끌어다 놓거나 복사한 그림을 붙여 넣는다.
 * 파일을 받는 곳이 없으면 브라우저가 편집 화면을 떠나 그 파일을 열어 버리므로, 편집기가 떠 있는 동안은 창 어디에 놓아도 여기서 받는다.
 * at = 놓은 자리에 있던 것(붙여 넣으면 없다).
 */
export function usePictureDrop(active: boolean, onFile: (file: File, at: Element | null) => void) {
  const take = useRef(onFile);
  take.current = onFile;
  useEffect(() => {
    if (!active) return;
    const over = (event: DragEvent) => { if (hasFiles(event.dataTransfer)) event.preventDefault(); };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      const file = pictureOf(event.dataTransfer);
      if (file) take.current(file, event.target instanceof Element ? event.target : null);
    };
    const paste = (event: ClipboardEvent) => {
      const file = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith("image/"));
      if (!file) return;
      event.preventDefault();
      take.current(file, null);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    window.addEventListener("paste", paste);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); window.removeEventListener("paste", paste); };
  }, [active]);
}
