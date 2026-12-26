"use client";

// 행사 대형 화면(/screen/<주소>)을 그대로 줄여 보여 주는 미리보기. 공개 읽기 화면을 1280x720으로 열고 자리 폭에 맞춰 줄인다.

import { useEffect, useRef, useState } from "react";
import styles from "./live-board.module.css";

export default function ScreenPreview({ slug }: { slug: string }) {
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
  return (
    <div ref={box} className={styles.preview} aria-hidden="true">
      <iframe src={`/screen/${encodeURIComponent(slug)}`} title="대형 화면 미리보기" tabIndex={-1} style={{ transform: `scale(${scale})` }} />
    </div>
  );
}
