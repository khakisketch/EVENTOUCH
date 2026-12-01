'use strict';

// 운영 현황 일정 막대, 병렬 세션 (owner 2026-11-28, review pass item 1).
// 레인 계산은 순수 함수라 그대로 변환해 실행하고, 마크업 계약은 소스로 확인한다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'apps/web/app/console/events/[id]');
const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
const ts = require(require.resolve('typescript', { paths: [path.join(root, 'apps/web')] }));

function load(name) {
  const code = ts.transpileModule(read(name), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, Math, Infinity }, { filename: name });
  return exports;
}

const { layoutLanes, TRACK_PX } = load('overview-timeline-lanes.ts');
const SPAN = 360; // 09:00-15:00, like the owner mockup
const at = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m - 9 * 60; };
const item = (id, title, start, end, caption = `${start}–${end}`) => ({ id, title, start: at(start), end: at(end), caption });
const lanesOf = (layout) => Array.from(layout.placements, (place) => place.lane);

test('no overlap: one lane, nothing slim, not concurrent (same height as before)', () => {
  const layout = layoutLanes([item('a', '개회식', '09:00', '10:00'), item('b', '기조연설', '10:30', '12:00'), item('c', '오후 워크숍', '13:00', '15:00')], SPAN);
  assert.equal(layout.lanes, 1);
  assert.deepEqual(lanesOf(layout), [0, 0, 0]);
  assert.equal(layout.concurrent, false);
  assert.ok(layout.placements.every((place) => !place.slim));
});

test('partial overlap: the later session takes the next lane and the day is concurrent', () => {
  const layout = layoutLanes([item('a', '기조연설', '10:00', '11:30'), item('b', '분과 세션 A', '10:30', '12:00')], SPAN);
  assert.deepEqual(lanesOf(layout), [0, 1]);
  assert.equal(layout.lanes, 2);
  assert.equal(layout.concurrent, true);
});

test('three overlapping sessions use three lanes, and a freed lane is reused', () => {
  const layout = layoutLanes([
    item('a', '세션 A', '10:00', '12:00'),
    item('b', '세션 B', '10:30', '12:30'),
    item('c', '세션 C', '11:00', '13:00'),
    item('d', '세션 D', '12:00', '14:00'),
  ], SPAN);
  assert.deepEqual(lanesOf(layout), [0, 1, 2, 0], 'D starts when A ends and takes the first free lane');
  assert.equal(layout.lanes, 3);
});

test('a block that ends exactly when the next starts is not an overlap', () => {
  const layout = layoutLanes([item('a', '오전 세션', '10:00', '11:00'), item('b', '오후 세션', '11:00', '12:00')], SPAN);
  assert.deepEqual(lanesOf(layout), [0, 0]);
  assert.equal(layout.concurrent, false);
});

test('two sessions that start at the same minute are on different lanes', () => {
  const layout = layoutLanes([item('a', '세션 A', '10:00', '11:00'), item('b', '세션 B', '10:00', '11:00')], SPAN);
  assert.deepEqual(lanesOf(layout), [0, 1]);
  assert.equal(layout.concurrent, true);
});

test('a narrow block gets a caption and holds its lane for the caption width', () => {
  const layout = layoutLanes([
    item('a', '기조연설', '10:00', '11:30'),
    item('b', '분과 세션 A', '10:30', '12:00'),
    item('rest', '휴식', '12:00', '12:10', '12:00–12:10'),
    item('lunch', '점심 네트워킹', '12:10', '13:30', '12:10–13:30'),
  ], SPAN);
  const [a, b, rest, lunch] = layout.placements;
  assert.equal(a.slim, false);
  assert.equal(rest.slim, true, '10 minutes is too narrow for the title');
  assert.equal(rest.lane, 0, '기조연설 freed lane 0 at 11:30');
  // the caption is wider than the block: the lane stays taken past the block end
  const captionMinutes = rest.occupiedEnd - rest.drawEnd;
  const captionPx = (captionMinutes / SPAN) * TRACK_PX;
  assert.ok(captionPx >= 60, `caption holds at least its text width (${captionPx}px)`);
  assert.ok(rest.occupiedEnd > at('12:10'), 'the lunch block starting at 12:10 may not use lane 0');
  assert.equal(lunch.lane, 1, 'so lunch goes to the next lane instead of covering the caption');
  assert.equal(layout.lanes, 2);
  assert.equal(b.lane, 1);
});

test('a narrow block at the right edge writes its caption on the left so it stays inside the bar', () => {
  const [last] = layoutLanes([item('a', '폐회', '14:55', '15:00')], SPAN).placements;
  assert.equal(last.slim, true);
  assert.equal(last.side, 'left');
  const [mid] = layoutLanes([item('a', '휴식', '12:00', '12:10')], SPAN).placements;
  assert.equal(mid.side, 'right');
});

test('a block is never narrower than the drawn minimum', () => {
  const [place] = layoutLanes([item('a', '휴식', '12:00', '12:01')], SPAN).placements;
  assert.ok(place.drawEnd - at('12:00') >= SPAN * 0.03 - 1e-9);
});

test('empty day is one lane', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(layoutLanes([], SPAN))), { placements: [], lanes: 1, concurrent: false });
});

test('markup contract: reading order, label, live region, no focusable blocks, 320px safety', () => {
  const tsx = read('OverviewTimeline.tsx');
  const css = read('overview-timeline.module.css');
  assert.match(tsx, /import \{ layoutLanes, MIN_BLOCK_PERCENT, TRACK_PX \} from "\.\/overview-timeline-lanes";/u);
  // 레인은 막대의 실제 폭으로 계산한다(측정 전에는 TRACK_PX 어림). 폭이 넓은 화면에서 레인과 바깥 캡션이 낭비되지 않게 한다.
  assert.match(tsx, /new ResizeObserver\(measure\)/u);
  assert.match(tsx, /data-track=""/u);
  assert.match(tsx, /span, low, trackPx\)/u);
  assert.match(tsx, /\$\{label\.name\} 일정 \$\{rows\.length\}개\$\{layout\.concurrent \? ", 동시 진행 있음" : ""\}/u);
  // the ol keeps time order: the rows sorted by start are the same list the lanes are computed from
  assert.match(tsx, /\.sort\(\(a, b\) => \(minutes\(a\.start\) as number\) - \(minutes\(b\.start\) as number\)/u);
  assert.match(tsx, /detail\.map\(\(row\) => \(\{ id: row\.program\.id/u);
  // only "what is running" is live; the minutes left sit outside the live region
  assert.match(tsx, /<span aria-live="polite">\{summary\.titles\.join\(" · "\)\}<\/span>/u);
  assert.match(tsx, /`진행 중 \$\{summary\.titles\.length\}개`/u);
  assert.doesNotMatch(tsx, /nowLine\} aria-live/u);
  // the current/next line moved to the section head (one copy, not under the bars)
  // 2026-12-02 (G3): only the running summary keeps the tinted head line; the next program is a plain line with no gray chip.
  assert.equal((tsx.match(/styles\.nowLine/g) || []).length, 1, 'only the running variant keeps the chip');
  assert.match(tsx, /<p className=\{styles\.nextLine\}><span>다음<\/span> · <strong>\{when\.replace\(\/\^오늘 \/, ""\)\} \{summary\.title\}<\/strong>/u, 'next reads time first: 다음 · 10:00 title · place');
  assert.doesNotMatch(css, /nowLine\[data-kind="next"\]/u, 'the gray next chip is gone');
  assert.doesNotMatch(tsx.slice(tsx.indexOf('export default function OverviewTimeline')), /nowLine/u);
  assert.match(css, /\.nowLine\s*\{[^}]*overflow-wrap:\s*anywhere/u);
  // running state is text plus shape, not colour alone
  assert.match(tsx, /`진행 중 · \$\{end - nowMinute\}분 남음`/u);
  assert.match(css, /\.block\[data-status="current"\][^}]*box-shadow/u);
  // blocks are not tab stops
  const listBlock = tsx.slice(tsx.indexOf('<ol className={styles.blocks}'), tsx.indexOf('</ol>'));
  assert.doesNotMatch(listBlock, /tabIndex|<button|<a\b/u);
  // one-lane day keeps the old 56px track; a caption never leaves the track or the page at 320px
  assert.match(css, /height: calc\(var\(--lanes, 1\) \* 50px \+ 6px\)/u);
  assert.match(css, /max-width: calc\(var\(--room, 0\) \* 1cqw - 6px\)/u);
  assert.match(css, /\.timeline \{[^}]*overflow-x: clip/u);
  const phone = css.slice(css.indexOf('@media (max-width: 640px)'));
  assert.match(phone, /\.block \.cap, \.block\[data-slim="left"\] \.cap \{ position: static;/u, 'phones read the caption inline');
  assert.match(phone, /overflow-wrap: anywhere/u);
});

// 운영 현황 첫 화면 (2026-11-29): 현재·다음 한 줄이 일정 제목 행으로 올라온다. 상태 선택은 예전 그대로.
function loadTimeline() {
  const code = ts.transpileModule(read('OverviewTimeline.tsx'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const exports = {};
  const stubs = { react: { useEffect() {}, useRef() { return { current: null }; }, useState(v) { return [v, () => {}]; } }, 'react/jsx-runtime': {}, './overview-timeline-lanes': { layoutLanes() {}, MIN_BLOCK_PERCENT: 1, TRACK_PX: 1 }, './overview-timeline.module.css': {} };
  vm.runInNewContext(code, { exports, require: (name) => stubs[name], Math, Date, Intl, Number, RegExp, Set }, { filename: 'OverviewTimeline.tsx' });
  return exports;
}
const { timelineNow } = loadTimeline();
const prog = (id, title, date, start, end, place = '') => ({ id, title, date, start, end, place });
const clockAt = (hhmm, date = '2026-11-29') => new Date(`${date}T${hhmm}:00`);

test('timelineNow: running today wins, lists concurrent sessions with minutes left', () => {
  const programs = [prog('a', '기조연설', '2026-11-29', '10:00', '11:00', '대강당'), prog('b', '분과 세션', '2026-11-29', '10:30', '11:30'), prog('c', '오찬', '2026-11-29', '12:00', '13:00')];
  assert.deepEqual({ ...timelineNow(programs, '2026-11-29', clockAt('10:15')) }, { kind: 'running', titles: ['기조연설'], detail: '대강당 · 45분 남음' });
  const both = timelineNow(programs, '2026-11-29', clockAt('10:40'));
  assert.deepEqual([...both.titles], ['기조연설', '분과 세션']);
  assert.equal(both.detail, '남은 시간 20분 · 50분');
});

test('timelineNow: between sessions shows the next one; later event day names the day; finished or untimed shows nothing', () => {
  const programs = [prog('a', '개회식', '2026-11-29', '09:00', '10:00'), prog('b', '오찬', '2026-11-29', '12:00', '13:00', '로비'), prog('u', '미정 세션', '2026-11-29', '', '')];
  assert.deepEqual({ ...timelineNow(programs, '2026-11-29', clockAt('10:30')) }, { kind: 'next', title: '오찬', detail: '오늘 12:00 · 로비' });
  assert.equal(timelineNow(programs, '2026-11-29', clockAt('14:00')), null, 'all done: no invented schedule');
  assert.equal(timelineNow([prog('u', '미정', '2026-11-29', '', '')], '2026-11-29', clockAt('10:00')), null);
  assert.equal(timelineNow([], '2026-11-29', clockAt('10:00')), null, 'no data: nothing shown');
  const future = [prog('a', '개회식', '2026-12-02', '09:00', '10:00')];
  assert.deepEqual({ ...timelineNow(future, '2026-12-02', clockAt('10:00')) }, { kind: 'next', title: '개회식', detail: '12.2 09:00' });
});

// 2026-12-02: the 「다음」 line and the heavy list row use one order, so they always name the same program.
test('next line and list share one order: same start time breaks the tie by title (ko)', () => {
  const { compareProgramTime } = loadTimeline();
  const programs = [prog('z', '나 세션', '2026-12-12', '10:00', '11:00'), prog('y', '가 세션', '2026-12-12', '10:00', '11:00'), prog('x', '다 세션', '2026-12-11', '', '')];
  const ordered = [...programs].sort(compareProgramTime).map((program) => program.title);
  assert.deepEqual(ordered, ['다 세션', '가 세션', '나 세션'], 'date first, then time, then title; untimed last in its day');
  const next = timelineNow(programs, '2026-12-12', clockAt('09:00', '2026-12-02'));
  assert.equal(next.title, '가 세션', 'the next line picks the first of the shared order');
  assert.deepEqual({ ...timelineNow([...programs].reverse(), '2026-12-12', clockAt('09:00', '2026-12-02')) }, { ...next }, 'input order does not matter');
  const tsx = read('OverviewTimeline.tsx');
  assert.match(tsx, /const rowsOf = \(day: string\) => programs\.filter\(\(program\) => program\.date === day\)\.sort\(compareProgramTime\);/u, 'the list rows use it');
  assert.match(tsx, /\.sort\(compareProgramTime\);/u, 'timelineNow uses it');
});
