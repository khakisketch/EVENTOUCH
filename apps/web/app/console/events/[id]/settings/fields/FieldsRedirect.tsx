"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// 신청 항목은 행사 페이지의 「신청 양식」 탭(/form)으로 옮겼다. 북마크와 옛 링크가 그대로 닿도록 query와 hash를 지켜
// 클라이언트에서 넘긴다(hash는 서버가 보지 못한다).
export default function FieldsRedirect({ eventId }: { eventId: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/console/events/${encodeURIComponent(eventId)}/form${window.location.search}${window.location.hash}`);
  }, [eventId, router]);
  return <p role="status">신청 양식으로 이동하고 있습니다.</p>;
}
