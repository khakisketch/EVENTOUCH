'use strict';

// 콘솔이 화면에 적는 말: 메뉴와 화면 이름은 하나씩만 쓰고, 없어진 이름은 다시 나오지 않는다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const app = (rel) => fs.readFileSync(path.join(root, 'apps/web/app', rel), 'utf8');
const nav = require('../apps/web/app/console/console-navigation.ts');
const EVENT = 'console/events/[id]/';
const { createRequire } = require('node:module');
const ts = createRequire(path.join(root, 'apps/web/package.json'))('typescript');

/** 화면에 나올 수 있는 글자: 따옴표 안의 글자와 태그 사이의 글자. 주석은 빠진다. */
function shownWords(rel) {
  const source = app(rel);
  const tree = ts.createSourceFile(rel, source, ts.ScriptTarget.Latest, true, rel.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const words = [];
  (function walk(node) {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (/[가-힣]/u.test(node.text)) words.push({ text: node.text.replace(/\s+/gu, ' ').trim(), line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1 });
    }
    ts.forEachChild(node, walk);
  })(tree);
  return words;
}
const filesIn = (dir) => fs.readdirSync(path.join(root, 'apps/web/app', dir), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesIn(`${dir}/${entry.name}`) : /\.tsx?$/u.test(entry.name) ? [`${dir}/${entry.name}`] : []));
// 지금 메뉴에서 갈 수 있는 화면들. 옛 이벤트 화면(draws, live, programs, scenes)은 주소로만 열려 빠진다.
const NEW_SCREENS = ['analysis', 'booths', 'close', 'form', 'home', 'live-board', 'messages', 'notices', 'operations', 'participants', 'photos', 'posts', 'reports', 'rewards', 'settings', 'to-screen'].flatMap((dir) => filesIn(EVENT + dir));

test('없어진 화면과 이름은 콘솔 어디에도 다시 나오지 않는다', () => {
  const gone = ['현장 관리', '운영 현황', '참여 프로그램', '네임택', '라이브 이벤트 현황', '부스·스탬프', '사용할 기능', '대형 화면 보기', '참가자 페이지 보기', '참가자 화면 보기', '게시 검토', '스탭 배정'];
  const found = [...NEW_SCREENS, 'console/ConsoleShell.tsx', 'console/ConsoleHome.tsx', 'console/CreateEventDialog.tsx', 'console/team/TeamWorkspace.tsx']
    .flatMap((file) => shownWords(file).flatMap(({ text, line }) => gone.filter((word) => text.includes(word)).map((word) => `${file}:${line} 「${word}」 ${text.slice(0, 60)}`)));
  assert.deepEqual(found, []);
});

// 「경품 지급 데스크」는 참가자 휴대폰에 나오는 말이라 스태프도 같은 말로 안내한다.
test('운영자가 읽는 말은 「출입구」다: 「데스크」는 참가자가 읽는 말과 승인받은 알림톡 문구에만 남는다', () => {
  const allowed = [`${EVENT}messages/shared/message-model.ts`, `${EVENT}reports/`];
  const found = [...NEW_SCREENS, ...filesIn('staff')].filter((file) => !allowed.some((prefix) => file.startsWith(prefix)))
    .flatMap((file) => shownWords(file).filter(({ text }) => text.replaceAll('경품 지급 데스크', '').includes('데스크')).map(({ text, line }) => `${file}:${line} ${text.slice(0, 60)}`));
  assert.deepEqual(found, []);
});

test('C-12: the roster prints a 명찰, and 네임택 still finds the roster in the menu search', () => {
  assert.match(app(EVENT + 'participants/ParticipantList.tsx'), />명찰 인쇄<\/ProductButton>/u);
  const nameTag = app('ui/NameTagPrint.tsx');
  assert.doesNotMatch(nameTag, /네임택/u);
  assert.match(nameTag, /명찰 미리보기/u);
  assert.ok(nav.matchesEventMenu('participants', '네임택'));
  assert.ok(nav.matchesEventMenu('participants', '명찰'));
});

test('볼 수만 있는 계정은 행사 설정 맨 위에서 까닭을 읽는다', () => {
  assert.match(app(EVENT + 'settings/SettingsWorkspace.tsx'), /<PageNotices [^\n]*locked=\{[^\n]*"고치려면"\}/u);
});

test('C-03/E-12/E-23: the help page names the real menu and its footer links reach 44px; a signed-in operator gets 콘솔로', () => {
  const help = app('help/page.tsx');
  assert.doesNotMatch(help, /현장 관리|안내 내용|화면 디자인/u);
  for (const group of nav.EVENT_MENU_GROUPS) assert.ok(help.includes(group.label), `도움말이 「${group.label}」을 말한다`);
  const css = app('ui/document-page.module.css');
  assert.match(css, /\.foot a \{\s*display: inline-flex;\s*min-height: var\(--control-min-size\);\s*align-items: center;/u);
  const document = app('ui/DocumentPage.tsx');
  assert.match(document, /<DocumentHomeLink \/>/u);
  const home = app('ui/DocumentHomeLink.tsx');
  assert.match(home, /\{ href: "\/", label: "EVENTOUCH 소개로" \}/u, 'visitors keep the landing link, also while the session read is pending or fails');
  assert.match(home, /role === "STAFF" \? \{ href: "\/staff", label: "현장 화면으로" \} : \{ href: "\/console", label: "콘솔로" \}/u);
});
