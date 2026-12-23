"use client";

import { ScreenStage } from "../../../[token]/ScreenDisplay";
import { selectView } from "../../../[token]/screen-feed";
import { useOperatorScreenFeed } from "./operator-feed";

// 콘솔 「실시간 화면 보기」 카드 안의 미리보기(iframe 안쪽). 독립 스크린과 같은 장면 컴포넌트를 쓰고, 읽기만 한다.
export default function OperatorScreenFrame({ eventId, screenId, publicBase = null }: { eventId: string; screenId: string; publicBase?: string | null }) {
  const state = useOperatorScreenFeed(eventId, screenId);
  return <ScreenStage view={selectView(state)} publicBase={publicBase} />;
}
