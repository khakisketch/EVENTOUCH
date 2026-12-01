"use strict";

// Event list (행사), approved 2026-11-14 (design-review events-options.html,
// B2). Reopened 2026-11-19: the stage tabs became filter cards (big count plus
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
const row = home.slice(home.indexOf("function EventRow("), home.indexOf("export default function ConsoleHome()"));

test("approved event list design stays locked", () => {
  // One bordered unit: the running event. No card around the list, no column header.
  assert.match(css, /\.directorySection\.directorySection\s*\{[^}]*border:\s*0/su, "the list has no wrapping card");
  assert.doesNotMatch(home, /directoryColumns|<select/u, "no column header and no stage dropdown");
  assert.equal([...css.matchAll(/\.liveCard\s*\{[^}]*border:\s*1px/gsu)].length, 1, "the running event is the page's one card");
  assert.match(home, /className=\{styles\.liveCard\}/u);
  assert.match(home, /운영 현황 열기/u);

  // Reopened 2026-11-20 (owner: 카드 띠도 개수 탭으로): the stage filter is one row of
  // count tabs (CountTabs: aria-pressed buttons, ink fill when chosen); the toggle keeps its queue count.
  assert.match(home, /<CountTabs\s+ariaLabel="진행 단계"\s+value=\{filter\}/u);
  assert.match(home, /items=\{FILTERS\.map\(\(item\) => \(\{ key: item\.id, label: item\.label, count: counts\[item\.id\] \}\)\)\}/u);
  assert.doesNotMatch(css, /\.stageTab|\.stageCount|\.stageBar/u, "the four stage cards are gone");
  assert.match(home, /aria-label=\{`승인 대기 있는 행사만 보기 \(\$\{pendingQueueCount\}건\)`\}/u);
  const order = ["styles.homeSearch", "styles.homeWork"].map((token) => home.indexOf(token));
  assert.ok(order.every((p) => p >= 0) && order[0] < order[1], "search first, then the approval toggle");
  assert.match(home, /placeholder="행사 검색"/u);
  assert.match(home, /aria-label="행사명·고객사·장소 검색"/u);

  // Groups, in this order: running card, what needs attention now, upcoming, past.
  // Reopened 2026-11-20 (디자인 시스템 적용, 업무 점검): "급한 행사·오늘 일정이 목록 속에 묻힘"
  // → running / today / tomorrow / approvals waiting rise into their own group at the top.
  const groups = ["styles.liveCard", "지금 챙길 행사", "다가오는 행사", "지난 행사"].map((t) => home.indexOf(t));
  assert.ok(groups.every((p) => p >= 0) && groups[0] < groups[1] && groups[1] < groups[2] && groups[2] < groups[3]);
  assert.match(home, /function isUrgentEvent\(event: ConsoleEvent, todayKey: string\): boolean \{\s*if \(event\.stage === "ENDED" \|\| event\.stage === "ARCHIVED"\) return false;/u, "closed events are never urgent");
  assert.match(home, /event\.stage === "LIVE" \|\| event\.pending > 0/u);
  assert.match(home, /recency === "오늘" \|\| recency === "내일"/u);
  assert.match(home, /urgencyRank\(a, todayKey\) - urgencyRank\(b, todayKey\)\s*\|\| b\.pending - a\.pending/u, "today first, then tomorrow, then the most approvals waiting");
  assert.match(css, /\.groupTitle\[data-urgent\] \.groupCount\s*\{[^}]*background:\s*var\(--ink\)/su);
  // The running event's own queue is one tap from its card.
  assert.match(home, /className=\{styles\.liveQueue\}[\s\S]{0,200}participants\?status=PENDING/u);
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
  assert.match(row, /<StatusPill tone="wait" className=\{styles\.rowActionPill\}>승인 대기 \{event\.pending\}명 처리 ›<\/StatusPill>/u, "waiting work is the amber StatusPill");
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

test("create stays the lone page-level action; view switch and calendar are kept", () => {
  // Reopened 2026-12-01 (owner: 머리 줄이 불필요하다): the page title row is quiet, so creation sits at the end of the one toolbar row.
  assert.equal((home.match(/headerActions=/g) || []).length, 0, 'no page header row on the events list');
  assert.match(home, /\{viewSwitch\}[\s\S]*?setCreateOpen\(true\)[\s\S]*?새 행사 만들기/u, 'creation follows the view switch in the toolbar');
  assert.equal((home.match(/setCreateOpen\(true\)/g) || []).length, 3, 'three creation entries: the toolbar button, the empty-directory action and the one-event dashed tile');
  assert.match(home, /className=\{`button button-primary \$\{styles\.createTrigger\}`\}/u);
  assert.match(home, /aria-pressed=\{view === "calendar"\}/u);
  assert.match(home, /aria-pressed=\{view === "cards"\}/u);
  assert.match(home, /styles\.dayCell/u, "the calendar view is untouched");
  assert.equal((home.match(/<ConsoleToolbar/g) || []).length, 1);
  assert.match(css, /\.viewActive\s*\{[^}]*color:\s*var\(--ink\)/su, "the selected view is ink, never orange");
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
// swaps the row list for a theme-tinted hero and a calm card grid. The calendar view keeps the rows above.
test("cards view: a themed hero, then calm cards grouped as before, one link per card", () => {
  const hero = home.slice(home.indexOf("function EventHero("), home.indexOf("function EventCard("));
  const card = home.slice(home.indexOf("function EventCard("), home.indexOf("function EventRow("));
  // Hero: tinted from the event's own color by the contrast-safe function, ink card without a color.
  assert.match(home, /import \{ cardHeaderTheme, heroTheme \} from "\.\/event-card-theme";/u);
  assert.match(hero, /heroTheme\(event\.themeColor\)/u);
  assert.match(hero, /"--hero-bg": theme\.background, "--hero-quiet": theme\.quiet/u, "only computed hex reaches the style");
  assert.match(hero, /<section className=\{styles\.themeHero\}[^>]*aria-labelledby="console-live-event"/u);
  assert.match(hero, /<h3 id="console-live-event" className=\{styles\.heroName\}>/u, "the audit and assistive tech still find the running event by its heading");
  assert.match(hero, /운영 현황 열기/u);
  assert.match(hero, /participants\?status=PENDING/u, "the approval follow-up the running card had stays");
  assert.match(css, /\.themeHero\s*\{[^}]*min-height:\s*280px[^}]*var\(--hero-bg,\s*var\(--ink\)\)/su, "about 280px tall; no theme falls back to ink");
  assert.match(css, /\.heroMeta\s*\{[^}]*var\(--hero-quiet,/su, "the quiet line takes the computed solid color");
  assert.match(css, /\.themeHero\s*\{[^}]*radial-gradient\([^}]*var\(--brand\) 42%/su, "the existing orange glow stays");
  // Cards: band tinted by cardHeaderTheme, date tile overlapping, name, small stage pill, one date line.
  assert.match(card, /cardHeaderTheme\(event\.themeColor\)/u);
  assert.match(card, /"--card-band": theme\.background/u);
  assert.match(card, /<article className=\{styles\.card\}/u);
  assert.match(card, /<h4 className=\{styles\.cardName\}>\{event\.name\}<\/h4>/u, "h1 > h2 section > h3 group > h4 card");
  assert.match(card, /<StatusPill tone=\{STAGE_PILL_TONE\[tone\]\} size="sm" dot>\{stageLabel\}<\/StatusPill>/u);
  assert.match(card, /<StatusPill tone="ink" size="sm" className=\{styles\.cardRecency\}>/u, "today and tomorrow keep the ink pill");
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
  for (const sel of [".cardLink:focus-visible", ".cardAction:focus-visible", ".ghostTile:focus-visible"]) {
    assert.ok(css.includes(sel), `${sel} keeps a visible focus style`);
  }
  // Grid: 3 columns on wide screens, 2 on tablets, 1 on phones.
  assert.match(css, /\.cardGrid\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/su);
  assert.match(css, /@media \(min-width: 769px\) and \(max-width: 1099px\)\s*\{\s*\.cardGrid\s*\{[^}]*repeat\(2,/su);
  const phone = css.slice(css.indexOf("@media (max-width: 768px)"));
  assert.match(phone, /\.cardGrid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/su);
  assert.match(phone, /\.themeHero\s*\{[^}]*min-height:\s*220px/su, "shorter on phones, still tall");
  assert.match(phone, /\.heroFoot\s*\{[^}]*flex-direction:\s*column/su);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.card,\s*\.ghostTile\s*\{\s*transition:\s*none/su);
  // Groups keep their order and counts; the calendar keeps the old rows and card.
  const groups = ["<EventHero", "지금 챙길 행사", "다가오는 행사", "지난 행사"].map((t) => home.indexOf(t));
  assert.ok(groups.every((p) => p >= 0) && groups[0] < groups[1] && groups[1] < groups[2] && groups[2] < groups[3]);
  assert.match(home, /layout: "cards" \| "rows"/u);
  assert.match(home, /view === "calendar" \? "rows" : "cards"/u, "the calendar view keeps its row list");
});

test("one event only: a very light dashed tile under it, never orange, only for those who can create", () => {
  assert.match(home, /const soleEvent = view === "cards" && state\.events\.length === 1 && visibleEvents\.length === 1 && canCreate !== false;/u);
  assert.match(home, /\{soleEvent \? \([\s\S]*?className=\{styles\.ghostTile\} onClick=\{\(\) => setCreateOpen\(true\)\}[\s\S]*?새 행사\s*<\/button>/u, "the tile opens the same create dialog");
  assert.match(css, /\.ghostTile\s*\{[^}]*border:\s*2px dashed var\(--line\)/su);
  assert.match(css, /\.ghostTile\s*\{[^}]*min-height:\s*120px/su);
  const tile = css.slice(css.indexOf(".ghostTile {"), css.indexOf(".eventGrid {"));
  assert.doesNotMatch(tile, /--brand|--action-primary/u, "the toolbar's 새 행사 만들기 stays the one orange");
  assert.equal((home.match(/button-primary/g) || []).length, 1, "one primary on the page");
});
