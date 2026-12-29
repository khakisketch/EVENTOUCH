'use strict';

// Engagement unification contract (console programs/draws/photos/reports +
// attendee page builder): every menu screen renders inside the shared
// ConsolePage frame with one registry title and one compact event context,
// primary body actions live in toolbars or editing-area action rows, and
// page feedback uses ConsoleFeedback. Dialogs use the shared ConsoleDialog
// shell; bespoke focus traps, key listeners and scroll locks are gone.
// Unsaved work is reported through useConsoleDraftGuard, and archived events
// lock writes while reads and exports stay available. Domain commands,
// permissions, copy and record semantics are unchanged (pinned by the older
// slice/engagement/employee contracts, not re-pinned here).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

const PROGRAMS = 'app/console/events/[id]/programs/ProgramsWorkspace.tsx';
const DRAWS = 'app/console/events/[id]/draws/DrawsWorkspace.tsx';
const REPORTS = 'app/console/events/[id]/reports/ReportsWorkspace.tsx';
const THEME = 'app/console/events/[id]/page/ThemeWorkspace.tsx';

test('unified-frame: primary actions live in toolbars or editing areas, feedback is shared', () => {
  const programs = read(PROGRAMS);
  assert.match(programs, /headerActions=\{/, 'programs create/refresh ride the page header actions');
  assert.match(programs, />\s*이벤트 만들기\s*</, "programs keeps the standard create action");
  const theme = read(THEME);
  assert.match(theme, /<ConsoleFeedback kind="error">\{failure\.message\}<\/ConsoleFeedback>/, 'theme surfaces failures in the frame');
  assert.match(theme, /<ConsoleFeedback kind="success">\{notice\}<\/ConsoleFeedback>/, 'theme surfaces notices in the frame');
});

test('unified-frame: domain sections keep their identities, duplicate menu titles are gone', () => {
  const draws = read(DRAWS);
  for (const key of ['vote', 'roulette', 'lucky']) {
    assert.match(draws, new RegExp(`\`draws-\\$\\{kind\\}\``), `draws retains the ${key} anchor`);
  }
  assert.match(draws, /`draw-program-\$\{program\.id\}`/, 'every draw program keeps its anchor');
  const reports = read(REPORTS);
  assert.match(reports, /className=\{styles\.slideDesk\} id="report-detail"/, 'reports retains report-detail');
  const programs = read(PROGRAMS);
  assert.doesNotMatch(programs, /headingId="program-module-list"/, 'programs drops the menu-duplicate body title');
  assert.match(programs, /className=\{styles\.moduleList\}/, 'programs keeps the module collection body');
  const theme = read(THEME);
  for (const heading of ['레이아웃', '배경']) {
    assert.match(theme, new RegExp(`<h2 id="studio-[a-z]+" className=\\{studio\\.sectionTitle\\}>${heading}`), `theme names the ${heading} group`);
  }
  for (const legend of ['배너', '제목과 문구', '소개와 공개 범위']) {
    assert.match(theme, new RegExp(`<legend className="sr-only">${legend}</legend>`), `theme retains the ${legend} panel group`);
  }
});

test('unified-frame: reports navigate through the shared nav, selected report stays addressable', () => {
  const reports = read(REPORTS);
  assert.match(reports, /reportFragment\(id\)/, 'a selected report still gets its own fragment');
});

test('unified-frame: dialogs use the shared shell with dismissal gates, not bespoke chrome', () => {
  for (const file of [PROGRAMS]) {
    const source = read(file);
    assert.match(source, /<ConsoleDialog/, `${file} mounts the shared dialog`);
    assert.match(source, /canClose=\{/, `${file} gates dismissal with a sync predicate`);
    assert.match(source, /initialFocusRef=\{/, `${file} keeps input focus without bespoke listeners`);
    assert.doesNotMatch(source, /document\.body\.style\.overflow/, `${file} owns no scroll lock`);
    assert.doesNotMatch(source, /addEventListener\("keydown"/, `${file} owns no key listener`);
  }
  // Reopened 2026-12-23 (owner: 가운데 팝업): a new report is made in the shared dialog, an existing one keeps its
  // docked settings; both close through one gate and bespoke chrome stays out either way.
  {
    const source = read(REPORTS);
    assert.match(source, /<StepDialog stepKey="make" question="결과 보고서를 만들까요\?"/, 'a new report is asked in the shared step popup');
    assert.match(source, /if \(mayCancel\(\)\) onClose\(\);/, 'dropping edits still goes through one gate');
    assert.match(source, /useConsoleDraftGuard\(!pristine/, 'the inline editor still guards unsaved work');
    assert.doesNotMatch(source, /document\.body\.style\.overflow/, 'the inline editor owns no scroll lock');
    assert.doesNotMatch(source, /addEventListener\("keydown"/, 'the inline editor owns no key listener');
  }
  const programs = read(PROGRAMS);
  assert.match(programs, /titleId="program-dialog-title"/, 'program dialog keeps its accessible title');
  assert.match(programs, /id="program-title"/, 'program dialog keeps input ids');
  assert.match(programs, /<ConsoleFormActions>/, 'program dialog closes the editing unit uniformly');
  const reports = read(REPORTS);
  assert.match(reports, /id="report-dialog-error" role="alert"/, 'report dialog keeps field error wiring');
  assert.match(reports, /<ConsoleFormActions>/, 'report detail and dialog close uniformly');
});

test('unified-frame: preview landing keeps one h1 per page', () => {
  // The title lives in HomeHero (shared by the landing and the event guide).
  const landing = read('app/event/[slug]/home/AttendeeHomeLanding.tsx');
  const hero = read('app/event/[slug]/home/HomeHero.tsx');
  assert.match(hero, /const Title = preview \? "h3" : "h1";/, 'heading level follows preview semantics');
  assert.match(hero, /<Title className=\{nameHidden \? styles\.visuallyHidden : L\.title\}>/, 'same title class and visual styles in both modes');
  assert.match(landing, /<HomeHero\b[^>]*preview=\{preview\}/u, 'the landing passes its preview mode to the banner');
  assert.doesNotMatch(landing + hero, /<h1[\s>]/, 'no literal h1 remains in the shared landing');
  assert.doesNotMatch(landing + hero, /<section[^>]*aria-hidden/, 'preview section stays exposed to assistive technology');
  assert.doesNotMatch(landing + hero, /<Title[^>]*aria-hidden/, 'preview title stays exposed to assistive technology');
});

test('unified-frame: unsaved work is reported to the cross-route guard before early returns', () => {
  const programs = read(PROGRAMS);
  assert.match(programs, /dialogDirty/, 'programs watch the create/edit draft');
  assert.match(programs, /answerDirty/, 'programs watch per-question answer drafts');
  assert.match(programs, /pendingRetry = pendingCommandsRef\.current\.size > 0/, 'programs watch retained idempotent keys');
  assert.match(programs, /delete next\[payload\.id\]/, 'saved answers release their draft entries');
  const draws = read(DRAWS);
  assert.match(draws, /drawsDirty/, 'draws watch every editing draft');
  assert.match(draws, /normalizedPrizes/, 'draws compare server-trimmed prize labels');
  assert.match(draws, /pendingCommands\.current\.size > 0/, 'draws watch retained idempotent keys');
  const reports = read(REPORTS);
  assert.match(reports, /!pristine/, 'reports watch the create/edit dialog against its baseline');
  const theme = read(THEME);
  assert.match(theme, /pendingSaveRef\.current !== null/, 'theme watches a pending save intent');
  assert.match(theme, /pendingPublishRef\.current !== null/, 'theme watches a pending publish intent');
});

test('unified-frame: archived events lock writes while reads and exports stay available', () => {
  const theme = read(THEME);
  assert.match(theme, /archived: text\(event\.stage\)\.toUpperCase\(\) === "ARCHIVED"/, 'theme derives the lock from the server stage');
  assert.match(theme, /보관한 행사라 볼 수만 있습니다/, 'theme explains the lock inline');
  // Reads and exports keep working: downloads, JSON snapshots, print, views.
  assert.match(read(PROGRAMS) + read('app/console/events/[id]/programs/PhotoGrid.tsx'), /attendee-photos\.zip/, 'program photo export stays available');
  assert.match(read(REPORTS), /exportJson\(detail\)/, 'report JSON export stays available');
  assert.match(read(REPORTS), /openSlides\(detail, true\)/, 'report PDF output stays available');
  assert.match(read(REPORTS), /내용 보기/, 'frozen record reading stays available');
});

test('unified-frame: theme binds one payload to one command id and never replays stale edits', () => {
  const theme = read(THEME);
  assert.match(theme, /stableStringify/, 'payloads fingerprint deterministically');
  assert.match(theme, /type PendingIntent = \{ commandId: string; fingerprint: string; uncertain: boolean \}/, 'intents bind id, payload and uncertainty');
  assert.match(theme, /pendingSaveRef = useRef<PendingIntent \| null>/, 'save intents persist across retries');
  assert.match(theme, /pendingPublishRef = useRef<PendingIntent \| null>/, 'publish intents persist across retries');
  assert.match(theme, /pending\.fingerprint === fingerprint \? pending\.commandId : randomCommandId\(\)/, 'unchanged retries reuse the id, edits mint a new one');
  assert.match(theme, /submittedForm = state\.form/, 'save captures the submitted design');
  assert.match(theme, /submittedPageFields = state\.pageFields/, 'save captures the submitted fields');
  assert.match(theme, /formSettled/, 'success adopts server values only where local input is settled');
  assert.match(theme, /fieldsSettled/, 'success preserves newer local fields against the advanced baseline');
  assert.match(theme, /attempt\.uncertain \|\| isUncertainStatus\(response\.status\)/, 'a later rejection cannot discard an earlier uncertain request');
  assert.match(theme, /status >= 500 \|\| \[408, 425, 429\]\.includes\(status\)/, 'timeouts and temporary limits remain uncertain');
  assert.match(theme, /confirmsAttendeePageCommand\("attendee\.page\.save", payload, body\)/, 'the saved draft is checked against its original payload');
  assert.match(theme, /expectedDraftVersion: state\.draftVersion/, 'save still guards on the draft version');
  assert.match(theme, /payload = \{ expectedDraftVersion: state\.draftVersion, expectedDestinations: \{ slug: state\.slug, public: isPublicEventStage\(state\.eventStage\) \} \}/, 'publish binds both the draft version and reviewed destination');
  assert.match(theme, /body\?\.code === "PAGE_PUBLICATION_CONTEXT_CHANGED"/, 'a proven destination conflict requires a fresh review');
  assert.match(theme, /attempt\.uncertain && !reviewedConflict/, 'only a proven locked guard can resolve a previously uncertain publish');
  assert.match(theme, /publishedPageFields,/, 'publish refreshes the published field baseline from the receipt');
});

test('unified-frame: ambiguous draw responses keep their receipts for safe retry', () => {
  const draws = read(DRAWS);
  assert.match(draws, /pending\.uncertain \|\| response\.status >= 500 \|\| \[408, 425, 429\]\.includes\(response\.status\)/, '408, 5xx and a prior uncertain response keep the bound id');
  assert.match(draws, /if \(!ambiguous\) pendingCommands\.current\.delete\(attempt\)/, 'only a definitive response can discard the id');
  assert.match(draws, /drawIntent\(program, count, toStage\)/, 'repeated runs bind winner-count intent');
});

test('unified-frame: draws jumps its four long sections through the shared nav', () => {
  const draws = read(DRAWS);
  assert.doesNotMatch(draws, /<ConsoleSectionNav/, 'draws left the jump nav for a stage picker');
  for (const key of ['"vote"', '"roulette"', '"lucky"']) {
    assert.ok(draws.includes(`key: ${key}`), `${key} stays selectable in the picker`);
  }
  assert.match(draws, /key: `program:\$\{item\.id\}`/, 'every stage draw is selectable');
});

test('unified-frame: theme publish state is the hub chip beside the title; save and publish live in the header', () => {
  const theme = read(THEME);
  // Reopened 2026-12-01 (option A): no version-summary pill and no badges slot; the one chip is the hub's.
  assert.match(theme, /titleAddon=\{<StatusPill tone=\{designState\.tone\} dot data-design-state="">/, 'the one state chip rides the shared titleAddon slot');
  assert.equal((theme.match(/<StatusPill/g) || []).length, 1, 'no second state display');
  assert.doesNotMatch(theme, /styles\.statePill/, 'the bespoke state pill is gone');
  assert.doesNotMatch(theme, /<ConsoleSectionNav/, 'the studio left the section nav for settings rows');
  assert.match(theme, /id="theme-edit"/, 'editing anchor wraps the controls column');
  assert.match(theme, /id="theme-save"/, 'status anchor keeps the reviewed-publish dialog and the live announcement');
  assert.doesNotMatch(theme, /<ConsoleFormActions>/, 'save/publish moved to the page header actions');
  assert.match(theme, /onClick=\{\(\) => void saveDraft\(\)\}/, 'save selector and handler unchanged');
  assert.match(theme, /setPublishPending\(true\)/, 'publish asks before it runs');
  assert.match(theme, /<StepDialog stepKey="publish" question="이대로 게시할까요\?"/, 'publish asks in the shared step popup and lists what changes');
  assert.match(theme, /primary=\{\{ label: "게시하기", disabled: !canPublish, onPress: \(\) => void confirmPublishDraft\(\) \}\}/, 'confirmation keeps the guarded publish handler');
  assert.match(theme, /초안 저장/, 'save label unchanged');
  assert.doesNotMatch(theme, /styles\.actionRow/, 'bespoke top action row is gone');
  assert.doesNotMatch(theme, /styles\.actions[^A-Z]/, 'bespoke top action chrome is gone');
  const css = read('app/console/events/[id]/page/page.module.css');
  assert.doesNotMatch(css, /\.actionRow/, 'dead action-row chrome removed');
  assert.doesNotMatch(css, /\.actions[\s,{]/, 'dead action chrome removed');
  assert.doesNotMatch(css, /\.statePill/, 'pill styles moved to the shared StatusPill');
});

test('unified-frame: theme keeps only locally changed leaves on newer drafts', () => {
  const theme = read(THEME);
  assert.match(theme, /HOME_STYLE_LABELS/, 'design leaves share one label source');
  assert.match(theme, /PAGE_FIELD_LABELS/, 'page leaves share one label source');
  assert.match(theme, /mergedHomeStyle/, 'latest draft carries only changed design leaves');
  assert.match(theme, /mergedPageFields/, 'latest draft carries only changed page leaves');
  assert.match(theme, /유지할 내 변경/, 'confirm names the kept leaves');
  assert.match(theme, /둘 다 바꾼 항목/, 'confirm and notice name same-leaf conflicts');
  assert.match(theme, /홈 디자인 미리보기/, 'preview names only what it shows');
  assert.match(theme, /const drawn = showingPublished\s*\? \{ design: state\.publishedDesign, fields: state\.publishedPageFields, image: publishedImageUrl \}\s*: \{ design: state\.form, fields: state\.pageFields, image: imageUrl \};/, 'preview draws either the published page or the draft, never a mix');
});

test('unified-frame: programs pre-block writes for switched-off types', () => {
  const programs = read(PROGRAMS);
  assert.match(programs, /isTypeEnabled/, 'type gate mirrors the server 409');
  assert.match(programs, /!props\.featureOn/, 'card writes disable with the type off');
  assert.match(programs, /typeEnabled=\{isTypeEnabled\(draft\.type\)\}/, 'dialog tracks the selected type');
  assert.match(programs, /disabled=\{busy \|\| locked \|\| !typeEnabled\}/, 'dialog submit affordance locks with the type off');
});

test('unified-frame: draws stay clean on pristine views and explain run readiness', () => {
  const draws = read(DRAWS);
  assert.match(draws, /prize\.label\.trim\(\) !== "" \|\| prize\.quantity/, 'default empty prize rows are not edits');
  assert.match(draws, /className=\{styles\.picker\}/, 'the stage picker exists');
  assert.ok(
    draws.indexOf('className={styles.runRow}') < draws.indexOf('{programDialog}'),
    'run affordances precede the create/edit dialog'
  );
  assert.match(draws, /titleId="draws-program-dialog-title"/, 'program settings open in a dialog');
  assert.match(draws, /runCountValid/, 'count validity derives once from the server range');
  assert.match(draws, /실행 전제: \{runBlockers\.join\(" · "\)\}/u, 'one line states every missing precondition');
  assert.match(draws, /!program\.published \? "결과 공개 필요"/u, 'unpublished programs name the missing precondition');
  assert.match(draws, /실행 인원 1~/, 'out-of-range counts name the valid range inline');
});

test('unified-frame: frozen reports render their own snapshot, never live data', () => {
  const reports = read(REPORTS);
  assert.match(reports, /capturedLabel/, 'snapshot stamps render compactly');
  assert.match(reports, /집계 기준/, 'captured time reads as the basis, apart from share stamps');
  assert.match(reports, /reportDeck\(/, 'the deck is built from the frozen report snapshot');
  // 2026-12-21 owner: 보고서 전체 자유 편집 — the figures are written into default elements by the layout module.
  const slideView = fs.readFileSync(path.join(__dirname, '../apps/web/lib/report-slide-layout.cjs'), 'utf8');
  assert.match(slideView, /dataSlideFigures\(snapshot\)/, 'frozen counts come from the saved snapshot; a missing value reads "-", never an invented zero');
  assert.match(read('app/console/events/[id]/reports/use-slide-images.ts'), /\/files\/\$\{encodeURIComponent\(/, 'frozen photos reuse the existing file route');
});

test('unified-frame: dialogs keep dirty and unresolved dismissal gates', () => {
  const programs = read(PROGRAMS);
  assert.match(programs, /dialogUnresolvedRef = useRef\(false\)/);
  assert.match(programs, /if \(sendingRef\.current \|\| dialogBusy\) return false;/);
  assert.match(programs, /이미 저장되었을 수 있습니다\. 결과를 확인하지 않고 닫을까요\?/);
  assert.match(programs, /pendingCommandsRef\.current\.get\(JSON\.stringify\(\[eventId, "module\.save", payload\]\)\)/, 'the original save key remains addressable');
  assert.match(programs, /moduleSaveRetryRef\.current = pending/);
  assert.match(programs, /dialogUnresolvedRef\.current = true/);
  assert.match(programs, /confirmsModuleSave\(payload, data\)/);
  assert.match(programs, /if \(!dialogDirty\) return true;/);
  const reports = read(REPORTS);
  assert.match(reports, /submitGateRef: \{ current: boolean \}/);
  assert.match(reports, /unresolvedRef: \{ current: boolean \}/);
  assert.match(reports, /if \(submitGateRef\.current \|\| busy\) return false;/);
  assert.match(reports, /이미 저장되었을 수 있습니다\. 결과를 확인하지 않고 닫을까요\?/);
  assert.match(reports, /submitGateRef=\{sendingRef\}/);
  assert.match(reports, /unresolvedRef=\{dialogUnresolvedRef\}/);
  assert.match(reports, /\{!pristine \? <ProductButton[^\n]*if \(mayCancel\(\)\) onClose\(\);/, 'there is nothing to cancel while nothing changed');
});

test('unified-frame: the PDF view renders only the chosen saved report', () => {
  const reports = read(REPORTS);
  assert.doesNotMatch(reports, /cloneNode\(true\)|eventouch-report-print|report-printing|printReport/);
  assert.match(reports, /onClick=\{\(\) => openSlides\(detail, true\)\}/);
  assert.match(reports, /window\.open\(url, "_blank", "noopener"\)/);
  const view = read('app/console/events/[id]/reports/[reportId]/slides/SlidesView.tsx');
  assert.match(view, /window\.print\(\)/);
});

test('unified-frame: engagement writes keep their command contracts', () => {
  const programs = read(PROGRAMS);
  for (const command of ['module.save', 'module.status', 'module.reveal', 'question.manage', 'photo.moderate', 'post.moderate', 'draw.run', 'draw.publish']) {
    assert.match(programs, new RegExp(command.replace('.', '\\.')), `programs keep ${command}`);
  }
  assert.match(programs, /answerBaselines\[question\.id\] \?\? questionBaseline\(question\)/, 'Q&A uses the original draft baseline');
  assert.match(programs, /payload: \{ id: question\.id, answer, approved, expectedText: baseline\.text, expectedQuestion: baseline \}/, 'Q&A freezes the reviewed question, answer and publication state');
  assert.match(programs, /postCommand\("question\.manage", payload, Boolean\(held\)\)/, 'Q&A recovery reuses the frozen request');
  const draws = read(DRAWS);
  for (const command of ['team.save', 'draw.program.save', 'draw.program.run', 'vote.config.save', 'roulette.config.save', 'lucky.preassign', 'reward.assign']) {
    assert.match(draws, new RegExp(command.replace('.', '\\.')), `draws keep ${command}`);
  }
  const reports = read(REPORTS);
  for (const command of ['report.create', 'report.update', 'report.publish', 'report.successor']) {
    assert.match(reports, new RegExp(command.replace('.', '\\.')), `reports keep ${command}`);
  }
  const theme = read(THEME);
  assert.match(theme, /attendee\.page\.save/, 'theme keeps the guarded save');
  assert.match(theme, /attendee\.page\.publish/, 'theme keeps the guarded publish');
});

test('engagement-growth: program cards aggregate results without new APIs or identities', () => {
  const programs = read(PROGRAMS);
  assert.match(programs, /<details ref=\{detailsRef\} open=\{props\.selected\} className=\{styles\.moduleDetails\}>/, 'only the selected program opens its detail');
  assert.match(programs, /<section className=\{styles\.resultSection\} aria-label="결과">/, 'results show inline in the expanded row, with no second fold');
  assert.doesNotMatch(programs, /resultDisclosure/, 'the nested 결과 보기 fold stays gone');
  assert.match(programs, /response\.answer === option/, 'poll/quiz tallies derive from loaded answers');
  assert.match(programs, /averageLabel\(ratings\)/, 'survey averages reuse the reports snapshot math');
  assert.match(programs, /미답변/, 'qa splits answered/unanswered counts');
  assert.match(programs, /승인 \{props\.photos\.filter/, 'photo disclosure counts approved/pending');
  assert.match(programs, /승인 \{props\.posts\.filter/, 'board disclosure counts approved/pending');
  assert.match(programs, /moduleResponses/, 'disclosure feeds from already-loaded workspace responses');
  assert.doesNotMatch(programs, /participantId/, 'no per-person identity leaks into the disclosure');
  assert.match(programs, /editLockReason\(module, props\.responses, props\.questions\)/, 'edit lock rules stay untouched');
});

test('engagement-growth: attendee preview switches between draft and published read-only', () => {
  const theme = read(THEME);
  assert.match(theme, /previewSource/, 'preview source state exists');
  // The common head (V3.3 U7) carries the labelled segmented groups 「수정한 화면 | 지금 참가자 화면」 and 「첫 방문 | 등록 후」.
  assert.match(theme, /<PreviewHead/, 'the design tab uses the common preview head');
  const head = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/console-ui/PreviewHead.tsx'), 'utf8');
  assert.match(head, /미리보기 기준/, 'switch is a labelled segmented group');
  assert.match(head, /수정한 화면/, 'draft view stays available');
  assert.match(head, /지금 참가자 화면/, 'published view is offered');
  assert.match(head, /\{canCompare \? \(/, 'the switch is offered only while the two screens differ (W56)');
  assert.match(head, /첫 방문/);
  assert.match(head, /등록 후/);
  assert.doesNotMatch(theme, /티켓 있음|티켓 없음/, 'the ticket select is replaced by 첫 방문 | 등록 후');
  assert.match(theme, /state\.publishedDesign\.homeStyle/, 'published view feeds the real landing from publishedDesign');
  assert.match(theme, /state\.publishedPageFields/, 'published view reads publishedPageFields without touching editor fields');
  assert.match(theme, /const canCompare = Boolean\(state\.publishedAt\) &&/, 'nothing published yet means nothing to compare');
  assert.match(theme, /id="home-preview-heading"/, 'preview heading anchor stays');
  assert.match(theme, /390×700/, 'existing viewport sizes stay');
  assert.match(theme, /\n\s+preview\n/, 'landing stays in preview mode with menus disabled');
  assert.match(theme, /onClick=\{\(\) => void saveDraft\(\)\}/, 'save semantics stay');
  assert.match(theme, /onPress: \(\) => void confirmPublishDraft\(\)/, 'publish semantics stay');
  assert.match(theme, /expectedDraftVersion/, 'conflict semantics stay');
});

test('engagement-growth: long program and photo lists page incrementally', () => {
  const programs = read(PROGRAMS);
  assert.match(programs, /MODULE_PAGE_SIZE = 12/, 'programs reveal the first 12');
  assert.match(programs, /slice\(0, moduleLimit\)/, 'programs window the rendered list');
  // The remainder must count what the list actually shows (the list can be
  // filtered), so the button never promises rows that are not there.
  assert.match(programs, /더 보기 \(\{visibleModules\.length - moduleLimit\}\)/, 'programs grow with a remainder count');
  assert.match(programs, /첫 프로그램을 만들어 보세요/, "programs empty state stays (template tiles inline)");
  assert.doesNotMatch(programs, /virtual/, 'no virtualization library in programs');
});

test('engagement-growth: quiz results grade free-text answers against the stored answer', () => {
  const programs = read(PROGRAMS);
  // Poll branch is untouched: option tallies over loaded answers.
  assert.match(programs, /module\.type === "poll" \?/, 'poll keeps its own branch');
  assert.match(programs, /response\.answer === option/, 'poll tallies derive from loaded answers');
  // Quiz creation sends only the correct `answer` and the server accepts any
  // non-empty free-text response, so quizzes must not reuse the poll option
  // tally (which rendered 선택지가 없습니다).
  assert.match(programs, /module\.type === "quiz" \?/, 'quiz keeps its own branch');
  assert.match(programs, /quizGradeSummary\(module, /, 'quiz grades against the stored correct answer');
  assert.match(programs, /quizAnswerGroups\(/, 'quiz aggregates identical text answers with counts');
  assert.match(programs, /정답 \$\{/, 'correct count renders as 정답 N');
  assert.match(programs, /오답 \$\{/, 'wrong count renders as 오답 M');
  assert.match(programs, /미채점 \$\{/, 'ungraded count renders as 미채점 K');
  assert.match(programs, /무응답/, 'blank quiz answers collapse to one 무응답 bucket');
  assert.match(programs, /moduleResponses\.map\(\(response\) => response\.answer\)/, 'quiz feeds from already-loaded responses only');
  assert.doesNotMatch(programs, /participantId/, 'no per-person identity leaks into the disclosure');
});

test('engagement-growth: creating a program reveals and focuses the new card', () => {
  const programs = read(PROGRAMS);
  assert.match(programs, /wasCreate = !draft\.id/, 'reveal applies to creates, not edits');
  assert.match(programs, /setModuleLimit\(Number\.MAX_SAFE_INTEGER\)/, 'create reveals the full list past the 12-row window');
  assert.match(programs, /receipt = await postCommand\("module\.save"/, 'create reads the new id from the save receipt');
  assert.match(programs, /createdFocusRef\.current =/, 'create parks a focus request for the new module');
  assert.match(programs, /__latest__/, 'a receipt without an id still lands on the appended last module');
  assert.match(programs, /titleId=\{`module-title-\$\{module\.id\}`\}/, 'card headings carry a stable focus target');
  assert.match(read('app/console/events/[id]/programs/ProgramDetailParts.tsx'), /<h3 className=\{styles\.title\} id=\{props\.titleId\}/, 'module headings sit under the group h2 without skipping a level; focus target stays');
  assert.match(programs, /scrollIntoView\(\{ block: "nearest" \}\)/, 'create scrolls the new card into view');
  assert.match(programs, /ordered\.slice\(0, moduleLimit\)/, 'rows read in running order (진행 중, 준비 중, 종료), stable inside each group, then windowed');
  assert.match(programs, /onEdit=\{\(\) => openEdit\(module\)\}/, 'edit behavior stays wired per card');
});

test('engagement-growth: reveal buttons move focus to the first newly revealed record', () => {
  const programs = read(PROGRAMS);
  assert.match(programs, /revealMoreModules/, 'programs reveal through a named handler');
  assert.match(programs, /programRevealRef\.current = moduleLimit/, 'programs park the first newly revealed index before growing');
  assert.match(programs, /limit \+ MODULE_PAGE_SIZE/, 'programs keep the 12-row reveal count');
  assert.match(programs, /document\.getElementById\(`module-title-\$\{target\.id\}`\)/, 'programs focus the first newly revealed card heading');
});

test('unified-frame: the pages that run as one workspace keep the frame, the loading and failed states, the draft guard and the archive lock', () => {
  const frameIds = { [PROGRAMS]: '\\{listPageId\\}', [DRAWS]: '\\{stagePageId\\}', [REPORTS]: '"reports"', [THEME]: '"attendeePage"' };
  for (const [file, id] of Object.entries(frameIds)) {
    const source = read(file);
    assert.match(source, new RegExp(`<ConsolePage pageId=${id}`), `${file} uses the shared frame`);
    assert.doesNotMatch(source, /<ConsolePageHeader\b/, `${file} does not render a bespoke header`);
    assert.match(source, /kind="loading"/, `${file} keeps the shared loading state`);
    assert.match(source, /kind="failed"/, `${file} keeps the shared failed state`);
    assert.match(source, /<ConsoleFeedback kind=/, `${file} reports through shared feedback`);
    assert.match(source, /useConsoleDraftGuard\(/, `${file} wires the guard`);
    assert.match(source, /archived: text\(event\.stage\)\.toUpperCase\(\) === "ARCHIVED"/, `${file} derives the lock from the server stage`);
  }
  for (const file of [PROGRAMS, DRAWS, REPORTS]) {
    assert.match(read(file), /writeLocked/, `${file} gates write affordances`);
    assert.match(read(file), /읽기 전용입니다|볼 수만 있습니다/, `${file} explains the lock inline`);
  }
});
