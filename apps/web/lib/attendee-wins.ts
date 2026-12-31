// 추첨에 당첨된 사람의 휴대폰에 축하 창을 언제, 무엇으로 띄울지(owner 2026-12-29). 서버는 이름이 공개된 뒤에만, 본인의 경품만 내보낸다
// (server/public-events.js drawRewardHidden). 여기서는 언제 내 티켓을 다시 읽을지와, 이 휴대폰이 이미 축하한 것이 무엇인지만 정한다.

/** 방금 불린 사람이 그제야 처음 화면을 열어도 축하한다. 그보다 앞서 끝난 당첨은 처음 여는 휴대폰에 띄우지 않는다. */
const JUST_NOW_MS = 10 * 60 * 1000;
const KEPT = 50;
const PREFIX = "eventouch:wins:";

export type DrawWin = { id: string; name: string; place: string; prize: string; at: number };

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : null);
const rows = (value: unknown): Loose[] => (Array.isArray(value) ? value.map(record).filter((item): item is Loose => item !== null) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** 공개 읽기의 추첨에서 이름까지 공개된 당첨자. 이 글자열이 달라졌을 때만 내 티켓을 다시 읽는다. 공개된 당첨자가 없으면 빈 글자라 읽을 것이 없다. */
export function drawMark(programs: unknown): string {
  return rows(programs).flatMap((program) => {
    const named = rows(program.winners).filter((winner) => winner.identityHidden !== true && winner.revealPending !== true);
    return named.length ? [`${text(program.id)}:${JSON.stringify(named.map((winner) => [winner.name, winner.company, winner.luckyNumber]))}`] : [];
  }).join("|");
}

/** 내 티켓의 경품 가운데 지금 받을 수 있는 추첨 경품(취소된 것과 이미 받은 것은 빠진다). 먼저 뽑힌 것부터. */
export function drawWins(rewards: unknown): DrawWin[] {
  return rows(rewards).flatMap((reward) => {
    const draw = record(reward.draw);
    if (!draw || reward.status !== "READY" || !text(reward.id)) return [];
    return [{ id: text(reward.id), name: text(draw.name), place: text(draw.place), prize: text(draw.prize), at: Date.parse(text(draw.at)) || 0 }];
  }).sort((a, b) => a.at - b.at);
}

/** 지금 축하할 당첨 하나. 여러 개면 닫을 때마다 다음 것이 나온다. */
export function winToShow(wins: readonly DrawWin[], seen: readonly string[]): DrawWin | null {
  return wins.find((win) => !seen.includes(win.id)) ?? null;
}

/** 저장이 막힌 휴대폰은 화면이 열려 있는 동안만 기억한다. */
const held = new Map<string, string[]>();

function keep(slug: string, seen: string[]): boolean {
  try { window.localStorage.setItem(PREFIX + slug, JSON.stringify(seen)); return true; } catch { held.set(slug, seen); return false; }
}

/** 이 휴대폰이 이미 축하한 경품. 이 행사를 처음 여는 휴대폰이면 null이다. */
export function seenWins(slug: string): string[] | null {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(PREFIX + slug) || "null");
    if (Array.isArray(kept)) return kept.filter((id): id is string => typeof id === "string");
  } catch { /* 저장이 막혔거나 읽을 수 없다 */ }
  return held.get(slug) ?? null;
}

/** 처음 여는 휴대폰: 앞서 끝난 당첨은 본 것으로 적고 방금 것만 남긴다. 적어 둘 수 없으면 새로 고칠 때마다 다시 뜨므로 모두 본 것으로 친다. */
export function startSeen(slug: string, wins: readonly DrawWin[], now: number): string[] {
  const old = wins.filter((win) => win.at < now - JUST_NOW_MS).map((win) => win.id);
  if (keep(slug, old)) return old;
  const all = wins.map((win) => win.id);
  held.set(slug, all);
  return all;
}

/** 닫은 당첨을 적는다. 다른 탭에서 닫은 것이 지워지지 않게 적힌 것에 더한다. */
export function rememberWin(slug: string, id: string): string[] {
  const next = [...(seenWins(slug) ?? []).filter((item) => item !== id), id].slice(-KEPT);
  keep(slug, next);
  return next;
}
