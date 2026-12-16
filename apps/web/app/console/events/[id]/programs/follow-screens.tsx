"use client";

// 「띄우기」가 행사 대형 화면을 바꿀 때 그 화면을 따라가는 독립 스크린도 함께 바뀐다(기획서 6.3: 의도하지 않은 일괄 전환 방지).
// 띄우기를 보내는 화면(프로그램·콘텐츠·추첨·현장 모드)이 같은 한 줄을 보이도록 읽기와 문구를 한곳에 둔다.
// 읽기는 독립 스크린 패널이 쓰는 GET /api/events/:id/screens 그대로다. 권한이 없거나(403) 읽지 못했거나 0대이면 아무것도 보이지 않는다.
import { useScreensView } from "./use-screens";
import { followingCount } from "./screens-model";
import styles from "./programs.module.css";

/** 이 행사 화면을 따라가는 독립 스크린 수. 알 수 없거나 0이면 null. 워크스페이스에서 한 번만 부른다. */
export function useFollowScreenCount(eventId: string): number | null {
  const { view, read } = useScreensView(eventId, true, false);
  if (read !== "ready" || !view) return null;
  const count = followingCount(view.screens);
  return count > 0 ? count : null;
}

export function followScreenText(count: number | null): string | null {
  return count === null ? null : `따라가는 독립 스크린 ${count}대도 함께 바뀝니다`;
}

/** className을 주면 그 화면의 보조 문구 모양을 쓴다(현장 모드의 방 색 등). 없으면 프로그램 화면의 보조 문구 모양. */
export function FollowScreenNote({ count, className }: { count: number | null; className?: string }) {
  const text = followScreenText(count);
  return text ? <p className={className ?? styles.screenManageNote} role="note" data-follow-screen-note="">{text}</p> : null;
}
