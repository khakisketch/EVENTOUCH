"use strict";

// 종료된 행사: 서버는 새 주소·재발급을 409로 거절한다. 콘솔은 그 단추를 처음부터 잠그고 이유를 적는다. 해제·삭제는 그대로.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const read = (file) => fs.readFileSync(path.resolve(__dirname, "..", "apps/web/app/console", file), "utf8");

test("the shell hands the ended stage to the screens panel, which locks add and reissue with a reason", () => {
  assert.match(read("ConsoleShell.tsx"), /<EventScreenControl [^>]*eventEnded=\{eventMeta\?\.stage === "ENDED"\} \/>/u);
  assert.match(read("EventScreenControl.tsx"), /<ScreensPanel [^>]*eventEnded=\{eventEnded\}/u);
  const panel = read("events/[id]/programs/ScreensPanel.tsx");
  assert.match(panel, /const ENDED_REASON = "종료된 행사에서는 스크린 주소를 새로 만들거나 다시 발급할 수 없습니다\.";/u);
  assert.match(panel, /disabled=\{locked \|\| eventEnded\} title=\{eventEnded \? ENDED_REASON : undefined\}>스크린 추가/u);
  assert.match(panel, /disabled=\{locked \|\| ended\} title=\{ended \? ENDED_REASON : undefined\} onClick=\{\(\) => onAskDanger\("reissue"\)\}/u);
  assert.match(panel, /data-screen-ended=""/u);
  // 접근 해제와 삭제는 종료와 상관없이 그대로다.
  assert.match(panel, /disabled=\{locked \|\| Boolean\(screen\.revokedAt\)\} onClick=\{\(\) => onAskDanger\("revoke"\)\}/u);
  assert.match(panel, /disabled=\{locked\} onClick=\{\(\) => onAskDanger\("delete"\)\}/u);
});
