'use strict';

// Moderation triage follow-through contract for the programs workbench.
// Covers the code-review corrections: the next focus target must come from
// the currently rendered list (same module, same filter page) — never the
// global store — the request is scheduled only after a confirmed success
// (never before the write, never on failure), a missing next row always
// falls back to #moderation-status, and bounded counts read honestly.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SOURCE = fs.readFileSync(
  path.join(ROOT, 'apps/web/app/console/events/[id]/programs/ProgramsWorkspace.tsx'),
  'utf8'
);

function bodyBetween(start, end) {
  const from = SOURCE.indexOf(start);
  assert.notEqual(from, -1, `missing section start: ${start}`);
  const to = end ? SOURCE.indexOf(end, from + start.length) : SOURCE.length;
  assert.notEqual(to, -1, `missing section end: ${end}`);
  return SOURCE.slice(from, to);
}

// Extracts the pure next-visible helper between its marker comments and
// evaluates it. The helper keeps plain TypeScript annotations, so the
// extractor strips exactly those (param/return types only) before eval.
function loadNextVisibleModerationId() {
  const begin = '// __NEXT_VISIBLE_MODERATION_ID_BEGIN__';
  const end = '// __NEXT_VISIBLE_MODERATION_ID_END__';
  const from = SOURCE.indexOf(begin);
  const to = SOURCE.indexOf(end);
  assert.notEqual(from, -1, 'missing helper begin marker');
  assert.notEqual(to, -1, 'missing helper end marker');
  let helper = SOURCE.slice(from + begin.length, to);
  helper = helper
    .replace(/export function nextVisibleModerationId/, 'function nextVisibleModerationId')
    .replace(/: string\[\]/g, '')
    .replace(/: string/g, '')
    .replace(/\| null/g, '');
  const factory = new Function(`${helper}; return nextVisibleModerationId;`);
  const fn = factory();
  assert.equal(typeof fn, 'function', 'helper must evaluate to a function');
  return fn;
}

test('moderation focus is scheduled only after a confirmed success', () => {
  for (const [name, start, end] of [
    ['manageQuestion', 'async function manageQuestion', 'function requestPhotoModeration'],
    ['moderatePhoto', 'async function moderatePhoto', 'function requestPostModeration'],
    ['moderatePost', 'async function moderatePost', 'if (state.kind === "loading" ||'],
  ]) {
    const body = bodyBetween(start, end);
    const writeAt = body.indexOf('await postCommand');
    assert.notEqual(writeAt, -1, `${name} must go through the idempotent postCommand path`);
    const scheduleAt = body.indexOf('moderationFocusRef.current =');
    assert.notEqual(scheduleAt, -1, `${name} must park a follow-through focus request`);
    assert.ok(
      scheduleAt > writeAt,
      `${name} must schedule focus after the confirmed write, never before it`
    );
    assert.ok(
      !body.slice(0, writeAt).includes('moderationFocusRef'),
      `${name} must not touch the focus request before the write resolves (or a failure would steal focus later)`
    );
  }
});

test('next focus target is scoped to the visible DOM list, with a status fallback', () => {
  assert.match(SOURCE, /function visibleModerationRowIds/, 'DOM-scoped visible row reader must exist');
  assert.match(SOURCE, /closest\("ul"\)/, 'scoping must use the row’s own rendered list');
  assert.match(
    SOURCE,
    /nextVisibleModerationId\(visibleModerationRowIds\(/,
    'scheduling must derive the next row from the visible DOM list'
  );
  assert.match(
    SOURCE,
    /"review-drawer-status" : "moderation-status"/,
    'a missing next row must always fall back to the status line of the surface it came from'
  );
});

test('bounded moderation counts read honestly', () => {
  assert.ok(
    !/\{filtered\.length\}건 표시/.test(SOURCE),
    'must not claim the filtered total as the shown count while only the first page renders'
  );
  // The photo list moved to PhotoGrid.tsx (시안 05); it keeps the same total-vs-shown line.
  const photoGrid = fs.readFileSync(path.join(ROOT, 'apps/web/app/console/events/[id]/programs/PhotoGrid.tsx'), 'utf8');
  const honest = `${SOURCE}\n${photoGrid}`.match(/전체 조건 \{filtered\.length\}건 중 \{shown\.length\}건 표시/g) ?? [];
  assert.equal(honest.length, 3, 'Q&A, photo, and post lists must each show total-vs-shown counts');
});

test('no duplicate writeLocked guards remain', () => {
  assert.ok(
    !/if \(writeLocked\) return;\s*\n\s*if \(writeLocked\) return;/.test(SOURCE),
    'doubled writeLocked early-returns must be collapsed to one'
  );
});

test('review line opens the 응답·검토 tab and the shortcut drives one backlog class', () => {
  // Reopened 2026-12-02 (V3.3 V36): the review line sits first in the 전체 프로그램 panel and switches to the 응답·검토 tab.
  const lineAt = SOURCE.indexOf('id="moderation-status"');
  assert.notEqual(lineAt, -1, 'the review line stays the moderation status/focus anchor');
  const line = SOURCE.slice(lineAt, SOURCE.indexOf('</div>', lineAt));
  assert.match(line, /showReviewTab\(true, true\)/, 'the review line opens the 응답·검토 tab');
  assert.doesNotMatch(line, /aria-haspopup="dialog"/, 'the review is a tab, not a dialog');
  assert.ok(!/<ReviewStrip|<ConsoleToolbar/.test(SOURCE), 'the old strip of text buttons and the toolbar row stay gone');
  assert.match(SOURCE, /function runReviewShortcut\(target: ReviewTarget\)/, 'shortcut runner must exist');
  const shortcut = bodyBetween('function runReviewShortcut(target: ReviewTarget)', 'const kind = target');
  assert.match(shortcut, /setProgramQuery\(""\)/, 'shortcut must clear the obstructing program search');
  assert.match(shortcut, /setProgramStatusFilter\(""\)/, 'shortcut must clear the obstructing program status');
  assert.match(shortcut, /showReviewTab\(true\)/, 'shortcut opens the 응답·검토 tab');
  assert.match(shortcut, /setDrawerTab\(/, 'shortcut picks the matching drawer tab');
  assert.match(shortcut, /setQaFilter\("unanswered"\)/, 'unanswered shortcut must set the nested Q&A filter');
  assert.match(shortcut, /setQaFilter\("pending"\)/, 'pending shortcut must set the nested Q&A filter');
  assert.match(shortcut, /setQaFilter\("edits"\)/, 'edit shortcut must set the nested Q&A filter');
  assert.match(shortcut, /setPhotoFilter\("PENDING"\)/, 'photo shortcut must set the nested photo filter');
  assert.match(shortcut, /setPostFilter\("PENDING"\)/, 'post shortcut must set the nested post filter');
  assert.match(SOURCE, /filter: "all" \| "unanswered" \| "pending" \| "approved" \| "edits";\s*\n\s*onFilterChange/, 'nested Q&A filter must be lifted, not list-local');
  const drawer = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'apps/web/app/console/events/[id]/programs/ReviewDrawer.tsx'), 'utf8');
  assert.match(drawer, /questionNeedsReview/, 'a question needing both an answer and an approval counts once');
  assert.ok(!/합계|총 \d+건/.test(drawer), 'the drawer shows no summed total across overlapping classes');
  assert.match(drawer, /id=\{`review-question-\$\{question\.id\}`\}/, 'drawer rows carry their own focus ids so list ids never duplicate');
});
test('nextVisibleModerationId behaves over the visible order', () => {
  const nextVisibleModerationId = loadNextVisibleModerationId();
  assert.equal(nextVisibleModerationId(['a', 'b', 'c'], 'a'), 'b');
  assert.equal(nextVisibleModerationId(['a', 'b', 'c'], 'b'), 'c');
  assert.equal(nextVisibleModerationId(['a', 'b', 'c'], 'c'), null);
  assert.equal(nextVisibleModerationId(['a'], 'a'), null);
  assert.equal(nextVisibleModerationId([], 'a'), null);
  assert.equal(nextVisibleModerationId(['a', 'b'], 'missing'), 'a');
});
