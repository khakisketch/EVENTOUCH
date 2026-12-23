import type { Metadata } from "next";
import { configuredPublicBase } from "../../../../../lib/public-origin";
import OperatorScreenFrame from "./OperatorScreenFrame";

// 운영자가 독립 스크린이 지금 보여 주는 장면을 미리 본다(콘솔 「실시간 화면 보기」의 iframe). 주소에 토큰이 없고
// 로그인한 운영자의 권한으로만 읽는다. 화면에는 조작이 없다.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "스크린 미리보기 · EVENTOUCH",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function ScreenPreviewPage({ params }: { params: Promise<{ eventId: string; screenId: string }> }) {
  const { eventId, screenId } = await params;
  return (
    <main id="main-content" tabIndex={-1} className="display-page">
      <OperatorScreenFrame key={`${eventId}:${screenId}`} eventId={eventId} screenId={screenId} publicBase={configuredPublicBase()} />
    </main>
  );
}
