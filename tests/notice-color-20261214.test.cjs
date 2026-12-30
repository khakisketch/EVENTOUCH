'use strict';

// 공지마다 배경색·글자색 (owner 2026-12-14, 자유 선택). 서버는 #rrggbb만, 둘 다 정하면 3:1 이상만 받는다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseNoticeColor, contrastRatio, MIN_CONTRAST } = require('../server/notice-color');
const { renderComponent } = require('./helpers/render-web-component.cjs');
const { loadWebModule } = require('./helpers/web-module.cjs');
const { noticeColorProblem } = loadWebModule('lib/notice-color.ts');

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');

test('색 값: #rrggbb만 받고 비우면 기본(null), 그 밖은 거부', () => {
  assert.equal(parseNoticeColor('#C8441E'), '#c8441e');
  assert.equal(parseNoticeColor(''), null);
  assert.equal(parseNoticeColor(undefined), null);
  assert.equal(parseNoticeColor(null), null);
  for (const bad of ['red', '#fff', '#12345g', 'url(x)', 12, {}]) assert.equal(parseNoticeColor(bad), false, String(bad));
});

test('읽기 어려운 조합은 서버가 막는다 (흰 글자+노랑 < 3, 흰 글자+초록은 허용)', () => {
  assert.ok(contrastRatio('#ffffff', '#000000') > 20);
  assert.ok(contrastRatio('#ffffff', '#f5c518') < MIN_CONTRAST);
  assert.ok(contrastRatio('#ffffff', '#16a34a') >= MIN_CONTRAST);
  assert.ok(contrastRatio('#111827', '#f5c518') >= MIN_CONTRAST);
});

test('저장 → 공개 → 참가자 카드까지 색이 이어지고 같은 3:1 규칙을 쓴다', () => {
  assert.match(read('server', 'commands', 'preparation.js'), /parseNoticeColor\(input\.color\)[\s\S]*parseNoticeColor\(input\.textColor\)[\s\S]*contrastRatio\(color, textColor\) < MIN_CONTRAST/);
  assert.match(read('server', 'content-publication.js'), /notice: \['title', 'body', 'pinned', 'color', 'textColor', 'at'\]/);
  assert.match(read('server', 'public-events.js'), /'pinned', 'color', 'textColor', 'at'/);
  const shell = read('apps', 'web', 'app', 'event', '[slug]', 'home', 'HomeShell.tsx');
  assert.match(shell, /noticeHex\(notice\.color\)/);
  const web = read('apps', 'web', 'lib', 'notice-color.ts');
  assert.match(web, /NOTICE_MIN_CONTRAST = 3/);
});

test('공지 쓰기의 「카드 색」 단계가 색 고르기를 쓰고, 읽기 어려운 짝은 저장하지 못한다', () => {
  const flow = read('apps', 'web', 'app', 'console', 'events', '[id]', 'notices', 'NoticeFlow.tsx');
  assert.match(flow, /<NoticeColorPicker color=\{words\.color\} textColor=\{words\.textColor\}/);
  assert.match(flow, /noticeColorProblem\(words\.color, words\.textColor\)/);
});

test('참가자의 공지 블록과 콘솔의 색 고르기가 같은 색을 그린다: 고르지 않으면 기본 블록, 글자색만 골라 읽기 어려우면 읽히는 색 (owner 2026-12-30)', () => {
  const block = (colors) => {
    const document = renderComponent('../event/[slug]/home/NoticeBlocks', { notices: [{ id: 'a', title: '제목', body: '![사진](file:p)\n\n내용', ...colors }], readerName: '', imageSrc: (id) => id });
    const li = document.querySelector('li');
    return [li.getAttribute('style'), li.hasAttribute('data-colored')];
  };
  assert.deepEqual(block({}), [null, false]);
  assert.deepEqual(block({ color: '#1F5FA8', textColor: '#FFFFFF' }), ['background:#1f5fa8;color:#ffffff', true], '사진이 있어도 칠한다');
  assert.match(block({ color: '#1f5fa8' })[0], /^background:#1f5fa8;color:#fff/i, '배경만 고르면 그 위에서 읽히는 글자색');
  assert.deepEqual(block({ textColor: '#c8441e' }), ['color:#c8441e', true]);
  assert.doesNotMatch(block({ textColor: '#ffffff' })[0], /color:#ffffff/, '예전에 흰 글자만 골라 둔 공지도 연한 블록에서 읽힌다');
  // 새로 고를 때는 저장하기 전에 막는다.
  assert.match(noticeColorProblem('', '#ffffff'), /읽기 어렵습니다/);
  assert.equal(noticeColorProblem('', '#c8441e'), null);
  assert.equal(noticeColorProblem('#1f5fa8', '#ffffff'), null);
  assert.match(read('apps', 'web', 'app', 'console', 'events', '[id]', 'NoticeColorPicker.tsx'), /<NoticeBlocks /, '미리보기는 참가자가 보는 블록이다');
});

test('공지 색 고르기는 접지 않고 다 보이며 이름 붙은 조합을 고른다 (owner 2026-12-14: 너무 어렵다 · 2026-12-28: 접힘 금지)', () => {
  const picker = read('apps', 'web', 'app', 'console', 'events', '[id]', 'NoticeColorPicker.tsx');
  assert.doesNotMatch(picker, /<details/);
  for (const name of ['기본', '파랑', '초록', '빨강', '노랑', '검정']) assert.match(picker, new RegExp(`name: "${name}"`));
  assert.match(picker, /직접 고르기/);
});
