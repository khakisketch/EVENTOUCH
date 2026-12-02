'use strict';

// W17/W20: template editor drawer slice (plan messages-flow-20261202 §5 3-4).
// Source-contract test; no browser, no sends. Paths are worktree-relative
// (repo root = worktree root). The drawer is presentation-only: every write
// and receipt ref stays in the workspace; this asserts the seam, not logic.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const DRAWER = fs.readFileSync('apps/web/app/console/events/[id]/messages/templates/TemplateEditorDrawer.tsx', 'utf8');
const CSS = fs.readFileSync('apps/web/app/console/events/[id]/messages/MessagingWorkspace.module.css', 'utf8');

test('drawer is a presentation-only ConsoleDialog drawer with no writes or refs', () => {
  assert.match(DRAWER, /presentation="drawer"/u);
  assert.match(DRAWER, /title="템플릿" titleId="templates-heading"/u);
  for (const forbidden of ['postCommand', 'consoleFetch', 'useState(', 'useRef(', 'useEffect(', 'takeCommandId', 'manageOperatorReceipt', 'executeTemplateSave']) {
    assert.ok(!DRAWER.includes(forbidden), `drawer must not own ${forbidden}`);
  }
});

test('drawer keeps existing editor ids, validation, variables and recovery', () => {
  for (const id of ['template-search', 'template-scope', 'template-name', 'template-description', 'template-channel', 'template-solapi-id', 'template-body', 'template-variables', 'template-recovery-heading', 'template-details']) {
    assert.ok(DRAWER.includes(`id="${id}"`), `drawer keeps #${id}`);
  }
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
});

test('drawer keeps archive, restore, edit-swap and compose use controls', () => {
  assert.match(DRAWER, /templateArchiveConfirm/u);
  assert.match(DRAWER, /템플릿 보관/u);
  assert.match(DRAWER, /복원/u);
  assert.match(DRAWER, /templateEditConfirm/u);
  assert.match(DRAWER, /선택한 템플릿 편집/u);
  assert.match(DRAWER, /templateResetConfirm/u);
  assert.match(DRAWER, /내용 비우고 새로 작성/u);
  assert.match(DRAWER, /onUseTemplate/u);
  assert.ok(DRAWER.includes('>사용<') || DRAWER.includes('>사용</'), 'drawer keeps the compose-load button');
  assert.match(DRAWER, /canClose=\{\(\) => pendingTemplate === null\}/u);
  assert.match(DRAWER, /busy=\{busyAction !== null\}/u);
});

test('drawer owns the footer close and the workspace exposes matching integration props', () => {
  assert.match(DRAWER, /footer=\{<ProductButton[^>]*>닫기<\/ProductButton>\}/u);
  assert.match(DRAWER, /onClose: \(\) => void/u);
  assert.match(DRAWER, /onSave: \(event: FormEvent<HTMLFormElement>\) => void/u);
  assert.match(DRAWER, /onDraftChange: \(next: TemplateDraft\) => void/u);
  assert.match(DRAWER, /onCheckSave: \(\) => void/u);
  assert.match(DRAWER, /onRetryPending: \(\) => void/u);
  assert.match(DRAWER, /onConfirmAbandon: \(\) => void/u);
  assert.match(DRAWER, /type TemplateEditorDrawerProps/u);
});

test('drawer reuses workspace styles unchanged', () => {
  for (const cls of ['templateManager', 'templateLibraryTools', 'templateList', 'templateRow', 'varChips', 'varChip', 'sendRecovery', 'composeLock']) {
    assert.ok(DRAWER.includes(`styles.${cls}`), `drawer reuses .${cls}`);
    assert.match(CSS, new RegExp(`\\.${cls}\\b`, 'u'), `shared CSS keeps .${cls}`);
  }
});
