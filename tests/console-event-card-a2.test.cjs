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

// Reopened 2026-12-02 (V3.3 V14): the themed running-event hero (heroTheme, its glow and contrast search) is retired.
// The running event is the plain dark card; only the card band and the row's name tint still read the published color.
test("the themed hero is gone from the theme module and the stylesheet", () => {
  const source = fs.readFileSync(path.join(WEB, "app", "console", "event-card-theme.ts"), "utf8");
  assert.doesNotMatch(source, /heroTheme|HERO_|mixHex/u);
  assert.equal(theme.heroTheme, undefined);
  assert.doesNotMatch(read("app/console/console-home.module.css"), /\.themeHero|--hero-bg/u);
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
  assert.doesNotMatch(home, /setDuplicateSource|duplicateSource \?/u, "no per-card duplicate dialog remains");
});

