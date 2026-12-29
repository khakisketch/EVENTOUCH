'use strict';

// 참가자 명단의 필터 창·고른 사람 줄·쪽 넘기기. 필터는 가운데 창이고(12-28 소유자: 모두 가운데 팝업), 고르는 대로 뒤의 명단이 바뀐다.
// 실제 컴포넌트를 그려서 본다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const Module = require('node:module');
const { React } = require('./helpers/render-web-component.cjs');

const webRoot = path.join(__dirname, '..', 'apps', 'web');
const webRequire = Module.createRequire(path.join(webRoot, 'package.json'));
const ts = webRequire('typescript');
const { renderToStaticMarkup } = webRequire('react-dom/server');
const { parseHTML } = webRequire('linkedom');
const dir = path.join(webRoot, 'app/console/events/[id]/participants');
const list = fs.readFileSync(path.join(dir, 'ParticipantList.tsx'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'participants.module.css'), 'utf8');

function load(file) {
  const original = new Map(['.ts', '.tsx', '.css'].map((ext) => [ext, require.extensions[ext]]));
  const compile = (mod, name) => mod._compile(ts.transpileModule(fs.readFileSync(name, 'utf8'), {
    fileName: name, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, name);
  require.extensions['.css'] = (mod) => { mod.exports = new Proxy({}, { get: (_t, key) => key === '__esModule' ? false : String(key) }); };
  require.extensions['.ts'] = compile;
  require.extensions['.tsx'] = compile;
  try { return require(file); } finally {
    for (const [ext, handler] of original) { if (handler) require.extensions[ext] = handler; else delete require.extensions[ext]; }
  }
}
const { FilterDialog, RosterPager, SelectionBar } = load(path.join(dir, 'roster-parts.tsx'));
const draw = (component, props) => parseHTML(`<html><body>${renderToStaticMarkup(React.createElement(component, props))}</body></html>`).document;
const words = (node) => node.textContent.replace(/\s+/gu, ' ').trim();
const none = () => {};

const groups = [
  { key: 'group', label: '그룹', value: 'VIP', onChange: none, options: [{ value: '', label: '전체' }, { value: 'VIP', label: 'VIP' }] },
  { key: 'attendance', label: '출입', value: '', onChange: none, options: [{ value: '', label: '전체' }, { value: 'INSIDE', label: '안에 있음' }] },
];

test('the filter is a centred window of named single-choice chips', () => {
  const page = draw(FilterDialog, { groups, found: 7, dirty: true, onReset: none, onClose: none });
  assert.equal(page.querySelector('[role="dialog"]').getAttribute('aria-modal'), 'true');
  const sets = [...page.querySelectorAll('[role="radiogroup"]')];
  assert.deepEqual(sets.map((set) => words(page.querySelector(`#${set.getAttribute('aria-labelledby')}`))), ['그룹', '출입'], 'each set is named by its heading');
  for (const set of sets) {
    const radios = [...set.querySelectorAll('input[type="radio"]')];
    assert.equal(new Set(radios.map((radio) => radio.getAttribute('name'))).size, 1, 'one name per set: the browser keeps one choice and the arrow keys');
    assert.equal(radios.filter((radio) => radio.hasAttribute('checked')).length, 1);
  }
  assert.ok(page.querySelector('input[value="VIP"]').hasAttribute('checked'));
  assert.match(css, /\.filterChip \{[^}]*min-block-size: 44px;/su);
  assert.match(css, /\.filterChip:has\(input:focus-visible\) \{[^}]*outline: 3px solid var\(--focus\);/su);
  assert.doesNotMatch(css, /\.filterPopover/u, 'nothing hangs over the list');
});

test('the closing button says how many people are left, and clearing is offered only when something is on', () => {
  const on = draw(FilterDialog, { groups, found: 7, dirty: true, onReset: none, onClose: none });
  assert.equal(words(on.querySelector('#roster-filter-done')), '7명 보기');
  assert.equal(words(on.querySelector('#roster-filter-reset')), '모두 지우기');
  assert.equal(on.querySelectorAll('[data-variant="primary"]').length, 1);
  assert.equal(draw(FilterDialog, { groups, found: 0, dirty: false, onReset: none, onClose: none }).querySelector('#roster-filter-reset'), null);
});

test('the filter never opens by itself, its button says what is on, and clearing keeps the chosen people', () => {
  assert.equal((list.match(/setFiltersOpen\(true\)/gu) || []).length, 1, 'only the button opens it: a filtered link must not cover the list');
  assert.match(list, /group: \(params\.get\("group"\) \?\? ""\)\.trim\(\)/u, 'a group from the link is trimmed, so " VIP" is the VIP chip');
  assert.match(list, /!state\.groups\.includes\(groupFilter\)/u, 'a group from the link that is not in the list still shows as the pressed chip');
  assert.match(list, /const \[filtersOpen, setFiltersOpen\] = useState\(false\);/u);
  assert.equal(list.match(/setFiltersOpen\(true\)/gu).length, 1, 'only the button opens it');
  assert.match(list, /id="roster-filter-toggle" variant="secondary" aria-haspopup="dialog"/u);
  assert.match(list, /필터\{badgeCount > 0 \? <>\{" "\}<span className=\{styles\.filterCount\}>\{badgeCount\}<\/span><span className="sr-only"> 걸림: \{advancedSummary\}<\/span><\/>/u, 'the button reads the count and the values');
  const clear = list.slice(list.indexOf('function clearRosterFilters()'), list.indexOf('function togglePerson('));
  for (const setter of ['setQuery', 'setStatusFilter', 'setGroupFilter', 'setAttendanceFilter', 'setTicketFilter']) assert.ok(clear.includes(`${setter}("")`), setter);
  assert.doesNotMatch(clear, /setSelectedIds/u, 'the chosen people survive a filter reset');
});

const action = (key, more = {}) => ({ key, label: key, onPress: none, ...more });

test('chosen people: everything is outside on a wide screen, only the main action on a phone', () => {
  const props = { count: 3, notes: ['12명은 다른 쪽에 있습니다.'], actions: [action('승인 3명', { main: true }), action('그룹 바꾸기'), action('신청 취소', { danger: true })], onClear: none };
  const wide = draw(SelectionBar, { ...props, phone: false });
  assert.equal(words(wide.querySelector('#roster-selection-count')), '3명 선택');
  assert.deepEqual([...wide.querySelectorAll('[data-variant]')].map(words), ['승인 3명', '그룹 바꾸기', '신청 취소']);
  assert.equal(wide.querySelector('[data-row-menu]'), null);
  const phone = draw(SelectionBar, { ...props, phone: true });
  assert.deepEqual([...phone.querySelectorAll('[data-variant="secondary"]')].map(words), ['승인 3명']);
  assert.equal(phone.querySelector('[aria-label="고른 참가자 더 보기"]') !== null, true, 'the rest is in the menu');
  assert.equal(phone.querySelector('[aria-label="선택 해제"]') !== null, true);
  assert.match(words(phone.body), /12명은 다른 쪽에 있습니다\./u);
});

test('the pager says where you are and stops at both ends', () => {
  const first = draw(RosterPager, { from: 1, to: 25, total: 60, page: 1, pages: 3, onPage: none });
  assert.equal(words(first.querySelector('#roster-page-position')), '1–25 / 60명');
  assert.equal(words(first.querySelector('nav > span:last-child > span')), '지금 1 / 3쪽');
  assert.ok(first.querySelector('#roster-previous-page').hasAttribute('disabled'));
  assert.equal(first.querySelector('#roster-next-page').hasAttribute('disabled'), false);
  assert.ok(draw(RosterPager, { from: 51, to: 60, total: 60, page: 3, pages: 3, onPage: none }).querySelector('#roster-next-page').hasAttribute('disabled'));
});
