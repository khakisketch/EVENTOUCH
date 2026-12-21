"use client";

import { useContext } from "react";
import ProductButton from "../../ui/ProductButton";
import Link from "../../ui/ProductLink";
import { ConsoleViewContext } from "./ConsoleViewSwitch";
import styles from "./console-ui.module.css";

// 행사 화면마다 제목 옆에 「참가자 화면 보기」·「대형 화면 보기」를 둔다. 왼쪽 메뉴 맨 아래 두 줄과 같은 곳으로 가며
// (참가자 페이지 새 탭 · 대형 화면 조작 창), 메뉴를 내려 찾지 않아도 되게 한다. 여는 것만으로 송출은 바뀌지 않는다.
export default function EventViewLinks({ eventId }: { eventId: string }) {
  const { eventSlug, eventPublic, eventFeatures } = useContext(ConsoleViewContext);
  const screenOn = eventFeatures?.includes("screen") ?? false;
  // 기능 목록을 읽은 뒤 대형 화면(행사장 출력)이 꺼져 있으면, 버튼이 사라지는 대신 켜는 곳으로 안내한다.
  const screenOff = eventFeatures !== null && eventFeatures !== undefined && !screenOn;
  if (!eventSlug && !screenOn && !screenOff) return null;
  // 휴대폰(768px 이하)에서는 숨긴다: 제목 줄에는 화면의 주 행동 하나만 두고, 같은 두 줄은 메뉴(☰) 맨 아래에 있다.
  return (
    <span className={styles.viewLinks} data-event-view-links="">
      {eventSlug && eventPublic ? (
        <Link variant="ghost" size="sm" href={`/event/${encodeURIComponent(eventSlug)}`} target="_blank" rel="noopener noreferrer">
          참가자 화면 보기<span className="sr-only"> (새 탭)</span>
        </Link>
      ) : null}
      {screenOn ? (
        <ProductButton variant="ghost" size="sm" type="button" aria-haspopup="dialog"
          onClick={() => window.dispatchEvent(new CustomEvent("eventouch:open-screen-control", { detail: { eventId } }))}>
          대형 화면 보기
        </ProductButton>
      ) : screenOff ? (
        <Link variant="ghost" size="sm" href={`/console/events/${encodeURIComponent(eventId)}/settings#settings-features`}
          title="행사 설정 › 운영 기능에서 「행사장 출력」을 켜면 대형 화면을 쓸 수 있습니다.">
          대형 화면 켜기
        </Link>
      ) : null}
    </span>
  );
}
