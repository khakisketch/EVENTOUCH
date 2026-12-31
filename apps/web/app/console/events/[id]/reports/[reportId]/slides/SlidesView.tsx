"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import ProductButton from "../../../../../../ui/ProductButton";
import { loginHrefForLocation } from "../../../../../../auth-redirect";
import { consoleFetch } from "../../../../../../../lib/console-api";
import { DEFAULT_RATIO, PAGE_SIZE, RATIOS, type ReportSlide as SlideData } from "../../../../../../../lib/report-slides.cjs";
import { buildDefaultSlides, ensureElements } from "../../../../../../../lib/report-slide-layout.cjs";
import ReportSlide, { SlideFrame } from "../../ReportSlide";
import { groupSitePhotos, placeSitePhotos, placedSitePhotos } from "../../../../../../../lib/report-site-photos.cjs";
import { slideFileIds, useSlideImages } from "../../use-slide-images";
import { ASSET_URLS } from "../../../../../../../lib/report-slides.cjs";
import { blobToDataUrl, buildReportHtml, fontRules } from "../../../../../../../lib/report-html-export";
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
  // 2026-12-21 owner: 사진 보고서를 codex 시안대로 — 「화면으로 열기」는 ?present=1로 한 장씩 전체 화면으로 넘겨 본다.
  const [present, setPresent] = useState(false);
  const [current, setCurrent] = useState(0);
  const [wantsFile, setWantsFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const saved = useRef(false);
  const deckRef = useRef<HTMLElement>(null);
  const printed = useRef(false);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setWantsPrint(query.get("print") === "1");
    setPresent(query.get("present") === "1");
    setWantsFile(query.get("file") === "1");
    const start = Number(query.get("slide"));
    if (Number.isInteger(start) && start > 0) setCurrent(start - 1);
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
        const deck = Array.isArray(report.slides) && report.slides.length
          ? ensureElements(report.slides, report.snapshot, { ratio })
          : buildDefaultSlides(report.snapshot, {
            createdAt: typeof report.createdAt === "string" ? report.createdAt : "",
            eventName: isRecord(event) && typeof event.name === "string" ? event.name : "",
            ratio,
          });
        // A draft shows every site photo on the slide of its section, as the editor does.
        const slides = report.status === "DRAFT"
          ? placeSitePhotos(deck, groupSitePhotos(isRecord(workspace) ? workspace.evidencePhotos : []), placedSitePhotos(report), { snapshot: report.snapshot, ratio }).slides
          : deck;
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

  const total = slides.length;

  // 「파일로 저장」: 사진과 글꼴까지 담은 HTML 한 파일을 내려받는다.
  async function saveFile() {
    if (state.kind !== "ready" || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const images: Record<string, string> = {};
      // blob: 주소는 화면 보안 규칙상 다시 읽을 수 없어 같은 경로에서 사진을 다시 받아 담는다.
      for (const fileId of Object.keys(urls)) {
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(fileId)}`, { cache: "no-store" });
        if (!response.ok) throw new Error("file");
        images[fileId] = await blobToDataUrl(await response.blob());
      }
      const assets = new Set<string>();
      for (const slide of state.report.slides) for (const element of slide.elements ?? []) if (element.asset && element.asset in ASSET_URLS) assets.add(element.asset);
      for (const asset of assets) images[`asset:${asset}`] = await blobToDataUrl(await (await fetch(ASSET_URLS[asset])).blob());
      const { title, ratio: shape, slides: deck } = state.report;
      const fonts = await fontRules([title, "0123456789", ...deck.flatMap((slide) => (slide.elements ?? []).map((element) => element.text ?? ""))].join(""));
      const html = buildReportHtml({ title, ratio: shape, slides: deck, images, fonts });
      const href = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `${state.report.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "결과 보고서"}.html`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch {
      setSaveError("파일로 저장하지 못했습니다. 다시 시도하세요.");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!wantsFile || state.kind !== "ready" || !settled || saved.current) return;
    saved.current = true;
    void saveFile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsFile, state.kind, settled]);

  function leave() {
    window.close();
    window.setTimeout(() => router.push(`/console/events/${encodeURIComponent(eventId)}/reports`), 150);
  }

  // ←/→ (Space, PageUp/PageDown, Home/End) move between slides; Esc closes; F toggles full screen.
  useEffect(() => {
    if (state.kind !== "ready" || total === 0) return;
    const go = (next: number) => {
      const target = Math.max(0, Math.min(total - 1, next));
      setCurrent(target);
      if (!present) deckRef.current?.children[target]?.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      if (event.key === "ArrowRight" || event.key === "PageDown" || (event.key === " " && present)) { event.preventDefault(); go(current + 1); }
      else if (event.key === "ArrowLeft" || event.key === "PageUp") { event.preventDefault(); go(current - 1); }
      else if (event.key === "Home") { event.preventDefault(); go(0); }
      else if (event.key === "End") { event.preventDefault(); go(total - 1); }
      else if (event.key === "Escape" && present) { event.preventDefault(); if (document.fullscreenElement) void document.exitFullscreen(); else leave(); }
      else if ((event.key === "f" || event.key === "F") && present) {
        event.preventDefault();
        if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => undefined);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.kind, total, current, present]);

  const ratio = state.kind === "ready" ? state.report.ratio : DEFAULT_RATIO;
  const print = PRINT_SCALE[ratio] ?? PRINT_SCALE[DEFAULT_RATIO];

  return (
    <div className={styles.page} data-present={present ? "true" : undefined} style={{ "--print-w": print.w, "--print-h": print.h, "--print-s": print.s, "--aspect": ratio === "4:3" ? 4 / 3 : 16 / 9 } as CSSProperties}>
      <style>{`@page { size: ${PAGE_SIZE[ratio]}; margin: 0; } @media print { html, body { margin: 0 !important; background: #fff !important; } }`}</style>
      <div className={styles.bar}>
        <p className={styles.barTitle}>{state.kind === "ready" ? state.report.title : "결과 보고서"}</p>
        <div className={styles.barActions}>
          {present && total > 0 ? <p className={styles.counter} aria-live="polite">{current + 1} / {total}장</p> : null}
          {present ? <ProductButton type="button" variant="ghost" disabled={current === 0} onClick={() => setCurrent((value) => Math.max(0, value - 1))}>이전</ProductButton> : null}
          {present ? <ProductButton type="button" variant="ghost" disabled={current >= total - 1} onClick={() => setCurrent((value) => Math.min(total - 1, value + 1))}>다음</ProductButton> : null}
          <ProductButton type="button" variant={present ? "ghost" : "primary"} disabled={state.kind !== "ready" || !settled} onClick={() => window.print()}>PDF로 저장</ProductButton>
          <ProductButton type="button" variant="ghost" busy={saving} disabled={state.kind !== "ready" || !settled || saving} onClick={() => void saveFile()}>파일로 저장</ProductButton>
          <ProductButton type="button" variant="ghost" onClick={leave}>닫기</ProductButton>
        </div>
      </div>
      {state.kind === "loading" ? <p className={styles.status} role="status">보고서를 불러오고 있습니다.</p> : null}
      {state.kind === "failed" ? <p className={styles.status} role="alert">{state.message}</p> : null}
      {saveError ? <p className={styles.status} role="alert">{saveError}</p> : null}
      {state.kind === "ready" ? (
        <>
          {!settled ? <p className={styles.status} role="status">이미지를 불러오고 있습니다.</p> : null}
          {present ? <p className={styles.keyHint}>← → 키나 화면의 왼쪽·오른쪽을 눌러 넘기고, F로 전체 화면, Esc로 닫습니다.</p> : null}
          <main className={styles.deck} aria-label="슬라이드" ref={deckRef}>
            {state.report.slides.map((slide, index) => (
              <div key={slide.id} className={styles.sheet} data-slide={slide.kind} data-current={index === current ? "true" : undefined}
                onClick={present ? (event) => {
                  // 시안 10: 화면의 왼쪽 절반을 누르면 이전, 오른쪽 절반을 누르면 다음 장.
                  const box = event.currentTarget.getBoundingClientRect();
                  setCurrent((value) => Math.max(0, Math.min(total - 1, value + (event.clientX < box.left + box.width / 2 ? -1 : 1))));
                } : undefined}>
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
