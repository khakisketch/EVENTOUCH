'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'app', ...parts), 'utf8').replace(/\r\n/g, '\n');
const programs = ['console', 'events', '[id]', 'programs'];

test('이벤트 만들기는 전용 페이지이고 카드는 선택만 한다', () => {
  const page = read(...programs, 'page.tsx');
  assert.match(page, /NewEventWorkspace/u);
  assert.match(page, /query\.new !== undefined/u);
  assert.match(read(...programs, 'new', 'page.tsx'), /programs\?new=1/u, 'the old address redirects to the list address');
  const view = read(...programs, 'new', 'NewEventWorkspace.tsx');
  assert.match(view, /1 \/ 2 단계/u);
  assert.match(view, /aria-pressed=\{selected\}/u);
  assert.match(view, /선택됨/u);
  assert.match(view, /내용 작성/u);
  assert.match(view, /programs\?create=\$\{encodeURIComponent\(chosen\.moduleType\)\}/u);
  assert.match(view, /templateDrawPath\(chosen, eventId\)/u);
  assert.match(view, /기능 켜기/u, 'a type switched off keeps its enable link');
  assert.match(view, /canManage/u);
  assert.match(view, /archived/u);
  const tile = view.slice(view.indexOf('<button type="button" className={styles.tile}'));
  assert.doesNotMatch(tile.slice(0, 400), /router\.push/u, 'picking a card never navigates');
});

test('기존 만들기 창(TemplateChooser)은 그대로 남아 있다', () => {
  const chooser = read(...programs, 'TemplateChooser.tsx');
  assert.match(chooser, /export default function TemplateChooser/u);
  assert.match(chooser, /export function TemplateGroups/u);
  assert.match(chooser, /export function templateDrawPath/u);
});

test('투표 대형 화면: 표 수 옆 굵은 %, 총 N표 · 1인 1표, QR 안내', () => {
  const board = read('screen', '[slug]', 'DisplayBoard.tsx');
  assert.match(board, /className="poll-pct">\{ratio\}%/u);
  // 2026-12-28: 여러 개 고르는 투표는 고를 수 있는 개수를 말한다(1인 2표).
  assert.match(board, /총 \{total\}표 · 1인 \{data\.voteBoard && module === data\.voteBoard \? data\.voteBoard\.picks : 1\}표/u);
  assert.match(board, /module\.resultsHidden \? null : <p className="poll-total"/u, 'a hidden tally shows no total');
  const join = read('screen', '[slug]', 'JoinCard.tsx');
  assert.match(join, /또는 홈에서 「프로그램」 선택/u);
  const css = read('screen', '[slug]', 'board-stage.module.css');
  assert.match(css, /\.poll-pct\)/u);
  assert.match(css, /\.poll-total\)/u);
});
