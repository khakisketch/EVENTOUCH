'use strict';

// Reopened 2026-11-19: the composition below (tabs, document card, rail) is
// unchanged; its presentation moved to shapes (ring, tiles, score gauge, ink
// tones). See DESIGN.md "Reopened 2026-11-19" under 결과 보고서.
// Approved 결과 보고서 composition (2026-11-15, option "최종안": tabs + 문서
// 카드 + PPTX 내보내기 — design-review/reports-option-final.html). One
// always-visible 보고서 panel: an ink-underline switcher picks a saved
// version, the desk (gray surface) centers that version as a bordered A4/
// 16:9 document card, and a fixed-width rail holds 결과 분석 (always live)
// above 실행 (A4/16:9 toggle, edit/publish or successor, export group —
// PPTX/JSON/인쇄 — and the close handoff). 결과 분석·보고서 내용 are no
// longer separate tabs an operator must click through; both are part of the
// one panel now. Behavior (idempotent report.create/update/publish/successor,
// draft guard, permission gates, archived read-only, A4/16:9 print clone,
// the full close checklist) is pinned by web-reports-presentation.test.cjs
// and web-reports-archive-checklist.test.cjs; this file locks the visual
// composition. Change it only on a new owner decision.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'apps/web/app/console/events/[id]/reports');
const read = (name) => fs.readFileSync(path.join(DIR, name), 'utf8');
const workspace = read('ReportsWorkspace.tsx');
const closeFlow = read('EventCloseFlow.tsx');
const slideView = fs.readFileSync(path.join(DIR, '[reportId]/slides/SlidesView.tsx'), 'utf8');
const slideViewCss = fs.readFileSync(path.join(DIR, '[reportId]/slides/slides-view.module.css'), 'utf8');
const slideComponent = read('ReportSlide.tsx');
// 2026-12-21 owner: 보고서 전체 자유 편집 — the default arrangement (brand marks, data figures, 총평 table) is generated as elements.
const slideLayout = fs.readFileSync(path.join(ROOT, 'apps/web/lib/report-slide-layout.cjs'), 'utf8');
const slideCss = read('report-slide.module.css');
const editor = read('ReportSlideEditor.tsx');
const sitePhotoPanel = read('SitePhotoPanel.tsx');
const css = read('reports.module.css');
const tokens = fs.readFileSync(path.join(ROOT, 'apps/web/app/tokens.css'), 'utf8');

test('the report tab keeps its address and the close flow is contextual', () => {
  assert.match(workspace, /initialId="reports-list"/u);
  assert.match(workspace, /items=\{\[\s*\{ id: "event-close", label: "행사 마감", contextual: true \},\s*\{ id: "reports-list", label: "보고서", fragment: detail \? reportFragment\(detail\.id\) : "reports-list" \},\s*\]\}/u, 'the open report stays addressable through the 보고서 tab fragment');
  assert.doesNotMatch(workspace, /label: "결과 분석"|label: "보고서 내용"/u, '결과 분석·보고서 내용 no longer gate visibility behind a click');
});

test('saved reports are picked through an ink-underline tab switcher, not a row list', () => {
  assert.match(workspace, /className=\{styles\.switchbar\} role="tablist" aria-label="보고서 선택"/u);
  assert.match(workspace, /role="tab" aria-selected=\{detail\?\.id === report\.id\}/u, 'the open report is the selected tab');
  assert.match(workspace, /className=\{styles\.reportTab\} disabled=\{Boolean\(creatingReport \|\| draftDirty \|\| busy \|\| pendingReport\)\} onClick=\{\(\) => \{ openReport\(report\.id\);/u);
  assert.match(workspace, /\{report\.status === "PUBLISHED" \? "잠긴 버전" : "작성 중"\}/u, 'each tab carries the same locked/draft state as a short label');
  assert.match(workspace, /className=\{styles\.reportTabStamp\}>집계 \{capturedLabel\(report\.snapshot\?\.capturedAt\)\}/u, 'two reports with the same title are told apart by when they were counted');
  // Owner 2026-12-25: the 공유 완료 record is gone from the screen; a draft is never locked from here.
  assert.doesNotMatch(workspace, /공유 완료/u, "no 공유 완료 button or wording on the report screen");
  assert.match(css, /^\.switchbar \{/mu);
  assert.match(css, /^\.reportTab \{/mu);
  assert.match(css, /\.reportTab\[aria-selected="true"\] \{/u, 'the selected tab reads in ink, underlined');
  // The accessible name for making a new one stays exactly what the audit
  // and button-role fixtures already pin; the mockup's short "+ 만들기"
  // is a visual label only, not the real control's name.
  assert.match(workspace, />\s*보고서 만들기\s*</u, 'create action keeps its full accessible name');
});

test('the desk holds the slide editor for the selected report; a locked or published report is the same view read-only', () => {
  assert.match(workspace, /className=\{styles\.slideDesk\} id="report-detail"/u);
  assert.match(workspace, /<ReportSlideEditor\s+key=\{detail\.id\}/u);
  assert.match(workspace, /readOnly=\{detail\.status === "PUBLISHED" \|\| !inlineEdit \|\| editReport\?\.id !== detail\.id\}/u, 'only an open draft edit is editable');
  assert.match(workspace, /slides=\{slideDraft\?\.id === detail\.id && inlineEdit \? slideDraft\.slides : reportDeck\(detail, state\.eventName, state\.evidence\)\.slides\}/u, 'a report saved before slides shows the default deck built from its frozen snapshot');
  assert.doesNotMatch(workspace, /<article ref=|reportDocA4|reportDocWide|cardBand/u, 'the paper-style document card is gone');
  assert.match(css, /^\.slideDesk \{/mu);
});


test('slides are fixed MAI Partners branding: one orange, bundled logos, a fixed footer, no per-report theme color', () => {
  assert.match(slideCss, /--orange: #E76D26;/u);
  // 2026-12-21 owner: 보고서 전체 자유 편집 — the brand marks are default elements the operator may move or delete.
  const catalogue = require(path.join(ROOT, 'apps/web/lib/report-slides.cjs'));
  assert.equal(catalogue.ASSET_URLS['mai-white'], '/report/mai-logo-white.png');
  assert.equal(catalogue.ASSET_URLS['mai-orange'], '/report/mai-logo-orange.png');
  assert.match(slideLayout, /asset: 'mai-orange'/u);
  assert.match(slideLayout, /asset: 'mai-white'/u);
  // 2026-12-25: the year is the event's, not a fixed one.
  assert.match(slideLayout, /Mai Partners\. All rights Reserved\./u);
  const { layoutElements } = require('../apps/web/lib/report-slide-layout.cjs');
  const footerText = (snapshot) => JSON.stringify(layoutElements({ id: 's', kind: 'space', texts: {}, images: [] }, { snapshot }));
  assert.match(footerText({ event: { date: '2027-04-22' } }), /ⓒ 2027 Mai Partners\. All rights Reserved\./u);
  assert.match(footerText({ event: {} }), /ⓒ Mai Partners\. All rights Reserved\./u, 'no date: no year rather than a wrong one');
  assert.match(slideLayout, /'Thanks for Leading'/u);
  assert.match(slideComponent, /ASSET_URLS\[element\.asset\]/u, 'the renderer resolves the bundled logos by name');
  assert.doesNotMatch(workspace, /type="color"|테마 색|report-color/u);
  assert.doesNotMatch(editor, /type="color"|테마 색/u);
  assert.ok(fs.existsSync(path.join(ROOT, 'apps/web/public/report/mai-logo-white.png')));
  assert.ok(fs.existsSync(path.join(ROOT, 'apps/web/public/report/mai-logo-orange.png')));
});


test('the close map keeps its text-only status line in the 보고서 tab (the 7-step bar lives in 행사 마감)', () => {
  // Reopened 2026-12-01: the 보고서 tab keeps a text-only close status.
  assert.doesNotMatch(workspace, /<StepBar position=\{closeStatus\.position\} \/>/u);
  assert.match(closeFlow, /<StepBar position=\{stepNumber\} \/>/u);
  assert.match(css, /^\.kpiRow \{/mu, 'the analysis rail styles stay');
});


test('report-vs-current attendance renders as a dumbbell, with the exact numbers still in a disclosed table', () => {
  assert.match(workspace, /function dumbbellPercents/u);
  assert.match(workspace, /className=\{styles\.dumbbell\}/u);
  assert.match(workspace, /<details className=\{styles\.diff\}>/u);
  assert.match(workspace, /보고서-최근 집계 비교표 보기/u);
  // The underlying comparison data and its live/current semantics are
  // untouched (same detailAttendanceChanges, same table markup).
  assert.match(workspace, /detailAttendanceChanges\.map\(\(\{ label, saved, current \}\) => \{/u);
  assert.match(workspace, /<th scope="row">\{label\}<\/th><td className=\{styles\.num\}>\{saved\}명<\/td><td className=\{styles\.num\}>\{current\}명<\/td>/u);
});

test('the 참가자 데이터 slide draws only frozen snapshot numbers and shows "-" for what was never recorded', () => {
  assert.match(slideLayout, /dataSlideFigures\(snapshot\)/u);
  assert.match(slideLayout, /value === null \? '-'/u, 'a missing figure is a dash, never an invented zero');
  assert.match(slideLayout, /부스\(프로그램\) 별 이용현황/u);
  assert.match(slideLayout, /행사 만족도 평가/u);
  assert.match(slideLayout, /참가자 통계/u);
  const catalogue = require(path.join(ROOT, 'apps/web/lib/report-slides.cjs'));
  const none = catalogue.dataSlideFigures({});
  assert.ok(none.stats.every((stat) => stat.value === null), 'an old snapshot without the new aggregates has no figures');
  assert.ok(none.satisfaction.every((level) => level.count === null && level.dots === 0));
  const some = catalogue.dataSlideFigures({ satisfaction: { veryGood: 3, good: 1, neutral: 1, bad: 0, veryBad: 0, respondents: 5 } });
  assert.deepEqual(some.satisfaction.map((level) => level.dots), [3, 1, 1, 0, 0], 'five dots = share of respondents rounded to fifths');
});


test('the rail holds 결과 분석 (always live) above 실행 (actions for the open report)', () => {
  assert.match(workspace, /className=\{styles\.railSide\}/u);
  assert.match(workspace, /className=\{styles\.analysisBox\} id="reports-analysis" data-workspace-section="reports-analysis"/u);
  assert.match(workspace, /className=\{styles\.actionBox\}/u);
  // 결과 분석 is unconditional; 실행 only exists once a report is open.
  const deskIndex = workspace.indexOf('className={styles.deskColumn}');
  const analysisIndex = workspace.indexOf('className={styles.analysisBox}');
  const actionIndex = workspace.search(/\{detail \? \(\s*<div className=\{styles\.actionBox\}>/u);
  assert.ok(deskIndex > -1 && analysisIndex > deskIndex, 'desk precedes the rail in source/DOM order');
  assert.ok(actionIndex > -1, '실행 box is gated on an open report');
  assert.match(css, /^\.railSide \{/mu);
  assert.match(css, /^\.analysisBox \{/mu);
  assert.match(css, /^\.actionBox \{/mu);
});

test('실행 offers 미리보기 and PDF 저장, keeps the data file and the close handoff, and has no A4/16:9 view toggle', () => {
  assert.doesNotMatch(workspace, /printLayout|aria-pressed=\{printLayout/u);
  assert.match(workspace, /className=\{styles\.exportGroup\}/u);
  assert.match(workspace, /openSlides\(detail, true\)\}>PDF 저장/u);
  assert.match(workspace, /openSlides\(detail, false, true\)\}>화면으로 열기/u); // 2026-12-21 owner: 사진 보고서를 codex 시안대로
  assert.match(workspace, /원본 데이터 파일 저장/u, 'the data-file export keeps a plain-language label (no JSON jargon)');
  assert.match(workspace, /className=\{styles\.closeBack\}/u);
  assert.match(workspace, /data-close-report-next/u);
  assert.match(workspace, /data-report-close-return/u);
  // Reopened 2026-12-06 (owner: W76 최종 안정화): the published-report focus stays armed until the next step is
  // actually visible, so keyboard focus is never dropped silently behind the mobile settings switch.
  assert.match(workspace, /if \(next && next\.getBoundingClientRect\(\)\.width > 0\) \{/u);
  assert.match(workspace, /\}, \[state, detail, mobileReportView\]\);/u);
  // No new server command: printing stays a browser function.
  assert.doesNotMatch(workspace, /report\.pptx|report\.export|report\.print/u);
  for (const command of ['report.create', 'report.update', 'report.publish', 'report.successor']) {
    assert.ok(workspace.includes(`"${command}"`), `${command} stays the only report write surface`);
  }
});


test('PPTX export is gone: no exporter, no button copy, no pptxgenjs dependency', () => {
  assert.doesNotMatch(workspace, /exportPptx|pptxgenjs|PPTX|\.pptx/u);
  assert.doesNotMatch(editor + slideView + slideComponent, /pptx/iu);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/web/package.json'), 'utf8'));
  assert.equal(pkg.dependencies.pptxgenjs, undefined);
  assert.ok(pkg.dependencies.xlsx, 'the other client-only export dependency is untouched');
  const lock = fs.readFileSync(path.join(ROOT, 'apps/web/package-lock.json'), 'utf8');
  assert.doesNotMatch(lock, /pptxgenjs/u);
});


test('PDF output is the full-screen slide view of one report: @page by ratio, one slide per page, print after images load', () => {
  assert.match(slideView, /window\.print\(\)/u);
  assert.match(slideView, /get\("print"\) === "1"/u);
  assert.match(slideView, /@page \{ size: \$\{PAGE_SIZE\[ratio\]\}; margin: 0; \}/u);
  assert.match(slideView, /settled/u, 'printing waits until every image has loaded or failed');
  assert.match(slideViewCss, /break-after: page;/u);
  assert.match(slideViewCss, /\.bar, \.status \{ display: none !important; \}/u, 'the top bar never prints');
  assert.match(slideCss, /print-color-adjust: exact;/u);
  const catalogue = require(path.join(ROOT, 'apps/web/lib/report-slides.cjs'));
  assert.equal(catalogue.PAGE_SIZE['16:9'], '297mm 167.06mm');
  assert.equal(catalogue.PAGE_SIZE['4:3'], '254mm 190.5mm');
  assert.match(fs.readFileSync(path.join(ROOT, 'apps/web/app/console/ConsoleShell.tsx'), 'utf8'), /REPORT_SLIDES_PATH\.test\(pathname\)\) return <>\{children\}<\/>/u, 'the slide tab opens without the console frame');
});


test('empty photo frames are left out of the output; every element can be dragged, resized, added and deleted (2026-12-21 owner: 보고서 전체 자유 편집)', () => {
  assert.match(slideComponent, /element\.kind === "image" && !url && !ref && !showEmptyFrames\) return null;/u, 'preview and PDF skip a photo frame without a photo');
  assert.match(slideLayout, /function gridFor\(count\)/u, 'the default arrangement keeps the planning-PDF grid rules');
  assert.match(slideCss, /1px solid var\(--gray\)/u, 'images carry the 1px gray outline');
  assert.match(editor, /onPointerDown/u, 'elements are dragged and resized');
  assert.match(editor, /Delete/u);
  assert.match(editor, /createHistory/u, 'undo and redo');
  assert.doesNotMatch(slideComponent + editor, /dangerouslySetInnerHTML/u);
  for (const label of ['슬라이드 추가', '복제', '위로', '아래로', '삭제', '글상자', '사진', '도형', '배경', '올리기', '현장 사진', '전체', '선택한 사진', '직접 올림', '참가자 사진 가져옴', '기본 배치로 되돌리기', '되돌리기', '다시 실행']) {
    assert.ok((editor + sitePhotoPanel).includes(label), `${label} is a slide editor action`);
  }
});


test('the close map keeps a one-line status plus the full 7-step checklist, open from the start', () => {
  assert.match(closeFlow, /className=\{styles\.statusLine\}/u);
  assert.match(closeFlow, /className=\{styles\.statusDot\}/u);
  assert.match(closeFlow, /마감 \$\{stepNumber\}\/7/u);
  assert.match(closeFlow, /<details className=\{styles\.closeDetails\} open>/u);
  assert.match(closeFlow, /전체 마감 단계와 조건 확인/u);
  // All seven checklist items stay; the reason and the link of a step show while it still has something to do (2026-12-25).
  assert.match(closeFlow, /승인 대기 \{inputs\.pending\}명\{inputs\.pending \? <> — 참가 확정과 구분되며/u);
  assert.match(closeFlow, /보고서 생성·검토 — 보고서의 집계는 만든 시점으로 고정됩니다/u);
  assert.doesNotMatch(closeFlow, /공유 완료|확정\(수정 잠금\)/u, 'the close flow has no 공유 완료 step');
  assert.match(closeFlow, /const frozen = Boolean\(report\);/u, 'the report step is done once a report is chosen');
  assert.match(closeFlow, /보관 — 접수와 진행 프로그램을 모두 닫은 종료 행사에서 기존 확인을 거칩니다/u);
  assert.match(css, /^\.statusLine \{/mu);
});

test('no raw hex or rgb() in the stylesheet outside the one validated series-color set', () => {
  const withoutSeriesVars = css.replace(/--series-(blue|orange|aqua):?[^;]*;?/g, '');
  assert.doesNotMatch(withoutSeriesVars, /#[0-9a-fA-F]{3,8}\b/u);
  assert.doesNotMatch(css, /rgb\(/u);
});

 test('W69 edits keep the draft guard and the idempotent update path; preview and PDF are disabled while unsaved', () => {
  assert.match(workspace, /\{inlineEdit && editReport\?\.id === detail\?\.id \? editor : null\}/);
  // 2026-12-25 owner: the buttons sit in the report's own row; unsaved edits disable them (with a reason) instead of hiding them.
  assert.match(workspace, /\{!publishIntent && !successorId \? <>/);
  for (const label of ['PDF 저장', '파일로 저장', '화면으로 열기']) {
    assert.match(workspace, new RegExp(`disabled=\\{busy \\|\\| refreshing \\|\\| draftDirty\\} title=\\{draftDirty \\? "[^"]+" : undefined\\} onClick=\\{\\(\\) => openSlides\\([^\\n]*>${label}</ProductButton>`), label);
  }
  assert.match(workspace, /detail\.status === "DRAFT" && !inlineEdit && !draftDirty \?/, '슬라이드 편집 stays hidden while unsaved');
  assert.match(workspace, /runCommand\("report\.update", \{\s*\.\.\.payload,[\s\S]{0,260}id: editReport\.id, expectedVersion: editReport\.version,\s*\}/);
  assert.match(workspace, /useConsoleDraftGuard\(!pristine/);
  // 2026-12-25: the list of reports and 「보고서 추가」 are never folded away, and a report that is behind offers the next one right there.
  assert.match(workspace, /state\.reports\.length > 0 \? \(\s*<details className=\{styles\.reportHistory\} open>/);
  assert.match(workspace, /최신 집계를 담으려면 새 보고서를 만드세요\. " : null\}[\s\S]{0,700}onClick=\{openReportCreate\}>보고서 만들기<\/ProductButton>/u);
  assert.match(workspace, /openReport\(report\.id\); setMobileReportView\("preview"\);/u, 'on a phone the picked report comes into view');
  assert.match(workspace, /\.\.\.\(initial && slidesChanged && slideDraft \? \{ slides: slideDraft\.slides, ratio: slideDraft\.ratio \} : \{\}\)/, 'only changed slides are sent');
});


test('a new report is made in a centred popup that opens only on request; creation remains explicit and the server builds the deck', () => {
  assert.match(workspace, /const creatingReport = createOpen && editReport === null/);
  assert.match(workspace, /\{creatingReport \? editor : null\}/);
  assert.match(workspace, /if \(!initial\) return \(\s*<ConsoleDialog stickyChrome title="보고서 만들기" busy=\{busy\} canClose=\{confirmDialogClose\}/);
  assert.doesNotMatch(workspace, /autoCreateEvent/, 'an empty screen shows the 보고서 만들기 button, never a popup by itself');
  assert.match(workspace, /runCommand\("report\.create", payload/);
  assert.match(workspace, /expectedAttendance: reviewedAttendance/);
});


test('the 총평 table mirrors the 행사 프로그램 및 진행 slides and the default deck has the 16 planned slides', () => {
  const catalogue = require(path.join(ROOT, 'apps/web/lib/report-slides.cjs'));
  assert.deepEqual([...catalogue.DEFAULT_ORDER], ['cover', 'overview', 'keyVisual', 'space', 'stage', 'booth', 'direction', 'prep', 'prepSetup',
    'timetable', 'arrival', 'program', 'awards', 'data', 'review', 'back']);
  const deck = catalogue.buildTemplateSlides({});
  assert.deepEqual(catalogue.reviewTargets(deck).map((row) => row.label), ['행사 준비', '행사 준비', '타임테이블', '행사장 도착 및 등록', '프로그램', '시상식']);
  assert.match(slideLayout, /reviewTargets\(slides\)/u);
});


// 2026-12-21 owner: 사진 보고서 시안 09 — 전체 화면 편집, 예시 복원(확인 필수), 저장됨 칩, 보기 화면 넘김 줄, 4:3 선택.
test('the slide editor has full-screen editing, a confirmed deck restore, a saved chip and the view-mode pager', () => {
  assert.match(workspace, /data-focus=\{focusEdit && inlineEdit \? "true" : undefined\}/u, 'full-screen edit reuses the inline editor and its guards');
  assert.match(workspace, /draftDirty \? "저장 전" : "✓ 저장됨"/u);
  assert.match(workspace, /disabled=\{draftDirty \|\| busy\}[\s\S]*?>닫기<\/ProductButton>/u, 'leaving full screen is blocked while unsaved');
  assert.match(editor, /function restoreDeck\(\)/u);
  assert.match(editor, /<ConsoleConfirm tone="danger" summary="슬라이드 전체를 처음 16장으로/u, 'restore asks first and is undoable');
  assert.match(editor, /aria-label="슬라이드 넘기기"/u);
  assert.match(editor, /가로형 16:9[\s\S]*표준형 4:3/u);
});

// 2026-12-25 owner: the report's name is typed in the row that shows it, still a field of the same edit form.
test('the report title is edited in the report row through the edit form', () => {
  assert.match(workspace, /<span ref=\{setTitleSlot\} className=\{styles\.titleSlot\} data-report-title-slot \/>/u);
  assert.match(workspace, /titleSlot=\{editReport \? titleSlot : null\}/u);
  assert.match(workspace, /initial && titleSlot \? createPortal\(\s*<input id="report-title" ref=\{titleRef\} type="text" form="report-edit-form"/u);
  assert.match(workspace, /disabled=\{locked \|\| busy \|\| latest\?\.status === "PUBLISHED"\} onChange=\{\(event\) => setTitle\(event\.target\.value\)\}/u, 'the portalled field keeps the fieldset lock');
});
