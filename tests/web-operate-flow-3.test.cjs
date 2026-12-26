'use strict';
// 2026-11-30 운영 흐름 3: defects and dead ends found in the event-day sweep.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { readCloseSnapshot, linearCloseProgress } = require('../apps/web/app/console/console-event-close.ts');

const read = (path) => fs.readFileSync(path, 'utf8');
const live = read('apps/web/app/console/events/[id]/live/LivePanes.tsx');
const liveModel = read('apps/web/app/console/events/[id]/live/live-model.ts');
const liveSchedule = read('apps/web/app/console/events/[id]/live/live-schedule.ts');
const programs = read('apps/web/app/console/events/[id]/programs/ProgramsWorkspace.tsx');
const home = read('apps/web/app/event/[slug]/home/HomeShell.tsx');
const board = read('apps/web/app/screen/[slug]/DisplayBoard.tsx');
const roster = read('apps/web/app/console/events/[id]/participants/ParticipantList.tsx');
const reissue = read('apps/web/app/console/events/[id]/participants/TicketReissue.tsx');
const operations = read('apps/web/app/console/events/[id]/operations/OperationsWorkspace.tsx');

test('a revealed quiz offers no reopen in live mode or the programs list', () => {
  assert.match(live, /type === "quiz" && selected\.revealed \? \([\s\S]{0,200}정답을 공개한 퀴즈입니다\. 이어서 진행하려면 새 퀴즈를 만드세요\./u);
  assert.match(programs, /const revealedQuiz = module\.type === "quiz" && module\.revealed;/u);
  assert.match(programs, /module\.status === "CLOSED" && !revealedQuiz && !entryDrawn \? \{ label: "다시 열기"/u);
});

test('the attendee sees their prizes on the roulette and stamp tabs with a concrete pickup step', () => {
  assert.match(home, /function PersonalRewards\(\{ rewards \}: \{ rewards: RewardEntitlement\[\] \}\)/u);
  assert.match(home, /\(activeTab === "roulette" \|\| activeTab === "stamp"\) && !state\.unavailable\.includes\(activeTab\) \? <PersonalRewards rewards=\{state\.rewards\} \/>/u);
  assert.match(home, /<PersonalRewards rewards=\{rewards\} \/>/u, 'the lucky tab keeps its list');
  assert.match(home, /경품 지급 데스크에서 티켓 QR을 보여 주세요\./u);
  assert.match(home, /reward\.status === "CANCELLED" \? "취소됨"/u);
});

test('a closed poll airs as its final tally, and the Q&A board follows the picked program', () => {
  assert.match(board, /const pollClosed = module\.status === "CLOSED";/u);
  assert.match(board, /\{pollClosed \? "최종 결과" : "투표 진행 중"\}/u);
  assert.match(board, /function boardQuestions\([\s\S]{0,300}question\.moduleId === moduleId/u);
  // 2026-12-25: the Q&A board stays up while questions come in (joining instructions), not only once one is approved.
  assert.match(board, /data\.display\.type === "qa"/u);
  assert.match(board, /휴대폰으로 질문을 보내 주세요/u);
  assert.match(board, /moduleId: text\(question\.moduleId\),/u);
  // Live mode counts the selected program's approved questions, not every program's.
  assert.match(liveModel, /question\.approved === true && question\.moduleId === module\.id/u);
  assert.match(liveSchedule, /module\.approvedQuestions \?\? options\.approvedQuestions/u);
  assert.match(live, /const selectedApprovedQuestions = model\.displayOptions\.modules\.find/u);
});

test('a capacity refusal links to the capacity setting and a waitlisted add says so', () => {
  assert.match(roster, /capacity: !stillUnconfirmed && \(data as \{ code\?: unknown \} \| null\)\?\.code === "CAPACITY_FULL"/u);
  assert.match(roster, /addError\.capacity \? <>\{" "\}<ProductLink href=\{`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/settings#settings-basics`\}>정원 조정<\/ProductLink>/u);
  assert.match(roster, /\$\{waitlisted \? " 정원이 차 있어 대기 명단에 넣었습니다\. 승인 전에는 입장할 수 없습니다\." : ""\}/u);
});

test('a reissued ticket hands off to the message composer without sending anything', () => {
  assert.match(reissue, /import \{ buildApprovedMessageHandoffHref \} from "\.\.\/\.\.\/\.\.\/console-handoff";/u);
  assert.match(reissue, /<ProductLink href=\{buildApprovedMessageHandoffHref\(eventId, \[person\.id\]\)\}>메시지 작성<\/ProductLink>/u);
  assert.doesNotMatch(reissue, /messages\.send|message\.send/u, 'no send from the reissue dialog');
});

test('a booth row warns before its stock runs out', () => {
  const start = operations.indexOf('function boothStockWarning');
  const source = operations.slice(start, operations.indexOf('\n}\n', start) + 2)
    .replace('(capacity: number, used: number): string | null', '(capacity, used)');
  const boothStockWarning = new Function(`${source}\nreturn boothStockWarning;`)();
  assert.equal(boothStockWarning(0, 50), null, 'no limit, no warning');
  assert.equal(boothStockWarning(100, 50), null);
  assert.match(boothStockWarning(100, 91), /수량 9개 남음/u);
  assert.match(boothStockWarning(100, 100), /수량 소진/u);
  assert.match(boothStockWarning(5, 4), /수량 1개 남음/u, 'a small booth still warns at its last one');
  assert.match(operations, /needsReview \? "운영 시간 확인 필요[^"]*" : boothStockWarning\(booth\.capacity, booth\.used\)/u);
});

test('the close flow warns about open draw rounds and unfinished prize handoffs without blocking', () => {
  const event = { stage: 'ENDED', features: ['draw', 'poll', 'reward'] };
  const base = {
    archivePreconditions: { version: 1, participantsAvailable: true, modulesAvailable: true, registrationAvailable: true, registrationOpen: false, openModules: 0 },
    reportSourceAvailability: { participants: true }, participants: [], modules: [], registrationOpen: false, reports: [],
  };
  const clean = readCloseSnapshot(event, base);
  assert.deepEqual([clean.openDrawWork, clean.rewardsUnfinished], [0, 0]);
  const busy = readCloseSnapshot(event, {
    ...base,
    drawPrograms: [{ id: 'a', status: 'OPEN' }, { id: 'b', status: 'CLOSED' }],
    voteConfig: { status: 'OPEN' }, rouletteConfig: { status: 'CLOSED' },
    rewards: [{ id: 'r1', status: 'READY' }, { id: 'r2', status: 'PENDING' }, { id: 'r3', status: 'RECEIVED' }, { id: 'r4', status: 'CANCELLED' }],
  });
  assert.deepEqual([busy.openDrawWork, busy.rewardsUnfinished], [2, 2]);
  assert.equal(busy.archiveAvailable, true, 'advisory only: archive stays available');
  const progress = linearCloseProgress('e', 'settings', busy, null, 'archive', '#settings-stage');
  assert.ok(progress.warnings.includes('럭키드로우·투표·룰렛 진행 중 2개'), progress.warnings.join(','));
  assert.ok(progress.warnings.includes('경품 지급 미완료 2건'), progress.warnings.join(','));
  // A switched-off feature has no screen to close its round, so it is not counted.
  assert.equal(readCloseSnapshot({ ...event, features: ['reward'] }, { ...base, drawPrograms: [{ id: 'a', status: 'OPEN' }], voteConfig: { status: 'OPEN' } }).openDrawWork, 0);
});

test('live mode offers a Q&A on air only when that program has its own approved question', () => {
  const { displayChoices } = require('../apps/web/app/console/events/[id]/live/live-schedule.ts');
  const qa = (id, approvedQuestions) => ({ id, title: id, type: 'qa', published: true, revealed: false, draws: [], approvedQuestions });
  const values = displayChoices({ notices: [], modules: [qa('morning', 1), qa('afternoon', 0)], approvedPhotos: 0, approvedQuestions: 1 }).map((choice) => choice.value);
  assert.ok(values.includes('qa|morning'));
  assert.equal(values.includes('qa|afternoon'), false, 'another program\'s question does not qualify it');
  // A module entry without its own count keeps the older global reading.
  const legacy = displayChoices({ notices: [], modules: [{ id: 'old', title: 'old', type: 'qa', published: true, revealed: false, draws: [] }], approvedPhotos: 0, approvedQuestions: 2 }).map((choice) => choice.value);
  assert.ok(legacy.includes('qa|old'));
});

test('a roster approval refused for capacity carries the same 정원 조정 link', () => {
  assert.match(roster, /if \(data\?\.code === "CAPACITY_FULL"\) setCapacityFailure\(serverMessage\);/u);
  assert.match(roster, /if \(data\?\.code === "CAPACITY_FULL"\) setCapacityFailure\(message\);/u);
  assert.equal((roster.match(/failure === capacityFailure \? <ProductLink/gu) ?? []).length, 2, 'banner and inspector');
});
