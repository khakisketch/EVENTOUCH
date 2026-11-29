'use strict';

// 2026-11-29 콘솔 모바일 개선: 메시지 미연동 경고 문구, 운영 현황 미연동 주의, 결과 보고서 숫자 카드,
// 비활성 저장·게시 버튼의 이유, 행사 설정의 장소 안내 켜기. 원본 소스 단언이며 화면 확인은 별도다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const EVENT = path.join(__dirname, '..', 'apps/web/app/console/events/[id]');
const read = (file) => fs.readFileSync(path.join(EVENT, file), 'utf8');

test('메시지 미연동 경고는 한 문장이고 조회 시각은 문장 밖에 둔다', () => {
  const source = read('messages/MessagingWorkspace.tsx');
  const css = read('messages/MessagingWorkspace.module.css');
  assert.match(source, /아직 실제로 전달되지 않고, 요청은 ‘연결 필요’ 상태로 기록만 남습니다\./u);
  assert.doesNotMatch(source, /모의 기록이 아닙니다/u);
  assert.doesNotMatch(source, /조회\)/u, '조회 시각을 괄호로 문장에 섞지 않는다');
  assert.match(source, /function scheduleCheckedAt\(/u);
  assert.match(source, /`확인 시각 \$\{formatDate\(value\.observedAt\)\}`/u);
  assert.match(source, /<span className=\{styles\.connectionChecked\}>/u);
  assert.match(css, /\.connectionBar > p \{[^}]*font-size: var\(--text-sm\)/u, '경고 본문은 본문 크기다');
  assert.match(source, /<ProductLink className=\{styles\.inkLink\} variant="ghost" href="\/help">도움말 보기<\/ProductLink>/u);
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
  // 헤더의 아이콘 전용 링크는 이름과 보이는 설명을 둘 다 가진다.
  assert.match(source, /aria-label="참가자 페이지 열기" title="참가자 페이지 열기"/u);
  assert.match(source, /aria-label="참가자 페이지 링크 복사"\s+title="참가자 페이지 링크 복사"/u);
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
  assert.match(theme, /disabled=\{!canPublish\} aria-describedby=\{publishDescribedBy\}/u);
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
