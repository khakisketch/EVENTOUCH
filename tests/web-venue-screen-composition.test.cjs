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
  // 2026-12-21: 화면 꾸미기가 로테이션 장면에도 스타일·칸 모양 속성을 단다.
  assert.match(board, /<section className=\{`display-board \$\{stageStyles\.dark\}`\} style=\{[^\n]*\} data-cell-shape=\{rotationLook\.cellShape \|\| undefined\} aria-live="off" data-surface=\{readOnly \? "display" : undefined\}>/u);
  assert.match(css, /\.dark:global\(\.display-board\)\s*\{[^}]*background:\s*var\(--stage\)/su);
  assert.match(css, /\.dark:global\(\.display-board\)\s*\{[^}]*position:\s*fixed/su, 'the stage fills the screen like the draw stage');
});

test('type is sized for a room, not for a window', () => {
  assert.match(css, /\.display-frame\) h2\s*\{[^}]*font-size:\s*clamp\(34px,\s*6vw,\s*116px\)/su);
  // 2026-12-08 (E-01): the poll row keeps the room-scale size as its ceiling (--poll-font) and steps
  // down to what one row may take, so eight options still fit one screen.
  assert.match(css, /\.poll-rows\)\s*\{[^}]*--poll-font:\s*clamp\(18px,\s*2\.7vw,\s*52px\)/su);
  assert.match(css, /\.poll-row\)\s*\{[^}]*font-size:\s*min\(var\(--poll-font\),/su);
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

// 2026-12-01 (live focus V2): an on-air quiz is one stage. While it takes answers and once
// it is revealed it keeps the key `quiz-${id}`, so the question and the QR card stay in
// place; only the status words and the slot below the rule change. The answer never
// renders before the reveal, and a closed unrevealed quiz holds the public response count.
test('an on-air quiz keeps one stage; the answer stays reveal-gated', () => {
  // The live-quiz branch (quiz-board-scene.tsx) precedes this one; the single-quiz scene starts at its own module check.
  const start = board.indexOf('data.display.type === "quiz" && module');
  const scene = board.slice(start, board.indexOf('data.display.type === "draw" && module', start));
  assert.match(scene, /\(module\.revealed \|\| module\.status === "OPEN" \|\| module\.status === "CLOSED"\)/u, 'an on-air quiz remains after closing');
  assert.match(scene, /key: `quiz-\$\{module\.id\}`/u);
  assert.doesNotMatch(board, /quiz-problem/u, 'no separate problem scene key');
  assert.equal((scene.match(/key:/gu) ?? []).length, 1, 'one key for the whole quiz');
  assert.match(scene, /답변 받는 중/u);
  assert.match(scene, /정답 공개/u);
  assert.match(scene, /휴대폰으로 답변하세요/u);
  assert.match(scene, /\$\{module\.responseCount\}명 응답/u);
  assert.match(board, /responseCount: Number\(module\.count\) \|\| 0/u, 'the scene reads the public aggregate count');
  // The answer text is only reachable through the revealed flag: the one render is a
  // `revealed ? module.answer : ...` ternary, and every other read (the length for the size
  // tier) is guarded on the same line. Outside toBoard's mapping nothing else reads it.
  assert.match(scene, /const revealed = module\.revealed;/u);
  assert.match(scene, /\{revealed \? module\.answer : closed \? "정답 공개 전입니다" : "휴대폰으로 답변하세요"\}/u);
  assert.match(scene, /const answerLength = revealed \? Array\.from\(module\.answer\)\.length : 0;/u);
  const reads = board.split('\n').filter((line) => /module\.answer/u.test(line) && !/text\(module\.answer\)/u.test(line));
  assert.equal(reads.length, 2, 'only the length tier and the render read the answer');
  for (const line of reads) assert.match(line, /revealed \?/u, 'every answer read is behind revealed');
  assert.match(scene, /join: !closed/u, 'a closed quiz does not invite responses');
});

test('the quiz stage is a stable grid whose question and answer are capped to fit above the footer', () => {
  assert.match(board, /key=\{selected\.key\}/u);
  assert.match(board, /data-quiz=\{selected\.quiz\?\.scale\}/u);
  assert.match(board, /data-quiz-state=\{selected\.quiz\?\.state\}/u);
  assert.match(board, /\{selected\.lead\}\s*<h2/u, 'the status pill sits above the question');
  assert.match(board, /purpose=\{selected\.joinPurpose\}/u);
  assert.match(board, /joinPurpose: revealed \? "page" : undefined/u, 'a revealed quiz no longer invites an answer');
  const grid = css.match(/\.dark :global\(\.display-content\)\[data-quiz\]\s*\{[^}]*\}/su)?.[0] ?? '';
  assert.match(grid, /grid-template-rows:\s*auto minmax\(0,\s*1fr\)/u);
  assert.match(css, /\[data-quiz\] > :global\(\.display-frame\)\s*\{[^}]*align-self:\s*start/su, 'the question is anchored to the top');
  const block = css.slice(css.indexOf('Quiz stage'), css.indexOf('Reopened 2026-11-20: states'));
  const heading = block.match(/\[data-quiz\] > :global\(\.display-frame\) h2\s*\{[^}]*\}/su)?.[0] ?? '';
  assert.match(heading, /-webkit-line-clamp:\s*3/u, 'the question is capped so it cannot reach the footer');
  assert.match(heading, /overflow:\s*hidden/u);
  for (const scale of ['l', 'xl', 'xxl']) assert.match(block, new RegExp(`\\[data-quiz="${scale}"\\][^}]*-webkit-line-clamp:\\s*\\d`, 'u'), `${scale} steps the question size down and keeps a line cap`);
  const value = block.match(/\.quizSlotValue\s*\{[^}]*\}/su)?.[0] ?? '';
  assert.match(value, /-webkit-line-clamp:\s*2/u, 'the answer is capped too');
  for (const tier of ['m', 'l']) assert.match(block, new RegExp(`quizSlotValue\\[data-answer="${tier}"\\][^}]*-webkit-line-clamp`, 'u'), `answer tier ${tier}`);
  assert.match(block, /\.quizSlot\s*\{[^}]*width:\s*100%/su, 'the slot spans the column so the rule keeps its length');
  assert.doesNotMatch(block, /text-overflow|#[0-9a-fA-F]{3,8}\b/u);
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

// 2026-12-08 (E-01, E-05, E-03, E-04): a scene must fit the screen or say that it was cut.
test('a poll shares the height the title leaves, so every option, the count and the footer fit', () => {
  const stageRule = (selector) => css.match(new RegExp(`${selector}\\s*\\{[^}]*\\}`, 'su'))?.[0] ?? '';
  const rows = stageRule('\\.dark :global\\(\\.poll-rows\\)');
  assert.match(rows, /container-type:\s*size/u, 'rows are a size container so their type follows the height they get');
  assert.match(rows, /--poll-row-h:\s*calc\(\(100cqh/u);
  const content = stageRule('\\.dark :global\\(\\.display-content\\)\\[data-poll\\]');
  assert.match(content, /grid-template-rows:\s*auto minmax\(0,\s*1fr\)/u);
  assert.match(content, /min-height:\s*0/u, 'the content cannot grow past the footer');
  // E-05: a wide name column, Korean kept whole by word, and a visible ellipsis past two lines.
  assert.match(css, /\.poll-row\)\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*42%\)/su);
  const name = stageRule('\\.dark :global\\(\\.poll-name\\)');
  assert.match(name, /word-break:\s*keep-all/u);
  assert.match(name, /-webkit-line-clamp:\s*2/u);
  for (const scale of ['m', 'l']) assert.match(css, new RegExp(`\\[data-poll="${scale}"\\][^}]*-webkit-line-clamp:\\s*\\d`, 'u'), `title tier ${scale} steps down`);
  // The board shows at most eight options; the rows are told how many there are.
  assert.match(board, /module\.options\.slice\(0,\s*8\)/u);
  assert.match(board, /"--poll-rows":\s*selected\.poll\.rows/u);
  assert.match(board, /<div className="poll-rows">/u);
});

test('an unconfirmed QR is never shown as a working one, and says so without setup words', () => {
  const card = fs.readFileSync(path.join(dir, 'JoinCard.tsx'), 'utf8');
  assert.match(card, /const unconfigured = !publicBase && isInternalOrigin\(origin\)/u, 'the safe-address judgement is unchanged');
  assert.match(card, /공개 주소가 설정되지 않아 이 QR이 휴대폰에서 열리지 않을 수 있습니다/u);
  assert.doesNotMatch(card, /EVENTOUCH_PUBLIC_URL\)가/u, 'no environment variable name on the guest card');
  assert.match(css, /joinWarn/u);
  assert.doesNotMatch(board, /postMessage|eventouch-screen-public-address-missing/u, 'no new warning channel');
});

test('a notice steps its type down by a measured tier and never loses text silently (E-04)', () => {
  // The tier is measured on the real box, not estimated from the text length.
  assert.match(board, /const NOTICE_TIERS = \[6, 8, 10, 12, 15\]/u);
  assert.match(board, /paragraph\.scrollHeight <= paragraph\.clientHeight/u, 'the smallest tier whose text is not clamped is kept');
  assert.match(board, /new ResizeObserver\(fit\)/u, 'and measured again when the box changes size');
  assert.match(board, /fonts\?\.ready\.then\(refit\)/u, 'measured again once web fonts are ready');
  assert.match(board, /fonts\?\.addEventListener\?\.\("loadingdone", refit\)[\s\S]*fonts\?\.removeEventListener\?\.\("loadingdone", refit\)/u, 'and after later font loads, with cleanup');
  assert.doesNotMatch(board, /noticeTier/u, 'no length-based estimate');
  const block = css.match(/\.dark :global\(\.display-frame\) \.noticeBody p\s*\{[^}]*\}/su)?.[0] ?? '';
  assert.match(block, /-webkit-line-clamp:\s*var\(--notice-lines/u, 'text past the last tier ends in an ellipsis');
  assert.match(block, /overflow:\s*hidden/u);
  assert.match(block, /100cqh \/ \(var\(--notice-lines,\s*6\) \* 1\.6\)/u, 'the type is one tier share of the height the stage leaves');
  assert.match(css, /\.noticeBody\s*\{[^}]*container-type:\s*size/su);
  // The title stays above the body: 5vw/8vh title against a 3.5vw/5.6vh body.
  assert.match(css, /\[data-notice\] > :global\(\.display-frame\) h2\s*\{[^}]*font-size:\s*clamp\(30px,\s*min\(5vw,\s*8vh\),\s*96px\)/su);
  assert.ok((board.match(/<NoticeBody text=\{words\} \/>/gu) ?? []).length === 1, 'only a notice that was put on the screen is drawn');
  assert.match(board, /data-notice=\{selected\.notice \? "true" : undefined\}/u);
});

test('a published notice reaches a TV only when it was put there', () => {
  const idle = board.slice(board.indexOf('const frames: Array<'), board.indexOf('if (!frames.length)'));
  assert.ok(idle.length > 0);
  assert.match(idle, /key: "program"/u);
  assert.match(idle, /key: "venue"/u);
  assert.doesNotMatch(idle, /notices/u, 'the page shown when nothing was put up never adds notices by itself');
});
