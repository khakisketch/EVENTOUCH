// 이벤트를 고치는 사이 다른 사람이 바꾼 것 위에, 이 창에서 바꾼 것만 얹는다. 투표의 질문과 보기, 퀴즈의 문제들은
// 서버가 통째로 바꾸므로, 창을 연 때의 값을 그대로 보내면 그사이 바뀐 것이 말없이 옛것으로 돌아간다.

import { movedWords, overLatest } from "../moved-answer";
import type { Draft, QuizDraft } from "./make-model";

/** 문제의 내용. 보기를 고르는 문제는 보기와 정답, 직접 쓰는 문제는 정답 말만 견준다. */
const bare = (quiz: QuizDraft | undefined) => (quiz ? JSON.stringify(quiz.kind === "choice" ? [quiz.text, quiz.options, quiz.options[quiz.right] ?? ""] : [quiz.text, quiz.words]) : "");
const names = (draft: Draft) => draft.options.map((option) => option.text.trim()).filter(Boolean).join("\n");
const at = (list: QuizDraft[], id: string | undefined) => (id ? list.find((quiz) => quiz.id === id) : undefined);

/** seen = 질문을 연 때의 값, mine = 이 창에서 답한 값, latest = 지금 값. stop = 저장하기 전에 알릴 말(없으면 빈 말). */
export function mergeDraft(seen: Draft, mine: Draft, latest: Draft): { next: Draft; stop: string } {
  const { next, moved } = overLatest(seen, { ...mine, quizzes: seen.quizzes, cur: seen.cur, at: seen.at }, latest);
  // 응답을 놓친 저장이 이미 끝나 내 보기가 들어가 있으면(이제 id가 있다) 바뀐 것이 아니다.
  if (moved && !(moved === "options" && names(latest) === names(mine))) return { next, stop: movedWords(moved === "name" || moved === "ask" ? latest[moved] : "") };
  const touched = (quiz: QuizDraft) => bare(quiz) !== bare(at(seen.quizzes, quiz.id));
  for (const quiz of mine.quizzes) {
    if (!quiz.id || !touched(quiz)) continue;
    const now = at(latest.quizzes, quiz.id);
    const was = at(seen.quizzes, quiz.id);
    if (now?.locked) return { next, stop: "그사이 참가자가 답을 보내 이 문제는 바꿀 수 없습니다." };
    if (now && bare(now) !== bare(was) && bare(now) !== bare(quiz)) return { next, stop: movedWords(now.text) };
    if (!now && was) return { next, stop: "그사이 다른 곳에서 이 문제를 지웠습니다. 한 번 더 누르면 새 문제로 넣습니다." };
  }
  const dropped = (id: string | undefined) => Boolean(at(seen.quizzes, id)) && !at(mine.quizzes, id);
  const order = (list: QuizDraft[]) => list.flatMap((quiz) => (quiz.id && !dropped(quiz.id) ? [quiz.id] : []));
  const kept = latest.quizzes.filter((quiz) => !dropped(quiz.id)).map((quiz) => { const own = at(mine.quizzes, quiz.id); return own && touched(own) ? own : quiz; });
  const wanted = order(mine.quizzes);
  // 내가 차례를 바꿨으면 그 차례대로 두고, 그사이 새로 생긴 문제는 뒤에 붙인다.
  if (wanted.join(" ") !== order(seen.quizzes).join(" ")) { const rank = (quiz: QuizDraft) => { const index = wanted.indexOf(quiz.id ?? ""); return index < 0 ? wanted.length : index; }; kept.sort((one, two) => rank(one) - rank(two)); }
  // 응답을 놓친 저장이 이미 넣은 문제는 한 번 더 넣지 않는다.
  const there = (quiz: QuizDraft) => latest.quizzes.some((now) => !at(seen.quizzes, now.id) && bare(now) === bare(quiz));
  const added = mine.quizzes.filter((quiz) => !at(latest.quizzes, quiz.id) && !at(seen.quizzes, quiz.id) && !there(quiz)).map((quiz) => ({ ...quiz, id: undefined }));
  return { next: { ...next, quizzes: [...kept, ...added] }, stop: "" };
}
