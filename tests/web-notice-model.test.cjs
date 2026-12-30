'use strict';

// 공지사항의 순수 모델: 어디에 나오는지 적는 말, 띄우고 내릴 때 서버에 보내는 것.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { loadWebModule, readWeb, EVENT } = require('./helpers/web-module.cjs');
const model = loadWebModule(`${EVENT}/notices/notice-model.ts`);

const plain = (value) => JSON.parse(JSON.stringify(value));
const raw = (id, over = {}) => ({ id, title: `공지 ${id}`, body: '내용', published: true, pinned: false, version: 3, ...over });
const tv = (id, ids, over = {}) => ({ id, name: `${id} TV`, content: ids ? { kind: 'program', display: { type: 'notice', noticeId: ids[0], ...(ids.length > 1 ? { noticeIds: ids } : {}) } } : { kind: 'base' }, baseContent: { kind: 'welcome' }, presence: { state: 'connected' }, revokedAt: null, revision: 1, ...over });
const shownOf = (notice, display, tvs) => model.noticeShown(notice.id, display, tvs);

test('고쳐 두고 아직 안 보인 글이 있으면 새 글을 보이고 그렇다고 알린다', () => {
  const notice = model.parseNotice(raw('a', { draft: { title: '바뀐 제목', body: '바뀐 내용', pinned: false } }));
  assert.equal(notice.title, '바뀐 제목');
  assert.equal(notice.waiting, true);
  assert.equal(model.parseNotice(raw('a')).waiting, false);
  assert.equal(model.parseNotice(raw('a', { published: false, draft: { title: '바뀐 제목' } })).waiting, false, '아직 안 나온 공지에는 기다리는 글이 없다');
  assert.equal(model.parseNotice({ title: 'id 없음' }), null);
});

test('고정한 공지가 먼저, 나머지는 저장된 차례 그대로', () => {
  const list = model.parseNotices({ notices: [raw('a'), raw('b', { pinned: true }), null, raw('c')] });
  assert.deepEqual(list.map((item) => item.id), ['b', 'a', 'c']);
});

test('휴대폰에서 공지가 보이는지: 공개 전, 보임, 숨김, 보관', () => {
  const page = (published) => ({ pageExperience: { published } });
  for (const stage of ['READY', 'LIVE', 'ENDED']) assert.equal(model.phoneStateOf({ stage }, page({})), 'open', stage);
  assert.equal(model.phoneStateOf({ stage: 'DRAFT' }, page({})), 'early');
  assert.equal(model.phoneStateOf({ stage: 'ARCHIVED' }, page({})), 'closed');
  assert.equal(model.phoneStateOf({ stage: 'LIVE' }, page({ showAnnouncements: false })), 'off');
});

test('줄에 적는 말은 지금 실제로 나오는 곳만 센다', () => {
  const notice = model.parseNotice(raw('a'));
  const on = tv('휴게실', ['a']);
  const cut = tv('로비', ['a'], { presence: { state: 'lost' } });
  const both = model.noticeWhere(notice, shownOf(notice, {}, [on, cut]), 'open');
  assert.match(both.note, /휴게실 TV/);
  assert.match(both.note, /참가자 휴대폰/);
  assert.doesNotMatch(both.note, /로비/, '연결이 끊긴 TV에 나온다고 하지 않는다');
  assert.equal(both.hot, true);
  assert.equal(model.cutTvs(shownOf(notice, {}, [on, cut])).length, 1);
  const none = (over, phones) => model.noticeWhere({ ...notice, ...over }, shownOf(notice, {}, []), phones).note;
  assert.equal(none({ published: false }, 'open'), '아직 띄우지 않음');
  assert.match(none({}, 'early'), /행사를 공개하면/);
  assert.match(none({}, 'off'), /숨겨 두었습니다/);
  assert.match(none({}, 'closed'), /나오지 않습니다/);
});

test('띄우기: 처음이면 휴대폰에도 올리고, 다른 공지가 나오는 TV에는 더한다', () => {
  const notice = model.parseNotice(raw('a', { published: false }));
  const steps = plain(model.showSteps(notice, [{ kind: 'main' }, { kind: 'screen', id: '휴게실' }, { kind: 'screen', id: '로비' }], { type: 'notice', noticeId: 'z' }, [tv('휴게실', ['b']), tv('로비', null)]));
  assert.deepEqual(steps[0], { command: 'notice.publish', payload: { id: 'a', expectedVersion: 3, published: true } });
  assert.deepEqual(steps[1], { command: 'display.set', payload: { type: 'notice', noticeId: 'z', noticeIds: ['z', 'a'] } });
  assert.deepEqual(steps.slice(2).map((step) => [step.payload.targets, step.payload.content.display]), [
    [['휴게실'], { type: 'notice', noticeId: 'b', noticeIds: ['b', 'a'] }], [['로비'], { type: 'notice', noticeId: 'a' }],
  ]);
  const again = plain(model.showSteps({ ...notice, published: true }, [{ kind: 'screen', id: '휴게실' }], {}, [tv('휴게실', ['a'])]));
  assert.deepEqual(again.map((step) => step.payload.content.display), [{ type: 'notice', noticeId: 'a' }], '이미 있으면 두 번 넣지 않는다');
});

test('내리기: 같이 나오던 공지는 남기고, 혼자였으면 원래 화면으로 돌아간다', () => {
  const notice = model.parseNotice(raw('a'));
  const steps = plain(model.lowerSteps(notice, { type: 'notice', noticeId: 'a' }, [tv('휴게실', ['a', 'b']), tv('로비', ['a']), tv('강당', ['b'])]));
  assert.deepEqual(steps, [
    { command: 'display.set', payload: { type: 'idle' } },
    { command: 'screen.content.set', payload: { targets: ['휴게실'], expected: {}, content: { kind: 'program', display: { type: 'notice', noticeId: 'b' } } } },
    { command: 'screen.content.set', payload: { targets: ['로비'], expected: {}, content: { kind: 'base' } } },
  ]);
  const tvs = [tv('휴게실', ['a', 'b'])];
  const line = model.lowerSentence(notice, shownOf(notice, {}, tvs), {});
  assert.match(line, /휴게실 TV에는 다른 공지가 계속 나옵니다/);
  // 여러 곳에 나오면 한 대만 골라 내릴 수 있다(owner 2026-12-30).
  const every = [tv('휴게실', ['a', 'b']), tv('로비', ['a'])];
  assert.deepEqual(plain(model.lowerPlaces(notice, shownOf(notice, {}, every), {})).map((place) => [place.target.id, place.note]), [['휴게실', '다른 공지는 계속 나옵니다'], ['로비', '내리면 환영 화면이 나옵니다']]);
  const one = plain(model.lowerSteps(notice, { type: 'notice', noticeId: 'a' }, every, [{ kind: 'screen', id: '로비' }]));
  assert.deepEqual(one.map((step) => [step.command, step.payload.targets]), [['screen.content.set', ['로비']]], 'the venue screen and the other TV keep it');
  assert.match(line, /참가자 휴대폰의 공지사항에는 그대로 남습니다/);
});

test('고치면 바로 보이게 저장하고, 아직 안 띄운 공지는 그대로 안 보인다', () => {
  const notice = model.parseNotice(raw('a'));
  const save = plain(model.saveStep(notice, { ...notice, title: ' 새 제목 ' }));
  assert.equal(save.payload.title, '새 제목');
  assert.equal(save.payload.published, true);
  assert.equal(save.payload.expectedVersion, 3);
  for (const key of ['body', 'pinned', 'color', 'textColor']) assert.ok(key in save.payload, key);
  assert.equal(model.saveStep({ ...notice, published: false }, notice).payload.published, false);
});

test('줄에 보일 앞부분은 서식 기호를 뺀다', () => {
  assert.equal(model.firstWords('**4층** 라운지로 [지도](https://a.b) ![약도](file:x)'), '4층 라운지로 지도 사진');
  assert.equal(model.firstWords('가'.repeat(70)).length, 61);
  // 편집기가 저장하는 모양 그대로: 이름 자리와 &가 쓴 대로 보인다.
  assert.equal(model.firstWords('\\[이름\\]님, Q&amp;A 시간입니다 \\*'), '[이름]님, Q&A 시간입니다 *');
});

test('서버가 자르는 길이를 넘은 글은 저장하기 전에 몇 자를 줄일지 말한다', () => {
  const server = readFileSync(join(__dirname, '..', 'server', 'commands', 'preparation.js'), 'utf8');
  assert.match(server, new RegExp(`requireText\\(ctx, input\\.body, '공지 내용', ${model.BODY_MAX}, 'body'\\)`));
  assert.equal(model.bodyProblem(`  ${'가'.repeat(model.BODY_MAX)}  `), '');
  assert.match(model.bodyProblem('가'.repeat(model.BODY_MAX + 1200)), /1,200자를 줄여/);
  // 쓰는 창과 고치는 창이 모두 막는다.
  const flow = readWeb(`${EVENT}/notices/NoticeFlow.tsx`);
  assert.match(flow, /const long = bodyProblem\(words\.body\);/);
  assert.match(flow, /uploading \|\| Boolean\(long\)/);
  assert.match(flow, /key === "body" \? bodyProblem\(words\.body\) : ""/);
});

test('the notice editor keeps a small safe subset, uploads pictures instead of embedding them, and is a named text box', () => {
  const editor = readWeb(`${EVENT}/content/RichEditor.tsx`);
  assert.match(editor, /heading: false, blockquote: false, code: false, codeBlock: false, horizontalRule: false, strike: false, underline: false/u, 'only the stored subset can be typed or pasted');
  assert.match(editor, /Markdown\.configure\(\{ markedOptions: \{ gfm: true, breaks: true \} \}\)/u, 'old plain-text line breaks survive');
  assert.match(editor, /!\[\$\{[^`]*\}\]\(file:\$\{String\(node\.attrs\?\.fileId \?\? ""\)\}\)/u, 'a picture is written as ![alt](file:id)');
  assert.match(editor, /isAllowedUri: \(url: string\) => Boolean\(safeHref\(url\)\)/u, 'only safe addresses become links');
  assert.match(editor, /handlePaste[\s\S]*handleDrop/u, 'pasted and dropped pictures are uploaded');
  assert.match(editor, /fitImage\(original\)/u, 'and shrunk to the server limit first');
  assert.match(editor, /role: "textbox"[\s\S]*"aria-multiline": "true"[\s\S]*"aria-labelledby": labelledBy/u);
  assert.match(editor, /aria-label=\{label\} title=\{label\} aria-pressed=\{active\}/u);
  assert.match(readWeb(`${EVENT}/content/rich-editor.module.css`), /\.tool\s*\{[^}]*min-height:\s*44px/su);
  assert.match(readWeb('app/event/[slug]/home/NoticeBlocks.tsx'), /leadPicture\(notice\.body\)[\s\S]*<RichText className=\{S\.text\} source=\{rest\} imageSrc=\{imageSrc\}/u, 'attendees read the same stored text');
});
