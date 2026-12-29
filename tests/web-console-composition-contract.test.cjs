'use strict';

// The shared console layout primitives own page hierarchy and initial-state
// composition. Keep screen copy, permissions and task actions in workspaces.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const ts = webRequire('typescript');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'apps/web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

const rootTargets = [
  'app/console/ConsoleHome.tsx',
  'app/console/clients/ClientsList.tsx',
  'app/console/team/TeamWorkspace.tsx',
];

const nav = require('../apps/web/app/console/console-navigation.ts');
// 메뉴의 화면과 그 화면에서 들어가는 화면이 실제로 그리는 파일. 부스 세 화면은 BoothFrame을, 화면 꾸미기 아래 옛 화면은 여기서 보지 않는다.
const ev = (file) => `app/console/events/[id]/${file}`;
const menuPages = [
  ['app/console/ConsoleHome.tsx', 'events'],
  ['app/console/clients/ClientsList.tsx', 'clients'],
  ['app/console/team/TeamWorkspace.tsx', 'team'],
  [ev('home/EventHome.tsx'), 'overview'],
  [ev('form/FormHome.tsx'), 'form'],
  [ev('participants/ParticipantList.tsx'), 'participants', 'participantOnsite'],
  [ev('participants/import/ImportWizard.tsx'), 'participantImport'],
  [ev('messages/MessagingWorkspace.tsx'), 'messages', 'messageCompose'],
  [ev('messages/templates/TemplatesHome.tsx'), 'messageTemplates'],
  [ev('operations/GateHome.tsx'), 'operations'],
  [ev('live-board/LiveBoardWorkspace.tsx'), 'liveBoard'],
  [ev('posts/PostsHome.tsx'), 'programsPhoto'],
  [ev('rewards/RewardsHome.tsx'), 'rewards'],
  [ev('booths/BoothFrame.tsx'), 'booths', 'boothsMap', 'boothsGoal'],
  [ev('reports/ReportsWorkspace.tsx'), 'reports'],
  [ev('photos/PhotosHome.tsx'), 'photos'],
  [ev('analysis/StatsHome.tsx'), 'analysis'],
  [ev('settings/SettingsWorkspace.tsx'), 'settings'],
  [ev('notices/NoticesWorkspace.tsx'), 'content'],
  [ev('page/ThemeWorkspace.tsx'), 'attendeePage'],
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

const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const targets = [
  'app/console/events/[id]/EventOverview.tsx',
  'app/console/events/[id]/participants/ParticipantList.tsx',
  'app/console/events/[id]/participants/import/ImportWizard.tsx',
  'app/console/events/[id]/content/ContentWorkspace.tsx',
  'app/console/events/[id]/messages/MessagingWorkspace.tsx',
];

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
  // Actions belong beside the title; description and the tabs follow (V3.3 2026-12-02). The event name stands in the bar above, never here (2026-12-28).
  assert.deepEqual(renderedChildren(region('pageIdentity')).map((node) => classExpression(node, tree)), [
    'styles.pageBreadcrumb', 'styles.pageTitleRow', 'styles.pageDescription', 'styles.pageSwitch', 'styles.pageSections', 'styles.pageBadges',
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
  for (const [prop, name] of [['badges', 'pageBadges'], ['titleSwitch', 'pageSwitch'], ['actions', 'pageActions'], ['description', 'pageDescription']]) {
    const conditional = region(name).parent;
    assert.ok(ts.isConditionalExpression(conditional), name + ' stays optional');
    assert.equal(conditional.condition.getText(tree), prop, name + ' renders when its own slot is populated');
    assert.equal(conditional.whenFalse.kind, ts.SyntaxKind.NullKeyword, name + ' leaves no empty region');
    const content = region(name);
    const expressions = content.children.filter(ts.isJsxExpression).map((child) => child.expression.getText(tree));
    assert.deepEqual(expressions, [prop], name + ' renders the actual supplied slot content');
  }
  assert.doesNotMatch(header, /pageContext|context\b/, 'the header has no breadcrumb slot; only the optional back link renders a Link');

  assert.match(section, /<Section variant="transparent" padding=\{0\} className=\{classNames\} role="region" aria-labelledby=\{headingId\} data-workspace-section=\{headingId\}>/);
  assert.match(section, /<Heading level=\{2\} className=\{styles\.sectionTitle\} id=\{headingId\}>\{title\}<\/Heading>/);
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

test('every menu page and the screens entered from it use the one page frame, not a title of their own', () => {
  const covered = new Set(menuPages.flatMap(([, ...ids]) => ids));
  for (const id of [...nav.EVENT_RAIL_PAGE_IDS, 'events', 'clients', 'team', 'content', 'attendeePage', 'participantImport']) assert.ok(covered.has(id), `${id} is checked here`);
  for (const [target, ...ids] of menuPages) {
    const source = read(target);
    for (const component of ['ConsolePage', 'ConsoleStatePanel']) {
      assert.match(source, new RegExp(`import ${component}\\b`), `${target} imports ${component}`);
      assert.match(source, new RegExp(`<${component}\\b`), `${target} renders ${component}`);
    }
    const callers = target.endsWith('BoothFrame.tsx') ? source + ['BoothHome', 'BoothMap', 'GoalHome'].map((name) => read(ev(`booths/${name}.tsx`))).join('\n') : source;
    for (const id of ids) assert.ok(callers.includes(`"${id}"`), `${target} names its page ${id}`);
    assert.doesNotMatch(source, /<ConsolePageHeader\b|<h1\b|className="eyebrow"/u, `${target} does not redraw the shared title`);
    assert.match(source, /kind="loading"|kind=\{[^}]*"loading"/u, `${target} uses the shared loading state`);
    assert.match(source, /kind="failed"|kind=\{[^}]*"failed"/u, `${target} uses the shared failed state`);
  }
});

test('the page frame owns the title and the one way back', () => {
  const frame = read('app/console/console-ui/ConsolePage.tsx');
  assert.match(frame, /title=\{title \?\? headingTitle\}/u, 'nested tasks may name their title; otherwise the menu name is the title');
  assert.match(frame, /\bback=\{back\}/u, 'the entered screens pass their one back link through to the header');
  assert.doesNotMatch(frame, /afterHeader|\bmeta=\{|eventName/u, 'no slot under the header, no date and no event name in it');
});

test('composing a message is its own page with one final submit', () => {
  const messages = require('./helpers/message-sources.cjs').readMessageWorkspaceSource();
  assert.equal((messages.match(/id="campaign-submit"/gu) ?? []).length, 1, 'one final submit remains');
  assert.match(messages, /pageId="messageCompose"/u, 'composing is its own page');
  assert.doesNotMatch(messages, /data-step="recipients"|data-step="content"|data-step="review"/u, 'no in-page steps remain (owner 2026-12-22)');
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

test('field photos stay with the accounts that handle the report, and the shell says when it is degraded', () => {
  const shell = read('app/console/ConsoleShell.tsx');
  assert.match(shell, /canManageEvidencePhotos:\s*role\s*===\s*"AGENCY"\s*\|\|\s*\(role\s*===\s*"MANAGER"\s*&&\s*hasCurrentMembership\)/u);
  assert.match(shell, /const menuContext = useMemo\(\(\) => \(\{ canManageEvidencePhotos \}\), \[canManageEvidencePhotos\]\);/u, 'the shell hands the permission to the menu module, which hides 현장 사진 without it');
  // The shell advertises its own degraded state instead of silently hiding
  // navigation: a visible alert with retry, never a fake empty shell.
  assert.match(shell, /const \[shellError, setShellError\] = useState\(false\)/u);
  assert.match(shell, /setShellError\(true\)/u);
  assert.match(shell, /<ConsoleNotice tone="warning" role="alert"/u, 'the menu failure is one shared notice with role alert');
  assert.match(shell, /action=\{\{ label: "다시 시도", onClick: \(\) => setShellTick\(\(tick\) => tick \+ 1\) \}\}/u, 'the retry is the notice text action');
  assert.match(shell, /setShellTick\(\(tick\) => tick \+ 1\)/u, 'shell retry reloads its data');
});

test('pattern attributes stay valid under the HTML v-flag rules', () => {
  // Browsers compile pattern attributes with the v flag; an unescaped dash inside a class throws there and the constraint silently stops applying.
  const walk = (dir) => fs.readdirSync(path.join(WEB, dir), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith('.tsx') ? [`${dir}/${entry.name}`] : []));
  for (const file of walk('app')) {
    for (const match of read(file).matchAll(/\bpattern="([^"]+)"/gu)) assert.doesNotThrow(() => new RegExp(`^(?:${match[1]})$`, 'v'), `${file}: ${match[1]}`);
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
  assert.match(read(paths[0]), /<EventHome eventId=\{id\} \/>/u);
  assert.match(read(paths[1]), /<ParticipantList eventId=\{id\} publicBase=\{configuredPublicBase\(\)\} \/>/u);
  assert.match(read(paths[2]), /<ImportWizard eventId=\{id\} \/>/u);
  assert.match(read(paths[3]), /<PhotosHome key=\{id\} eventId=\{id\} \/>/u);
});

test('event identity is centralized while domain actions retain their meaning and hierarchy', () => {
  const frame = read('app/console/console-ui/ConsolePage.tsx');
  assert.match(frame, /title=\{title \?\? headingTitle\}/u, 'nested tasks may name their title; a bundle shows the title of the menu row that holds it');
  assert.doesNotMatch(frame, /afterHeader|\bmeta=\{/u, 'no frame slot under the header and no date meta reach the header');

  const participants = read(targets[1]);
  assert.doesNotMatch(participants, /changeStatus\(person, "APPROVED"\)[\s\S]{0,100}variant="primary"/u);

  const messages = readMessageWorkspaceSource();
  assert.match(messages, /<div className=\{look\.stepFooter\}/u, 'the compose footer keeps the target/mode safeguard');
  assert.doesNotMatch(messages, /data-step="recipients"|data-step="content"|data-step="review"/u, 'no in-page steps remain');
  assert.doesNotMatch(messages, /campaign-sentence|campaign-who-pill|aria-label="메시지 작성 항목"|composeChecklist/u, 'no sentence, pills or checklist remain');
  assert.equal((messages.match(/variant="primary"/gu) ?? []).length >= 1, true);
  assert.doesNotMatch(participants, />\s*운영 현황으로\s*<\/Link>/u);
  assert.doesNotMatch(messages, />\s*운영 현황\s*<\/Link>/u);
});
