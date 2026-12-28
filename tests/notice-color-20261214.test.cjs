'use strict';

// 공지마다 배경색·글자색 (owner 2026-12-14, 자유 선택). 서버는 #rrggbb만, 둘 다 정하면 3:1 이상만 받는다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseNoticeColor, contrastRatio, MIN_CONTRAST } = require('../server/notice-color');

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
  const stories = read('apps', 'web', 'app', 'event', '[slug]', 'home', 'HomeStories.tsx');
  assert.match(stories, /style=\{image \? undefined : noticeCardStyle\(story\)\}/);
  assert.match(stories, /noticeInk\(color, textColor\)/);
  const web = read('apps', 'web', 'lib', 'notice-color.ts');
  assert.match(web, /NOTICE_MIN_CONTRAST = 3/);
});

test('공지 쓰기의 「카드 색」 단계가 색 고르기를 쓰고, 읽기 어려운 짝은 저장하지 못한다', () => {
  const flow = read('apps', 'web', 'app', 'console', 'events', '[id]', 'notices', 'NoticeFlow.tsx');
  assert.match(flow, /<NoticeColorPicker color=\{words\.color\} textColor=\{words\.textColor\}/);
  assert.match(flow, /noticeColorProblem\(words\.color, words\.textColor\)/);
});

test('참가자의 공지 목록(메뉴)도 같은 색을 그린다 — 스토리 카드만이 아니다', () => {
  const list = read('apps', 'web', 'app', 'event', '[slug]', 'GuideNoticeList.tsx');
  assert.match(list, /noticeInk\(color, textColor\)/);
  assert.match(list, /data-colored=/);
  assert.match(read('apps', 'web', 'app', 'event', '[slug]', 'public-event.module.css'), /\.noticeList li\[data-colored\] h2/);
});

test('공지 색 고르기는 접지 않고 다 보이며 이름 붙은 조합을 고른다 (owner 2026-12-14: 너무 어렵다 · 2026-12-28: 접힘 금지)', () => {
  const picker = read('apps', 'web', 'app', 'console', 'events', '[id]', 'NoticeColorPicker.tsx');
  assert.doesNotMatch(picker, /<details/);
  for (const name of ['기본', '파랑', '초록', '빨강', '노랑', '검정']) assert.match(picker, new RegExp(`name: "${name}"`));
  assert.match(picker, /직접 고르기/);
});
