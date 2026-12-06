'use strict';

// Locks the approved application-form editor (DESIGN.md "신청 항목 편집 확정
// 구성", mockup fields-options.html, option A): a flat ledger of fields beside
// a redraw of what the attendee will see; editing and excluding live in one
// panel under the list; the write contracts do not change.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '../apps/web/app/console/events/[id]/settings/fields');
const work = fs.readFileSync(path.join(dir, 'FieldsWorkspace.tsx'), 'utf8');
const preview = fs.readFileSync(path.join(dir, 'FieldsPhonePreview.tsx'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'fields.module.css'), 'utf8');

test('a row is one tap target with two quiet move icons, not four buttons', () => {
  // Reopened 2026-11-20 (shared gaps): the name button is the shared ListRowOpen of a `cover` ListRow, not a local .rowOpen.
  assert.match(work, /<ListRowOpen aria-label=\{`\$\{field\.label\} 수정`\}/u, 'the row opens its own editor');
  assert.match(work, /<ListRow as="li" cover /u, 'the title button covers the row');
  assert.match(work, /aria-label=\{`\$\{field\.label\} 위로 이동`\}/u);
  assert.match(work, /aria-label=\{`\$\{field\.label\} 아래로 이동`\}/u);
  assert.doesNotMatch(work, /aria-label=\{`\$\{field\.label\} 제외`\}/u, 'exclusion no longer repeats on every row');
  assert.match(work, /이 항목 제외/u, 'exclusion lives in the editor');
  assert.match(work, /!\["name", "phone"\]\.includes\(draft\.id\) \? <ProductButton type="button" variant="destructive"/u, 'name and phone cannot be excluded');
});

test('one orange at a time: publish when something is unpublished, else add while idle, save while editing', () => {
  // Reopened 2026-11-29 (UX 개선 12호): 양식 게시 is the main action while there is an unpublished change; adding steps back to ghost.
  assert.match(work, /variant=\{showPublish \? "ghost" : "primary"\} icon=\{<PlusIcon \/>\} disabled=\{!writable \|\| writeLocked \|\| Boolean\(draft\)\}/u, 'add is blocked while a draft is open');
  assert.match(work, /type="submit" variant="primary"/u);
  assert.match(css, /\.phoneCta\s*\{[^}]*var\(--line\)/su, 'the preview button is not a second orange');
});

test('published and draft previews stay separate and use the attendee field controls', () => {
  assert.match(work, /<FieldsPhonePreview eventName=\{state\.name\}/u);
  assert.match(work, /const publishedFields = parsePublishedRegisterFields\(workspace\.publishedFields, "workspace"\)/u, 'the live form uses the attendee parser for the published projection');
  assert.match(work, /publishedFields=\{state\.publishedFields\} draftFields=\{draftPreviewFields\}/u, 'changing a draft cannot mutate the published preview input');
  assert.match(work, /draft\.existing\s*\?\s*state\.fields\.map/u, 'an edited field shows as typed');
  assert.match(work, /\[\.\.\.state\.fields, edited\]/u, 'a new field shows at the end');
  assert.match(work, /id: "company", label: "소속", type: "text", required: false/u, 'the canonical company field can be restored after exclusion');
  assert.match(preview, /aria-hidden="true" inert/u, 'it is not a second form');
  assert.match(preview, /ProductInput/u);
  assert.match(preview, /ProductSelect/u);
  assert.match(preview, /disabled required=\{field\.required\}/u, 'preview controls preserve required state while remaining inert');
});

test('the draft state is one pill and the exclusion confirm sits by its editor', () => {
  // W11: the pill text and tone come from the one shared verdict (form-publish-label.ts), which says 「게시 안 된 변경 있음」.
  assert.match(work, /const pill = formSyncPill\(sync, consentDirty\);/u);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'apps/web/lib/form-publish-label.ts'), 'utf8'), /게시 안 된 변경 있음/u);
  const editor = work.indexOf('<ValidatedForm className={styles.editor}');
  const confirm = work.indexOf('{deleteId ? <ConsoleConfirm');
  const previewAt = work.indexOf('<FieldsPhonePreview');
  assert.ok(editor > 0 && confirm > editor && confirm < previewAt, 'the confirm follows the editor and precedes the preview');
});

test('write, recovery and conflict contracts are unchanged', () => {
  for (const text of ['field.save', 'field.move', 'field.delete', 'expectedFormVersion', 'protectExistingAnswers: true', '신청 항목 처리 확인 필요', '서버 처리 확인', '같은 요청 다시 시도', '확인 전 그만두기', '신청 항목이 변경됐습니다']) {
    assert.ok(work.includes(text), `${text} stays`);
  }
  assert.match(work, /attempt\.command === "field\.save" \|\| attempt\.command === "field\.delete"/u, 'a finished exclusion closes its editor');
});

// Reopened 2026-11-20 (owner: previews should be device simulators that follow the real form)
test('Reopened 2026-11-20: the preview is the real registration sheet inside a phone simulator', () => {
  assert.match(preview, /<DeviceFrame variant="phone"/u);
  assert.match(preview, /<header className=\{registerStyles\.compactHeading\}><p>\{eventName\}<\/p><h2>참가 신청<\/h2>/u);
  assert.doesNotMatch(preview, /<EventBanner|attendeeGroundStyle\(/u);
  for (const title of ['참가자 정보', '연락처 인증', '정보 수집 동의']) assert.match(preview, new RegExp(title, 'u'));
  assert.match(work, /sheet=\{state\.sheet\}/u);
});

// Reopened 2026-11-20 (디자인 시스템 적용): rows are ListRow, required/optional and the draft state are StatusPill.
test('Reopened 2026-11-20: ledger rows use ListRow and states use StatusPill', () => {
  assert.match(work, /<ListRow as="li"/u);
  assert.match(work, /<StatusPill tone=\{field\.required \? "ink" : "neutral"\} size="sm">/u);
  assert.match(work, /<StatusPill tone=\{pill\.tone\} dot>\{pill\.text\}<\/StatusPill>/u);
  assert.match(work, /titleAddon=\{<span role="status"><StatusPill/u, 'the draft state chip sits beside the title');
  assert.match(work, /<h2 className=\{styles\.editorTitle\} id="application-fields-heading">신청 양식<\/h2>/u);
  assert.doesNotMatch(work, /저장된 수정|이름과 연락처는 필수입니다|항목 변경은 초안에 저장됩니다/u);
  assert.match(work, /기존 답변은 바로 삭제되지 않으며 게시 후 신청 화면과 내보내기에서 빠질 수 있습니다/u, 'the answer-retention note moved into the exclude confirmation and must stay there');
  assert.doesNotMatch(preview, /phoneStatus|previewNote|현재 공개된 항목과 순서/u);
  assert.doesNotMatch(css, /\.reqOn|\.statePending|\.statePublished/u);
  assert.doesNotMatch(css, /font-weight:\s*(650|700|750)/u);
});

// W1 (2026-12-02, V3.3 최종 검수): the 신청 양식 preview head carries 「크게 보기」 like the other two tabs and opens the
// large view in a dialog that sits outside the sticky rail (a sticky rail is a stacking context that would keep the scrim
// under the list rows' raised pills).
test('W1: the preview head offers 크게 보기 and the large view is a stage dialog outside the sticky rail', () => {
  assert.match(preview, /<PreviewHead title="참가자 신청 화면"[^>]*onExpand=\{\(\) => setStageOpen\(true\)\}/u);
  assert.match(preview, /<ConsoleDialog titleId="fields-stage-title"[^>]*presentation="stage"/u);
  assert.ok(preview.indexOf('<ConsoleDialog') > preview.indexOf('</div>\n      {stageOpen'), 'the dialog is a sibling of the rail, not a child');
  assert.match(preview, /idPrefix = stage \? "stage-" : ""/u, 'the large copy never repeats a field id');
});
