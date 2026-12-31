'use strict';

// 행사 메뉴의 정본 점검 (owner 2026-12-28, 시안 1-메뉴): 큰 주제 여덟 개와 그 안의 화면 이름·순서·주소.
// 메뉴 이름을 글자 그대로 적는 시험은 이것 하나다. 다른 시험과 화면 점검은 console-navigation.ts에서 이름과 주소를 읽는다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const consoleDir = path.resolve(__dirname, '../apps/web/app/console');
const read = (rel) => fs.readFileSync(path.join(consoleDir, rel), 'utf8');
const nav = require('../apps/web/app/console/console-navigation.ts');
const shell = read('ConsoleShell.tsx');

const MENU = [
  ['행사 홈', [['행사 홈', '']]],
  ['참가자 등록', [['양식 설정', '/form'], ['참가자 명단', '/participants'], ['현장 등록', '/participants/register']]],
  ['문자·알림톡', [['보낸 내역', '/messages'], ['템플릿 설정', '/messages/templates']]],
  ['입장·퇴장', [['입장·퇴장', '/operations']]],
  ['이벤트', [['이벤트 진행', '/live-board'], ['사진·게시글', '/programs/photo'], ['경품 지급', '/rewards']]],
  ['부스 설정', [['부스', '/booths'], ['부스 지도', '/booths/map'], ['완주 경품', '/booths/goal']]],
  ['결과 보고서', [['보고서', '/reports'], ['현장 사진', '/photos'], ['통계', '/analysis']]],
  ['행사 설정', [['행사 설정', '/settings']]],
];
const base = '/console/events/e1';
const context = { canManageEvidencePhotos: true };

test('메뉴는 큰 주제 여덟 개이고, 이름·순서·안에 든 화면이 정한 그대로다', () => {
  assert.deepEqual(nav.EVENT_MENU_GROUPS.map((group) => [group.label, group.items.map((id) => [nav.railLabel(id), nav.consolePageHref(id, 'e1').slice(base.length)])]), MENU);
  assert.deepEqual([...nav.EVENT_RAIL_PAGE_IDS], nav.EVENT_MENU_GROUPS.flatMap((group) => group.items));
  assert.equal(new Set(nav.EVENT_RAIL_PAGE_IDS).size, 17, '같은 화면이 두 번 나오지 않는다');
  for (const pageId of nav.EVENT_RAIL_PAGE_IDS) assert.equal(nav.CONSOLE_PAGES[pageId].title, nav.railLabel(pageId), `${pageId}: 메뉴 이름과 화면 제목이 같다`);
});

test('이름 아래 작은 글자가 안에 든 화면을 모두 말한다', () => {
  for (const group of nav.EVENT_MENU_GROUPS) {
    assert.ok(group.hint, group.label);
    // 「보내기」는 화면이 아니라 보낸 내역의 버튼과 팝업이다(owner 2026-12-30). 찾는 사람을 위해 작은 글자에는 남긴다.
    if (group.items.length > 1) assert.deepEqual(group.hint.split(', ').filter((word) => word !== '보내기'), group.items.map(nav.railLabel), group.label);
  }
  assert.match(shell, /className="console-section-hint">\{group\.hint\}/u, '늘 보인다(여닫지 않는다)');
});

test('「대형 화면」과 「참가자 화면」, 「사용할 기능」은 메뉴에 없다', () => {
  const words = nav.EVENT_MENU_GROUPS.flatMap((group) => [group.label, ...group.items.map(nav.railLabel)]);
  for (const gone of ['대형 화면', '참가자 화면', '사용할 기능', '기본 정보', '부스·스탬프', '참가자', '퀴즈 진행', '현장 모드']) assert.equal(words.includes(gone), false, gone);
});

test('메뉴의 모든 줄은 제 주소로 열리고, 그 주소는 다시 그 줄로 읽힌다', () => {
  for (const pageId of Object.keys(nav.EVENT_PAGE_PATHS)) {
    const href = nav.consolePageHref(pageId, 'e1');
    assert.deepEqual(nav.resolveConsolePage(href), { pageId, eventId: 'e1' }, pageId);
  }
  assert.deepEqual(nav.resolveConsolePage(`${base}/settings/fields`), { pageId: 'form', eventId: 'e1' });
  for (const old of ['compose', 'compose?to=p1', 'scheduled']) assert.deepEqual(nav.resolveConsolePage(`${base}/messages/${old}`), { pageId: 'messages', eventId: 'e1' }, old);
  assert.deepEqual(nav.resolveConsolePage(`${base}/messages/templates?x=1#auto-notify-heading`), { pageId: 'messageTemplates', eventId: 'e1' });
  for (const bad of ['/programs/unknown', '/programs/draw/x', '/draws/other', '/messages/other', '/booths/other', '/content/other', '/participants/other', '/operations/x']) {
    assert.equal(nav.resolveConsolePage(`${base}${bad}`), null, `${bad}는 없는 화면이다`);
  }
  assert.equal(nav.consolePageHref('liveBoard', ''), undefined, '행사가 없으면 링크도 없다');
});

test('없어진 화면의 옛 주소는 그 일을 하는 새 화면으로 간다', () => {
  const page = (rel) => read(`events/[id]/${rel}/page.tsx`);
  assert.match(page('screens-status'), /redirect\(`[^`]*\/live-board`\)/u);
  assert.match(page('participants/registration'), /redirect\(`[^`]*\/form`\)/u);
  assert.match(page('booths/staff'), /redirect\(`[^`]*\/booths`\)/u);
  assert.match(page('content/program'), /redirect\(`[^`]*\/settings\?open=schedule`\)/u);
  assert.match(page('content/venue'), /redirect\(`[^`]*\/settings\?open=venue`\)/u);
  assert.match(page('settings/fields'), /<FieldsRedirect /u);
  assert.match(page('programs/[kind]'), /if \(!isProgramKind\(kind\)\) notFound\(\);\s*if \(kind === "photo" \|\| kind === "board"\) return [^;]*<PostsHome /u);
  const notices = read('events/[id]/notices/NoticesWorkspace.tsx');
  assert.match(notices, /#content-program/u);
  assert.match(notices, /#content-venue/u);
  assert.match(page('messages/scheduled'), /redirect\(consolePageHref\("messages", id\)/u);
  assert.match(page('messages/compose'), /redirect\(`\$\{consolePageHref\("messages", id\)\}\?/u);
  const messages = page('messages');
  assert.match(messages, /"#templates-heading": templates/u);
  assert.match(messages, /"#auto-notify-heading": `\$\{templates\}#auto-notify-heading`/u);
  assert.match(read('LegacyHashRedirect.tsx'), /location\.search/u, '주소 뒤에 붙은 값도 가져간다');
});

test('출입구 주소는 모양이 그대로다: /operations?desk=…&as=…', () => {
  const { deskAccessUrl } = require('../apps/web/app/console/events/[id]/operations/desk-access.ts');
  assert.equal(deskAccessUrl('https://example.test', 'e1', { id: 'd1', action: 'IN' }), `https://example.test${base}/operations?desk=d1&as=IN`);
  assert.throws(() => deskAccessUrl('https://example.test', 'e1', { id: 'd1', action: null }));
  assert.deepEqual(nav.resolveConsolePage(`${base}/operations?desk=d1&as=IN`), { pageId: 'operations', eventId: 'e1' });
});

test('메뉴에 줄이 없는 화면은 들어온 메뉴에 불이 들어오고, 위에 돌아가기가 있다', () => {
  for (const [page, parent] of Object.entries({ participantImport: 'participants', programsBoard: 'programsPhoto' })) assert.equal(nav.railPageFor(page), parent, page);
  for (const page of ['attendeePage', 'contentProgram', 'contentVenue', 'content']) {
    assert.equal(nav.railPageFor(page), 'settings', page);
    assert.equal(nav.pageBackOf(page), 'settings', page);
    assert.equal(nav.sectionOf(page).id, 'settings', page);
  }
  for (const page of nav.LIVE_BOARD_SETTING_PAGE_IDS) {
    assert.equal(nav.EVENT_RAIL_PAGE_IDS.includes(page), false, `${page}는 메뉴에 없다`);
    assert.equal(nav.pageBackOf(page), 'liveBoard', page);
    assert.equal(nav.railPageFor(page), 'liveBoard', page);
  }
  for (const pageId of nav.EVENT_RAIL_PAGE_IDS) {
    assert.equal(nav.railPageFor(pageId), pageId);
    assert.equal(nav.pageBackOf(pageId), undefined);
  }
});

test('예전 이름으로 찾아도 새 자리가 나온다', () => {
  const rows = (query) => nav.EVENT_RAIL_PAGE_IDS.filter((id) => nav.matchesEventMenu(id, query)).map(nav.railLabel);
  const found = [
    ['개요', '행사 홈'], ['신청 양식', '양식 설정'], ['참가 접수', '양식 설정'], ['참가자 리스트', '참가자 명단'], ['네임택', '참가자 명단'], ['현장 접수', '현장 등록'],
    ['보내기', '보낸 내역'], ['메시지 작성', '보낸 내역'], ['예약 발송', '보낸 내역'], ['안내 문자 관리', '템플릿 설정'], ['자동 안내', '템플릿 설정'], ['접수·입장', '입장·퇴장'], ['데스크', '입장·퇴장'], ['재입장', '입장·퇴장'],
    ['라이브 이벤트 현황', '이벤트 진행'], ['대형 화면', '이벤트 진행'], ['전광판', '이벤트 진행'], ['퀴즈', '이벤트 진행'], ['투표', '이벤트 진행'], ['설문', '이벤트 진행'], ['Q&A', '이벤트 진행'], ['럭키드로우', '이벤트 진행'], ['룰렛', '이벤트 진행'],
    ['포토 이벤트', '사진·게시글'], ['행사 게시판', '사진·게시글'], ['당첨자', '경품 지급'], ['스탭 인증', '부스'], ['스탬프', '부스'], ['배치도', '부스 지도'], ['스탬프 완주', '완주 경품'],
    ['사진 보고서', '보고서'], ['증빙', '현장 사진'], ['기간 분석', '통계'], ['기본 설정', '행사 설정'], ['참가자 화면', '행사 설정'],
  ];
  for (const [query, label] of found) assert.ok(rows(query).includes(label), `「${query}」 → ${label}`);
  const lead = (parent, query) => nav.eventMenuShortcuts(parent, 'demo event', query).map(({ label, href }) => [label, href]);
  const b = '/console/events/demo%20event';
  assert.deepEqual(lead('participants', '명단 가져오기'), [['명단 가져오기', `${b}/participants/import`]]);
  assert.deepEqual(lead('settings', '공지'), [['공지사항', `${b}/content`]]);
  assert.deepEqual(lead('settings', '타임테이블'), [['일정', `${b}/content/program`]]);
  assert.deepEqual(lead('settings', '오시는 길'), [['행사장 정보', `${b}/content/venue`]]);
  assert.deepEqual(lead('settings', '키비주얼'), [['화면 꾸미기', `${b}/page`]]);
  assert.deepEqual(lead('settings', ''), []);
});

test('옛 이벤트 화면은 주소로만 열리고 찾기에도 나오지 않는다', () => {
  for (const query of ['현장 모드', '참여 이벤트', '팀 투표', '모바일 룰렛', '럭키 번호', 'TV 상태']) {
    const shortcuts = nav.EVENT_RAIL_PAGE_IDS.flatMap((id) => nav.eventMenuShortcuts(id, 'e1', query));
    assert.deepEqual(shortcuts.filter((item) => nav.LIVE_BOARD_SETTING_PAGE_IDS.includes(item.pageId)), [], query);
  }
});

test('메뉴를 가리는 것은 계정 권한 하나다: 기능을 켜고 끄는 것과 상관없이 늘 같은 자리에 있다', () => {
  const ids = (canManageEvidencePhotos) => nav.visibleMenuGroups({ canManageEvidencePhotos }).flatMap((group) => group.items);
  assert.deepEqual(ids(true), [...nav.EVENT_RAIL_PAGE_IDS]);
  assert.deepEqual(ids(false), nav.EVENT_RAIL_PAGE_IDS.filter((id) => id !== 'photos'));
  assert.equal(nav.isMenuPageVisible.length, 2);
  for (const id of nav.EVENT_RAIL_PAGE_IDS) assert.equal(nav.isMenuPageVisible(id, context), true, id);
});

test('왼쪽 메뉴와 휴대폰 메뉴는 이 한 곳을 읽고, 메뉴마다 그림이 있다', () => {
  assert.match(shell, /visibleMenuGroups\(/u);
  assert.match(shell, /SECTION_ICONS\[group\.id\]/u);
  assert.match(shell, /<SectionTabs /u);
  assert.match(shell, /aria-label="행사 메뉴 묶음"/u);
  for (const label of MENU.flatMap(([group, pages]) => [group, ...pages.map(([page]) => page)]).filter((label) => label.length > 3)) {
    assert.equal(shell.includes(`>${label}<`), false, `${label}: 셸에 메뉴 이름을 따로 적지 않는다`);
  }
  const icons = read('menu-icons.tsx');
  for (const group of nav.EVENT_MENU_GROUPS) assert.match(icons.slice(icons.indexOf('SECTION_ICONS')), new RegExp(`\\b${group.id}: icon\\(`, 'u'), group.id);
  for (const pageId of nav.EVENT_RAIL_PAGE_IDS) assert.match(icons, new RegExp(`\\b${pageId}: icon\\(`, 'u'), pageId);
});

test('화면 제목은 메뉴 이름이고, 처음 그려지는 빈 틀도 화면마다 정해져 있다', () => {
  const page = read('console-ui/ConsolePage.tsx');
  assert.match(page, /entered \? page\.title : CONSOLE_PAGES\[railPageFor\(pageId\)\]\.title/u);
  assert.match(page, /pageBackOf\(pageId\)/u);
  const skeleton = read('console-ui/ConsoleRouteSkeleton.tsx');
  for (const pageId of Object.keys(nav.CONSOLE_PAGES)) assert.match(skeleton, new RegExp(`\\b${pageId}: "`, 'u'), `${pageId}의 빈 틀`);
});

test('종류별 옛 주소는 일곱 가지뿐이다', () => {
  assert.deepEqual([...nav.PROGRAM_KINDS], ['draw', 'poll', 'quiz', 'qa', 'survey', 'photo', 'board']);
  for (const kind of nav.PROGRAM_KINDS) {
    assert.equal(nav.programKindOf(nav.programKindPage(kind)), kind);
    assert.equal(nav.consolePageHref(nav.programKindPage(kind), 'e1'), `${base}/programs/${kind}`);
  }
  assert.equal(nav.isProgramKind('stamp'), false);
});
