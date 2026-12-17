'use strict';

// The shared console layout primitives own page hierarchy and initial-state
// composition. Keep screen copy, permissions and task actions in workspaces.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const ts = webRequire('typescript');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'apps/web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

const targets = [
  'app/console/events/[id]/EventOverview.tsx',
  'app/console/events/[id]/participants/ParticipantList.tsx',
  'app/console/events/[id]/participants/import/ImportWizard.tsx',
  'app/console/events/[id]/content/ContentWorkspace.tsx',
  'app/console/events/[id]/messages/MessagingWorkspace.tsx',
];

const eventPhaseTwoTargets = [
  'app/console/events/[id]/operations/OperationsWorkspace.tsx',
  'app/console/events/[id]/programs/ProgramsWorkspace.tsx',
  'app/console/events/[id]/rewards/RewardsWorkspace.tsx',
  'app/console/events/[id]/reports/ReportsWorkspace.tsx',
  'app/console/events/[id]/settings/SettingsWorkspace.tsx',
  'app/console/events/[id]/photos/EvidencePhotosWorkspace.tsx',
];

const rootTargets = [
  'app/console/ConsoleHome.tsx',
  'app/console/clients/ClientsList.tsx',
  'app/console/team/TeamWorkspace.tsx',
];

const menuPages = [
  ['app/console/ConsoleHome.tsx', 'events'],
  ['app/console/clients/ClientsList.tsx', 'clients'],
  ['app/console/team/TeamWorkspace.tsx', 'team'],
  ['app/console/events/[id]/EventOverview.tsx', 'overview'],
  ['app/console/events/[id]/participants/ParticipantList.tsx', 'participants'],
  ['app/console/events/[id]/participants/import/ImportWizard.tsx', 'participantImport'],
  ['app/console/events/[id]/messages/MessagingWorkspace.tsx', 'messages'],
  ['app/console/events/[id]/operations/OperationsWorkspace.tsx', 'operations'],
  ['app/console/events/[id]/programs/ProgramsWorkspace.tsx', 'programs'],
  ['app/console/events/[id]/draws/DrawsWorkspace.tsx', 'draws'],
  ['app/console/events/[id]/photos/EvidencePhotosWorkspace.tsx', 'photos'],
  ['app/console/events/[id]/content/ContentWorkspace.tsx', 'content'],
  ['app/console/events/[id]/page/ThemeWorkspace.tsx', 'attendeePage'],
  ['app/console/events/[id]/rewards/RewardsWorkspace.tsx', 'rewards'],
  ['app/console/events/[id]/settings/SettingsWorkspace.tsx', 'settings'],
  ['app/console/events/[id]/reports/ReportsWorkspace.tsx', 'reports'],
  ['app/console/events/[id]/analysis/PeriodAnalysisWorkspace.tsx', 'analysis'],
];

function findNodes(node, predicate, found = []) {
  if (predicate(node)) found.push(node);
  ts.forEachChild(node, (child) => { findNodes(child, predicate, found); });
  return found;
}

function jsxAttribute(opening, name) {
  return opening.attributes.properties.find((attribute) => ts.isJsxAttribute(attribute) && attribute.name.text === name);
}

function renderedChildren(element) {
  return element.children.filter((child) => !ts.isJsxText(child)).map((child) => {
    let node = ts.isJsxExpression(child) ? child.expression : child;
    if (ts.isConditionalExpression(node)) node = node.whenTrue;
    while (ts.isParenthesizedExpression(node)) node = node.expression;
    assert.ok(ts.isJsxElement(node), 'header regions are real JSX elements');
    return node;
  });
}

function classExpression(element, source) {
  return jsxAttribute(element.openingElement, 'className')?.initializer?.expression?.getText(source);
}

test('console layout primitives expose stable, hook-free composition', () => {
  const header = read('app/console/console-ui/ConsolePageHeader.tsx');
  const section = read('app/console/console-ui/ConsoleSection.tsx');
  const state = read('app/console/console-ui/ConsoleStatePanel.tsx');

  for (const source of [header, section, state]) {
    assert.doesNotMatch(source, /\buse(?:State|Effect|Memo|Callback|Ref|Id)\s*\(/);
  }

  const tree = ts.createSourceFile('ConsolePageHeader.tsx', header, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const region = (name) => {
    const matches = findNodes(tree, (node) => ts.isJsxElement(node) && classExpression(node, tree) === 'styles.' + name);
    assert.equal(matches.length, 1, name + ' is rendered exactly once');
    return matches[0];
  };
  // Actions belong beside the title; the phone event name leads, then title row, description and the tabs (V3.3 2026-12-02).
  assert.deepEqual(renderedChildren(region('pageIdentity')).map((node) => classExpression(node, tree)), [
    'styles.pageBreadcrumb', 'styles.pageSubline', 'styles.pageTitleRow', 'styles.pageDescription', 'styles.pageSwitch', 'styles.pageBadges',
  ]);
  const titleRow = renderedChildren(region('pageTitleRow'));
  // 2026-12-01: an optional titleAddon (the 참가자 화면 publish chip) rides in a group with the heading,
  // so the heading and its chip share one flex cell; without an addon the heading is rendered alone.
  const titleGroup = region('pageTitleGroup').children.filter((child) => ts.isJsxElement(child));
  assert.equal(classExpression(titleRow[0], tree), 'styles.pageTitleGroup');
  assert.equal(titleGroup[0].openingElement.tagName.getText(tree), 'Heading');
  assert.equal(jsxAttribute(titleGroup[0].openingElement, 'level')?.initializer?.getText(tree), '{1}');
  assert.equal(titleGroup[0].getText(tree), '<Heading level={1}>{title}</Heading>');
  assert.match(header, /\) : <Heading level=\{1\}>\{title\}<\/Heading>\}/, 'no addon: the heading stays alone in the row');
  // V3.3: the tabs are their own row under the description (not part of the title row); the chip is drawn once beside the title.
  assert.equal(classExpression(titleRow[1], tree), 'styles.pageActions');
  assert.equal(titleRow.length, 2, 'only the title (with its optional chip) and the optional actions share the alignment row');
  assert.deepEqual(renderedChildren(region('pageSubline')).map((node) => classExpression(node, tree)), ['styles.pageMeta']);
  for (const [prop, name] of [['badges', 'pageBadges'], ['titleSwitch', 'pageSwitch'], ['actions', 'pageActions'], ['description', 'pageDescription']]) {
    const conditional = region(name).parent;
    assert.ok(ts.isConditionalExpression(conditional), name + ' stays optional');
    assert.equal(conditional.condition.getText(tree), prop, name + ' renders when its own slot is populated');
    assert.equal(conditional.whenFalse.kind, ts.SyntaxKind.NullKeyword, name + ' leaves no empty region');
    const content = region(name);
    const expressions = content.children.filter(ts.isJsxExpression).map((child) => child.expression.getText(tree));
    assert.deepEqual(expressions, [prop], name + ' renders the actual supplied slot content');
  }
  // The line under the title is the phone-only event name (no date line anywhere, 2026-12-01), so it renders for the name only and leaves nothing otherwise.
  const subline = region('pageSubline').parent.parent; // JsxElement -> ParenthesizedExpression -> ConditionalExpression
  assert.ok(ts.isConditionalExpression(subline), 'pageSubline stays optional');
  // Event screens also reserve the line (empty, aria-hidden) while the name loads, so phone tabs do not jump (V12, V38).
  assert.equal(subline.condition.getText(tree), 'eventName || reserveEventLine');
  assert.equal(subline.whenFalse.kind, ts.SyntaxKind.NullKeyword, 'pageSubline leaves no empty region');
  const metaExpressions = region('pageMeta').children.filter(ts.isJsxExpression).map((child) => child.expression.getText(tree));
  assert.deepEqual(metaExpressions, ['eventName || "\\u00a0"'], 'the line holds the plain event name only (or a hidden placeholder while it loads), not a link and not the date');
  assert.doesNotMatch(header, /pageContext|context\b/, 'the header has no breadcrumb slot; only the optional back link renders a Link');

  assert.match(section, /<Section variant="transparent" padding=\{0\} className=\{classNames\} role="region" aria-labelledby=\{headingId\} data-workspace-section=\{headingId\}>/);
  assert.match(section, /<Heading level=\{2\} className=\{styles\.sectionTitle\} id=\{headingId\}>\{title\}<\/Heading>/);
  assert.match(header, /formatConsoleEventMeta/);
  assert.doesNotMatch(header, /\bmeta\??: ReactNode|\bmeta,/u, 'the header takes no date meta');
  assert.match(header, /actions\?: ReactNode/);
  assert.match(section, /action\?: ReactNode/);
});

test('state panel unifies loading, alert and shell-aware retry', () => {
  const state = read('app/console/console-ui/ConsoleStatePanel.tsx');
  // Reopened 2026-11-23: loading no longer prints one line of text. It draws a
  // skeleton shaped like the screen, announces the message through a visually
  // hidden role="status", and shows the sentence to everyone only after 4s.
  assert.match(state, /role="status"/);
  assert.match(state, /<ConsoleSkeleton shape=\{shape\} \/>/);
  assert.match(state, /role="alert"/);
  assert.match(state, /window\.dispatchEvent\(new CustomEvent\("eventouch:shell-reload"\)\)/);
  assert.match(state, /onRetry\?\.\(\)/);
  assert.match(state, />\s*다시 불러오기\s*</);
  assert.match(state, /actions\?: ReactNode/);
});

test('all seventeen menus use the registry-owned page frame, not individual title chrome', () => {
  for (const [target, pageId] of menuPages) {
    const source = read(target);
    for (const component of ['ConsolePage', 'ConsoleStatePanel']) {
      assert.match(source, new RegExp(`import ${component}\\b`), `${target} imports ${component}`);
      assert.match(source, new RegExp(`<${component}\\b`), `${target} renders ${component}`);
    }
    if (pageId === 'operations') {
      // The same workspace draws the reception setup view and the 부스 tab (X3, 2026-12-08): the frame takes its view's page id.
      // v1.2 (2026-12-17): the 부스 view is two rows (부스 이용 인증형 · 스탭 인증형), picked by the route's mode hint.
      assert.match(source, /const pageId = boothsView \? \(modeHint === "STAFF" \? "boothsStaff" : "booths"\) : "operations";/u, `${target} names its view page once`);
      assert.match(source, /<ConsolePage\b[^>]*pageId=\{pageId\}/su, `${target} identifies its real menu`);
    } else {
      const frame = pageId === "participantImport" ? "ImportFrame" : "ConsolePage";
      // v1.2 (2026-12-17): a workspace shared by several thin routes (참가자 리스트/등록, 문자 세 칸, 프로그램 종류, 공지·타임테이블·행사장)
      // hands the frame a page id it picked per route, so a variable page id is fine while the file still spells this menu page's id.
      const literal = new RegExp(`<${frame}\\b[^>]*pageId="${pageId}"`, 'su').test(source);
      const picked = new RegExp(`<${frame}\\b[^>]*pageId=\\{(?:listPageId|stagePageId|pageId)\\}`, 'su').test(source) && source.includes(`"${pageId}"`);
      assert.ok(literal || picked, `${target} identifies its real menu`);
    }
    assert.doesNotMatch(source, /<ConsolePageHeader\b|<h1\b/u, `${target} does not redraw the shared title`);
    assert.match(source, /kind="loading"/u, `${target} uses the shared loading state`);
    assert.match(source, /kind="failed"/u, `${target} uses the shared failed state`);
    if (target.endsWith('/reports/ReportsWorkspace.tsx')) {
      // Reopened 2026-12-06 (owner: W69 보고서 작업 공간): the printed/preview cover is a masthead + kicker, not the old eyebrow.
      assert.match(source, /<div className=\{styles\.paperMasthead\}><strong>EVENTOUCH<\/strong><span>행사 결과 보고서<\/span><\/div><p className=\{styles\.paperKicker\}>EVENT REPORT<\/p>/u, 'printed report cover masthead remains product content');
      assert.doesNotMatch(source, /className="eyebrow"/u, 'the old eyebrow literal is gone');
    } else {
      assert.doesNotMatch(source, /className="eyebrow"|className=\{[^}]*eyebrow/);
    }
  }
});

test('event identity is centralized while domain actions retain their meaning and hierarchy', () => {
  const frame = read('app/console/console-ui/ConsolePage.tsx');
  assert.doesNotMatch(frame, /consolePageHref|contextLink|parentContext|행사 \//u, 'no breadcrumb row: the rail owns event navigation on wide screens');
  assert.match(frame, /eventName=\{trimmedName\}/u, 'phones read the plain event name from the header');
  assert.match(frame, /title=\{title \?\? headingTitle\}/u, 'nested tasks may name their title; a bundle shows the title of the menu row that holds it');
  assert.match(frame, /\bback=\{back\}/u, 'the entered screens pass their one back link through to the header');
  assert.doesNotMatch(frame, /afterHeader|\bmeta=\{/u, 'no frame slot under the header and no date meta reach the header');

  const content = read(targets[3]);
  // Write affordances gate on the page/programs grants. The first notice is
  // primary; subsequent notices remain secondary. Reads never gate.
  // The open tab's one orange add action rides the page header and hides
  // while that tab's editor is open; the editor carries its own primary.
  assert.match(content, /headerAdd = activeTab === "notice" && canWritePage && !noticeDialogOpen \? \(\s*<ProductButton[^>]*variant="primary"[^>]*onClick=\{openNoticeCreate\}[^>]*>공지 작성/su);
  // Reopened 2026-12-16 (owner 2026-12-14, 9b470c35): 「여러 개 한 번에 넣기」 opens a bulk panel with its own primary
  // (초안으로 저장), so the header's 일정 추가 also hides while that panel is open.
  assert.match(content, /activeTab === "program" && canWritePrograms && !programDialogOpen && !bulkOpen \? \(\s*<ProductButton[^>]*variant="primary"[^>]*onClick=\{openProgramCreate\}[^>]*>일정 추가/su);
  assert.match(content, /canWritePage = canWriteEvent\(capabilities, "notice\.save"\)/u);
  assert.match(content, /canWritePrograms = canWriteEvent\(capabilities, "program\.save"\)/u);

  const participants = read(targets[1]);
  assert.match(participants, /className="button button-secondary"[\s\S]*?changeStatus\(person, "APPROVED"\)/u);
  assert.doesNotMatch(participants, /changeStatus\(person, "APPROVED"\)[\s\S]{0,100}variant="primary"/u);
  assert.doesNotMatch(read(targets[0]), /variant="primary"/u, 'operations overview keeps zero primary actions');

  const messages = readMessageWorkspaceSource();
  assert.equal((messages.match(/id="campaign-submit"/gu) ?? []).length, 1, 'one final submit remains');
  // Reopened 2026-12-06 (owner: W14 별도 작성 페이지, W15 확인 모달): composing is a separate page, not three
  // in-page steps; the review confirm lives in a modal with an explicit check, and the compose footer keeps
  // the target/mode safeguard beside the submit it describes. No sentence pills and no checklist remain.
  assert.match(messages, /pageId="messageCompose"/u, 'composing is its own page');
  assert.match(messages, /title=\{campaignDraft\.scheduled \? "예약 전 확인" : "발송 전 확인"\}/u, 'the review modal names the send mode');
  assert.match(messages, /id="campaign-review-ack"/u, 'the modal requires an explicit check before the final action');
  assert.match(messages, /<div className=\{styles\.stepFooter\} data-compose="true">/u, 'the compose footer keeps the target/mode safeguard');
  assert.doesNotMatch(messages, /data-step="recipients"|data-step="content"|data-step="review"/u, 'no in-page steps remain');
  assert.doesNotMatch(messages, /campaign-sentence|campaign-who-pill|aria-label="메시지 작성 항목"|composeChecklist/u, 'no sentence, pills or checklist remain');
  assert.equal((messages.match(/variant="primary"/gu) ?? []).length >= 1, true);
  assert.doesNotMatch(content, />\s*운영 현황\s*<\/Link>/u);
  assert.doesNotMatch(participants, />\s*운영 현황으로\s*<\/Link>/u);
  assert.doesNotMatch(messages, />\s*운영 현황\s*<\/Link>/u);
});

test('event workspaces keep factual meta and action-specific sections inside the common frame', () => {
  for (const target of eventPhaseTwoTargets) {
    const source = read(target);
    assert.match(source, /<ConsolePage\b/u, `${target} uses the common frame`);
    assert.doesNotMatch(source, /label:\s*"← 운영 현황"/u, `${target} does not duplicate the event context`);
    assert.match(source, /formatConsoleEventMeta/u, `${target} formats only available event meta`);
  }
  const overview = read(targets[0]);
  assert.doesNotMatch(overview, /label:\s*"← 운영 현황"/u);

  const settings = read(eventPhaseTwoTargets[4]);
  for (const id of ['settings-basics', 'settings-stage', 'settings-features', 'settings-intake']) {
    assert.ok(settings.includes(id), `settings retains deep-link anchor ${id}`);
  }
  assert.doesNotMatch(settings, /role="tablist"/u);
  assert.doesNotMatch(settings, /label: "참가자 페이지"/u);
  // Reopened 2026-12-01: the 참가자 화면 disclosure is gone (rail item of its own); no settings-page anchor remains.
  assert.ok(!settings.includes('id="settings-page"'), 'the attendee-page disclosure is gone');
  assert.doesNotMatch(settings, /headingId="settings-page"/u);

  const operations = read(eventPhaseTwoTargets[0]);
  // Reopened 2026-12-01 (공통 부분 일관성): the setup view's way back to the receiving screen is the first header button.
  // 2026-12-02 staff freeze (H2): 스태프 배정 left the header and the 휴대폰 스태프 section is hidden, so the receiving link stands alone.
  assert.match(operations, /headerActions=\{receiveLink\}/u);
  assert.doesNotMatch(operations, /id="ops-staff-assign"/u, 'no staff-assignment header button');
  assert.doesNotMatch(operations, /headingId="ops-staff"|휴대폰 스태프/u, 'the staff section and its name are hidden');
  assert.match(operations, /className="button button-primary"[^>]*>[\s\S]*?초안 저장/u, 'map draft save remains a primary body action');
});

test('root pages keep title-only identity and preserve primary task actions', () => {
  const home = read(rootTargets[0]);
  assert.match(home, /<ConsolePage\b[^>]*pageId="events"/su);
  assert.match(home, /<ConsoleToolbar\b/u);
  assert.match(home, /button-primary/u);
  assert.match(home, /새 행사 만들기/u);
  assert.doesNotMatch(home, /<ConsolePageHeader/u);
  assert.match(home, /console-event-directory/u);

  const clients = read(rootTargets[1]);
  const clientsRoute = read('app/console/clients/page.tsx');
  assert.match(clients, /<ConsolePage\b[^>]*pageId="clients"/su);
  assert.match(clients, /<ConsoleToolbar\b/u);
  assert.match(clients, /state\.canManage \? \([\s\S]*?className="button button-primary"[\s\S]*?고객사 등록/u);
  assert.match(clients, /<h3 className=\{styles\.clientName\}>/u);
  assert.doesNotMatch(clientsRoute, /<h1>|console-page-header/u, 'the route does not duplicate the workspace title');

  const team = read(rootTargets[2]);
  assert.match(team, /<ConsolePage\b[^>]*pageId="team"/su);
  assert.match(team, /headingId="pending-invites" title="대기 중인 초대"/u);
  assert.match(team, /headingId="team-members" title="구성원"/u);
  assert.match(team, /등록된 구성원이 없습니다/u);
  assert.match(team, /!bootstrapResponse\.ok \|\| !directory/u, 'bootstrap failure cannot masquerade as an empty team');
  for (const key of ['accounts', 'invitations', 'events', 'memberships']) {
    assert.match(team, new RegExp(`!validIds\\(directory\\.${key},`), `incomplete ${key} cannot masquerade as an empty list`);
  }
  assert.match(team, /current\.kind === "ready" \? current : \{ kind: "failed"/u, 'a failed refresh preserves the existing workspace');
  assert.doesNotMatch(team, /label:\s*"← 운영 현황"|meta=\{/u);

  const panels = read('app/console/team/OperationsPanels.tsx');
  for (const id of ['operations-integrations', 'operations-activity', 'operations-security']) {
    assert.match(panels, new RegExp(`headingId="${id}"`));
  }
});

test('report tables remain complete and keyboard-scrollable on narrow screens', () => {
  const reports = read(eventPhaseTwoTargets[3]);
  assert.equal((reports.match(/className=\{styles\.tableScroll\}/gu) ?? []).length, 4);
  assert.equal((reports.match(/className=\{styles\.dataTable\}/gu) ?? []).length, 5);
  assert.match(reports, /aria-label="보고서와 최근 참가 집계 비교"/u);
  assert.match(reports, /role="region" tabIndex=\{0\} aria-label="등록 그룹별 인원 표"/u);
  assert.match(reports, /role="region" tabIndex=\{0\} aria-label="부스별 인증 수 표"/u);
  assert.match(reports, /role="region" tabIndex=\{0\} aria-label="프로그램별 응답 표"/u);
  assert.match(read('app/console/events/[id]/reports/reports.module.css'), /\.tableScroll\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(read('app/console/events/[id]/reports/reports.module.css'), /\.reportComparison \.dataTable\s*\{\s*width: 100%; min-width: 0;/u);
});

test('evidence photos stay separate, section-scoped and retry-safe', () => {
  const photos = read('app/console/events/[id]/photos/EvidencePhotosWorkspace.tsx');
  const shell = read('app/console/ConsoleShell.tsx');
  const programs = read('app/console/events/[id]/programs/ProgramsWorkspace.tsx');

  for (const key of ['SPACE', 'STAGE', 'PARTICIPANT_BOOTH', 'ONSITE_DIRECTION', 'PRE_SETUP', 'ARRIVAL_REGISTRATION', 'PROGRAM', 'AWARDS']) {
    assert.match(photos, new RegExp(`key: "${key}"`), `${key} section is available`);
  }
  assert.match(shell, /canManageEvidencePhotos:\s*role\s*===\s*"AGENCY"\s*\|\|\s*\(role\s*===\s*"MANAGER"\s*&&\s*hasCurrentMembership\)/u);
  // v1.2 (2026-12-17): the rule moved into the menu module (isMenuPageVisible); the shell passes the permission in.
  assert.match(shell, /canManageEvidencePhotos: Boolean\(shellData\?\.canManageEvidencePhotos\)/u, 'the shell hands the evidence-photo permission to the menu visibility rule');
  assert.match(read('app/console/console-navigation.ts'), /pageId === "photos" && !context\.canManageEvidencePhotos\) return false/u, 'photo navigation stays hidden outside agency/event-member manager roles');
  // The shell advertises its own degraded state instead of silently hiding
  // navigation: a visible alert with retry, never a fake empty shell.
  assert.match(shell, /const \[shellError, setShellError\] = useState\(false\)/u);
  assert.match(shell, /setShellError\(true\)/u);
  assert.match(shell, /<ConsoleNotice tone="warning" role="alert"/u, 'the menu failure is one shared notice with role alert');
  assert.match(shell, /action=\{\{ label: "다시 시도", onClick: \(\) => setShellTick\(\(tick\) => tick \+ 1\) \}\}/u, 'the retry is the notice text action');
  assert.match(shell, /setShellTick\(\(tick\) => tick \+ 1\)/u, 'shell retry reloads its data');
  assert.match(photos, /command:\s*"evidence\.photo\.add"/u);
  assert.match(photos, /uploadCommandId:\s*randomCommandId\(\)/u);
  assert.match(photos, /recordCommandId:\s*randomCommandId\(\)/u);
  assert.match(photos, /status:\s*bytesUploaded\s*\?\s*"failed-record"\s*:\s*"failed-upload"/u);
  assert.match(photos, /evidence\.photo\.move/u);
  assert.match(photos, /evidence\.photo\.remove/u);
  assert.match(photos, /className=\{styles\.sectionTiles\} role="group" aria-labelledby="evidence-photo-sections"/u, 'one pressed-state tile group picks the section on every width');
  assert.match(photos, /URL\.createObjectURL\(file\)/u, 'selected images have a local preview before upload');
  assert.match(photos, /사진을 끌어 놓아도 됩니다/u, 'the guidance explains drop as well as the 사진 선택 button');
  assert.match(photos, /onDrop=\{/u, 'files can be dropped onto the upload area');
  assert.match(photos, /onClick=\{uploadSelectedJobs\}/u, 'uploads start only after explicit confirmation');
  assert.match(photos, /<details className=\{styles\.jobDisclosure\}/u, 'successful upload history is disclosed on demand');
  assert.match(photos, /presentation="drawer"/u, 'per-photo maintenance actions live in the viewer drawer');
  assert.match(photos, /보관함 참조만 제거합니다\. 원본 파일은 삭제되지 않고 기존 행사 파일 읽기 권한은 그대로 적용됩니다/u);
  assert.match(photos, /evidence-photos\.zip\?\$\{params\.toString\(\)\}/u);
  assert.match(programs, /status\s*===\s*"APPROVED"/u);
  assert.match(programs, /attendee-photos\.zip/u);
  assert.match(programs, /href=\{`\/api\/events\/\$\{encodeURIComponent\(props\.eventId\)\}\/attendee-photos\.zip`\}/u);
  assert.match(programs, />\s*원본 저장\s*</u);
});

test('slug pattern attributes stay valid under the HTML v-flag rules', () => {
  const files = [
    'app/console/CreateEventDialog.tsx',
    'app/console/events/[id]/settings/SettingsWorkspace.tsx',
  ];
  for (const file of files) {
    const source = read(file);
    for (const match of source.matchAll(/pattern="([^"]+)"/gu)) {
      // Modern browsers compile pattern attributes with the v flag; an
      // unescaped dash inside a class throws there and the constraint
      // silently stops applying.
      new RegExp(`^(?:${match[1]})$`, 'v');
    }
    assert.match(source, /pattern="\[a-z0-9\]\[a-z0-9\\-\]\{0,49\}"/u, `${file} keeps a v-flag-safe slug pattern`);
  }
});

test('thin participant route wrappers and overview do not add legacy eyebrows', () => {
  const paths = [
    'app/console/events/[id]/page.tsx',
    'app/console/events/[id]/participants/page.tsx',
    'app/console/events/[id]/participants/import/page.tsx',
    'app/console/events/[id]/photos/page.tsx',
  ];
  for (const target of paths) {
    assert.doesNotMatch(read(target), /eyebrow/u, `${target} has no eyebrow`);
  }
  assert.match(read(paths[0]), /<EventOverview eventId=\{id\} \/>/u);
  assert.match(read(paths[1]), /<ParticipantList eventId=\{id\} \/>/u);
  assert.match(read(paths[2]), /<ImportWizard eventId=\{id\} \/>/u);
  assert.match(read(paths[3]), /<EvidencePhotosWorkspace key=\{id\} eventId=\{id\} \/>/u);
});
