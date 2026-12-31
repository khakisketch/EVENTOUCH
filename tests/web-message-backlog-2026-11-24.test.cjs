'use strict';
// 2026-11-24 전수 점검(M1~M12)에서 남은 약속: 큰 사진은 거절하지 않고 브라우저에서 줄이고, 자동 전날 안내와 직접 예약한 전날 안내는 서로 알려 준다.
// 눌러야 나가는 예약과 승인을 기다리는 알림톡의 말은 web-message-send-steps와 web-sent-history가 실제 모듈로 확인한다.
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

test('M1: a photo is shrunk to JPEG 200,000 bytes before upload, and a retry of the same file reuses its number', () => {
  assert.match(WORKSPACE, /const MMS_IMAGE_MAX_BYTES = 200000;/u);
  assert.match(WORKSPACE, /const fitted = await fitImage\(file, MMS_IMAGE_MAX_BYTES, \{ requireJpeg: true, within: MMS_IMAGE_WITHIN \}\);\s*if \("error" in fitted\) \{ setError\(fitted\.error\); return; \}/u, 'a photo that cannot shrink enough says so');
  assert.match(WORKSPACE, /if \(upload\.current\?\.key !== key\) upload\.current = \{ key, id: randomCommandId\(\) \};\s*const saved = await uploadEventFile\(eventId, fitted\.file, upload\.current\.id\);/u, 'the fitted file is what goes up');
  assert.match(WORKSPACE, /accept="image\/png,image\/jpeg,image\/webp"/u);
  assert.match(WORKSPACE, /사진 문자는 요금이 더 듭니다/u);
  assert.doesNotMatch(WORKSPACE, /JPG 200KB 이하/u);
});

test('M6: the two reminder paths warn about each other', () => {
  // 자동 전날 안내가 켜져 있으면 보내기가 누르기 전에 말한다(web-message-send-steps).
  // 손으로 예약한 전날 안내가 있으면, 자동 안내를 켜기 전에 두 번 갈 수 있다고 말한다. 자동으로 만든 것과 이미 보낸 것은 세지 않는다.
  const auto = loadWebModule('app/console/events/[id]/messages/templates/auto-model.ts');
  const facts = auto.autoFactsOf({ name: '행사', date: '2026-12-31' }, { messages: [
    { status: 'SCHEDULED', title: '전날 안내' }, { status: 'SCHEDULED', title: '행사 전 안내', autoNotice: { kind: 'reminder' } }, { status: 'SCHEDULED', title: '전날 안내', autoNotice: { kind: 'reminder' } }, { status: 'SENT', title: '전날 안내' },
  ] });
  assert.equal(facts.booked, 1);
  assert.ok(auto.turnOnWords('reminder', facts, true).notes.some((note) => /직접 예약한 전날 안내가 1건 있어 같은 문자가 두 번 갈 수 있습니다/u.test(note)));
  assert.ok(auto.turnOnWords('confirmed', facts, true).notes.every((note) => !/두 번/u.test(note)), 'only the reminder can overlap');
});

