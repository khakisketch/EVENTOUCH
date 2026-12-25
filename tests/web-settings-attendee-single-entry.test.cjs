'use strict';

// Settings no longer edits the attendee page: the ThemeWorkspace at
// /console/events/:id/page is the single editor (guarded by
// expectedDraftVersion), and settings keeps a status link so the two can
// never silently overwrite each other. Settings also keeps section order,
// anchor navigation, blocked stage preconditions, idempotent retries and
// independent dirty forms.

const { test } = require('node:test');
const { WORK_TABS } = require('./helpers/work-tabs.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'apps/web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

const SETTINGS = 'app/console/events/[id]/settings/SettingsWorkspace.tsx';
const THEME = 'app/console/events/[id]/page/ThemeWorkspace.tsx';

test('settings-attendee-single-entry: page editing lives only in the theme editor', () => {
  const settings = read(SETTINGS);
  const theme = read(THEME);
  assert.doesNotMatch(settings, /attendee\.page\.save/);
  assert.doesNotMatch(settings, /attendee\.page\.publish/);
  assert.doesNotMatch(settings, /PageDraft/);
  assert.match(theme, /attendee\.page\.save/);
  assert.match(theme, /attendee\.page\.publish/);
  assert.doesNotMatch(settings, /label: "참가자 페이지"/u);
  // Reopened 2026-12-01: settings no longer links to or summarises the attendee page (it is a rail item of its own).
  assert.doesNotMatch(settings, /참가자 화면으로 이동|pagePublishedAt|최근 게시/);
});

test('settings-attendee-single-entry: theme edits intro, accent and visibility with guarded saves', () => {
  const theme = read(THEME);
  assert.match(theme, /id="home-intro"/, 'theme edits the intro');
  assert.match(theme, /<ColorField label="강조색" value=\{state\.pageFields\.accent\}/, 'theme edits the accent through the color field');
  for (const field of ['showAnnouncements', 'showSchedule', 'showVenue', 'showPrograms']) {
    assert.match(theme, new RegExp(`pageFields\\.${field}`), `theme edits ${field}`);
    assert.match(theme, new RegExp(`updatePageField\\("${field}", checked\\)`), `${field} is a switch`);
  }
  assert.match(theme, /savedPageFields/);
  assert.match(theme, /pageFieldsAreDirty/);
  assert.match(theme, /updatePageField/);
  assert.match(theme, /\.\.\.state\.pageFields,/);
  assert.match(theme, /homeStyle: \{\s*\.\.\.state\.form\.homeStyle/);
  assert.match(theme, /expectedDraftVersion: state\.draftVersion/);
  // 2026-12-25: the intro is optional; an empty one is saved and the attendee page shows none.
  assert.match(theme, /비우면 참가자 화면에 나오지 않습니다/);
  assert.doesNotMatch(theme, /행사 소개가 비어 있어/);
});

test('settings-attendee-single-entry: zones stay in preparation order with deep-link anchors', () => {
  const settings = read(SETTINGS);
  // One workbench page owns the zones; deep-link anchors survive for each zone.
  // Reopened 2026-12-02 (V3.3 V35): 행사 설정 is three underline tabs 「기본 정보 | 운영 기능 | 진행 단계」 in the page header (the shared
  // ConsoleSectionNav tabs frame); the old #settings-* anchors and closeStep still land on their section by opening its tab.
  assert.match(settings, /<ConsoleSectionNav mode="tabs" variant="switch"/u);
  for (const label of ['label: "기본 정보"', 'label: "운영 기능"', 'label: "진행 단계"']) assert.ok(WORK_TABS.includes(label), `settings tab ${label} (shared definition)`);
  assert.match(settings, /SETTINGS_WORK_TABS\.tabs\.map\(\(tab\) => \(\{\s*\.\.\.tab,\s*mark:/u, 'the tabs come from the shared definition, with the unsaved marks');
  assert.match(settings, /titleSwitch=\{settingsTabs\}/u, 'the tabs are drawn while loading and failed too');
  assert.doesNotMatch(settings, /role="tablist"/u);
  assert.doesNotMatch(settings, /role="tabpanel"/u);
  // Page order follows the preparation flow: event card, features (V3.3: the intake section moved to 참가자 › 참가 접수).
  const cardAt = settings.indexOf('id="panel-settings-basics"');
  const featuresAt = settings.indexOf('id="panel-settings-features"');
  assert.ok(cardAt > 0 && featuresAt > cardAt, 'card, features in order');
  assert.doesNotMatch(settings, /id="panel-settings-intake"/, 'no intake section here any more');
  for (const id of ['settings-basics', 'settings-features', 'settings-stage']) {
    assert.ok(settings.includes(id), `deep-link anchor survives: ${id}`);
  }
  // The attendee-page supporting block is content, never a zone of its own (and, since 2026-12-01, not a disclosure here either).
  assert.doesNotMatch(settings, /참가자 화면으로 이동/);
  assert.doesNotMatch(settings, /label: "참가자 페이지"/u);
  // 2026-12-14 (owner): the stage block moved to the 개요; settings ends with the features.
  assert.ok(!settings.includes('id="panel-settings-stage"'), 'no stage panel in settings');
});

test('settings-attendee-single-entry: stage preconditions block instead of failing remotely', () => {
  // 2026-12-14 (owner): the stage card is on the 개요; the guard is the shared stageTransitionGuard and the executor StageTransition.
  const overview = read('app/console/events/[id]/EventOverview.tsx');
  const stage = read('app/console/events/[id]/StageTransition.tsx');
  assert.match(overview, /stageTransitionGuard\(/);
  assert.match(overview, /stageBlockedBy/);
  assert.match(overview, /\/operations/);
  assert.match(overview, /participants\/registration/, 'an open intake is closed on 참가 접수');
  assert.match(stage, /retry=\{Boolean\(commandIdRef\.current && error\)\}/);
  assert.match(read('app/console/console-ui/StageTransitionConfirmation.tsx'), /같은 요청 다시 시도/);
  assert.match(stage, /setPending\(attempt\)/);
  assert.match(stage, /void send\(pending, true\)/);
});

test('settings-attendee-single-entry: closed registration shows status, not a dead button', () => {
  const settings = read(SETTINGS);
  assert.doesNotMatch(settings, /disabled=\{busy \|\| !state\.registrationOpen\}/);
  const registration = read('app/console/events/[id]/participants/registration/RegistrationWorkspace.tsx');
  assert.match(registration, /\{ready\.registrationOpen \? <ProductButton type="button" variant="secondary" disabled=\{intakeLocked\}[\s\S]*?>접수 닫기<\/ProductButton> : null\}/, '접수 닫기 is drawn only while intake is open');
  assert.match(registration, /현재 \{ready\.registrationOpen \? "접수 중" : "접수 닫힘"\}/);
});

test('settings-attendee-single-entry: in-flight commands share a synchronous guard', () => {
  const settings = read(SETTINGS);
  assert.match(settings, /operationsBusyRef/);
  assert.match(settings, /operationsBusyRef\.current = true/);
  assert.match(settings, /if \(operationsBusyRef\.current \|\| busy\) return false/);
});

test('settings-attendee-single-entry: empty or misshapen 2xx bodies stay ambiguous', () => {
  const settings = read(SETTINGS);
  assert.match(settings, /isProvenResponse/);
  assert.match(settings, /confirmsSettingsCommand\(command, eventId, payload, data\)/);
  assert.match(settings, /if \(!isProvenResponse\(attempt\.command, data, attempt\.payload\)\)/);
  const transport = read('lib/operator-context.ts');
  assert.match(transport, /event\.id !== eventId/);
  assert.match(transport, /result\.registrationOpen === false/);
  assert.match(transport, /event\.stage === input\.stage\.trim\(\)\.toUpperCase\(\)/);
});

test('settings-attendee-single-entry: a blocked stage move is never offered, its reason and fix are', () => {
  const card = read('app/console/events/[id]/StageProgress.tsx');
  assert.match(card, /nextBlocked \? \(/);
  assert.match(card, /아직 못 바꿔요/);
  assert.match(card, /nextBlocked\.action/);
});

test('settings-attendee-single-entry: publish summary covers intro and visibility changes', () => {
  const theme = read(THEME);
  assert.match(theme, /publishedPageFields/);
  assert.match(theme, /describeChangedPageFields/);
  assert.match(theme, /노출 항목\(\$/);
  assert.match(theme, /내 변경을 최신 초안에 적용/);
  assert.match(theme, /게시본과 다른 저장된 변경/);
});

test('settings-attendee-single-entry: retries reuse one id per command fingerprint', () => {
  const settings = read(SETTINGS);
  assert.match(settings, /commandIdCache/);
  assert.match(settings, /stableStringify/);
  // The rejection rules are one shared module (apps/web/lib/command-outcome.ts) used by 행사 설정, 참가 접수 and 신청 양식.
  assert.match(settings, /classifyRejection\(/);
  const outcome = read('lib/command-outcome.ts');
  assert.match(outcome, /isAmbiguousFailure/);
  assert.match(outcome, /408/);
  assert.match(outcome, />= 500/);
  assert.match(settings, /commandIdCache\.current\.delete\(attempt\.fingerprint\)/);
  assert.match(settings, /같은 요청 다시 시도/);
  assert.match(settings, /liveRef/);
  assert.match(settings, /JSON\.stringify\(live\.basics\)/);
  assert.match(settings, /describedBy/);
  assert.match(settings, /FEATURE_GROUPS/);
  assert.match(settings, /verificationRequired/);
  // The actor comes from the concurrent session/bootstrap read, not from an
  // account directory: AGENCY everywhere, MANAGER on their own events. The
  // server still authorizes every settings command.
  assert.match(settings, /consoleFetch\("\/api\/auth\/me", \{ cache: "no-store" \}\)/);
  assert.match(settings, /consoleFetch\(`\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/bootstrap`, \{ cache: "no-store" \}\)/);
  assert.match(settings, /const user = record\(record\(meData\)\?\.user\)/);
  assert.match(settings, /const role = text\(user\.role\)/);
  assert.match(settings, /const myId = text\(user\.id\)/);
  assert.match(settings, /const canWriteSettings = canWriteEvent\(capabilities, "event\.basics\.save"\)/);
  assert.match(settings, /!canWriteEvent\(\{ role: state\.role, userId: state\.userId, memberships: state\.memberships, eventId \}, attempt\.command\)\) return false/);
});
