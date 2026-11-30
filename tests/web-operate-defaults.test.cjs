'use strict';
// 2026-11-30 운영 기본값: per-event choices with defaults an event team can keep.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = (path) => fs.readFileSync(path, 'utf8');
const operations = read('apps/web/app/console/events/[id]/operations/OperationsWorkspace.tsx');
const rewards = read('apps/web/app/console/events/[id]/rewards/RewardsWorkspace.tsx');
const home = read('apps/web/app/event/[slug]/home/HomeShell.tsx');
const engage = read('apps/web/app/event/[slug]/engage/EngageClient.tsx');
const board = read('apps/web/app/screen/[slug]/DisplayBoard.tsx');
const programs = read('apps/web/app/console/events/[id]/programs/ProgramsWorkspace.tsx');
const reports = read('apps/web/app/console/events/[id]/reports/ReportsWorkspace.tsx');
const staff = read('apps/web/app/staff/StaffEventWork.tsx');
const capabilities = read('apps/web/lib/event-capabilities.ts');
const context = read('apps/web/lib/operator-context.ts');
const serverPermissions = require('../server/event-permissions.js');

test('new commands carry the same write scope on the server and in the console', () => {
  for (const [command, scope] of [['stamp.goal.save', 'booth'], ['booth.visit-correct', 'booth'], ['reward.unreceive', 'results']]) {
    assert.equal(serverPermissions.COMMAND_WRITE_SCOPE[command], scope, command);
    assert.match(capabilities, new RegExp(`"${command.replace('.', '\\.')}": "${scope}"`, 'u'), command);
  }
  assert.match(context, /if \(command === "stamp\.goal\.save"\)/u, 'the save is confirmed from the response');
  assert.match(context, /if \(command === "booth\.visit-correct"\) return typeof input\.visitId === "string" && result\.visitId === input\.visitId;/u);
});

test('the stamp goal is off by default, defaults to every booth, and warns when it cannot pay out', () => {
  assert.match(operations, /지금은 꺼져 있습니다\. 경품 이름을 넣으면 켜집니다\. 기본 기준은 전체 부스 수입니다\./u);
  assert.match(operations, /useState\(String\(goal\?\.count \?\? Math\.max\(1, boothCount\)\)\)/u);
  assert.match(operations, /경품 지급 기능이 꺼져 있어 완주해도 경품이 등록되지 않습니다/u);
  assert.match(operations, /완주 기준\(\{goal\.count\}곳\)이 등록된 부스 수\(\{boothCount\}곳\)보다 많습니다/u);
  assert.match(operations, /"ops-stamp-goal"/u);
});

test('a wrong stamp is corrected with a reason in the booth detail, and corrected stamps stop locking the mode', () => {
  assert.match(operations, /function BoothVisitList\(/u);
  assert.match(operations, /runCommand\("booth\.visit-correct", \{ visitId: visit\.id, reason: why \}/u);
  assert.match(operations, /disabled=\{busy \|\| blocked \|\| !why\.trim\(\)\}/u, 'no correction without a reason');
  assert.match(operations, /\.corrected === true\)\)\.length : null,/u, 'visitsCount counts active stamps only');
  assert.match(staff, /visit\.corrected \? "정정됨" : "인증 완료"/u);
  assert.match(staff, /스탬프 완주 · 「\{result\.stampGoalPrize\}」 지급 대기로 등록했습니다/u);
});

test('the attendee sees progress toward the goal and where to pick up', () => {
  assert.match(home, /완주까지 \$\{Math\.max\(0, goal\.count - stamped\)\}곳 남음/u);
  assert.match(home, /완주했습니다!/u);
  assert.match(home, /를 경품 지급 데스크에서 티켓 QR을 보여 주고 받으세요\./u);
  assert.match(home, /goalReward=\{state\.rewards\.find\(\(reward\) => reward\.id\.startsWith\("stampgoal-"\)\) \?\? null\}/u);
});

test('a received prize goes back to 지급 대기 only with a reason and a confirm', () => {
  assert.match(rewards, /type RewardCommand = "reward\.fulfill" \| "reward\.cancel" \| "reward\.unreceive";/u);
  assert.match(rewards, /const canUnreceive = state\.featureOn && canUndo && reward\.status === "RECEIVED";/u);
  assert.match(rewards, /canWriteEvent\(\{ role: state\.role, userId: state\.userId, memberships: state\.memberships, eventId \}, "reward\.unreceive"\)/u);
  assert.match(rewards, /attempt\.command === "reward\.unreceive" \? \["READY", "CANCELLED"\]/u, 'success is proven by the READY record');
  assert.match(rewards, /지급 대기로 돌아가고, 처리 기록과 사유/u);
  assert.match(rewards, /잘못 처리했다면 상세에서 사유를 적고 수령을 취소할 수 있습니다\./u);
});

test('a poll can keep its tally until close on phones and the board; the default stays live', () => {
  assert.match(programs, /resultsAfterClose: false,/u, 'new polls start with live results');
  assert.match(programs, /결과는 마감 후 공개 · 진행 중에는 참여 인원만 보입니다/u);
  assert.match(context, /Object\.hasOwn\(input, "resultsAfterClose"\) && \(module\.resultsAfterClose === true\) !== \(input\.resultsAfterClose === true\)/u);
  assert.match(engage, /결과는 투표가 마감된 뒤 공개됩니다\. 지금까지 \{module\.voteCount\}명이 참여했습니다\./u);
  assert.match(engage, /module\.resultsHidden \? option : `\$\{option\} · \$\{module\.counts\[index\] \?\? 0\}표`/u);
  assert.match(board, /\{module\.responseCount\}명 참여 · 결과는 마감 후 공개합니다/u);
});

test('Q&A goes public without a written answer and says so', () => {
  assert.doesNotMatch(programs, /답변을 입력한 뒤 공개하세요/u);
  assert.match(programs, /질문을 공개했습니다\. 답변은 무대에서 하거나 나중에 적을 수 있습니다\./u);
});

test('the report reads what each program decided, and older snapshots show nothing extra', () => {
  const start = reports.indexOf('function programOutcomeText');
  const source = reports.slice(start, reports.indexOf('\n}\n', start) + 2).replace('(program: Record<string, unknown>): string', '(program)');
  const outcome = new Function(`${source.replace(/\(row\) => \{\n      const item = typeof row === "object" && row !== null \? row as Record<string, unknown> : null;/u, '(row) => {\n      const item = typeof row === "object" && row !== null ? row : null;')}\nreturn programOutcomeText;`)();
  assert.equal(outcome({ results: [{ option: '면', count: 1 }, { option: '밥', count: 2 }] }), '밥 2표 · 면 1표');
  assert.equal(outcome({ correct: 2 }), '정답 2명');
  assert.equal(outcome({ responses: 3 }), '', 'an older snapshot adds nothing');
  assert.match(reports, /\$\{programOutcomeText\(program\) \? ` · \$\{programOutcomeText\(program\)\}` : ""\}`,/u, 'the PPTX line carries it too');
});
