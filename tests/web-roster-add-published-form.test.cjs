'use strict';

// The roster's 참가자 추가 dialog asks the reviewed PUBLISHED application form
// (not the draft), freezes the version and answers per attempt, and keeps the
// approved on-site handoff (a button, never automatic entry or printing).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { React } = require('./helpers/render-web-component.cjs');

const webRoot = path.join(__dirname, '..', 'apps', 'web');
const webRequire = Module.createRequire(path.join(webRoot, 'package.json'));
const ts = webRequire('typescript');
const { renderToStaticMarkup } = webRequire('react-dom/server');
const { parseHTML } = webRequire('linkedom');

function load(file) {
  const original = new Map(['.ts', '.tsx', '.css'].map((ext) => [ext, require.extensions[ext]]));
  const compile = (mod, name) => mod._compile(ts.transpileModule(fs.readFileSync(name, 'utf8'), {
    fileName: name,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, name);
  require.extensions['.css'] = (mod) => { mod.exports = new Proxy({}, { get: (_t, key) => key === '__esModule' ? false : String(key) }); };
  require.extensions['.ts'] = compile;
  require.extensions['.tsx'] = compile;
  try { return require(path.join(webRoot, file)); } finally {
    for (const [ext, handler] of original) { if (handler) require.extensions[ext] = handler; else delete require.extensions[ext]; }
  }
}

const form = load('lib/roster-add-form.ts');
const Answers = load('app/console/events/[id]/participants/RosterAddAnswers.tsx').default;

const base = [
  { id: 'name', label: '이름', type: 'text', required: true },
  { id: 'phone', label: '연락처', type: 'text', required: true },
  { id: 'company', label: '소속 기관', type: 'text', required: true },
  { id: 'email', label: '이메일', type: 'email', required: false },
];
const extra = [
  { id: 'meal', label: '식사 선택', type: 'select', required: true, options: ['일반식', '채식'] },
  { id: 'agree', label: '안내 수신', type: 'checkbox', required: true },
  { id: 'notes', label: '요청 사항', type: 'text', required: false },
  { id: 'mail2', label: '담당자 메일', type: 'email', required: false },
];
function workspace(over = {}) {
  const published = [...base, ...extra];
  return { rosterAddPublishedFieldsPresent: true, rosterExportFieldsAvailable: true, rosterExportFieldCount: published.length, publishedFields: published, publishedVersion: 3, ...over };
}

test('the reader separates the dialog\'s own inputs from the published questions', () => {
  const result = form.readRosterAddForm(workspace());
  assert.equal(result.kind, 'ready');
  assert.equal(result.version, 3);
  assert.deepEqual(result.company, { label: '소속 기관', required: true });
  assert.deepEqual(result.email, { label: '이메일', required: false });
  assert.deepEqual(result.fields.map((field) => field.id), ['meal', 'agree', 'notes', 'mail2']);
  assert.deepEqual(result.fields[0].options, ['일반식', '채식']);
});

test('never published is a real empty form; an unreadable form is unavailable', () => {
  const unpublished = form.readRosterAddForm({ rosterExportFieldsAvailable: true, rosterExportFieldCount: 0, publishedFields: [], publishedVersion: 0 });
  assert.deepEqual({ kind: unpublished.kind, version: unpublished.version, fields: unpublished.fields }, { kind: 'ready', version: 0, fields: [] });
  assert.deepEqual(unpublished.company, { label: '소속', required: false });
  const emptyLegacy = form.readRosterAddForm({ rosterAddPublishedFieldsPresent: true, rosterExportFieldsAvailable: true, rosterExportFieldCount: 0, publishedFields: [], publishedVersion: 2 });
  assert.deepEqual({ kind: emptyLegacy.kind, version: emptyLegacy.version, fields: emptyLegacy.fields }, { kind: 'ready', version: 2, fields: [] });
  const phoneLegacy = form.readRosterAddForm(workspace({ publishedFields: [...base.map(field => field.id === 'phone' ? { ...field, type: 'tel' } : field), ...extra] }));
  assert.equal(phoneLegacy.kind, 'ready');
  assert.ok(!phoneLegacy.fields.some(field => field.id === 'phone'));
  const bad = [
    workspace({ rosterExportFieldsAvailable: false }),
    workspace({ rosterExportFieldCount: null }),
    workspace({ publishedFields: 'x' }),
    workspace({ publishedVersion: undefined }),
    workspace({ publishedVersion: -1 }),
    workspace({ publishedVersion: 1.5 }),
    workspace({ publishedVersion: 0 }),
    { rosterExportFieldsAvailable: true, rosterExportFieldCount: 0, publishedVersion: 2 },
    workspace({ publishedFields: [{ ...base[2], type: 'checkbox' }], rosterExportFieldCount: 1 }),
    workspace({ publishedFields: [{ ...extra[2], id: '__proto__' }], rosterExportFieldCount: 1 }),
    workspace({ publishedFields: [base[0], base[0]], rosterExportFieldCount: 2 }),
    workspace({ publishedFields: [{ id: 'x', label: '항목', type: 'secret' }], rosterExportFieldCount: 1 }),
    workspace({ publishedFields: [{ id: 'x', label: '항목', type: 'select', options: [] }], rosterExportFieldCount: 1 }),
    workspace({ publishedFields: [{ id: 'x', label: '항목', type: 'text', required: 'yes' }], rosterExportFieldCount: 1 }),
    workspace({ publishedFields: [null], rosterExportFieldCount: 1 }),
  ];
  for (const value of bad) assert.equal(form.readRosterAddForm(value).kind, 'unavailable', JSON.stringify(value).slice(0, 80));
});

test('the payload carries only answers to published questions and valid choices', () => {
  const ready = form.readRosterAddForm(workspace());
  const payload = form.rosterAddAnswerPayload(ready, { meal: '채식', agree: true, notes: '  문 앞  ', mail2: '', gone: 'x', extra: true });
  assert.deepEqual(payload, { meal: '채식', agree: true, notes: '문 앞' });
  assert.deepEqual(form.rosterAddAnswerPayload(ready, { meal: '사라진 선택', agree: false }), {});
  assert.equal(form.rosterAddHasAnswers({ a: '  ', b: false }), false);
  assert.equal(form.rosterAddHasAnswers({ a: '  ', b: true }), true);
});

test('form refresh preserves only questions with the same type and a still-valid choice', () => {
  const previous = form.readRosterAddForm(workspace());
  const publishedFields = [...base, { ...extra[0], options: ['일반식', '새 선택'] }, extra[1], { ...extra[2], type: 'select', options: ['문 앞', '기타'] }];
  const next = form.readRosterAddForm(workspace({ publishedFields, rosterExportFieldCount: publishedFields.length, publishedVersion: 4 }));
  assert.deepEqual(form.reconcileRosterAddAnswers(previous, next, { meal: '채식', agree: true, notes: '문 앞', mail2: 'a@example.test' }), { agree: true });
  assert.deepEqual(form.reconcileRosterAddAnswers(previous, next, { meal: '일반식' }), { meal: '일반식' });
});

test('the first missing required item is named, own inputs first', () => {
  const ready = form.readRosterAddForm(workspace());
  assert.deepEqual(form.rosterAddMissing(ready, { company: '', email: '', answers: {} }), { id: 'company', label: '소속 기관' });
  assert.deepEqual(form.rosterAddMissing(ready, { company: '회사', email: '', answers: {} }), { id: 'meal', label: '식사 선택' });
  assert.deepEqual(form.rosterAddMissing(ready, { company: '회사', email: '', answers: { meal: '채식' } }), { id: 'agree', label: '안내 수신' });
  assert.equal(form.rosterAddMissing(ready, { company: '회사', email: '', answers: { meal: '채식', agree: true } }), null);
});

function render(props) {
  const html = renderToStaticMarkup(React.createElement(Answers, { errorField: null, onChange() {}, answers: {}, ...props }));
  return parseHTML(`<html><body>${html}</body></html>`).document;
}

test('every question is on screen in form order, required ones marked (owner 2026-12-25: no fold)', () => {
  const ready = form.readRosterAddForm(workspace());
  const doc = render({ fields: ready.fields });
  const direct = [...doc.body.children].filter((node) => node.tagName === 'DIV').map((node) => node.querySelector('label').textContent.trim());
  assert.deepEqual(direct, ['식사 선택필수', '안내 수신필수', '요청 사항선택', '담당자 메일선택']);
  assert.ok(doc.querySelector('#participant-add-answer-meal').hasAttribute('required'));
  assert.ok(doc.querySelector('#participant-add-answer-agree').hasAttribute('required'));
  assert.equal(doc.querySelector('label[for="participant-add-answer-meal"]').textContent.trim(), '식사 선택필수', 'the mark is a word, never a colour or a star alone');
  const options = [...doc.querySelectorAll('#participant-add-answer-meal option')].map((node) => node.textContent);
  assert.deepEqual(options, ['선택하세요', '일반식', '채식']);
  assert.equal(doc.querySelector('details'), null, 'nothing is folded away');
  assert.equal(doc.querySelector('#participant-add-answer-mail2').getAttribute('type'), 'email');
  assert.equal(doc.querySelector('#participant-add-answer-notes').hasAttribute('required'), false);
});

test('an all-optional form shows every question and an empty one adds nothing', () => {
  const optional = form.readRosterAddForm(workspace({ publishedFields: [...base, extra[2]], rosterExportFieldCount: base.length + 1 }));
  const doc = render({ fields: optional.fields });
  assert.equal(doc.querySelectorAll('details').length, 0);
  assert.ok(doc.querySelector('#participant-add-answer-notes'));
  assert.equal(doc.querySelectorAll('input[required]').length, 0);
  const empty = form.readRosterAddForm({ rosterExportFieldsAvailable: true, rosterExportFieldCount: 0, publishedFields: [], publishedVersion: 0 });
  assert.equal(render({ fields: empty.fields }).body.innerHTML.trim(), '');
});

test('a server field error marks the matching question invalid', () => {
  const ready = form.readRosterAddForm(workspace());
  const doc = render({ fields: ready.fields, errorField: 'meal', answers: { meal: '채식' } });
  assert.equal(doc.querySelector('#participant-add-answer-meal').getAttribute('aria-invalid'), 'true');
  assert.equal(doc.querySelector('#participant-add-answer-meal').value, '채식');
  assert.equal(doc.querySelector('#participant-add-answer-agree').hasAttribute('aria-invalid'), false);
});

const listSource = fs.readFileSync(path.join(webRoot, 'app/console/events/[id]/participants/ParticipantList.tsx'), 'utf8');
const createFn = listSource.slice(listSource.indexOf('async function createParticipant()'), listSource.indexOf('function copyRegistrationLink()'));

test('a new attempt freezes the published version and answers; a retry replays them', () => {
  assert.match(createFn, /state\.addForm/);
  assert.match(createFn, /expectedPublishedVersion: form\.version/);
  assert.match(createFn, /answers: rosterAddAnswerPayload\(form, addDraft\.answers\)/);
  assert.match(createFn, /payload: attempt\.payload/);
  // The frozen request is only built when no attempt is pending.
  const build = createFn.indexOf('if (!attempt) {');
  assert.ok(build > createFn.indexOf('let attempt = pendingAddRef.current?.fingerprint === fingerprint'));
  assert.ok(createFn.indexOf('expectedPublishedVersion') > build);
  // The fingerprint (retry identity) includes the answers.
  assert.match(createFn.slice(0, build), /Object\.entries\(addDraft\.answers\)/);
  // The unavailable form blocks a new attempt and the missing required item is named.
  assert.match(createFn.slice(build), /addFormRead !== "ready" \|\| refreshing \|\| !form \|\| form\.kind !== "ready"/);
  assert.match(createFn, /rosterAddMissing\(form, \{ \.\.\.addDraft, hasCompany: addHasCompany === true \}\)/);
});

test('loss and retry semantics are unchanged; only a changed-form refusal clears the pending id', () => {
  assert.match(createFn, /const ambiguous = res\.status >= 500 \|\| \[408, 425, 429\]\.includes\(res\.status\)/);
  assert.match(createFn, /const stillUnconfirmed = addUnconfirmed \|\| ambiguous/);
  const changed = createFn.slice(createFn.indexOf('"PARTICIPANT_FORM_CHANGED"'), createFn.indexOf('const ambiguous'));
  assert.match(changed, /pendingAddRef\.current = null;\s+setAddUnconfirmed\(false\);/);
  assert.match(changed, /forgetOperatorReceipt\(attempt\.commandId\);\s+pendingAddRef\.current = null;/);
  assert.match(changed, /await refreshAddForm\(\);\s+return;/);
  assert.doesNotMatch(changed, /setAddDraft/);
  assert.match(createFn, /pendingAddRef\.current\.fingerprint !== fingerprint/);
});

test('「소속이 있나요?」 comes before the details, except when the form always asks for a company or a sent request is unresolved', () => {
  const { rosterAddCompany, rosterAddMissing } = load('lib/roster-add-form.ts');
  const form = (required) => ({ kind: 'ready', version: 1, company: { label: '학교', required }, email: { label: '이메일', required: false }, fields: [] });
  assert.equal(rosterAddCompany(form(false), null, false), 'ask');
  assert.equal(rosterAddCompany({ kind: 'unavailable' }, null, false), 'ask', 'the question does not wait for the form');
  assert.equal(rosterAddCompany(form(false), true, false), 'field');
  assert.equal(rosterAddCompany(form(false), false, false), 'none');
  for (const answer of [null, true, false]) assert.equal(rosterAddCompany(form(true), answer, false), 'field', 'a form that requires a company has no 「소속 없음」');
  assert.equal(rosterAddCompany(form(false), null, true), 'field', 'an unresolved request shows what was sent instead of asking again');
  assert.equal(rosterAddCompany(form(false), false, true), 'none');
  const draft = { company: ' ', email: '', answers: {} };
  assert.deepEqual(rosterAddMissing(form(false), { ...draft, hasCompany: true }), { id: 'company', label: '학교' }, '「소속 있음」 needs a company');
  assert.equal(rosterAddMissing(form(false), { ...draft, hasCompany: false }), null);
  // 「소속 없음」 sends an empty company: what was typed before is not sent behind the word 없음.
  assert.match(listSource, /if \(!has\) setAddDraft\(\(draft\) => \(\{ \.\.\.draft, company: "" \}\)\)/);
});

test('the approved on-site handoff stays a button: no automatic entry or printing', () => {
  assert.match(createFn, /const addedOnsite = addDraft\.registrationType === "ONSITE" && state\.kind === "ready" && state\.eventStage\.toUpperCase\(\) === "LIVE"/);
  assert.match(createFn, /setNoticeEntry\(addedOnsite \? \{ id: addedId, notice: `\$\{added\}님을 등록했습니다\.` \} : null\)/);
  assert.doesNotMatch(createFn, /entry\.(?:admit|start|run|scan|submit)|useOnsiteEntry|check\.scan|print\(|NameTagPrint/);
});

test('the dialog keeps one primary and adds no new button', () => {
  const dialog = listSource.slice(listSource.indexOf('title="참가자 추가"'), listSource.indexOf('<GroupSteps'));
  assert.equal((dialog.match(/variant="primary"/g) || []).length, 1);
  const answers = fs.readFileSync(path.join(webRoot, 'app/console/events/[id]/participants/RosterAddAnswers.tsx'), 'utf8');
  assert.doesNotMatch(answers, /<button|ProductButton|button-secondary/);
  assert.match(dialog, /<RosterAddAnswers /);
});

test('the dialog says so when the saved form is newer than the published one, and says nothing when it cannot tell', () => {
  const { rosterAddFormAhead } = load('lib/roster-add-form.ts');
  assert.equal(rosterAddFormAhead({ formVersion: 7, publishedVersion: 5 }), true);
  assert.equal(rosterAddFormAhead({ formVersion: 5, publishedVersion: 5 }), false);
  assert.equal(rosterAddFormAhead({ publishedVersion: 5 }), false);
  assert.equal(rosterAddFormAhead({ formVersion: "7", publishedVersion: 5 }), false);
  assert.equal(rosterAddFormAhead({ formVersion: 3, publishedVersion: 0 }), false);
  const dialog = listSource.slice(listSource.indexOf('title="참가자 추가"'), listSource.indexOf('<GroupSteps'));
  assert.match(dialog, /state\.addFormAhead/);
  assert.match(dialog, /양식 설정에서 바꾼 항목은 신청을 열면 여기에도 나옵니다\./);
  assert.match(dialog, /\/form`/);
});

test('등록 방식 comes after the published questions, followed by the unpublished-changes notice', () => {
  const list = fs.readFileSync(path.join(webRoot, 'app/console/events/[id]/participants/ParticipantList.tsx'), 'utf8');
  const answers = list.indexOf('<RosterAddAnswers fields=');
  const type = list.indexOf('<ConsoleChoiceGroup id="participant-add-type"');
  const notice = list.indexOf('양식 설정에서 바꾼 항목은 신청을 열면 여기에도 나옵니다');
  assert.ok(answers > 0 && answers < type && type < notice);
});
