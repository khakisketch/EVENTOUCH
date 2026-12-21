"use strict";

// 현장 전환 "다른 행사" (approved in design-review/event-switcher-options.html,
// proposal A) and the new-event summary column (design-review/create-event-improve.html,
// proposal C1). Source-only; the real switch and summary are exercised in the
// browser (see scripts/web-event-switcher-audit notes in the commit). Reopened 2026-11-20.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const DIR = path.join(__dirname, "..", "apps", "web", "app", "console");
const read = (...parts) => fs.readFileSync(path.join(DIR, ...parts), "utf8");
const page = read("console-ui", "ConsolePage.tsx");
const switcher = read("console-ui", "EventSwitcher.tsx");
const switcherCss = read("console-ui", "event-switcher.module.css");
const dialog = read("CreateEventDialog.tsx");
const homeCss = read("console-home.module.css");

// Reopened 2026-11-21 (owner: 행사 바꾸기를 메뉴로): the switcher left the event name row;
// the current-event card of the rail and of the phone drawer is the control.
const shell = read("ConsoleShell.tsx");

test("the event name row has no switcher; the rail card and the drawer card are the control", () => {
  assert.doesNotMatch(page, /EventSwitcher/);
  assert.match(page, /page\.scope === "event" && eventId\?\.trim\(\)/);
  assert.match(shell, /import EventSwitcher from "\.\/console-ui\/EventSwitcher";/);
  // 2026-12-21 owner: 메뉴를 codex 시안 8개로: the rail card moved into the top bar (variant "bar", the event name).
  assert.match(shell, /<EventSwitcher eventId=\{eventId\} pageId=\{currentPageId \?\? "overview"\} variant="bar" pending=\{switcherPending\} resetKey=\{pathname\}>/);
  assert.match(shell, /<EventSwitcher eventId=\{eventId\} pageId=\{currentPageId \?\? "overview"\} variant="drawer" pending=\{switcherPending\} resetKey=\{globalMenuOpen \? pathname : "closed"\}>\s*\{renderEventCard\(\)\}/);
});

test("the switcher loads the directory only when opened, never from an effect keyed to load state", () => {
  assert.match(switcher, /consoleFetch\("\/api\/console\/directory"/);
  assert.match(switcher, /const toggle = \(byKeyboard: boolean\) => \{[\s\S]*void loadEvents\(\);/);
  const effects = switcher.match(/useEffect\(\(\) => \{[\s\S]*?\}, \[[^\]]*\]\);/g) || [];
  assert.equal(effects.some((effect) => effect.includes("consoleFetch")), false, "no fetch inside an effect");
});

test("the switcher keeps the current menu page, marks the current event, and closes with Escape", () => {
  assert.match(switcher, /eventSwitchPageFor\(pageId\), event\.id\)/u, 'the switcher maps compose to the list before linking');
  assert.match(switcher, /aria-current=\{current \? "true" : undefined\}/);
  assert.match(switcher, /event\.key === "Escape"/);
  assert.match(switcher, /trigger\.current\?\.focus\(\)/);
  assert.match(switcher, /aria-label="행사 바꾸기"/);
});

test("the panel groups events by stage, searches only past six events, and opens inline in the drawer", () => {
  assert.match(switcher, /SEARCH_THRESHOLD = 6/);
  assert.match(switcher, /events\.length > SEARCH_THRESHOLD/);
  assert.match(switcher, /\["live", "진행 중"\], \["wait", "준비 중"\], \["end", "종료"\]/);
  assert.match(switcherCss, /\.panel\[data-variant="rail"\] \{[^}]*position: fixed;/);
  assert.match(switcherCss, /\.panel\[data-variant="drawer"\] \{[^}]*position: static;/);
});

// Rail C1 (2026-12-01): the list replaced the rail's triage list, so it carries the waiting counts.
test("each event is a card and one with approvals waiting says how many, except ended and archived ones", () => {
  assert.match(switcher, /const waiting = group\.key === "end" \? 0 : pending\?\.\[event\.id\] \?\? 0;/);
  assert.match(switcher, /\{waiting > 0 \? <span className=\{styles\.waiting\}>승인 대기 \{waiting\}<\/span> : null\}/);
  assert.match(switcher, /\{current \? <span className="sr-only">현재 행사<\/span> : null\}/);
  assert.match(switcherCss, /\.item \{[^}]*border: 1px solid var\(--line\);\s*border-radius: var\(--r-event-card\);/);
  assert.match(switcherCss, /\.item\[aria-current="true"\] \{\s*border-color: var\(--brand\);\s*background: var\(--brand-tint\);/);
  assert.match(switcherCss, /\.panel\[data-variant="rail"\] \{[^}]*width: min\(340px, calc\(100vw - 32px\)\);/);
  assert.match(switcher, />전체 행사 목록<NavLinkPending edge \/><\/Link>/);
  assert.match(switcherCss, /\.panel\[data-variant="rail"\] > \.groups \{[^}]*max-height: 480px;/u);
  assert.match(switcherCss, /\.panel\[data-variant="drawer"\] \.groups \{\s*max-height: none;/, 'closed-menu default: the list itself is not capped; the open state below gives it the drawer height');
});

// W13 (2026-12-02, owner): moving to another event is the whole task once the list is open on a phone, so the
// drawer folds everything under the card away and the list scrolls inside the remaining height.
test("the phone drawer folds its menu away while the event list is open and the list scrolls inside the drawer", () => {
  const css = fs.readFileSync(path.join(DIR, "..", "globals.css"), "utf8");
  assert.match(switcher, /data-variant=\{variant\} data-open=\{open \? "true" : "false"\}/, "the open state is on the root, so CSS :has() needs no lifted state");
  const drawerOpen = '\\.console-menu-event > \\[data-variant="drawer"\\]\\[data-open="true"\\]';
  assert.match(css, new RegExp(`\\.console-global-menu:not\\(\\[hidden\\]\\):has\\(${drawerOpen}\\) \\.console-rail-foot,\\s*\\.console-global-menu:not\\(\\[hidden\\]\\):has\\(${drawerOpen}\\) \\.console-menu-more,\\s*\\.console-menu-event:has\\(> \\[data-variant="drawer"\\]\\[data-open="true"\\]\\) > \\.console-menu-body \\{\\s*display: none;`), "narrow selectors, and a closed (hidden) drawer is never folded");
  assert.match(css, new RegExp(`\\.console-menu-scroll:has\\(${drawerOpen}\\) \\{\\s*display: flex;\\s*flex-direction: column;\\s*overflow: hidden;`));
  // M1/M3: the list closes with the drawer and on navigation, and opening puts focus on the card.
  assert.match(switcher, /resetKey\?: string;/);
  assert.match(switcher, /useEffect\(\(\) => \{\s*if \(panelRef\.current\?\.contains\(document\.activeElement\)\) trigger\.current\?\.focus\(\);\s*setOpen\(false\);\s*\}, \[resetKey\]\);/);
  assert.match(shell, /variant="drawer" pending=\{switcherPending\} resetKey=\{globalMenuOpen \? pathname : "closed"\}>/);
  assert.match(switcher, /if \(next\) trigger\.current\?\.focus\(\);/, "Safari and Firefox do not focus a button on click");
  assert.match(shell, /<div className="console-menu-body">\s*<EventMenuSearch[^>]*resultsId="mobile-event-menu-results" \/>\s*<div id="mobile-event-menu-results" className="console-menu-hubs">/, "search and tiles are one block");
  assert.match(switcherCss, /\.root\[data-variant="drawer"\]\[data-open="true"\] \.panel > \.groups \{\s*flex: 1 1 auto;\s*min-height: 0;\s*overflow-y: auto;/);
  // The card (it closes the list), Escape and choosing an event keep their focus-returning close.
  assert.match(switcher, /onClick=\{\(event\) => toggle\(event\.detail === 0\)\}/);
  assert.match(switcher, /event\.key === "Escape" && open/);
  assert.match(switcher, /onClick=\{current \? close : undefined\}/);
  // The rail popover is untouched: portal, fixed position, 480px cap.
  assert.match(switcher, /createPortal\(panel, document\.body\)/);
});

// W13 (option B, owner 2026-12-02): the current-event card is a box with a name of up to two lines, one line "stage dot,
// stage, date", the venue only as a tooltip, and a clearer chevron; 12px under it in the rail.
test("the current-event card is a box: name up to two lines, one stage-and-date line, 76px minimum, a clearer chevron, 12px below", () => {
  const css = fs.readFileSync(path.join(DIR, "..", "globals.css"), "utf8");
  const card = shell.slice(shell.indexOf("function renderEventCard"), shell.indexOf("/** Phone menu and desktop rail"));
  assert.match(card, /<span className="console-event-facts" title=\{eventMeta\?\.venue \? `장소: \$\{eventMeta\.venue\}` : undefined\}>/, "the venue is only the tooltip");
  assert.match(card, /<span className="nav-event-meta">\s*\{formatShortDate\(eventMeta\?\.date \?\? ""\)\}\s*<\/span>/, "the card shows the date only");
  assert.doesNotMatch(card, /eventMeta\?\.venue\]/, "no venue in the visible text");
  assert.match(css, /\.console-event-facts \{\s*display: flex;\s*min-width: 0;\s*align-items: center;/, "stage and date share one line");
  assert.match(css, /\.nav-event-meta::before \{\s*content: "·";/);
  assert.match(css, /\.console-event-name \{[^}]*font-size: var\(--body\);[^}]*white-space: normal;[^}]*-webkit-line-clamp: 2;\s*line-clamp: 2;/, "the name shows up to two lines before it is cut");
  assert.match(css, /\.console-event-name,\s*\.nav-event-meta \{[^}]*text-overflow: ellipsis;\s*white-space: nowrap;/);
  assert.match(css, /\.nav-event-card \{\s*margin-bottom: var\(--s3\);/, "12px between the card and the first menu row");
  assert.match(css, /\.console-sidebar \.side-nav > \.console-nav-root-item \{ flex: none; margin-bottom: var\(--s2\); \}/, "8px above the card");
  assert.match(css, /\.console-menu-event \{\s*display: grid;\s*min-width: 0;\s*gap: var\(--s3\);/, "drawer: 12px from the card to the search");
  assert.match(css, /\.console-menu-body \{\s*display: grid;\s*min-width: 0;\s*gap: var\(--s1\);/, "drawer: search to tiles is 12px (4 + the search's own 4 below it + the tiles' own 4)");
  assert.match(css, /\.nav-skeleton-card \{\s*height: 76px;/, "the loading placeholder is the card's minimum height");
  assert.match(switcherCss, /\.root\[data-variant="drawer"\] \.trigger \{\s*position: relative;\s*min-height: 76px;\s*padding: var\(--s3\) var\(--s4\);/);
  assert.match(switcherCss, /\.root\[data-variant="drawer"\] \.chevron \{\s*width: 10px;\s*height: 10px;/);
  assert.match(switcherCss, /\.root\[data-variant="rail"\] \.trigger:hover \.chevron,/);
  assert.match(switcherCss, /\.console-shell\[data-rail="collapsed"\]\) \.root\[data-variant="rail"\] \.trigger \{[^}]*width: 44px;\s*min-height: 44px;/, "the collapsed rail keeps its 44px dot");
});

test("new event dialog shows a summary column only on wide screens and keeps the form first", () => {
  assert.match(dialog, /wide=\{!isClientCreate\}/);
  assert.match(dialog, /<aside className=\{styles\.createSummary\} aria-label="만들어질 행사">/);
  const form = dialog.slice(dialog.indexOf('<ValidatedForm id={eventFormId}'));
  assert.ok(form.indexOf("styles.createMain") < form.indexOf("styles.createSummary"), "fields come before the summary");
  assert.match(dialog, /저장하면 기획 상태의 행사가 생깁니다\./);
});

test("summary CSS is hidden by default and only shown from 900px", () => {
  const base = homeCss.slice(homeCss.indexOf(".createSummary {"));
  assert.match(base.slice(0, 60), /display: none;/);
  const wide = homeCss.slice(homeCss.indexOf("@media (min-width: 900px)"));
  assert.match(wide, /\.createForm:has\(> \.createSummary\)/);
  assert.match(wide, /grid-template-columns: minmax\(0, 1fr\) 260px;/);
});

test("the rail popover reads against a white page: stepped edge, raised shadow, a hairline above the directory link (P1, 2026-12-08)", () => {
  const rail = switcherCss.match(/\.panel\[data-variant="rail"\] \{[^}]*\}/u)[0];
  assert.match(rail, /border: 1px solid color-mix\(in srgb, var\(--line\), var\(--line-strong\) 45%\);/u);
  assert.match(rail, /box-shadow: var\(--shadow-raised\);/u);
  assert.match(switcherCss, /\.panel\[data-variant="rail"\] \.all \{[^}]*border-top: 1px solid var\(--line\);/su);
  // The phone drawer's list and the event cards keep their own look.
  assert.match(switcherCss, /\.panel\[data-variant="drawer"\] \{\s*position: static;[^}]*border-radius: 0;\s*\}/u);
  assert.match(switcherCss, /\.item \{[^}]*border: 1px solid var\(--line\);/su);
  assert.match(switcherCss, /\.item\[aria-current="true"\] \{\s*border-color: var\(--brand\);\s*background: var\(--brand-tint\);/u);
});

test("keyboard opening moves focus into the rail list; leaving past either end returns to the card, never a trap (P2-1)", () => {
  assert.match(switcher, /onClick=\{\(event\) => toggle\(event\.detail === 0\)\}/);
  assert.match(switcher, /focusListOnReady\.current = next && byKeyboard && variant !== "drawer";/);
  assert.match(switcher, /const settled = open && \(load\.kind === "ready" \|\| load\.kind === "failed"\) \? load\.kind : null;/);
  assert.match(switcher, /if \(document\.activeElement !== trigger\.current\) return;\s*const panel = panelRef\.current;\s*\(settled === "failed" \? panel\?\.querySelector<HTMLElement>\("button"\) : panel\?\.querySelector<HTMLElement>\("input\[type=search\]"\) \?\? current \?\? panel\?\.querySelector<HTMLElement>\("a\[href\]"\)\)\?\.focus\(\);/, 'a first read that failed hands focus to 다시 시도');
  assert.match(switcher, /if \(event\.nativeEvent\.isComposing\) return;\s*if \(event\.key === "Escape" && open\)/, 'Escape during IME composition ends the composition, not the popover');
  assert.match(switcher, /event\.key !== "Tab" \|\| !open \|\| variant === "drawer" \|\| !panelRef\.current\?\.contains\(document\.activeElement\)/);
  assert.match(switcher, /event\.shiftKey \? document\.activeElement === stops\[0\] : document\.activeElement === stops\[stops\.length - 1\]\) \{ event\.preventDefault\(\); close\(\); \}/);
  assert.match(switcher, /event\.key === "Escape" && open\) \{ event\.preventDefault\(\); event\.stopPropagation\(\); close\(\); return; \}/);
});

test("every opening re-reads the directory; the list on screen stays, and only the latest answer counts (P2-5)", () => {
  assert.match(switcher, /const request = \+\+latestRequest\.current;\s*const refresh = load\.kind === "ready";\s*if \(!refresh\) setLoad\(\{ kind: "loading" \}\);/);
  assert.match(switcher, /if \(request !== latestRequest\.current\) return;\s*if \(events\) setLoad\(\{ kind: "ready", events \}\);\s*else if \(!refresh\) setLoad\(\{ kind: "failed" \}\);/);
  assert.match(switcher, /catch \{\s*if \(request === latestRequest\.current && !refresh\) setLoad\(\{ kind: "failed" \}\);/);
  assert.match(switcher, /if \(next && load\.kind !== "loading"\) void loadEvents\(\);/, 'a first read that failed still retries on reopen');
  // The current event is brought into view by scrolling the list only: no scrollIntoView, which would scroll the page.
  assert.doesNotMatch(switcher, /scrollIntoView/);
  assert.match(switcher, /list\.scrollTop -= box\.top - row\.top;[\s\S]*list\.scrollTop \+= row\.bottom - box\.bottom;/);
  assert.match(switcher, /<div ref=\{groupsRef\} className=\{styles\.groups\}>/);
});

test("the rail popover scrolls only its list; a pressable row answers hover (P2-3, P2-4)", () => {
  assert.match(switcherCss, /\.panel\[data-variant="rail"\] \{[^}]*display: flex;\s*flex-direction: column;\s*overflow: hidden;/su);
  assert.match(switcherCss, /\.panel\[data-variant="rail"\] > \.groups \{\s*flex: 0 1 auto;\s*min-height: 0;\s*max-height: 480px;/u);
  assert.match(switcherCss, /\.item:not\(\[aria-current="true"\]\):hover \{\s*border-color: var\(--line-strong\);/u);
  // The drawer's own list rules are untouched.
  assert.match(switcherCss, /\.panel\[data-variant="drawer"\] \.groups \{\s*max-height: none;/u);
});

test("the account popover has the same edge and lift as the event switcher popover (P2-2)", () => {
  const globals = fs.readFileSync(path.join(DIR, "..", "globals.css"), "utf8");
  assert.match(globals, /\.operator-menu \{\s*\/\*[^*]*\*\/\s*border: 1px solid color-mix\(in srgb, var\(--line\), var\(--line-strong\) 45%\);[^}]*box-shadow: var\(--shadow-raised\);/u);
});
