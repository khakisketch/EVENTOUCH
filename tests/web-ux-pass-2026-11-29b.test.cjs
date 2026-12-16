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
  assert.match(top, /PURPOSE_TEMPLATES\.map/u, "the chips moved with the heading");
  assert.match(top, /<strong>직접 쓰기<\/strong>/u, "a way to skip the templates and write");
  assert.match(top, /id="campaign-template-cards"/u, "알림톡 templates are chosen in the same zone");
  for (const title of ["누구에게 보낼까요?", "어떤 내용을 보낼까요?", "무엇을 보낼까요", "보내는 방법", "발송 시점"]) {
    assert.ok(source.includes(title), `${title} names its section`);
  }
  // What a chip fills is unchanged: only an empty audience and an empty time, the text only after the confirm.
  assert.match(source, /if \(!selectedIds\.length && purpose\.audience\)/u);
  assert.match(source, /if \(!campaignDraft\.scheduled && purpose\.schedule/u);
  assert.match(source, /campaignDraft\.body\.trim\(\) && campaignDraft\.body !== purpose\.body\) \{ setPendingPurpose\(purpose\)/u);
});

test("9호: a 미입장 row can admit the person in the live 확정자 중 미입장 view, with one secondary per row", () => {
  const list = read(`${CONSOLE}/participants/ParticipantList.tsx`);
  assert.match(list, /const rowEntryView = stageKey === "LIVE" && statusFilter === "APPROVED" && attendanceFilter === "NOT_ENTERED" && !ticketFilter;/u);
  const button = list.slice(list.indexOf("function rowEntryButton("), list.indexOf("function closeInspector()"));
  assert.match(button, /entryState\(person, entryContext\)/u, "the server rules are explained by the same entryState as the sheet");
  assert.match(button, /rowState\.kind !== "ready"\) return null/u);
  assert.match(button, /className="button button-secondary" aria-label=\{`\$\{person\.name\} 입장 처리`\}/u, "the sheet keeps the primary; the row names the person like the sheet");
  assert.match(button, /receiptRefreshLock \|\| unconfirmedEntry \|\| entry\.busy \|\| entry\.blocked \|\| Boolean\(entry\.pending\)/u, "locked like the sheet's button");
  assert.match(button, /entry\.begin\(\{ id: person\.id, name: person\.name \}, desk\)/u, "the same check.scan attempt as the sheet");
  assert.match(button, /setToolsOpenId\(person\.id\)/u, "several open desks and none chosen: the sheet picks the desk");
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
  assert.match(work, /const deskKeys = laptop && activeTask === "desk" && !sheet && !phoneLinkOpen && !deskHold;/u, "a laptop desk with nothing open on top");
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

test("12호: 양식 게시 on the 신청 항목 screen is the one orange only while there is something to publish", () => {
  const work = read(`${CONSOLE}/settings/fields/FieldsWorkspace.tsx`);
  // V3.3 (2026-12-02): the label and the ENDED lock come from the shared table; the consent notice is edited here too, so an edited
  // notice counts as something to publish like an unpublished field change.
  assert.match(work, /const sync = formSyncState\(\{ fields: state\.fields, publishedFields: state\.publishedFields, formVersion: state\.formVersion, publishedVersion: state\.publishedVersion \}\);/u, "the verdict is the one function 참가 접수 uses");
  assert.match(work, /const pendingChange = sync\.state === "changed" \|\| sync\.state === "unpublished" \|\| consentDirty;/u);
  // W11: the only place that publishes. A republish without a change does nothing on the server, so it is offered only when the
  // published copy cannot be read (the republish rebuilds it) or a 기획 단계 intake is not waiting yet (the publish sets it
  // 접수 대기 even with no change: 행사 복제 and 「게시 후 접수 닫기」 leave that state). The rule is formPublishOffered.
  assert.match(work, /const republishNeeded = sync\.state === "unreadable" && !consentDirty;/u);
  assert.match(work, /const showPublish = formPublishOffered\(\{ stage: state\.stage, registrationOpen: state\.registrationOpen, sync, consentDirty \}\) && !draft && !state\.archived && state\.canPublish;/u, "hidden with no unpublished change (or unreadable published copy), while editing, and without the right");
  assert.match(work, /variant=\{showPublish \? "ghost" : "primary"\} icon=\{<PlusIcon \/>\}/u, "adding steps back so the screen keeps one orange");
  assert.match(work, /variant="primary" disabled=\{writeLocked \|\| publishInfo\.disabled\} title=\{publishInfo\.reason \?\? undefined\} onClick=\{\(\) => setPublishAsk\(true\)\}/u);
  assert.match(work, /\{showPublish \? \(publishAsk \? <ConsoleConfirm/u, "the confirm replaces the button, so there is never a second orange");
  // The same command and the same reviewed versions as 참가 접수; the consent text is sent only when it was edited here.
  assert.match(work, /command: "form\.publish", commandId: commandId\(\), payload: \{\s*\.\.\.\(consent\.trim\(\) && consentDirty \? \{ consentText: consent \} : \{\}\),\s*expectedFormVersion: state\.formVersion, expectedConsentVersion: base\.version, expectedConsentText: base\.text \}/u);
  assert.match(work, /빈 동의 안내는 저장되지 않습니다/u, "an emptied notice is refused: the server would keep the old text");
  assert.match(work, /classifyRejection\(\{ command: attempt\.command, status: response\.status, ok: false, data: body, retry: uncertainBefore \}\)/u, "a changed form or notice (also on a retry) keeps the input and asks to re-read, by the shared rules");
  assert.match(work, /outcome\.kind === "form-conflict"/u);
  assert.match(work, /!\(attempt\.command === "form\.publish" \? state\.canPublish : state\.canWrite\)/u, "publishing needs form.publish, saving needs field.save");
  assert.match(work, /"form\.publish": "양식 게시"/u, "an unconfirmed publish goes through the same recovery panel");
  assert.match(work, /attempt\.command === "form\.publish" \? confirmsSettingsCommand\(attempt\.command, attempt\.eventId, attempt\.payload, body\) : confirmsFieldCommand/u, "the answer to a publish is proved by the same check as 참가 접수, not the field one");
  assert.match(work, /접수가 닫혀 있어 게시하면 접수도 함께 열립니다/u, "a closed intake is said before it opens");
  assert.match(work, /게시해도 접수는 행사를 운영 준비 단계로 바꾸면 열립니다/u);
});
