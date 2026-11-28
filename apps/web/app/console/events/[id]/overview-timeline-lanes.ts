// 운영 현황 일정 막대의 레인 배치. 순수 함수만 두어 계약 테스트가 그대로 변환해 실행한다(import 없음).
// 시작 시각순으로 첫 빈 레인에 놓고, 폭이 좁아 제목이 잘리는 블록은 오른쪽에 「제목 + 시간」 캡션을 쓰며
// 그 글자 폭만큼 레인을 차지한 것으로 본다. 화면 폭은 모르므로 가장 좁은 데스크톱 막대 폭으로 어림한다.

export type LaneInput = { id: string; title: string; start: number; end: number; caption: string };
export type LanePlacement = {
  id: string;
  lane: number;
  /** 제목이 블록 안에 들어가지 않아 캡션을 블록 옆에 쓴다. */
  slim: boolean;
  /** 캡션 위치. 오른쪽 끝에 놓여 캡션이 막대 밖으로 나가는 블록만 왼쪽에 쓴다. */
  side: "right" | "left";
  /** 화면에 그려지는 블록 끝(분). 최소 폭이 적용된 값. */
  drawEnd: number;
  /** 같은 레인의 다음 블록이 시작할 수 있는 가장 이른 시각(분). 캡션 폭을 포함한다. */
  occupiedEnd: number;
};
export type LaneLayout = { placements: LanePlacement[]; lanes: number; concurrent: boolean };

/** 막대 폭 어림값(px). 실제가 더 넓으면 여유가 생길 뿐 글자를 덮지 않는다. */
export const TRACK_PX = 480;
/** 블록 최소 폭(막대 폭 대비 %). OverviewTimeline.tsx 의 --width 와 같다. */
export const MIN_BLOCK_PERCENT = 3;
const BLOCK_PADDING_PX = 20;
const CAPTION_GAP_PX = 14;

function textPx(text: string): number {
  let total = 0;
  for (const char of text) total += (char.codePointAt(0) as number) > 0x2e7f ? 13 : 7;
  return total;
}

/** low 는 막대 왼쪽 끝 시각(분). span 은 막대가 덮는 전체 분. */
export function layoutLanes(items: LaneInput[], span: number, low: number = 0, trackPx: number = TRACK_PX): LaneLayout {
  const minutesPerPx = span / trackPx;
  const minBlock = (span * MIN_BLOCK_PERCENT) / 100;
  const laneEnds: number[] = [];
  const placements: LanePlacement[] = [];
  let latestEnd = -Infinity;
  let concurrent = false;
  for (const item of items) {
    const drawEnd = Math.max(item.end, item.start + minBlock);
    const slim = (drawEnd - item.start) / minutesPerPx < textPx(item.title) + BLOCK_PADDING_PX;
    const captionMinutes = (textPx(item.title) + textPx(item.caption) + CAPTION_GAP_PX * 2) * minutesPerPx;
    const side = slim && drawEnd + captionMinutes > low + span && item.start - captionMinutes >= low ? "left" : "right";
    const occupiedEnd = slim && side === "right" ? drawEnd + captionMinutes : drawEnd;
    const occupiedStart = slim && side === "left" ? item.start - captionMinutes : item.start;
    // 같은 시각에 끝나고 시작하는 경계는 겹침이 아니다.
    let lane = laneEnds.findIndex((end) => end <= occupiedStart);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = occupiedEnd;
    if (item.start < latestEnd) concurrent = true;
    latestEnd = Math.max(latestEnd, item.end);
    placements.push({ id: item.id, lane, slim, side, drawEnd, occupiedEnd });
  }
  return { placements, lanes: Math.max(1, laneEnds.length), concurrent };
}
