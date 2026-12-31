'use strict';

// 소속이 곧 그룹이다(소유자 2026-12-30, 시안 1번): 추가할 때 있는 소속에서 고르고, 명단은 소속별로 묶어 본다.
// 묶는 규칙은 그대로 부르고, 두 부품은 실제로 그려서 본다.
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
const { groupByCompany, companyMatches } = load(path.join(webRoot, 'lib/roster-companies.ts'));
const CompanyRoster = load(path.join(dir, 'CompanyRoster.tsx')).default;
const CompanyField = load(path.join(dir, 'CompanyField.tsx')).default;
const draw = (component, props) => parseHTML(`<html><body>${renderToStaticMarkup(React.createElement(component, props))}</body></html>`).document;
const words = (node) => node.textContent.replace(/\s+/gu, ' ').trim();
const none = () => {};

const person = (name, company, more = {}) => ({ id: name, name, company, status: 'APPROVED', inside: false, everIn: false, presenceUnknown: false, attendanceReview: false, ...more });
const people = [
  person('임도윤', '한울소프트', { inside: true, everIn: true }), person('김하준', ' 한울소프트 '), person('강수아', '한울소프트', { everIn: true }),
  person('오지안', '', { status: 'PENDING' }), person('서예린', '다온시스템즈', { status: 'CANCELLED' }), person('문하윤', '다온시스템즈', { status: 'PENDING' }),
];

test('people are grouped by the company as saved, in a stable order, with the people without one last', () => {
  const groups = groupByCompany(people);
  assert.deepEqual(groups.map((group) => [group.name, group.people.map((item) => item.name)]), [
    ['다온시스템즈', ['문하윤', '서예린']], ['한울소프트', ['강수아', '김하준', '임도윤']], ['소속 없음', ['오지안']],
  ]);
  const [daon, hanul, blank] = groups;
  assert.deepEqual([hanul.came, hanul.notYet, hanul.waiting], [2, 1, 0], 'came counts who left again; not yet is the 미입장 rule');
  assert.deepEqual([daon.came, daon.notYet, daon.waiting], [0, 0, 1], 'a cancelled person is not expected');
  assert.equal(blank.key, '');
  assert.equal(people[1].company, ' 한울소프트 ', 'the source rows are not touched');
});

test('typing finds a company from any letter on, also halfway through a Korean letter', () => {
  for (const typed of ['', '마', '말', '마루', '시큐', 'ㅁ', '마루 시큐', '(주)마루']) assert.equal(companyMatches('마루시큐리티', typed), true, typed);
  for (const typed of ['루마', '마리', '아']) assert.equal(companyMatches('마루시큐리티', typed), false, typed);
  assert.equal(companyMatches('과학기술원', '고'), true, '고 is on the way to 과');
  assert.equal(companyMatches('Hanul Soft', 'hanuls'), true);
});

const props = (more = {}) => ({ groups: groupByCompany(people), phone: false, came: true, picked: new Set(['강수아']), isOpen: (key) => key === '한울소프트', onToggle: none, onPick: none,
  renderPerson: (item) => React.createElement(more.phone ? 'li' : 'tr', { key: item.id, 'data-person': item.id }), ...more });

test('one row per company says how many, how many came, and who waits; pressing it shows its people', () => {
  const page = draw(CompanyRoster, props());
  const rows = [...page.querySelectorAll('tbody[data-company]')];
  assert.deepEqual(rows.map((row) => row.dataset?.company ?? row.getAttribute('data-company')), ['다온시스템즈', '한울소프트', '소속 없음']);
  assert.deepEqual(rows.map((row) => row.querySelector('button[aria-expanded]').getAttribute('aria-expanded')), ['false', 'true', 'false']);
  assert.deepEqual(rows.map((row) => row.querySelectorAll('[data-person]').length), [0, 3, 0], 'closed companies draw no people');
  assert.equal(words(rows[1].querySelector('button')), '한울소프트 3명 · 입장 2명 · 아직 1명', 'the button says it all to a screen reader');
  assert.match(words(rows[0]), /승인 대기 1/u);
  // 고르기 칸은 소속을 통째로 고른다.
  assert.deepEqual([...page.querySelectorAll('input[type="checkbox"]')].map((box) => box.getAttribute('aria-label')), ['다온시스템즈 2명 모두 고르기', '한울소프트 3명 모두 고르기', '소속 없음 1명 모두 고르기']);
  assert.equal(draw(CompanyRoster, props({ picked: null })).querySelector('input'), null, 'an account that cannot act gets no boxes');
});

test('before the event day nobody is expected yet, and a phone draws rows instead of a table', () => {
  assert.doesNotMatch(words(draw(CompanyRoster, props({ came: false })).body), /입장|아직/u);
  const phone = draw(CompanyRoster, props({ phone: true }));
  assert.equal(phone.querySelector('table'), null);
  assert.equal(phone.querySelectorAll('[data-person]').length, 3);
});

test('a very large company shows its people fifty at a time', () => {
  const many = Array.from({ length: 120 }, (_, index) => person(`참가자${String(index).padStart(3, '0')}`, '한울소프트'));
  const page = draw(CompanyRoster, props({ groups: groupByCompany(many) }));
  assert.equal(page.querySelectorAll('[data-person]').length, 50);
  assert.match(words(page.body), /70명 더 보기/u);
});

test('the company field offers what is already there and still takes a new name', () => {
  const field = (counts, value = '') => draw(CompanyField, { id: 'c', value, onChange: none, counts: new Map(counts) }).querySelector('input');
  const some = field([['한울소프트', 3]]);
  assert.equal(some.getAttribute('role'), 'combobox');
  assert.equal(some.getAttribute('aria-expanded'), 'false', 'closed until it is pressed');
  assert.equal(some.getAttribute('placeholder'), '고르거나 새로 적으세요');
  assert.equal(field([]).getAttribute('placeholder'), null, 'nothing to pick from yet');
  const source = fs.readFileSync(path.join(dir, 'CompanyField.tsx'), 'utf8');
  assert.match(source, /isComposing \|\| event\.nativeEvent\.keyCode === 229/u, 'Enter that settles a Korean letter neither picks nor submits');
  assert.match(source, /event\.stopPropagation\(\);\s*setOpen\(false\);/u, 'Escape closes the list, not the window behind it');
});

test('the roster keeps one kind of row in both views and remembers the view in the address', () => {
  assert.match(list, /options=\{\[\{ value: "person", name: "한 명씩" \}, \{ value: "company", name: "소속별" \}\]\}/u);
  assert.match(list, /renderPerson=\{phoneView \? personCard : personRow\}/u);
  assert.match(list, /pagePeople\.map\(personCard\)/u);
  assert.match(list, /pagePeople\.map\(personRow\)/u);
  assert.match(list, /byCompany: params\.get\("view"\) === "company"/u);
  assert.match(list, /if \(byCompany\) params\.set\("view", "company"\);\s*else params\.delete\("view"\);/u);
  assert.match(list, /companyOpen\[key\] \?\? Boolean\(search\)/u, 'while searching, the people found are in sight');
});
