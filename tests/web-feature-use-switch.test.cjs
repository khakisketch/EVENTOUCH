'use strict';

// v1.2 step 5: the 「사용함/사용안함」 switch at the top of the ten feature screens. It is the same stored setting as
// 「기본 설정 › 운영 기능」 (one command, one revision guard), the menu rows stay, and keys without a menu stay in 운영 기능.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const consoleDir = path.join(root, 'apps/web/app/console');
const read = (rel) => fs.readFileSync(path.join(consoleDir, rel), 'utf8');
const nav = require('../apps/web/app/console/console-navigation.ts');

const SCREENS = {
  programsDraw: 'draw', programsPoll: 'poll', programsQuiz: 'quiz', programsQa: 'qa', programsSurvey: 'survey',
  booths: 'stamp', boothsStaff: 'stamp', programsPhoto: 'photo', contentVenue: 'venue', programsBoard: 'board',
};

test('the ten screens of the proposal map to their stored feature keys; nothing else carries the switch', () => {
  assert.deepEqual({ ...nav.MENU_USE_FEATURE }, SCREENS);
  const features = read('events/[id]/settings/SettingsWorkspace.tsx');
  for (const key of new Set(Object.values(SCREENS))) assert.match(features, new RegExp(`id: "${key}", label`, 'u'), `${key} stays a 운영 기능 entry`);
  // Keys without a menu row (행사장 출력, 경품) are only in 운영 기능.
  const keyed = new Set(Object.values(nav.MENU_USE_FEATURE));
  assert.ok(!keyed.has('screen') && !keyed.has('reward'));
});

test('the menu rows stay while the feature is off (owner): every screen is reachable to switch it on', () => {
  const none = { features: [], canManageEvidencePhotos: true };
  for (const pageId of Object.keys(SCREENS)) assert.equal(nav.isMenuPageVisible(pageId, none), true, `${pageId} stays in the menu`);
  // Shared screens still hang under the row whose feature is on.
  assert.equal(nav.railPageFor('rewards', { features: ['stamp', 'reward'], canManageEvidencePhotos: true }), 'booths');
});

test('it reuses the settings write path: the same command, expected list, receipt proof, conflict and permission', () => {
  const src = read('console-ui/FeatureUseSwitch.tsx');
  assert.match(src, /command: "event\.features"/u);
  assert.match(src, /const expected = load\.features;/u, 'revision guard: the list this screen read');
  assert.match(src, /confirmAction\.ask\(\{[\s\S]*?expectedFeatures: expected \}/u, 'the switch asks in a popup before it sends');
  assert.match(src, /canWriteEvent\([^)]*"event\.features"\)/u, 'the same permission as the 운영 기능 save');
  assert.match(src, /classifyRejection\(\{ command: "event\.features"/u, 'lost response / conflict / definitive are read by the shared rule');
  assert.match(src, /confirmsSettingsCommand\("event\.features"/u, 'the response is proven against the request');
  assert.match(src, /randomCommandId\(\)/u, 'idempotent command id, kept for the retry');
  assert.match(src, /command-receipts\//u, 'the lost response can be checked on the server without resending');
  assert.match(src, /SETTINGS_RECEIPT_COMMANDS/u, 'waits behind another unsettled settings receipt');
  assert.match(src, /"eventouch:shell-reload"/u, 'the shell and the screen read the new list');
  assert.doesNotMatch(src, /event\.featureSwitch|menu\.use|useFeature\.save/u, 'no second setting or command');
});

test('staff without permission see the state read-only; an off feature says 사용 안 함', () => {
  const src = read('console-ui/FeatureUseSwitch.tsx');
  assert.match(src, /disabled=\{locked \|\| !canWrite \|\| archived\}/u);
  assert.match(src, /확인만 할 수 있습니다/u);
  assert.match(src, /지금 사용 안 함입니다/u);
  assert.match(src, /기본은 사용안함/u);
  assert.match(src, /role="radiogroup"/u);
});

test('the shared frame mounts it on exactly the mapped pages, and it keeps Korean text and touch targets', () => {
  const page = read('console-ui/ConsolePage.tsx');
  assert.match(page, /eventId && !title && MENU_USE_FEATURE\[pageId\] \? <FeatureUseSwitch eventId=\{eventId\} pageId=\{pageId\} \/>/u);
  const css = read('console-ui/feature-use-switch.module.css');
  assert.match(css, /word-break: keep-all/u);
  assert.match(css, /min-height: 44px/u);
  // The switch is an ink segment, never an orange primary (Action role rules).
  assert.doesNotMatch(css, /action-primary|--brand/u);
});
