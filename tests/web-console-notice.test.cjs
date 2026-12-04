'use strict';

// 2026-12-02 (W18): one notice shape for the console. A status mark, one sentence and at most one text-style
// action at the right (a phone puts it under the sentence). No tinted blue slab, no grey boxed button. These are
// source assertions; the drawn result is measured in the browser audits.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..', 'apps/web/app');
const read = (file) => fs.readFileSync(path.join(APP, file), 'utf8');
const notice = read('console/console-ui/ConsoleNotice.tsx');
const css = read('console/console-ui/console-notice.module.css');

test('ConsoleNotice is mark + body + one text-style action', () => {
  assert.match(notice, /<span className=\{styles\.lead\}[^>]*>\{lead \?\? <ToneIcon tone=\{tone\} \/>\}<\/span>/u, 'a status mark (icon or chip) leads');
  assert.match(notice, /<div className=\{styles\.body\}[^>]*>\{children\}<\/div>/u, 'one body');
  assert.match(notice, /<ProductButton type="button" variant="ghost"/u, 'the action button is ghost (text)');
  assert.match(notice, /<ProductLink variant="ghost"/u, 'the action link is ghost (text)');
  assert.doesNotMatch(notice, /variant="(secondary|primary|destructive)"|button-secondary|className="button/u, 'no boxed or orange action');
  assert.match(notice, /action\?: ConsoleNoticeAction/u, 'one action, not a list');
  for (const tone of ['info', 'warning', 'success', 'danger']) assert.match(notice, new RegExp(`tone === "${tone}"`, 'u'), `${tone} has its own icon shape`);
  assert.match(notice, /aria-hidden="true"/u, 'the icon is decoration; the sentence is the message');
  assert.match(notice, /role=\{roleOn === "notice" \? role : undefined\}/u, 'role and live region come from the caller, never invented here');
  assert.match(notice, /<div className=\{styles\.body\} role=\{roleOn === "body" \? role : undefined\}>/u, 'roleOn="body" keeps the action out of the live region');
  assert.match(notice, /\{ onClick: \(\) => void; disabled\?: boolean; href\?: never \} \| \{ href: string; onClick\?: never; disabled\?: never \}/u, 'a link action cannot be disabled');
});

test('ConsoleNotice look: 44px, 18px mark, 14px text, tokens only, no blue slab', () => {
  assert.match(css, /\.notice \{[^}]*min-height: var\(--control-min-size\)/u, 'the 44px floor is the control token, not a raw value');
  assert.match(css, /\.notice \{[^}]*font-size: var\(--text-sm\)/u);
  assert.match(css, /\.icon \{[^}]*width: 18px; height: 18px/u);
  // A ProductLink renders data-product-link and data-action-variant only, so the action rule must reach it as well as a button.
  const action = css.match(/\.action > :is\(\[data-product-action\], \[data-action-variant\]\) \{[^}]*\}/u);
  assert.ok(action, 'one action rule covers the button (data-product-action) and the link (data-action-variant)');
  assert.match(action[0], /min-height: var\(--control-min-size\)/u, 'the action keeps a 44px touch target');
  assert.match(action[0], /padding-inline: var\(--s3\)/u, 'button and link share one inline padding, so the label starts at the same x');
  assert.match(action[0], /border-width: 0/u, 'no border, so a link label is not pushed 1px right of a button label');
  assert.match(action[0], /color: var\(--ink\)/u, 'the action is ink, never the orange of a ghost link');
  assert.match(action[0], /font-size: var\(--text-sm\)/u);
  assert.match(action[0], /white-space: nowrap/u);
  assert.doesNotMatch(css, /min-height: 44px|\b44px\b[^*]*;/u, 'no raw 44px value outside comments');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/u, 'no raw colours');
  const base = css.match(/\.notice \{[^}]*\}/u)[0];
  assert.match(base, /--notice-ground: var\(--surface-muted\)/u, 'information is the quiet neutral surface, not --info-soft');
  assert.doesNotMatch(base, /info-soft|info-line/u);
  for (const tone of ['warning', 'success', 'danger']) assert.match(css, new RegExp(`data-console-notice="${tone}"\\][^}]*--${tone}-soft[^}]*--${tone}\\b`, 'u'), `${tone} uses its approved soft/line/ink tokens`);
  assert.match(css, /@media \(max-width: 768px\)[^]*\.action \{[^}]*grid-column: 2; justify-self: start/u, 'a phone puts the action under the sentence, left-aligned');
});

test('the shell freshness notice is the shared shape with its old wording, role and action', () => {
  const shell = read('console/ConsoleShell.tsx');
  assert.match(shell, /<ConsoleNotice tone="info" role="status" className=\{freshnessStyles\.notice\}\s+action=\{\{ label: "최신 내용 불러오기", onClick: \(\) => \{\s+if \(!confirmLeave\(\)\) return;\s+invalidateConsoleReads\(\);\s+setPageRevision\(\(value\) => value \+ 1\);\s+setUpdateAvailable\(false\);/u);
  assert.match(shell, /다른 작업의 변경이 있을 수 있습니다\. 작성 중인 입력은 그대로 유지했습니다\./u);
  const placement = read('console/console-ui/freshness.module.css').match(/\.notice \{[^}]*\}/u)[0];
  assert.doesNotMatch(placement, /background|border|info-soft|color/u, 'freshness.module.css only places the notice; it no longer paints a box');
  assert.doesNotMatch(shell, /className="console-shell-error"|className="button button-secondary"[^>]*>\s*(최신 내용 불러오기|다시 시도)/u);
});

test('the connection strip is chip + one sentence + 자세히, with the extra explanation folded', () => {
  const messages = readMessageWorkspaceSource();
  assert.match(messages, /<ConsoleNotice\s+className=\{styles\.connectionBar\}\s+role="status"/u);
  assert.match(messages, /lead=\{<StatusPill tone=\{state\.integrations\.connected \? "ok" : "wait"\}>\{state\.integrations\.connected \? "발송 연결됨" : "미연동"\}<\/StatusPill>\}/u, 'the chip stays');
  assert.match(messages, /label: scheduleNoteOpen \? "접기" : "자세히", "aria-expanded": scheduleNoteOpen, "aria-controls": "connection-schedule-note"/u);
  assert.doesNotMatch(messages, /예약 실행 안내<\/ProductButton>/u, 'the old second button is gone');
  const bar = messages.slice(messages.indexOf('<ConsoleNotice\n            className={styles.connectionBar}'), messages.indexOf('{renderComposeSections()}'));
  assert.equal((bar.match(/<ProductButton/gu) ?? []).length, 0, 'one action in the strip, built by ConsoleNotice');
  assert.match(bar, /scheduleServerStatus\(state\.messageSchedule\)[^]*직접 ‘발송 실행’을 눌러야 나갑니다/u, 'the scheduler note is inside the folded detail');
});

test('moved notices use ConsoleNotice and keep their role, id and action behaviour', () => {
  const registration = read('console/events/[id]/participants/registration/RegistrationWorkspace.tsx');
  assert.match(registration, /<ConsoleNotice tone="info" role="status" roleOn="body" action=\{\{ label: "확인", onClick: \(\) => setPolicyNotice\(null\) \}\}>\{policyNotice\}<\/ConsoleNotice>/u);
  // W36: 승인 대기는 상태 띠의 숫자 한 곳에만 있고, 대기가 있을 때 그 옆에 검토 링크가 붙는다(별도 알림 없음).
  assert.match(registration, /\{ready\.counts\.pending > 0 \? <ProductLink variant="ghost" className=\{styles\.statLink\} href=\{closeHref\(`\$\{base\}\/participants\?status=PENDING`\)\}>명단에서 검토 ›/u);
  const messages = readMessageWorkspaceSource();
  assert.match(messages, /<ConsoleNotice tone="warning" role="status" roleOn="body" className=\{styles\.attentionFilter\}\s+action=\{\{ label: "전체 발송 내역 보기"/u);
  assert.match(messages, /\{composeNotice \? <ConsoleNotice tone="info" role="status">\{composeNotice\}<\/ConsoleNotice> : null\}/u);
  const theme = read('console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /<ConsoleNotice id="theme-stage-help" tone="info"\s+action=\{\{ label: "최신 상태 확인"/u);
  assert.match(theme, /<ConsoleNotice id="theme-upload-help" tone="info">/u);
});
