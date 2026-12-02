// Settings workspace: one workbench page (event card plus intake/features
// panels, basics in a drawer), per-section save state, one-line scope note,
// and section-named draft-guard reasons. Source-contract test only (no
// build/server/npm test).
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { WORK_TABS } = require('./helpers/work-tabs.cjs');

const workspacePath = path.resolve(
  __dirname,
  "..",
  "apps",
  "web",
  "app",
  "console",
  "events",
  "[id]",
  "settings",
  "SettingsWorkspace.tsx"
);
const cssPath = path.resolve(
  __dirname,
  "..",
  "apps",
  "web",
  "app",
  "console",
  "events",
  "[id]",
  "settings",
  "settings.module.css"
);
const source = fs.readFileSync(workspacePath, "utf8");
const css = fs.readFileSync(cssPath, "utf8");

test("a one-line scope note states each tab saves only itself", () => {
  assert.match(source, /data-settings-scope-note/u);
  assert.match(source, /각 구역의 저장·게시·전환은 그 구역에만 적용됩니다/u);
  const noteLine = source
    .split("\n")
    .find((line) => line.includes("각 구역의 저장·게시·전환은 그 구역에만 적용됩니다"));
  assert.ok(noteLine, "scope note line must exist");
  assert.doesNotMatch(noteLine, /기본 정보·참가 접수·사용 기능·진행 단계/u, "the note does not repeat the visible tab labels");
  // V3.3 (2026-12-02): 참가 접수 moved to 참가자 › 신청 및 접수, so settings keeps three zones.
  for (const label of ["기본 정보", "운영 기능"]) {
    assert.ok(source.includes(label), `${label} remains discoverable as a section`);
  }
  assert.ok(source.includes("행사 단계"), "행사 단계 remains discoverable as the folded stage line");
});

test("each saving tab keeps its own success/failure line with a clock time", () => {
  for (const section of ["basics", "features"]) {
    assert.ok(
      source.includes(`data-settings-section-status={`) ||
        source.includes("data-settings-section-status"),
      `${section} status marker must exist`
    );
  }
  assert.match(source, /sectionStatusLine\(basicsStatus, "basics"\)/u);
  assert.match(source, /sectionStatusLine\(featuresStatus, "features"\)/u);
  // Status line renders message + HH:MM and announces politely.
  assert.match(source, /\{status\.message\} · \{status\.at\}/u);
  assert.match(source, /role="status"/u);
  assert.match(source, /formatClockNow/u);
  // Both outcomes land in place, not only in the page-top banner.
  assert.match(source, /sectionStatusSetter\(attempt\.section\)\(\{ kind: "success", message, \.\.\.stampNow\(\) \}\)/u);
  // The footer shows the most recent result. `at` has minute resolution, so recency is decided by a monotonic order
  // number: a 기본 정보 저장 made seconds after a 운영 기능 저장 must replace it, not lose a same-minute tie.
  assert.match(source, /function stampNow\(\)[\s\S]*?sectionStatusOrder \+= 1;[\s\S]*?return \{ at: formatClockNow\(\), order: sectionStatusOrder \};/u);
  assert.match(source, /status\.order >= latest\.order/u);
  assert.doesNotMatch(source, /status\.at >= latest\.at/u);
  assert.match(source, /kind: "error", message/u);
  // The page-top feedback strip is retained (no silent removal). Every
  // section is visible on the single page, so the banner no longer hides
  // per-tab failures; only the inline consent error stays local.
  assert.match(source, /\{failure && failure\.field !== "serverUnsupported" \? <ConsoleFeedback kind="error"/u);
  // The old-server error remains actionable by the save button and is
  // announced there once rather than repeated at the top and footer.
  assert.match(source, /role=\{status\.kind === "error" && failure\?\.field === "serverUnsupported" \? "alert" : "status"\}/u);
  assert.match(source, /failure\.field === "serverUnsupported" \? null/u);
  assert.match(source, /\{notice \? <ConsoleFeedback kind="success"/u);
  // Tab saves thread their section through the shared command runner.
  assert.match(source, /"기본 정보를 저장했습니다\.", "basics"/u);
  assert.match(source, /"운영 기능 설정을 저장했습니다\.", "features"/u);
});

test("settings is one workbench page; only the folded 행사 단계 line discloses", () => {
  // The old ConsoleSectionNav anchor list, the left contents list (SettingsToc) and the
  // tab strip are gone; one column owns the zones (event card, intake and
  // features panels, basics in a drawer). Reopened 2026-12-01: the stage block is one
  // folded line (`details[data-settings-collapse="stage"]`, the hook EventCloseReturn opens)
  // after the features panel; the attendee-page disclosure is gone.
  // Reopened 2026-12-02 (V3.3 V35): 행사 설정 is three underline tabs 「기본 정보 | 운영 기능 | 진행 단계」 in the page header (the shared
  // ConsoleSectionNav tabs frame); the old #settings-* anchors and closeStep still land on their section by opening its tab.
  assert.match(source, /<ConsoleSectionNav mode="tabs" variant="switch"/u);
  for (const label of ['label: "기본 정보"', 'label: "운영 기능"', 'label: "진행 단계"']) assert.ok(WORK_TABS.includes(label), `settings tab ${label} (shared definition)`);
  assert.match(source, /SETTINGS_WORK_TABS\.tabs\.map\(\(tab\) => \(\{\s*\.\.\.tab,\s*mark:/u, 'the tabs come from the shared definition, with the unsaved marks');
  assert.match(source, /titleSwitch=\{settingsTabs\}/u, 'the tabs are drawn while loading and failed too');
  assert.doesNotMatch(source, /SettingsToc/u);
  assert.equal((source.match(/data-settings-collapse="stage"/gu) || []).length, 1);
  assert.doesNotMatch(source, /role="tablist"/u);
  assert.doesNotMatch(source, /role="tabpanel"/u);
  assert.doesNotMatch(source, /hidden=\{activeTab !==/u);
  for (const label of ["기본 정보", "운영 기능"]) {
    assert.ok(source.includes(label), `section label missing: ${label}`);
  }
  assert.ok(source.includes("행사 단계"), "stage label missing from the folded stage line");
  assert.doesNotMatch(source, /label: "참가자 페이지"/u);
  // Deep-link anchors survive for the three zones (a stale #settings-intake follows the moved section).
  for (const id of ["settings-basics", "settings-features", "settings-stage"]) {
    assert.ok(source.includes(id), `deep-link anchor missing: ${id}`);
  }
  // Basics editing lives in a drawer; the card opens it.
  assert.match(source, /<ConsoleDialog/u);
  assert.match(source, /presentation="drawer"/u);
  assert.match(source, /title="기본 정보"/u);
  // Stage keeps its existing behavior (inside the folded line now), with the full
  // five-stage timeline ahead of the transition control.
  assert.match(source, /submitStageTransition/u);
  assert.match(source, /<StageTransitionConfirmation/u);
  assert.match(source, /stageTimeline/u);
  assert.match(source, /aria-label="전체 진행 단계"/u);
  assert.match(source, /aria-current=\{isCurrent \? "step" : undefined\}/u);
  assert.match(source, /STAGE_ORDER\.map\(\(stage\)/u);
  // Page order follows the preparation flow: card, then intake, then features, then the folded stage line.
  const featuresAt = source.indexOf('id="panel-settings-features"');
  const stageAt = source.indexOf('id="panel-settings-stage"');
  assert.ok(featuresAt > 0 && !source.includes('id="panel-settings-intake"'), "the intake panel moved to 참가자 › 신청 및 접수");
  assert.ok(stageAt > featuresAt, "stage lives in the folded line after the features panel");
  assert.ok(source.indexOf("data-settings-collapse=\"stage\"") < stageAt && stageAt < source.indexOf("현황으로 돌아가기"), "the fold wraps the stage panel and precedes the return footer");
});

test("the 참가자 화면 disclosure is gone: the page has its own rail item", () => {
  // Reopened 2026-12-01: 참가자 화면 is a rail page (꾸미기·게시), so settings no longer repeats it.
  assert.doesNotMatch(source, /settings-page/u);
  assert.doesNotMatch(source, /pageDisclosure|pagePublishedAt|pageDraftVersion|참가자 화면으로 이동/u);
  assert.match(source, /현황으로 돌아가기/u);
});

test("the existing draft-guard passage names the dirty sections", () => {
  assert.match(source, /useConsoleDraftGuard\(/u);
  assert.match(source, /SETTINGS_SECTION_LABEL/u);
  assert.match(source, /dirtySectionNames/u);
  assert.match(source, /기본 정보/u);
  assert.match(source, /사용 기능/u);
  assert.equal(
    (source.match(/useConsoleDraftGuard\(/g) || []).length,
    1,
    "draft guard stays on its single existing passage"
  );
  assert.match(source, /페이지를 떠나면 사라집니다/u);
  // No tabs to switch: every section is mounted and visible, so a dirty form
  // can never hide behind another tab. Dirty sections carry a visible mark
  // next to their own save action.
  assert.match(source, /저장 안 됨|저장 안 된 변경/u);
  for (const flag of ["basicsDirty", "featuresDirty"]) {
    assert.ok(source.includes(`${flag} ? (`), `${flag} shows its own in-form unsaved label`);
  }
  assert.equal(
    (source.match(/styles\.unsavedTag/g) || []).length,
    3,
    "each of the two saving forms labels its own dirty state, plus the event card mirrors basics"
  );
});

test("workbench and status styles reuse existing tokens and keep 44px targets", () => {
  assert.match(css, /\.scopeNote/u);
  assert.match(css, /\.sectionStatus/u);
  assert.match(css, /\.eventCard \{/u);
  assert.match(css, /\.workPanels \{/u);
  assert.match(css, /\.featureRow \{/u);
  assert.match(css, /\.featureHint \{/u);
  assert.match(css, /\.sectionFlash \{/u);
  assert.match(css, /\.unsavedTag \{/u);
  assert.match(css, /\.stageTimeline \{/u);
  assert.match(css, /\.stageFold \{/u);
  assert.match(css, /\.settingsFooter \{/u);
  assert.match(css, /min-height: 44px/u);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}/u);
  assert.doesNotMatch(css, /rgb\(/u);
});

test("no server contract, permission, or API surface changes", () => {
  // Reads go through the shared transport (consoleFetch, any quote style);
  // the event read is the scoped bootstrap and the client list comes from
  // the directory. Writes keep the same command endpoint.
  const fetched = [...source.matchAll(/(?:consoleFetch|fetch)\(\s*[`"']([^`"']+)["`']/ug)].map((match) =>
    match[1].replace(/\$\{[^}]*\}/g, ":param")
  );
  assert.ok(fetched.length > 0, "expected fetch calls to audit");
  const allowed = new Set([
    "/api/auth/me",
    "/api/events/:param/bootstrap",
    "/api/console/directory",
    "/api/events/:param/commands",
    "/api/events/:param/command-receipts/:param",
  ]);
  for (const url of fetched) {
    assert.ok(allowed.has(url), `unexpected API surface: ${url}`);
  }
  assert.ok(fetched.includes("/api/events/:param/bootstrap"), "scoped event read is present");
  assert.ok(fetched.includes("/api/console/directory"), "client list comes from the directory");
  assert.match(source, /command-receipts\/\$\{encodeURIComponent\(attempt\.commandId\)\}`, \{ cache: "no-store" \}/u);
  assert.doesNotMatch(source, /(?:consoleFetch|fetch)\("\/api\/bootstrap"/u, "no full bootstrap read remains");
  for (const url of fetched) {
    assert.ok(allowed.has(url), `unexpected API surface: ${url}`);
  }
  // The commands are the same three; they may travel positionally or as a
  // payload field, so the contract pins the names, not the call shape.
  assert.match(source, /"event\.update"/u);
  assert.match(source, /"event\.features"/u);
  assert.match(source, /"event\.stage"/u);
  assert.match(source, /const payload = \{ stage: nextStage \}/u);
});
