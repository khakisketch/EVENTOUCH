'use strict';

// V3.3 U5 (2026-12-02): 참가자 › 참가 접수 (/participants/registration) and 행사 페이지 › 신청 양식 (/form).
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
const css = read('events/[id]/participants/registration/registration.module.css');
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

// v1.2 (2026-12-17): 신청 양식 became the menu row 참가자 양식 설정 (`form`, in 행사 설정); 참가 접수 has no row and is that row's second tab.
test('navigation: the form is a menu row, the registration page hides under it, both resolve from their paths', () => {
  for (const [pageId, label, parent, route, hidden] of [
    ['participantRegistration', '참가 접수', 'form', 'participants/registration', true],
    ['form', '참가자 양식 설정', 'form', 'form', false],
  ]) {
    assert.equal(navigation.CONSOLE_PAGES[pageId].label, label);
    assert.equal(navigation.railPageFor(pageId), parent, `${pageId} lights ${parent}`);
    assert.equal(navigation.RAIL_HIDDEN_PAGE_IDS.includes(pageId), hidden, `${pageId} ${hidden ? 'has no' : 'has a'} rail row of its own`);
    assert.equal(navigation.EVENT_RAIL_PAGE_IDS.includes(pageId), !hidden);
    assert.equal(navigation.consolePageHref(pageId, 'e 1'), `/console/events/e%201/${route}`);
    assert.deepEqual(navigation.resolveConsolePage(`/console/events/e%201/${route}`), { pageId, eventId: 'e 1' });
    assert.deepEqual(navigation.resolveConsolePage(`/console/events/e%201/${route}/?x=1#h`), { pageId, eventId: 'e 1' }, 'query, hash and a trailing slash are ignored');
    assert.equal(navigation.consolePageDescription(pageId), navigation.CONSOLE_PAGES[parent].description, 'one description per menu parent');
  }
  assert.deepEqual(navigation.resolveConsolePage('/console/events/e/settings/fields'), { pageId: 'form', eventId: 'e' }, 'the old route lights 참가자 양식 설정 while it redirects');
  assert.equal(navigation.resolveConsolePage('/console/events/e/participants/registration/extra'), null, 'no arbitrary descendants');
  assert.equal(navigation.resolveConsolePage('/console/events/e/form/extra'), null);
});

test('tabs: 신청 양식 | 참가 접수 are links of one switch on every state; the roster has no switch any more', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  assert.match(sw, /items=\{\[\{ pageId: "form", label: "신청 양식" \}, \{ pageId: "participantRegistration", label: "참가 접수" \}\]\}/);
  // v1.2: the 행사 페이지 editing index (EventPageSwitch) and the 명단 | 참가 접수 switch (ParticipantsViewSwitch) are gone; every page is a menu row.
  assert.doesNotMatch(sw, /EventPageSwitch|ParticipantsViewSwitch|aria-label="편집할 페이지"/u);
  const list = read('events/[id]/participants/ParticipantList.tsx');
  assert.doesNotMatch(list, /ParticipantsViewSwitch/u, 'the roster draws no tab row');
  assert.equal((registration.match(/titleSwitch=\{tabs\}/g) || []).length, 3, 'the intake screen draws the tabs while loading, failed and ready');
  assert.match(registration, /const tabs = <FormViewSwitch eventId=\{eventId\} current="participantRegistration" \/>;/);
  assert.equal((fields.match(/titleSwitch=\{<FormViewSwitch eventId=\{eventId\} current="form" \/>\}/g) || []).length, 3, 'the form screen draws the same tabs while loading and failed as well');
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
  const outcome = fs.readFileSync(path.join(__dirname, '..', 'apps/web/lib/command-outcome.ts'), 'utf8');
  assert.match(outcome, /SETTINGS_RECEIPT_COMMANDS: ReadonlySet<string> = new Set\(\[\s*"event\.update", "event\.basics\.save", "event\.features", "form\.publish", "form\.close", "event\.stage", "contact\.save",\s*"field\.save", "field\.move", "field\.delete",\s*\]\)/);
  assert.match(writes, /INTAKE_RECEIPT_COMMANDS: ReadonlySet<string> = SETTINGS_RECEIPT_COMMANDS/, 'this screen waits on the one set');
  assert.match(settings, /const SETTINGS_COMMANDS = SETTINGS_RECEIPT_COMMANDS/, 'so does 행사 설정');
  assert.match(fields, /const COMMANDS = SETTINGS_RECEIPT_COMMANDS/, 'and the form screen: no divergence');
  assert.match(writes, /commandIds\.current\.set\(attempt\.fingerprint, attempt\.commandId\)/);
  assert.match(outcome, /\[408, 425, 429\]\.includes\(status\) \|\| status >= 500 \|\| body === null/);
  for (const [name, source] of [['registration', writes], ['form', fields], ['settings', settings]]) assert.match(source, /classifyRejection\(/, `${name} reads rejections with the shared rules`);
  assert.match(writes, /confirmsSettingsCommand\(attempt\.command, attempt\.eventId, attempt\.payload, data\)/, 'a response is proof only when it matches the request');
  assert.match(outcome, /status === 409 && data\?\.code === "EVENT_BASICS_CHANGED"/);
  assert.match(outcome, /FORM_CONFLICT_FIELDS: readonly string\[\] = \["expectedFormVersion", "expectedConsentVersion", "expectedConsentText"\]/);
  assert.match(writes, /\/command-receipts\//, '서버 처리 확인 reads the receipt by the same command id');
  assert.match(writes, /접수 정책 저장은 기록됐습니다\. 저장 내용을 확인하려면 같은 요청을 다시 시도하세요/, 'a recorded policy save is proven by replaying the request');
  assert.match(writes, /abandonOperatorAttempt\(attempt\.commandId\)/);
  assert.match(registration, /서버 처리 확인/); assert.match(registration, /같은 요청 다시 시도/); assert.match(registration, /확인 전 그만두기/);
  assert.match(registration, /다른 화면에서 행사 정보가 바뀌어 최신 내용을 다시 불러왔습니다/, 'EVENT_BASICS_CHANGED is explained and the latest values are re-read');
  assert.match(writes, /setRefreshing\(true\);\s*\/?\/?[^\n]*\n?\s*void latest\.current\.reload\(\)/, 'writes stay locked while the latest is read again after a conflict');
});

test('open intake publishes the draft with it: reviewed versions, the labels from the shared table, the 함께 공개 sentence', () => {
  assert.match(registration, /const sync = formSyncState\(\{ fields: ready\.fields, publishedFields: ready\.publishedFields, formVersion: ready\.formVersion, publishedVersion: ready\.publishedVersion \}\);/, 'the verdict is the function the form screen uses');
  assert.match(registration, /\{ expectedFormVersion: ready\.formVersion, expectedConsentVersion: ready\.consentVersion, expectedConsentText: ready\.consentText \}/);
  assert.match(registration, /게시본\(버전 \$\{ready\.publishedVersion\}\)과 다른 변경 \$\{sync\.changes\}건 · 열면 함께 공개됩니다/);
  assert.match(registration, /formPublishSuccessMessage\(ready\)/);
  assert.match(registration, /양식 게시됨 · 접수 대기 \(행사 단계를 운영 준비로 바꾸면 열립니다\)/);
  assert.match(fields, /formPublishLabel\(\{ stage: state\.stage, registrationOpen: state\.registrationOpen, hasChanges: pendingChange \}\)/, 'the form screen uses the label table');
  assert.doesNotMatch(fields, /state\.stage === "DRAFT" \|\| state\.registrationOpen \? \(state\.publishedVersion/, 'the old two-way label is gone');
});

test('close flow and links: closing intake happens on the new screen, and nothing points at the removed settings section', () => {
  const flow = read('events/[id]/reports/EventCloseFlow.tsx');
  assert.match(flow, /participants\/registration\?closeStep=intake/);
  assert.match(flow, /participants\/registration`\)\}>참가 접수에서 닫기/);
  const overview = read('events/[id]/EventOverview.tsx');
  assert.match(overview, /`\$\{base\}\/participants\/registration`/);
  const closeLib = read('console-event-close.ts');
  assert.match(closeLib, /link\('\/participants\/registration\?closeStep=intake', '참가 접수 닫기'\)/);
  for (const [name, source] of [['EventCloseFlow', flow], ['EventOverview', overview], ['console-event-close', closeLib], ['console-navigation', read('console-navigation.ts')]]) {
    assert.doesNotMatch(source, /settings-intake/, `${name} no longer targets #settings-intake`);
  }
  assert.match(settings, /router\.replace\(`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/participants\/registration\$\{window\.location\.search\}`\)/, 'an old #settings-intake link follows the moved section');
});

test('contact is gated by its own settings permission, not by the intake permission (a settings-only operator can save it)', () => {
  assert.match(registration, /const contactLocked = writes\.locked \|\| archived \|\| !canContact;/);
  assert.match(registration, /if \(contactLocked \|\| !contactDirty\) return;/);
  assert.match(registration, /<ProductButton type="button" variant="primary" disabled=\{contactLocked \|\| !contactDirty\}/);
  assert.doesNotMatch(registration.slice(registration.indexOf('function saveContact()'), registration.indexOf('function publishForm()')), /intakeLocked/);
  assert.match(registration, /참가자 문의처 저장은 행사 정보 변경 권한이 필요합니다\. 접수 열기·닫기 권한과는 별개이며/, 'its own reason');
});

test('policy re-read is a per-field merge with an explicit choice for a real clash, and writes stay locked', () => {
  assert.match(registration, /mergePolicyDraft\(policyOf\(previous\.basics\), live\.policy, policyOf\(basics\)\)/);
  assert.match(registration, /다른 화면에서 \$\{merge\.changedElsewhere\.map\(\(field\) => POLICY_FIELD_LABEL\[field\]\)\.join\("·"\)\}\$\{iGaParticle\(POLICY_FIELD_LABEL\[merge\.changedElsewhere\[merge\.changedElsewhere\.length - 1\]\]\)\} 바뀌어 최신 값을 반영했습니다/, 'the notice names the changed fields');
  assert.match(registration, /내 입력으로 계속/); assert.match(registration, /최신 사용/);
  assert.match(registration, /const policyLocked = writes\.locked \|\| archived \|\| !canPolicy \|\| Boolean\(policyConflict\);/, 'no save while a clash is unresolved');
  assert.match(registration, /const savedCapacity = Number\(ready\.basics\.capacity\) \|\| 0;/, '자리 남음 reads the saved capacity');
  assert.match(registration, /아직 게시된 신청 양식이 없습니다/, 'version 0 is not shown as a published form');
});

test('opening asks first (it publishes the draft with the open), and a leftover confirmation never sends against a newer state', () => {
  assert.match(registration, /function publishForm\(\) \{\s*if \(intakeLocked \|\| !intakeOpenable\) return;\s*setPublishAsk\(true\);\s*\}/);
  assert.match(registration, /function confirmPublish\(\) \{\s*setPublishAsk\(false\);\s*if \(intakeLocked \|\| !intakeOpenable\) return;/, 'the confirm re-checks that the intake is still closed');
  assert.match(registration, /\{publishAsk && intakeOpenable \? <ConsoleConfirm/, 'the confirmation is drawn only while the open is possible');
  assert.match(registration, /setPublishAsk\(false\);\s*setState\(\{\s*kind: "ready"/, 'every successful read closes a leftover confirmation');
  assert.match(registration, /onConfirm=\{confirmPublish\}/);
});

test('form screen: the consent baseline is the last confirmed one, the title row keeps its height while loading and failing', () => {
  assert.match(fields, /const \[consentBase, setConsentBase\] = useState<\{ text: string; version: number \} \| null>\(null\);/);
  assert.match(fields, /const base = consentDirty && consentBase \? consentBase : \{ text: state\.sheet\.consentText, version: state\.sheet\.consentVersion \};/);
  assert.match(fields, /expectedConsentVersion: base\.version, expectedConsentText: base\.text/);
  assert.match(fields, /setConsentBase\(\(current\) => current \?\? \{ text: state\.sheet\.consentText, version: state\.sheet\.consentVersion \}\)/, 'the baseline is taken when the draft starts and kept across re-reads');
  assert.match(fields, /내 입력으로 계속/); assert.match(fields, /최신 안내 사용/);
  assert.equal((fields.match(/titleAddon=\{<span role="status"><StatusPill tone="neutral" dot>/g) || []).length, 2, 'loading and failed carry the same-height pill');
  assert.match(fields, /최신 동의 안내를 불러오지 못했습니다/, 'no stale text is presented as the latest');
});

test('policy clash survives unrelated reloads, the notice waits for a dismissal, and a version-only change still asks before publishing', () => {
  assert.match(registration, /carryPolicyConflicts\(policyConflictRef\.current\?\.fields \?\? \[\], merge\.merged, policyOf\(basics\), merge\.conflicts\)/);
  assert.match(registration, /if \(merge\.changedElsewhere\.length\) setPolicyNotice\(/, 'a quiet reload does not wipe the notice');
  assert.match(registration, /action=\{\{ label: "확인", onClick: \(\) => setPolicyNotice\(null\) \}\}/);
  assert.match(registration, /sync\.state === "changed" \? \(sync\.changes \?[^]*?"게시본과 다른 변경이 있을 수 있습니다 · 열면 함께 공개됩니다"\)/, 'a version-only change still says it publishes with the open');
});

// W11 (2026-12-02): 참가 접수 = 어떻게 받는지, 행사 페이지 › 신청 양식 = 무엇을 묻는지 + 양식 게시는 거기서만.
test('W11: 참가 접수 has no publish button, only a summary link to 신청 양식 and 「접수 열기」 for a closed intake', () => {
  assert.doesNotMatch(registration, /publish\.label|formPublishLabel/, 'no 양식 게시 / 변경 게시 / 양식 다시 게시 label on this screen');
  assert.match(registration, /<ProductLink variant="ghost" className=\{styles\.formLink\} href=\{`\$\{base\}\/form`\}>\{formSummary\}<\/ProductLink>/);
  // 요약 링크의 글자는 윗줄 문장과 왼쪽 선이 같다(고스트 링크 좌우 안쪽 여백 제거).
  assert.match(css, /\.formLink \{[^}]*padding-inline: 0/);
  assert.match(registration, /const formSummary = formSummaryLink\(sync, ready\.fields\.length\);/, 'the count of the draft fields and the verdict come from the shared function');
  assert.match(registration, /const intakeOpenable = canOpenIntake\(ready\);/);
  assert.match(registration, /\{intakeOpenable \? <ProductButton[^]*?onClick=\{publishForm\}>\{writes\.busy \? "처리 중입니다" : "접수 열기"\}<\/ProductButton> : null\}/);
  assert.match(registration, /confirmLabel="접수 열기"/);
  assert.match(registration, /const changeLine = !intakeOpenable \|\| archived \? null/, 'the 「열면 함께 공개됩니다」 sentence stays only where the open is');
  assert.doesNotMatch(registration, /게시하면 함께 공개됩니다|"게시하면"/, 'nothing here publishes except the open');
  assert.match(registration, /writes\.run\("form\.publish"/, 'opening still sends form.publish, with the reviewed versions');
  assert.match(registration, /form\.close/, 'closing is unchanged');
});

test('W11: the form screen shows one read-only intake line from the same labels as 참가 접수, and keeps ENDED and a rebuild of an unreadable published copy', () => {
  const label = fs.readFileSync(path.join(__dirname, '..', 'apps/web/lib/form-publish-label.ts'), 'utf8');
  assert.match(fields, /\{intakeStatusLabel\(state\)\} · \{intakePolicyLine\(state\)\}\{" "\}/);
  assert.match(fields, /participants\/registration`\}>접수 설정 ›<\/ProductLink>/);
  assert.match(registration, /intakeStatusLabel\(ready\)/, 'the same status word on both screens');
  assert.doesNotMatch(fields, /접수 정책 확인/, 'the old bottom hint is replaced by the line');
  assert.match(fields, /state\.stage === "ENDED" \? <p className=\{styles\.help\} role="note">\{publishInfo\.reason\}<\/p>/, 'ENDED keeps its sentence without a change too');
  assert.match(label, /ENDED_PUBLISH_REASON = "종료된 행사에서는 양식을 게시할 수 없습니다\./);
});

test('W11: intake status and policy words are one pure source', () => {
  const lib = require('../apps/web/lib/form-publish-label.ts');
  assert.equal(lib.intakeStatusLabel({ stage: 'LIVE', registrationOpen: true }), '접수 중');
  assert.equal(lib.intakeStatusLabel({ stage: 'READY', registrationOpen: false }), '접수 닫힘');
  assert.equal(lib.intakeStatusLabel({ stage: 'DRAFT', registrationOpen: true }), '접수 대기');
  assert.equal(lib.intakeStatusLabel({ stage: 'ENDED', registrationOpen: true }), '접수 닫힘');
  assert.equal(lib.intakePolicyLine({ approvalRequired: false, capacity: '200' }), '자동 확정 · 정원 200명');
  assert.equal(lib.intakePolicyLine({ approvalRequired: true, capacity: '0' }), '운영자 승인 · 정원 제한 없음');
});

test('W11: the menu finder still finds 참가 접수 by its old name', () => {
  const nav = fs.readFileSync(path.join(APP, 'console-navigation.ts'), 'utf8');
  assert.match(nav, /participantRegistration: "참가 접수 신청 및 접수 /);
  assert.equal(navigation.CONSOLE_PAGES.participantRegistration.label, '참가 접수');
});

test('U1 (2026-12-07): 신청 링크 줄은 링크 복사만 primary, 같은 비중 대안은 secondary, 긴 주소는 한 줄 말줄임', () => {
  assert.match(registration, /variant="primary" className=\{styles\.copyButton\} onClick=\{\(\) => void copyLink\(\)\}>\{copyState === "done" \? "복사됨" : "링크 복사"\}/u);
  assert.match(registration, /variant="secondary" onClick=\{\(\) => setDrawer\("qr"\)\}>QR 보기/u);
  assert.match(registration, /<ProductLink variant="secondary" href=\{registerPath\}/u);
  assert.match(registration, /variant="secondary" onClick=\{\(\) => setDrawer\("policy"\)\}>설정 변경/u);
  assert.match(registration, /variant="secondary" onClick=\{\(\) => setDrawer\("contact"\)\}>/u);
  assert.match(registration, /<p className=\{styles\.linkText\} title=\{registerUrl\}>\{registerUrl\}<\/p>/u);
  assert.match(css, /\.linkText \{[^}]*text-overflow: ellipsis;[^}]*white-space: nowrap/u);
  assert.match(css, /\.qr \.linkText \{[^}]*white-space: normal/u);
});
