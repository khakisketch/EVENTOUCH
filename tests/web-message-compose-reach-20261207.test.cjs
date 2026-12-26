'use strict';

// U1·U5a (2026-12-07 UI/UX 비평 개선): 메시지 작성의 "발송 전 확인" 막대가 실제로 화면 아래에 붙고,
// 열기·수정 동작은 눌러야 한다는 단서가 있는 모양이다. 배치·표시만 단언하며 발송 명령은 건드리지 않는다.
// 소스 단언이며 실제 화면 확인은 브라우저 검수 몫이다.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SOURCE = readMessageWorkspaceSource();
const CSS = require('./helpers/message-sources.cjs').readMessageStyles();

test('the compose fieldset is a block so the sticky bottom bar is not bound to its own grid row', () => {
  const lock = CSS.match(/\.composeLock \{([^}]*)\}/u);
  assert.ok(lock, 'composeLock rule exists');
  assert.match(lock[1], /display: block;/u, 'a sticky grid item cannot leave its grid area, so the fieldset is not a grid');
  assert.doesNotMatch(lock[1], /display: grid/u);
  assert.match(CSS, /\.stepFooter \{ position: sticky; bottom: 0;/u);
  assert.match(CSS, /\.stepFooter \{[^}]*env\(safe-area-inset-bottom/u, 'the bar clears the phone home indicator');
});
