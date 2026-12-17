"use client";

// 「띄우기」가 행사 대형 화면을 바꿀 때 그 화면을 따라가는 독립 스크린도 함께 바뀐다(기획서 6.3: 의도하지 않은 일괄 전환 방지).
// 띄우기·내리기를 보내는 화면(프로그램·콘텐츠·추첨·현장 모드)이 같은 한 줄을 보이도록 읽기와 문구를 한곳에 둔다.
// 읽기는 독립 스크린 패널이 쓰는 GET /api/events/:id/screens 그대로다. 워크스페이스마다 훅을 한 번 부르며(행마다 읽지 않는다),
// 읽는 때는 세 번이다: 마운트할 때 한 번, 콘솔 신선도 신호(탭 복귀 등)마다, 그리고 확인을 열거나 띄우기를 보내기 직전에 refresh()로 한 번.
// 다른 PC에서 스크린을 follow로 바꿔 둔 경우에도 확인을 여는 순간의 값이 보이고, 확인이 열린 채 값이 도착하면 그 자리의 문구가 바뀐다.
// 권한이 없거나(403) 0대이면 아무것도 보이지 않는다. 그 밖의 이유로 읽지 못하면 수를 모른다는 사실을 알린다.
import { useCallback, useRef } from "react";
import { useScreensView } from "./use-screens";
import { followingCount } from "./screens-model";
import styles from "./programs.module.css";

/** 보내기 직전 다시 읽기를 기다리는 최대 시간. 느린 읽기가 행사장 화면 전환을 늦추지 않게 한다. */
export const REFRESH_WAIT_MS = 1500;

export type FollowScreens = {
  /** 따라가는 독립 스크린 수. 0대·권한 없음·아직 읽는 중이면 null. */
  count: number | null;
  /** 읽기가 403이 아닌 이유로 실패했다: 수를 알 수 없다. */
  failed: boolean;
  /** 지금 다시 읽고 그 결과를 돌려준다(확인을 열거나 띄우기를 보내기 직전에 부른다). 실패해도 던지지 않는다. */
  refresh: () => Promise<{ count: number | null; failed: boolean }>;
};

export function useFollowScreenCount(eventId: string): FollowScreens {
  const { view, read, reload } = useScreensView(eventId, true, false);
  const count = read === "ready" && view ? followingCount(view.screens) || null : null;
  const failed = read === "error";
  const latest = useRef({ count, failed });
  latest.current = { count, failed };
  const refresh = useCallback(async () => {
    // 띄우기를 보내기 직전에 기다리는 읽기라 오래 붙잡지 않는다: REFRESH_WAIT_MS 안에 답이 없으면 지금 아는 값으로 보낸다.
    // (읽기는 계속 진행되어 도착하면 화면의 안내 줄을 고친다.)
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), REFRESH_WAIT_MS); });
    const parsed = await Promise.race([reload(), late]);
    clearTimeout(timer);
    if (parsed) { const next = followingCount(parsed.screens) || null; return { count: next, failed: false }; }
    return latest.current;
  }, [reload]);
  return { count, failed, refresh };
}

const FAILED_TEXT = "따라가는 독립 스크린 수를 확인하지 못했습니다";

type FollowState = { count: number | null; failed: boolean };

/** 한 문장(마침표 없음). 알릴 것이 없으면 null. lead는 「대형 화면에 띄우면 」처럼 문장 앞에 붙일 조건. */
export function followScreenText(state: FollowState, lead = ""): string | null {
  if (state.count !== null) return `${lead}따라가는 독립 스크린 ${state.count}대도 함께 바뀝니다`;
  return state.failed ? FAILED_TEXT : null;
}

/** 확인 문장 뒤에 붙일 조각(앞 공백 포함, 마침표 포함). 없으면 빈 문자열. 스크린리더가 확인 문장과 함께 읽도록 문장 안에 둔다. */
export function followScreenSuffix(state: FollowState, lead = ""): string {
  const text = followScreenText(state, lead);
  return text ? ` ${text}.` : "";
}

export function FollowScreenNote({ follow, className }: { follow: FollowState; className?: string }) {
  const text = followScreenText(follow);
  return text ? <p className={className ?? styles.screenManageNote} role="note" data-follow-screen-note="">{text}</p> : null;
}
