'use strict';

// 새 행사 만들기는 한 화면에 하나씩 묻는다. 어느 크기에서도 나가는 길(닫기·이전 질문)과 답하는 버튼이
// 가려지지 않는지는 진짜 브라우저 점검(web-event-card-a2-audit)이 본다. 여기서는 그 점검이 빠뜨리지 않는지만 본다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');
const read = (rel) => fs.readFileSync(path.join(WEB, rel), 'utf8');

test('the browser check walks every question of the new-event window at four sizes', () => {
  const root = path.join(__dirname, '..');
  const audit = fs.readFileSync(path.join(root, 'scripts', 'web-event-card-a2-audit.cjs'), 'utf8');
  const flow = read('app/console/CreateEventDialog.tsx');
  assert.match(audit, /stickyViewports/u);
  for (const size of ['width: 1280, height: 900', 'width: 1280, height: 600', 'width: 390, height: 844', 'width: 320, height: 568']) assert.ok(audit.includes(size), size);
  assert.match(audit, /elementFromPoint/u, 'center hit-test proves chrome does not cover the target');
  // Every question the window can ask is looked at; a new one has to be added to the check too.
  const asked = [...flow.matchAll(/stepKey="([a-z-]+)"/gu)].map((match) => match[1]);
  assert.deepEqual(asked.filter((key) => !new RegExp(`lookAt\\('${key}'`, 'u').test(audit)), [], 'every question is looked at');
  assert.ok(asked.length >= 9, asked.join());
  for (const words of [
    'header close on ', 'way back on ', 'answer button on ', 'last line on ', 'no Korean word is split on ', 'no serious accessibility problem on ',
    'narrow answer button uses the width on ', 'narrow answer button text renders without clipping on ', 'the two answers share one row at ',
    'Tab wraps from the answer button to the way back', 'Shift+Tab wraps back to the answer button', 'leaving returns focus to the create entry',
  ]) assert.ok(audit.includes(words), words);
  assert.match(audit, /EVENTOUCH_CAPTURE_ROOT/u, 'captures stay under the existing capture root');
});

test('the browser check proves what saving a new event must guarantee', () => {
  const audit = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'web-event-card-a2-audit.cjs'), 'utf8');
  for (const words of [
    'the new event is saved as answered and opened', 'a taken address is replaced by a free one before saving', 'a customer registered on the way is chosen',
    'going back from one line keeps the earlier answer', 'delayed duplicate still saves exactly one event', 'in-flight answers, back and close are locked',
    'lost response retried with the identical command id', 'same-id retry replays exactly one record', 'unresolved answers are locked and there is no way back',
    'closing an unresolved copy says it may already exist', 'staying keeps the question', 'looking and leaving saved nothing', 'no page errors through the audit',
  ]) assert.ok(audit.includes(words), words);
  assert.match(audit, /console-390-final\.png/u, 'existing 390 capture kept');
});

test('the shared dialog draws its title, its guarded close and its footer', () => {
  const shell = read('app/console/console-ui/ConsoleDialog.tsx');
  // Non-sticky path stays byte-identical for all other callers.
  assert.match(shell, /<h2 id=\{headingId\}>\{title\}<\/h2>/u);
  assert.match(shell, /<div className="dialog-actions">\{footer\}<\/div>/u);
  assert.match(shell, /onClick=\{\(\) => requestClose\(\)\}/u, 'header close reuses busy+canClose gate');
  assert.match(shell, /disabled=\{busy\}/u);
  assert.doesNotMatch(shell, /#[0-9a-fA-F]{3,8}\b/u, 'sticky chrome uses tokens only');
});
