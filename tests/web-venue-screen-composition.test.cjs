'use strict';

// Locks the approved venue screen (DESIGN.md "행사장 대형 화면 확정 구성",
// mockup screen-options.html, option A "어두운 무대"): every scene except the
// draw sits on the dark stage, sized for a room; the program row in progress
// is highlighted from the server's clock. Selection rules, the draw scene and
// the stale notice do not change.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = path.join(__dirname, '../apps/web/app/screen/[slug]');
const board = fs.readFileSync(path.join(dir, 'DisplayBoard.tsx'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'board-stage.module.css'), 'utf8');
const ts = require(path.join(__dirname, '../apps/web/node_modules/typescript'));

function sessionLive() {
  const start = board.indexOf('function sessionLive');
  const source = board.slice(start, board.indexOf('\n}\n', start) + 3);
  const code = ts.transpileModule(`type ProgramItem = { date: string; start: string; end: string };\n${source}\nglobalThis.sessionLive = sessionLive;`, { compilerOptions: { target: 'ES2020' } }).outputText;
  const sandbox = { Date, Number, globalThis: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);
  return sandbox.sessionLive;
}

test('every scene but the draw is on the dark stage', () => {
  assert.match(board, /drawSelected \? drawStyles\.cinematicBoard : stageStyles\.dark/u);
  assert.match(board, /display-board display-idle \$\{stageStyles\.dark\}/u);
  assert.match(board, /<section className=\{`display-board \$\{stageStyles\.dark\}`\} aria-live="off">/u);
  assert.match(css, /\.dark:global\(\.display-board\)\s*\{[^}]*background:\s*var\(--stage\)/su);
  assert.match(css, /\.dark:global\(\.display-board\)\s*\{[^}]*position:\s*fixed/su, 'the stage fills the screen like the draw stage');
});

test('type is sized for a room, not for a window', () => {
  assert.match(css, /\.display-frame\) h2\s*\{[^}]*font-size:\s*clamp\(34px,\s*6vw,\s*116px\)/su);
  assert.match(css, /\.poll-row\)\s*\{[^}]*font-size:\s*clamp\(18px,\s*2\.7vw,\s*52px\)/su);
});

test('a poll is one row per option with the leader in orange, and counts stay public', () => {
  assert.match(board, /data-leader=\{count > 0 && count === Math\.max/u);
  assert.match(board, /<span className="poll-name">\{option\}<\/span>/u);
  assert.match(css, /\.poll-row\[data-leader="true"\]\) :global\(\.poll-bar\) span\s*\{[^}]*var\(--brand\)/su);
});

test('the program row in progress is read from the server clock', () => {
  assert.match(board, /serverOffsetRef\.current = serverDate - Date\.now\(\)/u);
  assert.match(board, /res\.headers\.get\("date"\)/u);
  assert.match(board, /data-live=\{live \? "true" : undefined\}/u);
  assert.match(css, /\.program-item\[data-live="true"\]\)\s*\{[^}]*var\(--brand\)/su);
  const live = sessionLive();
  const at = (text) => Date.parse(`2027-01-16T${text}:00`);
  const session = { date: '2027-01-16', start: '09:30', end: '10:30' };
  assert.equal(live(session, '', at('09:29')), false);
  assert.equal(live(session, '', at('09:30')), true, 'the start minute counts');
  assert.equal(live(session, '', at('10:29')), true);
  assert.equal(live(session, '', at('10:30')), false, 'the end minute does not');
  assert.equal(live({ ...session, date: '' }, '2027-01-16', at('10:00')), true, 'the event date fills a missing day');
  assert.equal(live({ date: '2027-01-16', start: '09:30', end: '' }, '', at('10:00')), false, 'no end, no highlight');
  assert.equal(live(session, '', 0), false, 'no clock yet, no highlight');
});

test('selection rules, the draw scene and the stale notice are unchanged', () => {
  for (const text of ['data.display.type === "poll"', 'module.revealed', 'boardQuestions(data).slice(0, 4)', 'data.photos.slice(0, 6)', 'richPlainText', 'DrawReveal', '연결 확인 중 · 마지막 화면입니다', 'prefersReducedMotion']) {
    assert.ok(board.includes(text), `${text} stays`);
  }
});

// 2026-11-29 (운영 흐름 2-2): an open, unrevealed quiz goes on air as its
// problem scene — title, join QR and the response count, never the answer.
test('an open quiz airs its problem scene; the answer scene stays reveal-gated', () => {
  assert.match(board, /data\.display\.type === "quiz" && module && module\.type === "quiz" && module\.status === "OPEN"/u);
  assert.match(board, /key: `quiz-problem-\$\{module\.id\}`/u);
  assert.match(board, /퀴즈 진행 중/u);
  assert.match(board, /폰으로 참여하세요 · \{module\.responseCount\}명 응답/u);
  assert.match(board, /responseCount: Number\(module\.count\) \|\| 0/u, 'the scene reads the public aggregate count');
  // The answer scene still requires revealed; the answer text renders only there.
  const answerScene = board.indexOf('module.revealed)');
  const problemScene = board.indexOf('module.status === "OPEN"');
  assert.ok(answerScene > 0 && problemScene > answerScene, 'answer scene first, problem scene after');
  assert.doesNotMatch(board.slice(problemScene, problemScene + 800), /module\.answer/u, 'no answer in the problem scene');
});

// Reopened 2026-11-19: depth and hierarchy over the same markup and sizes.
test('the stage carries a brand glow, an orange mark and a banded current session', () => {
  assert.match(css, /\.dark:global\(\.display-board\)\s*\{[^}]*background-image:\s*[^;]*radial-gradient/su);
  assert.match(css, /\.display-content\) > h1::before\s*\{[^}]*background:\s*var\(--brand\)/su, 'an orange mark leads the event name');
  assert.match(css, /\.display-brand\)::first-letter\s*\{[^}]*var\(--brand\)/su, 'the wordmark keeps its orange E');
  assert.match(css, /\.program-item\[data-live="true"\]\)\s*\{[^}]*background:\s*color-mix\([^}]*var\(--brand\)/su, 'the session in progress is a lit band');
  assert.match(css, /\.poll-row\[data-leader="true"\]\) strong\s*\{[^}]*var\(--brand\)/su, 'the leader count is lit with its bar');
});

// Reopened 2026-11-20: no one-sided accents (side-tabs) on the stage. A question is one rounded
// card with a full border; the session in progress is a lit band with a full ring.
test('the stage has no side-tab: questions and the live row use a full border and a wash', () => {
  assert.doesNotMatch(css, /border-(?:left|right|inline-start|inline-end)\s*:\s*[2-9]px/u, 'no thick one-sided border');
  assert.match(css, /\.display-question\)\s*\{[^}]*border:\s*1px solid color-mix\([^}]*var\(--brand\)[^}]*border-radius:[^}]*background:\s*var\(--board-wash-faint\)/su, 'a question is a full-bordered card on a faint wash');
  assert.match(css, /\.program-item\[data-live="true"\]\)\s*\{[^}]*box-shadow:\s*inset 0 0 0 clamp\([^}]*var\(--brand\)/su, 'the live row has a full ring');
  assert.doesNotMatch(css, /box-shadow:\s*inset clamp\(/u, 'and no inset bar on one side');
  assert.match(board, /\[session\.place, live \? "진행 중" : ""\]/u, 'the live row also says so in words');
});
