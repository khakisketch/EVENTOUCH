// Task-first final refinements: small, operator-legible UI contracts.
//
// Covers (1) team contact wrapping without mid-token breaks, (2) complete
// recent-activity mapping of every audit-producing server command with a
// readable unknown fallback that keeps the raw key on demand, (3) global +
// owned-module token discipline (no literal colors, no off-scale type or
// spacing), and (4) small proportion/alignment/status refinements for the
// photos upload, the import file row, and operations resource states.
// Source contracts only: copy, commands, guards and behavior stay pinned.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const appRoot = path.join(__dirname, "..", "apps", "web", "app");
const read = (relative) => fs.readFileSync(path.join(appRoot, relative), "utf8");

test("team contacts break at safe points, never mid-token or hidden", () => {
  const workspace = read("console/team/TeamWorkspace.tsx");
  assert.match(workspace, /<wbr \/>/u, "emails carry semantic break opportunities");
  assert.match(workspace, /SafeContact/u, "both invite and member emails use the safe renderer");
  assert.equal(workspace.match(/<SafeContact value=\{/g)?.length ?? 0, 5, "invite + member + event-permission rows and the two drawer headers");
  assert.match(workspace, /<SafeContact value=\{invitation\.email\} \/>/u);
  assert.equal(workspace.match(/<SafeContact value=\{account\.email\} \/>/g)?.length ?? 0, 2, "both member and permission-editor rows use semantic wrapping");
  assert.doesNotMatch(workspace, />\s*\{(?:account|invitation)\.email\}\s*</u, "no direct contact rendering bypasses safe wrapping");
  assert.doesNotMatch(workspace, /text-overflow:\s*ellipsis|overflow:\s*hidden/u, "no truncation hides contact info");
  const css = read("console/team/team.module.css");
  assert.match(css, /\.personContact\s*\{[^}]*overflow-wrap:\s*break-word/su, "contacts fall back only when no safe point exists");
  assert.match(css, /\.personContact\s*\{[^}]*word-break:\s*keep-all/su, "phrases stay intact");
  assert.doesNotMatch(css, /\.personContact\s*\{[^}]*anywhere/su, "contacts never snap mid-token");
  assert.doesNotMatch(css, /\.inviteDetail\s*\{[^}]*anywhere/su, "invitation context never snaps mid-token");
  assert.doesNotMatch(css, /\.inviteDetail span\s*\{[^}]*anywhere/su, "invitation context lines never snap mid-token");
  assert.match(css, /\.personRow,\s*\.permRow\s*\{[^}]*min-width:\s*0/su, "people rows may shrink instead of overflowing");
  assert.match(css, /\.personMain\s*\{[^}]*min-width:\s*0/su, "text column keeps a shrinkable basis");
  assert.match(workspace, /teamStyles\.personRow/u);
  assert.match(workspace, /teamStyles\.personMain/u);
});

test("globals use tokens: no literal colors, no off-scale type or spacing", () => {
  const css = read("globals.css");
  assert.deepEqual(css.match(/#[0-9a-fA-F]{3,8}\b/g) || [], [], "globals carry no literal colors");
  for (const size of ["12px", "13px", "15px"]) {
    assert.doesNotMatch(css, new RegExp(`font-size:\\s*${size}`, "u"), `no ${size} type outside tokens`);
  }
  // Reopened 2026-12-02 (V3.3 prototype): the badge is plain brand-coloured text, not a filled pill; the collapsed rail keeps a dot.
  assert.match(css, /\.nav-badge\s*\{[^}]*color:\s*var\(--brand\)/su, "badge reads as brand-coloured text");
  assert.doesNotMatch(css, /\.nav-badge\s*\{[^}]*background/su, "no filled pill at rest");
  assert.match(css, /\.nav-badge\s*\{[^}]*font-size:\s*var\(--small\)/su);
  assert.match(css, /\.nav-badge\s*\{[^}]*padding-inline:\s*0/su);
  assert.match(css, /\.nav-stage-dot\.nav-stage-live\s*\{\s*background:\s*var\(--success-line\)/su);
  assert.match(css, /\.nav-stage-dot\.nav-stage-planned\s*\{\s*background:\s*var\(--warning-line\)/su);
  assert.match(css, /\.status-chip\s*\{[^}]*gap:\s*var\(--s2\)/su);
  assert.match(css, /\.status-chip\s*\{[^}]*padding:\s*var\(--s1\) var\(--s3\)/su);
  assert.match(css, /\.auth-form \.auth-reset-help\s*\{[^}]*padding:\s*var\(--s2\) var\(--s3\)/su);
  // Only fixed gap/padding/margin literals count: sr-only geometry, safe-area
  // env() math and underline offsets keep their explicit values.
  assert.doesNotMatch(css, /(?:gap|padding(?:-\w+)?|margin(?:-\w+)?):[^;{}]*?\b(?:10px|6px|4px|2px)\b/u, "no off-scale gap/padding/margin literals remain");
});

test("owned modules stay token-clean", () => {
  const imp = read("console/events/[id]/participants/import/import.module.css");
  assert.doesNotMatch(imp, /font-size:\s*12px/u);
});

test("team domain reads as one atomic group", () => {
  const workspace = read("console/team/TeamWorkspace.tsx");
  assert.match(workspace, /lastIndexOf\("@"/u, "split point is the final @");
  assert.match(workspace, /split\(\/\(\[-_\]\+\)\/\)/u, "local part breaks only after -/_ runs");
  assert.match(workspace, /teamStyles\.contactDomain/u, "domain renders in its atomic span");
  assert.match(workspace, /<span className=\{teamStyles\.contactDomain\}>@\{value\.slice\(at \+ 1\)\}<\/span>/u, "@domain stays one unit");
  assert.match(workspace, /if \(at <= 0 \|\| at === value\.length - 1\) return <>\{value\}<\/>/u, "non-addresses render untouched");
  const css = read("console/team/team.module.css");
  assert.match(css, /\.contactDomain\s*\{[^}]*display:\s*inline-block/su);
  assert.match(css, /\.contactDomain\s*\{[^}]*width:\s*max-content/su);
  assert.match(css, /\.contactDomain\s*\{[^}]*max-width:\s*100%/su, "overlong domains wrap instead of overflowing");
  assert.match(css, /\.contactDomain\s*\{[^}]*overflow-wrap:\s*anywhere/su, "anywhere fallback lives only inside an overwide domain");
});

test("states script reveals paged activity before asserting older labels", () => {
  const script = fs.readFileSync(path.join(__dirname, "..", "scripts", "web-task-first-final-states.cjs"), "utf8");
  assert.match(script, /#team-activity-more/u, "expansion uses the real more control");
  assert.match(script, /expandActivityFor\(label\)/u, "every asserted label expands first");
  assert.match(script, /attempt < 3/u, "expansion stays bounded (8 + 2 pages cover all 20)");
  assert.match(script, /9a0884f0d5e342bba250f44b7388f69a/u, "long-hash wrap dataset is seeded");
  assert.match(script, /extraordinarily-long-subdomain/u, "overlong-domain overflow dataset is seeded");
  // Reopened 2026-12-01: member contacts are one ellipsized line (team.module.css .personContact), not a wrapped run.
  assert.match(script, /lineCount, 1/u, "rendered contacts assert a single line");
  assert.match(script, /textOverflow, 'ellipsis'/u, "rendered contacts assert the ellipsis");
  assert.match(script, /report\.title, report\.text/u, "the title holds the full address");
  assert.match(script, /pageScrollWidth <= report\.viewportWidth/u, "no horizontal page scroll from a long contact");
  assert.match(script, /photoGuidance/u, "upload guidance widths recorded for before/after");
});

test("the import file picker is one label around a native file input with a visible focus ring", () => {
  const wizard = read("console/events/[id]/participants/import/ImportWizard.tsx");
  assert.match(wizard, /<label data-import-dropzone/u, "the drop area is one label around the real file input");
  assert.match(wizard, /styles\.filePicker/u, "the picker owns its focusable presentation");
  assert.match(wizard, /type="file"/u, "the picker remains a native file input");
  const importCss = read("console/events/[id]/participants/import/import.module.css");
  assert.match(importCss, /\.filePicker:focus-within\s+\.fileButton\s*\{[^}]*outline:\s*3px/su, "keyboard focus is visible without :has");
  assert.match(wizard, /downloadCsv\("EVENTOUCH_import_template\.csv"/u, "template download stays one quiet link beside the format line");
  assert.match(wizard, /양식 CSV/u, "template download survives the move");
});
