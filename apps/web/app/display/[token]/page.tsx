import type { Metadata } from "next";
import FullscreenToggle from "../../screen/[slug]/FullscreenToggle";
import { configuredPublicBase } from "../../../lib/public-origin";
import ScreenDisplay from "./ScreenDisplay";

// 주소 자체가 읽기 전용 접근 권한이다(비밀 토큰). 검색에 잡히지 않고, 다른 곳으로 나가는 요청에 주소를 싣지 않으며,
// 응답은 저장하지 않는다. 같은 정책을 apps/web/proxy.ts가 응답 머리글로도 건다.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "스크린 · EVENTOUCH",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

// 독립 스크린: 스크린마다 발급된 주소로 로그인 없이 연다. 화면에는 운영 조작이 없다.
export default async function DisplayPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <main id="main-content" tabIndex={-1} className="display-page">
      <ScreenDisplay key={token} token={token} publicBase={configuredPublicBase()} />
      <FullscreenToggle />
    </main>
  );
}
