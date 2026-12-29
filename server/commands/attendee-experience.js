'use strict';

// Attendee experience commands for the mobile landing shell:
//   lucky.assign      issue a personal lucky number to the ticket holder
//   lucky.config.save operator-managed lucky-number pool bounds (default 1..900)
//   lucky.preassign   operator batch pre-assignment before invitation messaging
//   roulette.spin     spin the mobile roulette for the ticket holder
//   roulette.config.save operator-managed named prize inventory + open/close/schedule
//   roulette.delete   remove one roulette with its spins (an event may have several; server/roulette-wheels.js)
//   vote.ranked       submit a selection vote (legacy: up to 5 teams, ranks optional)
//   vote.config.save  operator-managed exact pick count + open/close + results gate
//   vote.tally        operator-visible top-3 aggregation with explicit ties
//   team.save         operator-managed voting team (id/name/order)
//   draw.program.save operator-managed draw program slot (quota/eligibility/overlap/...)
//   draw.program.run  run a configured draw program slot (batched, 20 per run)
//   draw.spin.start   stage spin of a draw program shown on the venue board (no result; server/draw-spin.js)
//   draw.spin.cancel  stop that spin without a result
//   draw.reveal.next  reveal the next cell of a drawn name/number (first, last, then the middle; server/lucky-reveal.js)
//   draw.reveal.all   reveal every remaining cell at once
//   live.style.save   look of the live screens: one event default + an optional look per event, a roulette's phone page included (server/live-style.js)
//   live.run.save     the 라이브 진행 screen's order, current item and done items (console-only; server/live-run.js)
//
// State lives in the event workspace JSONB (luckyNumbers, rouletteResults,
// teams, votes, voteConfig, rouletteConfig, roulettes, luckyConfig, drawPrograms) so no
// schema migration is required. Existing draw.run/publish/display.set continue
// to own the big-screen draw output.
//
// Conservative defaults: every operator-controlled gate starts CLOSED or
// unconfigured, and a spin/vote/draw without valid setup is refused with a
// clear message instead of running on invented odds or silent exclusions.

const crypto = require('node:crypto');
const engagement = require('./engagement');
const { guardExpectedDisplay, rejectForgedDisplayCombo } = engagement;
const { scheduleInstant, rouletteSchedule } = require('../roulette-schedule');
const { WHEELS_MAX, wheelIdOf, wheelOf, wheelResults, madeWheels } = require('../roulette-wheels');
const { drawUniqueNumbers } = require('../lucky-number-draw');
const { getLuckyNumbers, luckyRange, luckyDigits } = require('../lucky-numbers');
const reveal = require('../lucky-reveal');
const liveStyle = require('../live-style');
const liveRun = require('../live-run');
const { contrastRatio } = require('../quiz-answer');
const { eulParticle } = require('../../apps/web/lib/korean-particle.cjs');
const { drawPool: sharedDrawPool } = require('../draw-eligibility');
const { tierLabel, nextTier } = require('../prize-tiers');
const { DRAW_SPIN_MAX_MS, storedDrawSpin, activeDrawSpin, displayShowsProgramDraw, programDrawOnAir } = require('../draw-spin');

const COMMANDS = new Set([
  'lucky.assign',
  'lucky.config.save',
  'lucky.config.save-reviewed',
  'lucky.preassign',
  'lucky.preassign-reviewed',
  'lucky.preassign-range-reviewed',
  'roulette.spin',
  'roulette.config.save',
  'roulette.config.save-reviewed',
  'roulette.delete',
  'vote.ranked',
  'vote.config.save',
  'vote.tally',
  'team.save',
  'draw.program.save',
  'draw.program.run',
  'draw.program.cancel-winner',
  'draw.program.delete',
  'draw.style.save',
  'draw.spin.start',
  'draw.spin.cancel',
  'draw.reveal.next',
  'draw.reveal.all',
  'live.style.save',
  'live.run.save',
]);

const GUEST_COMMANDS = new Set(['lucky.assign', 'roulette.spin', 'vote.ranked']);

const LEGACY_MAX_VOTE_PICKS = 5;
const MAX_VOTE_RANK = 3;
const VOTE_PICK_MIN = 1;
const VOTE_PICK_MAX = 20;
const VOTE_PICK_DEFAULT = 5;
const LUCKY_DEFAULT_MIN = 1;
const LUCKY_DEFAULT_MAX = 900;
const DRAW_RUN_BATCH = 20;
// The stage calls the number first; the name is revealed this long after the draw.
const DRAW_IDENTITY_DELAY_MS = 3000;
const ATTENDEE_STAGES = new Set(['READY', 'LIVE', 'ENDED']);

function list(value) {
  return Array.isArray(value) ? value : [];
}

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function clean(value, max = 500) {
  return String(value === undefined || value === null ? '' : value).trim().slice(0, max);
}

function requireText(ctx, value, label, max, field) {
  const text = ctx.clean(value, max);
  if (!text) throw ctx.fail(400, `${label}${eulParticle(label)} 입력하세요`, field);
  return text;
}

function requireFeature(ctx, feature) {
  if (!list(ctx.event.features).includes(feature)) throw ctx.fail(409, '이 행사에서는 쓰지 않는 기능입니다', feature);
}

function ensureAttendee(ctx) {
  const stage = String(ctx.event.stage || '').toUpperCase();
  if (!ATTENDEE_STAGES.has(stage)) throw ctx.fail(409, '현재 참여 콘텐츠를 이용할 수 없습니다');
  const person = ctx.participant;
  if (!person) throw ctx.fail(401, '티켓 링크를 확인하세요');
  const status = String(person.status || '').toUpperCase();
  if (status !== 'APPROVED') throw ctx.fail(403, '참가 확정 후 이용할 수 있습니다');
  return person;
}

function findModule(ctx, id) {
  const module = list(ctx.workspace.modules).find((item) => item && item.id === ctx.clean(id, 120));
  if (!module) throw ctx.fail(404, '참여 콘텐츠를 찾을 수 없습니다');
  return module;
}

// ---------------------------------------------------------------------------
// Lucky numbers
// ---------------------------------------------------------------------------

function assertReviewedLuckyRange(ctx, expected) {
  if (!expected || typeof expected !== 'object' || Array.isArray(expected) ||
      !Number.isSafeInteger(expected.min) || !Number.isSafeInteger(expected.max) ||
      expected.min < 1 || expected.min > expected.max || expected.max > 999999) {
    throw ctx.fail(400, '확인한 번호 범위를 다시 불러오세요', 'expectedRange');
  }
  const current = luckyRange(ctx.workspace);
  if (expected.min !== current.min || expected.max !== current.max) {
    throw ctx.fail(409, '번호 범위가 변경됐습니다. 최신 범위를 확인한 뒤 다시 진행하세요', 'expectedRange', 'LUCKY_RANGE_CHANGED');
  }
  return current;
}

function saveLuckyConfig(ctx, input) {
  requireFeature(ctx, 'draw');
  if (ctx.command === 'lucky.config.save-reviewed') assertReviewedLuckyRange(ctx, input.expectedRange);
  const old = object(ctx.workspace.luckyConfig);
  const rawMin = input.min === undefined || input.min === null || input.min === ''
    ? (old.min ?? LUCKY_DEFAULT_MIN)
    : Number(input.min);
  const rawMax = input.max === undefined || input.max === null || input.max === ''
    ? (old.max ?? LUCKY_DEFAULT_MAX)
    : Number(input.max);
  if (!Number.isInteger(rawMin) || !Number.isInteger(rawMax) || rawMin < 1 || rawMax < rawMin || rawMax > 999999) {
    throw ctx.fail(400, '럭키번호 범위를 1 이상의 정수로 입력하세요 (최소 ≤ 최대)', 'min');
  }
  // Issued numbers are immutable: shrinking the pool below an issued number
  // would orphan it, so the operator must keep every issued number covered.
  const issued = getLuckyNumbers(ctx.workspace).map((item) => item && item.number).filter(Number.isInteger);
  const outside = issued.filter((number) => number < rawMin || number > rawMax).length;
  if (outside > 0) {
    throw ctx.fail(409, `새 범위 밖에 이미 발급된 번호가 ${outside}개 있어 범위를 바꿀 수 없습니다`);
  }
  ctx.workspace.luckyConfig = { min: rawMin, max: rawMax };
  return { body: { luckyConfig: { ...ctx.workspace.luckyConfig } } };
}

// Atomic batch pre-assignment: the whole command runs in one transaction, so
// either every listed participant gets a number or none does. Invitation
// messaging must run only after this succeeds (message.retry refuses a
// {{럭키번호}} campaign while any recipient still lacks a number).
function preassignLuckyNumbers(ctx, input) {
  requireFeature(ctx, 'draw');
  const rawIds = Array.isArray(input.participantIds) ? input.participantIds : [];
  const ids = [...new Set(rawIds.map((id) => clean(id, 120)).filter(Boolean))];
  if (!ids.length || ids.length > 5000) {
    throw ctx.fail(400, '번호를 배정할 참가자를 1~5000명으로 선택하세요', 'participantIds');
  }
  const rangeReviewed = ctx.command === 'lucky.preassign-range-reviewed';
  const reviewed = ctx.command === 'lucky.preassign-reviewed' || rangeReviewed;
  if (reviewed && (rawIds.length !== ids.length || rawIds.some((id) => typeof id !== 'string' || id !== clean(id, 120)))) {
    throw ctx.fail(400, '확인한 참가자 명단을 다시 불러오세요', 'participantIds');
  }
  const byId = new Map();
  if (reviewed) {
    for (const person of list(ctx.workspace.participants)) {
      if (!person || typeof person.id !== 'string') continue;
      const matches = byId.get(person.id) || [];
      matches.push(person); byId.set(person.id, matches);
    }
  }
  const people = ids.map((id) => {
    const matches = reviewed ? byId.get(id) || [] : null;
    const person = reviewed ? (matches.length === 1 ? matches[0] : null) : list(ctx.workspace.participants).find((item) => item && item.id === id) || null;
    if (reviewed && (!person || String(person.status || '').toUpperCase() !== 'APPROVED' ||
      (person.revoked != null && person.revoked !== false) || (person.cancelled != null && person.cancelled !== false))) {
      throw ctx.fail(409, '참가자 상태가 변경됐거나 확인할 수 없습니다. 최신 명단을 확인한 뒤 다시 배정하세요', 'participantIds', 'LUCKY_TARGET_CHANGED');
    }
    if (!person || person.cancelled === true || String(person.status || '').toUpperCase() === 'CANCELLED') {
      throw ctx.fail(404, '발송 가능한 참가자를 찾을 수 없습니다', 'participantIds');
    }
    return person;
  });
  const range = rangeReviewed ? assertReviewedLuckyRange(ctx, input.expectedRange) : luckyRange(ctx.workspace);
  const numbers = getLuckyNumbers(ctx.workspace);
  const taken = new Set(numbers.map((item) => item && item.number).filter(Number.isInteger));
  const needy = people.filter((person) => !numbers.some((item) => item && item.participantId === person.id));
  const size = range.max - range.min + 1;
  const occupied = [...taken].filter(number => number >= range.min && number <= range.max).length;
  if (occupied + needy.length > size) {
    throw ctx.fail(
      409,
      `번호가 ${occupied + needy.length - size}개 부족합니다. 번호 범위를 먼저 넓히세요`,
      'participantIds'
    );
  }
  const assigned = drawUniqueNumbers(range, taken, needy.length);
  if (!assigned) throw ctx.fail(409, '번호가 소진되었습니다. 번호 범위를 먼저 넓히세요', 'participantIds');
  const entries = needy.map((person, index) => {
    const entry = { participantId: person.id, number: assigned[index], at: ctx.now, preassigned: true };
    numbers.push(entry);
    return { participantId: person.id, number: entry.number };
  });
  ctx.workspace.luckyNumbers = numbers;
  return { body: { assigned: entries, skipped: people.length - needy.length, range: { min: range.min, max: range.max } } };
}

function assignLuckyNumber(ctx) {
  requireFeature(ctx, 'draw');
  const person = ensureAttendee(ctx);
  const numbers = getLuckyNumbers(ctx.workspace);
  const existing = numbers.find((item) => item && item.participantId === person.id);
  if (existing) return { body: { lucky: { number: existing.number, at: existing.at } } };
  const range = luckyRange(ctx.workspace);
  const taken = new Set(numbers.map((item) => item && item.number).filter(Number.isInteger));
  const assigned = drawUniqueNumbers(range, taken, 1);
  if (!assigned) throw ctx.fail(409, '번호가 소진되었습니다. 운영자에게 문의하세요');
  const entry = { participantId: person.id, number: assigned[0], at: ctx.now };
  numbers.push(entry);
  ctx.workspace.luckyNumbers = numbers;
  return { body: { lucky: { number: entry.number, at: entry.at } } };
}

// ---------------------------------------------------------------------------
// Roulette (mobile, independent of stage draw programs)
// ---------------------------------------------------------------------------

function rouletteStatus() {
  return '룰렛은 특정 시간에 운영됩니다. 시작 안내를 확인하세요';
}

function rouletteUsedCounts(results) {
  const used = new Map();
  for (const item of list(results)) {
    if (!item || typeof item.prizeId !== 'string') continue;
    used.set(item.prizeId, (used.get(item.prizeId) || 0) + 1);
  }
  return used;
}

function rouletteRemaining(config, results) {
  const used = rouletteUsedCounts(results);
  return list(config.prizes).map((prize) => ({
    prize,
    remaining: prize.quantity === null ? null : Math.max(0, Number(prize.quantity) - (used.get(prize.id) || 0)),
  }));
}

// The single selectability rule shared by save-OPEN validation, spin, and
// the public rouletteView.open projection. A finite prize is selectable
// while stock remains (explicit weight, when configured, replaces the
// remaining-count weight; 0 pauses it). An unlimited prize carries no
// stock, so its explicit positive weight IS its policy — there is no
// invented fallback share.
function rouletteEffectiveWeight(prize, usedCount) {
  if (!prize || typeof prize.id !== 'string') return 0;
  if (prize.quantity === null) {
    return Number.isInteger(prize.weight) && prize.weight > 0 ? prize.weight : 0;
  }
  const remaining = Number(prize.quantity) - usedCount;
  if (!Number.isFinite(remaining) || remaining <= 0) return 0;
  if (prize.weight === null || prize.weight === undefined) return remaining;
  return Number.isInteger(prize.weight) && prize.weight >= 0 ? prize.weight : 0;
}

// Which roulette a write is about: `id` names one made since several are
// allowed, no id is the event's original one, `create` starts a new one.
// `stored` is the raw row, `version` guards against a concurrent change.
function rouletteTarget(ctx, input, creating) {
  const id = creating ? clean(ctx.makeId('roulette'), 120) : clean(input.id, 120);
  const wheel = creating ? null : wheelOf(ctx.workspace, id);
  if (id && !creating && !wheel) throw ctx.fail(404, '룰렛을 찾을 수 없습니다. 화면을 새로 고쳐 확인하세요', 'id', 'ROULETTE_NOT_FOUND');
  const stored = wheel ? wheel.config : {};
  const kept = id ? stored.version : ctx.workspace.rouletteConfigVersion;
  const version = kept === undefined ? 0 : kept;
  if (!Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER) {
    throw ctx.fail(409, '룰렛 설정 버전을 확인할 수 없습니다. 운영자에게 문의하세요', 'expectedVersion', 'ROULETTE_VERSION_INVALID');
  }
  return { id, stored, version };
}

function guardRouletteVersion(ctx, input, version) {
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0) {
    throw ctx.fail(400, '확인한 룰렛 설정을 다시 불러오세요', 'expectedVersion');
  }
  if (input.expectedVersion !== version) {
    throw ctx.fail(409, '다른 작업에서 룰렛 설정이 변경되었습니다. 최신 설정을 확인하세요', 'expectedVersion', 'ROULETTE_CONFIG_CHANGED');
  }
}

const showsRoulette = (id) => (shown) => shown.type === 'roulette' && wheelIdOf(shown.rouletteId) === id;

function saveRouletteConfig(ctx, input) {
  requireFeature(ctx, 'draw');
  const creating = input.create === true;
  if (creating && clean(input.id, 120)) throw ctx.fail(400, '새 룰렛인지 고칠 룰렛인지 확인하세요', 'id');
  if (creating && madeWheels(ctx.workspace).length >= WHEELS_MAX) {
    throw ctx.fail(409, `룰렛은 한 행사에 ${WHEELS_MAX}개까지 만들 수 있습니다. 쓰지 않는 룰렛을 지운 뒤 다시 만드세요`, 'create', 'ROULETTE_LIMIT');
  }
  const { id: wheelId, stored: old, version } = rouletteTarget(ctx, input, creating);
  if (ctx.command === 'roulette.config.save-reviewed') guardRouletteVersion(ctx, input, version);
  // The original roulette may have no name (it was the only one); every one made since has its own.
  const name = input.name === undefined && !creating ? clean(old.name, 80) : requireText(ctx, input.name, '룰렛 이름', 80, 'name');
  const rawPrizes = input.prizes === undefined ? old.prizes : input.prizes;
  const oldById = new Map(list(old.prizes).map((prize) => [String(prize && prize.id), prize]));
  if (!Array.isArray(rawPrizes) || !rawPrizes.length || rawPrizes.length > 20) {
    throw ctx.fail(400, '룰렛 상품을 1~20개로 등록하세요', 'prizes');
  }
  const prizes = rawPrizes.map((raw, index) => {
    const source = object(raw);
    const label = clean(source.label, 80);
    if (!label) throw ctx.fail(400, `상품 ${index + 1}의 이름을 입력하세요`, 'prizes');
    let quantity;
    if (source.quantity === undefined || source.quantity === '') {
      throw ctx.fail(400, `상품 ${index + 1}의 수량을 입력하세요 (무제한은 null)`, 'prizes');
    }
    if (source.quantity === null) {
      // Unlimited means "never depletes", nothing more: without an explicit
      // positive weight there is no defined chance, so the prize is invalid
      // rather than silently assigned a house share.
      quantity = null;
    } else {
      quantity = Number(source.quantity);
      if (!Number.isInteger(quantity) || quantity < 0 || quantity > 100000) {
        throw ctx.fail(400, `상품 ${index + 1}의 수량을 0~100000으로 입력하세요`, 'prizes');
      }
    }
    let weight = null;
    if (source.weight !== undefined && source.weight !== null && source.weight !== '') {
      weight = Number(source.weight);
      if (!Number.isInteger(weight) || weight < 0 || weight > 1000000) {
        throw ctx.fail(400, `상품 ${index + 1}의 가중치를 확인하세요`, 'prizes');
      }
    }
    if (quantity === null && !(Number.isInteger(weight) && weight > 0)) {
      throw ctx.fail(400, `무제한 상품은 가중치를 1 이상으로 입력하세요: ${label}`, 'prizes');
    }
    const id = clean(source.id, 120) || `prize-${index + 1}`;
    let noReward;
    if (source.noReward === undefined) {
      const previous = oldById.get(id);
      noReward = Boolean(previous && previous.noReward);
    } else if (typeof source.noReward === 'boolean') {
      noReward = source.noReward;
    } else {
      throw ctx.fail(400, `상품 ${index + 1}의 지급 여부를 확인하세요`, 'prizes');
    }
    return { id, label, quantity, weight, ...(noReward ? { noReward: true } : {}) };
  });
  if (new Set(prizes.map((prize) => prize.id)).size !== prizes.length) {
    throw ctx.fail(400, '상품 ID가 중복되었습니다', 'prizes');
  }
  const status = clean(input.status, 16).toUpperCase() || old.status || 'DRAFT';
  if (!['DRAFT', 'OPEN', 'CLOSED'].includes(status)) {
    throw ctx.fail(400, '룰렛 상태를 선택하세요', 'status');
  }
  const startsAt = input.startsAt === undefined ? (old.startsAt ?? null) : (clean(input.startsAt, 64) || null);
  const endsAt = input.endsAt === undefined ? (old.endsAt ?? null) : (clean(input.endsAt, 64) || null);
  for (const key of ['startsAt', 'endsAt']) {
    const value = key === 'startsAt' ? startsAt : endsAt;
    if (value !== null && !Number.isFinite(scheduleInstant(value))) {
      throw ctx.fail(400, '룰렛 운영 시간과 시간대를 확인하세요', key);
    }
  }
  if (startsAt && endsAt && scheduleInstant(startsAt) >= scheduleInstant(endsAt)) {
    throw ctx.fail(400, '종료 시간은 시작 이후여야 합니다', 'endsAt');
  }
  const results = wheelResults(ctx.workspace, wheelId);
  const oldPrizes = list(old.prizes);
  if (oldPrizes.length && results.length) {
    // Issued spins pin prize identity: result rows and reward entitlements
    // reference prize IDs, and tiers are positional, so removing, adding,
    // reordering, or renaming a prize would silently remap or orphan
    // someone's persisted result. Stock, weights, status, and schedule stay
    // editable; structure does not. Rows that never had a config (genuinely
    // legacy) skip this: oldPrizes is empty for them.
    const oldIds = oldPrizes.map((prize) => String(prize && prize.id));
    const newIds = prizes.map((prize) => prize.id);
    const removed = oldPrizes.find((prize) => !newIds.includes(String(prize && prize.id)));
    if (removed) {
      throw ctx.fail(409, `이미 럭키드로우 결과가 있어 상품을 삭제할 수 없습니다: ${String(removed.label || '')}`);
    }
    const added = prizes.find((prize) => !oldIds.includes(prize.id));
    if (added) {
      throw ctx.fail(409, `이미 럭키드로우 결과가 있어 상품을 추가할 수 없습니다: ${added.label}`);
    }
    if (newIds.some((prizeId, index) => prizeId !== oldIds[index])) {
      throw ctx.fail(409, '이미 럭키드로우 결과가 있어 상품 순서를 변경할 수 없습니다');
    }
    const renamed = prizes.find((prize, index) => prize.label !== String(oldPrizes[index] && oldPrizes[index].label));
    if (renamed) {
      throw ctx.fail(409, '이미 럭키드로우 결과가 있어 상품 이름을 변경할 수 없습니다');
    }
    const noRewardChanged = prizes.find((prize, index) => Boolean(prize.noReward) !== Boolean(oldPrizes[index] && oldPrizes[index].noReward));
    if (noRewardChanged) {
      throw ctx.fail(409, `이미 럭키드로우 결과가 있어 지급 여부를 변경할 수 없습니다: ${noRewardChanged.label}`);
    }
  }
  const used = rouletteUsedCounts(results);
  const selectable = prizes.some((prize) =>
    rouletteEffectiveWeight(prize, used.get(prize.id) || 0) > 0
  );
  if (status === 'OPEN' && !selectable) {
    throw ctx.fail(400, '운영하려면 추첨 가능한 상품이 1개 이상 필요합니다', 'prizes');
  }
  // Shrinking finite inventory below already-persisted results would
  // retroactively void someone's result, so it is refused instead of
  // silently applied. (Removal bypass of this rule is closed by the
  // structural freeze above.)
  for (const prize of prizes) {
    if (prize.quantity === null) continue;
    const usedCount = results.filter((item) => item && item.prizeId === prize.id).length;
    if (usedCount > prize.quantity) {
      throw ctx.fail(409, `이미 나온 결과(${usedCount}건)보다 적게 줄일 수 없습니다: ${prize.label}`);
    }
  }
  const config = { ...(name ? { name } : {}), prizes, status, startsAt, endsAt };
  if (wheelId) {
    const row = { id: wheelId, version: version + 1, ...config };
    const rows = list(ctx.workspace.roulettes);
    ctx.workspace.roulettes = creating ? [...rows, row] : rows.map((item) => (item === old ? row : item));
  } else {
    ctx.workspace.rouletteConfig = config;
    ctx.workspace.rouletteConfigVersion = version + 1;
  }
  // 닫은 룰렛의 참여 안내는 TV에 남기지 않는다. 다른 룰렛을 띄운 TV는 그대로 둔다.
  if (status !== 'OPEN') engagement.lowerFromScreens(ctx, showsRoulette(wheelId));
  const remaining = rouletteRemaining(config, results).map(({ prize, remaining: left }) => ({
    prizeId: prize.id,
    label: prize.label,
    quantity: prize.quantity,
    remaining: left,
  }));
  return {
    body: { ...(wheelId ? { rouletteId: wheelId } : {}), rouletteConfig: { ...config }, rouletteConfigVersion: version + 1, remaining },
    ...(name ? { auditDetail: name } : {}),
  };
}

// 룰렛 하나를 지운다. 돌린 기록도 함께 사라지고, 이미 만든 경품 지급 기록은 남는다(럭키드로우를 지울 때와 같은 규칙).
// 화면에 띄워 둔 것·열려 있는 것도 지울 수 있다: 같은 명령 안에서 화면과 참가자 휴대폰에서 내린다.
function deleteRoulette(ctx, input) {
  const { id, stored, version } = rouletteTarget(ctx, input, false);
  if (!madeWheels(ctx.workspace).some((wheel) => wheel.id === id)) throw ctx.fail(404, '룰렛을 찾을 수 없습니다. 화면을 새로 고쳐 확인하세요', 'id', 'ROULETTE_NOT_FOUND');
  guardRouletteVersion(ctx, input, version);
  const name = clean(stored.name, 80) || '룰렛';
  const wasOpen = stored.status === 'OPEN';
  const spins = wheelResults(ctx.workspace, id).length;
  const lowered = engagement.lowerFromScreens(ctx, showsRoulette(id));
  const spotlight = engagement.currentSpotlight(ctx.workspace);
  if (spotlight && spotlight.kind === 'roulette' && wheelIdOf(spotlight.rouletteId) === id) delete ctx.workspace.attendeeSpotlight;
  ctx.workspace.rouletteResults = list(ctx.workspace.rouletteResults).filter((item) => !(item && wheelIdOf(item.rouletteId) === id));
  if (id) {
    ctx.workspace.roulettes = list(ctx.workspace.roulettes).filter((item) => item !== stored);
  } else {
    // The original one leaves an empty seat; its version keeps rising so an older screen cannot bring it back.
    ctx.workspace.rouletteConfig = { prizes: [], status: 'CLOSED', startsAt: null, endsAt: null };
    ctx.workspace.rouletteConfigVersion = version + 1;
  }
  liveStyle.pruneLiveStyle(ctx.workspace);
  const ended = [lowered.main || lowered.screens ? '화면에서 내림' : '', wasOpen ? '진행 종료' : ''].filter(Boolean);
  return { body: { removed: { id, spins }, lowered }, auditDetail: `${name} 삭제${ended.length ? ` (${ended.join('·')})` : ''}` };
}

function pickPrizeByRemaining(entries) {
  // Every entry carries its explicit effective weight (remaining-count
  // derivation or operator-configured policy). No invented shares: a prize
  // with no selectable weight never reaches this table.
  const total = entries.reduce((sum, entry) => sum + Math.max(0, entry.weight), 0);
  if (total <= 0) return null;
  let roll = crypto.randomInt(total);
  for (let index = 0; index < entries.length; index += 1) {
    roll -= Math.max(0, entries[index].weight);
    if (roll < 0) return entries[index];
  }
  return entries[entries.length - 1];
}

// Whether this wheel can be spun right now, and what comes out. The phone and the TV draw from the same rules and the same stock.
function pickFromWheel(ctx, wheel, results) {
  if (!wheel || wheel.config.status !== 'OPEN') throw ctx.fail(409, rouletteStatus());
  const { config } = wheel;
  const schedule = rouletteSchedule(config);
  if (!schedule.valid) throw ctx.fail(409, '룰렛 운영 시간을 확인하고 있습니다. 현장 운영자에게 문의하세요');
  const nowMs = Date.parse(ctx.now);
  if (schedule.start !== null && nowMs < schedule.start) throw ctx.fail(409, rouletteStatus());
  if (schedule.end !== null && nowMs > schedule.end) throw ctx.fail(409, '룰렛 운영이 종료되었습니다');
  const used = rouletteUsedCounts(results);
  const entries = rouletteRemaining(config, results)
    .map(({ prize, remaining }) => ({
      prize,
      remaining,
      weight: rouletteEffectiveWeight(prize, used.get(prize.id) || 0),
    }))
    .filter((entry) => entry.weight > 0);
  const picked = entries.length ? pickPrizeByRemaining(entries) : null;
  if (!picked) throw ctx.fail(409, '경품이 모두 소진되었습니다. 운영자에게 문의하세요');
  const tier = list(config.prizes).findIndex((prize) => prize && prize.id === picked.prize.id) + 1;
  return { prize: picked.prize, tier };
}

function spinRoulette(ctx) {
  requireFeature(ctx, 'draw');
  const person = ensureAttendee(ctx);
  // Each roulette is spun once by a person: the results, the stock and the
  // rules below are those of the one the request names (none = the original).
  const wheelId = clean(object(ctx.input).rouletteId, 120);
  const wheel = wheelOf(ctx.workspace, wheelId);
  if (wheelId && !wheel) throw ctx.fail(404, '룰렛을 찾을 수 없습니다. 프로그램 화면에서 다시 확인해 주세요', 'rouletteId', 'ROULETTE_NOT_FOUND');
  const results = wheelResults(ctx.workspace, wheelId);
  // A persisted result is replayed even after closing: closing stops new
  // spins, it never voids a result the participant already saw.
  const previous = results.find((item) => item && item.participantId === person.id);
  if (previous) {
    return {
      body: {
        roulette: {
          tier: previous.tier,
          label: previous.label,
          at: previous.at,
          ...(previous.rewardId ? { rewardId: previous.rewardId } : {}),
          ...(previous.noReward === true ? { noReward: true } : {}),
          ...(wheelId ? { rouletteId: wheelId } : {}),
        },
      },
    };
  }
  const { prize, tier } = pickFromWheel(ctx, wheel, results);
  // A noReward slot is a normal spin (probability, counts, idempotency, and
  // post-close replay all apply) that mints no reward entitlement and
  // returns no rewardId. Only the explicit flag selects this path: names
  // like '꽝' never imply it.
  const isNoReward = Boolean(prize.noReward);
  const rewardId = `roulette-${ctx.commandId}`;
  if (!isNoReward) {
    if (!Array.isArray(ctx.workspace.rewards)) ctx.workspace.rewards = [];
    if (!ctx.workspace.rewards.some((item) => item && item.id === rewardId)) {
      ctx.workspace.rewards.push({
        id: rewardId,
        participantId: person.id,
        name: prize.label,
        method: 'ONSITE',
        status: 'READY',
        at: ctx.now,
        code: '',
        claim: null,
        source: { kind: 'roulette', prizeId: prize.id, ...(wheelId ? { rouletteId: wheelId } : {}) },
      });
    }
  }
  const result = {
    participantId: person.id,
    prizeId: prize.id,
    tier,
    label: prize.label,
    at: ctx.now,
    ...(isNoReward ? { noReward: true } : { rewardId }),
    ...(wheelId ? { rouletteId: wheelId } : {}),
  };
  ctx.workspace.rouletteResults = [...list(ctx.workspace.rouletteResults), result];
  return {
    body: {
      roulette: {
        tier: result.tier, label: result.label, at: result.at,
        ...(isNoReward ? { noReward: true } : { rewardId }), ...(wheelId ? { rouletteId: wheelId } : {}),
      },
    },
  };
}

// The roulette spun on the TV itself (server/commands/screen-press.js): whoever stands in front of it plays, so there is no
// person, no entitlement and no once-per-person rule. The result takes from the same stock and freezes the wheel like any other.
function spinRouletteOnStage(ctx, wheelId, screenId) {
  requireFeature(ctx, 'draw');
  const wheel = wheelOf(ctx.workspace, wheelId);
  if (!wheel) throw ctx.fail(404, '룰렛을 찾을 수 없습니다', 'rouletteId', 'ROULETTE_NOT_FOUND');
  const { prize, tier } = pickFromWheel(ctx, wheel, wheelResults(ctx.workspace, wheel.id));
  ctx.workspace.rouletteResults = [...list(ctx.workspace.rouletteResults), {
    participantId: null,
    stage: true,
    screenId,
    prizeId: prize.id,
    tier,
    label: prize.label,
    at: ctx.now,
    ...(prize.noReward ? { noReward: true } : {}),
    ...(wheel.id ? { rouletteId: wheel.id } : {}),
  }];
  return { name: wheel.name, label: prize.label };
}

// ---------------------------------------------------------------------------
// Voting
// ---------------------------------------------------------------------------

function getTeams(workspace) {
  return Array.isArray(workspace.teams) ? workspace.teams : [];
}

function getVoteConfig(workspace) {
  const config = workspace.voteConfig;
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  return config;
}

function saveVoteConfig(ctx, input) {
  requireFeature(ctx, 'poll');
  const old = getVoteConfig(ctx.workspace) || {};
  const rawCount = input.pickCount === undefined || input.pickCount === null || input.pickCount === ''
    ? (old.pickCount ?? VOTE_PICK_DEFAULT)
    : Number(input.pickCount);
  if (!Number.isInteger(rawCount) || rawCount < VOTE_PICK_MIN || rawCount > VOTE_PICK_MAX) {
    throw ctx.fail(400, `선택 수를 ${VOTE_PICK_MIN}에서 ${VOTE_PICK_MAX} 사이로 입력하세요`, 'pickCount');
  }
  const status = clean(input.status, 16).toUpperCase() || old.status || 'CLOSED';
  if (!['OPEN', 'CLOSED'].includes(status)) {
    throw ctx.fail(400, '투표 상태를 선택하세요', 'status');
  }
  if (list(ctx.workspace.votes).length && rawCount !== (old.pickCount ?? VOTE_PICK_DEFAULT)) {
    throw ctx.fail(409, '투표가 시작되어 선택 수를 변경할 수 없습니다');
  }
  const resultsPublished = input.resultsPublished === undefined ? (old.resultsPublished === true) : input.resultsPublished === true;
  // 무엇을 묻는 투표인지(선택). 정하지 않은 예전 투표는 「팀 투표」로 보인다.
  const title = input.title === undefined ? clean(old.title, 80) : clean(input.title, 80);
  ctx.workspace.voteConfig = { pickCount: rawCount, status, resultsPublished, ...(title ? { title } : {}) };
  // 결과를 공개하지 않고 닫으면 TV에 보일 것이 없으므로 내린다.
  if (status !== 'OPEN' && !resultsPublished) engagement.lowerFromScreens(ctx, (shown) => shown.type === 'vote');
  return { body: { voteConfig: { ...ctx.workspace.voteConfig } } };
}

function saveTeam(ctx, input) {
  requireFeature(ctx, 'poll');
  const id = clean(input.id || ctx.makeId('team'), 120);
  if (!id) throw ctx.fail(400, '팀을 확인하세요', 'id');
  const name = requireText(ctx, input.name, '팀 이름', 80, 'name');
  const order = input.order === undefined || input.order === null || input.order === ''
    ? getTeams(ctx.workspace).length + 1
    : Number(input.order);
  if (!Number.isInteger(order) || order < 0 || order > 1000) {
    throw ctx.fail(400, '팀 순서를 확인하세요', 'order');
  }
  if (list(ctx.workspace.votes).length) {
    throw ctx.fail(409, '투표가 시작되어 팀을 변경할 수 없습니다');
  }
  const teams = getTeams(ctx.workspace);
  if (teams.some((team) => team && team.id !== id && team.name === name)) {
    throw ctx.fail(400, '같은 이름의 팀이 있습니다', 'name');
  }
  const old = teams.find((team) => team && team.id === id);
  const team = { id, name, order };
  if (old) Object.assign(old, team);
  else teams.push(team);
  teams.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  ctx.workspace.teams = teams;
  return { body: { team } };
}

// Votes are selections, never voter-assigned rankings: ranks 1..3 on the
// result board are decided by total selections. A rank may still ride along
// for compatibility, but it is never required and never decides the outcome.
function validateRankedVote(ctx, input, teams, exactCount) {
  const rawPicks = Array.isArray(input.picks) ? input.picks : [];
  const maxCount = exactCount === null ? LEGACY_MAX_VOTE_PICKS : exactCount;
  if (!rawPicks.length || rawPicks.length > maxCount) {
    throw ctx.fail(400, `투표는 1~${maxCount}팀을 선택해야 합니다`, 'picks');
  }
  if (exactCount !== null && rawPicks.length !== exactCount) {
    throw ctx.fail(400, `투표는 ${exactCount}팀을 선택해야 합니다`, 'picks');
  }
  const teamIds = new Set();
  const ranks = new Set();
  const picks = [];
  for (const raw of rawPicks) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const teamId = clean(source.teamId, 120);
    if (!teamId) throw ctx.fail(400, '팀을 선택하세요', 'picks');
    if (!teams.some((team) => team && team.id === teamId)) {
      throw ctx.fail(404, '존재하지 않는 팀입니다', 'picks');
    }
    if (teamIds.has(teamId)) throw ctx.fail(400, '중복된 팀을 선택할 수 없습니다', 'picks');
    teamIds.add(teamId);
    const pick = { teamId };
    if (source.rank !== undefined && source.rank !== null && source.rank !== '') {
      const rank = Number(source.rank);
      if (!Number.isInteger(rank) || rank < 1 || rank > MAX_VOTE_RANK) {
        throw ctx.fail(400, `순위는 1~${MAX_VOTE_RANK} 사이여야 합니다`, 'picks');
      }
      if (ranks.has(rank)) throw ctx.fail(400, '같은 순위는 한 번만 선택할 수 있습니다', 'picks');
      ranks.add(rank);
      pick.rank = rank;
    }
    picks.push(pick);
  }
  return picks;
}

function submitRankedVote(ctx, input) {
  requireFeature(ctx, 'poll');
  const person = ensureAttendee(ctx);
  const teams = getTeams(ctx.workspace);
  if (!teams.length) throw ctx.fail(409, '투표 대상이 없습니다');
  const votes = Array.isArray(ctx.workspace.votes) ? ctx.workspace.votes : [];
  if (votes.some((item) => item && item.participantId === person.id)) {
    throw ctx.fail(409, '이미 투표하셨습니다');
  }
  const config = getVoteConfig(ctx.workspace);
  if (config) {
    if (config.status !== 'OPEN') throw ctx.fail(409, '투표 기간이 아닙니다. 운영 안내를 확인하세요');
  }
  const exactCount = config ? config.pickCount : null;
  const picks = validateRankedVote(ctx, input, teams, exactCount);
  const vote = {
    id: ctx.commandId,
    participantId: person.id,
    picks,
    at: ctx.now,
  };
  votes.push(vote);
  ctx.workspace.votes = votes;
  return { status: 201, body: { vote: { id: vote.id, picks: vote.picks, at: vote.at } } };
}

function tallyVotes(teams, votes) {
  const counts = new Map();
  for (const vote of list(votes)) {
    if (!vote || !Array.isArray(vote.picks)) continue;
    for (const pick of vote.picks) {
      if (!pick || typeof pick.teamId !== 'string') continue;
      counts.set(pick.teamId, (counts.get(pick.teamId) || 0) + 1);
    }
  }
  const rows = list(teams)
    .filter((team) => team && typeof team.id === 'string')
    .map((team) => ({
      teamId: team.id,
      name: String(team.name || ''),
      order: Number(team.order) || 0,
      selections: counts.get(team.id) || 0,
    }))
    .sort((a, b) => b.selections - a.selections || a.order - b.order || (a.name < b.name ? -1 : 1));
  // Competition ranking with explicit ties: teams on equal selections share
  // one rank and are flagged, and the following rank skips. No silent
  // tie-break is ever invented — a tie stays visible as a tie.
  const results = [];
  let rank = 0;
  let previousSelections = null;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (previousSelections === null || row.selections !== previousSelections) {
      rank = index + 1;
      previousSelections = row.selections;
    }
    results.push({ ...row, rank });
  }
  const tiedSelections = new Set(
    results
      .map((row) => row.selections)
      .filter((selections, index, all) => all.indexOf(selections) !== index)
  );
  for (const row of results) row.tied = tiedSelections.has(row.selections);
  return {
    results,
    top3: results.filter((row) => row.rank <= 3),
    totalVotes: list(votes).length,
  };
}

function tallyVoteResults(ctx) {
  requireFeature(ctx, 'poll');
  const teams = getTeams(ctx.workspace);
  if (!teams.length) throw ctx.fail(409, '투표 대상이 없습니다');
  const tally = tallyVotes(teams, ctx.workspace.votes);
  const config = getVoteConfig(ctx.workspace);
  return { body: { ...tally, published: config ? config.resultsPublished === true : true } };
}

// ---------------------------------------------------------------------------
// Stage draw programs (PERSON and COMPANY/GROUP eligibility)
// ---------------------------------------------------------------------------

function getDrawPrograms(workspace) {
  return Array.isArray(workspace.drawPrograms) ? workspace.drawPrograms : [];
}

function drawProgramRevision(program) {
  return Number.isSafeInteger(program?.revision) && program.revision >= 0 ? program.revision : 0;
}

function cleanStringList(value, maxItems, maxLength) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) return null;
  const items = [...new Set(value.map((item) => clean(item, maxLength)).filter(Boolean))];
  if (items.length > maxItems) return null;
  return items;
}

// Winners stay in place after a cancel (never removed): the quota math, the
// redraw exclusion and the venue-screen mirror all read the same rows. A
// cancelled row counts as drawn-but-void: excluded from redraws, freed from
// the quota, struck through in the console, hidden on stage and phones.
function activeDrawWinners(program) {
  return list(program && program.winners).filter((winner) => winner && !winner.cancelled);
}

// 새 추첨이 쓸 무대 하나를 같은 트랜잭션에서 만든다(하나씩 묻기 팝업: 이름·대상·상품을 답하면 저장 한 번에 끝난다).
// 응모한 사람 중에서 뽑는 추첨은 응모를 따로 받아야 하므로 자기만의 응모 프로그램을 갖는다.
async function createDrawModule(ctx, title, entry) {
  const made = await engagement.apply({ ...ctx, command: 'module.save', input: { type: 'draw', title, ...(entry ? { entryMode: 'ENTRY' } : {}) } });
  return made.body.module.id;
}

async function saveDrawProgram(ctx, input) {
  requireFeature(ctx, 'draw');
  const id = clean(input.id || ctx.makeId('drawprog'), 120);
  if (!id) throw ctx.fail(400, '럭키드로우 프로그램을 확인하세요', 'id');
  const status = clean(input.status, 16).toUpperCase() || undefined;
  if (status !== undefined && !['DRAFT', 'OPEN', 'CLOSED'].includes(status)) {
    throw ctx.fail(400, '프로그램 상태를 선택하세요', 'status');
  }
  const programs = getDrawPrograms(ctx.workspace);
  const old = programs.find((item) => item && item.id === id);
  const started = Boolean(old && old.winners && old.winners.length);
  // After the first draw the configuration is frozen, but operations are
  // not: the operator may close/reopen a partial program (status) and
  // explicitly publish/unpublish its results (published). Anything else must
  // be omitted or byte-identical, never silently rewritten.
  function unchanged(label, field, normalize) {
    if (input[field] === undefined) return old ? old[field] : undefined;
    const nextValue = normalize(input[field]);
    const same = JSON.stringify(nextValue) === JSON.stringify(old ? old[field] : undefined);
    if (started && !same) throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
    return nextValue;
  }
  // Existing slots (started or not) default omitted config fields to stored
  // values before validating: a status/publication-only save carries no
  // config. Explicit empty/invalid values still reject, and new slots still
  // require every field. Started slots additionally freeze any difference.
  const name = !old
    ? requireText(ctx, input.name, '럭키드로우 이름', 80, 'name')
    : unchanged('럭키드로우 이름', 'name', (value) => requireText(ctx, value, '럭키드로우 이름', 80, 'name'));
  const quota = (() => {
    if (input.quota === undefined || input.quota === null || input.quota === '') {
      if (!old) throw ctx.fail(400, '당첨 인원을 1~10000명으로 입력하세요', 'quota');
      return old.quota;
    }
    const value = Number(input.quota);
    if (!Number.isInteger(value) || value < 1 || value > 10000) {
      throw ctx.fail(400, '당첨 인원을 1~10000명으로 입력하세요', 'quota');
    }
    if (started && value !== old.quota) throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
    return value;
  })();
  const moduleId = !old && input.newModule === true
    ? await createDrawModule(ctx, name, input.requireEntry === true)
    : clean(input.moduleId, 120) || (old ? old.moduleId : '');
  if (!moduleId) throw ctx.fail(400, '럭키드로우 프로그램을 선택하세요', 'moduleId');
  if (started && moduleId !== old.moduleId) throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
  const module = findModule(ctx, moduleId);
  if (module.type !== 'draw') throw ctx.fail(400, '럭키드로우 프로그램을 선택하세요', 'moduleId');
  const eligibility = (() => {
    const value = clean(input.eligibility, 16).toUpperCase() || (old ? old.eligibility : 'PERSON');
    if (!['PERSON', 'COMPANY'].includes(value)) throw ctx.fail(400, '추첨 대상을 선택하세요', 'eligibility');
    if (started && value !== old.eligibility) throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
    return value;
  })();
  const eligibleGroups = input.eligibleGroups === undefined
    ? (old ? old.eligibleGroups || [] : [])
    : cleanStringList(input.eligibleGroups, 50, 80);
  if (eligibleGroups === null) throw ctx.fail(400, '대상 그룹을 50개 이하로 입력하세요', 'eligibleGroups');
  if (started && JSON.stringify(eligibleGroups) !== JSON.stringify(old.eligibleGroups || [])) {
    throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
  }
  const eligibleCompanies = input.eligibleCompanies === undefined
    ? (old ? old.eligibleCompanies || [] : [])
    : cleanStringList(input.eligibleCompanies, 200, 200);
  if (eligibleCompanies === null) throw ctx.fail(400, '대상 업체를 200개 이하로 입력하세요', 'eligibleCompanies');
  if (started && JSON.stringify(eligibleCompanies) !== JSON.stringify(old.eligibleCompanies || [])) {
    throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
  }
  const overlap = clean(input.overlap, 16).toUpperCase() || (old ? old.overlap : 'EVENT');
  // Overlap scope is explicit, never silent: EVENT excludes every winner of
  // every program, PROGRAM excludes only this program's own winners, NONE
  // excludes nobody (repeat wins stay possible).
  if (!['EVENT', 'PROGRAM', 'NONE'].includes(overlap)) {
    throw ctx.fail(400, '당첨 중복 범위를 선택하세요', 'overlap');
  }
  if (started && overlap !== (old.overlap || 'EVENT')) {
    throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
  }
  let prizeTiers = old ? old.prizeTiers || null : null;
  if (input.prizeTiers !== undefined) {
    if (input.prizeTiers === null) {
      prizeTiers = null;
    } else {
      if (!Array.isArray(input.prizeTiers) || !input.prizeTiers.length || input.prizeTiers.length > 20) {
        throw ctx.fail(400, '상품 등급을 1~20개로 입력하세요', 'prizeTiers');
      }
      prizeTiers = input.prizeTiers.map((raw) => {
        const source = object(raw);
        const tierName = clean(source.name, 80);
        if (!tierName) throw ctx.fail(400, '상품 등급 이름을 입력하세요', 'prizeTiers');
        const count = Number(source.count);
        if (!Number.isInteger(count) || count < 1 || count > 10000) {
          throw ctx.fail(400, '상품 등급별 인원을 1~10000명으로 입력하세요', 'prizeTiers');
        }
        // 상품 이름은 선택(additive): 「1등」은 등급, 「노트북」은 상품. 예전 등급은 상품 이름 없이 그대로 읽힌다.
        const prize = clean(source.prize, 80);
        return prize ? { name: tierName, prize, count } : { name: tierName, count };
      });
      const tierTotal = prizeTiers.reduce((sum, tier) => sum + tier.count, 0);
      if (tierTotal !== quota) {
        throw ctx.fail(400, '상품 등급별 인원 합계가 당첨 인원과 같아야 합니다', 'prizeTiers');
      }
    }
    if (started && JSON.stringify(prizeTiers) !== JSON.stringify(old.prizeTiers || null)) {
      throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
    }
  }
  const nextStatus = status || (old ? old.status : 'DRAFT');
  // Publication choice stickiness: an explicit published bool is recorded
  // (internal marker, never projected) and survives later status-only
  // saves, so closing/reopening cannot silently republish an unpublished
  // program. Slots without a recorded choice keep the legacy behavior of
  // deriving publication from status (DRAFT->OPEN auto-publishes).
  const explicitChoice = input.published != null;
  const nextPublished = explicitChoice
    ? input.published === true
    : (old && old.publishedExplicit === true ? old.published === true : nextStatus !== 'DRAFT');
  // Number-call draws: only people who hold a lucky number can come up.
  // A NEW program defaults to numbered holders when lucky numbers are on for the event
  // (the stage shows the number first); existing programs keep what they stored.
  const luckyOn = list(ctx.event.features).includes('draw') && ctx.workspace.luckyConfig !== null &&
    typeof ctx.workspace.luckyConfig === 'object' && !Array.isArray(ctx.workspace.luckyConfig);
  const requireLuckyNumber = input.requireLuckyNumber === undefined
    ? (old ? old.requireLuckyNumber === true : luckyOn && input.requireEntry !== true)
    : input.requireLuckyNumber === true;
  if (started && requireLuckyNumber !== Boolean(old && old.requireLuckyNumber === true)) {
    throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
  }
  // 응모한 사람 중에서: 이 추첨만의 응모 프로그램(entryMode ENTRY)에서 「응모」를 누른 사람만 나온다.
  const requireEntry = input.requireEntry === undefined ? Boolean(old && old.requireEntry === true) : input.requireEntry === true;
  if (started && requireEntry !== Boolean(old && old.requireEntry === true)) {
    throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
  }
  if (requireEntry && requireLuckyNumber) {
    throw ctx.fail(400, '응모한 사람과 럭키번호를 받은 사람 가운데 하나만 고르세요', 'requireEntry');
  }
  if (requireEntry && module.entryMode !== 'ENTRY') throw ctx.fail(400, '응모를 받는 추첨이 아닙니다', 'requireEntry');
  // 한 칸씩 공개(이름/번호 + 3/4칸). revealBy가 없으면 예전처럼 결과가 한 번에 보인다.
  // 시작한 뒤에는 칸 설정도 잠긴다.
  let revealBy = old && reveal.REVEAL_BY.includes(old.revealBy) ? old.revealBy : null;
  let revealCells = old && reveal.REVEAL_CELL_CHOICES.includes(old.revealCells) ? old.revealCells : null;
  if (input.revealBy !== undefined) {
    if (input.revealBy !== null && !reveal.REVEAL_BY.includes(input.revealBy)) throw ctx.fail(400, '이름으로 공개할지 번호로 공개할지 선택하세요', 'revealBy');
    revealBy = input.revealBy;
  }
  if (input.revealCells !== undefined) {
    if (input.revealCells !== null && !reveal.REVEAL_CELL_CHOICES.includes(input.revealCells)) throw ctx.fail(400, '칸 수는 3칸 또는 4칸으로 선택하세요', 'revealCells');
    revealCells = input.revealCells;
  }
  if (!revealBy) revealCells = null;
  // 한 등수의 남은 사람을 한 번에 뽑는다(없으면 누를 때마다 한 명씩). 칸으로 공개하는 방식은 한 명씩만 된다.
  const atOnce = input.atOnce === undefined ? Boolean(old && old.atOnce === true) : input.atOnce === true;
  if (atOnce && revealBy) throw ctx.fail(400, '한 글자씩 공개하는 추첨은 한 명씩 뽑습니다', 'atOnce');
  if (started && atOnce !== Boolean(old && old.atOnce === true)) throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
  // 시작한 프로그램은 칸 설정이 그대로면 다시 검증하지 않는다(번호 범위가 나중에 넓어져도 닫기·공개 저장이 막히지 않게).
  const revealChanged = revealBy !== (old && old.revealBy || null) || revealCells !== (old && old.revealCells || null);
  if (revealBy && (!started || revealChanged)) {
    if (eligibility !== 'PERSON') throw ctx.fail(400, '칸으로 공개하는 방식은 참가자 추첨에서만 쓸 수 있습니다', 'revealBy');
    if (revealBy === 'number') {
      if (!requireLuckyNumber) throw ctx.fail(400, '번호로 공개하려면 럭키번호 보유자만 추첨하도록 설정하세요', 'revealBy');
      if (revealCells !== null) {
        const range = luckyRange(ctx.workspace);
        if (!range.configured || !reveal.numberFitsCells(range.max, revealCells)) {
          throw ctx.fail(400, range.configured
            ? `럭키번호가 ${range.max}번까지 있어 ${revealCells}칸에 담을 수 없습니다. 칸 수를 늘리거나 번호 범위를 줄이세요`
            : '번호 범위를 먼저 정해야 칸 수를 고를 수 있습니다', 'revealCells');
        }
      }
    }
  }
  if (started && (revealBy !== (old.revealBy || null) || revealCells !== (old.revealCells || null))) {
    throw ctx.fail(409, '추첨이 시작되어 설정을 변경할 수 없습니다');
  }
  const next = {
    id,
    name,
    quota,
    moduleId,
    revision: drawProgramRevision(old) + 1,
    status: nextStatus,
    published: nextPublished,
    // Internal marker only: records that the operator chose publication
    // explicitly. The public projection allowlists program fields, so this
    // never crosses to attendees.
    ...(explicitChoice || (old && old.publishedExplicit === true) ? { publishedExplicit: true } : {}),
    eligibility,
    eligibleGroups,
    eligibleCompanies,
    ...(requireLuckyNumber ? { requireLuckyNumber: true } : {}),
    ...(requireEntry ? { requireEntry: true } : {}),
    ...(revealBy ? { revealBy } : {}),
    ...(revealBy && revealCells ? { revealCells } : {}),
    ...(atOnce ? { atOnce: true } : {}),
    overlap,
    prizeTiers,
    winners: old && Array.isArray(old.winners) ? old.winners : [],
    drawnAt: old ? old.drawnAt || null : null,
  };
  if (old) {
    Object.assign(old, next);
    if (!requireLuckyNumber) delete old.requireLuckyNumber;
    if (!requireEntry) delete old.requireEntry;
    if (!revealBy) delete old.revealBy;
    if (!revealBy || !revealCells) delete old.revealCells;
    if (!atOnce) delete old.atOnce;
  } else programs.push(next);
  ctx.workspace.drawPrograms = programs;
  if (old) {
    // Publication is a property of the program slot, but the linked module's
    // history is the venue display surface: entries drawn under this program
    // follow its flag, or unpublishing here would still leak winners through
    // the module. Entries without this programId (legacy draws) are untouched.
    for (const entry of list(module.drawHistory)) {
      if (entry && entry.programId === old.id) entry.published = next.published;
    }
  }
  return { body: { program: { ...next } } };
}

function drawPool(ctx, program, programs, { forCompanyDraw = false } = {}) {
  return sharedDrawPool(ctx.workspace, program, programs, {
    forCompanyDraw,
    requireLuckyNumber: program.requireLuckyNumber === true,
  });
}

// 다음 당첨자의 등수: 앞에서부터 보아 아직 자리가 남은 첫 등수. 자리에 없어 취소한 당첨은 자리를 돌려주므로 다시 뽑은 사람이
// 같은 등수를 받는다(당첨 순번으로 세면 취소한 줄까지 세어 다음 등수로 밀린다).
function tierForWinner(program, drawn = []) {
  const tiers = list(program.prizeTiers);
  if (!tiers.length) return null;
  const next = nextTier(tiers, [...activeDrawWinners(program), ...drawn]);
  return next ? next.label : tierLabel(tiers[tiers.length - 1]);
}

function mintDrawReward(ctx, program, person, tierName, winnerIndex) {
  if (!Array.isArray(ctx.workspace.rewards)) ctx.workspace.rewards = [];
  // One entitlement per WIN OCCURRENCE, keyed by winner ordinal: overlap NONE
  // lets the same person win again, and each win carries its own tier. A
  // lost-response retry replays the stored receipt before apply, so the same
  // command never mints twice.
  const id = `drawreward-${program.id}-p${winnerIndex}-${person.id}`;
  const existing = ctx.workspace.rewards.find((item) => item && item.id === id);
  if (existing) return existing;
  const reward = {
    id,
    participantId: person.id,
    name: tierName || program.name,
    method: 'ONSITE',
    status: 'READY',
    at: ctx.now,
    code: '',
    claim: null,
    source: { kind: 'draw', programId: program.id, winnerIndex, ...(tierName ? { tier: tierName } : {}) },
  };
  ctx.workspace.rewards.push(reward);
  return reward;
}

// The program a run (or a stage spin) may draw from right now. draw.program.run
// and draw.spin.start share these checks and their messages, in this order.
function runnableDrawProgram(ctx, rawId, expectedRevision, field = 'id') {
  const id = clean(rawId, 120);
  if (!id) throw ctx.fail(400, '럭키드로우 프로그램을 선택하세요', field);
  const programs = getDrawPrograms(ctx.workspace);
  const program = programs.find((item) => item && item.id === id);
  if (!program) throw ctx.fail(404, '럭키드로우 프로그램을 찾을 수 없습니다');
  const revision = drawProgramRevision(program);
  // Existing clients may omit the revision. The console sends the one it reviewed.
  if (expectedRevision !== undefined) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      throw ctx.fail(400, '추첨 상태를 확인하세요', 'expectedRevision');
    }
    if (expectedRevision !== revision) {
      throw ctx.fail(409, '추첨 내용이 다른 곳에서 바뀌었습니다', 'expectedRevision', 'DRAW_PROGRAM_CHANGED');
    }
  }
  if (program.status !== 'OPEN' || program.published !== true) {
    throw ctx.fail(409, '진행 중인 럭키드로우 프로그램을 선택하세요');
  }
  const module = findModule(ctx, program.moduleId);
  if (module.type !== 'draw') throw ctx.fail(400, '럭키드로우 프로그램을 확인하세요');
  if (activeDrawWinners(program).length >= program.quota) {
    throw ctx.fail(409, '이미 추첨이 완료된 프로그램입니다');
  }
  // 응모를 받는 동안 뽑으면 늦게 응모한 사람이 빠진다. 마감한 뒤에만 뽑는다(간단 추첨 draw.run과 같은 규칙).
  if (program.requireEntry === true && module.status !== 'CLOSED') {
    throw ctx.fail(409, '응모를 마감한 뒤 추첨하세요', field, 'DRAW_ENTRY_OPEN');
  }
  return { programs, program, module, revision, remaining: program.quota - activeDrawWinners(program).length };
}

// Who a run would draw from right now: people, or companies (each company
// holds its eligible members). The spin checks the same pool the stop draws.
function drawCandidates(ctx, program, programs) {
  if ((program.eligibility || 'PERSON') === 'COMPANY') {
    const pool = drawPool(ctx, program, programs, { forCompanyDraw: true })
      .filter((person) => String(person.company || ''));
    const byCompany = new Map();
    for (const person of pool) {
      const company = String(person.company);
      if (!byCompany.has(company)) byCompany.set(company, []);
      byCompany.get(company).push(person);
    }
    return { company: true, byCompany, units: byCompany.size };
  }
  const pool = drawPool(ctx, program, programs);
  return { company: false, pool, units: pool.length };
}

/** 무대에서 한 번 멈추면 뽑는 수와, 지금 뽑을 수 있는 수(업체 추첨은 업체 수). 한꺼번에 뽑는 추첨은 그 등수에서 남은 자리 모두다(콘솔 countOf와 같은 규칙). */
function stageRunPlan(ctx, programId) {
  const programs = getDrawPrograms(ctx.workspace);
  const program = programs.find((item) => item && item.id === programId);
  if (!program) throw ctx.fail(404, '럭키드로우 프로그램을 찾을 수 없습니다');
  const winners = activeDrawWinners(program);
  const next = nextTier(program.prizeTiers, winners);
  const left = next ? next.left : program.quota - winners.length;
  return {
    program,
    count: program.atOnce === true ? Math.max(1, Math.min(DRAW_RUN_BATCH, left)) : 1,
    units: drawCandidates(ctx, program, programs).units,
  };
}

// 「멈추고 추첨」 binds the run to the spin it stops: { programId, startedAt } of
// the spin the operator saw. It draws only while that very spin still turns, so
// one spin gives one result even when the console and the board stop together.
// Checked first: for a lost race this is the reason, not the moved output.
function guardExpectedSpin(ctx, input) {
  if (input.expectedSpin === undefined || input.expectedSpin === null) return;
  const expected = object(input.expectedSpin);
  const programId = typeof expected.programId === 'string' ? expected.programId : '';
  const startedAt = typeof expected.startedAt === 'string' ? expected.startedAt : '';
  if (!programId || !startedAt || programId !== clean(input.id, 120)) {
    throw ctx.fail(400, '멈출 추첨 회전 정보를 다시 불러오세요', 'expectedSpin');
  }
  const spin = activeDrawSpin(ctx.workspace, Date.parse(ctx.now));
  if (!spin || spin.programId !== programId || spin.startedAt !== startedAt) {
    throw ctx.fail(409, '화면의 회전이 그사이 끝나 추첨하지 않았습니다. 다른 곳에서 먼저 추첨했거나 회전이 취소됐습니다. 최신 결과를 확인하세요',
      'expectedSpin', 'DRAW_SPIN_ENDED');
  }
}

// 칸을 공개하던 결과가 있으면 새 추첨·회전을 막는다. 끝내는 곳은 현장 모드의 「다음 칸 공개」(또는 「모두 공개」).
function rejectPendingReveal(ctx, program, module, field) {
  const pending = list(module.drawHistory).find((row) => row && row.programId === program.id && !reveal.revealComplete(row.reveal));
  if (pending) throw ctx.fail(409, '앞 추첨 결과를 아직 다 공개하지 않았습니다. 현장 모드에서 「다음 칸 공개」 또는 「모두 공개」로 끝낸 뒤 다시 하세요', field, 'DRAW_REVEAL_PENDING');
}

async function runDrawProgram(ctx, input) {
  requireFeature(ctx, 'draw');
  // The output guard only rides with an explicit stage draw; without the
  // flag it is forged, and a stale draw+output must not apply winners.
  rejectForgedDisplayCombo(ctx, input);
  guardExpectedSpin(ctx, input);
  if (input.showOnScreen === true) guardExpectedDisplay(ctx, input);
  const { programs, program, module, revision, remaining } = runnableDrawProgram(ctx, input.id, input.expectedRevision);
  const winners = Array.isArray(program.winners) ? program.winners : [];
  // 앞 결과를 칸으로 공개하는 중이면 그 공개를 마친 뒤에 다음 추첨을 한다(공개 전 결과가 새 결과에 덮이지 않게).
  rejectPendingReveal(ctx, program, module, 'id');
  // Sequential stage touches pass count 1; omitting count keeps the legacy
  // batched behavior (up to 20). An explicit count is validated 1..20 and
  // capped at the remaining quota so a run can never overdraw.
  let count = Math.min(remaining, DRAW_RUN_BATCH);
  if (input.count !== undefined && input.count !== null && input.count !== '') {
    const requested = Number(input.count);
    if (!Number.isInteger(requested) || requested < 1 || requested > DRAW_RUN_BATCH) {
      throw ctx.fail(400, `추첨 인원을 1~${DRAW_RUN_BATCH}명으로 입력하세요`, 'count');
    }
    count = Math.min(remaining, requested);
  }
  const drawn = [];
  const drawnAtMs = Date.parse(ctx.now);
  const identityRevealAt = new Date((Number.isFinite(drawnAtMs) ? drawnAtMs : Date.now()) + DRAW_IDENTITY_DELAY_MS).toISOString();
  let poolSize = 0;
  const candidates = drawCandidates(ctx, program, programs);
  if (candidates.company) {
    const byCompany = candidates.byCompany;
    const companies = [...byCompany.keys()];
    poolSize = companies.length;
    if (companies.length < count) throw ctx.fail(409, '추첨 대상 업체가 부족합니다');
    while (drawn.length < count) {
      const index = crypto.randomInt(companies.length);
      const [company] = companies.splice(index, 1);
      const members = byCompany.get(company);
      // The company wins as a unit, but imported data never says who may
      // collect for it — so no representative is invented. The entitlement
      // stays pending until the operator assigns an explicit recipient
      // (reward.assign); until then it is not fulfillable by anyone.
      const tierName = tierForWinner(program, drawn);
      const winnerIndex = winners.length + drawn.length;
      if (!Array.isArray(ctx.workspace.rewards)) ctx.workspace.rewards = [];
      const rewardId = `drawreward-${program.id}-c${winnerIndex}`;
      if (!ctx.workspace.rewards.some((item) => item && item.id === rewardId)) {
        ctx.workspace.rewards.push({
          id: rewardId,
          participantId: null,
          company,
          name: tierName || program.name,
          method: 'ONSITE',
          status: 'PENDING',
          at: ctx.now,
          code: '',
          claim: null,
          source: { kind: 'draw', programId: program.id, winnerIndex, ...(tierName ? { tier: tierName } : {}) },
        });
      }
      drawn.push({
        // The winning unit's public name is the company itself — an explicit
        // safe display value, never an invented representative identity.
        // No participant id is attached (see reward.assign for the explicit
        // recipient path). kind marks eligibility for stage reference.
        company,
        name: company,
        memberCount: members.length,
        kind: 'COMPANY',
        identityRevealAt,
        ...(tierName ? { tier: tierName } : {}),
      });
    }
  } else {
    const pool = candidates.pool;
    poolSize = pool.length;
    if (pool.length < count) throw ctx.fail(409, program.requireEntry === true ? '미당첨 응모 참가자가 부족합니다' : '미당첨 입장 참가자가 부족합니다');
    const luckyByPerson = new Map(
      getLuckyNumbers(ctx.workspace)
        .filter((item) => item && Number.isInteger(item.number))
        .map((item) => [String(item.participantId), item.number])
    );
    while (drawn.length < count) {
      const index = crypto.randomInt(pool.length);
      const [person] = pool.splice(index, 1);
      const winnerIndex = winners.length + drawn.length;
      const tierName = tierForWinner(program, drawn);
      mintDrawReward(ctx, program, person, tierName, winnerIndex);
      drawn.push({
        id: person.id,
        name: String(person.name || ''),
        company: String(person.company || ''),
        kind: 'PERSON',
        identityRevealAt,
        // The winner's drawn lucky number is stage-called public data once
        // published; null when none was ever issued. Never a ticket/phone/id
        // beyond the internal winner link (stripped in projections).
        luckyNumber: luckyByPerson.has(String(person.id)) ? luckyByPerson.get(String(person.id)) : null,
        ...(tierName ? { tier: tierName } : {}),
      });
    }
  }
  // 한 명을 뽑았고 공개할 이름·번호가 있으면 칸 공개 상태를 둔다. 값은 서버만 알고 한 칸씩만 공개 화면에 나간다.
  let revealState = null;
  if (program.revealBy && drawn.length === 1 && drawn[0].kind === 'PERSON') {
    if (program.revealBy === 'name') {
      const values = reveal.splitNameCells(drawn[0].name, program.revealCells || reveal.DEFAULT_NAME_CELLS);
      if (values.some((value) => value)) revealState = { by: 'name', values, revealed: 0 };
    } else if (Number.isInteger(drawn[0].luckyNumber)) {
      const values = reveal.splitNumberCells(drawn[0].luckyNumber, program.revealCells || luckyDigits(ctx.workspace));
      revealState = { by: 'number', values, revealed: 0 };
    }
    // 칸 공개는 운영자가 속도를 정하므로 3초 뒤 이름 공개 규칙은 쓰지 않는다. 모두 공개되는 순간이 곧 공개다.
    if (revealState) { drawn[0].outcomeId = ctx.commandId; delete drawn[0].identityRevealAt; }
  }
  winners.push(...drawn);
  program.winners = winners;
  program.revision = revision + 1;
  if (activeDrawWinners(program).length >= program.quota) {
    program.status = 'CLOSED';
    // Only an automatic completion reopens on a later cancel. A manual
    // 운영 종료 stays closed until the operator reopens it.
    program.closedByCompletion = true;
    program.drawnAt = ctx.now;
  }
  ctx.workspace.drawPrograms = programs;
  // Mirror into the linked draw module's history as published, so the venue
  // display (display.set type draw) and the existing draw UI show the same
  // result without a second publish step. The program slot stays the owner
  // of quota and duplicate exclusion; the module is the display surface.
  if (!Array.isArray(module.drawHistory)) module.drawHistory = [];
  // A result that ends this program's spin says so (spun): every screen then
  // lands it at the same server moment, whether or not it saw the spin itself.
  const liveSpin = activeDrawSpin(ctx.workspace, Date.parse(ctx.now));
  const spun = Boolean(liveSpin && liveSpin.programId === program.id);
  module.drawHistory.unshift({
    id: ctx.commandId,
    programId: program.id,
    programName: program.name,
    winners: drawn.map((winner) => ({ ...winner })),
    at: ctx.now,
    poolCount: poolSize,
    published: true,
    ...(revealState ? { reveal: revealState } : {}),
    ...(spun ? { spun: true } : {}),
  });
  // The result replaces the stage spin: a spin of this program, or of another
  // program on the same stage module, ends in the same transaction.
  const spin = storedDrawSpin(ctx.workspace);
  if (spin && (spin.programId === program.id || spin.moduleId === module.id)) delete ctx.workspace.drawSpin;
  // Opt-in stage touch (showOnScreen === true only): select the venue
  // display in the SAME transaction and receipt. Reuses display.set
  // validation verbatim (screen feature, published draw module holding a
  // published result — ours was just mirrored), so a missing screen setup
  // rolls winners, rewards, history, and display back together. No
  // module/program flags are auto-published by this path.
  let display = null;
  if (input.showOnScreen === true) {
    // The console froze the output it actually reviewed (DrawsWorkspace's
    // same-id retry keeps the same snapshot for the same command id); the
    // linked transaction re-checks the same frozen output verbatim.
    const expectedDisplay = input.expectedDisplay !== undefined && input.expectedDisplay !== null
      ? input.expectedDisplay : undefined;
    const displayResult = await engagement.apply({
      ...ctx,
      command: 'display.set',
      input: { type: 'draw', moduleId: module.id, drawId: ctx.commandId, ...(expectedDisplay ? { expectedDisplay } : {}) },
    });
    display = displayResult.body.display;
  }
  return {
    body: {
      winners: drawn,
      program: { ...program },
      remaining: program.quota - activeDrawWinners(program).length,
      ...(display ? { display } : {}),
    },
  };
}

// Stage spin (RT-06·HT15): the venue board and every screen that shows the
// same draw scene spin from one server moment. A spin decides nothing; the
// winners still come only from draw.program.run. Rules: server/draw-spin.js.
function startDrawSpin(ctx, input) {
  requireFeature(ctx, 'draw');
  const { programs, program, module } = runnableDrawProgram(ctx, input.programId, input.expectedRevision, 'programId');
  rejectPendingReveal(ctx, program, module, 'programId');
  // The board's start says how many winners it saw. A start that reaches the
  // server after a result landed (a slow request, aborted only on the client)
  // must not set the stage spinning again over that result.
  if (input.expectedWinners !== undefined && input.expectedWinners !== null) {
    if (!Number.isSafeInteger(input.expectedWinners) || input.expectedWinners < 0) {
      throw ctx.fail(400, '확인한 당첨 인원을 다시 불러오세요', 'expectedWinners');
    }
    if (activeDrawWinners(program).length !== input.expectedWinners) {
      throw ctx.fail(409, '방금 이 추첨의 결과가 나와 회전을 시작하지 않았습니다. 최신 화면을 확인하세요', 'expectedWinners', 'DRAW_PROGRAM_CHANGED');
    }
  }
  const display = ctx.workspace.display;
  const screenOn = list(ctx.event.features).includes('screen') && module.published === true && module.status !== 'DRAFT';
  if (!screenOn || !programDrawOnAir(ctx.workspace, program)) {
    const masked = screenOn && object(display).hidden === true &&
      displayShowsProgramDraw({ ...object(display), hidden: false }, program, ctx.workspace.modules);
    throw ctx.fail(409, masked
      ? '화면이 가려져 있어 회전을 시작하지 않았습니다. 화면을 다시 보이게 한 뒤 돌리세요'
      : '이 추첨이 화면에 나오고 있을 때만 돌릴 수 있습니다. 먼저 화면에 띄우세요', 'programId', 'DRAW_NOT_ON_BOARD');
  }
  // Never spin a stage the stop cannot draw from: the same pool the run uses.
  if (drawCandidates(ctx, program, programs).units < 1) {
    throw ctx.fail(409, (program.eligibility || 'PERSON') === 'COMPANY'
      ? '지금 추첨할 수 있는 업체가 없습니다'
      : program.requireEntry === true ? '응모한 사람 가운데 지금 추첨할 수 있는 사람이 없습니다'
        : '지금 추첨할 수 있는 현재 입장 참가자가 없습니다', 'programId', 'DRAW_POOL_EMPTY');
  }
  // One spin per event: a new start replaces the previous one (it holds no result).
  ctx.workspace.drawSpin = { programId: program.id, moduleId: module.id, startedAt: ctx.now, by: String(ctx.actor.id) };
  const startedMs = Date.parse(ctx.now);
  return {
    body: {
      spin: {
        programId: program.id,
        moduleId: module.id,
        startedAt: ctx.now,
        expiresAt: new Date((Number.isFinite(startedMs) ? startedMs : Date.now()) + DRAW_SPIN_MAX_MS).toISOString(),
      },
    },
    auditDetail: String(program.name || ''),
  };
}

function cancelDrawSpin(ctx, input) {
  requireFeature(ctx, 'draw');
  const programId = clean(input.programId, 120);
  if (!programId) throw ctx.fail(400, '럭키드로우 프로그램을 선택하세요', 'programId');
  // An expired spin of the same program is cleared too; anything else is not ours to stop.
  // With startedAt the cancel names one spin, so a stale cancel never stops a newer spin of the same program.
  const startedAt = typeof input.startedAt === 'string' ? input.startedAt : '';
  const spin = storedDrawSpin(ctx.workspace);
  if (!spin || spin.programId !== programId || (startedAt && spin.startedAt !== startedAt)) {
    throw ctx.fail(409, '이 추첨은 지금 회전 중이 아닙니다. 최신 상태를 확인하세요', 'programId', 'DRAW_SPIN_NOT_ACTIVE');
  }
  delete ctx.workspace.drawSpin;
  const program = getDrawPrograms(ctx.workspace).find((item) => item && item.id === programId);
  return { body: { spin: null, cancelled: { programId } }, auditDetail: String((program && program.name) || '') };
}

// 한 칸(또는 남은 칸 전부) 공개. 서버가 순서를 정하고, 화면이 본 공개 칸 수(expectedRevealed)가 어긋나면 거절한다.
// 두 사람이 동시에 눌러도 칸이 두 번 넘어가지 않는다. 결과는 바뀌지 않고 공개 범위만 넓어진다.
function revealDrawCells(ctx, input, all) {
  requireFeature(ctx, 'draw');
  const id = clean(input.id, 120);
  if (!id) throw ctx.fail(400, '럭키드로우 프로그램을 선택하세요', 'id');
  const program = getDrawPrograms(ctx.workspace).find((item) => item && item.id === id);
  if (!program) throw ctx.fail(404, '럭키드로우 프로그램을 찾을 수 없습니다');
  if (input.expectedRevision !== undefined) {
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw ctx.fail(400, '추첨 상태를 확인하세요', 'expectedRevision');
    if (input.expectedRevision !== drawProgramRevision(program)) {
      throw ctx.fail(409, '추첨 내용이 다른 곳에서 바뀌었습니다', 'expectedRevision', 'DRAW_PROGRAM_CHANGED');
    }
  }
  const outcomeId = clean(input.outcomeId, 120);
  if (!outcomeId) throw ctx.fail(400, '공개할 추첨 결과를 선택하세요', 'outcomeId');
  const module = list(ctx.workspace.modules).find((item) => item && item.id === program.moduleId && item.type === 'draw');
  const entry = module && list(module.drawHistory).find((row) => row && row.id === outcomeId && row.programId === program.id);
  if (!entry || !entry.reveal || !Array.isArray(entry.reveal.values)) throw ctx.fail(404, '칸으로 공개할 추첨 결과를 찾을 수 없습니다', 'outcomeId');
  const total = entry.reveal.values.length;
  const seen = Number.isInteger(entry.reveal.revealed) ? entry.reveal.revealed : 0;
  if (input.expectedRevealed === undefined || input.expectedRevealed === null) {
    if (!all) throw ctx.fail(400, '지금 공개된 칸 수를 확인하세요', 'expectedRevealed');
  } else if (!Number.isSafeInteger(input.expectedRevealed) || input.expectedRevealed < 0 || input.expectedRevealed > total) {
    throw ctx.fail(400, '지금 공개된 칸 수를 확인하세요', 'expectedRevealed');
  } else if (input.expectedRevealed !== seen) {
    throw ctx.fail(409, '다른 곳에서 먼저 공개했습니다. 화면을 새로 확인하세요', 'expectedRevealed', 'DRAW_REVEAL_CHANGED');
  }
  if (seen >= total) throw ctx.fail(409, '이미 모든 칸을 공개했습니다', 'outcomeId', 'DRAW_REVEAL_DONE');
  entry.reveal.revealed = all ? total : seen + 1;
  return {
    body: { reveal: { outcomeId, by: entry.reveal.by, count: total, revealed: entry.reveal.revealed, complete: entry.reveal.revealed >= total } },
    auditDetail: `${String(program.name || '')} ${entry.reveal.revealed}/${total}`,
  };
}

function cancelDrawWinner(ctx, input) {
  requireFeature(ctx, 'draw');
  const id = clean(input.id, 120);
  if (!id) throw ctx.fail(400, '럭키드로우 프로그램을 선택하세요', 'id');
  const programs = getDrawPrograms(ctx.workspace);
  const program = programs.find((item) => item && item.id === id);
  if (!program) throw ctx.fail(404, '럭키드로우 프로그램을 찾을 수 없습니다');
  const revision = drawProgramRevision(program);
  // A stale card must not cancel the wrong winner: the console sends the
  // revision it reviewed, like every other program write.
  if (input.expectedRevision !== undefined) {
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) {
      throw ctx.fail(400, '추첨 상태를 확인하세요', 'expectedRevision');
    }
    if (input.expectedRevision !== revision) {
      throw ctx.fail(409, '추첨 내용이 다른 곳에서 바뀌었습니다', 'expectedRevision', 'DRAW_PROGRAM_CHANGED');
    }
  }
  if (program.status === 'DRAFT') throw ctx.fail(409, '운영 중인 럭키드로우 프로그램에서 취소하세요');
  const winnerIndex = Number(input.winnerIndex);
  if (!Number.isInteger(winnerIndex) || winnerIndex < 0) throw ctx.fail(400, '취소할 당첨자를 확인하세요', 'winnerIndex');
  const winner = list(program.winners)[winnerIndex];
  if (!winner) throw ctx.fail(404, '취소할 당첨자를 찾을 수 없습니다');
  if (winner.cancelled) throw ctx.fail(409, '이미 취소된 당첨자입니다');
  // The entitlement follows the win: a collected prize blocks the cancel
  // (the goods are gone), a waiting one is cancelled with it.
  const reward = list(ctx.workspace.rewards).find((item) => item && item.source && item.source.kind === 'draw' &&
    String(item.source.programId) === program.id && Number(item.source.winnerIndex) === winnerIndex);
  if (reward && reward.status === 'RECEIVED') {
    throw ctx.fail(409, '이미 수령한 경품이라 당첨을 취소할 수 없습니다. 경품 지급에서 먼저 확인하세요.');
  }
  if (reward && reward.status !== 'CANCELLED') reward.status = 'CANCELLED';
  winner.cancelled = { at: ctx.now, reason: 'ABSENT' };
  program.revision = revision + 1;
  // A seat freed by an automatic completion runs again. A manual 운영 종료
  // stays closed: reopening is the operator's call, not the cancel's.
  if (program.status === 'CLOSED' && program.closedByCompletion === true) {
    program.status = 'OPEN';
    delete program.closedByCompletion;
  }
  ctx.workspace.drawPrograms = programs;
  // The venue screen and phones read the mirrored draw history, not the
  // program slots: mark the same winner there. Rows are never removed, so
  // the newest-first mirror entries line up with the tail of program.winners.
  // The identity check keeps a legacy or reshaped mirror from being mis-marked.
  const module = list(ctx.workspace.modules).find((item) => item && item.id === program.moduleId && item.type === 'draw');
  if (module) {
    let tail = list(program.winners).length;
    for (const entry of list(module.drawHistory)) {
      if (!entry || entry.programId !== program.id) continue;
      const rows = list(entry.winners);
      const start = tail - rows.length;
      if (winnerIndex >= start && winnerIndex < tail) {
        const candidate = rows[winnerIndex - start];
        if (candidate && (String(candidate.id || '') === String(winner.id || '') ||
            (candidate.name === winner.name && candidate.company === winner.company))) {
          candidate.cancelled = { at: ctx.now, reason: 'ABSENT' };
          // 칸을 공개하던 중이면 그 사람의 이름 칸은 버린다(공개 대기도 풀려 다음 추첨이 막히지 않는다).
          if (entry.reveal) entry.reveal = reveal.withdrawReveal(entry.reveal);
        }
      }
      tail = start;
    }
  }
  return {
    body: {
      program: { ...program },
      winnerIndex,
      remaining: program.quota - activeDrawWinners(program).length,
    },
  };
}

const STYLE_COLOR = /^#[0-9a-fA-F]{6}$/;

// Optional look of the stage draw scene and the phone lucky-number card.
// Every field is additive and may be cleared back to the original default
// (empty color / null image). The background must be an uploaded JPEG/PNG
// of this event under 500KB; the file is verified server-side, never trusted
// from the request.
async function saveDrawStyle(ctx, input) {
  requireFeature(ctx, 'draw');
  const old = object(ctx.workspace.drawStyle);
  const next = { textColor: old.textColor || '', bgColor: old.bgColor || '', bgImage: old.bgImage || null };
  for (const key of ['textColor', 'bgColor']) {
    if (!Object.hasOwn(input, key)) continue;
    const value = input[key] === null ? '' : input[key];
    if (typeof value !== 'string' || (value !== '' && !STYLE_COLOR.test(value))) {
      throw ctx.fail(400, '색은 #RRGGBB 형식으로 입력하세요', key);
    }
    next[key] = value.toLowerCase();
  }
  if (Object.hasOwn(input, 'bgImage')) {
    next.bgImage = input.bgImage === null ? null : await ctx.resolveFile(input.bgImage, {
      eventId: ctx.event.id,
      contentTypes: ['image/png', 'image/jpeg'],
      maxBytes: 499999,
    });
  }
  ctx.workspace.drawStyle = {
    textColor: next.textColor,
    bgColor: next.bgColor,
    bgImageFileId: next.bgImage ? next.bgImage.fileId : null,
    bgImage: next.bgImage,
  };
  return { body: { drawStyle: { ...ctx.workspace.drawStyle } } };
}

// 이벤트 라이브 화면 꾸미기. scope default = 행사 기본, scope program = 그 이벤트만 다르게(moduleId = server/live-style.js의 이름표).
// style의 빈 값(null/'')은 그 칸을 원래대로 되돌리고, reset: true는 그 범위를 통째로 되돌린다.
// 파일은 이 행사의 PNG/JPG 500KB 미만만 받고 서버가 다시 확인한다. expectedRevision이 다르면 거절한다.
async function saveLiveStyle(ctx, input) {
  requireFeature(ctx, 'screen');
  const scope = input.scope === 'program' ? 'program' : input.scope === 'default' ? 'default' : null;
  if (!scope) throw ctx.fail(400, '꾸밀 범위를 선택하세요', 'scope');
  const current = liveStyle.storedLiveStyle(ctx.workspace.liveStyle);
  if (input.expectedRevision !== undefined) {
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw ctx.fail(400, '화면 꾸미기 상태를 확인하세요', 'expectedRevision');
    if (input.expectedRevision !== current.revision) throw ctx.fail(409, '화면 꾸미기가 다른 곳에서 바뀌었습니다. 최신 내용을 확인하세요', 'expectedRevision', 'LIVE_STYLE_CHANGED');
  }
  let moduleId = '';
  if (scope === 'program') {
    moduleId = clean(input.moduleId, 120);
    if (!liveStyle.styleTargets(ctx.workspace).has(moduleId)) throw ctx.fail(404, '꾸밀 이벤트를 찾을 수 없습니다', 'moduleId');
  }
  const wheel = liveStyle.isWheelTarget(moduleId);
  const before = scope === 'default' ? current.default : liveStyle.storedStyle(current.programs[moduleId]);
  let next = liveStyle.emptyStyle();
  if (input.reset !== true) {
    next = { ...before };
    const patch = object(input.style);
    for (const key of liveStyle.WHEEL_FIELDS) if (!wheel && patch[key]) throw ctx.fail(400, '돌림판 색과 버튼 글은 룰렛에만 정할 수 있습니다', key);
    for (const [key, max] of Object.entries(liveStyle.TEXT_FIELDS)) {
      if (!Object.hasOwn(patch, key)) continue;
      if (patch[key] !== null && typeof patch[key] !== 'string') throw ctx.fail(400, '글자를 확인하세요', key);
      const text = patch[key] === null ? '' : patch[key].trim();
      if (Array.from(text).length > max) throw ctx.fail(400, `${{ title: '제목은', guide: '안내 문구는', button: '버튼 글은' }[key]} ${max}자까지 쓸 수 있습니다`, key);
      next[key] = text;
    }
    for (const key of liveStyle.COLOR_FIELDS) {
      if (!Object.hasOwn(patch, key)) continue;
      const value = patch[key] === null ? '' : patch[key];
      if (typeof value !== 'string' || (value !== '' && !liveStyle.COLOR.test(value))) throw ctx.fail(400, '색은 #RRGGBB 형식으로 입력하세요', key);
      next[key] = value.toLowerCase();
    }
    if (Object.hasOwn(patch, 'cellShape')) {
      const value = patch.cellShape === null ? '' : patch.cellShape;
      if (value !== '' && !liveStyle.SHAPES.includes(value)) throw ctx.fail(400, '칸 모양을 선택하세요', 'cellShape');
      next.cellShape = value;
    }
    if (Object.hasOwn(patch, 'wheelColors')) {
      next.wheelColors = liveStyle.wheelColorsOf(patch.wheelColors);
      if (patch.wheelColors !== null && !next.wheelColors) throw ctx.fail(400, '돌림판 색은 두 개에서 여섯 개까지 고르세요', 'wheelColors');
    }
    for (const key of liveStyle.IMAGE_FIELDS) {
      if (!Object.hasOwn(patch, key)) continue;
      next[key] = patch[key] === null ? null : await ctx.resolveFile(patch[key], {
        eventId: ctx.event.id,
        contentTypes: ['image/png', 'image/jpeg'],
        maxBytes: 499999,
      });
    }
  }
  const stored = { revision: current.revision + 1, default: current.default, programs: { ...current.programs } };
  if (scope === 'default') stored.default = next;
  else if (liveStyle.styleIsEmpty(next)) delete stored.programs[moduleId];
  else if (!stored.programs[moduleId] && Object.keys(stored.programs).length >= liveStyle.PROGRAMS_MAX) throw ctx.fail(400, '이벤트별 꾸미기는 100개까지 둘 수 있습니다', 'moduleId');
  else stored.programs[moduleId] = next;
  ctx.workspace.liveStyle = stored;
  // 낮은 대비는 허용하되 알려서 콘솔이 경고하게 한다(퀴즈 색과 같은 기준).
  const lowContrast = Boolean(next.textColor && next.bgColor && contrastRatio(next.textColor, next.bgColor) < 4.5);
  return { body: { liveStyle: stored, scope, ...(scope === 'program' ? { moduleId } : {}), lowContrast } };
}

// 라이브 진행: 순서·지금 항목·끝난 항목만 저장한다. 실제 진행(퀴즈·추첨·화면)은 기존 명령이 맡는다.
// 보낸 칸(order/current/done)만 바꾸고, 키는 이 행사에 있는 항목만 받는다. expectedRevision이 다르면 거절한다.
// 무대 럭키드로우 하나 삭제(owner 2026-12-22). 진행 중(OPEN)이거나 지금 대형 화면에 그 추첨이 올라 있으면 지우지 않는다:
// 먼저 운영을 종료하고 화면에서 내린 뒤 지운다(module.remove와 같은 규칙). 함께 지우는 것은 이 프로그램의 당첨 기록
// (프로그램의 winners와 연결 추첨에 남긴 결과)이다. 연결 추첨이 이 프로그램만을 위해 만든 것(다른 프로그램이 안 쓰고
// 남은 기록·응모가 없음)이면 그 추첨도 함께 지운다. 「응모한 사람 중에서」 뽑는 추첨은 그 응모가 이 추첨에 낸 것이라 함께
// 지운다(2026-12-29: 남겨 두면 지운 추첨이 휴대폰에서 계속 응모를 받았다). 이미 만든 경품 지급 기록과 확정한 보고서(스냅샷)는 그대로 남는다.
function deleteDrawProgram(ctx, input) {
  const id = clean(input.id, 120);
  const program = id ? list(ctx.workspace.drawPrograms).find((item) => item && item.id === id) : null;
  if (!program) throw ctx.fail(404, '럭키드로우를 찾을 수 없습니다', 'id', 'DRAW_PROGRAM_NOT_FOUND');
  const moduleId = String(program.moduleId || '');
  const display = ctx.workspace.display && typeof ctx.workspace.display === 'object' ? ctx.workspace.display : {};
  const module = list(ctx.workspace.modules).find((item) => item && item.id === moduleId);
  const resultIds = new Set(list(module && module.drawHistory).filter((row) => row && row.programId === id).map((row) => row.id));
  // 2026-12-22 owner(뒤집음): 대형 화면에 띄운 것·진행 중(돌리는 중 포함)인 것도 지운다. 같은 명령 안에서 이 럭키드로우를
  // 보이는 행사 대형 화면은 대기 화면, 고정한 독립 스크린은 환영 화면으로 내리고, 돌리는 중이면 회전을 멈춘 뒤 지운다.
  const mainOnly = display.type === 'draw' && display.moduleId === moduleId && !display.drawId && !display.programId;
  const lowered = engagement.lowerFromScreens(ctx, (shown) => shown.type === 'draw' && shown.moduleId === moduleId &&
    (shown.programId === id || resultIds.has(shown.drawId) || (shown === display && mainOnly)));
  const spin = ctx.workspace.drawSpin && typeof ctx.workspace.drawSpin === 'object' ? ctx.workspace.drawSpin : null;
  const spinStopped = Boolean(spin && spin.programId === id);
  if (spinStopped) delete ctx.workspace.drawSpin;
  const wasOpen = program.status === 'OPEN';
  const winners = list(program.winners).length;
  ctx.workspace.drawPrograms = list(ctx.workspace.drawPrograms).filter((item) => !(item && item.id === id));
  let moduleRemoved = false;
  let entries = 0;
  if (module) {
    module.drawHistory = list(module.drawHistory).filter((row) => !(row && row.programId === id));
    const shared = list(ctx.workspace.drawPrograms).some((item) => item && item.moduleId === moduleId);
    const entered = (row) => Boolean(row) && row.moduleId === moduleId;
    const keepEntries = program.requireEntry !== true && list(ctx.workspace.drawEntries).some(entered);
    const now = ctx.workspace.display && typeof ctx.workspace.display === 'object' ? ctx.workspace.display : {};
    const shownModule = (now.type && now.type !== 'idle' && now.moduleId === moduleId);
    if (!shared && !keepEntries && !module.drawHistory.length && !shownModule) {
      ctx.workspace.modules = list(ctx.workspace.modules).filter((item) => !(item && item.id === moduleId));
      entries = list(ctx.workspace.drawEntries).filter(entered).length;
      if (entries) ctx.workspace.drawEntries = list(ctx.workspace.drawEntries).filter((row) => !entered(row));
      const spotlight = engagement.currentSpotlight(ctx.workspace);
      if (spotlight && spotlight.kind === 'module' && spotlight.moduleId === moduleId) delete ctx.workspace.attendeeSpotlight;
      moduleRemoved = true;
    }
  }
  liveRun.pruneLiveRun(ctx.workspace);
  liveStyle.pruneLiveStyle(ctx.workspace);
  const ended = [lowered.main || lowered.screens ? '화면에서 내림' : '', wasOpen || spinStopped ? '진행 종료' : ''].filter(Boolean);
  return {
    body: { removed: { id, winners, entries, moduleRemoved }, lowered: { ...lowered, spinStopped } },
    auditDetail: `${String(program.name || '럭키드로우')} 삭제${ended.length ? ` (${ended.join('·')})` : ''}`,
  };
}

function liveRunKeyExists(ctx, key) {
  return liveRun.liveRunKeyExists(ctx.workspace, key);
}

function saveLiveRun(ctx, input) {
  const current = liveRun.storedLiveRun(ctx.workspace.liveRun);
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw ctx.fail(400, '라이브 진행 상태를 확인하세요', 'expectedRevision');
  if (input.expectedRevision !== current.revision) throw ctx.fail(409, '라이브 진행이 다른 곳에서 바뀌었습니다. 최신 내용을 확인하세요', 'expectedRevision', 'LIVE_RUN_CHANGED');
  const checkKeys = (value, field) => {
    if (!Array.isArray(value) || value.length > liveRun.ORDER_MAX) throw ctx.fail(400, '순서 목록을 확인하세요', field);
    if (new Set(value).size !== value.length) throw ctx.fail(400, '같은 항목을 두 번 넣을 수 없습니다', field);
    for (const key of value) {
      if (!liveRun.isLiveRunKey(key)) throw ctx.fail(400, '순서 항목을 확인하세요', field);
      if (!liveRunKeyExists(ctx, key)) throw ctx.fail(404, '순서에 넣을 항목을 찾을 수 없습니다', field);
    }
    return value;
  };
  const next = { revision: current.revision + 1, order: current.order, current: current.current, done: current.done };
  if (input.order !== undefined) next.order = checkKeys(input.order, 'order');
  if (input.done !== undefined) next.done = checkKeys(input.done, 'done');
  if (input.current !== undefined) {
    if (input.current === null) next.current = null;
    else next.current = checkKeys([input.current], 'current')[0];
  }
  ctx.workspace.liveRun = next;
  return { body: { liveRun: next } };
}

async function apply(ctx) {
  switch (ctx.command) {
    case 'lucky.assign': return assignLuckyNumber(ctx);
    case 'lucky.config.save': return saveLuckyConfig(ctx, ctx.input);
    case 'lucky.config.save-reviewed': return saveLuckyConfig(ctx, ctx.input);
    case 'lucky.preassign': return preassignLuckyNumbers(ctx, ctx.input);
    case 'lucky.preassign-reviewed': return preassignLuckyNumbers(ctx, ctx.input);
    case 'lucky.preassign-range-reviewed': return preassignLuckyNumbers(ctx, ctx.input);
    case 'roulette.spin': return spinRoulette(ctx);
    case 'roulette.config.save': return saveRouletteConfig(ctx, ctx.input);
    case 'roulette.config.save-reviewed': return saveRouletteConfig(ctx, ctx.input);
    case 'roulette.delete': return deleteRoulette(ctx, ctx.input);
    case 'vote.ranked': return submitRankedVote(ctx, ctx.input);
    case 'vote.config.save': return saveVoteConfig(ctx, ctx.input);
    case 'vote.tally': return tallyVoteResults(ctx);
    case 'team.save': return saveTeam(ctx, ctx.input);
    case 'draw.program.save': return saveDrawProgram(ctx, ctx.input);
    case 'draw.program.run': return runDrawProgram(ctx, ctx.input);
    case 'draw.program.cancel-winner': return cancelDrawWinner(ctx, ctx.input);
    case 'draw.program.delete': return deleteDrawProgram(ctx, ctx.input);
    case 'draw.style.save': return saveDrawStyle(ctx, ctx.input);
    case 'draw.spin.start': return startDrawSpin(ctx, ctx.input);
    case 'draw.spin.cancel': return cancelDrawSpin(ctx, ctx.input);
    case 'draw.reveal.next': return revealDrawCells(ctx, ctx.input, false);
    case 'draw.reveal.all': return revealDrawCells(ctx, ctx.input, true);
    case 'live.style.save': return saveLiveStyle(ctx, ctx.input);
    case 'live.run.save': return saveLiveRun(ctx, ctx.input);
    default: throw ctx.fail(400, '지원하지 않는 참가자 경험 작업입니다', 'command');
  }
}

module.exports = { COMMANDS, GUEST_COMMANDS, apply, tallyVotes, stageRunPlan, spinRouletteOnStage };
