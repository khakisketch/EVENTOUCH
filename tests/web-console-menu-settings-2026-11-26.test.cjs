const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Reopened 2026-11-26 (console menu and settings audit fixes).
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, 'apps/web/app/console', file), 'utf8');
const navigation = require('../apps/web/app/console/console-navigation.ts');

const settings = read('events/[id]/settings/SettingsWorkspace.tsx');
// V3.3 (2026-12-02): 참가자 문의처 and the intake band moved to 참가자 › 참가 접수.
const registration = read('events/[id]/participants/registration/RegistrationWorkspace.tsx');
const shell = read('ConsoleShell.tsx');
const confirmation = read('console-ui/StageTransitionConfirmation.tsx');

test('the missing-contact warning shows in every verification mode and says who is left without help', () => {
  assert.match(registration, /\{!ready\.participantContact && !ready\.recoveryContact \? <ConsoleFeedback kind="warning">/u,
    'no verification-mode condition hides the warning');
  assert.match(registration, /참가자 문의처가 없습니다\. 티켓을 잃은 참가자가 연락할 곳이 없습니다\./u);
  assert.match(registration, /참가자 문의처가 없습니다\. 문자로 티켓을 다시 연결할 수 없어, 문의처를 저장하기 전까지 티켓을 잃은 참가자는 물어볼 곳이 없습니다\./u);
  assert.equal((registration.match(/<ConsoleFeedback kind="warning">[\s\S]{0,200}?isRecoveryBlocked\(verificationMode\)/gu) ?? []).length, 1,
    'one warning, worded by mode');
  assert.doesNotMatch(registration, /참가자에게 표시되는 문의처도 없습니다/u, 'the second blocked-mode warning is merged into the first');
  assert.match(registration, /장소 안내의 문의 정보/u, 'the venue contact link stays');
  const publishAt = registration.indexOf('onClick={publishForm}');
  assert.doesNotMatch(registration.slice(publishAt - 900, publishAt), /recoveryContact|isRecoveryBlocked/u, 'opening intake is not gated');
  assert.doesNotMatch(settings, /participantContact|recoveryContact|set-contact/u, 'settings no longer holds the contact');
});

test('the sub-screens (참여 프로그램 전체, 무대 진행, 경품 지급) have no row; they light the row that holds them', () => {
  // v1.2 (2026-12-17): the flat 8-item list and 행사 운영 as the parent of 참여 프로그램·럭키드로우·투표·경품 지급 are gone. The menu is the
  // proposal's seven groups (the oracle test spells them); 무대 진행 and 경품 지급 light 럭키드로우, 참여 프로그램 전체 lights no row.
  assert.deepEqual([...navigation.EVENT_RAIL_PAGE_IDS], navigation.EVENT_MENU_GROUPS.flatMap((group) => group.items));
  assert.equal(navigation.EVENT_PINNED_PAGE_IDS, undefined);
  assert.equal(navigation.railPageFor('draws'), 'programsDraw');
  assert.equal(navigation.railPageFor('rewards'), 'programsDraw');
  assert.equal(navigation.railPageFor('drawsVote'), 'programsPoll');
  // 2026-12-21 (A): the all-programs list is the first tab of 라이브 이벤트 and lights itself.
  assert.equal(navigation.railPageFor('programs'), 'programs');
  for (const page of ['draws', 'drawsVote', 'rewards']) assert.ok(navigation.RAIL_HIDDEN_PAGE_IDS.includes(page), `${page} has no row`);
  assert.equal(navigation.railPageFor('operations'), 'operations');
});

test('menu search leads to 기간 분석 from the dashboard; 현장 사진 관리 is a row of its own', () => {
  // v1.2 (2026-12-17): 기간 분석 hangs under the dashboard row (the proposal has no row for it); 현장 사진 관리 became a row of 리포트.
  const search = (query) => navigation.eventMenuShortcuts('overview', 'demo event', query).map(({ label, href }) => [label, href]);
  const expected = [['기간 분석', '/console/events/demo%20event/analysis']];
  assert.deepEqual(search('기간 분석'), expected);
  assert.deepEqual(search('통계'), expected);
  assert.deepEqual(search(''), []);
  assert.deepEqual(search('없는 메뉴 예시'), []);
  assert.deepEqual(navigation.eventMenuShortcuts('overview', undefined, '기간 분석'), []);
  assert.ok(navigation.EVENT_RAIL_PAGE_IDS.includes('overview'), 'the shell asks the dashboard row for shortcuts');
  assert.equal(navigation.eventMenuShortcuts('reports', 'demo event', '기간 분석').length, 0, 'the reports row no longer holds it');
  assert.ok(navigation.EVENT_RAIL_PAGE_IDS.includes('photos') && navigation.matchesEventMenu('photos', '현장 사진'));
  assert.equal(navigation.consolePageHref('photos', 'demo event'), '/console/events/demo%20event/photos');
});

test('links and titles that name a console destination use its menu name', () => {
  const overview = read('events/[id]/EventOverview.tsx');
  assert.match(overview, /key: "page",\s*label: "참가자 화면"/u);
  assert.match(overview, /action: "경품 지급",/u);
  assert.doesNotMatch(overview, /action: "경품 지급 현황"/u);
  // Reopened 2026-12-01: settings has no 참가자 화면 disclosure any more (the rail item is the one entry).
  assert.doesNotMatch(settings, /pageTitle|참가자 화면으로 이동/u);
  assert.doesNotMatch(settings, /참가자 페이지 편집/u);
  const programs = read('events/[id]/programs/ProgramsWorkspace.tsx');
  // Reopened 2026-12-01: the list's bottom link is gone; each draw-type row links to its day-of stage instead.
  assert.doesNotMatch(programs, />럭키드로우·투표 \(무대 운영·룰렛\)<\/ProductLink>/u);
  assert.match(read('events/[id]/programs/DrawEventRow.tsx'), /\{button\.label\}<\/ProductLink>/u);
  assert.match(programs, />무대 진행<\/ProductLink>\(럭키드로우\)과 순위 투표 화면에서 관리합니다\./u);
  // 2026-12-01: 현장 모드 is parked, so a handoff without a named origin returns to the overview.
  assert.ok(programs.includes(`label: "${navigation.railLabel('overview')}으로", href: \`/console/events/\${encodeURIComponent(eventId)}\` };`));
  assert.doesNotMatch(programs, /\/live`/u, 'the programs screen no longer links to 현장 모드');
  assert.doesNotMatch(programs, /참여 진행으로/u);
  const close = read('events/[id]/reports/EventCloseFlow.tsx');
  assert.match(close, /label: "참여 프로그램 닫기"/u);
  assert.match(close, />참여 프로그램에서 닫기<\/ProductLink>/u);
  assert.match(close, />참가자 명단에서 승인 처리하기<\/ProductLink>/u);
  assert.match(read('events/[id]/reports/ReportsWorkspace.tsx'), /참가자 명단에서 승인 처리하기/u);
  assert.match(read('console-event-close.ts'), /참여 프로그램에서 닫으세요/u);
  assert.match(read('events/[id]/rewards/RewardsWorkspace.tsx'), /럭키드로우·투표에서 수령자 지정/u);
  assert.match(read('events/[id]/participants/ParticipantList.tsx'), /경품 지급에서 지급 처리하세요/u);
  const wizard = read('events/[id]/participants/import/ImportWizard.tsx');
  assert.equal((wizard.match(/참가자 명단으로/gu) ?? []).length, 4);
  assert.doesNotMatch(wizard, /참가자 목록으로/u);
  const content = read('events/[id]/content/ContentWorkspace.tsx');
  assert.doesNotMatch(content, /참가자 페이지 설정에서/u);
  assert.match(content, /참가자 화면 설정에서/u);
});

test('the dead 서비스 연동 item and its permission mention are gone', () => {
  assert.doesNotMatch(shell, /서비스 연동|canManageIntegrations|integrations\.manage|operator-menu-status/u);
  assert.match(shell, /canManageTeam \? "팀·권한" : null,\s*\]/u);
  assert.match(shell, /\{canManageTeam \? \(\s*<div className="operator-menu-divider"/u);
});

test('the 보관 confirmation says what locks for good', () => {
  const { eventStageLabel } = require('../apps/web/app/event-stage.ts');
  assert.equal(eventStageLabel('ARCHIVED'), '보관');
  assert.match(confirmation, /label === eventStageLabel\("ARCHIVED"\)/u);
  assert.match(confirmation, /보관하면 수정, 메시지 발송, 보고서 정정이 영구히 잠기며 되돌릴 수 없습니다\./u);
  assert.match(confirmation, /aria-describedby=\{\[describedBy, locks \? lockId : undefined\]\.filter\(Boolean\)\.join\(" "\) \|\| undefined\}/u,
    'the focused confirm button announces the warning and keeps the caller reason');
  assert.match(confirmation, /onClick=\{onConfirm\}/u, 'the confirmation flow is unchanged');
});
