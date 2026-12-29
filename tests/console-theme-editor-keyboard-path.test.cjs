// 참가자 페이지 편집기 키보드 경로 (사용성 감사 후속):
// 편집 필드가 저장·게시 동작보다 앞에 몰려 있어 키보드로 초안 저장이
// 25 Tab 이상 걸렸다. 편집 폼 앞단의 보이는 이동 수단이 실제 저장
// 조작으로 포커스를 옮긴다. 기능 추가가 아니라 이동 수단만 늘리므로
// 서버 계약·커맨드·문구·정보량은 그대로다.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

const theme = read('apps/web/app/console/events/[id]/page/ThemeWorkspace.tsx');
const themeCss = read('apps/web/app/console/events/[id]/page/page.module.css');

function cssBlock(css, selector) {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `${selector} styles exist`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.ok(open >= 0 && close > open, `${selector} block closes`);
  return css.slice(open + 1, close);
}

// 2026-11-14 스튜디오 구성: 긴 폼 앞의 "저장 건너뛰기" 링크와 점프 탭을 없앴다.
// 설정은 짧은 목록(레이아웃·배경·행 5개)이고 행을 누르면 같은 자리에서 하위 패널이
// 열리므로, 저장 영역은 항상 그 아래 한 화면 안에 있다. 키보드 경로는 목록 → 행 →
// 하위 패널 → 크럼으로 돌아오기 → 저장 영역이다.
test('settings are a short list whose rows open sub-panels in place, never a long form', () => {
  const panelAt = theme.indexOf('<div className={studio.panel} id="theme-edit" tabIndex={-1}>');
  assert.ok(panelAt >= 0, 'the edit region keeps its anchor');
  assert.doesNotMatch(theme, /ConsoleSectionNav|data-skip-to="theme-save-draft"|jumpToSaveActions|IntersectionObserver/u, 'no jump nav or skip link');
  // 2026-12-29: 화면은 언제나 목록에서 시작한다. 주소(?view=)로 반쪽만 열던 때에는, 탭을 없앤 뒤 레이아웃·배경으로 가는 길이 없었다.
  assert.match(theme, /const \[panel, setPanel\] = useState<StudioPanel \| null>\(null\)/u, 'the page opens on the whole list');
  assert.doesNotMatch(theme, /useSearchParams|\bview === "/u, 'no part of the page hides behind an address that nothing links to');
  const listAt = theme.indexOf('{panel === null ? (');
  const list = theme.slice(listAt, theme.indexOf('aria-labelledby="theme-panel-title"', listAt));
  for (const part of ['<LayoutPicker', 'label="배경색"']) assert.ok(list.includes(part), `${part} sits in the list itself`);
  for (const row of ['"banner", "배너"', '"text", "제목과 문구"', '"blocks", "홈에 표시할 내용"', '"menus", "홈 메뉴"', '"exposure", "소개와 공개 범위"']) {
    assert.ok(list.includes(`studioRow(${row}`), `${row} is a settings row`);
  }
  assert.match(theme, /<button type="button" className=\{studio\.crumb\} onClick=\{\(\) => openPanel\(panelBack\)\}>/u, 'a crumb returns to where the panel was opened from');
  assert.match(theme, /document\.getElementById\(next \? "theme-panel-title" : "theme-list-title"\)\?\.focus\(\)/u, 'opening a panel or going back moves focus to the heading of what is now shown');
});

// Reopened 2026-12-01 (option A, 게시 상태는 한 곳): save and publish moved from the card under the
// settings into the page header. The region under the settings is now only a slim status landing
// target (the one live announcement, upload/stage help and the reviewed-publish dialog).
test('save and publish live in the header; the region under the settings is a slim status landing target', () => {
  const regionAt = theme.indexOf('<div id="theme-save" tabIndex={-1} className={styles.saveAnchor}>');
  assert.ok(regionAt > theme.indexOf('<div className={studio.panel}'), 'the status region lives in the settings column');
  assert.doesNotMatch(theme, /styles\.saveBar|ConsoleFormActions|저장된 초안<\/StatusPill>/u, 'no save card under the settings');
  const headerAt = theme.indexOf('headerActions={');
  const headerEnd = theme.indexOf('feedback={', headerAt);
  const header = theme.slice(headerAt, headerEnd);
  const saveAt = header.indexOf('id="theme-save-draft"');
  const reviewAt = header.indexOf('id="theme-publish-review"');
  const menuAt = header.indexOf('<RowMenu name="화면 꾸미기"');
  assert.ok(saveAt >= 0 && reviewAt > saveAt && menuAt > reviewAt, 'save, then publish, then ⋯');
  // 2026-12-01 review fix: unsaved changes lift 초안 저장 to secondary (never orange), clean it stays a quiet disabled ghost.
  assert.match(header, /id="theme-save-draft" variant=\{dirty \? "secondary" : "ghost"\} type="button" onClick=\{\(\) => void saveDraft\(\)\} disabled=\{!canSave\}/u, 'save is secondary with unsaved changes and a quiet ghost, disabled, when nothing changed');
  assert.match(header, /id="theme-publish-review" type="button" variant="primary"[^>]*disabled=\{!canPublish\}/u, 'publish review is the one orange action');
  assert.equal((header.match(/variant="primary"/gu) ?? []).length, 1);
  // 가끔 쓰는 것은 ⋯ 안에 있다(owner 2026-12-28).
  for (const label of ['행사 안내 링크와 QR', '게시된 디자인 불러오기', '기본 디자인으로 바꾸기', '저장 전 변경 취소']) assert.ok(header.includes(`label: "${label}"`), label);
  assert.match(themeCss, /\.saveAnchor:focus \{/u, 'the programmatic focus target shows its outline');
  assert.doesNotMatch(cssBlock(themeCss, '.saveAnchor'), /#[0-9a-fA-F]{3,8}/u, 'landing target styles use tokens only');
});

test('editor controls remain discoverable and publication uses the reviewed command', () => {
  // Each sub-panel keeps a named fieldset (sr-only legend) so a screen reader hears the group.
  for (const name of ['배너', '제목과 문구', '메뉴 표시와 순서', '소개와 공개 범위']) {
    assert.match(theme, new RegExp(`<legend className="sr-only">${name}</legend>`, 'u'), `${name} remains a fieldset legend`);
  }
  for (const copy of ['초안 저장', '변경 사항 검토', '게시하기']) {
    assert.ok(theme.includes(copy), `existing copy survives: ${copy}`);
  }
  // The only editor commands are draft save and guarded reviewed publication.
  const commands = [...theme.matchAll(/command: "(attendee\.[^"]+)"/gu)].map((match) => match[1]).sort();
  assert.deepEqual(commands, ['attendee.page.publish-reviewed', 'attendee.page.save']);
  // All reads go through the shared transport; the event read is the scoped
  // event bootstrap. The file upload builds its URL into a variable first
  // (consoleFetch(url, …)), so only the literal auth/scoped/command fetches
  // appear here.
  const fetches = [...theme.matchAll(/(?:consoleFetch|fetch)\(\s*[`"']([^`"']+)/gu)].map((match) => match[1]);
  assert.deepEqual(fetches, [
    '/api/auth/me',
    '/api/events/${encodeURIComponent(eventId)}/bootstrap',
    '/api/events/${encodeURIComponent(eventId)}/commands',
    '/api/events/${encodeURIComponent(eventId)}/commands',
  ]);
  assert.doesNotMatch(theme, /postCommand\(/u, 'no new command plumbing added');
  // A view-only account gets the same quiet line as on the other pages; the
  // generic denial stays for non-members.
  assert.match(theme, /이 계정은 볼 수만 있습니다\. 화면을 꾸미려면 담당 운영자에게 권한을 요청하세요/u);
  assert.match(theme, /이 행사의 참가자 화면을 관리할 권한이 없습니다/u);
});

test("the save control keeps the id the audits measure", () => {
  assert.match(theme, /id="theme-save-draft"/u);
  assert.match(theme, /tabIndex=\{-1\}/u);
});
