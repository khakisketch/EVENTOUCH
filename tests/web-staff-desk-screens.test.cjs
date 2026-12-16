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
  assert.equal((work.match(/\{deskPanel\}/g) ?? []).length, 2, 'embedded side and below-the-bar');
  assert.match(work, /renderDeskPanel\(true\)/);
  assert.match(panel, /최근 처리/);
  assert.match(panel, /다시 확인/);
  assert.match(panel, /참가자 정보/);
  assert.match(panel, /네임택 인쇄/);
  assert.match(panel, /presentation="drawer"/);
  for (const tag of panel.match(/<ProductButton\b[^>]*>/g) ?? []) {
    assert.match(tag, /variant="(ghost|primary)"/, 'every new button has an explicit role');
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
