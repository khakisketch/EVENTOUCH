'use strict';
// Reopened 2026-11-24 (전수 점검 M1~M12): MMS photos shrink in the browser instead of being refused,
// manual reservations say "직접 실행 필요" everywhere, scheduled details show the body, 알림톡 without an
// approved template says so, the auto-notify card separates unsaved changes from saved state, and a
// hand-made 전날 리마인드 warns when the automatic reminder is already on. No confirmed screen layout changes.
const test = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const WORKSPACE = readMessageWorkspaceSource();
const { loadWebModule } = require('./helpers/web-module.cjs');
const IMAGE_FIT = read('apps/web/lib/image-fit.ts');

test('M1: formatImageBytes names the limit and the file size the way people read them', () => {
  const start = IMAGE_FIT.indexOf('export function formatImageBytes');
  const end = IMAGE_FIT.indexOf('\n}\n', start);
  const code = stripTypeScriptTypes(`${IMAGE_FIT.slice(start, end + 3).replace(/^export /u, '')}\nmodule.exports = { formatImageBytes };`);
  const module_ = { exports: {} };
  new Function('module', code)(module_);
  const { formatImageBytes } = module_.exports;
  assert.equal(formatImageBytes(200000), '200KB');
  assert.equal(formatImageBytes(600000), '600KB');
  assert.equal(formatImageBytes(3_500_000), '3.5MB');
});

test('M1: fitImage keeps its signature and defaults, adds a JPEG-only option and a limit-aware message', () => {
  assert.match(IMAGE_FIT, /fitImage\(file: File, maxBytes = NOTICE_IMAGE_MAX_BYTES, options: FitOptions = \{\}\)/u);
  assert.match(IMAGE_FIT, /requireJpeg/u);
  assert.doesNotMatch(IMAGE_FIT, /600KB 이하로 줄/u, 'the limit comes from maxBytes, not a fixed string');
  assert.match(IMAGE_FIT, /\$\{limit\} 이하로 줄이지 못했습니다/u);
});

test('M1: MMS photo upload shrinks to JPEG 200,000 bytes before upload and uses the fitted file', () => {
  assert.match(WORKSPACE, /const MMS_IMAGE_MAX_BYTES = 200000;/u);
  assert.match(WORKSPACE, /fitImage\(file, MMS_IMAGE_MAX_BYTES, \{ requireJpeg: true \}\)/u);
  assert.match(WORKSPACE, /내 파일 \$\{formatImageBytes\(file\.size\)\} · \$\{formatImageBytes\(MMS_IMAGE_MAX_BYTES\)\} 이하로 줄이지 못했습니다\. 더 작은 사진을 선택해 주세요\./u);
  assert.match(WORKSPACE, /file: target, commandId: commandId\(\), uncertain: false/u, 'the upload attempt carries the fitted file so a retry reuses it');
  assert.match(WORKSPACE, /accept="image\/jpeg,image\/png,image\/webp"/u);
  assert.doesNotMatch(WORKSPACE, /JPG 200KB 이하/u);
});

test('M2: manual reservations say 직접 실행 필요 in the schedule zone, the confirm and the history', () => {
  // Reopened 2026-11-26 (owner): a reservation goes out by itself where the server can run it, so 직접 실행 is the
  // fallback; its line, not a sentence note, tells the operator what to press.
  assert.match(WORKSPACE, /id="campaign-schedule-mode"[^>]*aria-label="예약 실행 방식"/u);
  assert.match(WORKSPACE, /가 지나면 「보낸 내역」에서 「지금 보내기」를 눌러야 나갑니다/u);
  assert.match(WORKSPACE, /에 자동으로 나갑니다/u);
  assert.match(WORKSPACE, /scheduleModeDefault\(state\.messageSchedule, state\.integrations\.connected\)/u, 'automatic only where this server can run it');
  assert.match(WORKSPACE, /정한 시각이 지나면 「보낸 내역」에서 「지금 보내기」를 눌러야 나갑니다/u, 'the review confirm says it');
  assert.match(WORKSPACE, /예약했습니다\. 정한 시각이 지나면 「지금 보내기」를 눌러야 나갑니다\./u, 'the detail window names it on the reservation');
  assert.match(WORKSPACE, /id="message-overdue-alert"/u);
  assert.match(WORKSPACE, /scheduleMode: "MANUAL",\n/u, 'the default stays MANUAL');
});

test('M4: 알림톡 without an approved template explains it and keeps the SMS body out of the preview', () => {
  assert.match(WORKSPACE, /승인된 템플릿이 없습니다/u);
  assert.match(WORKSPACE, /알림톡을 쓰려면 승인된 템플릿을 선택해야 합니다\./u);
  assert.match(WORKSPACE, /needsTemplate \? <span className=\{look\.bubbleEmpty\}>/u);
  assert.doesNotMatch(WORKSPACE, /Solapi 승인 ID가 있는 템플릿을 선택해야 합니다/u);
  assert.doesNotMatch(read('apps/web/lib/message-composition.ts'), /Solapi 승인 ID가 있는/u);
});

test('M6: the two reminder paths warn about each other', () => {
  assert.match(WORKSPACE, /loadedPurpose\?\.key === "basic-reminder" && autoReminderOn/u);
  assert.match(WORKSPACE, /전날 안내가 이미 켜져 있습니다\. 같은 문자가 두 번 갈 수 있습니다/u);
  // 손으로 예약한 전날 안내가 있으면, 자동 안내를 켜기 전에 두 번 갈 수 있다고 말한다. 자동으로 만든 것과 이미 보낸 것은 세지 않는다.
  const auto = loadWebModule('app/console/events/[id]/messages/templates/auto-model.ts');
  const facts = auto.autoFactsOf({ name: '행사', date: '2026-12-31' }, { messages: [
    { status: 'SCHEDULED', title: '전날 안내' }, { status: 'SCHEDULED', title: '전날 안내 (자동)' }, { status: 'SENT', title: '전날 안내' },
  ] });
  assert.equal(facts.booked, 1);
  assert.ok(auto.turnOnWords('reminder', facts, true).notes.some((note) => /직접 예약한 전날 안내가 1건 있어 같은 문자가 두 번 갈 수 있습니다/u.test(note)));
  assert.ok(auto.turnOnWords('confirmed', facts, true).notes.every((note) => !/두 번/u.test(note)), 'only the reminder can overlap');
});

