"use client";

import { useContext } from "react";
import ProductButton from "../../ui/ProductButton";
import Link from "../../ui/ProductLink";
import { ConsoleViewContext } from "./ConsoleViewSwitch";

// 행사 화면마다 제목 옆에 「참가자 화면 보기」·「대형 화면 보기」를 둔다. 왼쪽 메뉴 맨 아래 두 줄과 같은 곳으로 가며
// (참가자 페이지 새 탭 · 대형 화면 조작 창), 메뉴를 내려 찾지 않아도 되게 한다. 여는 것만으로 송출은 바뀌지 않는다.
export default function EventViewLinks({ eventId }: { eventId: string }) {
  const { eventSlug, eventPublic, eventFeatures } = useContext(ConsoleViewContext);
  const screenOn = eventFeatures?.includes("screen") ?? false;
  if (!eventSlug && !screenOn) return null;
  return (
    <>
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
      ) : null}
    </>
  );
}
