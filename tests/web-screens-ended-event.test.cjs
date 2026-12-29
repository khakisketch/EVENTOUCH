"use strict";

// 끝난 행사: 서버는 TV에 새로 띄우는 일과 새 주소를 409로 거절한다. 콘솔은 처음부터 묻지 않고 까닭을 한 줄로 적는다. 내리기와 참가자 휴대폰은 그대로.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const read = (file) => fs.readFileSync(path.resolve(__dirname, "..", "apps/web/app/console", file), "utf8");

test("after the end nothing new goes to a TV: the question leaves TVs out and says why", () => {
  const where = read("events/[id]/to-screen/WhereStep.tsx");
  assert.match(where, /const tv = wanted && !ended;/u);
  assert.match(where, /\{ended && wanted \? <StepNote>끝난 행사라 TV에는 띄울 수 없습니다\.<\/StepNote> : null\}/u);
  assert.match(read("events/[id]/live-board/LiveBoardWorkspace.tsx"), /ended=\{stage === "ENDED"\}/u);
  assert.match(read("events/[id]/live-board/LiveBoardWorkspace.tsx"), /끝난 행사라 TV에는 띄울 수 없습니다\. 결과는 계속 볼 수 있습니다\./u);
  const notices = read("events/[id]/notices/use-notices.tsx");
  assert.match(notices, /const ended = stage === "ENDED";/u);
  assert.match(notices, /<NoticeFlow[^>]*[\s\S]*? ended=\{ended\}/u);
});

test("a notice that is already on the phones keeps no button that leads nowhere", () => {
  const list = read("events/[id]/notices/NoticesWorkspace.tsx");
  assert.match(list, /const toTv = canScreen && !ended;/u);
  assert.match(list, /: toTv \|\| !notice\.published \? \{ label: "화면에 띄우기"/u);
  assert.match(list, /live && toTv \? \[\{ key: "where", label: "다른 화면에도 띄우기"/u);
  assert.match(list, /live && canScreen \? \{ label: "내리기"/u, "taking a notice down still works after the end");
});

test("an empty page does not promise a TV right under the line that rules it out", () => {
  assert.match(read("events/[id]/live-board/LiveBoardWorkspace.tsx"), /description=\{archived \|\| stage === "ENDED" \? undefined : "추첨, 퀴즈, 투표를 만들면 TV와/u);
  assert.match(read("events/[id]/notices/NoticesWorkspace.tsx"), /description=\{archived \? undefined : `공지를 쓰면 참가자 휴대폰\$\{ended \? "" : "과 TV"\}에 바로 띄울 수 있습니다\.`\}/u);
});

test("screens that only live on a TV are not offered once the event is over", () => {
  assert.match(read("events/[id]/posts/PostsHome.tsx"), /can\("screen\.content\.set"\) && \(facts\.stage === "LIVE" \|\| facts\.stage === "READY"\)/u);
  assert.match(read("events/[id]/operations/EntryHome.tsx"), /const over = snapshot\.stage === "ENDED" \|\| snapshot\.stage === "ARCHIVED";/u);
});
