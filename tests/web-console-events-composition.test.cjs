"use strict";

// Event list (행사), approved 2026-11-14 (design-review events-options.html,
// B2). Reopened 2026-12-02 (V3.3 V14-V16, docs/design-decisions.md): no 승인 대기만 filter and no pending-based
// urgency, the running event is a dark card, 새 행사 만들기 is the header's primary action, and the calendar has SVG
// month buttons, year/month selects, 오늘, chips, a side panel and published-schedule ranges. Reopened 2026-11-19: the stage tabs became filter cards (big count plus
// share bar), the running event a dark board, rows gained a date tile and a
// stage pill, and the search/toggle/view switch became pills. Reopened 2026-11-20
// (디자인 시스템 적용): StatusPill/ConsoleEmptyState, an urgent group on top. Source-only;
// rendering rides the real browser check.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const DIR = path.join(__dirname, "..", "apps", "web", "app", "console");
const home = fs.readFileSync(path.join(DIR, "ConsoleHome.tsx"), "utf8");
const css = fs.readFileSync(path.join(DIR, "console-home.module.css"), "utf8");
const row = home.slice(home.indexOf("function EventRow("), home.indexOf("// ---- Calendar helpers"));
const calendarHelpers = home.slice(home.indexOf("// ---- Calendar helpers"), home.indexOf("export default function ConsoleHome()"));

test("approved event list design stays locked", () => {
  // One bordered unit: the running event. No card around the list, no column header.
  assert.match(css, /\.directorySection\.directorySection\s*\{[^}]*border:\s*0/su, "the list has no wrapping card");
  assert.doesNotMatch(home, /directoryColumns/u, "no column header");
  assert.equal([...home.matchAll(/<select/gu)].length, 2, "no stage dropdown: the only selects are the calendar's year and month");
  assert.equal([...css.matchAll(/\.liveCard\s*\{[^}]*border:\s*1px/gsu)].length, 1, "the running event is the page's one card");
  assert.match(home, /className=\{styles\.liveCard\}/u);
  assert.match(home, /개요 열기/u);

  // Reopened 2026-11-20 (owner: 카드 띠도 개수 탭으로): the stage filter is one row of
  // count tabs (CountTabs: aria-pressed buttons, ink fill when chosen); the toggle keeps its queue count.
  assert.match(home, /<CountTabs\s+ariaLabel="진행 단계"\s+value=\{filter\}/u);
  assert.match(home, /items=\{FILTERS\.map\(\(item\) => \(\{ key: item\.id, label: item\.label, count: counts\[item\.id\] \}\)\)\}/u);
  assert.doesNotMatch(css, /\.stageTab|\.stageCount|\.stageBar/u, "the four stage cards are gone");
  // V3.3 V14: the 승인 대기만 toggle is gone (component, style and URL param); an old ?needsWork=1 is ignored and dropped.
  assert.doesNotMatch(home, /승인 대기 있는 행사만|승인 대기만|pendingQueueCount|setNeedsWork|styles\.homeWork/u);
  assert.doesNotMatch(css, /\.workFilter|\.homeWork/u);
  assert.match(home, /params\.delete\("needsWork"\)/u);
  const order = ["styles.homeSearch", "{viewSwitch}"].map((token) => home.indexOf(token));
  assert.ok(order.every((p) => p >= 0) && order[0] < order[1], "search first, then the view switch");
  assert.match(home, /placeholder="행사 검색"/u);
  assert.match(home, /aria-label="행사명·고객사·장소 검색"/u);

  // Groups, in this order: running card, what needs attention now, upcoming, past.
  // Reopened 2026-11-20 (디자인 시스템 적용, 업무 점검): "급한 행사·오늘 일정이 목록 속에 묻힘"
  // → running / today / tomorrow / approvals waiting rise into their own group at the top.
  const groups = ["styles.liveCard", "지금 챙길 행사", "다가오는 행사", "지난 행사"].map((t) => home.indexOf(t));
  assert.ok(groups.every((p) => p >= 0) && groups[0] < groups[1] && groups[1] < groups[2] && groups[2] < groups[3]);
  assert.match(home, /function isUrgentEvent\(event: ConsoleEvent, todayKey: string\): boolean \{\s*if \(event\.stage === "ENDED" \|\| event\.stage === "ARCHIVED"\) return false;/u, "closed events are never urgent");
  const urgent = home.slice(home.indexOf("function isUrgentEvent("), home.indexOf("function urgencyRank("));
  assert.match(urgent, /event\.stage === "LIVE"\) return true;/u);
  assert.doesNotMatch(urgent, /pending/u, "waiting approvals never make an event urgent (V14)");
  assert.match(home, /recency === "오늘" \|\| recency === "내일"/u);
  assert.match(home, /urgencyRank\(a, todayKey\) - urgencyRank\(b, todayKey\)\s*\|\| a\.date\.localeCompare\(b\.date\)/u, "today first, then tomorrow, then the date");
  assert.doesNotMatch(home, /b\.pending - a\.pending/u, "no pending-based ordering anywhere");
  assert.match(css, /\.groupTitle\[data-urgent\] \.groupCount\s*\{[^}]*background:\s*var\(--ink\)/su);
  // The running event's own queue is one tap from its card (a quiet link, never a fill).
  assert.match(home, /className=\{styles\.liveQueue\}[\s\S]{0,200}participants\?status=PENDING/u);
  assert.doesNotMatch(css, /\.liveQueue\s*\{[^}]*background/su, "no filled approval pill on the dark card");
  // Empty and filtered-out states are the shared ConsoleEmptyState.
  assert.equal([...home.matchAll(/<ConsoleEmptyState/gu)].length, 2);
  assert.doesNotMatch(home, /styles\.emptyState/u);
});

test("a row is name, one date line, countdown, arrow; the next action is a sibling link", () => {
  // Reopened 2026-11-19: a date tile leads and the stage is a tinted pill with a dot.
  // Reopened 2026-11-20: that pill is the shared StatusPill (green running, blue
  // preparing, grey closed; amber is kept for approvals waiting).
  assert.match(row, /styles\.dateTile/u, "a date tile leads the row");
  assert.match(row, /<StatusPill tone=\{STAGE_PILL_TONE\[tone\]\} size="sm" dot>\{stageLabel\}<\/StatusPill>/u, "the stage reads as a tinted pill with a dot");
  assert.doesNotMatch(row, /styles\.stageChip|styles\.stageDot/u, "no hand-rolled stage chip");
  assert.match(home, /const STAGE_PILL_TONE[^=]*= \{\s*live: "ok",\s*prep: "info",\s*done: "neutral",/u);
  assert.doesNotMatch(row, /stage-badge|eventStageClassName/u);
  assert.match(row, /<strong>\{lead\}<\/strong>/u, "the date leads in strong type");
  assert.match(row, /"일정 미정"/u, "unknown dates stay explicit");
  assert.match(row, /`시간 \$\{time\}`/u, "time-only events keep their explicit label");
  assert.match(row, /cardHeaderTheme\(event\.themeColor\)/u, "published-only theme dot");
  assert.doesNotMatch(row, /fetch\s*\(/u, "no per-row fetch");
  assert.doesNotMatch(row, /draft/iu, "drafts never reach rows");
  assert.doesNotMatch(row, /onDuplicate|복제|등록 인원|현재 입장|<dl/u, "no duplicate control and no permanent KPIs");
  assert.doesNotMatch(row, /aria-label=\{`[^`]*열기[^`]*`\}/u, "the entry link's name comes from its contents");
  assert.match(row, /<span className="sr-only"> \{stageLabel\} · 열기<\/span>/u, "the stage word lives in the accessible name");

  // Approval: exactly one visible summary, a separate real destination, never nested.
  assert.equal((row.match(/승인 대기 \{event\.pending\}명 처리/g) || []).length, 1);
  assert.match(row, /participants\?status=PENDING/u);
  assert.match(row, /aria-label=\{`\$\{event\.name\} 승인 대기 \$\{event\.pending\}명 처리`\}/u);
  assert.match(row, /\{event\.pending > 0 \? \(\s*<ProductLink\s+className=\{styles\.rowAction\}/su, "the action renders only for a real queue");
  assert.ok(row.indexOf("</ProductLink>") < row.indexOf("styles.rowAction"), "the action is not nested in the entry link");
  assert.equal((row.match(/<ProductLink/g) || []).length, 2, "one entry and one optional action");
  assert.match(css, /\.rowAction\s*\{[^}]*min-height:\s*44px/su);
  assert.doesNotMatch(row, /tone="wait"|rowActionPill/u, "the waiting-approval link is quiet text, not an amber fill (V14)");
  assert.doesNotMatch(css, /rowActionPill/u);
  assert.match(css, /\.rowAction,\s*\.cardAction,\s*\.agendaAction\s*\{[^}]*text-decoration:\s*underline/su, "one underlined text link for waiting approvals");
  assert.match(css, /\.rowAction\s*\{[^}]*word-break:\s*keep-all[^}]*overflow-wrap:\s*anywhere/su);
  for (const sel of [".eventRowLink:focus-visible", ".rowAction:focus-visible"]) {
    assert.ok(css.includes(sel), `${sel} keeps a visible focus style`);
  }
});

test("the countdown stays quiet text; only today and tomorrow are emphasised", () => {
  assert.doesNotMatch(css, /\.eventRecency\s*\{[^}]*background/su, "the countdown stays text unless it is today or tomorrow");
  assert.match(css, /\.eventRecency\s*\{[^}]*color:\s*var\(--muted\)[^}]*font-variant-numeric:\s*tabular-nums/su);
  // Reopened 2026-11-20: today and tomorrow become an ink StatusPill and the date tile itself turns ink.
  assert.match(row, /<StatusPill tone="ink" className=\{styles\.eventRecency\}>\{recency\}<\/StatusPill>/u, "today and tomorrow become an ink pill");
  assert.match(css, /\.dateTile\[data-soon\]\s*\{[^}]*background:\s*var\(--ink\)/su, "the tile is ink on the same days");
  assert.match(home, /recency === "오늘" \|\| recency === "내일"/u);
  for (const token of ["오늘", "내일", "어제", "D-${days}", "D+${days}"]) assert.ok(home.includes(token), `countdown keeps ${token}`);
  assert.match(home, /event\.date > todayKey/u);
  assert.match(home, /date === todayKey/u);
});

test("새 행사 만들기 is the header's primary action; view switch and calendar are kept", () => {
  // Reopened 2026-12-02 (V3.3 V14): creation moved from the toolbar row to the page header, also while loading or failed.
  assert.equal((home.match(/headerActions=\{headerCreate\}/g) || []).length, 3, "loading, failed and ready share one header action");
  assert.match(home, /const headerCreate = canCreate === false \? \(\s*<p className=\{styles\.createDenied\} role="note">조직 소유자만 새 행사를 만들 수 있습니다\.<\/p>/u, "no permission keeps the existing explanation");
  assert.match(home, /disabled=\{state\.kind !== "ready"\}/u, "the header button only waits while the list loads");
  assert.match(home, /className=\{`button button-primary \$\{styles\.createTrigger\}`\}/u);
  const toolbar = home.slice(home.indexOf("<ConsoleToolbar"), home.indexOf('<div className={styles.directory}>'));
  assert.doesNotMatch(toolbar, /button-primary|setCreateOpen/u, "the toolbar row no longer holds the creation button");
  assert.equal((home.match(/setCreateOpen\(true\)/g) || []).length, 2, "two creation entries: the header button and the empty-directory action");
  assert.match(home, /aria-pressed=\{view === "calendar"\}/u);
  assert.match(home, /aria-pressed=\{view === "cards"\}/u);
  assert.match(home, /styles\.dayCell/u);
  assert.equal((home.match(/<ConsoleToolbar/g) || []).length, 1);
  assert.match(css, /\.viewActive\s*\{[^}]*color:\s*var\(--ink\)/su, "the selected view is ink, never orange");
  assert.equal((home.match(/button-primary/g) || []).length, 1, "one primary on the page");
});

test("phones stack the row to one column and tokens only", () => {
  const phone = css.slice(css.indexOf("@media (max-width: 768px)"));
  assert.match(phone, /\.eventRow\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/su);
  assert.match(phone, /\.liveCard\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/su);
  assert.match(css, /\.eventName\s*\{[^}]*word-break:\s*keep-all[^}]*overflow-wrap:\s*anywhere/su);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgb\(/u);
  // 2026-11-20: sizes, radii and weights are tokens (guard: tests/web-design-tokens-guard.test.cjs).
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /font-weight:\s*(?:[1-9]\d\d)\b(?!\))/u, "only var(--fw-*) weights");
});

// Reopened 2026-12-01 (owner: 테마 히어로, option V1 of events-home-visual-20261201.html): the cards view
// swaps the row list for a hero and a calm card grid. Reopened 2026-12-02 (V3.3 V14): the hero is the dark running-event card.
test("cards view: the dark running-event card, then calm cards grouped as before, one link per card", () => {
  const hero = home.slice(home.indexOf("function LiveCard("), home.indexOf("function EventCard("));
  const card = home.slice(home.indexOf("function EventCard("), home.indexOf("function EventRow("));
  assert.doesNotMatch(home, /heroTheme|EventHero|themeHero/u, "the theme-tinted hero is retired");
  assert.match(hero, /<section className=\{styles\.liveCard\} aria-labelledby="console-live-event">/u);
  assert.match(hero, /<h3 id="console-live-event" className=\{styles\.liveName\}>/u, "the audit and assistive tech still find the running event by its heading");
  assert.match(hero, /<p className=\{styles\.liveKicker\}>진행 중<\/p>/u);
  assert.match(hero, /개요 열기\s*<ChevronRightIcon \/>/u);
  assert.match(hero, /participants\?status=PENDING/u, "the approval follow-up the running card had stays, as a quiet sibling link");
  assert.match(css, /\.liveCard\s*\{[^}]*background:\s*var\(--ink\)/su, "a flat ink surface");
  assert.doesNotMatch(css, /\.liveCard\s*\{[^}]*radial-gradient/su, "no glow behind the text");
  assert.match(css, /\.liveMeta\s*\{[^}]*color:\s*var\(--on-dark-72\)/su, "the quiet line uses the on-dark token (4.5:1 on ink)");
  // Cards: band tinted by cardHeaderTheme, date tile overlapping, name, small stage pill, one date line.
  assert.match(card, /cardHeaderTheme\(event\.themeColor\)/u);
  assert.match(card, /"--card-band": theme\.background/u);
  assert.match(card, /<article className=\{styles\.card\}/u);
  assert.match(card, /<h4 className=\{styles\.cardName\}>\{event\.name\}<\/h4>/u, "h1 > h2 section > h3 group > h4 card");
  assert.match(card, /<StatusPill tone=\{STAGE_PILL_TONE\[tone\]\} size="sm" dot>\{stageLabel\}<\/StatusPill>/u);
  assert.match(card, /<StatusPill tone="ink" size="sm" className=\{styles\.cardRecency\}>/u, "today and tomorrow keep the ink pill");
  assert.doesNotMatch(card, /tone="wait"/u, "waiting approvals are a quiet link on the card, not an amber fill");
  assert.match(card, /data-soon=\{soon \|\| undefined\}/u);
  assert.match(card, /<span className="sr-only"> \{stageLabel\}\{recency \? ` · \$\{recency\}` : ""\} · 열기<\/span>/u, "the link's name carries name, date, stage and then the D-day");
  assert.match(card, /<span aria-hidden="true">\s*\{soon\s*\?/u, "the visible D-day is decorative, so the accessible name does not start with it");
  assert.doesNotMatch(card, /fetch\s*\(|draft|복제|<dl|등록 인원|현재 입장/iu, "no new data, no counts");
  assert.equal((card.match(/<ProductLink/g) || []).length, 2, "one entry link and one optional approval link");
  assert.match(card, /\{event\.pending > 0 \? \(\s*<ProductLink\s+className=\{styles\.cardAction\}/su);
  assert.ok(card.indexOf("</ProductLink>") < card.indexOf("styles.cardAction"), "the approval link is a sibling, never nested");
  assert.doesNotMatch(card, /<button/u, "no nested controls");
  assert.match(css, /\.cardTile\s*\{[^}]*bottom:\s*calc\(var\(--s5\) \* -1\)/su, "the date tile overlaps the band");
  assert.match(css, /\.card\[data-past\] \.cardBand\s*\{[^}]*saturate/su, "past events are muted");
  assert.doesNotMatch(css, /\.card\[data-past\]\s*\{[^}]*opacity/su, "muting never lowers text contrast with opacity");
  assert.match(css, /\.cardAction\s*\{[^}]*min-height:\s*44px/su);
  for (const sel of [".cardLink:focus-visible", ".cardAction:focus-visible"]) {
    assert.ok(css.includes(sel), `${sel} keeps a visible focus style`);
  }
  // Grid: 3 columns on wide screens, 2 on tablets, 1 on phones.
  assert.match(css, /\.cardGrid\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/su);
  assert.match(css, /@media \(min-width: 769px\) and \(max-width: 1099px\)\s*\{\s*\.cardGrid\s*\{[^}]*repeat\(2,/su);
  const phone = css.slice(css.indexOf("@media (max-width: 768px)"));
  assert.match(phone, /\.cardGrid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/su);
  assert.match(phone, /\.liveCard\s*\{[^}]*padding:\s*var\(--s4\)/su, "compact on phones so the first event stays on the first screen");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.card\s*\{\s*transition:\s*none/su);
  // Groups keep their order and counts; the calendar view lists undated events as rows below the grid.
  const groups = ["<LiveCard", "지금 챙길 행사", "다가오는 행사", "지난 행사"].map((t) => home.indexOf(t));
  assert.ok(groups.every((p) => p >= 0) && groups[0] < groups[1] && groups[1] < groups[2] && groups[2] < groups[3]);
  assert.match(home, /renderGroups\(visibleEvents\)/u);
  assert.match(home, /일정 미정 \{unscheduled\.length\}건/u, "undated events keep their own group");
});

test("Reopened 2026-12-01: no dashed 새 행사 tile; the header's 새 행사 만들기 is the only way to create", () => {
  assert.doesNotMatch(home, /\bsoleEvent\b|ghostTile/u, "the duplicate dashed tile is gone");
  assert.doesNotMatch(css, /\.ghostTile|\.soleGrid/u);
  assert.match(home, /onClick=\{\(\) => setCreateOpen\(true\)\}/u, "the remaining create buttons still open the same dialog");
  assert.equal((home.match(/button-primary/g) || []).length, 1, "one primary on the page");
});

// V3.3 V15-V16: the calendar. Rendering, geometry and keyboard rides scripts/web-console-audit.cjs in a real browser.
test("calendar: SVG month buttons, year and month selects, 오늘, chips, roving focus, side panel", () => {
  assert.match(home, /aria-label="이전 달" icon=\{<BackIcon \/>\}/u, "previous month is an SVG icon button with its own name");
  assert.match(home, /aria-label="다음 달" icon=\{<ChevronRightIcon \/>\}/u);
  assert.doesNotMatch(home, /›\s*<\/ProductButton>|‹\s*<\/ProductButton>/u, "no text glyph arrows on the month buttons");
  assert.match(home, /<span className="sr-only">연도<\/span>\s*<select/u);
  assert.match(home, /<span className="sr-only">월<\/span>\s*<select/u);
  assert.match(home, /onClick=\{goToday\}>오늘<\/ProductButton>/u);
  assert.match(home, /const goToday = \(\) => \{[\s\S]*?setSelectedDate\(todayKey\)/u);
  // Six fixed weeks; the days of the neighbouring months are drawn muted.
  assert.match(calendarHelpers, /for \(let i = 0; i < 42; i \+= 1\)/u);
  assert.match(css, /\.dayCell\[data-outside\] \.dayNumber\s*\{[^}]*color:\s*var\(--muted\)/su);
  // Chips: a real link to the overview, at most two per day, then "+N".
  assert.match(calendarHelpers, /const MAX_DAY_CHIPS = 2;/u);
  assert.match(home, /<ProductLink\s+key=\{`\$\{entry\.event\.id\}-\$\{entry\.kind\}`\}\s+className=\{styles\.dayChip\}[\s\S]{0,260}href=\{`\/console\/events\/\$\{encodeURIComponent\(entry\.event\.id\)\}`\}/u);
  assert.match(home, /\+\{extra\}/u);
  assert.match(css, /\.dayChipName\s*\{[^}]*text-overflow:\s*ellipsis/su, "long names are cut with an ellipsis");
  // Roving tabindex: one day button is the tab stop; arrows move, Enter/Space select through the click.
  assert.match(home, /tabIndex=\{cell\.key === rovingDate \? 0 : -1\}/u);
  assert.match(home, /ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7/u);
  assert.match(home, /event\.preventDefault\(\);\s*const next = shiftDayKey\(key, steps\[event\.key\]\)/u);
  assert.match(home, /onClick=\{\(\) => pickDay\(cell\)\}\s*onKeyDown=\{\(event\) => onDayKeyDown\(event, cell\.key\)\}/u);
  assert.doesNotMatch(home, /onKeyDown=\{[^}]*Enter/u, "Enter selects through the native button, not a second handler");
  // The picked day's list is an aside beside the grid on wide screens, below it on phones; the grid and the panel start together.
  assert.match(home, /<aside className=\{styles\.agenda\} aria-labelledby="calendar-agenda-title" data-calendar-agenda="true">/u);
  assert.match(home, /data-calendar-grid="true"/u);
  assert.match(css, /\.calendarLayout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(220px,\s*248px\)[^}]*align-items:\s*start/su);
  assert.match(css, /@media \(max-width: 1099px\)\s*\{\s*\.calendarLayout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/su);
  assert.match(home, /등록된 행사가 없습니다/u, "an empty day says so");
  // The whole day cell is the press area (the chips sit above it); phones swap chips for dots.
  assert.match(css, /\.dayButton\s*\{[^}]*position:\s*absolute[^}]*inset:\s*0/su);
  assert.match(css, /@media \(max-width: 768px\)[\s\S]*\.dayChips\s*\{\s*display:\s*none;?\s*\}[\s\S]*\.dayDots\s*\{[^}]*display:\s*flex/u);
});

test("calendar: the stored event day is a dark chip; days only inside the PUBLISHED schedule range are a light chip", () => {
  // Data: two dates from the directory summary, no schedule titles, places or staff data.
  assert.match(home, /scheduleFrom: string;\s*scheduleTo: string;/u);
  assert.match(home, /scheduleFrom: dateKeyOrEmpty\(event\.scheduleFrom\),\s*scheduleTo: dateKeyOrEmpty\(event\.scheduleTo\)/u);
  assert.match(home, /function dateKeyOrEmpty\(value: unknown\): string \{\s*return typeof value === "string" && \/\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$\/\.test\(value\)/u);
  assert.doesNotMatch(home, /schedule(?:Title|Place|Venue|Items|Staff)|program\b/iu, "no schedule content reaches the console list");
  assert.match(home, /cell\.key >= event\.scheduleFrom && cell\.key <= event\.scheduleTo && cell\.key !== event\.date/u, "the stored day is never drawn twice");
  assert.match(home, /add\(event\.date, \{ event, kind: "date" \}\)/u);
  assert.match(home, /add\(cell\.key, \{ event, kind: "schedule" \}\)/u);
  // Look: a solid tone fill for the stored day, a soft/outlined chip for schedule-only days.
  assert.match(css, /\.dayChip\s*\{[^}]*background:\s*var\(--muted\)[^}]*color:\s*var\(--paper\)/su);
  assert.match(css, /\.dayChip\[data-kind="date"\]\[data-tone="live"\]\s*\{[^}]*background:\s*var\(--success\)/su);
  assert.match(css, /\.dayChip\[data-kind="schedule"\]\s*\{[^}]*background:\s*var\(--surface-sunken\)[^}]*box-shadow:\s*inset 0 0 0 1px var\(--line\)/su);
  assert.match(css, /\.dayChip\[data-kind="schedule"\]\[data-tone="live"\]\s*\{[^}]*var\(--success-soft\)/su);
  // The panel names a schedule-only day as such and keeps the approval link a sibling.
  assert.match(calendarHelpers, /게시 일정/u);
  assert.match(calendarHelpers, /<\/ProductLink>\s*\{event\.pending > 0 \? \(\s*<ProductLink\s+className=\{styles\.agendaAction\}/u);
  // No second end-date field is invented: the saved single date stays the only date the list sorts by.
  assert.doesNotMatch(home, /event\.scheduleTo\.localeCompare|sort\([^)]*scheduleFrom/u);
});
