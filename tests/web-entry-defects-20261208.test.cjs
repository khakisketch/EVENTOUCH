'use strict';

// Entry, account, recovery and not-found screens (entry audit 2026-12-08, E-02, E-06..E-11, E-13, E-20, E-21, E-22, E-26).
// Source contracts: each assertion names the user-visible behavior the markup or rule must keep.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = path.join(__dirname, '../apps/web/app');
const read = (file) => fs.readFileSync(path.join(app, file), 'utf8');

test('E-02: whatever the create form renders before its columns spans the full row', () => {
  const css = read('console/console-home.module.css');
  assert.match(css, /\.createForm:has\(> \.createSummary\) > :not\(\.createMain, \.createSummary\) \{\s*grid-column: 1 \/ -1;/u);
});

test('E-06/07/26: the recovery email is the login screen\'s native labelled input, with no English required marker', () => {
  const form = read('recover/RecoverForm.tsx');
  assert.doesNotMatch(form, /labelMode="astryx"/u);
  assert.match(form, /<label htmlFor="recover-email">계정 이메일<\/label>/u);
  assert.match(form, /<ProductInput\s+id="recover-email"/u);
  assert.match(form, /id="recover-email"[\s\S]*?required/u, 'the browser still blocks an empty submit');
});

test('E-21: every way back to login on /recover is a ghost link', () => {
  const form = read('recover/RecoverForm.tsx');
  const backs = form.match(/<ProductLink [^>]*>로그인으로 돌아가기<\/ProductLink>/gu) ?? [];
  assert.equal(backs.length, 3);
  for (const link of backs) assert.match(link, /variant="ghost"/u);
});

test('E-08: unknown addresses use the account sheet; the way back is the role-aware "/", attendees get no product link', () => {
  const root = read('not-found.tsx');
  assert.match(root, /페이지를 찾을 수 없습니다/u);
  assert.match(root, /<ProductLink variant="primary" href="\/">처음으로<\/ProductLink>/u);
  assert.doesNotMatch(root, /cookies|행사 목록으로/u, 'a session cookie alone does not decide the wording');
  assert.match(root, /페이지를 찾을 수 없습니다 · EVENTOUCH/u);
  const event = read('event/[slug]/not-found.tsx');
  assert.match(event, /<NotFoundSheet/u);
  assert.doesNotMatch(event, /home=/u, 'an attendee is not sent to the product landing page');
  assert.doesNotMatch(event, /ProductLink/u);
  const sheet = read('ui/NotFoundSheet.tsx');
  assert.match(sheet, /styles\.entry/u, 'the shared account frame');
  assert.match(read('ui/not-found-sheet.module.css'), /min-height: 56px/u);
});

test('E-09: the login notice after a 401 claims only that login is needed, never an expiry it cannot know', () => {
  const form = read('login/LoginForm.tsx');
  assert.match(form, /로그인이 필요합니다\. \{safeRequested \? "로그인하면 이 화면으로 돌아옵니다\." : "로그인하세요\."\}/u);
  assert.doesNotMatch(form, /로그인이 만료되었습니다/u);
  assert.doesNotMatch(read('login/page.tsx'), /cookies|etko_session/u, 'the auth contract and cookies are untouched');
  // The return-to-this-screen contract is untouched.
  assert.match(form, /returnNotice\(safeRequested\)/u);
});

test('E-13: session-check notices are form rows between the fields and the docked submit, so neither moves', () => {
  const form = read('login/LoginForm.tsx');
  const formStart = form.indexOf('<ValidatedForm className="auth-form"');
  const passwordField = form.indexOf('id="login-password-error"');
  const submit = form.indexOf('<ProductButton variant="primary" type="submit"');
  const formEnd = form.indexOf('</ValidatedForm>');
  assert.ok(formStart < passwordField && submit < formEnd);
  for (const text of ['로그인 상태를 확인하고 있습니다', '운영자 계정 설정을 확인하고 있습니다', 'auth-session-stale', '세션 다시 확인']) {
    const at = form.indexOf(text);
    assert.ok(at > passwordField && at < submit, `${text} sits after the fields and before the submit`);
  }
  assert.match(form, /role="status">로그인 상태를 확인하고 있습니다/u, 'the announcement stays a status region');
  assert.match(form, /setSessionCheck\(\(value\) => value \+ 1\)/u, 'the recheck stays');
  assert.doesNotMatch(form, /waitedLong/u);
  assert.match(read('login/login-entry.module.css'), /\.auth-form\) :global\(button\[type="submit"\]\),[\s\S]*?margin-top: auto;/u, 'the submit stays docked by auto margin');
});

test('E-10: account screens always offer the way back, and staff are sent to their hub', () => {
  for (const file of ['account/password/page.tsx', 'account/email/page.tsx']) {
    const page = read(file);
    assert.match(page, /<Link className="wordmark" href="\/console">/u, `${file} logo links to the console`);
    assert.match(page, /<AccountBackLink \/>/u, `${file} back link`);
  }
  const back = read('account/AccountBackLink.tsx');
  assert.match(back, /variant="ghost"/u);
  assert.match(back, /role === "STAFF"/u);
  assert.match(back, /\/staff/u);
  assert.match(back, /← 콘솔로 돌아가기/u);
  assert.match(read('auth-entry.module.css'), /\.auth-card\) > \.back \{/u);
});

test('invitation links are bearer addresses: never indexed, never followed, never sent as a Referer', () => {
  const layout = read('invite/[token]/layout.tsx');
  assert.match(layout, /robots: \{ index: false, follow: false \}/u);
  assert.match(layout, /referrer: "no-referrer"/u);
});

test('E-11: a cut-short or unknown invitation link gets an explanation inside the invitation frame and keeps its 404', () => {
  const page = read('invite/[token]/page.tsx');
  assert.equal((page.match(/notFound\(\)/gu) ?? []).length, 3, 'the page still raises not-found for the three unreadable cases');
  assert.doesNotMatch(page, /InviteMissing/u);
  assert.match(read('invite/[token]/not-found.tsx'), /<InviteMissing \/>/u);
  const frame = read('invite/[token]/InviteFrame.tsx');
  assert.match(frame, /초대 링크를 확인할 수 없습니다/u);
  assert.match(frame, /메일의 링크를 끝까지 다시 열거나 운영자에게 새 초대를 요청하세요/u);
  // Expired (410) and handled (409) keep their own wording.
  assert.match(page, /초대 링크가 만료되었습니다/u);
  assert.match(page, /이미 처리된 초대입니다/u);
});

test('E-20: entry screens carry their own document title', () => {
  const titles = {
    'login/page.tsx': '로그인 · EVENTOUCH',
    'recover/page.tsx': '비밀번호 재설정 · EVENTOUCH',
    'invite/[token]/layout.tsx': '팀 초대 수락 · EVENTOUCH',
    'account/password/page.tsx': '비밀번호 변경 · EVENTOUCH',
    'account/email/page.tsx': '내 계정 이메일 인증 · EVENTOUCH',
    'screen/[slug]/page.tsx': '대형 화면 · EVENTOUCH',
  };
  for (const [file, title] of Object.entries(titles)) assert.ok(read(file).includes(`title: "${title}"`), file);
  assert.match(read('event/[slug]/event-metadata.ts'), /response\.status === 404\) return \{ title: `행사를 찾을 수 없습니다 · \$\{SITE_NAME\}` \}/u);
});

test('E-22: a short phone screen leaves room under the hero scene for the fixed inquiry bar', () => {
  const css = read('landing.module.css');
  assert.match(css, /@media \(max-height: 700px\) \{\s*\.heroScene \{ margin-bottom: calc\(52px \+ var\(--s3\) \+ env\(safe-area-inset-bottom\)\); \}/u);
});
