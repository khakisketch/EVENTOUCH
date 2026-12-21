'use strict';

// 럭키번호·이름을 칸 단위로 한 칸씩 공개하는 규칙(순수 함수). 서버가 칸 값과 공개한 칸 수를 정하고,
// 공개 화면에는 이미 공개한 칸만 나간다. 순서는 성(첫 칸) -> 마지막 칸 -> 가운데 칸(왼쪽부터).

const REVEAL_BY = ['number', 'name'];
const REVEAL_CELL_CHOICES = [3, 4];
const DEFAULT_NAME_CELLS = 3;

// 3칸: 0, 2, 1 / 4칸: 0, 3, 1, 2.
function revealOrder(cells) {
  const count = Number.isInteger(cells) && cells > 0 ? cells : 0;
  if (count <= 1) return Array.from({ length: count }, (_, index) => index);
  return [0, count - 1, ...Array.from({ length: count - 2 }, (_, index) => index + 1)];
}

// 이름을 칸에 나눠 담는다. 첫 칸=성, 마지막 칸=마지막 글자, 가운데 글자는 가운데 칸에 순서대로.
// 이름이 설정 칸보다 길면 칸을 늘려 모든 글자가 한 칸씩 나온다(2026-12-21 owner: 남궁민수 3칸 -> 남|궁|민|수).
// 칸은 MAX_NAME_CELLS까지만 늘리고, 그보다 긴 이름만 가운데 글자를 묶는다. 짧으면 뒤쪽 가운데 칸을 비운다.
const MAX_NAME_CELLS = 12;
function splitNameCells(name, cells) {
  const chars = Array.from(String(name === undefined || name === null ? '' : name).trim());
  const setting = Number.isInteger(cells) && cells >= 2 ? cells : DEFAULT_NAME_CELLS;
  const count = Math.max(setting, Math.min(chars.length, MAX_NAME_CELLS));
  const out = Array.from({ length: count }, () => '');
  if (!chars.length) return out;
  out[0] = chars[0];
  if (chars.length === 1) return out;
  out[count - 1] = chars[chars.length - 1];
  const middle = chars.slice(1, -1);
  const slots = count - 2;
  if (!middle.length || slots < 1) return out;
  if (middle.length <= slots) {
    middle.forEach((char, index) => { out[1 + index] = char; });
    return out;
  }
  const base = Math.floor(middle.length / slots);
  const extra = middle.length % slots;
  let at = 0;
  for (let slot = 0; slot < slots; slot += 1) {
    const size = base + (slot < extra ? 1 : 0);
    out[1 + slot] = middle.slice(at, at + size).join('');
    at += size;
  }
  return out;
}

// 번호를 자릿수 칸으로. 칸보다 긴 번호는 칸 수를 늘려 어떤 자리도 잘리지 않게 한다.
function splitNumberCells(number, cells) {
  const digits = String(Math.max(0, Number(number) || 0));
  const width = Math.max(Number.isInteger(cells) ? cells : 0, digits.length, 1);
  return digits.padStart(width, '0').split('');
}

// 번호 범위의 가장 큰 번호가 칸에 다 들어가는가(3칸 = 999까지, 4칸 = 9999까지).
function numberFitsCells(rangeMax, cells) {
  return Number.isInteger(rangeMax) && rangeMax >= 1 && String(rangeMax).length <= cells;
}

function revealedIndexes(cells, revealed) {
  const count = Math.max(0, Math.min(Number.isInteger(revealed) ? revealed : 0, cells));
  return new Set(revealOrder(cells).slice(0, count));
}

// 칸 공개 상태가 없는 옛 결과는 모두 공개된 것이다.
function revealComplete(reveal) {
  if (!reveal || typeof reveal !== 'object' || !Array.isArray(reveal.values)) return true;
  return !(Number.isInteger(reveal.revealed) && reveal.revealed < reveal.values.length);
}

// 취소·삭제된 당첨자의 칸 공개는 값을 비우고 끝낸 것으로 둔다(값이 어디에도 남지 않고, 공개 대기도 풀린다).
function withdrawReveal(reveal) {
  if (!reveal || typeof reveal !== 'object') return reveal;
  return { by: reveal.by === 'name' ? 'name' : 'number', values: [], revealed: 0, withdrawn: true };
}

// 공개 화면용: 공개한 칸만 글자를 담고 나머지는 null. 값 배열 자체는 내보내지 않는다.
function publicReveal(reveal) {
  if (!reveal || typeof reveal !== 'object' || reveal.withdrawn === true || !Array.isArray(reveal.values) || !reveal.values.length) return null;
  const total = reveal.values.length;
  const revealed = Math.max(0, Math.min(Number.isInteger(reveal.revealed) ? reveal.revealed : 0, total));
  const open = revealedIndexes(total, revealed);
  return {
    by: reveal.by === 'name' ? 'name' : 'number',
    count: total,
    revealed,
    cells: reveal.values.map((value, index) => (open.has(index) ? String(value).slice(0, 12) : null)),
  };
}

module.exports = {
  REVEAL_BY, REVEAL_CELL_CHOICES, DEFAULT_NAME_CELLS, MAX_NAME_CELLS,
  revealOrder, splitNameCells, splitNumberCells, numberFitsCells, revealedIndexes, revealComplete, publicReveal, withdrawReveal,
};
