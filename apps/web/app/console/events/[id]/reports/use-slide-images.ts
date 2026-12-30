"use client";

import { useEffect, useRef, useState } from "react";
import { consoleFetch } from "../../../../../lib/console-api";
import type { ReportSlide } from "../../../../../lib/report-slides.cjs";

export type SlideImageUrls = Record<string, string>;

export function slideFileIds(slides: ReportSlide[]): string[] {
  const ids = new Set<string>();
  for (const slide of slides) {
    for (const element of slide.elements ?? []) if (element.kind === "image" && element.imageRef?.fileId) ids.add(element.imageRef.fileId);
  }
  return [...ids];
}

// Loads the event files used by slides through the authenticated console
// fetch and exposes them as object URLs. Every URL is revoked on unmount.
// `settled` becomes true once each requested file has loaded or failed, so
// the print view can wait for images before opening the print dialog.
export function useSlideImages(eventId: string, fileIds: string[], extraIds: string[] = []) {
  const [urls, setUrls] = useState<SlideImageUrls>({});
  const [failed, setFailed] = useState<Record<string, true>>({});
  const requested = useRef(new Set<string>());
  const live = useRef<SlideImageUrls>({});
  /** 행사가 바뀌거나 화면을 떠나면 하나 오른다. 그 전에 청한 그림은 받아도 쓰지 않는다. */
  const round = useRef(0);
  const wanted = [...new Set([...fileIds, ...extraIds])];
  const key = wanted.join("|");

  // 그림 목록이 바뀌어도 이미 청한 그림은 계속 받는다: 여기서 버리면 다시 청할 때가 없어 그 칸이 「불러오는 중」에 남는다.
  useEffect(() => {
    const mine = round.current;
    for (const fileId of wanted) {
      if (requested.current.has(fileId)) continue;
      requested.current.add(fileId);
      void (async () => {
        try {
          const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(fileId)}`, { cache: "no-store" });
          if (!response.ok) throw new Error("file");
          const url = URL.createObjectURL(await response.blob());
          if (mine !== round.current) { URL.revokeObjectURL(url); return; }
          live.current[fileId] = url;
          setUrls((current) => ({ ...current, [fileId]: url }));
        } catch {
          if (mine === round.current) setFailed((current) => ({ ...current, [fileId]: true }));
        }
      })();
    }
    // `key` stands for the id list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, key]);

  useEffect(() => () => {
    round.current += 1;
    for (const url of Object.values(live.current)) URL.revokeObjectURL(url);
    live.current = {};
    requested.current.clear();
  }, [eventId]);

  const settled = fileIds.every((id) => urls[id] !== undefined || failed[id]);
  return { urls, failed, settled };
}
