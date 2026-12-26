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

function list(value) {
  return Array.isArray(value) ? value : [];
}

// 이 행사에 지금 있는 항목을 가리키는 키인가(저장 검증과 삭제 뒤 정리가 같은 규칙을 쓴다).
function liveRunKeyExists(workspace, key) {
  const source = workspace && typeof workspace === 'object' ? workspace : {};
  const modules = list(source.modules);
  if (key === 'quizAll' || key === 'quizRank') return modules.some((item) => item && item.type === 'quiz');
  const at = key.indexOf(':');
  const kind = key.slice(0, at);
  const id = key.slice(at + 1);
  if (kind === 'quizSet') return list(source.quizSets).some((item) => item && item.id === id);
  if (kind === 'draw') return list(source.drawPrograms).some((item) => item && item.id === id);
  if (kind === 'poll') return modules.some((item) => item && item.id === id && item.type === 'poll');
  // 간단 추첨(pick)·Q&A·만족도: 같은 종류의 프로그램이 있어야 한다.
  const moduleType = { pick: 'draw', qa: 'qa', survey: 'survey' }[kind];
  if (moduleType) return modules.some((item) => item && item.id === id && item.type === moduleType);
  if (kind === 'notice') return list(source.notices).some((item) => item && item.id === id);
  if (kind === 'scene') return list(source.screenScenes).some((item) => item && item.id === id);
  return false;
}

// 항목을 지운 뒤: 없는 항목을 가리키는 키를 순서·지금·끝난 목록에서 빼고 판을 올린다(열린 화면은 다시 읽는다).
function pruneLiveRun(workspace) {
  if (!workspace || !workspace.liveRun) return;
  const run = storedLiveRun(workspace.liveRun);
  const keep = (key) => liveRunKeyExists(workspace, key);
  const next = { order: run.order.filter(keep), current: run.current && keep(run.current) ? run.current : null, done: run.done.filter(keep) };
  if (next.order.length === run.order.length && next.done.length === run.done.length && next.current === run.current) return;
  workspace.liveRun = { revision: run.revision + 1, ...next };
}

module.exports = { ORDER_MAX, isLiveRunKey, storedLiveRun, liveRunKeyExists, pruneLiveRun };
