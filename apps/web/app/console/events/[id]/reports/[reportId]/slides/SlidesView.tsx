"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import ProductButton from "../../../../../../ui/ProductButton";
import { loginHrefForLocation } from "../../../../../../auth-redirect";
import { consoleFetch } from "../../../../../../../lib/console-api";
import { DEFAULT_RATIO, PAGE_SIZE, RATIOS, type ReportSlide as SlideData } from "../../../../../../../lib/report-slides.cjs";
import { buildDefaultSlides, ensureElements } from "../../../../../../../lib/report-slide-layout.cjs";
import ReportSlide, { SlideFrame } from "../../ReportSlide";
import { slideFileIds, useSlideImages } from "../../use-slide-images";
import styles from "./slides-view.module.css";

type LoadedReport = { title: string; ratio: string; slides: SlideData[]; snapshot: unknown };
type State = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; report: LoadedReport };

// 96dpi px per mm: 297mm = 1122.52px (16:9 page), 254mm = 960px (4:3 page).
const PRINT_SCALE: Record<string, { w: string; h: string; s: number }> = {
  "16:9": { w: "297mm", h: "167.06mm", s: 1122.52 / 1280 },
  "4:3": { w: "254mm", h: "190.5mm", s: 0.75 },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export default function SlidesView({ eventId, reportId }: { eventId: string; reportId: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [wantsPrint, setWantsPrint] = useState(false);
  const printed = useRef(false);

  useEffect(() => {
    setWantsPrint(new URLSearchParams(window.location.search).get("print") === "1");
    let cancelled = false;
    (async () => {
      try {
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" });
        if (cancelled) return;
        if (response.status === 401) { router.push(loginHrefForLocation(window.location.pathname, window.location.search)); return; }
        const data = (await response.json().catch(() => null)) as { state?: Record<string, unknown> } | null;
        const workspace = isRecord(data?.state?.workspaces) ? (data?.state?.workspaces as Record<string, unknown>)[eventId] : null;
        const events = Array.isArray(data?.state?.events) ? (data?.state?.events as unknown[]) : [];
        const event = events.find((item) => isRecord(item) && item.id === eventId);
        const reports = isRecord(workspace) && Array.isArray(workspace.reports) ? (workspace.reports as unknown[]) : [];
        const report = reports.find((item) => isRecord(item) && item.id === reportId);
        if (!response.ok || !isRecord(report)) {
          setState({ kind: "failed", message: response.status === 403 ? "이 보고서를 볼 권한이 없습니다." : "보고서를 찾을 수 없습니다." });
          return;
        }
        const ratio = typeof report.ratio === "string" && RATIOS.includes(report.ratio) ? report.ratio : DEFAULT_RATIO;
        // A report saved before slides existed shows the default deck built from its frozen snapshot;
        // one saved with fixed slots (before 2026-12-21) is converted to elements on read.
        const slides = Array.isArray(report.slides) && report.slides.length
          ? ensureElements(report.slides, report.snapshot, { ratio })
          : buildDefaultSlides(report.snapshot, {
            createdAt: typeof report.createdAt === "string" ? report.createdAt : "",
            eventName: isRecord(event) && typeof event.name === "string" ? event.name : "",
            ratio,
          });
        setState({ kind: "ready", report: { title: typeof report.title === "string" ? report.title : "결과 보고서", ratio, slides, snapshot: report.snapshot ?? null } });
      } catch {
        if (!cancelled) setState({ kind: "failed", message: "연결하지 못했습니다. 다시 시도하세요." });
      }
    })();
    return () => { cancelled = true; };
  }, [eventId, reportId, router]);

  const slides = state.kind === "ready" ? state.report.slides : [];
  const ids = useMemo(() => slideFileIds(slides), [slides]);
  const { urls, failed, settled } = useSlideImages(eventId, ids);

  useEffect(() => {
    if (state.kind === "ready") document.title = `${state.report.title} · 결과 보고서`;
  }, [state]);

  useEffect(() => {
    if (!wantsPrint || state.kind !== "ready" || !settled || printed.current) return;
    printed.current = true;
    // Give the scaled canvas one frame to paint the loaded images.
    const timer = window.setTimeout(() => window.print(), 400);
    return () => window.clearTimeout(timer);
  }, [wantsPrint, state, settled]);

  const ratio = state.kind === "ready" ? state.report.ratio : DEFAULT_RATIO;
  const print = PRINT_SCALE[ratio] ?? PRINT_SCALE[DEFAULT_RATIO];

  return (
    <div className={styles.page} style={{ "--print-w": print.w, "--print-h": print.h, "--print-s": print.s } as CSSProperties}>
      <style>{`@page { size: ${PAGE_SIZE[ratio]}; margin: 0; } @media print { html, body { margin: 0 !important; background: #fff !important; } }`}</style>
      <div className={styles.bar}>
        <p className={styles.barTitle}>{state.kind === "ready" ? state.report.title : "결과 보고서"}</p>
        <div className={styles.barActions}>
          <ProductButton type="button" variant="primary" disabled={state.kind !== "ready" || !settled} onClick={() => window.print()}>PDF로 저장</ProductButton>
          <ProductButton type="button" variant="ghost" onClick={() => { window.close(); window.setTimeout(() => router.push(`/console/events/${encodeURIComponent(eventId)}/reports`), 150); }}>닫기</ProductButton>
        </div>
      </div>
      {state.kind === "loading" ? <p className={styles.status} role="status">보고서를 불러오고 있습니다.</p> : null}
      {state.kind === "failed" ? <p className={styles.status} role="alert">{state.message}</p> : null}
      {state.kind === "ready" ? (
        <>
          {!settled ? <p className={styles.status} role="status">이미지를 불러오고 있습니다.</p> : null}
          <main className={styles.deck} aria-label="슬라이드">
            {state.report.slides.map((slide, index) => (
              <div key={slide.id} className={styles.sheet} data-slide={slide.kind}>
                <SlideFrame ratio={state.report.ratio}>
                  <ReportSlide slide={slide} mode="view" pageNumber={index + 1} imageUrls={urls} failedImages={failed} />
                </SlideFrame>
              </div>
            ))}
          </main>
        </>
      ) : null}
    </div>
  );
}
