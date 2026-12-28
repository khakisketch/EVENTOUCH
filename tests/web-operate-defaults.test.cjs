'use strict';
// 2026-11-30 운영 기본값: per-event choices with defaults an event team can keep.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = (path) => fs.readFileSync(path, 'utf8');
const home = read('apps/web/app/event/[slug]/home/HomeShell.tsx');
const engage = read('apps/web/app/event/[slug]/engage/EngageClient.tsx');
const board = read('apps/web/app/screen/[slug]/DisplayBoard.tsx');
const programs = read('apps/web/app/console/events/[id]/programs/ProgramsWorkspace.tsx');
const capabilities = read('apps/web/lib/event-capabilities.ts');
const context = read('apps/web/lib/operator-context.ts');
const serverPermissions = require('../server/event-permissions.js');

const staff = read('apps/web/app/staff/StaffEventWork.tsx');

test('new commands carry the same write scope on the server and in the console', () => {
  for (const [command, scope] of [['stamp.goal.save', 'booth'], ['booth.visit-correct', 'booth'], ['reward.unreceive', 'results']]) {
    assert.equal(serverPermissions.COMMAND_WRITE_SCOPE[command], scope, command);
    assert.match(capabilities, new RegExp(`"${command.replace('.', '\\.')}": "${scope}"`, 'u'), command);
  }
  assert.match(context, /if \(command === "stamp\.goal\.save"\)/u, 'the save is confirmed from the response');
  assert.match(context, /if \(command === "booth\.visit-correct"\) return typeof input\.visitId === "string" && result\.visitId === input\.visitId;/u);
});

test('the attendee sees progress toward the goal and where to pick up', () => {
  assert.match(home, /완주까지 \$\{Math\.max\(0, goal\.count - stamped\)\}곳 남음/u);
  assert.match(home, /완주했습니다!/u);
  assert.match(home, /eulParticle\(goal\.prize\)\} 경품 지급 데스크에서 티켓 QR을 보여 주고 받으세요\./u);
  assert.match(home, /goalReward=\{state\.rewards\.find\(\(reward\) => reward\.id\.startsWith\("stampgoal-"\)\) \?\? null\}/u);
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

test('a wrong stamp is corrected with a reason in the booth detail, and corrected stamps stop locking the mode', () => {
  assert.match(staff, /visit\.corrected \? "정정됨" : "인증 완료"/u);
  assert.match(staff, /스탬프 완주 · 「\{result\.stampGoalPrize\}」 지급 대기로 등록했습니다/u);
});
