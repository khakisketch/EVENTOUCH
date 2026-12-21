"use client";

import { useEffect, useState } from "react";
import type React from "react";
import QRCode from "react-qr-code";
import { sceneInkFor, type SceneRecord, type SceneShow, type SceneTemplate } from "../../../lib/screen-scenes";
import { attendeePageUrl } from "./JoinCard";
import styles from "./scene-stage.module.css";

// 전광판 장면 한 장: 대형 화면(DisplayBoard)과 콘솔 미리보기가 같은 그림을 그린다.
// 16:9 상자 안에서 글자 크기를 상자 너비(cqw)에 맞춰, 큰 화면과 작은 미리보기가 같은 모양으로 보인다.
// 공개 투영의 값만 읽는다: 제목·설명·배경·그림·보일 항목. 올리지 않은 장면은 이 화면까지 오지 않는다.

export type SceneStageProps = {
  template: SceneTemplate;
  title: string;
  body: string;
  background: string;
  /** 그림의 공개 주소. 없으면 배경색만. */
  imageUrl: string;
  show: SceneShow;
  /** 행사 로고의 공개 주소. 없으면 로고 칸을 그리지 않는다. */
  logoUrl: string;
  venueName: string;
  /** 참가자 QR이 가리키는 주소. 알 수 없으면 QR 칸을 그리지 않는다. */
  pageUrl: string;
  /** 비어 있으면 현재 시간을 이 화면의 시계로 그린다(미리보기는 고정 시각을 줄 수 있다). */
  clockText?: string;
  className?: string;
};

const CLOCK = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit", hourCycle: "h23" });

function useClock(fixed: string | undefined, enabled: boolean): string {
  const [text, setText] = useState("");
  useEffect(() => {
    if (!enabled || fixed) return;
    const tick = () => setText(CLOCK.format(new Date()));
    tick();
    const timer = window.setInterval(tick, 15000);
    return () => window.clearInterval(timer);
  }, [enabled, fixed]);
  return fixed ?? text;
}

export default function SceneStage({ template, title, body, background, imageUrl, show, logoUrl, venueName, pageUrl, clockText, className }: SceneStageProps) {
  const clock = useClock(clockText, show.clock);
  const ink = sceneInkFor(background);
  const full = template === "image";
  const hasImage = Boolean(imageUrl);
  const titleLength = Array.from(title).length;
  const size = titleLength <= 14 ? "xl" : titleLength <= 28 ? "l" : titleLength <= 44 ? "m" : "s";
  const bodyLength = Array.from(body).length;
  return (
    <div className={`${styles.stage} ${className ?? ""}`} data-scene-template={template} data-scene-ink={hasImage ? "light" : ink} style={{ background }} data-scene-stage>
      {hasImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className={styles.image} src={imageUrl} alt="" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />
      ) : null}
      {hasImage ? <div className={full ? styles.shadeBottom : styles.shade} aria-hidden="true" /> : null}
      <div className={styles.top}>
        {show.logo && logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={styles.logo} src={logoUrl} alt="" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />
        ) : <span />}
        {show.clock && clock ? <span className={styles.clock} data-scene-clock>{clock}</span> : null}
      </div>
      <div className={styles.main} data-scene-size={size} data-scene-full={full ? "true" : undefined}>
        {title ? <h2 className={styles.title}>{title}</h2> : null}
        {body ? <p className={styles.body} data-scene-body-size={bodyLength > 140 ? "s" : "m"}>{body}</p> : null}
      </div>
      <div className={styles.bottom}>
        {show.venue && venueName ? <span className={styles.venue}>{venueName}</span> : <span />}
        {show.qr && pageUrl ? (
          <div className={styles.qr} role="group" aria-label="참가자 페이지 QR">
            <QRCode value={pageUrl} size={256} level="M" title="참가자 페이지 QR" />
            <small>휴대폰 카메라로 스캔</small>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** 대형 화면 전체를 장면이 채운다. 참가자 QR의 주소는 설정된 공개 주소, 없으면 이 화면을 연 주소다(JoinCard와 같은 규칙). */
export function SceneBoard({ scene, slug, publicBase, logoUrl, venueName, stale, readOnly }: {
  scene: SceneRecord & { imageUrl: string };
  slug: string;
  publicBase: string | null;
  logoUrl: string;
  venueName: string;
  stale: React.ReactNode;
  readOnly: boolean;
}) {
  const [origin, setOrigin] = useState(publicBase ?? "");
  useEffect(() => { setOrigin(publicBase ?? window.location.origin); }, [publicBase]);
  return (
    <section className={styles.boardRoot} aria-live="off" aria-label={scene.title || "전광판 장면"} data-surface={readOnly ? "display" : undefined} data-scene-board>
      {stale ? <div className={styles.stale}>{stale}</div> : null}
      <SceneStage
        template={scene.template} title={scene.title} body={scene.body} background={scene.background} imageUrl={scene.imageUrl}
        show={scene.show} logoUrl={logoUrl} venueName={venueName} pageUrl={attendeePageUrl(origin, slug)}
      />
    </section>
  );
}
