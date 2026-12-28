'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '../apps/web/app');
const read = (file) => fs.readFileSync(path.join(web, file), 'utf8');
const work = read('staff/StaffEventWork.tsx');
const panel = read('staff/DeskRecentPanel.tsx');
const camera = read('CameraScan.tsx');
const globals = read('globals.css');

test('a phone scan no longer waits in line for a name tag handover (IO-D02)', () => {
  assert.doesNotMatch(work, /\blineMode\b|\blineScan\b|\blineAvailable\b|&line=1|줄 스캔/);
  assert.doesNotMatch(work, /"arrival\.record"/);
});

test('a name tag can be printed again for a person who already left; printing writes nothing', () => {
  const identity = work.slice(work.indexOf('async function readNameTagIdentity'), work.indexOf('// Timers and one-shot feedback'));
  assert.doesNotMatch(identity, /!person\.inside/);
  assert.match(identity, /person\.revoked === true/);
  assert.match(identity, /item\.action === "IN" && item\.corrected === false/);
  assert.doesNotMatch(panel, /sendDesk|operatorFetch\([^)]*method/);
});

test('the recent list is always on screen, with a detail drawer and manual print per row', () => {
  assert.match(work, /import DeskRecentPanel from/);
  assert.match(work, /const deskPanel = renderDeskPanel\(embedded \? "plain" : "card"\);/);
  assert.match(work, /\{deskPanel \?\? <p className=\{prizeStyles\.sideHint\}>출입 기록을 확인할 수 없습니다\.<\/p>\}/, 'beside the scan on a wide screen');
  assert.match(work, /\{!wide && activeTask === "desk" && \(consoleStatus \?\? deskPanel\) \?/, 'below it on a narrow one');
  assert.match(panel, /최근 처리/);
  assert.match(panel, /다시 확인/);
  assert.match(panel, /참가자 정보/);
  assert.match(panel, /명찰 인쇄/);
  assert.match(panel, /<ConsoleDialog title="참가자 정보"/);
  for (const tag of panel.match(/<ProductButton\b[^>]*>/g) ?? []) {
    assert.match(tag, /variant="(ghost|secondary|primary|destructive)"/, 'every new button has an explicit role');
  }
});

test('the kiosk keeps the recent list and the screen mode comes from the desk', () => {
  assert.doesNotMatch(globals, /kiosk-mode \.activity-list/);
  assert.match(work, /arrivalDesk\?\.mode === "kiosk" \|\| arrivalDesk\?\.mode === "tablet"/);
  assert.match(work, /setKiosk\(deskMode === "kiosk"\)/);
});

test('the tablet desk points the front camera and draws a face guide; nothing is recorded', () => {
  assert.match(work, /facing=\{deskMode === "tablet"/);
  assert.match(work, /guide=\{deskMode === "tablet"/);
  assert.match(camera, /facingMode: facing/);
  assert.match(camera, /facing = "environment"/);
  assert.match(camera, /\[manualHint, attempt, facing\]/);
  assert.doesNotMatch(camera, /MediaRecorder|toDataURL|toBlob|face-api|FaceDetector/);
});

test('full screen is a tap and a desk can open in its own window', () => {
  assert.match(work, /requestFullscreen/);
  assert.match(work, /새 창으로 열기/);
  assert.match(work, /window\.open\(/);
});

test('the scan result shows the scanned person\'s desk information without opening 최근 처리', () => {
  const hook = read('staff/use-desk-participant.ts');
  const css = read('staff/staff-event-work.module.css');
  // One shared read, aborted on unmount or participant change, used by the drawer and the overlay.
  assert.match(hook, /export function useDeskParticipant/);
  assert.match(hook, /new AbortController\(\)/);
  assert.match(hook, /controller\.abort\(\)/);
  assert.match(panel, /useDeskParticipant\(/);
  assert.match(work, /useDeskParticipant\(deskMode === "desk" && /, 'kiosk and tablet never read the participant');
  assert.doesNotMatch(panel, /operatorFetch/);
  // Desk IN/OUT scans only: never a stamp, a historical record or a correction conflict.
  assert.match(work, /const showDeskInfo = deskMode === "desk" && result\.kind === "ok" && result\.action !== "STAMP" && !historicalScan && !result\.correctionChanged/);
  // Phone is masked on the result (public-facing screens), the drawer keeps the full number.
  assert.match(work, /maskPhone\(deskInfo\.detail\.phone\)/);
  assert.match(panel, /\{ label: "연락처", value: csvPhone\(detail\.phone\) \}/);
  assert.match(work, /<dl className=\{prizeStyles\.deskInfo\}/);
  assert.match(work, /row\.value \|\| "입력 없음"/);
  // A failed read says so in one line and never implies the entry failed.
  assert.match(work, /처리는 완료됐습니다\./);
  // The info needs time to read: at least 5 s on the auto modes; the scanner desk still holds.
  assert.match(work, /plainSuccess \? \(showDeskInfo \? 5000 : successBand \? 3000 : 1500\)/);
  assert.match(work, /const holdForNextScan = wide && !cameraMounted && !embedded;/);
  // 2026-12-16 HD1 (docs/design-decisions.md): the console desk (embedded) no longer hands back by itself in desk mode either; deskHold keeps the result until 「다음 참가자」.
  assert.match(work, /const deskHold = !deskAuto && deskHoldActive\(\{/, 'a device may be set to move on by itself');
  assert.match(css, /\.deskInfo dd \{[^}]*word-break: keep-all/);
  assert.match(css, /\.overlay\[data-band\] \.deskInfo/);
  assert.doesNotMatch(css.slice(css.indexOf('.deskInfo {')), /#[0-9a-fA-F]{3,6}\b/);
});

test('maskPhone keeps only the area prefix and the last four digits', async () => {
  const src = read('staff/use-desk-participant.ts');
  const body = src.slice(src.indexOf('export function maskPhone'), src.indexOf('// Pass null'));
  const maskPhone = new Function(`${body.replace('export function', 'function')}; return maskPhone;`.replace(/: string/g, '').replace(/\(phone\)/, '(phone)'))();
  assert.equal(maskPhone('010-1234-5678'), '010-****-5678');
  assert.equal(maskPhone('01012345678'), '010-****-5678');
  assert.equal(maskPhone(''), '');
  assert.equal(maskPhone('12'), '****');
});
