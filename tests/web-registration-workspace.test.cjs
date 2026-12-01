'use strict';

// V3.3 U5 (2026-12-02): 참가자 › 신청 및 접수 (/participants/registration) and 행사 페이지 › 신청 양식 (/form).
// Source and pure-module assertions; the rendered screens belong to the browser audits
// (scripts/web-event-close-journey-audit.cjs, web-settings-recovery-audit.cjs, web-settings-conflict-audit.cjs).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const navigation = require('../apps/web/app/console/console-navigation.ts');

const APP = path.join(__dirname, '..', 'apps/web/app/console');
const read = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8');
const registration = read('events/[id]/participants/registration/RegistrationWorkspace.tsx');
const writes = read('events/[id]/participants/registration/use-intake-writes.ts');
const fields = read('events/[id]/settings/fields/FieldsWorkspace.tsx');
const settings = read('events/[id]/settings/SettingsWorkspace.tsx');

test('routes: the registration and form pages exist and the old fields address redirects keeping query and hash', () => {
  assert.match(read('events/[id]/participants/registration/page.tsx'), /<RegistrationWorkspace eventId=\{id\} \/>/);
  assert.match(read('events/[id]/form/page.tsx'), /<FieldsWorkspace eventId=\{id\} \/>/);
  const redirectPage = read('events/[id]/settings/fields/page.tsx');
  assert.match(redirectPage, /<FieldsRedirect eventId=\{id\} \/>/);
  const redirect = read('events/[id]/settings/fields/FieldsRedirect.tsx');
  assert.match(redirect, /router\.replace\(`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/form\$\{window\.location\.search\}\$\{window\.location\.hash\}`\)/, '/settings/fields?x=1#f -> /form?x=1#f');
  assert.doesNotMatch(redirect, /fetch\(|consoleFetch/, 'a redirect reads and writes nothing');
});

test('navigation: both pages are registered, light their parent and resolve from their paths', () => {
  for (const [pageId, label, parent, route] of [
    ['participantRegistration', '신청 및 접수', 'participants', 'participants/registration'],
    ['form', '신청 양식', 'content', 'form'],
  ]) {
    assert.equal(navigation.CONSOLE_PAGES[pageId].label, label);
    assert.equal(navigation.railPageFor(pageId), parent, `${pageId} lights ${parent}`);
    assert.ok(navigation.RAIL_HIDDEN_PAGE_IDS.includes(pageId), `${pageId} has no rail row of its own`);
    assert.ok(!navigation.EVENT_RAIL_PAGE_IDS.includes(pageId));
    assert.equal(navigation.consolePageHref(pageId, 'e 1'), `/console/events/e%201/${route}`);
    assert.deepEqual(navigation.resolveConsolePage(`/console/events/e%201/${route}`), { pageId, eventId: 'e 1' });
    assert.deepEqual(navigation.resolveConsolePage(`/console/events/e%201/${route}/?x=1#h`), { pageId, eventId: 'e 1' }, 'query, hash and a trailing slash are ignored');
    assert.equal(navigation.consolePageDescription(pageId), navigation.CONSOLE_PAGES[parent].description, 'one description per menu parent');
  }
  assert.deepEqual(navigation.resolveConsolePage('/console/events/e/settings/fields'), { pageId: 'form', eventId: 'e' }, 'the old route lights 행사 페이지 while it redirects');
  assert.equal(navigation.resolveConsolePage('/console/events/e/participants/registration/extra'), null, 'no arbitrary descendants');
  assert.equal(navigation.resolveConsolePage('/console/events/e/form/extra'), null);
});

test('tabs: 명단 | 신청 및 접수 and 안내 내용 | 화면 디자인 | 신청 양식 are links of one underline switch on every state', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  assert.match(sw, /items=\{\[\{ pageId: "participants", label: "명단" \}, \{ pageId: "participantRegistration", label: "신청 및 접수" \}\]\}/);
  assert.match(sw, /\{ pageId: "content", label: "안내 내용" \}, \{ pageId: "attendeePage", label: "화면 디자인" \}, \{ pageId: "form", label: "신청 양식" \}/);
  const list = read('events/[id]/participants/ParticipantList.tsx');
  assert.equal((list.match(/titleSwitch=\{<ParticipantsViewSwitch eventId=\{eventId\} current="participants" \/>\}/g) || []).length, 3, 'loading, failed and ready draw the tabs in one place');
  assert.equal((registration.match(/titleSwitch=\{tabs\}/g) || []).length, 3, 'the intake screen too');
  assert.match(registration, /const tabs = <ParticipantsViewSwitch eventId=\{eventId\} current="participantRegistration" \/>;/);
  assert.equal((fields.match(/titleSwitch=\{<EventPageSwitch eventId=\{eventId\} current="form" \/>\}/g) || []).length, 3, 'the form screen draws them while loading and failed as well');
  assert.match(registration, /<ConsolePage pageId="participantRegistration"/);
  assert.match(fields, /<ConsolePage pageId="form"/);
});

test('policy: native radios, capacity, reentry, verification and both rule sentences; no deadline input', () => {
  assert.equal((registration.match(/<input type="radio" name="registration-approval"/g) || []).length, 2);
  assert.match(registration, /<b>자동 확정<\/b>/); assert.match(registration, /<b>운영자 승인<\/b>/);
  assert.match(registration, /정원 \(0 = 제한 없음\)/);
  assert.match(registration, /정원에 도달하면 새 신청은 받지 않습니다\(정원 마감\)/, 'automatic confirmation + full capacity rejects new applications');
  assert.match(registration, /정원에 도달하면 새 신청은 대기 명단에 올라가고/, 'operator approval + full capacity waitlists');
  assert.match(registration, /퇴장 후 재입장 허용/); assert.match(registration, /참가 신청 전 연락처 인증 필요/);
  assert.match(registration, /정책 변경은 기존 신청 상태를 바꾸지 않습니다/);
  assert.match(registration, /명단에서 검토 ›/); assert.match(registration, /ready\.counts\.pending > 0/, 'the review link shows only with a waiting person');
  assert.doesNotMatch(registration, /type="date"|deadline/i);
  assert.match(registration, /intakePolicySavePayload\(ready\.basics, draftPolicy\)/, 'the shared payload builder');
});

test('permissions: policy needs settings, open/close need participants, each with a visible reason; archived has no live write', () => {
  assert.match(registration, /const canPolicy = canWriteEvent\(capabilities, "event\.basics\.save"\)/);
  assert.match(registration, /const canIntake = canWriteEvent\(capabilities, "form\.publish"\)/);
  assert.match(registration, /const policyLocked = writes\.locked \|\| archived \|\| !canPolicy/);
  assert.match(registration, /const intakeLocked = writes\.locked \|\| archived \|\| !canIntake/);
  assert.match(registration, /<fieldset className=\{styles\.choiceGroup\} disabled=\{policyLocked\}>/);
  assert.match(registration, /접수 정책 저장은 행사 정보 변경 권한이 필요합니다/);
  assert.match(registration, /접수 게시·마감은 참가자 쓰기 권한이 필요합니다/);
  assert.match(registration, /보관된 행사는 읽기 전용입니다/);
  // The same gates reach the engine, which re-checks before sending.
  assert.match(writes, /latest\.current\.archived \|\| attempt\.eventId !== activeEventRef\.current \|\| !latest\.current\.canWrite\(attempt\.command\)/);
  assert.match(fields, /신청 항목을 바꾸려면 참가자 쓰기 권한이 필요합니다/, 'the form screen keeps its participants gate and reason');
});

test('write engine: one id per fingerprint, ambiguous answers recover, definitive answers do not, other screens lock', () => {
  assert.match(writes, /INTAKE_RECEIPT_COMMANDS: ReadonlySet<string> = new Set\(\[\s*"event\.update", "event\.basics\.save", "event\.features", "form\.publish", "form\.close", "event\.stage", "contact\.save",\s*"field\.save", "field\.move", "field\.delete",\s*\]\)/);
  assert.match(settings, /const SETTINGS_COMMANDS = new Set\(\["event\.update", "event\.basics\.save", "event\.features", "form\.publish", "form\.close", "event\.stage", "contact\.save", "field\.save", "field\.move", "field\.delete"\]\)/, 'both screens wait on the same commands');
  assert.match(fields, /const COMMANDS = new Set\(\["field\.save", "field\.move", "field\.delete", "form\.publish", "form\.close", "event\.basics\.save"\]\)/, 'and so does the form screen');
  assert.match(writes, /commandIds\.current\.set\(attempt\.fingerprint, attempt\.commandId\)/);
  assert.match(writes, /\[408, 425, 429\]\.includes\(status\) \|\| status >= 500 \|\| body === null/);
  assert.match(writes, /confirmsSettingsCommand\(attempt\.command, attempt\.eventId, attempt\.payload, data\)/, 'a response is proof only when it matches the request');
  assert.match(writes, /res\.status === 409 && data\?\.code === "EVENT_BASICS_CHANGED"/);
  assert.match(writes, /FORM_CONFLICT_FIELDS = \["expectedFormVersion", "expectedConsentVersion", "expectedConsentText"\]/);
  assert.match(writes, /\/command-receipts\//, '서버 처리 확인 reads the receipt by the same command id');
  assert.match(writes, /접수 정책 저장은 기록됐습니다\. 저장 내용을 확인하려면 같은 요청을 다시 시도하세요/, 'a recorded policy save is proven by replaying the request');
  assert.match(writes, /abandonOperatorAttempt\(attempt\.commandId\)/);
  assert.match(registration, /서버 처리 확인/); assert.match(registration, /같은 요청 다시 시도/); assert.match(registration, /확인 전 그만두기/);
  assert.match(registration, /다른 화면에서 행사 정보가 바뀌어 최신 내용을 다시 불러왔습니다/, 'EVENT_BASICS_CHANGED is explained and the latest values are re-read');
  assert.match(writes, /void latest\.current\.reload\(\)/);
});

test('open intake publishes the draft with it: reviewed versions, the labels from the shared table, the 함께 공개 sentence', () => {
  assert.match(registration, /formPublishLabel\(\{ stage: ready\.stage, registrationOpen: ready\.registrationOpen, hasChanges \}\)/);
  assert.match(registration, /\{ expectedFormVersion: ready\.formVersion, expectedConsentVersion: ready\.consentVersion, expectedConsentText: ready\.consentText \}/);
  assert.match(registration, /게시본\(버전 \$\{ready\.publishedVersion\}\)과 다른 변경 \$\{changes\}건 · \$\{ready\.registrationOpen \? "게시하면" : "열면"\} 함께 공개됩니다/);
  assert.match(registration, /양식을 게시하고 접수를 열었습니다\./);
  assert.match(registration, /양식 게시됨 · 접수 대기 \(행사 단계를 운영 준비로 바꾸면 열립니다\)/);
  assert.match(fields, /formPublishLabel\(\{ stage: state\.stage, registrationOpen: state\.registrationOpen, hasChanges: pendingChange \}\)/, 'the form screen uses the same table');
  assert.doesNotMatch(fields, /state\.stage === "DRAFT" \|\| state\.registrationOpen \? \(state\.publishedVersion/, 'the old two-way label is gone');
});

test('close flow and links: closing intake happens on the new screen, and nothing points at the removed settings section', () => {
  const flow = read('events/[id]/reports/EventCloseFlow.tsx');
  assert.match(flow, /participants\/registration\?closeStep=intake/);
  assert.match(flow, /participants\/registration`\)\}>신청 및 접수에서 닫기/);
  const overview = read('events/[id]/EventOverview.tsx');
  assert.match(overview, /`\$\{base\}\/participants\/registration`/);
  const closeLib = read('console-event-close.ts');
  assert.match(closeLib, /link\('\/participants\/registration\?closeStep=intake', '참가 접수 닫기'\)/);
  for (const [name, source] of [['EventCloseFlow', flow], ['EventOverview', overview], ['console-event-close', closeLib], ['console-navigation', read('console-navigation.ts')]]) {
    assert.doesNotMatch(source, /settings-intake/, `${name} no longer targets #settings-intake`);
  }
  assert.match(settings, /router\.replace\(`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/participants\/registration\$\{window\.location\.search\}`\)/, 'an old #settings-intake link follows the moved section');
});
