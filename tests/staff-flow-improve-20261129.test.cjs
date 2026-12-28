'use strict';

// Owner-approved staff flow changes (2026-11-29, design-review/ux-flow-improve-1-staff.html):
// 1. a plain success while the camera runs is a band and the camera keeps reading,
// 2. the first-visit direction check and the camera start are one button,
// 3. a name search row finishes with one 「입장」 tap.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../apps/web/node_modules/typescript');

const work = fs.readFileSync(path.join(__dirname, '../apps/web/app/staff/StaffEventWork.tsx'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../apps/web/app/staff/staff-event-work.module.css'), 'utf8');

test('a plain success over a running camera is a band and the camera keeps reading', () => {
  assert.match(work, /const successBand = plainSuccess && autoNext && cameraMounted && !printCurrent;/);
  assert.match(work, /const scanSuspended = submitting \|\| \(result\.kind !== "idle" && !successBand\)/);
  assert.match(work, /data-band=\{successBand \|\| undefined\}/);
  // The band stays three seconds so a missed result can still be read; the full face stays 1.5 seconds.
  assert.match(work, /plainSuccess \? \(showDeskInfo \? 5000 : successBand \? 3000 : 1500\)/);
  // Only a plain success can be a band: every decision the result holds on is part of plainSuccess.
  const plain = work.slice(work.indexOf('const plainSuccess ='), work.indexOf('const infoFailure'));
  // 2026-12-16 HD1 (docs/design-decisions.md): a desk-mode desk without a camera holds its result until 「다음 참가자」, so it is never a plain success either.
  // The band itself needs the camera (cameraMounted) and deskHold needs no camera: the two never apply together.
  for (const hold of ['!correctionLocked', '!rewardCollectUncertain', '!directionReview', '!nametagOpen', '!writeLocked', '!correctUnknown', '!rewardHold', 'sheet === null', '!deskHold']) {
    assert.ok(plain.includes(hold), `a band never shows while ${hold}`);
  }
  assert.match(work, /const deskHold = deskHoldActive\(\{\r?\n\s*deskMode, kiosk, activeTask, cameraMounted,/, 'HD1: the hold ends where the camera band begins');
  assert.match(work, /\{plainSuccess && !successBand \? <p className=\{prizeStyles\.tapHint\}/);
  assert.match(work, /\(correctableCheck \|\| correctUnknown\) && !successBand/, 'the correction link lives in the recent sheet while the band shows');
  assert.match(css, /\.overlay\[data-band\]\s*\{[^}]*inset:\s*0 0 auto/s, 'the band covers only the top of the camera');
  assert.doesNotMatch(css, /\.overlay\[data-band\][^{]*\{[^}]*(?:#[0-9a-fA-F]{3,8}\b|font-size:\s*[0-9.]+px)/s, 'tokens only');
});

test('direction check and camera start are one button; changed or unknown directions keep their wording', () => {
  assert.match(work, /async function confirmChangedDeskDirection\(startCamera = false\)/);
  assert.match(work, /if \(startCamera\) setCameraOpen\(true\);/);
  // Only where the camera button is the bar's main action and the result is idle; a held result keeps the old confirm.
  assert.match(work, /const directionStart = Boolean\(directionReview\?\.to && selectedDesk && !deskClosed && !embedded && !deskCameraTile && !cameraMounted && cameraOffered && activeTask === "desk" && result\.kind === "idle"\);/);
  assert.match(work, /void confirmChangedDeskDirection\(true\)/);
  assert.match(work, /`\$\{directionLabel\} 받기 시작 · 카메라 켜기`/);
  assert.match(work, /`\$\{directionLabel\}으로 바꿔 시작`/, 'a changed direction is named on the button');
  assert.match(work, /이전에 확인한 방향은 \$\{directionReview\.from === "OUT" \? "퇴장" : "입장"\}입니다\. 현재 방향은 \$\{directionLabel\}입니다\./);
  // The confirm still runs before the camera opens: the camera only starts after the review is cleared.
  const confirm = work.slice(work.indexOf('async function confirmChangedDeskDirection'), work.indexOf('async function refreshManualRoster'));
  assert.ok(confirm.indexOf('delete remaining[id]') < confirm.indexOf('if (startCamera) setCameraOpen(true)'));
  assert.ok(confirm.indexOf('current !== shown.to') < confirm.indexOf('if (startCamera) setCameraOpen(true)'), 'a direction that changed again never starts the camera');
  // Without the single start button (no camera, laptop desk, console) the review section and its confirm stay.
  assert.match(work, /\) : directionReview \? \(\s*<section className=\{prizeStyles\.directionReview\}/);
  assert.match(work, /`\$\{directionReview\.to === "IN" \? "입장" : "퇴장"\} 업무 확인`/);
});

test('name search finishes with one row button; the sentence block folds', () => {
  assert.doesNotMatch(work, /manualIdentityConfirmed|manualTarget|staff-manual-confirm|이름·소속을 직접 확인했습니다|확인한 참가자 (입장|퇴장) 처리/);
  assert.match(work, /onClick=\{\(\) => void submitTicket\("", false, person\)\}>\{isExitDesk \? "퇴장" : "입장"\}<\/ProductButton>/);
  // Duplicate names or a missing company stay disabled for the 책임자 check, as does anyone not confirmed.
  // 2026-12-16 HD3: 데스크 모드 보류 중에는 이 행도 꺼진다(「다음 참가자」 전에 새 입장을 시작하지 않는다).
  assert.match(work, /needsAssistance \|\| person\.status !== "APPROVED" \|\| deskHold\}\s*\n\s*aria-label=\{`\$\{person\.name\} \$\{person\.company \|\| "소속 미입력"\} \$\{isExitDesk \? "퇴장" : "입장"\} 처리`\}/);
  assert.match(work, /<summary>도움말 더 보기<\/summary>/);
  assert.doesNotMatch(css, /\.manualConfirm/);
});

test('submitTicket takes a row person only while the roster still shows them as one approved, named person', async () => {
  const slice = (from, to) => work.slice(work.indexOf(from), work.indexOf(to));
  const source = `${slice('function identityKey', '// The browser cannot tell')}\n${slice('async function submitTicket', 'async function onScan')}`;
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const person = (id, name, company, status = 'APPROVED') => ({ id, name, company, status });
  const run = async (target, roster) => {
    const calls = [];
    const sandbox = {
      scanAnswerMs: () => 6000, scanResendDelay: () => null, resendableStatus: () => false,
      assignment: { id: 'assignment' }, activeScope: { eventId: 'event' }, activeTask: 'desk', deskId: 'desk',
      boothId: '', selectedDesk: { name: '본관', action: 'IN' }, selectedBooth: null, deskParticipants: roster,
      scanBusyRef: { current: false }, pendingScanRef: { current: null }, pendingScanIdRef: { current: new Map() },
      receiptRefreshRef: { current: false }, rewardRequestRef: { current: null },
      scanFocusAtSubmitRef: {}, scanEditAtSubmitRef: {}, scanEditRevisionRef: { current: 0 },
      ready: true, submitting: false, writeLocked: false, rewardLookupLoading: false, rewardCollectingId: null,
      document: { activeElement: null }, window: { setTimeout: () => 1, clearTimeout: () => {} }, AbortController,
      randomCommandId: () => 'command', setSubmitting: () => {}, setCameraOpen: () => {},
      setResult: () => {}, setTicketCopyNotice: () => {}, clearRewardPanel: () => {},
      setLastScannedTicket: () => {}, setRewardTarget: () => {}, setTargetRewards: () => {}, setRewardDataLoaded: () => {},
      setEntryMode: () => {}, setSheet: () => {}, setLastScan: () => {},
      setTicket: () => {}, load: async () => {}, rewardEnabled: false, directory: {}, setManualQuery: () => {},
      setPrintJob: () => {}, setScannerNotice: () => {}, autoPrintRef: { current: false },
      printedParticipantsRef: { current: new Set() }, setHanded: () => {}, setDeviceChecks: () => {}, addDeviceCheck: () => [],
      abandonOperatorAttempt: () => {}, forgetOperatorReceipt: () => {},
      operatorFetch: async (url, options) => {
        calls.push(JSON.parse(options.body));
        return { ok: true, json: async () => ({ id: 'p', name: '김참가', action: 'IN', checkId: 'check' }) };
      },
    };
    vm.createContext(sandbox);
    vm.runInContext(js, sandbox);
    await sandbox.submitTicket('', false, target);
    return calls;
  };
  const kim = person('p1', '김참가', '삼성전자');
  const sent = await run(kim, [kim, person('p2', '이참가', 'LG')]);
  assert.equal(sent.length, 1, 'one tap sends the request');
  assert.deepEqual(sent[0].payload, { deskId: 'desk', expectedAction: 'IN', participantId: 'p1', expectedIdentity: { name: '김참가', company: '삼성전자' } });
  assert.equal((await run(kim, [kim, person('p3', '김참가', '삼성전자')])).length, 0, 'the same name and company twice needs the 책임자');
  assert.equal((await run(person('p4', '박참가', ''), [person('p4', '박참가', '')])).length, 0, 'no company needs the 책임자');
  const waiting = person('p5', '최참가', '현대', 'PENDING');
  assert.equal((await run(waiting, [waiting])).length, 0, 'someone not confirmed is never processed');
  assert.equal((await run(kim, [person('p1', '김바뀜', '삼성전자')])).length, 0, 'a person whose name changed since the list loaded is not processed');
});
