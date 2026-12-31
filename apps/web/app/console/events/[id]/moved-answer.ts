// 고른 것 하나만 바로 저장하는 창(신청 양식, 부스, 출입구, 템플릿, 자동 안내, 공지, 일정, 행사장 정보, 행사 이름·날짜, 이벤트)이 함께 쓴다.
// 창을 열어 둔 사이 다른 사람이 바꾼 다른 답은 그대로 두고, 같은 답을 다르게 바꿨으면 바뀐 값을 알리고 한 번 더 묻는다.

import { roParticle } from "../../../../lib/korean-particle.cjs";

const same = (one: unknown, two: unknown) => JSON.stringify(one) === JSON.stringify(two);

/** 다른 곳에서 다르게 바뀐 답. 이 창에서 본 그대로거나 내 답과 같으면 null. */
export function movedKey<T extends object>(seen: T, latest: T, patch: Partial<T>): keyof T | null {
  return (Object.keys(patch) as Array<keyof T>).find((key) => !same(latest[key], seen[key]) && !same(latest[key], patch[key])) ?? null;
}

/** 이 창에서 바꾼 답(seen과 다른 mine)만 지금 값 위에 얹는다. 창을 연 때의 다른 답으로 되돌려 저장하지 않는다. */
export function overLatest<T extends object>(seen: T, mine: T, latest: T): { next: T; moved: keyof T | null } {
  const patch: Partial<T> = {};
  for (const key of Object.keys(mine) as Array<keyof T>) if (!same(mine[key], seen[key])) patch[key] = mine[key];
  return { next: { ...latest, ...patch }, moved: movedKey(seen, latest, patch) };
}

/** value = 바뀐 값을 읽는 말. 고르는 질문은 바뀐 것이 화면에서 골라져 보이므로 비워도 된다. */
export const movedWords = (value = ""): string => `그사이 다른 곳에서 ${value ? `「${value}」${roParticle(value)} ` : ""}바꿨습니다. 그래도 바꾸려면 한 번 더 눌러 주세요.`;
