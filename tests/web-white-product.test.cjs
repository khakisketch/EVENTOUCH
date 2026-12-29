'use strict';

// Current visual-token smoke checks, not a mandate for every future screen.
// Permission/receipt tests remain independent from presentation choices.
const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '../apps/web/app', file), 'utf8');

test('current design tokens preserve the product white/orange reference', () => {
  const css = read('tokens.css');
  for (const token of ['--paper: #FFFFFF;', '--ground: #FFFFFF;', '--workspace-ground: #FFFFFF;', '--nav: #FAFBFC;', '--brand: #EA552E;', '--brand-hover: #C7441C;', '--on-brand: #19191C;', '--brand-text: #8E351F;', '--ink: #1E2026;', '--muted: #61656C;', '--line: #E5E5E7;', '--focus: #2453A6;', '--radius-medium: 12px;', '--radius-large: 16px;', '--radius-card: 18px;', '--h1: 28px;', '--body-work: 15px;']) {
    assert.ok(css.includes(token), token);
  }
  assert.match(css, /--display-font: var\(--body-font\);/u);
  assert.match(css, /--body-font: 'Pretendard Variable'/u);
});

// Reopened 2026-11-24 (owner: 시안 A): the preview is now a side/bottom-sheet pane with a phone
// frame (aside.previewPane) and substituted example values are marked by previewMessageParts,
// which splits the body into React text nodes plus <mark> elements (escaped by React).
test('message preview is escaped and clearly identifies synthetic substitutions', () => {
  const source = readMessageWorkspaceSource();
  // V3.3: the preview is one function rendering the same aside for steps 2 and 3, one recipient at a time.
  // 2026-12-23: the bubble is built just above the aside (an alimtalk wraps it in the Kakao card), so the region starts there.
  const start = source.indexOf('function renderPreview(');
  const end = source.indexOf('</aside>', start);
  assert.ok(start >= 0 && end > start, 'the actual preview region must exist');
  const preview = source.slice(start, end + '</aside>'.length);
  assert.match(preview, /aria-labelledby="message-preview-heading"/u);
  assert.match(preview, /id="message-preview-heading"/u);
  assert.match(preview, /id="message-draft-preview"/u);
  assert.match(preview, /previewMessageParts\(draft\.body, state\.eventName, kakao \? alimtalkDate\(state\.eventDate\) : state\.eventDate, person\?\.name, draft\.variables\)/u);
  assert.doesNotMatch(preview, /아직 저장·발송하지 않았습니다/u, 'a committed response may be lost; the preview cannot assert non-delivery');
  assert.doesNotMatch(preview, /dangerouslySetInnerHTML|replaceAll|ticket\}|ticket\.|fetch\(|postCommand|executeCampaignCreate/u);
  // Substituted values are visibly marked and the helper builds React nodes only.
  const helperStart = source.indexOf('function previewMessageParts(');
  const helper = source.slice(helperStart, source.indexOf('\n}\n', helperStart) + 3);
  assert.match(helper, /<mark key=\{index\} className=\{look\.bubbleVar\}>/u, 'substituted values are marked');
  assert.doesNotMatch(helper, /dangerouslySetInnerHTML|innerHTML|fetch\(|postCommand/u);
  // 2026-12-23 (owner 시안): the phone shows the text as the attendee reads it; the mark stays in the markup without a colour.
  assert.match(read('console/events/[id]/messages/MessageScreens.module.css'), /\.bubbleVar \{[^}]*background: transparent/u);
  // The preview never reveals the real ticket link or a real lucky number: placeholders only.
  assert.match(helper, /티켓링크: "\[개별 티켓 링크\]"/u);
  assert.match(helper, /럭키번호: "\[배정된 번호\]"/u);
});

test('invitation states use the same open auth frame without heading eyebrows', () => {
  // 2026-12-08: the frame lives in InviteFrame.tsx so the not-found boundary shares it with the page.
  const page = read('invite/[token]/page.tsx') + read('invite/[token]/InviteFrame.tsx');
  const accept = read('invite/[token]/InviteAccept.tsx');
  assert.match(page, /auth-page invite-page/u);
  assert.match(page, /className="auth-brand"/u);
  assert.match(accept, /auth-card invite-card/u);
  assert.doesNotMatch(page + accept, /className="eyebrow"/u);
  assert.match(read('globals.css'), /\.invite-page \.invite-card\s*\{[^}]*padding:\s*0;[^}]*border:\s*0;/su);
});

test('theme verification owns SSR and never targets a running external web server', () => {
  const source = fs.readFileSync(path.join(__dirname, '../scripts/web-theme-audit.cjs'), 'utf8');
  assert.match(source, /startOwnedNext\(\{ apiBase: harness\.baseUrl \}\)/u);
  assert.match(source, /webBase: owned\.baseUrl/u);
  assert.doesNotMatch(source, /process\.env\.WEB_BASE|127\.0\.0\.1:8777/u);
  assert.match(source, /owned\.close\(\)/u);
  assert.match(source, /if \(name === 'attendee.page.publish-reviewed'\)/u);
  assert.match(source, /getByRole\('button', \{ name: '게시하기', exact: true \}\)\.click\(\)/u);
  assert.match(source, /opening review never publishes/u);
});

test('console fixtures cross browser filesystems as bytes and keep real QR decoding', () => {
  const audit = fs.readFileSync(path.join(__dirname, '../scripts/web-console-audit.cjs'), 'utf8');
  assert.match(audit, /name: 'ops-map-fixture\.png', mimeType: 'image\/png', buffer:/u);
  assert.match(audit, /EVENTOUCH_CAMERA_MEDIA_ROOT/u);
  assert.match(audit, /--use-file-for-fake-video-capture=\$\{cameraVideo\}/u);
  assert.match(audit, /fs\.unlinkSync\(cameraVideo\)/u);
  const boundaries = fs.readFileSync(path.join(__dirname, '../scripts/web-console-boundaries.cjs'), 'utf8');
  // Content rows title themselves with h3 since the confirmed programs ledger (2026-11-14).
  assert.match(boundaries, /const headingSelector = 'h3\[id\^="module-title-"\]'/u);
  assert.match(boundaries, /const fill = 12/u);
  assert.match(boundaries, /headings\[24\]/u);
});

test('message preview does not replace recipient review or explicit command confirmation', () => {
  const source = readMessageWorkspaceSource();
  assert.match(source, /id="campaign-recipients"/u);
  assert.match(source, /id="campaign-submit"/u);
  // V3.3: the review is step 3; its confirm checkbox and final button replace the in-place ConsoleConfirm and still end in the one executor.
  assert.match(source, /confirmLines\(reviewView\.summary\)/u);
  assert.match(source, /onClick=\{confirmSend\}/u);
  assert.match(source, /void executeCampaignCreate\(pending\)/u);
});

test('published attendee appearance remains event-local, including non-white choices', () => {
  const home = read('event/[slug]/home/home.module.css');
  // Reopened 2026-11-20: the ground is the attendee surface's --ev-ground; the chosen color still rides --home-background-color.
  assert.match(home, /background: var\(--ev-ground, var\(--home-background-color\)\)/u);
  // 2026-12-30: one ground for the whole screen. The panel used to paint white under a grey top bar and to stand taller than the phone.
  assert.doesNotMatch(home.match(/\.tabPanel \{[^}]*\}/u)[0], /background|min-height/u);
  assert.match(home, /var\(--home-viewport-height\)/u);
  assert.doesNotMatch(read('globals.css'), /--home-background-color:/u);
  assert.match(read('tokens.css'), /--ref-navy: #2E3D5B;/u);
});

test('the full-product renderer owns isolated fixtures and checks actual loaded routes', () => {
  const audit = fs.readFileSync(path.join(__dirname, '../scripts/web-white-product-audit.cjs'), 'utf8');
  assert.match(audit, /startAuditFixture\(\)/u);
  assert.match(audit, /\[1440, 1280, 390, 320\]/u);
  assert.match(audit, /waitFor\(\{ state: 'visible' \}\)/u);
  assert.match(audit, /violations\.length === 0/u);
  assert.match(audit, /all collected checks must pass/u);
  assert.match(audit, /published customer style survives the white shell/u);
  assert.doesNotMatch(audit, /process\.env\.WEB_BASE|127\.0\.0\.1:8891/u);
});

for (const [name, route] of [
  ['application-fields', '/console/events/:id/form'],
  ['registration', '/console/events/:id/participants/registration'],
  ['account-email', '/account/email'],
  ['account-password', '/account/password'],
  ['recover', '/recover'],
  ['help', '/help'],
  ['terms', '/terms'],
  ['privacy', '/privacy'],
]) {
  test(`the review captures the standalone ${name} screen`, () => {
    const audit = fs.readFileSync(path.join(__dirname, '../scripts/web-white-product-audit.cjs'), 'utf8');
    assert.ok(audit.includes(`['${name}', '${route}',`), `${route} must be an actual captured destination, not implied by its parent`);
  });
}

test('every non-redirect application page has an actual capture destination', () => {
  const ts = require('../apps/web/node_modules/typescript');
  const source = fs.readFileSync(path.join(__dirname, '../scripts/web-white-product-audit.cjs'), 'utf8');
  const file = ts.createSourceFile('audit.cjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const normalized = value => value.split('?')[0].replace(/\[[^\]]+\]|:[a-zA-Z]\w*/g, ':parameter');
  const destinations = new Set();
  const visit = node => {
    if (ts.isArrayLiteralExpression(node) && node.elements.length >= 3 && ts.isStringLiteral(node.elements[0])) {
      const route = node.elements[1];
      const value = ts.isStringLiteral(route) || ts.isNoSubstitutionTemplateLiteral(route) ? route.text
        : ts.isTemplateExpression(route) ? route.head.text + route.templateSpans.map(span => ':parameter' + span.literal.text).join('') : '';
      if (value.startsWith('/')) destinations.add(normalized(value));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  const pages = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const filename = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(filename);
      else if (entry.name === 'page.tsx') pages.push(filename);
    }
  };
  const app = path.join(__dirname, '../apps/web/app');
  walk(app);
  const routes = pages.map(filename => normalized('/' + path.relative(app, path.dirname(filename)).split(path.sep).join('/')));
  // /console/events/:id/settings/fields only redirects (query and hash kept) to /form since V3.3 (2026-12-02).
  // /console/events/:id/run only redirects (?item= kept) to /live-board since 2026-12-22 (라이브 진행 → 라이브 이벤트 현황).
  const missing = covered => routes.filter(route => route !== '/staff/login' && route !== '/console/events/:parameter/settings/fields' && route !== '/console/events/:parameter/programs/new' && route !== '/console/events/:parameter/run' && !covered.has(route));
  assert.deepEqual(missing(destinations), [], 'a parent screen is not coverage for a standalone page');
  const withoutRecovery = new Set(destinations); withoutRecovery.delete('/recover');
  assert.ok(missing(withoutRecovery).includes('/recover'), 'the coverage gate detects a missing real destination');
  // Reopened 2026-11-24: a bare /staff/login bookmark now keeps the staff wording (next=/staff).
  assert.match(read('staff/login/page.tsx'), /redirect\(`\/login\?next=\$\{encodeURIComponent\(safe \?\? "\/staff"\)\}`\)/);
});

test('overview role check follows the live primary contract instead of an always-orange approval', () => {
  const audit = fs.readFileSync(path.join(__dirname, '../scripts/web-white-product-audit.cjs'), 'utf8');
  assert.doesNotMatch(audit, /\[data-task="approval"\] a/);
  assert.match(audit, /overviewStage === 'LIVE'/u);
  assert.match(audit, /live task queue stays ghost/u);
  assert.match(audit, /first task owns the single primary/u);
  assert.match(audit, /archived overview keeps no primary/u);
});

test('draws and rewards markers wait on the actual named regions', () => {
  const audit = fs.readFileSync(path.join(__dirname, '../scripts/web-white-product-audit.cjs'), 'utf8');
  assert.ok(audit.includes(`['draws', '/console/events/:id/draws', 'section[aria-label="무대"]']`), 'stage ids are dynamic per kind');
  assert.ok(audit.includes(`['rewards', '/console/events/:id/rewards', { role: 'link', name: '참가자 명단' }]`), 'empty rewards have no list region, so wait for the loaded page action');
  assert.doesNotMatch(audit, /#draws-programs|#rewards-list/);
  // 2026-12-22: a screen with one stage item has no picker heading, so the audit waits on the stage card and the pressed item.
  assert.ok(audit.includes("page.locator('section[aria-label=\"무대\"]').waitFor({ state: 'visible' })"));
  assert.ok(audit.includes("page.getByRole('button', { pressed: true }).first().waitFor({ state: 'visible' })"));
  assert.match(audit, /무대에서 뽑을 경품 추첨이 아직 없어요/u); // 2026-12-22: the note's button opens the create dialog in place
});

test('white product readiness follows loaded content, design, settings and reports rather than closed editors', () => {
  const audit = fs.readFileSync(path.join(__dirname, '../scripts/web-white-product-audit.cjs'), 'utf8');
  for (const marker of ['#content-panel', '#theme-save-draft', '#settings-basics']) assert.ok(audit.includes(marker), marker);
  assert.ok(audit.includes('[data-workspace-section="reports-list"]')); // 2026-12-25: the lone 「보고서」 tab is not drawn
  assert.doesNotMatch(audit, /#content-notices|#home-intro|#set-name|#reports-list/);
});

test('account-form captures explicitly use mock-only mail and never request delivery', () => {
  const audit = fs.readFileSync(path.join(__dirname, '../scripts/web-white-product-audit.cjs'), 'utf8');
  assert.match(audit, /process\.env\.EVENTOUCH_MAIL_MOCK = '1'/);
  assert.match(audit, /process\.env\.EVENTOUCH_PUBLIC_URL = 'http:\/\/127\.0\.0\.1:1'/);
  assert.match(audit, /mockOutbox\.length === initialMailCount/);
  assert.ok(audit.includes("account.getByRole('alert')"), 'framework route announcements are outside account-form error checks');
});

test('attendee icon geometry measures visible text instead of an obsolete CSS class', () => {
  const audit = fs.readFileSync(path.join(__dirname, '../scripts/web-white-product-audit.cjs'), 'utf8');
  assert.doesNotMatch(audit, /querySelector\('\[class\*="menuLabel"\]'\)/);
  assert.match(audit, /labelRight: label\?\.right/);
  assert.match(audit, /item\.labelRight <= item\.buttonRight \+ 1/);
  assert.match(audit, /item\.iconBottom <= item\.labelTop \+ 1/);
});

test('workbench and event-home backgrounds cannot accidentally inherit stage black', () => {
  for (const file of ['console/events/[id]/participants/participants.module.css', 'console/events/[id]/messages/MessageScreens.module.css', 'console/events/[id]/home/home.module.css']) {
    assert.doesNotMatch(read(file), /background:\s*var\(--stage(?:-2)?\)/u, file);
  }
});
