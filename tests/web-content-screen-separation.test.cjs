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
function loadNoticeScreen() {
  const display = loadDisplay();
  const globals = { Intl, Date, Number, String, Array, Math, RegExp, Object, JSON, encodeURIComponent, Promise };
  const mod = {};
  vm.runInNewContext(transpile(read("content", "notice-screen.ts")), { exports: mod, require: (name) => (name.includes("korean-particle") ? require("../apps/web/lib/korean-particle.cjs") : display), ...globals }, { filename: "notice-screen.ts" });
  return { display, mod };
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
  assert.doesNotMatch(source, /data-screen-strip="notices"/u, "W30: global screen control replaces the repeated strip");
  assert.match(source, /label: selected && state\.screenEnabled \? "대형 화면 · 고정" : "대형 화면 · 기본 안내"/u);
  assert.match(source, /참가자 페이지 상단 고정/u);
  assert.doesNotMatch(source, /전광판 출력/u, "no editor button, no 'pick it separately' wording");
  assert.match(source, /게시하면 대형 화면 기본 안내에 자동으로 포함됩니다\./u, "the publish review says the same");
  // The menu: ListRow's `action` slot is rendered outside the row button (never nested).
  const row = readWeb("app", "console", "console-ui", "ListRow.tsx");
  assert.match(row, /<\/button>\s*\) : \(\s*<div className=\{styles\.body\}[^]*?\)\}\s*\{action \? <span className=\{styles\.action\}>\{action\}<\/span> : null\}/u, "the action is a sibling of the body button");
  assert.match(source, /action=\{menu\.length \? <span data-notice-menu=\{item\.id\}><AttendeeScreenMenu describe=\{item\.draft\.title \|\| "제목 없음"\} items=\{menu\}/u, "the visible button is described by the notice title");
  assert.match(source, /const menu: HeaderMenuItem\[\] = canOutputNotice && item\.published\s*\? \[[^\]]*\]\s*: \[\];/u, "no pin right or an unpublished row: no items, so no menu button");
  assert.match(source, /pinnedHere\s*\? \{ key: "return"[^}]*"기본 안내로 돌아가기"[^}]*\}\s*: \{ key: "pin"[^}]*"대형 화면에 고정"/u, "return only while this notice is pinned, otherwise pin");
  // 2026-12-22 (owner: no hidden buttons): the row's actions are buttons in sight, not a panel behind ⋯.
  const hub = readWeb("app", "console", "events", "[id]", "AttendeeScreenHub.tsx");
  const menu = hub.slice(hub.indexOf("export function AttendeeScreenMenu"));
  assert.match(menu, /items\.map\(\(item\) => \(\s*<ProductButton key=\{item\.key\}/u);
  assert.match(menu, /aria-label=\{describe \? `\$\{describe\} \$\{item\.label\}` : undefined\}/u, "each button is named with its notice");
  assert.doesNotMatch(menu, /aria-haspopup|<details|role="menu"/u);
});

test("the re-read decision runs for real: a stubbed bootstrap with a running vote sends nothing", async () => {
  const { display, mod } = loadNoticeScreen();
  const bootstrap = (workspace) => async (url) => {
    assert.equal(url, "/api/events/e1/bootstrap");
    return { ok: true, json: async () => ({ state: { events: [event], workspaces: { e1: workspace } } }) };
  };
  const run = async (mode, seenDisplay, nowDisplay, nowFeatures = event.features) => {
    const posts = [];
    let forgotten = 0;
    const seen = display.parseProgramScreen(event, workspace(seenDisplay));
    const result = await mod.changeNoticeScreen({
      noticeId: "n1", mode, seen,
      read: () => mod.readScreen("e1", bootstrap(workspace(nowDisplay))).then((screen) => nowFeatures === event.features ? screen : display.parseProgramScreen({ ...event, features: nowFeatures }, workspace(nowDisplay))),
      forget: () => { forgotten += 1; },
      send: async (payload) => { posts.push(JSON.parse(JSON.stringify(payload))); },
    });
    return { result: JSON.parse(JSON.stringify(result)), posts, forgotten };
  };
  // 돌아가기: the confirm was opened on a pinned notice, a vote is running now: zero POSTs, the vote is named.
  const stale = await run("return", { type: "notice", noticeId: "n1" }, { type: "poll", moduleId: "p1" });
  assert.equal(stale.posts.length, 0, "a stale idle never takes down a running vote");
  assert.equal(stale.result.kind, "declined");
  assert.match(stale.result.message, /지금은 “투표 · 투표”가 나가고 있어 기본 안내로 돌리지 않았습니다/u);
  assert.equal(stale.forgotten, 1, "an accepted read drops cached command ids even when nothing is sent");
  // Still pinned: the idle is sent, and it is the picker's own idle.
  const sent = await run("return", { type: "notice", noticeId: "n1" }, { type: "notice", noticeId: "n1" });
  assert.deepEqual([sent.result.kind, sent.posts], ["sent", [{ type: "idle", expectedDisplay: { type: "notice", moduleId: "", noticeId: "n1", drawId: "", at: "", hidden: false } }]]);
  // Already idle / already pinned: no POST, reported as done.
  const idle = await run("return", { type: "notice", noticeId: "n1" }, { type: "idle" });
  assert.deepEqual([idle.result.kind, idle.result.message, idle.posts.length], ["already", "이미 기본 안내입니다.", 0]);
  const pinned = await run("pin", { type: "idle" }, { type: "notice", noticeId: "n1" });
  assert.deepEqual([pinned.result.kind, pinned.result.message, pinned.posts.length], ["already", "이미 고정되어 있습니다.", 0]);
  // 고정: a vote went on air since the confirm opened: not replaced.
  const replaced = await run("pin", { type: "idle" }, { type: "poll", moduleId: "p1" });
  assert.deepEqual([replaced.result.kind, replaced.posts.length], ["declined", 0]);
  const pinSent = await run("pin", { type: "idle" }, { type: "idle" });
  assert.deepEqual([pinSent.result.kind, pinSent.posts], ["sent", [{ type: "notice", noticeId: "n1", expectedDisplay: { type: "idle", moduleId: "", noticeId: "", drawId: "", at: "", hidden: false } }]]);
  // The screen feature went off: its own message, nothing sent.
  const off = await run("pin", { type: "idle" }, { type: "idle" }, ["poll"]);
  assert.equal(off.result.kind, "declined");
  assert.match(off.result.message, /대형 화면 기능이 꺼져 있어/u);
  assert.equal(off.posts.length, 0);
  // An unreadable screen: nothing is sent, and no command id is dropped.
  const posts = [];
  const unreadable = await mod.changeNoticeScreen({
    noticeId: "n1", mode: "return", seen: display.parseProgramScreen(event, workspace({ type: "notice", noticeId: "n1" })),
    read: () => mod.readScreen("e1", async () => { throw new Error("offline"); }),
    forget: () => assert.fail("an unaccepted read drops nothing"), send: async (payload) => { posts.push(payload); },
  });
  assert.equal(unreadable.kind, "unreadable");
  assert.equal(posts.length, 0);
});

test("the workspace hands the read and the send to that decision, once, and returns focus to the row's trigger", () => {
  const source = read("content", "ContentWorkspace.tsx");
  const body = source.slice(source.indexOf("async function applyNoticeDisplay"), source.indexOf("function openProgramCreate()"));
  assert.match(body, /read: \(\) => readScreen\(eventId, consoleFetch\)/u);
  assert.match(body, /displayApplyRef\.current = true/u);
  assert.match(body, /if \(refocus\) focusNoticeMenu\(item\.id\)/u);
  assert.match(source, /\[data-notice-menu="\$\{CSS\.escape\(id\)\}"\] button/u);
  const screen = readWeb("app", "console", "events", "[id]", "content", "notice-screen.ts");
  assert.match(screen, /export const SCREEN_IDLE_PAYLOAD|SCREEN_IDLE_PAYLOAD/u);
  assert.ok(screen.indexOf("await read()") < screen.indexOf("await send("), "read, then send");
});

test("the common preview head serves the content and design tabs and leaves a seam for the 신청 양식 tab", () => {
  const head = readWeb("app", "console", "console-ui", "PreviewHead.tsx");
  for (const text of ["수정한 화면", "지금 참가자 화면", "첫 방문", "등록 후", "크게 보기", "미리보기 기준", "미리보기 대상"]) assert.ok(head.includes(text), `the head says ${text}`);
  assert.match(head, /import \{ Seg \} from "\.\/Seg"/u, "the head does not reach into a page folder");
  assert.match(head, /describedBy=\{audienceDisabled \? audienceReasonId : undefined\}/u, "a disabled choice says why to assistive tech");
  assert.doesNotMatch(head, /<span title=/u);
  assert.match(head, /tone === "light" \? <p className=\{styles\.title\}>/u, "the full-view stage does not repeat the dialog title");
  assert.match(head, /canCompare: boolean/u, "each tab says whether the two screens differ (W56)");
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

test("one main action per tab: an empty list points at the header's 공지 작성 / 일정 추가 instead of repeating it", () => {
  const source = read("content", "ContentWorkspace.tsx");
  for (const label of ["공지 작성", "일정 추가"]) {
    const buttons = source.match(new RegExp(`<ProductButton[^\\n]*>${label}</ProductButton>`, "gu")) ?? [];
    assert.equal(buttons.length, 1, `${label} is one button (the header's primary), so a page query by name is unambiguous`);
  }
  assert.match(source, /<ConsoleEmptyState title="등록된 공지가 없습니다\."\s*description=\{canWritePage \? "아래의 「공지 작성」으로 첫 공지를 작성하세요\." : undefined\} \/>/u);
  assert.match(source, /<ConsoleEmptyState title="등록된 일정이 없습니다\."\s*description=\{canWritePrograms \? "아래의 「일정 추가」로 첫 일정을 추가하세요\." : undefined\} \/>/u);
});

test('a hidden or retaken output cannot be replaced using the earlier notice confirmation', async () => {
  const { display, mod } = loadNoticeScreen();
  const at = '2026-12-04T04:00:00.000Z';
  const original = { type: 'poll', moduleId: 'p1', at };
  const parse = (value) => display.parseProgramScreen(event, workspace(value));
  for (const change of [{ hidden: true }, { at: '2026-12-04T04:01:00.000Z' }]) {
    const result = await mod.changeNoticeScreen({ noticeId: 'n1', mode: 'pin', seen: parse(original),
      read: async () => parse({ ...original, ...change }), forget() {}, send() { assert.fail('stale confirmation wrote'); } });
    assert.equal(result.kind, 'declined');
  }
});
