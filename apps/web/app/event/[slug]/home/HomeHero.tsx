"use client";

import type { CSSProperties } from "react";
import type { HomeStyle } from "../../../../lib/attendee-home";
import { useBannerAppearance } from "../use-banner-appearance";
import styles from "./home.module.css";
import L from "./home-layouts.module.css";

// 홈의 맨 위(소유자 2026-12-29): 그림 한 장, 그 아래 행사 이름과 날짜. 글자는 그림을 가리지 않는다. 색만 있는 배너(단색·그라데이션, 그림이 없는
// 배너)는 가릴 그림이 없으니 이름과 날짜가 그 색 위에 놓인다. 그림 안에 이미 이름이 있으면 운영자가 이름을 숨기고(image-only), 그때도 화면
// 낭독기에는 남는다. The picture, fill, tone and focus are the ones the agency published in 참가자 페이지.
export default function HomeHero({
  eventName,
  homeStyle,
  layout,
  keyvisual,
  defaultHomeBanner = "legacy",
  day = "",
  preview = false,
  label,
}: {
  eventName: string;
  homeStyle: HomeStyle;
  layout: "tile" | "poster" | "instagram";
  keyvisual: string | null;
  defaultHomeBanner?: "legacy" | "neutral";
  /** 「12월 28일 월요일」. 날짜가 없거나 운영자가 숨겼으면 비어 있고 줄도 없다. */
  day?: string;
  preview?: boolean;
  label: string;
}) {
  const { fill, imageMode, neutral: neutralBanner, source: imageSource, tone, imageFailed, onImageError } = useBannerAppearance(homeStyle, keyvisual, defaultHomeBanner);
  const pictured = imageSource !== null;
  const nameHidden = pictured && homeStyle.heroLayout === "image-only";
  const heroClass = [
    L.hero,
    tone === "dark" ? L.toneDark : L.toneLight,
    pictured ? "" : L[`align${capitalize(homeStyle.textAlign)}`],
    layout === "tile" && homeStyle.heroLayout === "bottom-overlay" ? L.textBottom : "",
    homeStyle.imageFocus === "top" ? L.focusTop : homeStyle.imageFocus === "bottom" ? L.focusBottom : "",
  ].filter(Boolean).join(" ");

  // The console builder embeds this banner inside its own preview section
  // (under the preview h2): there it renders an h3 with identical styling so
  // the builder page keeps a single h1. Public pages keep the h1.
  const Title = preview ? "h3" : "h1";
  const subtitle = nameHidden ? "" : homeStyle.heroSubtitle.trim();
  const style = fill ? ({ background: fill } as CSSProperties) : undefined;
  const words = (
    <div className={homeStyle.titleScale === "large" ? `${L.heroText} ${L.titleLarge}` : L.heroText} data-home-guide="">
      <Title className={nameHidden ? styles.visuallyHidden : L.title}>{homeStyle.heroTitle?.trim() || eventName}</Title>
      {subtitle ? <p className={L.subtitle} data-hero-subtitle>{subtitle}</p> : null}
      {day ? <p className={L.day}>{day}</p> : null}
    </div>
  );

  return (
    <section aria-label={label} data-neutral={neutralBanner || undefined}>
      <div className={heroClass} style={style}>
        {imageSource ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={L.artwork} src={imageSource} alt="" decoding="async" fetchPriority="high" onError={onImageError} />
        ) : imageMode && imageFailed ? (
          <div className={styles.bannerImageFailure} role="status">배너 이미지를 불러오지 못했습니다.</div>
        ) : null}
        {pictured ? null : words}
      </div>
      {pictured ? words : null}
    </section>
  );
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
