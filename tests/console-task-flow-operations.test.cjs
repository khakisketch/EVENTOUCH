// Task-flow shortcuts without new functionality: (1) a published notice row
// can be sent to the venue screen directly, and (2) each desk/booth row shows
// its staff and opens the existing assignment dialog preselected.
// UI-only: commands, copy volume, confirm grammar, permissions, stages,
// tokens, and the venue/draft guards stay pinned. Source-only assertions;
// rendering rides the isolated console audit (main owns render/runtime).
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const WEB = path.join(__dirname, "..", "apps", "web");
const read = (relative) => fs.readFileSync(path.join(WEB, relative), "utf8");

const content = () => read("app/console/events/[id]/content/ContentWorkspace.tsx");
const ops = () => read("app/console/events/[id]/operations/OperationsWorkspace.tsx");
const contentCss = () => read("app/console/events/[id]/content/content.module.css");
const opsCss = () => read("app/console/events/[id]/operations/operations.module.css");

test("content: a published notice shows its pinned status; pin and return are plain buttons in the row", () => {
  const source = content();
  // Bootstrap truth for the status: the workspace display is parsed, not
  // invented, and the screen feature gates the shortcut.
  assert.match(source, /display: \{ type: string; noticeId: string \}/u);
  assert.match(source, /asRecord\(workspace\.display\)/u);
  assert.match(source, /screenEnabled: features\.includes\("screen"\)/u);
  // The display reference survives unpublishing server-side and the board only shows published
  // notices, so the label names the actual state instead of claiming output.
  assert.match(source, /대형 화면에 고정됨/u);
  assert.match(source, /대형 화면에 고정됨 · 비공개로 출력되지 않음/u);
  assert.match(source, /대형 화면에 고정됨 · 기능 꺼짐/u);
  assert.doesNotMatch(source, /전광판 출력/u, "the old editor button and its wording are gone (V3.3 V32)");
  assert.match(source, /function noticeDisplayLabel\(state: ReadyWorkspace, item: Notice\): string/u);
  assert.match(source, /state\.display\.type === "notice" && state\.display\.noticeId === item\.id/u);
  assert.match(source, /note=\{noticeDisplayLabel\(state, item\)\}/u, "the ledger row names the pinned state");
  assert.match(source, /!state\.screenEnabled/u);
  assert.match(source, /!item\.published/u);
  // Owner 2026-12-22: no ⋯ menu. The row's buttons are a sibling of the row button (ListRow's action slot), named by the notice title.
  assert.match(source, /action=\{menu\.length \? <span data-notice-menu=\{item\.id\}><AttendeeScreenMenu describe=\{item\.draft\.title \|\| "제목 없음"\} items=\{menu\} disabledReason=\{blockedReason \?\? undefined\} \/><\/span> : undefined\}/u);
  assert.match(source, /<span data-notice-menu=\{item\.id\}>/u, "the row's trigger is findable to hand focus back");
  assert.match(source, /disabled: gated, onSelect: \(\) => requestNoticeDisplay\(item, "return"\)/u, "a gated row disables its menu items (and so its trigger)");
  assert.match(source, /disabled: gated, onSelect: \(\) => requestNoticeDisplay\(item, "pin"\)/u);
  assert.match(source, /label: "기본 안내로 돌아가기"/u);
  assert.match(source, /label: "대형 화면에 고정"/u);
  assert.match(source, /`notice-display:\$\{item\.id\}`/u);
  // Explicit confirmation names what is on the screen now.
  assert.match(source, /<ConsoleConfirm/u);
  assert.match(source, /지금 대형 화면에는 “\$\{screenNowLabel\(state\.screen\)\}”\$\{iGaParticle\(screenNowLabel\(state\.screen\)\)\} 나가고 있습니다\./u);
  assert.match(source, /confirmLabel=\{noticeDisplayPending\.mode === "return" \? "기본 안내로 돌아가기" : "대형 화면에 고정"\}/u);
  // The write reuses the existing command path and refresh discipline.
  assert.match(source, /send: async \(payload\) => \{ await postCommand\("display\.set", payload\); \}/u);
  assert.match(source, /mode === "return" \? "대형 화면을 기본 안내로 돌렸습니다\." : "공지를 대형 화면에 고정했습니다\."/u);
  assert.match(source, /await load\(true\)/u);
});

test("content: no autopublish, hidden when it must be, old buttons intact", () => {
  const source = content();
  // Output is the programs-scoped display.set shortcut; notices/venue stay
  // page-scoped. Neither gate widens the other.
  assert.match(source, /canOutputNotice = state\.screenEnabled && canWritePrograms && !archived/u);
  assert.match(source, /const canWritePage = canWriteEvent\(capabilities, "notice\.save"\)/u);
  assert.match(source, /const canWritePrograms = canWriteEvent\(capabilities, "program\.save"\)/u);
  assert.match(source, /canOutputNotice && item\.published\s*\? \[/u, "no output right or an unpublished row: no menu items, so no ⋯ button at all");
  assert.match(source, /\{editingNotice && noticeDeletePendingId === editingNotice\.id \? \(/u);
  assert.doesNotMatch(source, /requestNoticeDisplay\(editingNotice/u, "the editor no longer carries an output action");
  assert.match(source, /\{displayNote \? <p className=\{styles\.help\}>\{displayNote\}<\/p> : null\}/u, "the status shows only for the edited notice");
  // Mutual exclusivity: opening one confirm clears the other, and both
  // requests refuse while any command is in flight.
  assert.match(source, /function requestNoticeDisplay\(item: Notice, mode: NoticeScreenMode\) \{\s*if \(busy !== null \|\| archived \|\| pendingContentRef\.current \|\| otherContentReceipt\) return;\s*setNoticeDeletePendingId\(null\);\s*void followScreens\.refresh\(\);\s*setNoticeDisplayPending\(\{ id: item\.id, mode \}\);/u);
  assert.match(source, /function requestNoticeDelete\(item: Notice\) \{\s*if \(busy !== null \|\| archived\) return;\s*setNoticeDisplayPending\(null\);\s*setNoticeDeletePendingId\(item\.id\);/u);
  assert.match(source, /busy=\{busy !== null\}/u, "both confirms disable while a write runs");
  assert.match(source, /commandBusyRef\.current/u, "the shared in-flight gate still guards applies");
  assert.doesNotMatch(source, /published: true, pinned[\s\S]{0,200}display\.set|display\.set[\s\S]{0,200}published: true/u, "publishing and output stay separate writes");
  for (const label of ["편집", "게시", "고정", "삭제"]) {
    assert.ok(source.includes(label), `the existing ${label} affordance stays`);
  }
  assert.match(source, /공지를 삭제할까요/u, "the delete confirm copy is untouched");
  assert.match(source, /보관된 행사는 읽기 전용입니다/u);
  assert.match(source, /콘텐츠를 관리할 운영 권한이 없습니다/u);
  // The only fragment reads are the tab deep link (#content-notices etc.) and the 개요 bar's #content-notice-new (opens the empty editor, 2026-12-14),
  // never a handoff for the output operation.
  // v1.2 (2026-12-17): the same tab-deep-link effect now opens the matching menu row's address (openTab) before reading the hash.
  const added = source.slice(source.indexOf("noticeDisplayPending")).replace(/useEffect\(\(\) => \{\s*const openTab[\s\S]*?\}, \[\]\);/u, "").replace(/useEffect\(\(\) => \{\s*if \(state\.kind !== "ready" \|\| window\.location\.hash !== "#content-notice-new"[\s\S]*?\n  \}\);/u, "");
  assert.doesNotMatch(added, /localStorage|sessionStorage|location\.hash|useSearchParams/u, "no fragment/query handoff for the direct operation");
});

test("content: an accepted refresh invalidates pending output intent; the screen is read again right before sending", () => {
  const source = content();
  // Any successful notice/content write refreshes through load(true), so an
  // accepted canonical snapshot clears the pending output confirm: the
  // notice may have been edited or unpublished-then-republished underneath.
  const loadStart = source.indexOf("async function load(silent = false, adoptVenue = false)");
  const loadBody = source.slice(loadStart, source.indexOf("useEffect(() => {", loadStart));
  const accepted = loadBody.slice(loadBody.indexOf('kind: "ready"'));
  assert.match(accepted, /setNoticeDisplayPending\(null\)/u, "accepted workspace clears the output intent");
  assert.match(accepted, /screen: parseProgramScreen\(event, workspace\)/u, "the read keeps the screen output the way 참여 프로그램 reads it");
  assert.match(accepted, /Preserve an independently dirty venue draft/u, "venue preservation stays intact");
  assert.match(accepted, /venueBaselineRef\.current = venue\.draft;/u);
  for (const failed of ["콘텐츠 정보를 불러오지 못했습니다.", "행사를 찾을 수 없습니다.", "연결하지 못했습니다. 다시 시도하세요."]) {
    const at = loadBody.indexOf(failed);
    assert.ok(at >= 0, `the failed branch still reports: ${failed}`);
    const around = loadBody.slice(Math.max(0, at - 200), at + 200);
    assert.doesNotMatch(around, /setNoticeDisplayPending/u, "failed loads keep the confirm for retry");
  }
  const applyBody = source.slice(
    source.indexOf("async function applyNoticeDisplay"),
    source.indexOf("function openProgramCreate()")
  );
  // The read, compare and send order lives in notice-screen.ts (and runs for real in web-content-screen-separation).
  assert.match(applyBody, /changeNoticeScreen\(\{/u);
  assert.match(applyBody, /read: \(\) => readScreen\(eventId, consoleFetch\)/u, "the re-read does not go through load(), so the confirm is not unmounted mid-step");
  assert.match(applyBody, /if \(displayApplyRef\.current\) return|displayApplyRef\.current\) return;/u, "a double confirm is stopped synchronously");
  assert.match(applyBody, /commandIdCache\.current\.delete\(`display\.set:\$\{JSON\.stringify\(payload\)\}`\)/u, "an accepted read drops cached command ids so a replay cannot fake success");
  assert.match(applyBody, /반영됐을 수 있습니다\. 다시 누르면 최신 상태를 먼저 확인합니다\./u, "a lost response is described honestly");
  assert.match(applyBody, /await load\(true\);\s*setNoticeDisplayPending\(null\);/u, "own success clears after the accepted load");
  const applyFinally = applyBody.slice(applyBody.indexOf("} finally {"));
  assert.doesNotMatch(applyFinally, /setNoticeDisplayPending/u);
  assert.match(applyFinally, /setBusy\(null\);/u, "failure still releases the busy gate");
});

test("content: tokens only, venue draft stays independent", () => {
  const source = content();
  const style = contentCss();
  assert.doesNotMatch(style, /#[0-9a-fA-F]{3,8}/u, "no new color literals");
  assert.match(source, /venueBaselineRef\.current/u, "the venue baseline still guards silent reloads");
  assert.match(source, /Preserve an independently dirty venue draft/u);
});

test("operations: each desk and booth row names its staff", () => {
  const source = ops();
  assert.match(source, /const staffAt = \(type: "DESK" \| "BOOTH", targetId: string\): Staffer\[\] => assignments/u);
  assert.match(source, /assignment\.type === type && assignment\.targetId === targetId/u);
  assert.match(source, /accountName\.get\(assignment\.accountId\)/u, "names come from the loaded accounts");
  assert.match(source, /staffAt\("DESK", desk\.id\)/u, "desk rows read who is on duty");
  assert.match(source, /staffAt\("BOOTH", booth\.id\)/u, "booth rows read who is on duty");
  // 2026-12-02 staff freeze (H2): existing assignments read out; an empty place says nothing and offers no slot to fill.
  assert.match(source, /`담당 \$\{list\.map\(\(person\) => person\.name\)\.join\(", "\)\}` : ""\)/u, "a row speaks its staff to assistive tech, and nothing when there is none");
  assert.doesNotMatch(source, /배정된 스태프 없음|담당 없음/u, "no empty-duty copy invites an assignment");
  const parts = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "apps", "web", "app", "console", "events", "[id]", "operations", "LocationParts.tsx"), "utf8");
  assert.match(parts, /\{staff\.length \? \(\s*<span className=\{styles\.locationDuty\}>/u, "a place with no one on duty draws no duty cell");
  assert.match(parts, /\{staff\.length \? \(\s*<span className=\{styles\.cardFoot\}>/u, "a desk card with no one on duty draws no staff footer");
  assert.doesNotMatch(parts, /휴대폰 스태프 없음/u, "no empty-slot prompt remains on a row or card");
});

test("operations: the retained assignment dialog is preselected, never autosubmits, and has no visible opener (2026-12-02 freeze)", () => {
  const source = ops();
  // The visible openers are hidden (H2); only the retained team handoff effect can still open the dialog.
  assert.doesNotMatch(source, /headingId="ops-staff"/u);
  assert.doesNotMatch(source, /setAssignPreset\(null\); setAssignOpen\(true\)/u, "no generic opener remains");
  assert.doesNotMatch(source, /에 스태프 배정`/u, "no gap-row opener remains");
  assert.doesNotMatch(source, /setAssignPreset\(\{ type: (?:target|detail)\./u, "no row or dialog opener remains");
  assert.doesNotMatch(source, /setAssignPreset\(\{ accountId: person\.id \}\)/u, "H9: the stale handoff no longer presets or opens the dialog");
  assert.match(source, /initialType=\{assignPreset\?\.type \?\? \(desks\.length \? "DESK" : "BOOTH"\)\}/u);
  // The dialog preselects without submitting: staff choice stays required.
  assert.match(source, /initialTargetId\?: string;/u);
  assert.match(source, /useState\(initialTargetId \?\? ""\)/u);
  assert.match(source, /targetId !== \(initialTargetId \?\? ""\)/u, "the dirty baseline is the preset, not a blank");
  assert.match(source, /disabled=\{busy \|\| blocked \|\| !accountId \|\| !currentTarget\}/u, "staff selection and unresolved writes gate submit");
  assert.doesNotMatch(source, /onSubmit\(\{ accountId, type, targetId: currentTarget \}\)[\s\S]{0,80}auto|autoSubmit/u);
  // Prefill survives: dismissal keeps the preset target so an invite
  // round-trip (team screen and back) reopens on the same desk/booth; only
  // a committed assignment clears it, and the dialog still unmounts per open.
  assert.match(source, /onClose=\{\(\) => \{ setAssignDirty\(false\); setAssignOpen\(false\); \}\}/u);
  assert.match(source, /if \(ok\) \{ setAssignDirty\(false\); setAssignOpen\(false\); setAssignPreset\(null\); \}/u);
  assert.match(source, /\{assignOpen \? \(\s*<AssignDialog/u, "the dialog mounts fresh on each open");
  assert.match(source, /targets\.some\(\(target\) => target\.id === targetId\) \? targetId : ""/u, "a stale target coerces to unchosen");
});

test("operations: gates, commands, and touch reuse stay pinned", () => {
  const source = ops();
  // Per-scope gates replace the single writeBlocked: desks/staff are onsite,
  // booths/map/mode are booth, the display picker is programs. Every
  // mutation button names its own locked reason; reads never gate.
  for (const [blocked, reason] of [
    ["onsiteBlocked", "onsiteNoWriteReason"],
    ["boothBlocked", "boothNoWriteReason"],
  ]) {
    assert.ok(source.includes(blocked), `${blocked} gates its section`);
    assert.match(source, new RegExp(`title=\\{${blocked} \\? ${reason} :`, "u"), `${blocked} names its reason`);
  }
  // Reopened 2026-11-20: the display picker and its gate live in 현장 모드 now.
  const live = fs.readFileSync(path.join(__dirname, "..", "apps", "web", "app", "console", "events", "[id]", "live", "LivePanes.tsx"), "utf8");
  assert.doesNotMatch(source, /displayBlocked|display\.set/u, "the display gate left with the display");
  assert.match(live, /출력을 먼저 고르세요/u, "display keeps its existing guidance");
  assert.match(live, /이미 적용된 출력입니다/u, "display keeps its applied-state guidance");
  // Every mutation button consults its own section gate; reads never gate.
  assert.ok((source.match(/disabled=\{[^}]*onsiteBlocked[^}]*\}/gu) ?? []).length >= 1, "onsite buttons gate (the staff-assignment buttons are hidden since 2026-12-02; the desk add button remains)");
  assert.match(source, /const toggleBlocked = busy \|\| onsiteBlocked/u, "the desk switch consults the onsite gate");
  assert.match(source, /const mapControlsBlocked = boothBlocked \|\| mapUploadUncertain \|\| mapUploading/u);
  assert.ok((source.match(/disabled=\{[^}]*(?:boothBlocked|mapControlsBlocked)[^}]*\}/gu) ?? []).length >= 8, "booth and map buttons gate");
  assert.doesNotMatch(source, /writeBlocked/u, "no single-gate remnant may hide a scope");
  assert.match(source, /현장 운영을 변경할 운영 권한이 없습니다/u, "the onsite staff copy is untouched");
  assert.match(source, /const canWriteOnsite = canWriteEvent\(capabilities, "desk\.save"\)/u);
  assert.match(source, /const canWriteBooth = canWriteEvent\(capabilities, "booth\.save"\)/u);
  assert.match(source, /runCommand\("staff\.assign"/u);
  assert.equal(source.match(/runCommand\("staff\.assign"/g)?.length ?? 0, 1, "the existing assign call stays the only one");
  assert.match(source, /staff\.unassign/u, "the release path is untouched");
  assert.doesNotMatch(source, /이 기기에서 직접 처리하면 배정이 없어도 됩니다\./u, "the 휴대폰 스태프 guidance is hidden");
  assert.match(source, /className="button button-secondary"/u, "row actions reuse the shared button sizing");
  assert.doesNotMatch(source, /useSearchParams|router\.push\([^)]*#/u, "direct operation never navigates or changes query state; existing hashes only reveal presets");
  const style = opsCss();
  // #fff in .mapPoint predates this change; nothing new may appear.
  assert.doesNotMatch(style.replace(/#fff/g, ""), /#[0-9a-fA-F]{3,8}/u, "no new color literals");
});
