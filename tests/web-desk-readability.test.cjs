"use strict";

// Desk readability and touch floor (점검 2026-11-28). Text that carries state, reason or
// who/when on the desk screens is read across a counter, so it is never smaller than
// --text-sm; and a 20px checkbox keeps a 44px operable row. Source-only; the visual
// check rides the real browser.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const OPS = "apps/web/app/console/events/[id]/operations";

const arrivalsCss = read("apps/web/app/staff/desk-arrivals.module.css");
const workCss = read("apps/web/app/staff/staff-event-work.module.css");
const statusCss = read("apps/web/app/staff/staff-status.module.css");
const entryCss = read(`${OPS}/entry-home.module.css`);

function rule(css, selector) {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `${selector} exists`);
  return css.slice(start, css.indexOf("}", start));
}

test("waiting-list row detail and state pill are at least --text-sm", () => {
  assert.match(rule(arrivalsCss, ".rowText small"), /font-size:\s*var\(--text-sm\)/u, "affiliation and time ago");
  assert.match(rule(arrivalsCss, ".pill"), /font-size:\s*var\(--text-sm\)/u, "출력 대기 / 도착 / 확인 필요 states");
});

test("the field and desk screens carry no state text under --text-sm", () => {
  for (const [name, css] of [["desk-arrivals", arrivalsCss], ["staff-event-work", workCss], ["staff-status", statusCss], ["entry-home", entryCss]]) {
    assert.doesNotMatch(css, /font-size:\s*var\(--text-xs\)/u, `${name}: no --text-xs`);
    assert.doesNotMatch(css, /font-size:\s*1[0-3]px/u, `${name}: no raw 10-13px`);
  }
});

test("desk toggles keep a 44px operable row", () => {
  for (const selector of [".sideToggle", ".barToggle"]) {
    assert.match(rule(workCss, selector), /min-height:\s*var\(--control-min-size\)/u, `${selector} label is a 44px row`);
  }
});
