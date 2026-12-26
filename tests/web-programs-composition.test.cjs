'use strict';

// Reopened 2026-11-20 (디자인 시스템 적용): the filter row is the shared CountTabs, the row pill is the shared StatusPill,
// rows are hairline-divided, the review drawer uses CountTabs and ConsoleAvatar, empty results use ConsoleEmptyState and
// the stylesheet is tokens only (no px font sizes, hex or raw radii).
// Reopened 2026-11-20 (참여 이벤트): the programs screen is the home of every participation event. One list holds the
// modules (투표·퀴즈·Q&A·설문·참여 사진·게시판 and 간단 추첨) and the stage draws, 순위 투표, 룰렛 and 럭키번호 that used to
// live only on 추첨·투표. Each row carries a 4-segment life cycle (준비·진행·결과·경품) and a status pill; the four
// status cards became count tabs; the amber review queue is a slim row; 프로그램 만들기 opens a template chooser; an
// opened event shows a 5-step header. Reopened 2026-11-19: a four-card status strip (진행 중·준비 중·종료·받은 응답, big counts) tops the
// list, the review doorway is an amber card, group titles carry counts and the status tabs are a segmented
// control. The ledger itself and the single orange action are unchanged.
// Approved programs composition (2026-11-14): a flat ledger grouped by run
// state with type tiles, one amber doorway to a modal review drawer, and the
// merged answer card. Change it only on a new owner decision.

const { test } = require('node:test');
const { WORK_TABS } = require('./helpers/work-tabs.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'apps/web/app/console/events/[id]/programs');
const read = (name) => fs.readFileSync(path.join(DIR, name), 'utf8');
const workspace = read('ProgramsWorkspace.tsx');
const drawer = read('ReviewDrawer.tsx');
const icons = read('ProgramIcons.tsx');
const css = read('programs.module.css');
const dialog = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/ConsoleDialog.tsx'), 'utf8');

test('W66: ordered program selection and one current execution action', () => {
  assert.match(workspace, /\{ key: "OPEN", label: "진행 중" \},\s*\{ key: "DRAFT", label: "준비 중" \},\s*\{ key: "CLOSED", label: "마감" \}/u, 'rows group as 진행 중 / 준비 중 / 마감');
  assert.match(workspace, /<ProgramTypeIcon type=\{module\.type\} state=\{state\} \/>/u, 'each row opens with its type tile and state dot');
  assert.match(workspace, /className=\{styles\.moduleSummary\}/u);
  assert.match(workspace, /hidden=\{!props\.selected\}/u);
  // 2026-12-21 owner: 라이브 이벤트 화면을 codex 시안대로 - the row markup moved to ProgramListRow (icon tile, 유형, 참여 상태 chip, 응답, way in); the workspace passes the pressed state.
  assert.match(workspace, /<ProgramListRow key=\{item\.key\} item=\{item\} selected=\{selectedId === item\.key\}/u);
  assert.match(read('ProgramListRow.tsx'), /aria-pressed=\{selected\}/u);
  assert.match(workspace, /프로그램 만들기/u);
  assert.doesNotMatch(workspace, /styles\.typeBadge|styles\.status\b|statusOpen|statusDraft|workspacePurpose/u, 'type and state pills and the purpose paragraph stay gone');
  assert.match(workspace, /variant=\{rowAction\.to === "OPEN" && module\.status === "DRAFT" \? "primary" : "secondary"\}/u);
  // Reopened 2026-11-24 (H5): 종료 is the row-end action of a running event, so it is found without expanding the row.
  assert.match(workspace, /module\.status === "OPEN" \? \{ label: "프로그램 종료", to: "CLOSED" as const \}/u);
  assert.doesNotMatch(workspace, /onClick=\{\(\) => props\.onRequestStatus\("CLOSED"\)\}>종료</u, 'one 종료 button per row');
  assert.match(css, /\.moduleCard \+ \.moduleCard\s*\{[^}]*border-top:\s*1px solid var\(--line\)/su, 'Reopened 2026-11-20: C1 rows are divided by a hairline');
});

test('reopened 2026-11-29: 종료 is a quiet confirmed action and 운영 준비 says attendees can already join', () => {
  assert.match(workspace, /onClick=\{\(\) => props\.onRequestStatus\(rowAction\.to\)\}/u);
  assert.match(css, /\.rowActionQuiet\s*\{[^}]*border-color:\s*transparent/su);
  assert.match(workspace, /tone=\{props\.statusPending\.status === "CLOSED" \? "danger" : "default"\}/u, 'closing confirms on the safe choice');
  // Attendees may submit from 운영 준비 (server ATTENDEE_CONTENT_STAGES), so the 진행 중 pill stays and a note explains it.
  const engagement = fs.readFileSync(path.join(__dirname, '..', 'server/commands/engagement.js'), 'utf8');
  assert.match(engagement, /ATTENDEE_CONTENT_STAGES = new Set\(\['READY', 'LIVE', 'ENDED'\]\)/u);
  assert.match(workspace, /state\.stage === "READY" \? "행사 시작 전이지만, 진행 중인 프로그램에는 참가 확정자가 지금도 참여할 수 있습니다\."/u);
  assert.match(workspace, /state\.stage === "DRAFT" \? "행사가 기획 단계라 참가자는 아직 참여할 수 없습니다\./u);
});

test('reopened 2026-11-20: count tabs replace the status cards, the review queue is a slim amber row', () => {
  assert.match(workspace, /<CountTabs\s+ariaLabel="진행 상태별 보기"/u, 'the shared count tabs top the list');
  assert.ok(!fs.existsSync(path.join(DIR, 'StatusTabs.tsx')), 'the local StatusTabs is replaced by console-ui CountTabs');
  assert.doesNotMatch(workspace, /styles\.statStrip|styles\.statCard|콘텐츠 현황/u, 'the four big status cards are gone');
  assert.doesNotMatch(css, /\.statStrip|\.statCard/u);
  const countTabs = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/CountTabs.tsx'), 'utf8');
  // Reopened 2026-11-20 (shared gaps): the pressed state is `aria-pressed` in the (default) filter mode.
  assert.match(countTabs, /: \{ "aria-pressed": selected \}/u);
  assert.match(countTabs, /item\.count/u, 'every tab carries its count badge');
  assert.match(workspace, /styles\.studioChoices/u);
  assert.match(css, /\.reviewLine\s*\{[^}]*min-height:\s*48px/su, 'the review doorway is a slim row, not a card');
  assert.match(css, /\.reviewLine\s*\{[^}]*background:\s*var\(--warning-soft\)/su);
  assert.match(workspace, /검토할 것 \$\{reviewTotal \+ ungradedQuiz\}/u);
});

test('reopened 2026-11-20: one list for modules and draw events, each row a life cycle and a status pill', () => {
  const lifecycle = read('EventLifecycle.tsx');
  const drawRow = read('DrawEventRow.tsx');
  assert.match(workspace, /import \{ (?:drawEventProgramKind, )?drawEventsSnapshot, eventPill, lifecycleSegments, lifecycleSteps/u, 'rows derive their life cycle from lib/participation-events');
  // 2026-12-25: the event's features go along, so a 럭키번호 row is not listed for an event that gives none out.
  assert.match(workspace, /drawEvents: drawEventsSnapshot\(workspace, event\.features\)/u, 'draw items come from the same bootstrap read, no new request');
  assert.match(workspace, /<LifecycleMeter segments=\{lifecycleSegments\(facts\)\} \/>/u, 'a module row shows the 4-segment meter');
  assert.match(workspace, /<StatusPill tone=\{eventPillTone\(pill\.tone\)\}/u, 'the row pill is the shared StatusPill');
  assert.match(workspace, /<DrawEventRow/u, 'stage draws, 순위 투표, 룰렛 and 럭키번호 are rows of the same list');
  assert.match(drawRow, /<LifecycleMeter/u);
  assert.match(drawRow, /<EventStepper/u, 'an opened draw item shows the same 5-step header');
  assert.match(drawRow, /무대에서 \$\{RUN_LABEL\[event\.kind\]\}/u, 'running stays on the draws stage, one primary click from the opened row');
  assert.match(drawRow, /event\.status === "CLOSED"\) return \{ label: "무대에서 결과 보기", primary: false \}/u, 'a finished item reads as a result view (secondary), winners stay one click away');
  assert.match(drawRow, /!runnable\) return \{ label: "무대에서 보기", primary: false \}/u, 'no draw.run or feature off: never an orange promise the stage cannot keep');
  assert.match(drawRow, /label: "무대에서 준비·시작", primary: true/u, 'a draw in preparation: set up and start on the stage');
  assert.match(drawRow, /configured \? \{ label: "무대에서 번호 확인", primary: false \} : \{ label: "무대에서 번호 배정", primary: true \}/u, 'lucky numbers never promise a run the stage card does not have');
  assert.match(workspace, /canRunDraws: canRunDraws && text\(event\.stage\)\.toUpperCase\(\) !== "ARCHIVED"/u, 'an archived event never gets the orange run button');
  assert.match(drawRow, /stageButton\(event, canRun && featureOn\)/u);
  assert.match(drawRow, /variant=\{button\.primary \? "primary" : "secondary"\} href=\{stageHref\}/u);
  assert.equal(drawRow.split('href={stageHref}').length - 1, 1, 'one stage link per row');
  assert.match(workspace, /canRun=\{state\.canRunDraws\}/u);
  assert.match(workspace, /canWriteEvent\(\{ role, userId: myId, memberships, eventId \}, "draw\.run"\)/u, 'the row button follows the server draw.run gate');
  assert.match(drawRow, /\/draws\$\{event\.hash\}/u, 'the stage keeps its #draw-program-<id> / #draws-vote hash handoff');
  assert.match(lifecycle, /aria-label="프로그램 진행 단계"/u);
  assert.match(lifecycle, /aria-label="프로그램 5단계"/u);
  assert.match(lifecycle, /aria-current=\{step\.state === "current" \? "step" : undefined\}/u, 'the current step is announced');
  assert.match(lifecycle, /rewardsHref/u, 'the reward step links to 경품 지급');
  assert.match(workspace, /<EventStepper steps=\{lifecycleSteps\(facts\)\}/u, 'an opened module shows the 5-step header above its existing editors and results');
  assert.match(css, /\.lifeMeter li\[data-state="na"\] i/u, 'a type with no reward path is drawn as not applicable, never an empty reward step');
  assert.match(lifecycle, /review: "wait"/u, '검토 N is the amber (wait) pill');
  assert.match(lifecycle, /live: "ok"/u, '진행 중 is the green pill');
});

test('reopened 2026-11-20: 프로그램 만들기 is a template chooser over the existing create flows', () => {
  const chooser = read('TemplateChooser.tsx');
  assert.match(workspace, /<TemplateChooser/u);
  assert.match(workspace, /function openCreateOfType\(type: string\)[\s\S]*?setDraft\(createDraft\(type\)\)/u, 'a module tile opens the existing create dialog with the type preselected');
  // 2026-12-22 (라이브 이벤트 쉽게): the dialog opens with defaults filled in, and the dirty check compares against those defaults.
  assert.match(workspace, /function createDraft\(type: string\): ModuleDraft/u);
  assert.match(workspace, /editing \? moduleInitialDraft\(editing\) : createDraft\(draft\.type\)/u);
  // v1.2 (2026-12-17): a kind screen offers only the templates of its kind, so groups with none are filtered out before the map.
  assert.match(chooser, /TEMPLATE_GROUPS\.filter\(.*\)\.map/u);
  assert.match(chooser, /templateProgramKind\(template\) === kind/u, 'a kind screen offers only its own templates');
  // v1.2 (2026-12-17): the ranked vote tile opens its own address (/draws/vote); the other draw tiles keep the draws screen.
  assert.match(chooser, /closeHref\(template\.id === "vote" \? `\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/draws\/vote` : `\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/draws/u, 'draw tiles open the draws screen settings (룰렛·럭키번호·무대 추첨) and 순위 투표 its own screen');
  // Reopened 2026-11-24 (H3): the dashed non-button box became a plain line; a switched-off tile links to the setting; the dialog has a visible close.
  assert.match(chooser, /새 템플릿이 준비되면 이 목록에 추가됩니다/u);
  assert.doesNotMatch(chooser, /기획안/u);
  assert.match(chooser, /기능 켜기/u);
  assert.match(chooser, /<ConsoleDialog [^>]*stickyChrome/u);
  assert.doesNotMatch(chooser, /스탬프|빙고/u, 'unbuilt game types get no tile');
  assert.match(css, /\.templateGroup ul\s*\{[^}]*grid-template-columns/su);
});

test('응답·검토 tab: one doorway, an inline panel of the second tab, same handlers as the lists', () => {
  // Reopened 2026-12-02 (V3.3 V36): the review drawer is the 「응답·검토」 tab; the review line is the doorway to that tab.
  // W27 (2026-12-04): the venue-screen work board lives in the global drawer, so 참여 프로그램 keeps the two tabs.
  assert.match(workspace, /<ReviewDrawer/u);
  assert.match(WORK_TABS, /all: \{ id: "programs-all-heading", label: "전체 이벤트" \}/u);
  assert.doesNotMatch(workspace, /SCREEN_TAB_ID|ScreenManagementPanel|screen-manage-title/u, 'no venue-screen tab lives on this page any more');
  assert.match(WORK_TABS, /review: \{ id: "programs-review-heading", label: "응답·검토" \}/u);
  assert.match(workspace, /const tabSpec = photoFirst \? PHOTO_WORK_TABS : PROGRAMS_WORK_TABS;/u);
  assert.match(workspace, /items=\{tabSpec\.tabs\}/u, 'the workspace draws the shared tabs');
  assert.match(workspace, /data-workspace-section=\{REVIEW_TAB_ID\}/u, 'the review panel is registered with the tab strip');
  assert.doesNotMatch(drawer, /presentation="drawer"|<ConsoleDialog/u, 'the review is no longer a dialog');
  assert.match(dialog, /presentation\?: "modal" \| "inspector" \| "drawer"/u);
  assert.match(drawer, /onManage\(question, true\)/u, 'answer-and-publish reuses manageQuestion');
  assert.match(drawer, /onManage\(question, false\)/u, '답변만 저장 reuses manageQuestion');
  assert.match(drawer, /onRequestPhoto\(photo, "APPROVED"\)/u);
  assert.match(drawer, /<ConsoleConfirm/u, 'photo and post decisions keep their confirmation');
  assert.match(drawer, /onOpenEdit\(question\)/u, 'a pending question edit is decided in the content list, where conflict recovery lives');
  assert.doesNotMatch(workspace, /recoveryActive/u, 'recovery banners sit above both tabs: nothing forces a tab switch (it would drop focus)');
  assert.match(drawer, /id=\{`review-(question|photo|post)-\$\{/u, 'drawer ids never duplicate the list ids');
});

test('answer card: asker, bubble, one reply field, one send, quiet save, no nested borders', () => {
  assert.match(drawer, /styles\.asker/u);
  assert.match(drawer, /styles\.bubble/u);
  assert.match(drawer, /styles\.replyField/u);
  assert.match(drawer, /aria-label=\{question\.approved \? "답변 저장" : "답변하고 공개"\}/u, 'the icon-only send is named for what it does');
  assert.match(drawer, /답변만 저장/u);
  assert.match(drawer, /document\.getElementById\(`review-answer-\$\{openId\}`\)\?\.focus\(\)/u, 'opening lands the cursor in the reply field');
  assert.match(css, /\.sendButton\.sendButton\s*\{[^}]*background:\s*var\(--ink\)/su, 'the send circle is ink, not orange');
  assert.doesNotMatch(drawer, /반려<\/ProductButton>[\s\S]{0,120}onManage/u, 'questions have no reject action; only edits do');
});

test('type tiles use tokens, a stroke family and an accessible text label elsewhere', () => {
  for (const type of ['poll', 'quiz', 'qa', 'survey', 'draw', 'photo', 'board']) {
    assert.match(icons, new RegExp(`case "${type}"`, 'u'), `${type} has its own glyph`);
    assert.match(css, new RegExp(`typeTile\\[data-type="${type}"\\]`, 'u'), `${type} has its own tint`);
  }
  assert.match(icons, /aria-hidden="true"/u, 'tiles are decorative; the row text names type and state');
  assert.doesNotMatch(css, /#[0-9A-Fa-f]{3,8}\b/u, 'programs CSS uses tokens, never hex');
  assert.doesNotMatch(css, /font-size:\s*[\d.]+px|font-weight:\s*(?:5|6|7)\d\d/u, 'Reopened 2026-11-20: sizes and weights come from the type tokens (400/600/800)');
  assert.match(workspace, /<span className="sr-only"> · \{statusLabel\(module\)\}<\/span>/u, 'state is also read aloud');
});

test('targets stay 44px and phone rows keep one line each', () => {
  assert.match(css, /\.moduleSummary\s*\{[^}]*min-height:\s*72px/su);
  // Reopened 2026-11-20 (shared gaps): the 44px action floor is the one shared `.product-action` rule (product-ui.css);
  // per-screen `min-height: 44px` repeats were no-ops and are gone.
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'app', 'product-ui.css'), 'utf8'), /\.product-action \{[^}]*min-block-size: var\(--control-min-size\)/su, 'every action keeps a 44px target');
  assert.doesNotMatch(css, /\.drawerItem :global\(\.product-action\)/u, 'no local repeat of the 44px floor');
  assert.match(css, /@media \(max-width: 768px\)[\s\S]*\.moduleSummary > :nth-child\(4\)\s*\{\s*display:\s*none/u, 'the count column folds away on phones; the pill and the meter keep their own rows');
  assert.match(css, /\.templateTile\.templateTile\s*\{[^}]*min-height:\s*72px/su, 'template tiles are large touch targets');
});

test('the manual-grading fold keeps a 44px touch target like the other disclosures', () => {
  assert.match(css, /\.resultDisclosure > summary,\s*\.rejectDisclosure > summary \{[^}]*min-height:\s*44px/su);
});

test('reopened 2026-11-20: the 경품 지급 link is plain because closeHref only accepts event-close destinations', () => {
  const drawRow = read('DrawEventRow.tsx');
  assert.doesNotMatch(workspace + drawRow, /closeHref\([^)]*\/rewards/u, 'closeHref throws on /rewards while a close handoff is active (the whole screen would fail)');
  assert.match(drawRow, /const rewardsHref = `\$\{base\}\/rewards`/u);
});

test('참여 프로그램 tabs (V3.3 V36, W27): 전체 프로그램 | 응답·검토, panels mounted, handoffs land on the review tab, header primary 프로그램 만들기', () => {
  // v1.2 (2026-12-17): the OnsiteViewSwitch bundle is gone; the one switch left here is the draw/poll kind switch, the same in every state.
  assert.doesNotMatch(workspace, /OnsiteViewSwitch/u);
  assert.equal((workspace.match(/titleSwitch=\{kindSwitch\}/gu) || []).length, 3, 'the kind switch is drawn while loading, failed and ready');
  // v1.2 (2026-12-17): a kind screen with nothing to review (draw, poll, survey) has no tab row either.
  assert.match(workspace, /const workTabs = \(state\.kind === "ready" && !state\.canManage\) \|\| !reviewable \? undefined/u);
  assert.match(workspace, /function showReviewTab\(open: boolean, focus = false\)/u);
  assert.doesNotMatch(workspace, /function showScreenTab|screenShown|SCREEN_TAB_ID/u, 'no third tab: the venue-screen board lives in the global drawer');
  assert.doesNotMatch(WORK_TABS, /대형 화면 관리/u, 'the tab definition keeps two tabs');
  // The overview's review handoff and its guide text arrive through runReviewShortcut, which opens the review tab.
  assert.match(workspace, /선택한 참여 응답으로 이동했습니다\./u);
  assert.match(workspace, /showReviewTab\(true\);\s*\n\s*const targetModuleIds/u);
  // Both panels stay mounted; the review one only for accounts that can manage.
  assert.match(workspace, /data-programs-panel="all" data-workspace-section=\{ALL_TAB_ID\}/u);
  assert.match(workspace, /data-programs-panel="review" data-workspace-section=\{REVIEW_TAB_ID\}/u);
  assert.doesNotMatch(workspace, /data-programs-panel="screen"/u, 'no screen panel on this page');
  // W27: the optional doorway to the venue-screen settings uses the global drawer event, never a tab move.
  assert.doesNotMatch(workspace, /eventouch:open-screen-control/u, 'the studio has its own actual preview');
  assert.doesNotMatch(workspace, /<ScreenManagementPanel/u, 'the staged panel no longer lives here');
  assert.doesNotMatch(workspace, /showScreenTab|screenShown/u, 'no third-tab state on this page');
  assert.doesNotMatch(workspace, /drawerOpen && state\.canManage/u, 'no conditional drawer mount any more');
  // The header keeps one primary; the optional way back is a plain button on phones. ScreenControls stay.
  assert.match(workspace, /프로그램 만들기/u);
  assert.match(workspace, /handoffReturn && phone \? <AttendeeScreenMenu items=/u);
  assert.match(workspace, /<DeviceFrame variant="screen"/u);
  assert.match(css, /\.tabPanel\[hidden\] \{ display: none; \}/u);
});

test('quiz grading lives in 응답·검토 (V36): one grading UI on the same submitGrade receipt path, the review line leads to it', () => {
  assert.match(drawer, /<QuizGrading moduleId=\{module\.id\}/u);
  assert.match(drawer, /props\.onGrade/u);
  assert.match(workspace, /onGrade=\{submitGrade\}/u);
  assert.doesNotMatch(workspace, /<QuizGrading/u, 'no second grading UI in the program list');
  assert.match(workspace, /퀴즈 채점 \$\{ungradedQuiz\}/u, 'the review line counts ungraded quiz answers and opens the tab');
  assert.match(drawer, /export const REVIEW_TAB_ID/u);
});

test('quiz grading in 응답·검토 keeps the old list locks, one shared 미채점 rule, and the conflict focus leaves a hidden panel', () => {
  assert.match(workspace, /quizLocked=\{moduleSaveRetry !== null \|\| otherModuleReceipt \|\| !state\.features\.includes\("quiz"\)\}/u);
  assert.match(drawer, /locked=\{disabled \|\| props\.quizLocked\}/u);
  assert.match(drawer, /export function quizNeedsGrade/u);
  assert.match(workspace, /quizUngradedCount\(state\.modules, state\.responses\)/u, 'the review line uses the drawer rule');
  assert.match(drawer, /quizUngradedCount\(props\.modules, props\.responses\)/u, 'the panel title, count tab and section title use it too');
  assert.match(drawer, /show\("quiz"\) \? props\.modules/u, 'the grading section respects the count-tab filter');
  assert.match(workspace, /if \(drawerOpenRef\.current\) showReviewTab\(false\);\s*\n\s*window\.requestAnimationFrame\(\(\) => document\.getElementById\(`question-conflict-/u, 'a changed-question conflict shows the list tab before focusing it');
  assert.doesNotMatch(workspace, /submitGrade=\{props\.submitGrade\}/u, 'the program row no longer carries grading props');
});

test('2026-12-25: a photo event is never behind a button: 참가자 사진 first, the event itself on the next tab', () => {
  assert.match(WORK_TABS, /PHOTO_WORK_TABS: WorkTabsSpec = \{[^}]*tabs: \[\{ id: PROGRAMS_TABS\.review\.id, label: "참가자 사진" \}, PROGRAMS_TABS\.all\]/u);
  assert.match(workspace, /const photoFirst = kind === "photo" && state\.kind === "ready" && state\.canManage && state\.modules\.some\(\(module\) => module\.type === "photo"\);/u, 'before a photo event is made the page opens on 만들기');
  assert.match(workspace, /initialId=\{photoFirst \? REVIEW_TAB_ID : ALL_TAB_ID\}/u);
  assert.match(workspace, /\{photoFirst \? \(\s*<section [^>]*data-photo-first="">\s*<h2 id=\{REVIEW_TAB_ID\} className="sr-only">참가자 사진<\/h2>\s*<PhotoList review /u, 'the grid is the review screen of the page');
  assert.doesNotMatch(workspace, /참여 설정|photoSettingsOpen|photo-settings/u, 'no toggle that opens the event under the photos');
  const grid = read('PhotoGrid.tsx');
  assert.match(grid, /id=\{`\$\{props\.review \? "review" : "moderation"\}-photo-\$\{photo\.id\}`\}/u, 'the same photo on both tabs keeps one id each');
  // A dialog is called what the pressed button said.
  assert.match(workspace, /name=\{quickCreate\?\.type === draft\.type \? quickCreate\.label\.replace\(\/ 만들기\$\/u, ""\) : "프로그램"\}/u);
  assert.match(workspace, /title=\{`\$\{props\.name\} \$\{draft\.id \? "편집" : "만들기"\}`\}/u);
});

test('quiz ranking opens by default so 「대형 화면에 순위 띄우기」 is visible (2026-12-22)', () => {
  const ranking = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/programs/QuizRanking.tsx'), 'utf8');
  assert.match(ranking, /<details className=\{styles\.resultDisclosure\} data-quiz-ranking open\b/u);
  assert.match(ranking, /if \(!ranking\.rows\.length\) return null;/u, 'nothing to open without a ranked participant');
  assert.match(ranking, /data-quiz-rank-show=""/u);
});
