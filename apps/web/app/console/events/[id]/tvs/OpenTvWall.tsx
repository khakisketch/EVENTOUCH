"use client";

import type { MouseEvent } from "react";
import ProductLink from "../../../../ui/ProductLink";
import { MonitorIcon } from "../../../console-ui/ConsoleIcons";
import styles from "../live-board/live-board.module.css";

/** 「라이브 화면」을 새 창으로 연다. 콘솔 옆에 두고 보는 창이라 탭이 아니라 창이고, 다시 누르면 이미 연 그 창이 앞으로 온다. */
export default function OpenTvWall({ eventId, tight }: { eventId: string; /** 옆에 다른 버튼이 있다: 휴대폰에서 짧게 적는다. */ tight: boolean }) {
  const href = `/console/events/${encodeURIComponent(eventId)}/tvs`;
  const name = `eventouch-tvs-${eventId}`;
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    const opened = window.open(href, name, "popup,width=1280,height=800");
    if (!opened) return; // 창을 막은 브라우저에서는 링크가 새 탭으로 연다.
    event.preventDefault();
    opened.focus();
  };
  return (
    <ProductLink variant="secondary" href={href} target={name} prefetch={false} onClick={open} className={tight ? styles.tight : undefined} data-open-tv-wall="">
      <MonitorIcon /><span>라이브<span className={tight ? styles.long : undefined}> 화면</span></span><span className="sr-only"> (새 창)</span>
    </ProductLink>
  );
}
