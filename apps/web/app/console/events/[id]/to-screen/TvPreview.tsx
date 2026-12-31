"use client";

// TV 그림 안에 지금 그 화면에 나오는 것을 그대로 보여 준다. 실제 화면 페이지를 1280×720으로 열어 자리 폭에 맞춰 줄인다.

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import styles from "./to-screen.module.css";

export function screenSrc(eventId: string, slug: string, id: string | null): string {
  return id ? `/display/preview/${encodeURIComponent(eventId)}/${encodeURIComponent(id)}` : `/screen/${encodeURIComponent(slug)}`;
}

/** 화면 하나를 자리 폭에 맞춰 줄여 보인다. 「라이브 화면」은 TV 그림 없이 이것만 쓴다. */
export function ScreenFrame({ src }: { src: string }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const measure = () => setScale(node.clientWidth / 1280);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <div ref={box} className={styles.tvScreen}><iframe src={src} title="지금 화면" tabIndex={-1} style={{ transform: `scale(${scale})` }} /></div>;
}

/** src가 있으면 실제 화면, 없으면 children을 그린다. off = 연결이 끊긴 TV. */
export default function TvPreview({ src, children, off = false, small = false }: { src?: string; children?: ReactNode; off?: boolean; small?: boolean }) {
  return (
    <div className={styles.tv} data-off={off || undefined} data-small={small || undefined} aria-hidden="true">
      <div className={styles.tvFrame}>
        {src ? <ScreenFrame src={src} /> : <div className={styles.tvScreen}>{children}</div>}
      </div>
      <i className={styles.tvNeck} />
      <i className={styles.tvFoot} />
    </div>
  );
}
