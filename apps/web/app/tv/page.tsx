import type { Metadata } from "next";
import FullscreenToggle from "../screen/[slug]/FullscreenToggle";
import TvPairing from "./TvPairing";

// TV에서 여는 주소. 번호 6자리를 보여 주고, 콘솔에서 그 번호를 넣으면 이 TV가 그 행사의 화면이 된다(server/tv-pairing.js).
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "TV 연결 · EVENTOUCH",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function TvPage() {
  return (
    <main id="main-content" tabIndex={-1} className="display-page">
      <TvPairing />
      <FullscreenToggle />
    </main>
  );
}
