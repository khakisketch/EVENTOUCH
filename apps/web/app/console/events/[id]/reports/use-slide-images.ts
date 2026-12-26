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
  const wanted = [...new Set([...fileIds, ...extraIds])];
  const key = wanted.join("|");

  useEffect(() => {
    let cancelled = false;
    for (const fileId of wanted) {
      if (requested.current.has(fileId)) continue;
      requested.current.add(fileId);
      void (async () => {
        try {
          const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(fileId)}`, { cache: "no-store" });
          if (!response.ok) throw new Error("file");
          const url = URL.createObjectURL(await response.blob());
          if (cancelled) { URL.revokeObjectURL(url); requested.current.delete(fileId); return; }
          live.current[fileId] = url;
          setUrls((current) => ({ ...current, [fileId]: url }));
        } catch {
          if (cancelled) { requested.current.delete(fileId); return; }
          setFailed((current) => ({ ...current, [fileId]: true }));
        }
      })();
    }
    return () => { cancelled = true; };
    // `key` stands for the id list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, key]);

  useEffect(() => () => {
    for (const url of Object.values(live.current)) URL.revokeObjectURL(url);
    live.current = {};
    requested.current.clear();
  }, [eventId]);

  const settled = fileIds.every((id) => urls[id] !== undefined || failed[id]);
  return { urls, failed, settled };
}
