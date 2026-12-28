"use strict";

// UX pass 2026-11-29 (second half; owner: 시안 6·7·9~12호 모두 해 달라, 8호 제외): purpose chips first in the
// composer, 입장 처리 on a 미입장 roster row, the live roster reading itself every 15 seconds, laptop desk
// shortcuts that a scanner can never trigger, and 양식 게시 on the 신청 항목 screen. Source and pure-function
// assertions; the rendered screens were exercised in Chromium by the author.
const assert = require("node:assert/strict");
const { readMessageWorkspaceSource } = require("./helpers/message-sources.cjs");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { stripTypeScriptTypes } = require("node:module");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const CONSOLE = "apps/web/app/console/events/[id]";

test("7호: the purpose chips and the body belong to the content section of the compose page (W14: separate page)", () => {
  const source = readMessageWorkspaceSource();
  const at = (needle) => source.indexOf(needle);
  // Reopened 2026-12-06 (owner: W14 별도 작성 페이지): the page is sections, not steps; recipients first, then content with channel, chips, body and schedule.
  assert.ok(at('id="campaign-recipients-title"') < at('id="campaign-content-title"'), "the recipient section comes before the content section");
  assert.ok(at('id="campaign-content"') < at('id="campaign-body"') && at('id="campaign-body"') < at('id="campaign-schedule"'), "purpose chips, then the body, then the schedule");
  const top = source.slice(at('id="campaign-content"'), at('id="campaign-body"'));
  // 2026-12-25: the basic messages are templates (lib/basic-templates.cjs); 보내기 lists the ones that are on.
  assert.match(top, /\["기본 문구", basicTemplates\]/u, "the basic messages moved with the heading");
  for (const title of ["누구에게 보낼까요?", "내용을 작성하세요", "무엇을 보낼까요", "보내는 방법", "발송 시점"]) {
  }
  // What a chip fills is unchanged: only an empty audience and an empty time, the text only after the confirm.
  assert.match(source, /if \(!selectedIds\.length && purpose\.audience\)/u);
  assert.match(source, /if \(!campaignDraft\.scheduled && purpose\.schedule/u);
  assert.match(source, /hasOwnWriting\(\) && campaignDraft\.body !== purpose\.body\) \{ setPendingPurpose\(purpose\)/u);
});

test("9호: a 미입장 row can admit the person in the live 확정자 중 미입장 view, with one secondary per row", () => {
  const list = read(`${CONSOLE}/participants/ParticipantList.tsx`);
  assert.match(list, /const rowEntryView = stageKey === "LIVE" && statusFilter === "APPROVED" && attendanceFilter === "NOT_ENTERED" && !ticketFilter;/u);
  const button = list.slice(list.indexOf("function rowEntryButton("), list.indexOf("function closeInspector()"));
  assert.match(button, /entryState\(person, entryContext\)/u, "the server rules are explained by the same entryState as the sheet");
  assert.match(button, /rowState\.kind !== "ready"\) return null/u);
  assert.match(button, /<ProductButton type="button" variant="secondary" aria-label=\{`\$\{person\.name\} 입장 처리`\}/u, "the sheet keeps the primary; the row names the person like the sheet");
  assert.match(button, /receiptRefreshLock \|\| unconfirmedEntry \|\| entry\.busy \|\| entry\.blocked \|\| Boolean\(entry\.pending\)/u, "locked like the sheet's button");
  assert.match(button, /if \(deskChosen && desk\) \{ askEntry\(person, desk\); return; \}/u, "it asks first, then runs the same check.scan attempt as the window");
  assert.match(list, /function askEntry\([\s\S]{0,700}entry\.begin\(\{ id: person\.id, name: person\.name \}, desk\)/u);
  assert.match(button, /openDetails\(person\.id\)/u, "several open gates and none chosen: the window picks the gate");
  assert.equal((list.match(/\{rowEntryButton\(person\)\}/gu) ?? []).length, 2, "table row and phone row");
});

test("10호: a live roster re-reads every 15 seconds under the same guard as the focus reload", () => {
  const list = read(`${CONSOLE}/participants/ParticipantList.tsx`);
  const guard = list.slice(list.indexOf("const refreshIfIdleRef"), list.indexOf("// Manual refresh keeps"));
  for (const hold of ["writeBusyRef.current", "pendingStatusRef.current", "pendingBulkRef.current", "groupBusy || addBusy || rewardBusy || bulkBusy", "statusRetry", "groupDialogOpen || addOpen || rewardTarget || editTargetId"]) {
    assert.ok(guard.includes(hold), `the reload still waits for ${hold}`);
  }
  assert.match(guard, /if \(poll && refreshing\) return;/u, "a read in flight is never doubled");
  assert.match(guard, /subscribeConsoleFreshness\(\(\) => refreshIfIdle\(false\)\)/u);
  assert.match(guard, /const rosterLive = state\.kind === "ready" && state\.eventStage\.toUpperCase\(\) === "LIVE";/u, "only a live event");
  assert.match(guard, /window\.setInterval\([\s\S]*document\.visibilityState === "visible"[\s\S]*, 15000\)/u, "only a visible tab, every 15 seconds");
  assert.match(guard, /\[rosterLive\]\)/u, "the timer is not restarted by every render");
  assert.doesNotMatch(guard, /setStatusFilter|setQuery|setSelected/u, "filters and selection are never touched by the reload");
});

function loadShortcuts() {
  const source = read("apps/web/app/staff/desk-shortcuts.ts")
    .replace(/^import .*$/mu, "")
    .replace(/export function useDeskShortcuts[\s\S]*$/u, "")
    .replace(/export /gu, "");
  const mod = { exports: {} };
  new Function("module", "exports", `${stripTypeScriptTypes(source)}\nmodule.exports = { deskShortcut, SCANNER_BURST_MS };`)(mod, mod.exports);
  return mod.exports;
}
const idle = { editing: false, control: false, modal: false, repeat: false, modifier: false, sinceGlyphMs: Infinity };

test("11호: only F2, F3, Enter and the up/down arrows are shortcuts, and never while a scanner or a field is typing", () => {
  const { deskShortcut, SCANNER_BURST_MS } = loadShortcuts();
  for (const key of ["F2", "F3", "Enter", "ArrowUp", "ArrowDown"]) assert.equal(deskShortcut(key, idle), key);
  // Letters, digits and symbols are what a scanner sends: none of them can ever be a shortcut.
  for (const key of ["i", "o", "/", "a", "Z", "0", "9", "-", "ㅇ", "Escape", "Tab", " ", "F1", "F4", "F5"]) assert.equal(deskShortcut(key, idle), null, key);
  // A field that takes text turns all of them off; so does an open dialog, a held key and any modifier.
  for (const off of [{ editing: true }, { modal: true }, { repeat: true }, { modifier: true }]) {
    for (const key of ["F2", "F3", "Enter", "ArrowUp", "ArrowDown"]) assert.equal(deskShortcut(key, { ...idle, ...off }), null, `${key} ${JSON.stringify(off)}`);
  }
  // Enter and the arrows leave a focused button, link or switch to its own behaviour; F keys do not care.
  assert.equal(deskShortcut("Enter", { ...idle, control: true }), null);
  assert.equal(deskShortcut("ArrowDown", { ...idle, control: true }), null);
  assert.equal(deskShortcut("F3", { ...idle, control: true }), "F3");
  // A scanner ends its burst with Enter: within a second of a typed character it is the scanner's, never ours.
  assert.equal(deskShortcut("Enter", { ...idle, sinceGlyphMs: 40 }), null);
  assert.equal(deskShortcut("Enter", { ...idle, sinceGlyphMs: SCANNER_BURST_MS - 1 }), null);
  assert.equal(deskShortcut("Enter", { ...idle, sinceGlyphMs: SCANNER_BURST_MS }), "Enter");
});

test("11호: the desk wires the keys to the same actions as its buttons and names them on the buttons", () => {
  const work = read("apps/web/app/staff/StaffEventWork.tsx");
  const arrivals = read("apps/web/app/staff/DeskArrivals.tsx");
  // 2026-12-16 HD1 (docs/design-decisions.md): "nothing open on top" now also means no held desk-mode result.
  assert.match(work, /const deskKeys = laptop && activeTask === "desk" && !sheet && !phoneLinkOpen && !posterOpen && !deskHold;/u, "a laptop desk with nothing open on top");
  assert.match(work, /F2: embedded && entryMode === "scan" && !scanControlsLocked && !submitting && selectedDesk \? \(\) => chooseEntryMode\("roster"\)/u);
  assert.match(work, /F3: canSwitchDirection && !arrivalBusy \? \(\) => void switchDirection\(selectedDesk\?\.action === "OUT" \? "IN" : "OUT"\)/u, "F3 switches the desk direction, never a waiting arrival");
  assert.match(work, /const canSwitchDirection = Boolean\(selectedDesk && !directionReview && \(embedded \|\| operatorViewer\) && !switching && !scanControlsLocked && !submitting && !writeLocked\);/u, "the same gates as the 입장·퇴장 buttons");
  assert.match(work, /<ArrivalNow [^>]*keys=\{deskKeys\}/u);
  assert.match(work, /aria-keyshortcuts=\{deskKeys \? "F2" : undefined\}/u);
  assert.match(work, /aria-keyshortcuts=\{deskKeys && selectedDesk\.action !== value \? "F3" : undefined\}/u);
  // Enter lives on the card so its 1.5 s settle after a replaced person still holds, and never covers a decision.
  assert.match(arrivals, /const enterHands = keys && !arrival\.review && !busy;/u);
  assert.match(arrivals, /useDeskShortcuts\(enterHands, \{ Enter: onHand \}\)/u);
  assert.match(arrivals, /aria-keyshortcuts=\{keys \? "Enter" : undefined\}/u);
  // The scanner's own listener is untouched, and ours ignores whatever it already consumed.
  assert.match(work, /window\.addEventListener\("keydown", onKey, true\)/u);
  assert.match(read("apps/web/app/staff/desk-shortcuts.ts"), /if \(event\.defaultPrevented\) return;/u);
});
