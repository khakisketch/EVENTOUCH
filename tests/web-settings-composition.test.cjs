'use strict';

// Reopened 2026-11-19: the stage row is a connected stepper (done = green check, current = ink
// circle, next = outline) and the feature tiles carry a switch. Layout, drawer and behaviour below
// are unchanged.
// Reopened 2026-11-20 (디자인 시스템 적용): the page gains a left table of contents (SettingsToc,
// 변경됨 pill per section), the two panels stack as full-width hairline section cards (heading="rule"),
// each save row is a sticky bar (ConsoleFormActions sticky), the dirty tag is a StatusPill, and the stage dot is ink.
// Everything else below (event card, drawer, anchors, behaviour) is unchanged.
// Reopened 2026-12-01 (owner: 한 번 정하는 것만, 구조 시안 B · V1): the page is one column with no contents list
// (SettingsToc is gone): 기본 정보 card, 신청 접수, 사용 기능 (a grouped checklist with one plain line per feature),
// and the 행사 단계 block folded into one quiet line after them (the 운영 현황 stage and intake pills lead here).
// The 참가자 화면 disclosure is gone (it has its own rail item). Save, publish, transition and conflict behaviour is unchanged.
// Approved 행사 설정 composition (2026-11-15, option A5): one workbench page
// (event card with identity plus stage on top, intake and features panels
// below, basics editing in a right-edge drawer). Behavior (per-section save,
// publish review, close confirm, stage transition, conflicts, recovery,
// permission gates, address-code confirm on published events) is pinned by the
// settings contract tests; this file locks the composition.

const { test } = require('node:test');
const { WORK_TABS } = require('./helpers/work-tabs.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'apps/web/app/console/events/[id]/settings');
const read = (name) => fs.readFileSync(path.join(DIR, name), 'utf8');
const workspace = read('SettingsWorkspace.tsx');
const css = read('settings.module.css');

test('one workbench page: event card on top, two panels below, no tabs', () => {
  assert.doesNotMatch(workspace, /role="tablist"/u);
  assert.doesNotMatch(workspace, /role="tabpanel"/u);
  // Event card: calendar, name, meta, saved policies, edit button, stage.
  assert.match(workspace, /className=\{styles\.eventCard\}/u);
  assert.match(workspace, /className=\{styles\.cal\}/u);
  assert.match(workspace, /<h2 id="settings-basics" className=\{styles\.eventTitle\}>\{state\.basics\.name\}<\/h2>/u);
  assert.match(workspace, /\{state\.eventMeta\}/u);
  assert.match(workspace, /savedPolicyFlags\(\)/u);
  assert.match(workspace, /onClick=\{\(\) => setBasicsOpen\(true\)\}/u);
  assert.match(workspace, /id="panel-settings-stage"/u);
  // V3.3 (2026-12-02): the 참가 접수 section moved to 참가자 › 참가 접수, so the page is the card plus the features panel and the folded stage line.
  assert.doesNotMatch(workspace, /id="panel-settings-intake"/u);
  assert.match(workspace, /id="panel-settings-features"/u);
  // Basics editing lives in a drawer; the card mirrors its dirty state.
  assert.match(workspace, /<ConsoleDialog[\s\S]{0,300}title="기본 정보"[\s\S]{0,300}presentation="drawer"/u);
  assert.match(workspace, /titleId="settings-basics-dialog"/u);
  // A hash deep link scrolls to its section; basics opens the drawer.
  assert.match(workspace, /sectionFromHash\(window\.location\.hash\)/u);
  assert.match(workspace, /if \(section === "basics"\) \{ setBasicsOpen\(true\); return; \}/u);
});

test('the screen edits no price and no display format', () => {
  assert.doesNotMatch(workspace, /id="set-price"/u);
  assert.doesNotMatch(workspace, /id="set-format"/u);
  assert.doesNotMatch(workspace, /EVENT_FORMAT_CHOICES/u);
  assert.doesNotMatch(workspace, /참가비 \(원\)/u);
  // Stored values still travel verbatim in saves and baselines (the shared payload builder, apps/web/lib/event-basics-payload.ts).
  const payload = fs.readFileSync(path.join(__dirname, '..', 'apps/web/lib/event-basics-payload.ts'), 'utf8');
  assert.match(payload, /price: Number\(basics\.price\) \|\| 0/u);
  assert.match(payload, /format: basics\.format/u);
});

test('published address-code changes confirm with before/after', () => {
  assert.match(workspace, /currentStage !== "DRAFT" && basics\.slug !== state\.basics\.slug/u, 'draft stage saves directly');
  assert.match(workspace, /setSlugConfirm\(true\)/u);
  assert.match(workspace, /주소 코드를 바꿀까요\?/u);
  assert.match(workspace, /이전 주소\(\{state\.basics\.slug\}\)/u);
  assert.match(workspace, /새 주소\(\{basics\.slug \|\| "미입력"\}\)/u);
  assert.match(workspace, /confirmLabel="주소 바꾸고 저장"/u);
});

test('the intake status band and the policy live on 참가자 › 참가 접수; the settings card keeps a read-only line and one link', () => {
  const registration = fs.readFileSync(path.join(DIR, '..', 'participants', 'registration', 'RegistrationWorkspace.tsx'), 'utf8');
  const registrationCss = fs.readFileSync(path.join(DIR, '..', 'participants', 'registration', 'registration.module.css'), 'utf8');
  assert.match(registration, /className=\{`\$\{styles\.band\} \$\{ready\.registrationOpen \? styles\.bandOpen : styles\.bandClosed\}`\}/u);
  // The honest publicity lines stay verbatim.
  // W36: READY·LIVE의 「접수 중/닫힘」은 제목(intakeStatusLabel)이 말하고, 아랫줄은 게시 버전만 남긴다.
  assert.match(registration, /\? <>게시된 양식 버전 \{ready\.publishedVersion\}<\/>/);
  assert.match(registration, /id="registration-band-title"[^>]*>\{intakeStatusLabel\(ready\)\}/);
  assert.match(registration, /\(설정\) · 게시된 양식 버전 \{ready\.publishedVersion\}/u);
  assert.match(registration, /양식 게시됨 · 접수 대기 \(행사 단계를 운영 준비로 바꾸면 열립니다\)/u);
  assert.match(registration, /writes\.run\("form\.close"/u);
  assert.match(registrationCss, /\.band \{/u);
  // 확정 방식 is two native radios (role radio), capacity 0 = 제한 없음, 재입장 and 연락처 인증 stay.
  assert.equal((registration.match(/type="radio" name="registration-approval"/g) || []).length, 2);
  assert.match(registration, /정원 \(0 = 제한 없음\)/u);
  assert.match(registration, /정책 변경은 기존 신청 상태를 바꾸지 않습니다/u);
  assert.doesNotMatch(registration, /type="date"|deadline/iu, 'there is no 접수 마감 input: the server has no such field');
  // Settings: no intake input, the saved policy as read-only text and one link.
  assert.doesNotMatch(workspace, /set-capacity|참가 신청 전 연락처 인증 필요|신청 후 운영자 승인 필요|재입장 허용<\/label>/u);
  assert.match(workspace, /savedPolicyFlags\(\)/u);
  assert.equal((workspace.match(/href=\{`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/participants\/registration`\}>참가 접수</g) || []).length, 1, 'one link to 참가 접수');
});

test('reopened 2026-11-19: stage is a stepper (and, since 2026-12-01, the features are a checklist)', () => {
  assert.match(workspace, /data-done=\{isDone \? "true" : undefined\}/u);
  assert.match(css, /\.stageStep\[data-done="true"\]::before\s*\{[^}]*var\(--success\)/su, 'finished steps are green with a check');
  assert.match(css, /\.stageStepCurrent::before\s*\{[^}]*background:\s*var\(--ink\)/su, 'the current step is ink, orange stays for actions');
  // 사용 기능 V1: the real checkbox is visible in a ledger row; the label covers the row so any tap toggles it.
  assert.match(css, /\.featureRow input\s*\{[^}]*width:\s*20px/su, 'the real checkbox stays in the row for keyboard and screen readers');
  assert.match(css, /\.featureName::after\s*\{[^}]*inset:\s*0/su, 'the label covers the whole row');
  assert.doesNotMatch(css, /\.featureGrid/u, 'the 11 tiles are gone');
});

test('features are an always-visible grouped checklist with revert beside save', () => {
  assert.match(workspace, /<fieldset className=\{styles\.featureGroups\}/u);
  // Every feature row names what turning it on adds, in one plain line, and the checkbox points at that line.
  assert.match(workspace, /const FEATURES: Array<\{ id: string; label: string; hint: string \}>/u);
  assert.equal((workspace.match(/\{ id: "[a-z]+", label: "[^"]+", hint: "[^"]+" \}/gu) || []).length, 11, 'all eleven features keep their switch and gain a line');
  assert.match(workspace, /aria-describedby=\{`feature-\$\{feature\.id\}-hint`\}/u);
  for (const group of ['참여 프로그램', '안내·기록', '경품']) assert.ok(workspace.includes(`label: "${group}"`), `${group} group`);
  // The features save is the quieter secondary, and orange only while an unsaved 운영 기능 change exists (L3a, B6).
  assert.match(workspace, /variant=\{featuresDirty \? "primary" : "secondary"\}[^>]*\n[^>]*disabled=\{settingsLocked \|\| Boolean\(featuresConflict\)/u);
  assert.match(workspace, /\{busy \? "저장 중입니다" : "운영 기능 저장"\}/u);
  assert.equal((workspace.match(/className="button button-primary"/gu) || []).length, 1, 'the drawer save is the only orange here (양식 게시 moved with the intake)');
  assert.match(workspace, /legend id="settings-features-legend"/u);
  assert.match(workspace, /onClick=\{\(\) => \{ setFeatures\(state\.features\); setFeaturesStatus\(null\); \}\}/u, 'revert restores the server selection');
  assert.match(workspace, /되돌리기/u);
  assert.match(workspace, /저장 안 된 변경/u);
  assert.match(css, /\.featureRow \{/u);
  assert.match(css, /\.featureRow\[data-on="true"\]/u, 'the checked row reads selected');
  assert.match(css, /:has\(input:focus-visible\)/u, 'keyboard focus stays visible');
});

test('section and dialog chrome reuse tokens with 44px targets', () => {
  for (const cls of ['eventCard', 'workPanels', 'cardStage', 'sectionFlash', 'stageName', 'stageDot']) {
    assert.match(css, new RegExp(`\\.${cls} \\{`, 'u'), `${cls} style exists`);
  }
  assert.match(css, /\.eventTop \{/u);
  assert.match(css, /\.cardEdit \{/u);
  assert.match(css, /min-height: 44px/u);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}/u);
  assert.doesNotMatch(css, /rgb\(/u);
  // The dark calendar block keeps full-white small text: dimmed paper on
  // ink fails contrast (caught by the preparation audit, 2026-11-15).
  const cal = css.slice(css.indexOf('.cal {'), css.indexOf('.eventName {'));
  assert.doesNotMatch(cal, /opacity/u);
});

// Reopened 2026-11-20 (디자인 시스템 적용), Reopened 2026-12-01 (no contents list, stage folded)
test('Reopened 2026-12-01: one column without a contents list, hairline section cards and a sticky save bar', () => {
  assert.ok(!fs.existsSync(path.join(DIR, 'SettingsToc.tsx')), 'the contents list is gone');
  assert.ok(!fs.existsSync(path.join(DIR, 'settings-toc.module.css')));
  assert.doesNotMatch(workspace, /SettingsToc|설정 목차/u);
  assert.match(workspace, /title="운영 기능" heading="rule" surface="panel"/u);
  // Reopened 2026-11-20 (shared gaps): the sticky save row is ConsoleFormActions' own `sticky` option, not a local .saveBar.
  assert.equal((workspace.match(/<ConsoleFormActions sticky>/g) || []).length, 1, 'the features keep their save row in view');
  assert.doesNotMatch(css, /\.saveBar/u, 'no local save bar');
  assert.doesNotMatch(css, /grid-template-columns: 188px/u, 'no contents column');
  assert.match(css, /\.workPanels \{[^}]*grid-template-columns: minmax\(0, 1fr\)/su, 'panels stack in one column');
  assert.match(workspace, /<StatusPill tone="wait" size="sm" dot>저장 안 됨<\/StatusPill>/u);
  assert.match(css, /\.stageDot \{[^}]*background: var\(--ink\)/su, 'the stage dot is ink, not a second orange');
  assert.doesNotMatch(css, /:global\(\[data-variant/u, 'no Astryx variant overrides');
});

test('Reopened 2026-12-01: the stage block is one folded line after the features, opened by #settings-stage or closeStep', () => {
  // The transition itself (command, two-step confirm, receipts, recovery) did not move: the 운영 현황 stage pill menu
  // links here, and the close flow already looks for details[data-settings-collapse="stage"].
  const fold = workspace.indexOf('<details className={styles.stageFold} data-work-fold="" data-settings-collapse="stage" ref={stageFoldRef}>');
  assert.ok(fold > workspace.indexOf('id="panel-settings-features"'), 'the fold follows the features panel');
  assert.ok(workspace.indexOf('id="panel-settings-stage"') > fold && workspace.indexOf('id="panel-settings-stage"') < workspace.indexOf('개요로 돌아가기'), 'the stage panel is inside the fold');
  assert.match(workspace, /<span className=\{styles\.foldTitle\}>행사 단계<\/span>/u);
  assert.match(workspace, /stageFold\.open = hash === `#\$\{SECTION_ANCHORS\.stage\}` \|\| hash === `#\$\{SETTINGS_TAB_IDS\.stage\}` \|\| closeStep === "end" \|\| closeStep === "archive";/u);
  assert.match(workspace, /\}, \[eventId, state\.kind\]\);/u, 'the fold is decided once, a stage change never folds the result line away');
  assert.match(workspace, /submitStageTransition/u);
  assert.match(workspace, /<StageTransitionConfirmation/u);
  assert.match(css, /\.stageFold \{[^}]*border: 1px solid var\(--line\)/su);
  assert.doesNotMatch(workspace, /settings-page|pageDisclosure|참가자 화면으로 이동/u, 'the 참가자 화면 disclosure is gone');
});

test('a finished event leads with the report and folds the feature settings', () => {
  // 2026-12-01: at ENDED the page was 3311px on a 390px phone and had no report action
  // on the first screen. The wrap-up comes first; the two work panels fold behind one
  // summary. Other stages render exactly as before (the fold stays open, no summary).
  assert.match(workspace, /const ended = currentStage === "ENDED";/u, 'one stage predicate');
  assert.match(workspace, /data-work-fold=""/u, 'the work panels sit in one disclosure');
  // 접힘은 DOM이 소유한다. React는 화면에 들어올 때 초기값만 쓴다(렌더마다 open을 계산하면
  // React가 값이 바뀔 때만 DOM에 쓰므로 상태가 어긋나고, 접수를 닫는 순간 자동으로 접힌다).
  assert.match(workspace, /const workFoldRef = useRef<HTMLDetailsElement \| null>\(null\);/u);
  assert.match(workspace, /ref=\{workFoldRef\}/u, 'the disclosure is uncontrolled');
  assert.doesNotMatch(workspace, /open=\{!ended/u, 'no per-render open value');
  assert.doesNotMatch(workspace, /onToggle=/u, 'no state to keep in sync with the DOM');
  assert.match(workspace, /fold\.open = state\.stage\.toUpperCase\(\) !== "ENDED";/u, 'a finished event starts folded (closing intake is on 참가 접수 now)');
  assert.match(workspace, /\}, \[eventId, state\.kind, state\.kind === "ready" \? state\.stage : null\]\);/u, 'the initial value is written on entry, not on every data refresh');
  assert.match(workspace, /ended\s*\n\s*\? <summary className=\{styles\.workFoldSummary\}>운영 기능 설정<\/summary>/u, 'only a finished event shows the summary');
  assert.match(workspace, /: <summary hidden \/>\}/u, 'other stages get a hidden summary so no browser default marker appears');
  assert.match(workspace, /className=\{styles\.wrapUp\}[^>]*aria-labelledby="settings-wrapup"/u);
  assert.match(workspace, /href=\{`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/reports`\}>결과 보고서 만들기/u, 'the wrap-up links to the report');
  // A deep link or the table of contents must open the fold first, or the scroll lands on nothing.
  assert.match(workspace, /const fold = element\?\.closest\("details\[data-work-fold\]"\) as HTMLDetailsElement \| null;/u);
  assert.match(workspace, /if \(fold && !fold\.open\) fold\.open = true;/u);
  // 해시는 '준비됨'으로 넘어간 순간과 hashchange에서만 적용한다(state 전체 의존이면 저장마다 다시 연다).
  assert.match(workspace, /\}, \[state\.kind, eventId, scrollToSection\]\);/u, 'the hash effect does not re-run on every data refresh');
  // 그 훅들은 조기 return보다 위에 있어야 한다(로딩·실패 렌더와 훅 순서가 같아야 함).
  const hookAt = workspace.indexOf("fold.open = state.stage.toUpperCase() !== \"ENDED\"");
  const earlyReturnAt = workspace.indexOf('if (state.kind === "loading" || (state.kind === "ready" && loadedSettingsEventRef.current !== eventId))');
  assert.ok(hookAt > 0 && earlyReturnAt > hookAt, 'the fold effect is declared before the component returns early');
  assert.match(css, /\.wrapUp \{[^}]*border-radius: var\(--r-card\)/su);
  assert.match(css, /\.workFoldSummary \{[^}]*min-height: 44px/su, 'the summary is touch-sized');
  assert.match(css, /\.workFoldSummary:focus-visible \{[^}]*outline: 3px solid var\(--focus\)/su);
});

test('행사 설정 tabs (V3.3 V35): three panels, the old anchors and closeStep open their tab, loading and failure draw the tabs', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/settings/SettingsWorkspace.tsx'), 'utf8');
  // One tab strip, drawn on all four ConsolePage renders (loading, failed, preparing, ready) so the tabs keep one place.
  assert.equal((src.match(/titleSwitch=\{settingsTabs\}/gu) || []).length, 4);
  assert.match(WORK_TABS, /basics: \{ id: "settings-tab-basics", label: "기본 정보" \}[\s\S]*features: \{ id: "settings-tab-features", label: "운영 기능" \}[\s\S]*stage: \{ id: "settings-tab-stage", label: "진행 단계" \}/u, 'the three tabs, in order, in the shared definition');
  assert.match(src, /SETTINGS_WORK_TABS\.tabs\.map\(\(tab\) => \(\{\s*\.\.\.tab,\s*mark: \(tab\.id === SETTINGS_TAB_IDS\.basics \? basicsDirty : tab\.id === SETTINGS_TAB_IDS\.features \? featuresDirty : false\) \? "저장 안 됨" : undefined,/u, 'the workspace draws them from it, with the unsaved marks');
  // Three mounted panels (a hidden panel keeps its drafts and pending requests), each registered by its sr-only heading.
  for (const key of ['basics', 'features', 'stage']) {
    assert.match(src, new RegExp(`data-settings-panel="${key}" data-workspace-section=\\{SETTINGS_TAB_IDS\\.${key}\\}`, 'u'), `${key} panel`);
    assert.match(src, new RegExp(`<h2 id=\\{SETTINGS_TAB_IDS\\.${key}\\} className="sr-only">`, 'u'), `${key} panel heading`);
  }
  // Hash rules: every route to a section (hash, failure, closeStep, drawer opener) opens its tab first.
  assert.match(src, /const scrollToSection = useCallback\(\(section: SettingsAnchorId\) => \{\s*openSettingsTab\(section\);/u);
  assert.match(src, /useLayoutEffect\(\(\) => \{ if \(basicsOpen\) openSettingsTab\("basics"\); \}, \[basicsOpen\]\);/u);
  assert.match(src, /if \(stageFold\.open\) openSettingsTab\("stage"\);/u, '#settings-stage and the end/archive close steps land on the stage tab');
  assert.match(src, /closeStep === "end" \|\| closeStep === "archive"/u, 'closeStep=programs lands on 운영 기능 and never requests the stage tab');
  assert.doesNotMatch(src, /\.has\("closeStep"\)/u);
  assert.match(src, /openSettingsTab\(section\);\s*pendingHeadingFocusRef\.current = section;/u, 'the close-flow 다음 link opens its tab before the heading takes focus');
  // Stage confirmation, guards and the close-flow step keep their one implementation inside the stage panel.
  const stagePanel = src.indexOf('data-settings-panel="stage"');
  assert.ok(stagePanel > 0 && src.indexOf('<StageTransitionConfirmation', stagePanel) > stagePanel && src.indexOf('개요로 돌아가기') > src.indexOf('<StageTransitionConfirmation'));
  // The tab strip never reads the old anchors as tab ids.
  assert.match(WORK_TABS, /settings-tab-basics/u);
  assert.match(src, /basics: SETTINGS_TABS\.basics\.id,/u, 'the workspace takes its tab ids from the shared definition');
  assert.match(css, /\.tabPanel\[hidden\] \{ display: none; \}/u);
});

// W5 (2026-12-02, V3.3 최종 검수): the summary and the 「참가 접수」 link are two centred items of one wrapping row (a top-aligned
// 16px text against the 44px link sat about 10px apart), with no 「·」 before the link, so a wrapped line never ends or starts on one.
test('W5: the policy summary and its link are centred items of one wrapping row', () => {
  assert.match(css, /\.eventFlags \{ display: flex; flex-wrap: wrap; align-items: center; column-gap: var\(--s1\); \}/u);
  assert.match(workspace, /<p className=\{styles\.eventFlags\}>\s*<span>\s*정원 [\s\S]*?<\/span>\s*<ProductLink variant="ghost" href=\{`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/participants\/registration`\}>참가 접수<\/ProductLink>/u);
});
