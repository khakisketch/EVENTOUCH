// 90 × 60 mm name tag "badge" layout (2026-12-08, Z4). Pure presentation: the tier only picks a type size and
// letter-spacing in the stylesheet; the name, company and event strings are never changed. Names or lines that do
// not fit a tier (tier 0 / no badge) keep the original layout.
export type NameTagBadgeIdentity = { name: string; company: string; eventName: string; context?: string };

export type NameTier = 0 | 1 | 2 | 3 | 4 | 5;

export function nameTier(name: string): NameTier {
  const length = name.length;
  if (/^[가-힣]+$/.test(name)) return length <= 3 ? 1 : length === 4 ? 2 : length === 5 ? 3 : length <= 8 ? 4 : 0;
  return length <= 5 ? 3 : length <= 8 ? 4 : length <= 14 ? 5 : 0;
}

export function nameTagBadge(identity: NameTagBadgeIdentity | null): { tier: NameTier; badge: boolean; wideCompany: boolean } {
  if (!identity) return { tier: 0, badge: false, wideCompany: false };
  const tier = nameTier(identity.name);
  const badge = tier > 0 && identity.company.length <= 14 && identity.eventName.length <= 18 && (identity.context?.length ?? 0) <= 16;
  return { tier, badge, wideCompany: identity.company.length > 10 };
}
