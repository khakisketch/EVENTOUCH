import subset87 from "pretendard/dist/web/variable/woff2-dynamic-subset/PretendardVariable.subset.87.woff2";
import subset88 from "pretendard/dist/web/variable/woff2-dynamic-subset/PretendardVariable.subset.88.woff2";
import subset89 from "pretendard/dist/web/variable/woff2-dynamic-subset/PretendardVariable.subset.89.woff2";
import subset90 from "pretendard/dist/web/variable/woff2-dynamic-subset/PretendardVariable.subset.90.woff2";
import subset91 from "pretendard/dist/web/variable/woff2-dynamic-subset/PretendardVariable.subset.91.woff2";

/**
 * Early fetch of the Pretendard subsets that hold the most-used syllables (2026-12-08). The dynamic-subset stylesheet
 * (92 files) only asks for a file once text that needs it is on screen, so each new screen could repaint some words in
 * the fallback face and swap them a moment later. Subsets 87 to 91 (about 127KB) carry about 96% of the Korean text in
 * the console and attendee screens and 91 also holds the Latin letters, digits and common punctuation; the rest stay
 * on demand. Same font, same stylesheet, no design change. The preload is `crossorigin` like the stylesheet's own request,
 * so the browser reuses it instead of fetching twice.
 */
const COMMON_SUBSETS: string[] = [subset91, subset90, subset89, subset88, subset87];

export default function CommonFontPreloads() {
  return COMMON_SUBSETS.map((href) => (
    <link key={href} rel="preload" as="font" type="font/woff2" crossOrigin="anonymous" href={href} />
  ));
}
