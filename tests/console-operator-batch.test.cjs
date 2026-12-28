// Contracts for the operator-console information batch: what an agency
// operator must see to finish a task without guessing.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..", "apps", "web", "app");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("draw and stage actions name their own prerequisites", () => {
  const draws = read("console/events/[id]/draws/DrawsWorkspace.tsx");
  assert.match(draws, /실행 전제: \{runBlockers\.join\(" · "\)\}/u);
  assert.match(draws, /!program\.published \? "결과 공개 필요"/u);
  assert.match(draws, /!screenEnabled \? "행사장 출력 꺼짐"/u);
  assert.match(draws, /moduleNeedsPublishing \? "무대 프로그램 공개 필요"/u);
  assert.match(draws, /aria-describedby=\{runBlockers\.length \? runBlockerId : undefined\}/u);
  assert.match(draws, /무대 터치 실행 전제: \{stageOnlyBlockers\.join\(" · "\)\}/u);
  assert.match(draws, /결과 공개 허용/u);
});

test("the stage-board output says when a selection is not applied yet", () => {
  // Reopened 2026-11-20: the output picker moved from 출입 관리 to 현장 모드.
  const live = read("console/events/[id]/live/LivePanes.tsx");
  assert.match(live, /선택한 출력은 아직 적용되지 않았습니다/u);
  assert.match(live, /displayChoice !== "" && displayChoice !== currentKey/u);
});

