"use client";

// 라이브 화면 (owner 2026-12-30: "2번으로 하자"): 모든 TV에 지금 나오는 것을 한 창에서 본다. 옆 모니터에 켜 두거나 휴대폰으로 들고 다닌다.
// 보기만 한다: 띄우고 내리는 일은 만든 자리(이벤트 진행·공지사항·입장·퇴장)에서 한다.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { SESSION_EXPIRED_EVENT } from "../../../../../lib/console-api";
import { useScreenWakeLock } from "../../../../../lib/use-screen-wake-lock";
import { ScreenFrame, screenSrc } from "../to-screen/TvPreview";
import { useTvs } from "../to-screen/use-tvs";
import { WALL_GAP, WALL_WORDS, wallLayout, wallTvs } from "./tv-wall-model";
import styles from "./tv-wall.module.css";

export default function TvWall({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { view, read } = useTvs(eventId);
  // 행사 내내 켜 두는 창이라 화면이 저절로 꺼지지 않게 한다.
  useScreenWakeLock(true);
  // 메뉴 틀 밖이라 로그인이 끝난 신호를 여기서 듣는다.
  useEffect(() => {
    const toLogin = () => router.replace(loginHrefForLocation(window.location.pathname, window.location.search));
    window.addEventListener(SESSION_EXPIRED_EVENT, toLogin);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, toLogin);
  }, [router]);
  const eventName = view?.event.name ?? "";
  useEffect(() => { if (eventName) document.title = `라이브 · ${eventName}`; }, [eventName]);

  const area = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const node = area.current;
    if (!node) return;
    // 아래 여백까지 빼고 창에 남은 자리. 문서 높이로 재면 휴대폰의 주소 줄이 숨어도 칸이 흔들리지 않는다.
    const measure = () => setRoom({ width: node.clientWidth, height: document.documentElement.clientHeight - node.offsetTop - parseFloat(getComputedStyle(node.parentElement ?? node).paddingBlockEnd) });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  const tvs = view ? wallTvs(view) : [];
  const off = tvs.filter((tv) => !tv.on).length;
  const live = view !== null && read === "ready";
  const { columns, tile, scrolls } = wallLayout(tvs.length, room?.width ?? 0, room?.height ?? 0);
  const state = !live ? (view ? "연결을 확인하고 있습니다" : "") : off ? `TV ${off}대 끊김` : tvs.length ? `TV ${tvs.length}대 연결됨` : "";
  const empty = tvs.length ? "" : read === "forbidden" ? "이 행사의 화면을 볼 권한이 없습니다. 담당 운영자에게 요청하세요."
    : view ? "아직 연결한 TV가 없습니다. 「이벤트 진행」에서 화면에 띄울 때 연결합니다." : read === "error" ? "TV를 불러오지 못했습니다. 잠시 뒤 저절로 다시 불러옵니다." : "TV를 불러오고 있습니다.";
  return (
    <main id="main-content" tabIndex={-1} className={styles.wall} data-tv-wall="" data-scrolls={scrolls || undefined}
      style={{ "--columns": columns, "--tile": `${tile}px`, "--gap": `${WALL_GAP}px`, "--words": `${WALL_WORDS}px` } as CSSProperties}>
      <header className={styles.head}>
        <h1><span className={styles.live} data-on={live || undefined}>라이브</span> <span className={styles.event}>{eventName}</span></h1>
        <p className={styles.state} data-off={(live && off > 0) || undefined} role="status">{state}</p>
      </header>
      <div ref={area} className={styles.area}>
        {empty ? <p className={styles.empty}>{empty}</p> : null}
        {tvs.length && room ? (
          <ul className={styles.tvs} aria-label="TV">
            {tvs.map((tv) => (
              <li key={tv.key} data-tv={tv.key} data-off={!tv.on || undefined}>
                <div className={styles.glass} aria-hidden={tv.on || undefined}>{tv.on ? <ScreenFrame src={screenSrc(eventId, view?.event.slug ?? "", tv.id)} /> : <p>{tv.why}</p>}</div>
                <p className={styles.words}><b>{tv.name}</b><span>{tv.now}</span></p>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </main>
  );
}
