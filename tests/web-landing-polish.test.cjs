'use strict';

// Reopened 2026-11-20 (landing follows the new product): the public landing
// shows the product as it looks now (C1 console, A1 attendee phone), keeps the
// hero from jumping when its tab changes, and stays inside the design tokens.
// The landing is outside tests/web-design-tokens-guard.test.cjs on purpose; this
// file holds the same three rules (weights, radii, colours) for its own files.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = path.join(__dirname, '../apps/web/app');
const read = (file) => fs.readFileSync(path.join(app, file), 'utf8');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const LANDING_CSS = ['landing.module.css', 'landing-sections.module.css', 'product-preview.module.css', 'landing-play.module.css', 'landing-inquiry.module.css', 'landing-contact.module.css'];

test('the console preview draws the real menu and an overview built around one entry number', () => {
  const preview = read('ProductPreview.tsx');
  const { EVENT_MENU_GROUPS, CONSOLE_PAGES } = require('../apps/web/app/console/console-navigation.ts');
  // v1.2 (2026-12-17): the menu is the proposal's seven groups; the preview draws their names, and it reads them from the menu
  // definition (EVENT_MENU_GROUPS) instead of spelling them, so the landing cannot drift from the product. It is a rail of group
  // names, shorter than the console's 24 rows, and the landing visuals are locked.
  assert.match(preview, /import \{ CONSOLE_PAGES, EVENT_MENU_GROUPS \} from "\.\/console\/console-navigation";/u);
  assert.match(preview, /const RAIL: readonly string\[\] = EVENT_MENU_GROUPS\.map\(\(group\) => group\.label\);/u, 'the drawn menu is the real groups');
  assert.match(preview, /const DASHBOARD = EVENT_MENU_GROUPS\[0\]\.label;/u);
  assert.match(preview, /const DASHBOARD_TITLE = CONSOLE_PAGES\.overview\.title;/u, 'the drawn title is the dashboard page title');
  assert.match(preview, /const OPERATIONS_TITLE = CONSOLE_PAGES\.operations\.title;/u);
  assert.equal(EVENT_MENU_GROUPS[0].items[0], 'overview', 'the dashboard comes first and the preview lights it');
  assert.ok(CONSOLE_PAGES.overview.title && CONSOLE_PAGES.operations.title);
  // The menu names that were retired with the first redesign stay out of the drawing.
  assert.doesNotMatch(preview, /참여 콘텐츠(?! 보기)|지금 할 일|행사 일정/u, '참여 콘텐츠 보기 is the attendee ticket button, the menu name is 참여 이벤트');
  // 운영 현황 is one big entry number with a list beside it (DESIGN.md, 운영 현황).
  assert.match(preview, /누적 입장/u);
  assert.match(preview, /\{OPERATIONS_TITLE\} 열기/u, 'the open button names the 체크In/Out 펄스 row');
  assert.doesNotMatch(preview, /현장 모드/u, '현장 모드 is on no menu');
  assert.match(preview, /styles\.entry\b/u);
  // The staff phone is the dark scan screen, not a form.
  assert.match(preview, /styles\.viewfinder/u);
  for (const label of ['코드 입력', '명단 찾기', '최근 처리']) assert.ok(preview.includes(label), `${label} is on the staff bar`);
});

test('the hero is one still scene: the live count with the ticket laid over it, no tabs and nothing rotating', () => {
  // Reopened 2026-11-25 (owner chose 가안): replaces the three rotating tabs.
  const home = read('page.tsx');
  const css = strip(read('landing.module.css'));
  assert.match(home, /<ProductPreview variant="live" \/>/u);
  assert.match(home, /className=\{styles\.heroPhone\}><ProductPreview variant="ticket" \/>/u);
  assert.doesNotMatch(home, /role="tablist"|role="tab"|setInterval|HERO_TABS/u, 'no tabs and no auto-rotation');
  assert.match(css, /\.heroScene \{[^}]*\bheight:\s*560px/su, 'a fixed scene height so the page below never moves');
  assert.match(css, /\.heroPhone \{[^}]*overflow:\s*hidden/su);
  // The phone sits over the list rows, never over the entry card: the card stops short of it on a wide scene.
  assert.match(read('product-preview.module.css'), /@container \(min-width: 480px\) \{\s*\.liveCanvas \.entry,\s*\.liveCanvas \.recent \{ max-width: 300px; \}/u);
});

test('the hero closes on three reasons that read on their own, with the limits answered in the FAQ', () => {
  // Reopened 2026-11-25 (owner: 더 매력적인 어필): replaces the "미리 알려 드립니다" strip.
  const home = read('page.tsx');
  for (const text of ['앱 설치 없이', '링크 하나로 신청부터 티켓까지', 'QR 한 번에', '입장 확인과 기록이 끝납니다', '추첨까지 한곳에', '직접 눌러 보기', 'QR 입장, 실시간 현황, 추첨과 룰렛까지.']) assert.ok(home.includes(text), `${text} is in the hero`);
  // The limits did not disappear: the FAQ answers messaging setup and the missing customer portal.
  assert.match(home, /실제 발송은 발송 연결과 발신번호가 준비된 경우에만 시도/u);
  assert.match(home, /고객사 포털은 제공하지 않습니다/u);
  assert.doesNotMatch(home, /미리 알려 드립니다|합성 데이터|도입 전 확인|문자 발송 연결 확인|행사 종류·일정·규모를 적을 수 있게 준비합니다|화면 구성 살펴보기/u);
  // The result report is not sold as a differentiator anywhere on the landing (2026-11-25).
  for (const file of ['page.tsx', 'LandingCompare.tsx', 'LandingPlay.tsx', 'LandingPageDemo.tsx']) assert.doesNotMatch(read(file), /보고서/u, file);
});

test('the hands-on section runs the draw and the roulette in the browser and ends at check-in', () => {
  // Reopened 2026-11-25 (owner chose the 직접 눌러 보는 방식): replaces the three-moment journey tabs.
  const play = read('LandingPlay.tsx');
  assert.match(play, /무대 럭키드로우[\s\S]*휴대폰 룰렛[\s\S]*체크인/u, 'draw, roulette, check-in in that order');
  assert.match(play, /<ProductPreview variant="ticket" \/>[\s\S]*?<ProductPreview variant="staff" \/>/u);
  // The wheel stops with the picked prize under the pointer: six equal sectors of 60 degrees.
  assert.match(play, /const target = 360 - \(pick \* 60 \+ 30\);/u);
  assert.match(play, /const PRIZES = \[[^\]]*\] as const;/u);
});

test('landing styles use only the 400 / 600 / 800 weights, token radii and no hex colours', () => {
  for (const file of LANDING_CSS) {
    const css = strip(read(file));
    for (const [, value] of css.matchAll(/font-weight:\s*([^;}]+)/gu)) {
      assert.match(value.trim(), /^(400|600|800|var\(--fw-(regular|strong|heavy)\))$/u, `${file}: font-weight ${value.trim()}`);
    }
    for (const [, value] of css.matchAll(/border-radius:\s*([^;}]+)/gu)) {
      assert.doesNotMatch(value, /\d+(\.\d+)?px/u, `${file}: border-radius ${value.trim()} should be a --r-* or --radius-* token`);
    }
    assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/iu, `${file}: a hex colour`);
    assert.doesNotMatch(css, /font-size:\s*[^;}]*\d(\.\d+)?px/u, `${file}: a raw px font-size`);
  }
});

test('the landing states only numbers and features the product has', () => {
  const home = read('page.tsx');
  const compare = read('LandingCompare.tsx');
  assert.doesNotMatch(home, /평균 일주일|100명 이상|열 배|\d+% 단축/u, 'no invented figures');
  assert.doesNotMatch(compare, /실시간/u, 'the roster refreshes on its own schedule; do not call it real time');
  // The check-in block names the screens by their current menu names.
  for (const label of ['현장 관리', '개요']) assert.ok(read('LandingPlay.tsx').includes(label), `${label} in the check-in block`);
  assert.doesNotMatch(home, /스태프 체크인, 부스 인증|결과 분석, 보고서/u);
});

test('landing fragment links resolve to ids, and a linked FAQ item opens', () => {
  const home = read('page.tsx');
  const ids = new Set([...home.matchAll(/\bid="([^"]+)"/gu)].map((m) => m[1]));
  for (const file of ['LandingPlay.tsx']) for (const m of read(file).matchAll(/\bid="([^"]+)"/gu)) ids.add(m[1]);
  for (const [, fragment] of home.matchAll(/href="#([^"]+)"/gu)) assert.ok(ids.has(fragment), `#${fragment} has a target`);
  // A <details> reached by #fragment is scrolled to but not opened by the browser, so the page opens it.
  assert.match(home, /instanceof HTMLDetailsElement\) target\.open = true/u);
  assert.match(home, /addEventListener\("hashchange"/u);
  assert.match(home, /href="#faq-install" onClick=\{\(\) => openDetails\("faq-install"\)\}/u);
  assert.match(home, /<details className=\{styles\.faqItem\} id="faq-install">\s*<summary>/u, 'the FAQ item is native details/summary, keyboard operable');
});

test('the page demo radio groups follow the WAI-ARIA keyboard pattern', () => {
  const demo = read('LandingPageDemo.tsx');
  const groups = demo.match(/role="radiogroup"[^\n]*/gu) || [];
  assert.equal(groups.length, 3);
  for (const group of groups) assert.match(group, /onKeyDown=\{\(event\) => moveRadio\(event, /u, 'each group handles arrow keys');
  // Roving tabindex: only the checked radio is a tab stop.
  for (const [state, id] of [['layout', 'layout'], ['ground', 'ground'], ['colorId', 'colorId']]) {
    assert.match(demo, new RegExp(`aria-checked=\\{${state} === item\\.id\\}\\s*(?:aria-label=\\{item\\.label\\}\\s*)?tabIndex=\\{${id} === item\\.id \\? 0 : -1\\}`, 'u'), `${state} roving tabindex`);
  }
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End']) assert.ok(demo.includes(`"${key}"`), `${key} is handled`);
  assert.match(demo, /event\.preventDefault\(\);\s*select\(ids\[to\]\);\s*radios\[to\]\?\.focus\(\)/u, 'selection and focus move together');
});
