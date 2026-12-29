'use strict';
// 2026-12-29 owner: 퇴장할 때 받을 경품은 화면 아래로 내려서 찾지 않고 스스로 뜨는 창으로 본다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const work = fs.readFileSync(path.join(__dirname, '../apps/web/app/staff/StaffEventWork.tsx'), 'utf8').replace(/\r\n/g, '\n');
const between = (from, to) => work.slice(work.indexOf(from), work.indexOf(to, work.indexOf(from)));

/** The two rules as the screen runs them (types removed). */
function rules() {
  const source = [between('function canHandOutReward', '/** 퇴장하는 사람을 세울 경품인지'), between('function awaitsHandout', '\n}\n')].join('\n') + '\n}';
  return new Function(`${source.replace(/\(reward: DeskReward\): boolean/gu, '(reward)')}; return { awaitsHandout };`)();
}

test('only a prize to hand over now, or one that needs a look, stops a person at the exit', () => {
  const { awaitsHandout } = rules();
  const reward = (status, method = 'ONSITE') => ({ id: 'r', name: '커피', status, method });
  assert.equal(awaitsHandout(reward('READY')), true);
  assert.equal(awaitsHandout(reward('PENDING')), true, 'the person to receive it is not chosen yet');
  assert.equal(awaitsHandout(reward('SOMETHING_NEW')), true, 'an unknown state is looked at, not skipped');
  assert.equal(awaitsHandout(reward('READY', '')), true);
  assert.equal(awaitsHandout(reward('RECEIVED')), false, 'already received');
  assert.equal(awaitsHandout(reward('CANCELLED')), false);
  assert.equal(awaitsHandout(reward('READY', 'GIFT')), false, 'a gift card is sent by the operator, not handed over here');
});

test('the exit scan opens the window by itself, and a list that could not be read opens it too', () => {
  const scan = between('if (isDesk && !recordStatus && scanAction === "OUT"', 'const refreshed = await load(true');
  assert.match(scan, /setPrizeView\(!rewards \|\| rewards\.some\(awaitsHandout\) \? "window" : "none"\);/u);
  assert.match(work, /const prizeWindowOpen = rewardHold && prizeView === "window" && rewardTarget !== null && sheet === null\n\s*&& !rewardCollectUncertain && !correctionLocked && !receiptLock;/u);
});

test('the window has the list, one way on, and no ticket field; the page keeps the full panel when it is closed', () => {
  const window = between('{prizeWindowOpen && rewardTarget ? (', '{rewardAsk.dialog}');
  assert.match(window, /\{rewardPanel\}/u);
  assert.match(window, /rewardDataLoaded && !prizesLeft \? "다음 참가자" : "건네지 않고 다음"/u);
  assert.match(window, /onClose=\{\(\) => setPrizeView\("page"\)\}/u, 'the ✕ keeps the prizes under the result');
  assert.match(window, /scannerNotice \? <StaffNote/u, 'a ticket scanned meanwhile is refused where it can be seen');
  assert.match(work, /\{prizeWindowOpen \? null : <ValidatedForm className=\{prizeStyles\.lookupForm\}/u);
  assert.match(work, /\{rewardHold && !prizeWindowOpen \? rewardPanel : null\}/u);
});

test('a handout whose answer was lost leaves the window: its recovery buttons are on the page', () => {
  const collect = between('async function collectReward', '// A valid QR for the wrong person');
  assert.match(collect, /if \(\[\.\.\.pendingRewardCommandsRef\.current\.values\(\)\]\.some\(\(entry\) => entry\.uncertain\)\) setPrizeView\("page"\);/u);
  assert.match(collect, /reward\.status !== "READY"\) return;/u, 'only a prize that is ready can be recorded');
});

test('only the prize to hand over now is orange; the next one takes over when it is given', () => {
  assert.match(work, /const nextPrizeId = targetRewards\.find\(\(reward\) => canHandOutReward\(reward\) && reward\.status === "READY"\)\?\.id;/u);
  assert.match(work, /variant=\{reward\.id === nextPrizeId \? "primary" : "secondary"\}/u);
});

test('the scanner stays refused while prizes wait', () => {
  assert.match(between('function scanRefused()', 'function onScannerCode'), /rewardHold\)/u);
});
