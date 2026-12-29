"use client";

import type { CSSProperties } from "react";
import type { AttendeeTheme } from "./event-theme";
import { useBannerAppearance } from "./use-banner-appearance";
import styles from "./event-banner.module.css";

// The event's identity on the ticket: the banner the agency published (picture,
// gradient or solid fill) with the event name over it, so the attendee and the
// desk never doubt which event the pass belongs to.
export default function EventBanner({
  theme,
  title,
}: {
  theme: AttendeeTheme;
  title: string;
}) {
  const { homeStyle, keyvisual, defaultHomeBanner } = theme;
  const { fill, source, tone, onImageError } = useBannerAppearance(homeStyle, keyvisual, defaultHomeBanner);
  const style = fill ? ({ background: fill } as CSSProperties) : undefined;
  return (
    <div className={styles.banner} style={style} data-tone={tone} data-fill={fill ? "color" : source ? "image" : "neutral"}>
      {source ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className={styles.artwork} src={source} alt="" decoding="async" fetchPriority="high" onError={onImageError} />
      ) : null}
      <p className={styles.title}>{title}</p>
    </div>
  );
}
