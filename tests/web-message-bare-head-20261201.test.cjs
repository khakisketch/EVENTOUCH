'use strict';

// 2026-12-01 메시지 화면 정리: 연결 띠는 한 줄이고 예약 실행 안내는 접힘 뒤에 있으며,
// 탭과 같은 이름의 소제목은 화면에서 빠지고 도구는 탭 줄에 있다. 원본 소스 단언이며 화면 확인은 별도다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'apps/web/app/console/events/[id]/messages');
const read = (file) => fs.readFileSync(path.join(DIR, file), 'utf8');

test('예약 실행 안내와 확인 시각은 접힘 뒤에 있고 조건은 그대로다', () => {
  const source = read('MessagingWorkspace.tsx');
  assert.match(source, /const scheduleNoteApplies = state\.kind === "ready" && Boolean\(state\.messageSchedule\?\.eligibleForAuto && \(!state\.messageSchedule\.autoConfigured \|\| !state\.messageSchedule\.workerStarted\)\);/u);
  assert.match(source, /aria-expanded=\{scheduleNoteOpen\} aria-controls="connection-schedule-note"/u);
  assert.match(source, /scheduleNoteApplies\s*\? <p id="connection-schedule-note" className=\{styles\.connectionNote\} hidden=\{!scheduleNoteOpen && !scheduleNoteForced\}>/u);
  assert.match(source, /<span className=\{styles\.connectionChecked\}>/u);
});

test('예약 메시지가 기다리고 있으면 수동 실행 안내는 접기 없이 바로 보인다', () => {
  const source = read('MessagingWorkspace.tsx');
  assert.match(source, /const scheduleNoteForced = scheduleNoteApplies && scheduledCount > 0;/u);
  assert.match(source, /\{scheduleNoteApplies && !scheduleNoteForced\s*\? <ProductButton[^>]*aria-controls="connection-schedule-note"/u);
});

test('탭과 같은 이름의 소제목은 화면에서 빠지고 영역 이름과 이동 대상으로만 남는다', () => {
  const source = read('MessagingWorkspace.tsx');
  const css = read('MessagingWorkspace.module.css');
  const auto = read('AutoNotifyPanel.tsx');
  assert.match(source, /headingId="history-heading"\s*title="발송 기록"\s*className=\{`\$\{styles\.historySection\} \$\{styles\.bareHead\}`\}/u);
  assert.match(source, /headingId="templates-heading"\s*title="메시지 템플릿"\s*className=\{`\$\{styles\.templateSection\} \$\{styles\.bareHead\}`\}/u);
  assert.match(auto, /className=\{styles\.titleHidden\}/u);
  assert.match(css, /\.bareHead \[data-console-section-head\] \{[^}]*clip-path: inset\(50%\)/u);
});

test('새로고침과 메시지 작성은 탭 줄 오른쪽에 열린 탭의 것만 보인다', () => {
  const source = read('MessagingWorkspace.tsx');
  const css = read('MessagingWorkspace.module.css');
  assert.match(source, /<div className=\{`\$\{styles\.tabTools\} \$\{styles\.toolsHistory\}`\}>\{historyTools\}<\/div>/u);
  assert.match(source, /<ProductButton id="message-compose-open"/u);
  assert.match(css, /\.workbenchPage:has\(\[id="history-heading-panel"\]:not\(\[hidden\]\)\) \.toolsHistory/u);
  assert.match(css, /\.workbenchPage:has\(\[id="templates-heading-panel"\]:not\(\[hidden\]\)\) \.toolsTemplates/u);
});
