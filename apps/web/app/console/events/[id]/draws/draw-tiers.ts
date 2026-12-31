// 럭키드로우 경품 등급표: 「1등 | 상품 이름 | 인원」 한 줄이 등급 하나다.
// 저장 모양은 기존 prizeTiers({ name, count })에 선택 값 prize만 더한다(예전 데이터는 그대로 읽힌다).

export type TierDraft = { key: string; name: string; prize: string; count: string };
export type SavedTier = { name: string; prize?: string; count: number };

export const MAX_TIERS = 20;
export const MAX_TIER_COUNT = 10000;

export function rankName(index: number): string {
  return `${index + 1}등`;
}

/** 처음부터 보이는 빈 등수 행(기본 1~3등, 현황의 만들기 팝업은 1등 한 줄로 시작해 「등수 추가」로 늘린다). */
export function defaultTierDrafts(makeKey: () => string, rows = 3): TierDraft[] {
  return Array.from({ length: rows }, (_, index) => index).map((index) => ({ key: makeKey(), name: rankName(index), prize: "", count: "" }));
}

export function tierDraftsOf(tiers: SavedTier[], makeKey: () => string): TierDraft[] {
  if (!tiers.length) return defaultTierDrafts(makeKey);
  return tiers.map((tier) => ({ key: makeKey(), name: tier.name, prize: tier.prize ?? "", count: String(tier.count) }));
}

/** 상품 이름도 인원도 없는 행은 아직 안 쓴 행이다(저장할 때 무시). */
export function isBlankTier(tier: TierDraft): boolean {
  return tier.prize.trim() === "" && tier.count.trim() === "";
}

/** 위아래로 옮긴 뒤 「N등」 기본 이름은 새 순서에 맞게 다시 매긴다. 직접 지은 이름(특별상 등)은 그대로. */
export function renumberTiers(tiers: TierDraft[], before: TierDraft[]): TierDraft[] {
  return tiers.map((tier, index) => {
    const wasDefault = /^\d+등$/.test(tier.name.trim());
    return wasDefault && before.some((item) => item.key === tier.key) ? { ...tier, name: rankName(index) } : tier;
  });
}

export function moveTier(tiers: TierDraft[], index: number, delta: -1 | 1): TierDraft[] {
  const target = index + delta;
  if (target < 0 || target >= tiers.length) return tiers;
  const next = tiers.slice();
  [next[index], next[target]] = [next[target], next[index]];
  return renumberTiers(next, tiers);
}

export function filledTiers(tiers: TierDraft[]): TierDraft[] {
  return tiers.filter((tier) => !isBlankTier(tier));
}

export function tierTotal(tiers: TierDraft[]): number {
  return filledTiers(tiers).reduce((sum, tier) => sum + (Number(tier.count) || 0), 0);
}

export type TierParse = { ok: true; tiers: SavedTier[] } | { ok: false; message: string };

/** 빈 행은 건너뛰고 나머지를 저장 모양으로 바꾼다. 이름 없음·인원 1~10000 밖·20줄 초과는 거부한다. */
export function parseTierDrafts(drafts: TierDraft[]): TierParse {
  const filled = filledTiers(drafts);
  if (filled.length > MAX_TIERS) return { ok: false, message: `등급은 ${MAX_TIERS}개까지 쓸 수 있습니다.` };
  const tiers: SavedTier[] = [];
  for (const tier of filled) {
    const name = tier.name.trim();
    const prize = tier.prize.trim();
    const count = Number(tier.count);
    if (!name) return { ok: false, message: "등급 이름(예: 1등)을 입력하세요." };
    if (tier.count.trim() === "" || !Number.isInteger(count) || count < 1 || count > MAX_TIER_COUNT) {
      return { ok: false, message: `${name}의 인원을 1~${MAX_TIER_COUNT}명으로 입력하세요.` };
    }
    tiers.push(prize ? { name, prize, count } : { name, count });
  }
  return { ok: true, tiers };
}

/** 「1등 노트북 1명 · 2등 상품권 3명」 */
export function tierSummary(tiers: SavedTier[]): string {
  return tiers.map((tier) => `${tier.name}${tier.prize ? ` ${tier.prize}` : ""} ${tier.count}명`).join(" · ");
}
