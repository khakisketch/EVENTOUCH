'use strict';

// TV(독립 스크린) 한 대에 지금 보이는 것과, 내리면 돌아갈 것 — 한 규칙(owner 2026-12-28).
//
// 화면 내용은 두 가지다.
//   늘 나오는 것(STANDING): 환영 화면, 타임테이블, 입장 현황, 입장·퇴장 고객, 자동 순환, 행사 대형 화면과 같게
//   잠깐 띄우는 것: 공지·추첨·퀴즈·투표·Q&A·직접 꾸민 화면(program, quiz)
// 잠깐 띄우는 것을 올릴 때 그 전에 늘 나오던 것을 baseContent에 적어 두고, 내리면 그것으로 돌아간다.
// 잠깐 띄운 것 위에 다른 것을 띄워도 적어 둔 것은 바뀌지 않는다(내리면 늘 나오던 화면이다).
//
// 입장·퇴장 고객(checkins)은 둘 사이에 있다: 하루 내내 나와서 이벤트를 내리면 다시 나오지만, 「내리기」로 직접 내리기도 한다.
// 그래서 그 전에 늘 나오던 것을 usualContent에 따로 적어 두고, 직접 내리면 그것으로 돌아간다.

const STANDING_KINDS = new Set(['follow', 'rotation', 'welcome', 'timetable', 'attendance', 'checkins']);

function standing(content) {
  return Boolean(content && typeof content === 'object' && !Array.isArray(content) && STANDING_KINDS.has(content.kind));
}

/** 내리면 돌아갈 내용. contentBeforeQuiz는 이 규칙 전에 시작한 퀴즈가 남긴 값이다. */
function baseContentOf(screen) {
  if (screen && standing(screen.content)) return screen.content;
  if (screen && standing(screen.baseContent)) return screen.baseContent;
  if (screen && standing(screen.contentBeforeQuiz)) return screen.contentBeforeQuiz;
  return { kind: 'welcome' };
}

/** 입장·퇴장 고객을 직접 내리면 나올 내용. */
function usualContentOf(screen) {
  const base = baseContentOf(screen);
  if (base.kind !== 'checkins') return base;
  const usual = screen.usualContent;
  return standing(usual) && usual.kind !== 'checkins' ? usual : { kind: 'welcome' };
}

/** 내용을 바꾸고 개정 번호를 올린다(낡은 요청이 409로 멈추게). */
function putScreenContent(screen, content, now) {
  const base = baseContentOf(screen);
  const usual = usualContentOf(screen);
  if (content.kind === 'checkins') screen.usualContent = structuredClone(usual);
  else if (standing(content)) delete screen.usualContent;
  screen.content = structuredClone(content);
  if (standing(content)) delete screen.baseContent;
  else screen.baseContent = structuredClone(base);
  delete screen.contentBeforeQuiz;
  screen.contentAt = now;
  screen.revision = (Number.isSafeInteger(screen.revision) ? screen.revision : 0) + 1;
  screen.updatedAt = now;
}

function returnToBase(screen, now) {
  putScreenContent(screen, baseContentOf(screen), now);
}

/** 입장·퇴장 고객을 내린다. 이벤트가 위에 떠 있으면 이벤트는 그대로 두고, 그 이벤트를 내린 뒤에 나올 것만 바꾼다. */
function dropCheckins(screen, now) {
  const usual = structuredClone(usualContentOf(screen));
  if (standing(screen.content)) { putScreenContent(screen, usual, now); return; }
  screen.baseContent = usual;
  delete screen.usualContent;
  screen.revision = (Number.isSafeInteger(screen.revision) ? screen.revision : 0) + 1;
  screen.updatedAt = now;
}

module.exports = { STANDING_KINDS, baseContentOf, usualContentOf, putScreenContent, returnToBase, dropCheckins };
