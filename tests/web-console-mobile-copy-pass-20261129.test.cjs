'use strict';

// 2026-11-29 콘솔 모바일 개선: 메시지 미연동 경고 문구, 운영 현황 미연동 주의, 결과 보고서 숫자 카드,
// 비활성 저장·게시 버튼의 이유, 행사 설정의 장소 안내 켜기. 원본 소스 단언이며 화면 확인은 별도다.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const EVENT = path.join(__dirname, '..', 'apps/web/app/console/events/[id]');
const read = (file) => fs.readFileSync(path.join(EVENT, file), 'utf8');

test('메시지 미연동 경고는 한 문장이고 조회 시각은 문장 밖에 둔다', () => {
  const source = readMessageWorkspaceSource();
  const css = require('./helpers/message-sources.cjs').readMessageStyles();
  // W29: the strip first says nothing can be sent now, then what is still possible.
  assert.match(source, /발송 연결을 확인할 수 없습니다\. 지금은 연습 기록이나 예약만 할 수 있습니다\./u);
  assert.doesNotMatch(source, /모의 기록이 아닙니다/u);
  assert.doesNotMatch(source, /조회\)/u, '조회 시각을 괄호로 문장에 섞지 않는다');
  assert.match(source, /function scheduleCheckedAt\(/u);
  assert.match(source, /`확인 시각 \$\{formatDate\(value\.observedAt\)\}`/u);
  const noticeCss = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/console-notice.module.css'), 'utf8');
  assert.match(noticeCss, /\.notice \{[^}]*font-size: var\(--text-sm\)/u, '경고 본문은 본문 크기다');
  assert.match(source, /\{ label: "도움말 보기", href: "\/help" \}/u, '도움말은 띠 오른쪽 텍스트 링크다');
  // The old assertion pinned className={styles.inkLink}; the shared notice now gives a link action the ink rule itself.
  assert.match(noticeCss, /\.action > :is\(\[data-product-action\], \[data-action-variant\]\) \{[^}]*color: var\(--ink\)/u, '링크 액션도 잉크색(주황 ghost 링크 색 아님)');
});

test('화면 꾸미기는 비활성 저장·게시 버튼의 이유를 버튼과 연결해 보인다', () => {
  const theme = read('page/ThemeWorkspace.tsx');
  assert.match(theme, /"게시된 내용과 같아 저장할 변경이 없습니다\."/u);
  assert.match(theme, /"게시된 내용과 같아 게시할 변경이 없습니다\."/u);
  assert.match(theme, /disabled=\{!canSave\} aria-describedby=\{saveDescribedBy\}/u);
  // 2026-12-01 review fix: the reason that needs the user to act (보관·최신 상태 확인·먼저 초안 저장) is a visible muted
  // line under the header (feedback slot, `styles.help`), not only sr-only text or a title. Everyday reasons ("게시된 내용과
  // 같아…") stay screen-reader text because the chip already says 게시됨.
  // W57: the reason moved onto the docked button bar, beside the buttons it explains.
  assert.match(theme, /\{publishNeeds \? <p id=\{publishNeeds\.id\} className=\{styles\.help\} data-bar-help>\{publishNeeds\.text\}<\/p> : null\}/u);
  assert.match(theme, /"초안을 저장하면 게시 검토를 할 수 있습니다\."/u);
  assert.match(theme, /`게시 검토: \$\{publishReason\}`/u, 'archived and conflict reasons are shown with the same prefix');
  const srOnly = theme.slice(theme.indexOf('<div className="sr-only">'));
  const srOnlyBlock = srOnly.slice(0, srOnly.indexOf('</div>'));
  assert.doesNotMatch(srOnlyBlock, /theme-publish-help/u, 'the action-needed help is not hidden in the sr-only block');
  assert.match(srOnlyBlock, /<p id="theme-publish-reason">/u, 'the everyday reason stays in the DOM for aria-describedby');
  // 활성 조건은 그대로다.
  assert.match(theme, /const canSave = dirty && !uploadBlocked && !commandBusy && !conflict && !state\.archived;/u);
  assert.match(theme, /const canPublish = !dirty && !upload && !commandBusy && !conflict && !alreadyPublished && !state\.archived && !stageUnknown;/u);

});
