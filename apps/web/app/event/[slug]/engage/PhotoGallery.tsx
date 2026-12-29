"use client";

// 행사 사진 넘기기(소유자 2026-12-29): 한 화면에 한 장, 옆으로 넘긴다. 두 장부터 아래에 점이 붙고 보고 있는 것만 진하다. 점은 다섯 개까지만
// 보이고 넘기면 따라 움직인다(더 있는 쪽 끝은 작게). 점은 표시일 뿐 누르는 것이 아니다. 컴퓨터에서는 양옆 화살표와 ←/→로 넘긴다.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import AttendeeIcon from "../ui/AttendeeIcon";
import type { FeedPhoto } from "./PhotoFeed";
import styles from "./photo-feed.module.css";

/** 한 번에 그리는 사진 수. 끝에서 NEAR장 안으로 들어오면 그만큼 더 그린다. */
const PAGE = 20;
const NEAR = 5;
/** 보이는 점의 수. */
const DOTS = 5;

/** photos는 한 장 이상이다. */
export default function PhotoGallery({ title, photos, srcOf, onOpen }: { title: string; photos: FeedPhoto[]; srcOf: (photo: FeedPhoto) => string; onOpen: (photo: FeedPhoto) => void }) {
  const list = useRef<HTMLUListElement>(null);
  /** 보고 있는 사진. 보는 동안 새 사진이 앞에 끼어들어도 이 사진에 머문다. */
  const [seen, setSeen] = useState({ id: photos[0].id, at: 0 });
  /** 넘기는 칸이 지금 서 있는 자리. at과 다르면 사람이 넘긴 것이 아니라 목록이 바뀐 것이다. */
  const standing = useRef(0);
  const found = photos.findIndex((photo) => photo.id === seen.id);
  const at = found >= 0 ? found : Math.min(seen.at, photos.length - 1);
  const id = photos[at].id;
  const total = photos.length;

  const stand = (index: number, smooth = false) => {
    const box = list.current;
    box?.scrollTo({ left: index * box.clientWidth, behavior: smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant" });
  };
  useLayoutEffect(() => {
    if (standing.current !== at) { standing.current = at; stand(at); }
    if (seen.id !== id || seen.at !== at) setSeen({ id, at });
  }, [at, id, seen]);
  // 휴대폰을 돌려 폭이 바뀌어도 보던 사진에 선다.
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    let width = box.clientWidth;
    const watch = new ResizeObserver(() => { if (box.clientWidth !== width) { width = box.clientWidth; stand(standing.current); } });
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  const follow = () => {
    const box = list.current;
    if (!box?.clientWidth) return;
    const next = Math.max(0, Math.min(total - 1, Math.round(box.scrollLeft / box.clientWidth)));
    if (next === standing.current) return;
    standing.current = next;
    setSeen({ id: photos[next].id, at: next });
  };
  const turn = (event: KeyboardEvent<HTMLUListElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const rows = [...event.currentTarget.children];
    const next = rows.indexOf((event.target as HTMLElement).closest("li") as Element) + step;
    if (!rows[next]) return;
    stand(next, true);
    rows[next].querySelector("button")?.focus({ preventScroll: true });
  };

  // 보고 있는 점이 가운데에 온다. 처음과 마지막 두 장에서는 점이 끝까지 간다.
  const from = Math.max(0, Math.min(at - Math.floor(DOTS / 2), total - DOTS));
  const dotSize = (n: number) => (n < from || n >= from + DOTS ? "out" : (n === from && from > 0) || (n === from + DOTS - 1 && n < total - 1) ? "small" : undefined);

  return (
    <div className={styles.gallery}>
      <ul ref={list} className={styles.feed} aria-label={title} onScroll={follow} onKeyDown={turn}>
        {photos.slice(0, (Math.floor((at + NEAR) / PAGE) + 1) * PAGE).map((photo, n) => (
          <li key={photo.id}>
            <button type="button" className={styles.frame} tabIndex={n === at ? 0 : -1} aria-haspopup="dialog" aria-label={`${total}장 가운데 ${n + 1}번째 사진, ${photo.name}님이 올림, 크게 보기`} onClick={() => onOpen(photo)}>
              {/* 옆 사진은 미리 받아 넘길 때 비어 보이지 않게 한다. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={srcOf(photo)} alt={photo.caption || "참가자가 올린 사진"} loading={Math.abs(n - at) < 3 ? "eager" : "lazy"} decoding="async" draggable={false} />
            </button>
            <p className={styles.who}><span>{photo.name}</span></p>
            <p className={styles.words}>{photo.caption}</p>
          </li>
        ))}
      </ul>
      {total > 1 ? (
        <>
          <button type="button" className={styles.turn} data-side="prev" aria-label="이전 사진" aria-disabled={at === 0} onClick={() => { if (at > 0) stand(at - 1, true); }}><AttendeeIcon name="chevron" size={24} /></button>
          <button type="button" className={styles.turn} data-side="next" aria-label="다음 사진" aria-disabled={at === total - 1} onClick={() => { if (at < total - 1) stand(at + 1, true); }}><AttendeeIcon name="chevron" size={24} /></button>
          <p className={styles.dots} aria-hidden="true" data-photo-dots={`${at + 1}/${total}`} style={{ "--dots": Math.min(total, DOTS) } as CSSProperties}>
            {Array.from({ length: DOTS + 2 }, (_, n) => from - 1 + n).filter((n) => n >= 0 && n < total).map((n) => (
              <i key={n} style={{ "--at": n - from } as CSSProperties} data-on={n === at || undefined} data-size={dotSize(n)} />
            ))}
          </p>
        </>
      ) : null}
    </div>
  );
}
