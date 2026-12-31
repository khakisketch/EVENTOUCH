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
const { saysNothing } = require('../apps/web/lib/report-slide-model.cjs');
const { renderComponent } = require('./helpers/render-web-component.cjs');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'apps/web/app/console/events/[id]/reports');
const read = (name) => fs.readFileSync(path.join(DIR, name), 'utf8');
const workspace = read('ReportsWorkspace.tsx');
const slideView = fs.readFileSync(path.join(DIR, '[reportId]/slides/SlidesView.tsx'), 'utf8');
const slideViewCss = fs.readFileSync(path.join(DIR, '[reportId]/slides/slides-view.module.css'), 'utf8');
const slideComponent = read('ReportSlide.tsx');
// 2026-12-21 owner: 보고서 전체 자유 편집 — the default arrangement (brand marks, data figures, 총평 table) is generated as elements.
const slideLayout = fs.readFileSync(path.join(ROOT, 'apps/web/lib/report-slide-layout.cjs'), 'utf8');
const slideCss = read('report-slide.module.css');
const editor = read('ReportSlideEditor.tsx');
const sitePhotoPanel = read('SitePhotoPanel.tsx');
const css = read('reports.module.css');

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
  for (const [text, nothing] of [['', true], ['· ', true], [undefined, true], ['·\n·', true], ['· 개막식', false], ['3', false]]) assert.equal(saysNothing(text), nothing, `「${text}」`);
  for (const source of [slideComponent, fs.readFileSync(path.join(ROOT, 'apps/web/lib/report-html-export.ts'), 'utf8')]) assert.match(source, /saysNothing\(text\) && !element\.style\?\.fill/u, 'nor a bullet nobody wrote behind, on paper and in the file alike');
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

// 2026-12-30 owner: 가지고 있는 PPT를 보고서에 올려 고친다. 올려서 고치는 흐름은 scripts/web-report-export-scope-audit.cjs가 PPT 하나로 끝까지 해 본다.
test('「슬라이드 추가」 first asks what to put in, and an uploaded page keeps its picture whole', () => {
  assert.match(editor, /question="무엇을 넣을까요\?"/u);
  assert.match(editor, /title="가지고 있는 PPT·그림"[^\n]*data-choice="files"/u);
  assert.match(editor, /title="빈 슬라이드나 틀"[^\n]*data-choice="frames"/u);
  assert.doesNotMatch(editor, /setAdding\(true\)/u, 'every 「슬라이드 추가」 opens the same question');
  assert.match(editor, /const photoCell = selected\?\.kind === "image" && !fillsSlide\(selected\) \? selected : null;/u, 'a photo from the panel never takes the place of the page itself');
  assert.match(editor, /elements\?\.some\(fillsSlide\) \? null : <ProductButton[^>]*onClick=\{\(\) => setResetting\(true\)\}/u, 'and there is no default arrangement to put it back to');
  const drawn = (element) => renderComponent('../console/events/[id]/reports/ReportSlide', { slide: { id: 's', kind: 'blank', elements: [{ id: 'a', kind: 'image', x: 0, y: 0, w: 100, h: 100, z: 0, ...element }] }, pageNumber: 1, mode: 'view', imageUrls: { f1: '/f1' } }).querySelector('.photo');
  assert.equal(drawn({ imageRef: { fileId: 'f1' } }).getAttribute('data-bare'), '1', 'no line around the page on paper');
  assert.equal(drawn({ imageRef: { fileId: 'f1' }, w: 50 }).getAttribute('data-bare'), null, 'an ordinary photo keeps its thin line');
  assert.match(slideCss, /\.photo\[data-bare="1"\]::after[^{]*\{ display: none; \}/u);
  const pages = read('ReportPages.tsx');
  assert.match(pages, /uploaded\.current\.get\(page\.key\)/u, 'pressed again after a stop, it goes on where it stopped');
  assert.match(pages, /page\.commandId/u, 'and a picture whose answer was lost is not stored twice');
});

test('no raw hex or rgb() in the stylesheet outside the one validated series-color set', () => {
  const withoutSeriesVars = css.replace(/--series-(blue|orange|aqua):?[^;]*;?/g, '');
  assert.doesNotMatch(withoutSeriesVars, /#[0-9a-fA-F]{3,8}\b/u);
  assert.doesNotMatch(css, /rgb\(/u);
});

test('the 총평 table mirrors the 행사 프로그램 및 진행 slides and the default deck has the 16 planned slides', () => {
  const catalogue = require(path.join(ROOT, 'apps/web/lib/report-slides.cjs'));
  assert.deepEqual([...catalogue.DEFAULT_ORDER], ['cover', 'overview', 'keyVisual', 'space', 'stage', 'booth', 'direction', 'prep', 'prepSetup',
    'timetable', 'arrival', 'program', 'awards', 'data', 'review', 'back']);
  const deck = catalogue.buildTemplateSlides({});
  assert.deepEqual(catalogue.reviewTargets(deck).map((row) => row.label), ['행사 준비', '행사 준비', '타임테이블', '행사장 도착 및 등록', '프로그램', '시상식']);
  assert.match(slideLayout, /reviewTargets\(slides\)/u);
});

test('the desk holds the slide editor for the selected report; a locked or published report is the same view read-only', () => {
  assert.match(workspace, /className=\{styles\.slideDesk\} id="report-detail"/u);
  assert.match(workspace, /<ReportSlideEditor\s+key=\{detail\.id\}/u);
  assert.match(workspace, /slides=\{slideDraft\?\.id === detail\.id && inlineEdit \? slideDraft\.slides : reportDeck\(detail, state\.eventName, state\.evidence\)\.slides\}/u, 'a report saved before slides shows the default deck built from its frozen snapshot');
  assert.doesNotMatch(workspace, /<article ref=|reportDocA4|reportDocWide|cardBand/u, 'the paper-style document card is gone');
  assert.match(css, /^\.slideDesk \{/mu);
});

test('실행 offers 미리보기 and PDF 저장, keeps the data file and the close handoff, and has no A4/16:9 view toggle', () => {
  assert.doesNotMatch(workspace, /printLayout|aria-pressed=\{printLayout/u);
  assert.match(workspace, /openSlides\(detail, true\)\}>PDF 저장/u);
  // No new server command: printing stays a browser function.
  assert.doesNotMatch(workspace, /report\.pptx|report\.export|report\.print/u);
  for (const command of ['report.create', 'report.update', 'report.publish', 'report.successor']) {
    assert.ok(workspace.includes(`"${command}"`), `${command} stays the only report write surface`);
  }
});

 test('W69 edits keep the draft guard and the idempotent update path; preview and PDF are disabled while unsaved', () => {
  assert.match(workspace, /runCommand\("report\.update", \{\s*\.\.\.payload,[\s\S]{0,260}id: editReport\.id, expectedVersion: editReport\.version,\s*\}/);
  assert.match(workspace, /useConsoleDraftGuard\(!pristine/);
});

// 2026-12-21 owner: 사진 보고서 시안 09 — 전체 화면 편집, 예시 복원(확인 필수), 저장됨 칩, 보기 화면 넘김 줄, 4:3 선택.
test('the slide editor has full-screen editing, a confirmed deck restore, a saved chip and the view-mode pager', () => {
  assert.match(workspace, /data-focus=\{focusEdit && inlineEdit \? "true" : undefined\}/u, 'full-screen edit reuses the inline editor and its guards');
  assert.match(workspace, /disabled=\{draftDirty \|\| busy\}[\s\S]*?>닫기<\/ProductButton>/u, 'leaving full screen is blocked while unsaved');
  assert.match(editor, /function restoreDeck\(\)/u);
  assert.match(editor, /aria-label="슬라이드 넘기기"/u);
  assert.match(editor, /가로형 16:9[\s\S]*표준형 4:3/u);
});

// 2026-12-25 owner: the report's name is typed in the row that shows it, still a field of the same edit form.
test('the report title is edited in the report row through the edit form', () => {
  assert.match(workspace, /<span ref=\{setTitleSlot\} className=\{styles\.titleSlot\} data-report-title-slot \/>/u);
});
