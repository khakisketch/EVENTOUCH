'use strict';

// 2026-12-01 메시지 화면 정리: 연결 띠는 한 줄이고 예약 실행 안내는 접힘 뒤에 있으며(2026-12-02 W18: 접는 버튼 이름은 「자세히」),
// 탭과 같은 이름의 소제목은 화면에서 빠지고 도구는 탭 줄에 있다. 원본 소스 단언이며 화면 확인은 별도다.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const { WORK_TABS } = require('./helpers/work-tabs.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'apps/web/app/console/events/[id]/messages');
const read = (file) => fs.readFileSync(path.join(DIR, file), 'utf8');

test('예약 실행 안내와 확인 시각은 접힘 뒤에 있고 조건은 그대로다', () => {
  const source = readMessageWorkspaceSource();
  assert.match(source, /const scheduleNoteApplies = state\.kind === "ready" && Boolean\(state\.messageSchedule\?\.eligibleForAuto && \(!state\.messageSchedule\.autoConfigured \|\| !state\.messageSchedule\.workerStarted\)\);/u);
  assert.match(source, /label: scheduleNoteOpen \? "접기" : "자세히", "aria-expanded": scheduleNoteOpen, "aria-controls": "connection-schedule-note"/u);
  assert.match(source, /detailId="connection-schedule-note"\s+detailHidden=\{!scheduleNoteOpen && !scheduleNoteForced\}/u);
  assert.match(source, /detail=\{scheduleNoteApplies \? <>/u, '접힘 안에 예약 실행 안내와 도움말이 함께 있다');
  assert.match(source, /<span className=\{styles\.connectionChecked\}>/u);
});

test('예약 메시지가 기다리고 있으면 수동 실행 안내는 접기 없이 바로 보인다', () => {
  const source = readMessageWorkspaceSource();
  assert.match(source, /const scheduleNoteForced = scheduleNoteApplies && scheduledCount > 0;/u);
  assert.match(source, /scheduleNoteForced \? undefined : \{ label: scheduleNoteOpen \? "접기" : "자세히"/u, '예약이 기다리면 접는 버튼이 없다');
});

test('탭과 같은 이름의 소제목은 화면에서 빠지고 영역 이름과 이동 대상으로만 남는다', () => {
  const source = readMessageWorkspaceSource();
  const css = read('MessagingWorkspace.module.css');
  const auto = read('AutoNotifyPanel.tsx');
  // Reopened 2026-12-06 (owner: W17 작업 탭 정리): 발송 관리는 하나의 목록(상태 필터 발송 예정·완료·실패취소)이다; the heading only names the region.
  assert.match(source, /headingId="history-heading"\s*title="발송 관리"\s*className=\{`\$\{styles\.historySection\} \$\{styles\.bareHead\}`\}/u);
  assert.doesNotMatch(source, /headingId="scheduled-heading"/u, 'the 예약 발송 tab is gone (a stale hash still lands on the list)');
  assert.match(source, /headingId="templates-heading"\s*title="템플릿"\s*className=\{`\$\{styles\.templateSection\} \$\{styles\.bareHead\}`\}/u);
  assert.match(auto, /className=\{styles\.titleHidden\}/u);
  assert.match(css, /\.bareHead \[data-console-section-head\] \{[^}]*clip-path: inset\(50%\)/u);
});

test('새로고침과 메시지 작성은 머리 오른쪽의 주 행동이고 탭은 머리의 밑줄 탭이다', () => {
  const source = readMessageWorkspaceSource();
  const css = read('MessagingWorkspace.module.css');
  // The header carries refresh -> 메시지 작성 link to the dedicated compose route (W14 activation, 2-5a).
  // In compose mode the header has no actions (standalone screen owns its header).
  assert.match(source, /headerActions=\{mode === "compose" \? \(\s*<ProductLink id="message-history-open"[^]*?\) : state\.canManage \? \(\s*<>\s*<ConsoleRefreshButton label="상태 새로고침"/u);
  assert.match(source, /id="message-compose-open"/u, 'the compose entry keeps its stable id');
  assert.match(source, /\/messages\/compose\$\{searchParams\.get\("closeReturn"\)/u, 'the entry links to the compose route');
  assert.match(source, /closeReturn.*closeReturn.*encodeURIComponent/u, 'the entry keeps closeReturn');
  // v1.2 (2026-12-17): only 안내 문자 관리 (view "templates") keeps the underline tabs (템플릿 | 자동 안내); the send list holds none.
  assert.match(source, /: \{ titleSwitch: state\.canManage && view === "templates" \? workTabs : undefined \}\)/u, 'the templates view keeps the work tabs; compose uses back + description');
  assert.match(source, /<ConsoleWorkTabs ariaLabel=\{MESSAGE_TEMPLATE_WORK_TABS\.ariaLabel\}>/u);
  assert.match(WORK_TABS, /MESSAGE_TEMPLATE_WORK_TABS: WorkTabsSpec = \{\s*ariaLabel: "안내 문자 관리 화면"/u);
  assert.doesNotMatch(css, /\.workbenchBar|\.tabTools|\.toolsHistory|\.toolsTemplates|\.inkTabs/u, 'the local tab bar and per-tab tools are gone');
  // Loading and failure draw the same tabs so they keep one place while the screen loads.
  assert.equal((source.match(/titleSwitch=\{view === "templates" \? workTabs : undefined\}/gu) ?? []).length, 2, 'loading and failed states draw the tabs too');
});
