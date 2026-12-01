// Event-card A2 contract: soft-tinted header, published-only theme,
// duplication inside the create dialog. Helper behavior executes for real
// (Node 24 type-strips the TS module); component wiring is pinned by
// source so refactors keep the contract without rendering mocks.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const WEB = path.join(__dirname, "..", "apps", "web");
const theme = require(path.join(WEB, "app", "console", "event-card-theme.ts"));

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), "utf8");
}

// --- 1. Published-only read: no draft leak, no new fetch -------------------

test("only a published style with a publish marker yields a color", () => {
  const published = (bg) => ({
    pageExperience: {
      publishedAt: "2026-10-20T09:00:00.000Z",
      published: { homeStyle: { backgroundColor: bg } },
    },
  });
  assert.equal(theme.readPublishedCardColor(published("#b9def0")), "#B9DEF0");
  // Draft-only, never-published, and missing markers all fall back.
  assert.equal(theme.readPublishedCardColor({ pageExperience: { draft: { homeStyle: { backgroundColor: "#123456" } } } }), null);
  assert.equal(theme.readPublishedCardColor({ pageExperience: { published: { homeStyle: { backgroundColor: "#123456" } } } }), null);
  assert.equal(theme.readPublishedCardColor({ pageExperience: { publishedAt: "", published: { homeStyle: { backgroundColor: "#123456" } } } }), null);
  assert.equal(theme.readPublishedCardColor({ pageExperience: { publishedAt: "2026-10-20T09:00:00.000Z", published: { homeStyle: { backgroundColor: "#123456" } } } }), "#123456");
  // STAFF projections carry no pageExperience at all.
  assert.equal(theme.readPublishedCardColor({ participants: [] }), null);
  assert.equal(theme.readPublishedCardColor(null), null);
});

test("invalid or malicious colors never become theme output", () => {
  const published = (bg) => ({
    pageExperience: { publishedAt: "2026-10-20T09:00:00.000Z", published: { homeStyle: { backgroundColor: bg } } },
  });
  for (const bad of ["red", "#fff", "#12345G", "javascript:alert(1)", "", null, 123, "#B9DEF0;behavior:url(x)"]) {
    assert.equal(theme.readPublishedCardColor(published(bad)), null, JSON.stringify(bad));
    assert.equal(theme.cardHeaderTheme(bad), null, JSON.stringify(bad));
  }
  assert.equal(theme.cardHeaderTheme(null), null);
});

// --- 2. Pale tint + 4.5:1-safe date ink -------------------------------------

test("published colors resolve to a pale tint with readable date text", () => {
  const vectors = ["#B9DEF0", "#111318", "#FFFFFF", "#E76D26", "#000000", "#1A7A4C", "#FFD23F"];
  for (const bg of vectors) {
    const resolved = theme.cardHeaderTheme(bg);
    assert.ok(resolved, bg);
    assert.match(resolved.background, /^#[0-9A-F]{6}$/, `${bg} tint is plain hex`);
    // Themed headers always use neutral ink: operator colors never combine
    // with unrelated brand-orange text. Only the default soft fallback keeps
    // the brand-text date line.
    assert.equal(resolved.color, "#111318", `${bg} uses neutral ink`);
    const ratio = theme.contrastRatio(resolved.color, resolved.background);
    assert.ok(ratio >= 4.5, `${bg} tint ${resolved.background} reaches ${ratio.toFixed(2)}:1`);
  }
});

test("tint mixes 15% of the published color over white", () => {
  assert.equal(theme.tintAgainstWhite("#000000"), "#D9D9D9");
  assert.equal(theme.tintAgainstWhite("#FFFFFF"), "#FFFFFF");
  assert.equal(theme.tintAgainstWhite("#B9DEF0"), "#F5FAFD");
});

test("themed headers use neutral ink; only the default soft keeps brand text", () => {
  assert.equal(theme.cardHeaderTheme("#B9DEF0").color, "#111318");
  assert.equal(theme.cardHeaderTheme("#E76D26").color, "#111318");
  assert.equal(theme.cardHeaderTheme("#000000").color, "#111318");
});

test("default soft surface keeps brand-text date text readable", () => {
  const ratio = theme.contrastRatio("#1438A8", "#E8EDFF");
  assert.ok(ratio >= 4.5, `fallback pairing reaches ${ratio.toFixed(2)}:1`);
});

// --- 2b. Running-event hero: white text clears 4.5:1 for ANY theme color ------

const HERO_COLORS = [
  "#FFF6CC", "#E8F4FF", "#FFFFFF", "#F5F5F5", "#FFD23F", "#B9DEF0", "#FDEEE4",
  "#2D5BE3", "#E76D26", "#1A7A4C", "#FF0000", "#00FF00", "#00FFFF", "#FFFF00", "#7A1F3D", "#000000",
];

test("hero search aims above the 4.5 minimum so rounding and compositing cannot land under it (review L6)", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "apps", "web", "app", "console", "event-card-theme.ts"), "utf8");
  assert.match(source, /export const HERO_MIN_CONTRAST = 4\.5;/u);
  assert.match(source, /const HERO_SEARCH_CONTRAST = 4\.6;/u);
  assert.match(source, /contrastRatio\(WHITE, surface\) >= HERO_SEARCH_CONTRAST/u);
  assert.match(source, /contrastRatio\(quiet, surface\) >= HERO_SEARCH_CONTRAST/u);
});

test("hero paint keeps white text and the quiet line at 4.5:1 on every surface, for any color", () => {
  const glow = (background) => theme.mixHex(theme.HERO_BRAND, background, theme.HERO_GLOW_ALPHA);
  for (const color of HERO_COLORS) {
    const hero = theme.heroTheme(color);
    assert.ok(hero, `${color} always yields a hero paint`);
    assert.match(hero.background, /^#[0-9A-F]{6}$/, `${color} background is plain hex`);
    assert.match(hero.quiet, /^#[0-9A-F]{6}$/, `${color} quiet line is plain hex`);
    const surfaces = [hero.background, glow(hero.background)];
    surfaces.push(theme.mixHex("#FFFFFF", surfaces[0], theme.HERO_CHIP_ALPHA), theme.mixHex("#FFFFFF", surfaces[1], theme.HERO_CHIP_ALPHA));
    for (const surface of surfaces) {
      const white = theme.contrastRatio("#FFFFFF", surface);
      assert.ok(white >= 4.5, `${color}: white on ${surface} is ${white.toFixed(2)}:1`);
    }
    for (const surface of surfaces.slice(0, 2)) {
      const quiet = theme.contrastRatio(hero.quiet, surface);
      assert.ok(quiet >= 4.5, `${color}: quiet ${hero.quiet} on ${surface} is ${quiet.toFixed(2)}:1`);
    }
  }
});

test("hero keeps the theme where it can and gives ground to pale colors", () => {
  assert.equal(theme.heroTheme("#2D5BE3").themeShare, 0.6, "a deep blue keeps the mockup's 60% theme share");
  assert.ok(theme.heroTheme("#FFF6CC").themeShare < 0.6, "a pale yellow gets more ink");
  assert.ok(theme.heroTheme("#E8F4FF").themeShare < 0.6, "a pale blue gets more ink");
  assert.notEqual(theme.heroTheme("#2D5BE3").background, theme.HERO_BASE_INK);
  assert.equal(theme.heroTheme("#2d5be3").background, theme.heroTheme("#2D5BE3").background, "case does not matter");
});

test("hero falls back to the plain ink card without a valid color", () => {
  for (const bad of [null, "", "red", "#fff", "#12345G", "javascript:alert(1)", "#B9DEF0;behavior:url(x)"]) {
    assert.equal(theme.heroTheme(bad), null, JSON.stringify(bad));
  }
});

test("hero constants match the stylesheet that paints the glow and chip", () => {
  const tokens = fs.readFileSync(path.join(WEB, "app", "tokens.css"), "utf8");
  assert.equal(/--brand:\s*(#[0-9A-Fa-f]{6})/.exec(tokens)[1].toUpperCase(), theme.HERO_BRAND, "glow color is the --brand token");
  const css = read("app/console/console-home.module.css");
  assert.match(css, new RegExp(`color-mix\\(in srgb, var\\(--brand\\) ${Math.round(theme.HERO_GLOW_ALPHA * 100)}%, transparent\\)`, "u"), "glow opacity matches HERO_GLOW_ALPHA");
  assert.match(css, new RegExp(`\\.liveKicker \\{[^}]*color-mix\\(in srgb, var\\(--paper\\) ${Math.round(theme.HERO_CHIP_ALPHA * 100)}%`, "u"), "chip opacity matches HERO_CHIP_ALPHA");
});

// --- 3. Card wiring: one entry link, published theme, no per-card fetch ------


test("directory maps the published theme from the same directory read", () => {
  const home = read("app/console/ConsoleHome.tsx");
  // The lightweight directory (not the full bootstrap) carries the
  // server-published card color per event; the client never derives it from
  // workspaces, so drafts cannot leak onto cards by construction.
  assert.match(home, /consoleFetch\("\/api\/console\/directory"/u);
  assert.match(home, /typeof event\.themeColor === "string" && \/\^#\[0-9a-f\]\{6\}\$\/i\.test\(event\.themeColor\)/u);
  assert.doesNotMatch(home, /readPublishedCardColor\(workspaces\[event\.id\]\)/u, "no workspace-derived card color remains");
  assert.doesNotMatch(home, /workspaces\[event\.id\]/u, "cards read directory summaries, not workspaces");
  assert.match(home, /themeColor,/u);
  assert.match(home, /duplicateSources=\{state\.events\.map/u, "create dialog receives permission-available sources");
  assert.doesNotMatch(home, /setDuplicateSource|duplicateSource \?/u, "no per-card duplicate dialog remains");
});

// --- 4. Dialog: duplication inside, fastest new-event path by default -------

test("create dialog offers new-first with a stage-labeled source select", () => {
  const dialog = read("app/console/CreateEventDialog.tsx");
  assert.match(dialog, /만들기 방식/u);
  assert.match(dialog, /새로 만들기/u);
  assert.match(dialog, /기존 행사 복제/u);
  assert.match(dialog, /id="create-source"/u);
  assert.match(dialog, /eventStageLabel\(candidate\.stage\)/u, "source list stays stage-labeled");
  assert.match(dialog, /className=\{styles\.modeGroup\}/u, "mode radios keep the compact 20px voice");
  assert.match(dialog, /복제할 원본 행사를 선택하세요/u, "copy without a source never leaves the dialog");
  assert.match(dialog, /effectiveDuplicate \? \{\} : \{ clientId/u, "chosen source reuses the duplicate payload shape");
  assert.match(dialog, /\/duplicate`/u, "chosen source posts to the existing duplicate endpoint");
  assert.match(dialog, /입력한 행사 정보가 있습니다\. 만들기 방식을 바꾸면/u, "mode switches ask before touching a typed draft");
  assert.match(dialog, /원본 ".*의 정보로 입력 내용이 바뀝니다/u, "source switches ask before replacing fields");
  assert.match(dialog, /duplicateSources\?: DuplicateCandidate\[\]/u);
  // In-flight and unresolved writes lock the transitions synchronously:
  // replacing the payload must never orphan the pending receipt.
  assert.match(dialog, /function transitionBlocked\(\)/u);
  assert.match(dialog, /submitGateRef\.current \|\| submitting \|\| clientWriteRef\.current \|\| clientSaving/u);
  assert.match(dialog, /if \(commandIdRef\.current\) return "receipt-event"/u);
  assert.match(dialog, /if \(pendingClientRef\.current\) return "receipt-client"/u);
  assert.match(dialog, /function guardTransition\(\): boolean/u);
  assert.match(dialog, /if \(!guardTransition\(\)\) return;/u);
  assert.match(dialog, /같은 요청으로 다시 시도해 결과를 확인한 뒤에 바꾸세요/u, "locked transitions point at the same-request retry");
  assert.match(dialog, /<fieldset className=\{styles\.modeGroup\} disabled=\{submitting \|\| clientSaving \|\| eventUncertain \|\| checkingResult\}>/u);
  assert.match(dialog, /id="create-source"[\s\S]*?disabled=\{submitting \|\| clientSaving \|\| eventUncertain \|\| checkingResult\}/u);
  assert.match(dialog, /\{modeNotice \? <p role="alert">\{modeNotice\}<\/p> : null\}/u);
});
