'use strict';

const { cut } = require('./stored-text.mts');

// 추첨 등수 한 줄. 당첨 공개와 경품 이름에는 「1등 노트북」처럼 한 줄로 적고, 당첨된 사람의 휴대폰에는 등수와 상품을 나누어 적는다.

/** 「1등 노트북」. 상품 이름이 없으면 등수만. */
function tierLabel(tier) {
  if (!tier) return '';
  const name = String(tier.name || '');
  const prize = String(tier.prize || '');
  return prize ? cut(`${name} ${prize}`, 80) : name;
}

/** 한 줄로 적힌 당첨에서 등수와 상품을 되찾는다. 뽑기 시작한 추첨은 등수를 바꿀 수 없어 맞는 줄이 있고, 없으면 적힌 그대로 상품으로 본다. */
function tierParts(tiers, label) {
  if (!label) return { place: '', prize: '' };
  const tier = (Array.isArray(tiers) ? tiers : []).find((item) => tierLabel(item) === label);
  return tier ? { place: String(tier.name || ''), prize: String(tier.prize || '') } : { place: '', prize: label };
}

/** 다음에 뽑을 등수의 이름과 그 등수에서 남은 자리. 등수를 쓰지 않거나 모두 찼으면 null이다. winners는 취소하지 않은 당첨만 넘긴다. */
function nextTier(tiers, winners) {
  const taken = new Map();
  for (const winner of winners) taken.set(winner.tier, (taken.get(winner.tier) || 0) + 1);
  for (const tier of Array.isArray(tiers) ? tiers : []) {
    const label = tierLabel(tier);
    const count = Number(tier.count) || 0;
    const have = taken.get(label) || 0;
    if (have < count) return { label, left: count - have };
    // 이름이 같은 등수가 둘이면 앞의 것부터 채운다.
    taken.set(label, have - count);
  }
  return null;
}

module.exports = { tierLabel, tierParts, nextTier };
