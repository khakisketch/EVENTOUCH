'use strict';

// 한 화면에 띄운 공지(owner 2026-12-28: 한 TV에 여러 개를 띄우면 차례로 나온다).
// 하나면 noticeId만 적고, 둘 이상이면 noticeIds에 띄운 차례대로 모두 적는다. noticeId는 늘 첫 것이라 예전에 읽던 곳도 그대로 맞다.

const { putScreenContent, returnToBase } = require('./screen-content');

const NOTICES_ON_SCREEN_MAX = 10;

function plain(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/** 이 화면이 보이고 있는 공지의 id. 공지 화면이 아니면 빈 배열. */
function noticeIdsOf(display) {
  const source = plain(display);
  if (source.type !== 'notice') return [];
  const ids = Array.isArray(source.noticeIds) ? source.noticeIds : [source.noticeId];
  return [...new Set(ids.filter((id) => typeof id === 'string' && id))].slice(0, NOTICES_ON_SCREEN_MAX);
}

function noticeTarget(ids) {
  return { noticeId: ids[0] || null, ...(ids.length > 1 ? { noticeIds: [...ids] } : {}) };
}

/**
 * 지우거나 휴대폰에서 내린 공지를 나오던 화면에서 뺀다. 같이 나오던 공지가 있으면 그것은 계속 나오고, 없으면 원래 화면으로 돌아간다.
 * 가림은 「화면 복원」으로만 풀린다: 띄운 공지가 없어져도 유지한다.
 */
function dropNotice(workspace, id, now) {
  const main = noticeIdsOf(workspace.display);
  if (main.includes(id)) {
    const rest = main.filter((item) => item !== id);
    const mask = workspace.display.hidden === true ? { hidden: true } : {};
    workspace.display = rest.length ? { type: 'notice', moduleId: null, ...noticeTarget(rest), at: now, ...mask } : { type: 'idle', moduleId: null, at: now, ...mask };
  }
  for (const screen of Array.isArray(workspace.screens) ? workspace.screens : []) {
    if (!screen || typeof screen !== 'object' || screen.deletedAt) continue;
    const content = plain(screen.content);
    const shown = content.kind === 'program' ? noticeIdsOf(content.display) : [];
    if (!shown.includes(id)) continue;
    const rest = shown.filter((item) => item !== id);
    if (rest.length) putScreenContent(screen, { kind: 'program', display: { type: 'notice', moduleId: null, ...noticeTarget(rest) } }, now);
    else returnToBase(screen, now);
  }
}

module.exports = { NOTICES_ON_SCREEN_MAX, noticeIdsOf, noticeTarget, dropNotice };
