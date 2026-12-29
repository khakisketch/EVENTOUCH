"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type React from "react";
import QRCode from "react-qr-code";
import ReportSlide, { SlideFrame } from "../../console/events/[id]/reports/ReportSlide";
import type { ReportElement } from "../../../lib/report-slides.cjs";
import { LIVE_LABELS } from "../../../lib/scene-elements.cjs";
import type { SceneElement, SceneRecord } from "../../../lib/screen-scenes";
import { attendeePageUrl } from "./JoinCard";
import styles from "./scene-stage.module.css";

// 전광판 장면 한 장: 대형 화면(DisplayBoard)과 콘솔 편집기·미리보기가 같은 그림을 그린다.
// 장면은 사진 보고서 슬라이드와 같은 요소 목록이다(퍼센트 좌표, 1280x720 논리 화면을 상자 너비에 맞춰 줄인다).
// 거기에 화면이 스스로 채우는 요소(QR·현재 시간·장소 이름·행사 로고)를 더 그린다. 공개 투영의 값만 읽는다.

export type SceneLiveContext = {
  /** 행사 로고의 공개 주소. 없으면 로고 요소는 비어 있다. */
  logoUrl: string;
  venueName: string;
  /** 참가자 QR이 가리키는 주소. 알 수 없으면 QR 요소는 비어 있다. */
  pageUrl: string;
  /** 비어 있으면 현재 시간을 이 화면의 시계로 그린다(편집기 미리보기는 고정 시각을 줄 수 있다). */
  clockText?: string;
  /** 편집기: 비어 있는 자동 요소를 이름표로 보여 준다(대형 화면은 아무것도 그리지 않는다). */
  editing?: boolean;
  /** 편집기에서 로고가 없을 때 그 자리에 적는 말. 눌러서 올리는 곳이면 「로고 올리기」. */
  noLogo?: string;
};

const CLOCK = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit", hourCycle: "h23" });

function LiveClock({ fixed }: { fixed?: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (fixed) return;
    const tick = () => setText(CLOCK.format(new Date()));
    tick();
    const timer = window.setInterval(tick, 15000);
    return () => window.clearInterval(timer);
  }, [fixed]);
  return <span data-scene-clock>{fixed ?? text}</span>;
}

const JUSTIFY = { left: "flex-start", center: "center", right: "flex-end" } as const;

function Empty({ element, editing, words }: { element: SceneElement; editing?: boolean; words?: string }) {
  return editing ? <span className={styles.liveEmpty}>{words || LIVE_LABELS[element.live ?? "clock"]}</span> : null;
}

/** 자동 요소 하나의 내용. 상자는 ReportSlide 가 그리고, 여기서는 안쪽만 채운다. */
export function SceneLiveBody({ element, context }: { element: SceneElement; context: SceneLiveContext }) {
  const justify = JUSTIFY[element.style?.align ?? "left"];
  const body: CSSProperties = { justifyContent: justify };
  if (element.live === "qr") {
    if (!context.pageUrl) return <Empty element={element} editing={context.editing} />;
    return (
      <div className={styles.liveQr} role="group" aria-label="참가자 페이지 QR">
        <QRCode value={context.pageUrl} size={256} level="M" title="참가자 페이지 QR" style={{ width: "100%", height: "100%" }} />
      </div>
    );
  }
  if (element.live === "clock") {
    return <div className={styles.liveText} style={body}><LiveClock fixed={context.clockText} /></div>;
  }
  if (element.live === "venue") {
    if (!context.venueName) return <Empty element={element} editing={context.editing} />;
    return <div className={styles.liveText} style={body} data-wrap="1"><span>{context.venueName}</span></div>;
  }
  if (!context.logoUrl) return <Empty element={element} editing={context.editing} words={context.noLogo} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className={styles.liveLogo} src={context.logoUrl} alt="행사 로고" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />
  );
}

export function sceneRenderLive(context: SceneLiveContext) {
  return (element: ReportElement) => <SceneLiveBody element={element} context={context} />;
}

export type SceneStageProps = {
  elements: SceneElement[];
  background: string;
  /** fileId → 그림 주소. */
  imageUrls: Record<string, string>;
  context: SceneLiveContext;
  className?: string;
};

/** 16:9 상자 하나. 대형 화면은 이것을 화면 가득, 콘솔 목록은 작은 그림으로 쓴다. */
export default function SceneStage({ elements, background, imageUrls, context, className }: SceneStageProps) {
  const slide = useMemo(() => ({ id: "scene", kind: "scene", background, elements }), [background, elements]);
  const renderLive = useMemo(() => sceneRenderLive(context), [context]);
  return (
    <div className={`${styles.stage} ${className ?? ""}`} data-scene-stage>
      <SlideFrame ratio="16:9">
        <ReportSlide slide={slide} pageNumber={1} mode="view" imageUrls={imageUrls} renderLive={renderLive} plain showEmptyFrames={Boolean(context.editing)} />
      </SlideFrame>
    </div>
  );
}

/** 장면 요소의 사진 주소 목록. base 는 파일을 읽는 주소(콘솔·공개)다. */
export function sceneImageUrls(elements: SceneElement[], base: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const element of elements) {
    const id = element.kind === "image" ? element.imageRef?.fileId : "";
    if (id && /^[A-Za-z0-9_-]{1,160}$/.test(id)) out[id] = `${base}/${encodeURIComponent(id)}`;
  }
  return out;
}

/** 대형 화면 전체를 장면이 채운다. 참가자 QR의 주소는 설정된 공개 주소, 없으면 이 화면을 연 주소다(JoinCard와 같은 규칙). */
export function SceneBoard({ scene, slug, publicBase, logoUrl, venueName, stale, readOnly }: {
  scene: SceneRecord & { fileBase: string };
  slug: string;
  publicBase: string | null;
  logoUrl: string;
  venueName: string;
  stale: React.ReactNode;
  readOnly: boolean;
}) {
  const [origin, setOrigin] = useState(publicBase ?? "");
  useEffect(() => { setOrigin(publicBase ?? window.location.origin); }, [publicBase]);
  const imageUrls = useMemo(() => sceneImageUrls(scene.elements, scene.fileBase), [scene.elements, scene.fileBase]);
  const context = useMemo(() => ({ logoUrl, venueName, pageUrl: attendeePageUrl(origin, slug) }), [logoUrl, venueName, origin, slug]);
  const label = scene.title || "직접 꾸민 화면";
  return (
    <section className={styles.boardRoot} aria-live="off" aria-label={label} data-surface={readOnly ? "display" : undefined} data-scene-board>
      {stale ? <div className={styles.stale}>{stale}</div> : null}
      <SceneStage elements={scene.elements} background={scene.background} imageUrls={imageUrls} context={context} />
      <ul className={styles.srOnly} aria-label="장면 글">
        {scene.elements.flatMap((element) => (element.kind === "text" && element.text?.trim() ? [<li key={element.id}>{element.text}</li>] : []))}
      </ul>
    </section>
  );
}
