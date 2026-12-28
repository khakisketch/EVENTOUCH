"use strict";

// Field operations (현장 운영) composition, approved 2026-11-14 (design-review
// operations-options.html, scene A3). Reopened 2026-11-19 by the owner: rows carry
// a kind tile and the gap list is amber. Reopened 2026-11-20 (owner approved
// proposal C, design-review/onsite-ux-proposal.html): the screen is renamed
// 출입 관리 and reads as three steps (desks, staff on duty, scanning on the staff
// phone) with booths optional; the 전광판 출력 block and the two-card KPI strip are
// gone (the display moved to 현장 모드, big-number strips stay off work screens).
// Reopened 2026-11-24 (owner: 진행 중 데스크 보드): while the event is LIVE the page opens on a
// desk board (one card per desk) and the three setup steps fold to one line; before and
// after the event the three numbered steps are unchanged.
// Source-only except the desk-board arithmetic, which runs the real module.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("../apps/web/node_modules/typescript");

function loadDeskBoard() {
  const source = fs.readFileSync(path.join(__dirname, "..", "apps", "web", "lib", "desk-board.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const sandbox = { exports: {}, module: { exports: {} } };
  vm.runInNewContext(js, { ...sandbox, Intl, Date }, { filename: "desk-board.ts" });
  return sandbox.exports;
}

test("desk board counts follow the entry-count rules of 운영 현황", () => {
  const { deskBoardStats, cancelledParticipantIds, processedAgo } = loadDeskBoard();
  const desks = [{ id: "d1", action: "IN" }, { id: "d2", action: "IN" }, { id: "d3", action: "OUT" }];
  const at = (minutes) => new Date(Date.UTC(2026, 10, 24, 5, 0) + minutes * 60000).toISOString();
  const checks = [
    { id: "c1", participantId: "p1", action: "IN", deskId: "d1", at: at(1) },
    { id: "c2", participantId: "p1", action: "IN", deskId: "d1", at: at(5) }, // same person twice at one desk: one person
    { id: "c3", participantId: "p2", action: "IN", deskId: "d1", at: at(9), corrected: true }, // corrected away: not counted, not "last"
    { id: "c4", participantId: "p3", action: "IN", deskId: "d1", at: at(3) },
    { id: "c5", participantId: "p4", action: "IN", deskId: "d1", at: at(4) }, // cancelled participant
    { id: "c6", participantId: "p1", action: "OUT", deskId: "d1", at: at(7) }, // an exit is the last processing, not an entry
    { id: "c7", participantId: "p5", action: "IN", deskId: "d2", at: at(2) },
    { id: "c8", participantId: "p5", action: "OUT", deskId: "d3", at: at(8) },
    { id: "c9", participantId: "p6", action: "IN", deskId: "gone", at: at(9) }, // no such desk
    { id: "", participantId: "p7", action: "IN", deskId: "d2", at: at(9) }, // no id: not a usable record
  ];
  const cancelled = cancelledParticipantIds([{ id: "p4", status: "CANCELLED" }, { id: "p1", status: "APPROVED" }]);
  assert.deepEqual([...cancelled], ["p4"]);
  const stats = deskBoardStats(checks, true, desks, cancelled);
  assert.equal(stats.available, true);
  assert.deepEqual(JSON.parse(JSON.stringify(stats.byDesk.d1)), { count: 2, lastAt: at(7) });
  assert.deepEqual(JSON.parse(JSON.stringify(stats.byDesk.d2)), { count: 1, lastAt: at(2) });
  assert.deepEqual(JSON.parse(JSON.stringify(stats.byDesk.d3)), { count: 1, lastAt: at(8) }, "an exit desk counts exits");
  assert.deepEqual(JSON.parse(JSON.stringify(deskBoardStats([], true, desks).byDesk.d1)), { count: 0, lastAt: null });

  // Unreadable records never become numbers.
  assert.deepEqual(JSON.parse(JSON.stringify(deskBoardStats(checks, false, desks))), { available: false });
  assert.deepEqual(JSON.parse(JSON.stringify(deskBoardStats(undefined, true, desks))), { available: false });
  assert.deepEqual(JSON.parse(JSON.stringify(deskBoardStats([...checks, "broken"], true, desks))), { available: false });

  // "방금", "N분 전", "N시간 전", then a clock time.
  const now = Date.parse(at(0)) + 3 * 60 * 60000;
  assert.equal(processedAgo(new Date(now - 20000).toISOString(), now), "방금");
  assert.equal(processedAgo(new Date(now + 60000).toISOString(), now), "방금", "a clock a little ahead never shows a negative age");
  assert.equal(processedAgo(new Date(now - 5 * 60000).toISOString(), now), "5분 전");
  assert.equal(processedAgo(new Date(now - 125 * 60000).toISOString(), now), "2시간 전");
  assert.match(processedAgo(new Date(now - 7 * 3600000).toISOString(), now), /^\d{2}:\d{2}$|^\d+\. \d+\. \d{2}:\d{2}$|^\d+월 \d+일 \d{2}:\d{2}$/u);
  assert.equal(processedAgo(null, now), null);
  assert.equal(processedAgo("not a date", now), null);
});

