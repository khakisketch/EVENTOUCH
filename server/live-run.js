'use strict';

// 라이브 진행(콘솔 전용): 운영자가 정한 순서와 지금까지의 진행. workspace.liveRun에 저장하며
// 공개 투영(public-events)·스크린 투영(screen-projection)에는 싣지 않는다.
// 항목 키: "quizSet:<묶음 id>" · "quizAll"(퀴즈 전체 문항) · "draw:<프로그램 id>" · "poll:<이벤트 id>" · "notice:<공지 id>" · "scene:<장면 id>"
// · "pick:<간단 추첨 id>" · "qa:<Q&A id>" · "survey:<만족도 id>" · "quizRank"(퀴즈 순위 공개) (2026-12-22).

const ORDER_MAX = 200;
const KEY_PATTERN = /^(?:quizAll|quizRank|(?:quizSet|draw|poll|notice|scene|pick|qa|survey):[^\s]{1,120})$/;

function isLiveRunKey(value) {
  return typeof value === 'string' && value.length <= 140 && KEY_PATTERN.test(value);
}

function keys(value) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(value) ? value : []) {
    if (!isLiveRunKey(item) || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= ORDER_MAX) break;
  }
  return out;
}

// 저장된 값이 깨져 있어도 빈 진행으로 읽는다.
function storedLiveRun(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    revision: Number.isSafeInteger(source.revision) && source.revision >= 0 ? source.revision : 0,
    order: keys(source.order),
    current: isLiveRunKey(source.current) ? source.current : null,
    done: keys(source.done),
  };
}

module.exports = { ORDER_MAX, isLiveRunKey, storedLiveRun };
