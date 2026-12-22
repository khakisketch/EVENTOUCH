'use strict';

// W17/W20: template editor slice (plan messages-flow-20261202 §5 3-4).
// Source-contract test; no browser, no sends. Paths are worktree-relative
// (repo root = worktree root). W17: flat template list lives in the tab
// (TemplateLibraryList); the drawer holds only the editor + recovery
// (TemplateEditorDrawer). Both are presentation-only: every write and
// receipt ref stays in the workspace.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const LIST = fs.readFileSync('apps/web/app/console/events/[id]/messages/templates/TemplateLibraryList.tsx', 'utf8');
const DRAWER = fs.readFileSync('apps/web/app/console/events/[id]/messages/templates/TemplateEditorDrawer.tsx', 'utf8');
const CSS = fs.readFileSync('apps/web/app/console/events/[id]/messages/MessagingWorkspace.module.css', 'utf8');

test('library list is a flat presentation-only list for the tab', () => {
  assert.ok(!LIST.includes('ConsoleDialog'), 'list is flat markup, not a dialog');
  for (const forbidden of ['postCommand', 'consoleFetch', 'useState(', 'useRef(', 'useEffect(', 'takeCommandId', 'executeTemplateSave', 'pendingTemplate']) {
    assert.ok(!LIST.includes(forbidden), `list must not own ${forbidden}`);
  }
  for (const id of ['template-search', 'template-scope', 'template-details']) {
    assert.ok(LIST.includes(`id="${id}"`), `list keeps #${id}`);
  }
  assert.match(LIST, /visibleTemplates\.length \?/u);
  assert.match(LIST, /templateArchiveConfirm/u);
  assert.match(LIST, /템플릿 보관/u);
  assert.match(LIST, /복원/u);
  assert.ok(LIST.includes('>사용<') || LIST.includes('>사용</'), 'list keeps the compose-load button');
  assert.match(LIST, /onUseTemplate/u);
  assert.match(LIST, /onRequestEdit/u);
  assert.match(LIST, /type TemplateLibraryListProps/u);
});

test('drawer holds only the editor and recovery, with the real body ref', () => {
  assert.match(DRAWER, /<ConsoleDialog wide stickyChrome title=/u, '2026-12-23 owner: the editor is a centred popup like the other make screens');
  assert.doesNotMatch(DRAWER, /presentation="drawer"/u);
  assert.match(DRAWER, /titleId="template-editor-heading"/u);
  assert.doesNotMatch(DRAWER, /id="template-details"/u);
  assert.doesNotMatch(DRAWER, /template-search/u);
  assert.doesNotMatch(DRAWER, /template-scope/u);
  assert.doesNotMatch(DRAWER, /templateArchiveConfirm/u);
  for (const forbidden of ['postCommand', 'consoleFetch', 'useState(', 'useRef(', 'useEffect(', 'takeCommandId', 'executeTemplateSave']) {
    assert.ok(!DRAWER.includes(forbidden), `drawer must not own ${forbidden}`);
  }
  for (const id of ['template-name', 'template-description', 'template-channel', 'template-solapi-id', 'template-body', 'template-variables', 'template-recovery-heading']) {
    assert.ok(DRAWER.includes(`id="${id}"`), `drawer keeps #${id}`);
  }
  assert.match(DRAWER, /bodyRef: RefObject<HTMLTextAreaElement \| null>/u);
  assert.match(DRAWER, /ref=\{bodyRef\}/u);
  assert.match(DRAWER, /templateFieldError\?\.field === "(name|channel|body|solapiTemplateId)"/u);
  assert.match(DRAWER, /FIELD_LABELS\[templateFieldError\.field\]/u);
  assert.match(DRAWER, /TEMPLATE_VARIABLE_NAMES\.map/u);
  assert.match(DRAWER, /TEMPLATE_CHANNEL_CHOICES/u);
  assert.match(DRAWER, /pendingTemplate\.command === "template\.save"/u);
  assert.match(DRAWER, /서버 처리 확인/u);
  assert.match(DRAWER, /같은 요청 다시 시도/u);
  assert.match(DRAWER, /확인 전 그만두기/u);
  assert.match(DRAWER, /otherTemplateReceipt/u);
  assert.match(DRAWER, /refreshingOtherTemplate/u);
  assert.match(DRAWER, /templateEditConfirm/u);
  assert.match(DRAWER, /templateResetConfirm/u);
  assert.match(DRAWER, /type TemplateEditorDrawerProps/u);
});

test('one close gate holds and the unresolved receipt survives dismiss/reopen', () => {
  assert.match(DRAWER, /const closeLocked = pendingTemplate !== null/u);
  assert.match(DRAWER, /canClose=\{\(\) => !closeLocked\}/u);
  // The one close button is the popup's own header button, which asks the same canClose gate.
  assert.match(DRAWER, /busy=\{busyAction !== null\} canClose=\{\(\) => !closeLocked\} onClose=\{onClose\}/u);
  assert.match(DRAWER, /const actionsLocked = busyAction !== null \|\| messagesLocked \|\| templateRecoveryLocked \|\| editingArchived;/u, 'the pinned buttons keep the fieldset lock');
  assert.match(DRAWER, /type="submit" form="template-editor-form" disabled=\{actionsLocked\}/u);
  assert.match(DRAWER, /미확인 저장\/보관 시도/u);
  assert.match(DRAWER, /영수증은 드로어 수명에/u);
  assert.ok(!DRAWER.includes('pendingTemplateRef'), 'drawer never touches the receipt ref');
  assert.ok(!DRAWER.includes('setPendingTemplate'), 'drawer never clears the pending attempt');
});

test('drawer and list reuse workspace styles unchanged', () => {
  for (const cls of ['templateLibraryTools', 'templateList', 'templateRow', 'varChips', 'varChip', 'sendRecovery', 'composeLock']) {
    assert.ok(DRAWER.includes(`styles.${cls}`) || LIST.includes(`styles.${cls}`), `slice reuses .${cls}`);
    assert.match(CSS, new RegExp(`\\.${cls}\\b`, 'u'), `shared CSS keeps .${cls}`);
  }
  assert.match(CSS, /\.templateManager\b/u);
});
