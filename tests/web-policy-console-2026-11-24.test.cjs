'use strict';

// 2026-11-24 policy backlog, console side (decisions 2, 3, 4, 10, 11, 12, 13).
// Source assertions plus one executed proof check; rendering and browser
// exercise belong to main.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { messageSplitSourceFiles, readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const MESSAGES = readMessageWorkspaceSource();

function operatorContext() {
  const ts = require(path.join(ROOT, 'apps/web/node_modules/typescript'));
  const output = ts.transpileModule(read('apps/web/lib/operator-context.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module_ = { exports: {} };
  vm.runInNewContext(output, {
    module: module_, exports: module_.exports, require: () => new Proxy({}, { get: () => () => undefined }),
    window: undefined, console, URL, JSON, Object, Array, Number, String, Math, Date, Set, Map, Promise, RegExp, Error, TypeError,
  });
  return module_.exports;
}

const LIST = read('apps/web/app/console/events/[id]/participants/ParticipantList.tsx');
const ERASE = read('apps/web/app/console/events/[id]/participants/PersonErase.tsx');

test('contact.save is proven by the stored value and cannot confirm a different one', () => {
  const { confirmsSettingsCommand } = operatorContext();
  assert.equal(confirmsSettingsCommand('contact.save', 'e1', { participantContact: ' 02-1  23 ' }, { participantContact: '02-1 23' }), true);
  assert.equal(confirmsSettingsCommand('contact.save', 'e1', { participantContact: '' }, { participantContact: '' }), true);
  assert.equal(confirmsSettingsCommand('contact.save', 'e1', { participantContact: '가' }, { participantContact: '나' }), false);
  assert.equal(confirmsSettingsCommand('contact.save', 'e1', { participantContact: 1 }, { participantContact: '' }), false);
  assert.equal(confirmsSettingsCommand('contact.save', 'e1', { participantContact: '가' }, null), false);
});

test('receipt recovery knows contact.save and participant.erase', () => {
  const lib = read('apps/web/lib/operator-context.ts');
  assert.match(lib, /"form\.close", "event\.stage", "contact\.save"\]\.includes\(pointer\.command\)/u);
  assert.match(lib, /pointer\.command === "participant\.erase"[\s\S]{0,400}erased\.erased === true/u);
});

test('messages: the mock-send default follows the connection and respects what the operator chose', () => {
  assert.match(MESSAGES, /const simulateTouchedRef = useRef\(false\)/u);
  assert.match(MESSAGES, /else if \(!simulateTouchedRef\.current\) \{[\s\S]{0,400}const simulateByDefault = scopedIntegrations\.connected !== true;/u);
  assert.match(MESSAGES, /simulateTouchedRef\.current = true; editReviewedDraft\(\{ simulate: event\.target\.checked/u, 'the checkbox marks the choice as the operator\'s');
  assert.match(MESSAGES, /campaignDraft\.simulate !== \(state\.kind === "ready" && state\.integrations\.connected !== true\)/u, 'the default alone is not unsaved work');
});

test('terminology: 운영사 no longer appears in console screen copy', () => {
  const files = [
    'apps/web/app/OrganizationSwitcher.tsx',
    'apps/web/app/console/ConsoleShell.tsx',
    'apps/web/app/console/team/TeamWorkspace.tsx',
    'apps/web/app/console/team/OperationsPanels.tsx',
    'apps/web/app/console/events/[id]/messages/MessagingWorkspace.tsx',
    ...messageSplitSourceFiles().map((file) => `apps/web/app/${file}`),
    'apps/web/app/console/events/[id]/rewards/RewardsHome.tsx',
    'apps/web/app/console/events/[id]/rewards/RewardSteps.tsx',
    'apps/web/app/console/events/[id]/photos/PhotosHome.tsx',
    'apps/web/app/console/events/[id]/photos/UploadSteps.tsx',
    'apps/web/app/invite/[token]/InviteAccept.tsx',
    'apps/web/app/ui/OperatorReceiptRecovery.tsx',
    'apps/web/lib/organization-selection.ts',
  ];
  for (const file of files) assert.doesNotMatch(read(file), /운영사/u, file);
  assert.match(read('apps/web/app/OrganizationSwitcher.tsx'), /조직을 추가했습니다/u);
});

test('roster: 개인정보 삭제 is a separate bottom area behind a typed-name confirmation', () => {
  assert.match(LIST, /import PersonErase from "\.\/PersonErase"/u);
  assert.match(LIST, /canWriteEvent\(capabilities, "participant\.erase"\)/u);
  assert.match(ERASE, /command: "participant\.erase", payload: attempt\.payload/u);
  assert.match(ERASE, /payload: \{ id: person\.id, expectedName: person\.name \}/u);
  assert.match(ERASE, /disabled=\{!matches \|\| busy/u, 'the destructive button waits for the typed name');
  assert.match(ERASE, /erased\.erased !== true/u, 'the response is proven before the receipt is released');
  assert.match(ERASE, /PARTICIPANT_ALREADY_ERASED/u);
  assert.doesNotMatch(ERASE, /button-secondary/u, 'no secondary buttons beyond the per-file ceiling');
});

test('roster: the status select is gone and the tabs reach every status', () => {
  assert.doesNotMatch(LIST, /전체 상태/u);
  assert.doesNotMatch(LIST, /roster-status-label/u);
  assert.match(LIST, /key: "waitlist", label: "대기 명단", status: "WAITLIST"/u);
  assert.match(LIST, /waitlist: presetBase\.filter\(\(person\) => person\.status === "WAITLIST"\)\.length/u);
  assert.match(LIST, /cancelled: presetBase\.filter\(\(person\) => person\.status === "CANCELLED"\)\.length/u);
  // 승인 대기 + 참가 확정 + 대기 명단 + 신청 취소 cover every status, so the tab counts add up to 전체.
  assert.deepEqual(LIST.match(/const STATUSES = \[[^\]]*\]/u)[0].match(/"[A-Z]+"/gu), ['"PENDING"', '"APPROVED"', '"WAITLIST"', '"CANCELLED"']);
  assert.match(LIST, /const advancedActiveCount = \[groupFilter, attendanceFilter, ticketFilter\]/u, 'the filter badge counts only what the panel holds');
});
