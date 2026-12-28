"use strict";

// Reopened 2026-11-24 (전수 점검 백로그, 담당 R: 당일·결과). No approved composition changes: these are
// flows, copy, states and spacing inside the locked screens. Source contracts only; rendering rides the
// browser audits in scripts/.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const EVENT = path.join(__dirname, "..", "apps", "web", "app", "console", "events", "[id]");
const read = (...parts) => fs.readFileSync(path.join(EVENT, ...parts), "utf8");
const live = read("live", "LivePanes.tsx");
const liveWorkspace = read("live", "LiveWorkspace.tsx");
const liveCss = read("live", "live.module.css");
const reports = read("reports", "ReportsWorkspace.tsx");

test("R1/R2 현장 모드 지급은 그 줄에서 먼저 확인하고, 버튼은 줄어들지 않는다", () => {
  assert.match(live, /onClick=\{\(\) => setPendingRewardId\(reward\.id\)\}>지급 처리<\/ProductButton>/u, "the button only opens the confirm");
  assert.match(live, /\$\{eulParticle\(reward\.name\)\} 지급할까요\? 처리한 뒤에는 취소할 수 없습니다\./u);
  assert.match(live, /confirmLabel="지급 처리하기"/u);
  assert.match(live, /onConfirm=\{\(\) => \{ setPendingRewardId\(null\); onFulfill\(reward\); \}\}/u, "the write happens only after the confirm");
  assert.doesNotMatch(live, /onClick=\{\(\) => onFulfill\(reward\)\}/u);
  assert.match(liveCss, /\.rewardAct\s*\{[^}]*flex:\s*none[^}]*white-space:\s*nowrap/su, "long names never squeeze the button to 지..");
  assert.match(liveCss, /\.rewardWho\s*\{[^}]*overflow-wrap:\s*anywhere/su);
});

test("R6 입장 수는 (%)를 등록 옆에, 정원은 뒤에 두고 명단 링크를 둔다 (스태프 화면 링크는 2026-12-02 동결로 숨김)", () => {
  // Reopened 2026-11-26: the denominator is approved people and "지금 안에" sits before the capacity.
  assert.match(liveWorkspace, /승인 \{model\.approved\} \(\{entryPct\}%\)<em> · 지금 안에 \{model\.inside\}<\/em><em>\{model\.capacity \? ` · 정원 \$\{model\.capacity\}` : ""\}<\/em>/u);
  assert.match(liveWorkspace, /\$\{base\}\/participants`\}>명단 보기</u);
  assert.doesNotMatch(liveWorkspace, /href="\/staff"/u, "the /staff link is hidden while the staff entry is frozen (H10)");
});

test("R9 PDF: 슬라이드 보기를 새 탭으로 열고 인쇄 대화상자는 이미지가 뜬 뒤에만 연다", () => {
  assert.match(reports, /\/slides\$\{print \? "\?print=1" : present \? "\?present=1" : file \? "\?file=1" : ""\}/u);
  assert.match(reports, /window\.open\(url, "_blank", "noopener"\)/u);
  const view = fs.readFileSync(path.join(EVENT, "reports", "[reportId]", "slides", "SlidesView.tsx"), "utf8");
  assert.match(view, /window\.print\(\)/u);
  assert.match(view, /settled/u);
});

