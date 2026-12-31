'use strict';

// List/record unification contract for the console records pass: every
// menu page in scope shares the ConsolePage frame (registry menu-ID title,
// context, header, toolbar, feedback rhythm), shared toolbars/sections/
// dialogs, workspace-owned draft guards, and actor+stage write gates that
// mirror the current server enforcement. Static source assertions on
// purpose: they pin the seam without booting Next.js. Rendered verification
// (including the shared frame visuals) happens outside the suite — main
// owns DB/browser/servers.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const ts = webRequire('typescript');

const WEB = path.join(__dirname, '..', 'apps', 'web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

const PAGES = {
  home: 'app/console/ConsoleHome.tsx',
  clients: 'app/console/clients/ClientsList.tsx',
  team: 'app/console/team/TeamWorkspace.tsx',
  participants: 'app/console/events/[id]/participants/ParticipantList.tsx',
  participantImport: 'app/console/events/[id]/participants/import/ImportWizard.tsx',
  rewards: 'app/console/events/[id]/rewards/RewardsHome.tsx',
};

const PAGE_IDS = {
  home: 'events',
  clients: 'clients',
  team: 'team',
  participants: 'participants',
  participantImport: 'participantImport',
  rewards: 'rewards',
};

function findNodes(node, predicate, found = []) {
  if (predicate(node)) found.push(node);
  ts.forEachChild(node, (child) => { findNodes(child, predicate, found); });
  return found;
}

function jsxAttribute(opening, name) {
  return opening.attributes.properties.find((attribute) => ts.isJsxAttribute(attribute) && attribute.name.text === name);
}

test('records pages share the ConsolePage frame with registry menu ids', () => {
  for (const [key, rel] of Object.entries(PAGES)) {
    const source = read(rel);
    assert.match(source, /from ".*console-ui\/ConsolePage";/u, `${key} imports the shared frame`);
    // The roster serves two menu rows (참가자 명단, 현장 등록), so its frame takes the row's id from one variable.
    const frameId = key === 'participants' ? '\\{listPageId\\}' : `"${PAGE_IDS[key]}"`;
    assert.match(source, new RegExp(`pageId=${frameId}`, 'u'), `${key} resolves its menu title from the registry`);
    if (key === 'participants') assert.match(source, /const listPageId = register \? "participantOnsite" : "participants";/u, 'the roster names its row once');
    assert.match(source, /kind="loading"/u, `${key} keeps the shared loading state`);
    assert.match(source, /kind="failed"/u, `${key} keeps the shared failed state`);
    assert.doesNotMatch(source, /<ConsolePageHeader\b/u, `${key} renders no bespoke header`);
  }
});

test('toolbars separate filters, actions and conditional selection', () => {
  for (const key of ['home', 'clients']) {
    assert.match(read(PAGES[key]), /ConsoleToolbar/u, `${key} uses the shared toolbar`);
  }
  // Reopened 2026-12-02 (V3.3 V37): team and client creation sit in the page header's right side, not a toolbar row.
  assert.doesNotMatch(read(PAGES.team), /ConsoleToolbar/u, 'team has no toolbar row; its one action is in the header');
  assert.match(read(PAGES.team), /headerActions=\{/u);
  assert.match(read(PAGES.clients), /headerActions=\{\s*state\.canManage \? \(\s*<ProductButton[^>]*button-primary/u, 'the client creation action is in the header');
  assert.match(read('app/console/events/[id]/participants/roster-parts.tsx'), /data-selection-bar=""/u, 'what to do with the chosen people sits in one bar');
  const home = read(PAGES.home);
  assert.match(home, /filters=\{/u);
  const tree = ts.createSourceFile('ConsoleHome.tsx', home, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const openings = findNodes(tree, (node) => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node));
  // Reopened 2026-12-02 (V3.3 V14): 새 행사 만들기 is the page header's primary action (also while loading/failed, so the header never jumps).
  const headerOwners = openings.filter((node) => node.tagName.getText(tree) === 'ConsolePage' && jsxAttribute(node, 'headerActions'));
  assert.equal(headerOwners.length, 3, 'loading, failed and ready all carry the header action');
  const eventsPage = openings.filter((node) => node.tagName.getText(tree) === 'ConsolePage' && jsxAttribute(node, 'pageId')?.initializer?.text === 'events');
  assert.ok(eventsPage.length >= 1);
  const toolbar = openings.filter((node) => node.tagName.getText(tree) === 'ConsoleToolbar');
  assert.equal(toolbar.length, 1);
  assert.ok(jsxAttribute(toolbar[0], 'filters'));
  assert.equal(jsxAttribute(toolbar[0], 'actions'), undefined);
  assert.doesNotMatch(home, /selection=\{/u, 'home has no selection row');
  const clients = read(PAGES.clients);
  assert.match(clients, /filters=\{/u, 'clients filters by name/contact/email');
  assert.match(clients, /headerActions=\{/u, 'the creation action sits in the page header (V3.3)');
  assert.match(clients, /고객사명·담당자·이메일 검색/u);
  assert.doesNotMatch(clients, /selection=\{/u, 'clients has no selection row');
  const wizard = read(PAGES.participantImport);
  assert.match(wizard, /styles\.mapChips/u, 'import column match is a line of chips that change in place');
});

test('dialogs use the shared shell with busy gating and dirty dismissal', () => {
  for (const [rel, titles] of [
    
    [PAGES.clients, ['고객사 정보 고치기']],
    [PAGES.team, ['비밀번호 재설정']],
  ]) {
    const source = read(rel);
    assert.match(source, /from ".*console-ui\/ConsoleDialog";/u);
    assert.match(source, /from ".*console-ui\/ConsoleFormActions";/u);
    for (const title of titles) {
      assert.match(source, new RegExp(title), `${rel} keeps the ${title} dialog`);
    }
    assert.match(source, /busy=\{/u, `${rel} gates dismissal while submitting`);
    assert.match(source, /canClose=\{/u, `${rel} confirms dirty dismissal`);
    assert.match(source, /<ConsoleFormActions>/u);
  }
  // Submits live in the dialog footer, associated back to their forms.
  for (const formId of ['client-form', 'reset-form']) {
    const owners = [PAGES.clients, PAGES.team];
    const rel = owners[['client-form', 'reset-form'].indexOf(formId)];
    const source = read(rel);
    assert.match(source, new RegExp(`id="${formId}"`, 'u'));
    assert.match(source, new RegExp(`form="${formId}"`, 'u'), `${formId} submits from the footer`);
  }
  // No bespoke document focus/Escape/scroll owners survive the migration.
  for (const rel of [PAGES.participants, PAGES.clients, PAGES.team]) {
    const source = read(rel);
    assert.doesNotMatch(source, /dialog-backdrop/u, `${rel} uses the shared dialog chrome`);
    // No dialog owns a document key trap. The one exception is the roster filter card's capture-phase Escape (a popover, not a dialog; W12).
    if (rel === PAGES.participants) {
    } else {
      assert.doesNotMatch(source, /document\.addEventListener\("keydown"/u, `${rel} owns no key trap`);
    }
    assert.doesNotMatch(source, /document\.body\.style\.overflow/u, `${rel} owns no scroll lock`);
  }
});

test('feedback separates success, error and denial states', () => {
  for (const key of ['clients', 'team', 'participantImport']) {
    if (key === 'home') continue;
    assert.match(read(PAGES[key]), /ConsoleFeedback kind="success"/u, `${key} reports success politely`);
  }
  for (const key of ['clients', 'team', 'participantImport']) {
    assert.match(read(PAGES[key]), /ConsoleFeedback kind="error"/u, `${key} asserts errors`);
  }
  // Denials read as warnings, never as errors or empty lists.
  for (const key of ['clients', 'team', 'participantImport']) {
    assert.match(read(PAGES[key]), /ConsoleFeedback kind="warning"/u, `${key} distinguishes denial from failure`);
  }
  const team = read(PAGES.team);
  assert.match(team, /팀 관리 권한이 없습니다/u);
  const wizard = read(PAGES.participantImport);
  assert.match(wizard, /가져오기 권한이 없습니다/u);
});

test('write gates mirror server role, membership and stage', () => {
  const capability = fs.readFileSync(path.join(WEB, 'lib/event-capabilities.ts'), 'utf8');
  assert.match(capability, /if \(role === "AGENCY"\) return true/u);
  assert.match(capability, /if \(role !== "MANAGER"\) return false/u);
  assert.match(capability, /item\.accountId === userId && item\.eventId === eventId/u);
  // Participants: participant.* writes stop at ENDED/ARCHIVED, domain
  // writes (group.assign, reward.create) at ARCHIVED. Per-command grants
  // mirror the existing server authority rather than widening access.
  const participants = read(PAGES.participants);
  assert.match(participants, /participantsLocked/);
  assert.match(participants, /canMutateStatus/);
  assert.match(participants, /canAssignGroup/);
  assert.match(participants, /끝난 행사라 참가자를 바꿀 수 없습니다\. 그룹 바꾸기와 내보내기는 할 수 있습니다\./u);
  assert.doesNotMatch(participants, /write_permissions|WRITE_PERMISSIONS/u);
  // Import commit mirrors the participant ENDED/ARCHIVED block; preview
  // reads stay available.
  const wizard = read(PAGES.participantImport);
  assert.match(wizard, /stageBlocked/);
  assert.match(wizard, /종료된 행사에는 명단을 가져올 수 없습니다/u);
});

test('draft guards register before early returns with workspace-owned dirty', () => {
  const guarded = {
    clients: '작성 중인 고객사 내용',
    participants: '작성 중인 참가자·그룹·경품 내용',
    participantImport: '가져오기 위해 정리한 명단',
  };
  for (const [key, reason] of Object.entries(guarded)) {
    const source = read(PAGES[key]);
    assert.match(source, /from ".*console-draft-guard";/u, `${key} imports the guard`);
    const at = source.indexOf('useConsoleDraftGuard(');
    assert.ok(at >= 0, `${key} registers the guard`);
    // Type unions mention "loading" first; the early return is the first
    // strict comparison, and the guard must precede it.
    assert.ok(at < source.indexOf('=== "loading"'), `${key} registers before early returns`);
    assert.match(source, new RegExp(reason), `${key} names what would be lost`);
  }
  assert.doesNotMatch(read('app/console/team/OperationsPanels.tsx'), /useConsoleDraftGuard\(/u);
  const create = read('app/console/CreateEventDialog.tsx');
  assert.match(create, /useConsoleDraftGuard\(!made && \(dirty \|\| busy \|\| unsure !== ""\)/u);
  assert.match(create, /const dirty = JSON\.stringify\(draft\) !== JSON\.stringify\(EMPTY\) \|\| source !== null/u, 'create/duplicate guard compares entered fields to their opening values');
  assert.doesNotMatch(read(PAGES.home), /useConsoleDraftGuard\(/u, 'the directory does not also mark a pristine open dialog dirty');
});

test('records use shared body patterns and keep domain specifics', () => {
  assert.match(read(PAGES.team), /teamStyles\.personRow/u, 'team renders its own flat people rows (tests/web-team-composition.test.cjs)');
  // Import lists its sample as its own flat rows (tests/web-import-composition.test.cjs).
  assert.match(read(PAGES.participantImport), /styles\.sampleList/u, 'import renders its own flat sample rows');
  // Clients are a flat list of their own (tests/web-clients-composition.test.cjs).
  assert.match(read(PAGES.clients), /styles\.clientRow/u, 'clients render their own flat rows');
  assert.match(read(PAGES.clients), /<h3 className=\{styles\.clientName\}>/u, 'client names keep their heading level');
  assert.match(read(PAGES.team), /headingId="pending-invites" title="대기 중인 초대"/u);
  assert.match(read(PAGES.team), /headingId="team-members" title="구성원"/u);
  // B workbench uses native columns with permission-gated headers/cells,
  // rather than preserving the old grid's fixed track strings.
  const roster = read(PAGES.participants);
  assert.match(roster, /canAssignGroup \? <th scope="col"/u);
  assert.match(roster, /canAssignGroup \? <td className=\{styles\.pickColumn\}/u);
  // Form layouts use the shared stack/field patterns inside dialogs.
  for (const rel of [PAGES.clients, PAGES.team]) {
    assert.match(read(rel), /formStack/u, `${rel} stacks dialog forms on the shared pattern`);
    assert.match(read(rel), /consoleUiStyles\.field/u, `${rel} spaces dialog fields on the shared pattern`);
  }
});

test('csv export guards formulas and matches the visible filter', () => {
  const list = read(PAGES.participants);
  const exportHelper = read('lib/participant-export.ts');
  assert.match(exportHelper, /function participantCsv/u);
  assert.match(exportHelper, /'\$\{cell\}/u, 'formula-leading cells get the text marker');
  assert.match(list, /participantExportRows\(orderedPeople, state\.publishedFields/u);
  assert.match(list, /label: `CSV 내보내기 · \$\{many\(visiblePeople\.length, "명"\)\}`/u, 'the export names the exact filtered count');
  assert.match(list, /participantExportFilename\(state\.eventName, "csv"\)/u);
});

test('roster controls have concise unique names rather than including every option', () => {
  const list = read(PAGES.participants);
  // The search keeps its own label; the group and attendance filters are chip radiogroups named by a short visible label.
  assert.match(list, /<FindField id="roster-search" label="이름·소속·연락처로 찾기"/u);
  assert.match(read('app/console/events/[id]/participants/roster-parts.tsx'), /role="radiogroup" aria-labelledby=\{`roster-filter-\$\{group\.key\}`\}/u, 'each filter group is named by its own short heading');
});

test('dialog dismissal consults one predicate; closers stay pure', () => {
  const clients = read(PAGES.clients);
  const team = read(PAGES.team);
  // Exactly one dirty confirm per dialog, owned by its single predicate:
  // the shell calls canClose once, so Escape/backdrop can never confirm
  // twice. (Other confirms below are domain destructions, not dismissal.)
  // Each predicate is the shell predicate and is consulted once by Cancel.
  for (const [source, name] of [
    [clients, 'canCloseClientDialog'],
    [team, 'canCloseResetDialog'],
  ]) {
    const predicate = source.match(new RegExp(`function ${name}\\(\\): boolean \\{[^}]*\\}`, 'u'));
    assert.ok(predicate, `${name} is explicit`);
    assert.equal((predicate[0].match(/window\.confirm\(/gu) ?? []).length, 1, `${name} has a single discard prompt`);
    assert.match(predicate[0], /UNCONFIRMED_WRITE_CLOSE_MESSAGE/u, `${name} distinguishes pending server work from unsaved input`);
    assert.match(source, new RegExp(`canClose=\\{${name}\\}`, 'u'), `${name} is the shell predicate`);
    assert.equal((source.match(new RegExp(`if \\(${name}\\(\\)\\)`, 'gu')) ?? []).length, 1, `${name} is consulted once by Cancel`);
  }
  // Pure closers perform only state closes — no confirm of their own.
  const body = clients.match(/function closeDraft\(\): void \{[^}]*\}/u);
  assert.ok(body, 'closeDraft is a small pure closer');
  assert.doesNotMatch(body[0], /window\.confirm|busy/, 'closeDraft never confirms or gates');
});

test('draft dirt is a true field diff, never a pristine open form', () => {
  const clients = read(PAGES.clients);
  assert.match(clients, /draftBaselineRef/u, 'client dirt compares against its opening snapshot');
  assert.match(clients, /draft\.name !== baseline\.name/u);
  assert.match(clients, /pendingClientRef\.current !== null \|\| clientWriteRef\.current/u, 'unsettled client writes guard too');
  const team = read(PAGES.team);
  assert.match(team, /const resetDirty = password !== "" \|\| confirm !== ""/u);
  assert.match(team, /useConsoleDraftGuard\(\s*resetDirty \|\|/u, 'reset registers its own guard in the child');
});

test('roster quick approval keeps the gated status menu in row details', () => {
  const list = read(PAGES.participants);
  // Approval stays direct. The full status-change menu and reward entry are
  // retained in row details with the existing command/cancel/stage gates.
  assert.match(list, /"승인"/u);
  assert.match(list, /경품 등록/u);
});

test('roster hands its selection to messages through ?to=', () => {
  const list = read(PAGES.participants);
  // Secondary selection action keeps 그룹 지정/선택 해제 order: group assign,
  // then the handoff, then deselect. Full known selection (including hidden)
  // travels as ?to=<comma-separated ids>, capped at 200 with mobile 44px.
  assert.match(list, /handoffIds/u, 'handoff uses the full known selection including hidden rows');
  assert.match(list, /id: "roster-send-message", label: "메시지 보내기"/u, 'handoff action has a stable selector');
  assert.match(list, /const handoffHref = buildMessageHandoffHref\(eventId, handoffIds\)/u, 'handoff uses the shared compose address builder with the known selection');
  assert.match(list, /handoffOverLimit/u);
  assert.match(list, /> 200/u, 'handoff caps at 200 ids');
  assert.match(list, /handoffOverLimit \? \["메시지는 한 번에 200명까지 보낼 수 있습니다\. 필터로 나눠 고르세요\."\]/u, 'over-limit handoff explains how to narrow');
  const groupAt = list.indexOf('id: "roster-group-selected"');
  const handoffAt = list.indexOf('id: "roster-send-message"');
  assert.ok(groupAt >= 0 && handoffAt > groupAt, 'order stays group, handoff');
});

test('import flags over-limit fields instead of cutting them', () => {
  const wizard = read(PAGES.participantImport);
  // Server limits stay, but nothing is cut before validation.
  assert.doesNotMatch(wizard, /\.slice\(0, 60\)/u, 'names are not cut to 60');
  assert.doesNotMatch(wizard, /\.slice\(0, 120\)/u, 'emails are not cut to 120');
  assert.doesNotMatch(wizard, /\.slice\(0, 200\)/u, 'companies are not cut to 200');
  for (const message of ['이름이 60자를 초과합니다', '이메일이 120자를 초과합니다', '소속이 200자를 초과합니다']) {
    assert.match(wizard, new RegExp(message), `row-numbered error: ${message}`);
  }
  // Review shows what will actually apply: a 3-person sample of final values
  // (name/normalized phone/email/company), never all 1000 rows, plus the
  // real apply count on the commit button.
  assert.match(wizard, /적용될 값 미리보기/u);
  assert.match(wizard, /preview\.valid\.slice\(0, 3\)/u);
  assert.match(wizard, /\$\{many\(preview\?\.valid\.length \?\? 0, "명"\)\} 등록/u);
});

test('team activity maps raw command keys to concise Korean labels', () => {
  const panels = read('app/console/team/OperationsPanels.tsx');
  assert.match(panels, /function activityActionLabel/u, 'mapping owns one function');
  // A single resolution path: the panel holds no command switch of its own,
  // so a new server command can only change the shared map.
  assert.doesNotMatch(panels, /switch \(type\)/u, 'no second command switch in the panel');
  assert.doesNotMatch(panels, /case "report\.publish":/u, 'pinned cases live in the map, not the panel');
  assert.match(panels, /const mapped = commandName\(type\);/u, 'labels resolve through the shared map (tests/command-names.test.cjs)');
  assert.match(panels, /startsWith\("participant\."\)/u, 'participant.* maps together');
  assert.match(panels, /참가자 변경/u);
  // Unknown keys keep the raw key; the row still shows entry meta.
  assert.match(panels, /return type;/u, 'unknown keys fall back to the raw key');
  assert.match(panels, /\{activityActionLabel\(entry\.type\)\}/u, 'rows render the label, not the raw key');
  assert.match(panels, /\{entry\.actor\} · \{formatTime\(entry\.at\)\}/u, 'entry meta (account·time) stays');
  assert.match(panels, /\{entry\.eventName\}/u, 'entry meta (event) stays');
});

test('team activity shows 8 rows with incremental more up to 20', () => {
  const panels = read('app/console/team/OperationsPanels.tsx');
  assert.match(panels, /ACTIVITY_INITIAL_ROWS = 8/u, 'first page is 8 rows');
  assert.match(panels, /ACTIVITY_MAX_ROWS = 20/u, 'at most 20 rows load');
  assert.match(panels, /audit\.slice\(0, visibleActivityCount\)/u, 'only the visible window renders');
  assert.match(panels, /더 보기 \(\{/u, 'more button names its remaining count');
  assert.match(panels, /audit\.length - visibleActivityCount/u, 'remaining count derives from loaded rows');
  assert.match(panels, /audit\.length > visibleActivityCount/u, 'more hides on the last page');
});

test('team activity loads past a denied security panel', () => {
  const panels = read('app/console/team/OperationsPanels.tsx');
  // A normal MANAGER gets 403 from /api/auth/security: denial must end only
  // the security-panel branch (attempts hidden), never the whole loader, so
  // the bootstrap-scoped activity still resolves instead of spinning on
  // "활동 기록을 불러오고 있습니다" forever with no 더 보기.
  assert.match(panels, /\/api\/auth\/security/u);
  assert.match(panels, /\/api\/bootstrap/u, 'activity loads from the existing scoped bootstrap');
  assert.doesNotMatch(panels, /setAttempts\(\[\]\);\s*return;/u, 'denial does not return out of the loader');
  assert.match(panels, /else if \(!cancelled\) \{[\s\S]*?setAudit\(\[\]\);/u, 'unexpected bootstrap shape resolves to explicit empty, not perpetual loading');
  assert.match(panels, /표시할 활동 기록이 없습니다/u, 'empty activity reads explicitly');
  // AGENCY security panel behavior stays: attempts render only when present.
  assert.match(panels, /\{attempts && attempts\.length \? \(/u);
});

test('team activity reveal moves focus to the first new row', () => {
  const panels = read('app/console/team/OperationsPanels.tsx');
  assert.match(panels, /pendingActivityFocusRef/u, 'reveal records the first new row index');
  assert.match(panels, /pendingActivityFocusRef\.current = visibleActivityCount/u, 'pending index is the pre-reveal window end');
  assert.match(panels, /tabIndex=\{-1\}/u, 'rows are programmatically focusable');
  assert.match(panels, /activityListRef\.current\?\.children\[target\]/u, 'focus lands on the first newly revealed row');
  assert.match(panels, /id="team-activity-more"/u, 'activity overflow has a stable selector');
});

