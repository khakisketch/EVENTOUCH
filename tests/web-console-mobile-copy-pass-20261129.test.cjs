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
  const css = read('messages/MessagingWorkspace.module.css');
  // W29: the strip first says nothing can be sent now, then what is still possible.
  assert.match(source, /발송 연결을 확인할 수 없습니다\. 지금 참가자에게 전송할 수 없으며 모의 기록이나 예약만 가능합니다\./u);
  assert.doesNotMatch(source, /모의 기록이 아닙니다/u);
  assert.doesNotMatch(source, /조회\)/u, '조회 시각을 괄호로 문장에 섞지 않는다');
  assert.match(source, /function scheduleCheckedAt\(/u);
  assert.match(source, /`확인 시각 \$\{formatDate\(value\.observedAt\)\}`/u);
  assert.match(source, /<span className=\{styles\.connectionChecked\}>/u);
  const noticeCss = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/console-notice.module.css'), 'utf8');
  assert.match(noticeCss, /\.notice \{[^}]*font-size: var\(--text-sm\)/u, '경고 본문은 본문 크기다');
  assert.match(source, /\{ label: "도움말 보기", href: "\/help" \}/u, '도움말은 띠 오른쪽 텍스트 링크다');
  // The old assertion pinned className={styles.inkLink}; the shared notice now gives a link action the ink rule itself.
  assert.match(noticeCss, /\.action > :is\(\[data-product-action\], \[data-action-variant\]\) \{[^}]*color: var\(--ink\)/u, '링크 액션도 잉크색(주황 ghost 링크 색 아님)');
  assert.match(source, /<ProductLink className=\{styles\.connectionHelp\} variant="ghost" href="\/help">도움말 보기<\/ProductLink>/u, '자세히 안에서도 같은 링크다');
});

test('운영 현황은 안내 발송이 미연결일 때만 전환 버튼 아래에 한 줄 주의를 보이고 전환은 막지 않는다', () => {
  const source = read('EventOverview.tsx');
  const css = read('event-overview-board.module.css');
  assert.match(source, /\(goLiveReady \|\| draftReady\) && overview\.messageConnection === "disconnected"/u);
  assert.match(source, /안내 발송은 아직 연결되지 않아 문자·알림톡이 실제로 나가지 않습니다\./u);
  assert.match(css, /\.prepNotice \{[^}]*var\(--warning-soft\)/u);
  // 필수 항목 판정은 그대로다: 안내 발송은 선택 항목이고 전환 가능 조건에 들어가지 않는다.
  assert.match(source, /const requiredKeys = currentStage === "READY" \? \["intake", "desk"\] : \["intake"\];/u);
  assert.match(source, /const goLiveReady = currentStage === "READY" && overview\.participantsAvailable && !liveBlocked && !showApprovalAlert/u);
  // 2026-12-01: 헤더의 열기·복사 아이콘은 없어졌다. 공유는 참가자 화면의 행사 안내 QR 창에서 한다.
  assert.doesNotMatch(source, /aria-label="참가자 페이지 열기"|aria-label="참가자 페이지 링크 복사"/u);
});

test('결과 분석 숫자 카드는 3개일 때 폰에서 한 줄, 넓은 레일에서는 마지막이 두 칸을 차지한다', () => {
  const source = read('reports/ReportsWorkspace.tsx');
  const css = read('reports/reports.module.css');
  assert.match(source, /state\.metrics\.pending > 0 \? styles\.metricRow : `\$\{styles\.metricRow\} \$\{styles\.metricRowTriple\}`/u);
  assert.match(css, /\.analysisBox \.metricRowTriple > :last-child \{ grid-column: 1 \/ -1; \}/u);
  assert.match(css, /@media \(max-width: 768px\) \{\s*\.analysisBox \.metricRowTriple \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/u);
});

test('참가자 화면 편집기와 공지·장소는 비활성 저장·게시 버튼의 이유를 버튼과 연결해 보인다', () => {
  const theme = read('page/ThemeWorkspace.tsx');
  assert.match(theme, /"게시된 내용과 같아 저장할 변경이 없습니다\."/u);
  assert.match(theme, /"게시된 내용과 같아 게시할 변경이 없습니다\."/u);
  assert.match(theme, /disabled=\{!canSave\} aria-describedby=\{saveDescribedBy\}/u);
  // 2026-12-01: the publish button is the header's AttendeeScreenReview; it takes the same ids.
  assert.match(theme, /disabled: !canPublish, busy: commandBusy === "publish", describedBy: publishDescribedBy/u);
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

  const content = read('content/ContentWorkspace.tsx');
  assert.match(content, /function DisabledReasons\(/u);
  assert.match(content, /"저장한 초안이 없어 검토할 게시 대상이 없습니다\."/u);
  assert.match(content, /aria-describedby=\{venueMapPublishReason \? "content-venue-publish-reason" : undefined\}/u);
  assert.match(content, /<DisabledReasons idPrefix="content-notice"/u);
  assert.match(content, /<DisabledReasons idPrefix="content-program"/u);
  assert.match(content, /<DisabledReasons idPrefix="content-venue"/u);
});
