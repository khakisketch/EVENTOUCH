"use strict";

// V3.3 U7 (결정 V32~V34): 안내 내용 화면은 게시한 공지를 대형 화면 기본 안내에 자동으로 포함시키고, 지정 송출(고정)과
// 기본 안내로 돌아가기는 공지 행의 ⋯ 메뉴에서 한다. 오래된 화면의 idle이 그사이 송출된 투표를 내리면 안 된다.
// 서버 쪽 "게시·저장은 송출을 바꾸지 않는다"는 server-display-publication-separation.test.cjs가 고정한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const WEB = path.join(__dirname, "..", "apps", "web");
const EVENT = path.join(WEB, "app", "console", "events", "[id]");
const read = (...parts) => fs.readFileSync(path.join(EVENT, ...parts), "utf8");
const readWeb = (...parts) => fs.readFileSync(path.join(WEB, ...parts), "utf8");
const ts = require(require.resolve("typescript", { paths: [WEB] }));
const transpile = (source) => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;

function loadDisplay() {
  const schedule = {};
  const globals = { Intl, Date, Number, String, Array, Math, RegExp, Object };
  vm.runInNewContext(transpile(read("live", "live-schedule.ts")), { exports: schedule, ...globals }, { filename: "live-schedule.ts" });
  const display = {};
  vm.runInNewContext(transpile(read("programs", "program-display.ts")), { exports: display, require: () => schedule, ...globals }, { filename: "program-display.ts" });
  return display;
}
const event = { id: "e1", slug: "demo", features: ["poll", "quiz", "draw", "screen"] };
const workspace = (display) => ({
  display,
  notices: [{ id: "n1", title: "공지", published: true }],
  modules: [{ id: "p1", type: "poll", title: "투표", status: "OPEN", published: true, revealed: false, drawHistory: [] }],
});

test("a stale 기본 안내로 돌아가기 never matches once a vote went on air or the screen is already idle", () => {
  const { parseProgramScreen, noticePinned, sameScreenOutput } = loadDisplay();
  const pinned = parseProgramScreen(event, workspace({ type: "notice", noticeId: "n1" }));
  assert.equal(noticePinned(pinned, "n1"), true, "the read the confirm was opened from: this notice is pinned");
  // Someone put the vote on air since: the read right before sending says so, and nothing is sent.
  const voting = parseProgramScreen(event, workspace({ type: "poll", moduleId: "p1" }));
  assert.equal(noticePinned(voting, "n1"), false);
  assert.equal(sameScreenOutput(pinned, voting), false, "a pin confirmed on the old read is refused too");
  // Already back on the rotation: also nothing to send.
  assert.equal(noticePinned(parseProgramScreen(event, workspace({ type: "idle" })), "n1"), false);
  // Another notice is pinned, or the screen feature is off.
  assert.equal(noticePinned(parseProgramScreen(event, workspace({ type: "notice", noticeId: "n2" })), "n1"), false);
  assert.equal(noticePinned(parseProgramScreen({ ...event, features: ["poll"] }, workspace({ type: "notice", noticeId: "n1" })), "n1"), false);
});

test("the content screen: one strip, no per-notice 화면에 띄우기, pin and return in the row's own sibling menu", () => {
  const source = read("content", "ContentWorkspace.tsx");
  assert.equal((source.match(/data-screen-strip="notices"/gu) ?? []).length, 1, "one strip above the notice list");
  assert.match(source, /게시한 안내는 대형 화면 기본 안내에 자동으로 포함됩니다\./u);
  assert.match(source, /대형 화면 기능이 꺼져 있습니다\. 켜면 게시한 안내가 기본 안내에 자동으로 포함됩니다\./u, "a screen-off event gets the sentence only");
  assert.match(source, /\{state\.screenEnabled && state\.slug \? \(\s*<ProductLink variant="ghost" href=\{`\/screen\/\$\{encodeURIComponent\(state\.slug\)\}`\} target="eventouch-screen" aria-label="대형 화면 열기 \(새 탭\)">/u);
  assert.doesNotMatch(source, /전광판 출력/u, "no editor button, no 'pick it separately' wording");
  assert.match(source, /게시하면 대형 화면 기본 안내에 자동으로 포함됩니다\./u, "the publish review says the same");
  // The menu: ListRow's `action` slot is rendered outside the row button (never nested).
  const row = readWeb("app", "console", "console-ui", "ListRow.tsx");
  assert.match(row, /<\/button>\s*\) : \(\s*<div className=\{styles\.body\}[^]*?\)\}\s*\{action \? <span className=\{styles\.action\}>\{action\}<\/span> : null\}/u, "the action is a sibling of the body button");
  assert.match(source, /action=\{menu\.length \? <AttendeeScreenMenu iconOnly label=\{`\$\{item\.draft\.title \|\| "제목 없음"\} 대형 화면 메뉴`\}/u, "named by the notice title");
  assert.match(source, /const menu: HeaderMenuItem\[\] = canOutputNotice && item\.published\s*\? \[[^\]]*\]\s*: \[\];/u, "no pin right or an unpublished row: no items, so no menu button");
  assert.match(source, /pinnedHere\s*\? \{ key: "return"[^}]*"기본 안내로 돌아가기"[^}]*\}\s*: \{ key: "pin"[^}]*"대형 화면에 고정"/u, "return only while this notice is pinned, otherwise pin");
  // The menu panel is the shared one: 44px items, and a phone keeps it under the row's right edge.
  const hub = readWeb("app", "console", "events", "[id]", "attendee-screen-hub.module.css");
  assert.match(hub, /\.menuItem \{[^}]*min-height: 44px/u);
  assert.match(hub, /\.menu\.menuEnd \{\s*right: 0;/u);
});

test("the re-read happens before the idle is sent, and the sent body is the picker's own idle", () => {
  const source = read("content", "ContentWorkspace.tsx");
  const body = source.slice(source.indexOf("async function applyNoticeDisplay"), source.indexOf("function openProgramCreate()"));
  assert.match(body, /SCREEN_IDLE_PAYLOAD/u);
  assert.ok(body.indexOf("await load(true)") < body.indexOf("noticePinned(fresh, item.id)") && body.indexOf("noticePinned(fresh, item.id)") < body.indexOf('postCommand("display.set"'));
  assert.match(body, /대형 화면은 이미 기본 안내로 돌아가 있어 보내지 않았습니다\./u);
  const display = readWeb("app", "console", "events", "[id]", "programs", "program-display.ts");
  assert.match(display, /export const SCREEN_IDLE_PAYLOAD = displayPayload\("idle\|"\)/u);
});

test("the common preview head serves the content and design tabs and leaves a seam for the 신청 양식 tab", () => {
  const head = readWeb("app", "console", "console-ui", "PreviewHead.tsx");
  for (const text of ["편집 중", "게시본", "첫 방문", "등록 후", "크게 보기", "미리보기 기준", "미리보기 대상"]) assert.ok(head.includes(text), `the head says ${text}`);
  assert.match(head, /publishedDisabled\?: string/u, "a tab with no published data to draw disables 게시본 and says why");
  assert.match(head, /audienceDisabled\?: string/u);
  const preview = read("content", "ContentPhonePreview.tsx");
  assert.match(preview, /<PreviewHead/u);
  assert.match(preview, /audienceDisabled=\{screen === "home" \? undefined : /u, "only the home differs between a first visit and a registered attendee");
  const theme = read("page", "ThemeWorkspace.tsx");
  assert.equal((theme.match(/<PreviewHead/gu) ?? []).length, 2, "the studio rail and its full view");
  assert.doesNotMatch(theme, /<select value=\{previewHasTicket/u, "the 티켓 있음/없음 select is gone");
  assert.match(theme, /audience=\{previewHasTicket \? "registered" : "first"\}/u, "the design tab keeps its hasTicket judgment");
  // 게시본 draws no draft outline: the draft item and the new item are only added when the source is 편집 중.
  const workspace = read("content", "ContentWorkspace.tsx");
  assert.match(workspace, /showDraft && noticeDialogOpen && !noticeDraft\.id/u);
  assert.match(workspace, /showDraft && programDialogOpen && !programDraft\.id/u);
  assert.doesNotMatch(workspace, /label: "신청 양식"|id: "form"/u, "the 신청 양식 tab itself is U5's");
});
