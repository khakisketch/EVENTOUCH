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
const CSS = fs.readFileSync(
  path.join(__dirname, '..', 'apps/web/app/console/events/[id]/messages/MessagingWorkspace.module.css'),
  'utf8'
);

test('the compose fieldset is a block so the sticky bottom bar is not bound to its own grid row', () => {
  const lock = CSS.match(/\.composeLock \{([^}]*)\}/u);
  assert.ok(lock, 'composeLock rule exists');
  assert.match(lock[1], /display: block;/u, 'a sticky grid item cannot leave its grid area, so the fieldset is not a grid');
  assert.doesNotMatch(lock[1], /display: grid/u);
  assert.match(CSS, /\.stepFooter \{ position: sticky; bottom: 0;/u);
  assert.match(CSS, /\.stepFooter \{[^}]*env\(safe-area-inset-bottom/u, 'the bar clears the phone home indicator');
  assert.match(CSS, /\.stepFooter\[data-compose="true"\] \{ margin-top: var\(--s6\); \}/u, 'the gap the grid used to give');
});

test('the bar holds the state summary and the one primary action, and fields scroll clear of it', () => {
  const bar = SOURCE.slice(SOURCE.indexOf('<div className={styles.stepFooter} data-compose="true">'));
  assert.match(bar.slice(0, 4200), /선택 \{selectedCount\}명 · \{channelLabel\(campaignDraft\.channel\)\} · \{submitModeLabel\}/u);
  assert.match(bar.slice(0, 4200), /id="campaign-submit"[\s\S]*variant="primary"/u);
  assert.match(CSS, /\.composeSections :is\(input, select, textarea, button, label, summary, \[tabindex\]\) \{ scroll-margin-bottom: 180px; \}/u);
});

test('template management, record rename and undo/redo read as actions, without a new primary', () => {
  assert.match(CSS, /button\.quietAction \{ color: var\(--brand-text\); font-weight: var\(--fw-strong\); \}/u);
  assert.match(CSS, /button\.quietAction:disabled \{ color: var\(--muted\); \}/u, 'nothing to undo stays visibly disabled');
  assert.match(CSS, /\.quietNav::after \{ content: "›"/u);
  const manage = SOURCE.match(/<ProductButton[^>]*quietNav[^>]*>템플릿 관리<\/ProductButton>/gu) ?? [];
  assert.equal(manage.length, 2, 'both "템플릿 관리" actions carry the cue');
  for (const button of manage) assert.match(button, /variant="ghost"/u);
  assert.match(SOURCE, /<ProductButton type="button" variant="ghost" className=\{styles\.quietAction\} id="campaign-title-edit"/u);
  assert.match(SOURCE, /className=\{styles\.quietAction\} disabled=\{messagesLocked \|\| bodyHistory\.current\.past\.length === 0\}/u);
  assert.match(SOURCE, /className=\{styles\.quietAction\} disabled=\{messagesLocked \|\| bodyHistory\.current\.future\.length === 0\}/u);
  assert.equal((SOURCE.match(/id="campaign-submit"/gu) ?? []).length, 1, 'one primary submit on the compose screen');
});
