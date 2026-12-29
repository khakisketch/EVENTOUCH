'use strict';

// 한 사람이 창을 열어 둔 사이 다른 사람이 바꾼 것을 말없이 옛것으로 되돌리지 않는다. 이 창에서 바꾼 답만 지금 값 위에 얹고,
// 같은 답을 서로 다르게 바꿨을 때만 바뀐 값을 알리고 한 번 더 묻는다.

const assert = require('node:assert/strict');
const test = require('node:test');
const { EVENT, loadWebModule, readWeb } = require('./helpers/web-module.cjs');

const { overLatest } = loadWebModule(`${EVENT}/moved-answer.ts`);
const { mergeDraft } = loadWebModule(`${EVENT}/live-board/merge-draft.ts`);

const quiz = (id, text, more = {}) => ({ id, text, kind: 'choice', options: ['가', '나'], right: 0, words: [''], ...more });
const draft = (more = {}) => ({ kind: 'quiz', name: '점심 퀴즈', ask: '', options: [], ranking: false, stars: [], quizzes: [quiz('a', '하나'), quiz('b', '둘'), quiz('c', '셋')], cur: quiz('x', ''), at: 0, ...more });
const texts = (result) => result.next.quizzes.map((item) => item.text);

test('내가 바꾼 답만 얹고, 그사이 바뀐 다른 답은 그대로 둔다', () => {
  const seen = { title: '입장 안내', body: '동문입니다', pinned: false };
  assert.deepEqual(overLatest(seen, { ...seen, title: '점심 안내' }, { ...seen, body: '서문입니다' }), { next: { title: '점심 안내', body: '서문입니다', pinned: false }, moved: null });
  assert.equal(overLatest(seen, { ...seen, title: '점심 안내' }, { ...seen, title: '저녁 안내' }).moved, 'title');
  assert.equal(overLatest(seen, { ...seen, title: '점심 안내' }, { ...seen, title: '점심 안내' }).moved, null);
});

test('투표의 질문을 고치는 사이 바뀐 보기는 남는다', () => {
  const seen = draft({ kind: 'vote', quizzes: [], ask: '점심은?', options: [{ text: '한식' }, { text: '양식' }] });
  const latest = { ...seen, options: [{ text: '한식' }, { text: '중식' }] };
  const { next, stop } = mergeDraft(seen, { ...seen, ask: '점심은 무엇으로 할까요?' }, latest);
  assert.equal(stop, '');
  assert.equal(next.ask, '점심은 무엇으로 할까요?');
  assert.deepEqual(next.options, latest.options);
  assert.match(mergeDraft(seen, { ...seen, ask: '저녁은?' }, { ...seen, ask: '아침은?' }).stop, /「아침은\?」/u);
  assert.match(mergeDraft(seen, { ...seen, options: [{ text: '한식' }] }, latest).stop, /^그사이 다른 곳에서 바꿨습니다\./u, '고른 값 같은 것은 코드 말로 읽지 않는다');
});

test('퀴즈 한 문제를 고쳐도 다른 사람이 고치거나 더한 문제는 남는다', () => {
  const seen = draft();
  const mine = { ...seen, quizzes: [quiz('a', '하나 고침'), seen.quizzes[1], seen.quizzes[2]] };
  const latest = draft({ quizzes: [quiz('a', '하나'), quiz('b', '둘 고침'), quiz('c', '셋'), quiz('d', '넷')] });
  assert.deepEqual(texts(mergeDraft(seen, mine, latest)), ['하나 고침', '둘 고침', '셋', '넷']);
  // 다른 사람이 지운 문제를 되살리지 않는다.
  assert.deepEqual(texts(mergeDraft(seen, mine, draft({ quizzes: [quiz('a', '하나'), quiz('c', '셋')] }))), ['하나 고침', '셋']);
  // 새 문제는 맨 뒤에 붙는다.
  const added = mergeDraft(seen, { ...seen, quizzes: [...seen.quizzes, { ...quiz('', '새 문제'), id: undefined }] }, latest);
  assert.deepEqual(texts(added), ['하나', '둘 고침', '셋', '넷', '새 문제']);
});

test('같은 문제를 서로 다르게 고쳤거나 답이 들어왔으면 저장하기 전에 알린다', () => {
  const seen = draft();
  const mine = { ...seen, quizzes: [quiz('a', '내 문제'), seen.quizzes[1], seen.quizzes[2]] };
  const theirs = draft({ quizzes: [quiz('a', '남의 문제'), quiz('b', '둘'), quiz('c', '셋')] });
  assert.match(mergeDraft(seen, mine, theirs).stop, /「남의 문제」/u);
  // 알린 뒤에는 그 값을 본 것으로 치고 내 것으로 저장한다.
  assert.deepEqual(texts(mergeDraft(theirs, { ...theirs, quizzes: mine.quizzes }, theirs)), ['내 문제', '둘', '셋']);
  assert.match(mergeDraft(seen, mine, draft({ quizzes: [quiz('a', '하나', { locked: true }), quiz('b', '둘')] })).stop, /답을 보내/u);
  const gone = draft({ quizzes: [quiz('b', '둘'), quiz('c', '셋')] });
  assert.match(mergeDraft(seen, mine, gone).stop, /지웠습니다\. 한 번 더 누르면 새 문제로 넣습니다\./u);
  const again = mergeDraft(gone, { ...gone, quizzes: [...gone.quizzes, quiz('a', '내 문제')] }, gone);
  assert.deepEqual([again.stop, texts(again), again.next.quizzes.at(-1).id], ['', ['둘', '셋', '내 문제'], undefined]);
});

test('응답을 놓친 저장이 이미 끝났으면 같은 것을 두 번 넣지 않는다', () => {
  const seen = draft();
  const mine = { ...seen, quizzes: [...seen.quizzes, { ...quiz('', '새 문제'), id: undefined }] };
  const done = draft({ quizzes: [...seen.quizzes, quiz('n', '새 문제')] });
  assert.deepEqual(texts(mergeDraft(seen, mine, done)), ['하나', '둘', '셋', '새 문제']);
  const vote = draft({ kind: 'teamVote', quizzes: [], options: [{ id: 't1', text: '1팀' }] });
  const added = { ...vote, options: [...vote.options, { text: '2팀' }] };
  assert.equal(mergeDraft(vote, added, { ...vote, options: [...vote.options, { id: 't2', text: '2팀' }] }).stop, '');
});

test('지우기와 자리 옮기기는 번호가 아니라 그 문제에 적용된다', () => {
  const seen = draft();
  const latest = draft({ quizzes: [quiz('d', '넷'), quiz('a', '하나'), quiz('b', '둘'), quiz('c', '셋')] });
  assert.deepEqual(texts(mergeDraft(seen, { ...seen, quizzes: [seen.quizzes[0], seen.quizzes[2]] }, latest)), ['넷', '하나', '셋']);
  assert.deepEqual(texts(mergeDraft(seen, { ...seen, quizzes: [seen.quizzes[1], seen.quizzes[0], seen.quizzes[2]] }, latest)), ['둘', '하나', '셋', '넷']);
  assert.match(readWeb(`${EVENT}/live-board/EditSteps.tsx`), /picked: string\[\]/u);
});

test('하나씩 고치는 창은 모두 지금 값 위에 얹어 저장한다', () => {
  for (const name of ['notices/NoticeFlow.tsx', 'settings/BasicsSteps.tsx', 'settings/ScheduleSteps.tsx', 'settings/VenueSteps.tsx']) {
    const source = readWeb(`${EVENT}/${name}`);
    assert.match(source, /overLatest\(/u, name);
    assert.match(source, /movedWords\(/u, name);
  }
});
