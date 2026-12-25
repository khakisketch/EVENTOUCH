// Contracts for the operator-console information batch: what an agency
// operator must see to finish a task without guessing.
"use strict";

const assert = require("node:assert/strict");
const { readMessageWorkspaceSource } = require("./helpers/message-sources.cjs");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..", "apps", "web", "app");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("a draw prize names its draw program and links to that program", () => {
  const rewards = read("console/events/[id]/rewards/RewardsWorkspace.tsx");
  // The prize points at a draw program (source.programId), not at a module:
  // looking the name up in the module list hid every program name.
  assert.match(rewards, /workspace\.drawPrograms/);
  assert.match(rewards, /drawTitles\.set\(program\.id, text\(program\.name/u);
  assert.doesNotMatch(rewards, /module\.type === "draw" && typeof module\.id === "string"/u);
  assert.match(rewards, /drawProgramId: programId/);
  // The link must land on the program row, not the section top.
  assert.match(rewards, /#draw-program-\$\{encodeURIComponent\(reward\.drawProgramId\)\}/u);
  const draws = read("console/events/[id]/draws/DrawsWorkspace.tsx");
  assert.match(draws, /`draw-program-\$\{program\.id\}`/u);
});

test("group assignment states its visible-only scope when rows are hidden", () => {
  const list = read("console/events/[id]/participants/ParticipantList.tsx");
  assert.match(list, /필터 밖 \$\{hiddenSelectedCount\}명/u);
  assert.match(list, /승인·그룹은 현재 필터만, 메시지는 전체 선택/u);
  assert.match(list, /화면 밖에서 선택한 \$\{hiddenSelectedCount\}명은 이번 지정에 포함되지 않습니다/u);
});

test("the report analysis names the approval backlog and the create dialog warns", () => {
  const reports = read("console/events/[id]/reports/ReportsWorkspace.tsx");
  // Reopened 2026-11-20: the analysis counts are the shared StatCard.
  assert.match(reports, /<StatCard tone="wait" label="승인 대기" value=\{state\.metrics\.pending\} unit="명" \/>/u);
  assert.match(reports, /승인 대기 \{pendingApproval\}명 · 현재 집계로 저장하며 이후 승인은 반영되지 않습니다/u);
  assert.match(reports, /participants\?status=PENDING/u);
});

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

test("message templates use delivery families and leave photo type to composition", () => {
  const messages = readMessageWorkspaceSource();
  // Reopened 2026-12-06 (owner: W14 별도 작성 페이지): the channel picker lives in the template drawer.
  const drawer = read("console/events/[id]/messages/templates/TemplateEditorDrawer.tsx");
  assert.match(drawer, /id="template-channel"/u);
  assert.match(drawer, /options=\{TEMPLATE_CHANNEL_CHOICES\}/u);
  for (const channel of ['SMS', 'ALIMTALK']) assert.match(messages, new RegExp(`value: "${channel}"`));
  assert.match(messages, /TEMPLATE_CHANNEL_CHOICES = MESSAGE_CHANNEL_CHOICES\.map/u);
  assert.match(messages, /사진은 발송할 때 첨부합니다\. 내용과 사진에 따라 문자 유형이 자동 결정됩니다/u);
  // W16: a failed send retries, executes or cancels in its drawer, and the row offers content/target reload plus rewrite.
  assert.match(messages, /내용·대상 불러오기/u);
  assert.match(messages, /이 내용으로 새로 작성/u);
});

test("the stage-board output says when a selection is not applied yet", () => {
  // Reopened 2026-11-20: the output picker moved from 출입 관리 to 현장 모드.
  const live = read("console/events/[id]/live/LivePanes.tsx");
  assert.match(live, /선택한 출력은 아직 적용되지 않았습니다/u);
  assert.match(live, /displayChoice !== "" && displayChoice !== currentKey/u);
});

test("ending a stage protects participant work and explains the report capture basis", () => {
  const settings = read("console/events/[id]/StageTransition.tsx"); // 2026-12-14: the confirmation moved with the executor to the 개요
  assert.match(settings, /nextStage === "ENDED" \? </u);
  assert.match(settings, /승인 대기 등 필요한 참가자 처리는 종료 전에 마치세요/u);
  assert.match(settings, /결과 보고서는 생성 시점 값으로 고정됩니다/u);
  assert.match(settings, /마지막 집계가 필요하면 종료한 뒤 새 보고서를 만드세요/u);
  assert.doesNotMatch(settings, /공유 완료/u, 'the removed 공유 완료 record is not mentioned any more');
});
