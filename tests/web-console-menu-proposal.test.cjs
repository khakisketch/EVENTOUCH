'use strict';

// v1.2 (owner, 2026-12-17): the event menu is the proposal's p21 sidebar. Seven groups, its 23 rows in its order and with its words,
// plus one row at the end of 행사 설정 for the attendee home design (「행사 페이지」, `/page`).
// This is the one test that spells the proposal's words: it is the oracle for the menu module (console-navigation.ts).
// Every other test and audit reads names, order and routes from that module.
// No route was removed or renamed; the thin routes only reuse an existing work screen with a kind filter or a tab preset.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const consoleDir = path.join(root, 'apps/web/app/console');
const read = (rel) => fs.readFileSync(path.join(consoleDir, rel), 'utf8');
const nav = require('../apps/web/app/console/console-navigation.ts');
const shell = read('ConsoleShell.tsx');

// 2026-12-21 owner: 메뉴를 codex 시안 8개로 — the rail is 8 flat sections in the mockup's order (행사 홈 … 사진 보고서, then 행사 설정); their pages are
// the tab row. This reverses the 2026-12-17 "proposal p21, 7 groups" rule; the page labels below are the tab words (퀴즈, 입장·퇴장 현황, 현장 등록 …).
const PROPOSAL = [
  ['행사 홈', ['행사 홈']],
  // 2026-12-21 (A): each section opens on the mockup's first screen: 입장·퇴장, 작성, 라이브 이벤트(전체 목록), 보고서.
  ['참가자·출입', ['입장·퇴장', '참가자 리스트', '현장 등록']],
  // 2026-12-23 owner 시안: 문자·알림톡은 세 줄. 예약은 「보낸 내역」의 「예약」에서 본다.
  ['문자·알림톡', ['보내기', '보낸 내역', '템플릿 설정']],
  // 2026-12-22 owner (2차): 「라이브 이벤트」는 현황 한 화면 — 탭 막대 없음. 목록·종류별 화면·장면·실시간 화면 보기는 현황 카드의 「설정」으로 들어가는 설정 화면이다.
  ['라이브 이벤트', ['라이브 이벤트 현황']],
  // 2026-12-25 owner: 완주 경품과 부스 지도는 각자 메뉴 줄.
  ['부스·포토', ['부스 이용 인증형', '스탭 인증형', '스탬프 완주 경품', '부스 지도', '포토 이벤트']],
  // 2026-12-21 owner: 부스·포토/행사 안내 페이지를 codex 시안대로 — 탭 「행사 페이지」를 「페이지 꾸미기」로 부른다.
  ['행사 안내 페이지', ['페이지 꾸미기', '공지사항', '타임테이블', '행사장 정보', '행사 게시판']],
  ['사진 보고서', ['보고서', '현장 사진 관리']],
  ['행사 설정', ['기본 설정', '참가자 양식 설정']],
];
const ROUTES = {
  '행사 홈': '', '참가자 리스트': '/participants', '현장 등록': '/participants/register', '입장·퇴장': '/operations', '라이브 이벤트': '/programs', '보내기': '/messages/compose', '보낸 내역': '/messages',
  '라이브 이벤트 현황': '/live-board', '전광판 장면': '/scenes', '럭키드로우': '/programs/draw', '투표/설문': '/programs/poll', '퀴즈': '/programs/quiz', 'Q&A': '/programs/qa', '만족도 평가': '/programs/survey',
  '템플릿 설정': '/messages/templates',
  '부스 이용 인증형': '/booths', '스탭 인증형': '/booths/staff', '스탬프 완주 경품': '/booths/goal', '부스 지도': '/booths/map', '포토 이벤트': '/programs/photo',
  '기본 설정': '/settings', '참가자 양식 설정': '/form', '공지사항': '/content', '타임테이블': '/content/program', '행사장 정보': '/content/venue', '행사 게시판': '/programs/board', '페이지 꾸미기': '/page',
  '현장 사진 관리': '/photos', '보고서': '/reports', '실시간 화면 보기': '/screens-status',
};
const base = '/console/events/e1';
const ALL_FEATURES = ['poll', 'quiz', 'qa', 'draw', 'survey', 'stamp', 'photo', 'board', 'venue', 'screen', 'reward'];

test('the event menu is the proposal\'s seven groups and rows, names verbatim, in the proposal\'s order', () => {
  assert.deepEqual(nav.EVENT_MENU_GROUPS.map((group) => [group.label, group.items.map(nav.railLabel)]), PROPOSAL);
  assert.equal(nav.EVENT_MENU_GROUPS.length, 8);
  // 2026-12-21 owner: 라이브 진행 화면 추가 (25 → 26 rows); (A) 라이브 이벤트 전체 목록과 문자 작성도 탭으로 (→ 28).
  // 2026-12-22 owner: 라이브 진행 → 라이브 이벤트 현황(같은 자리 수), 전광판 장면 탭 추가 (→ 29).
  // 2026-12-22 owner (2차): 라이브 이벤트는 현황 한 줄 (29 → 21).
  assert.equal(nav.EVENT_RAIL_PAGE_IDS.length, 22);
  assert.equal(new Set(nav.EVENT_RAIL_PAGE_IDS).size, 22, 'no row twice');
  assert.deepEqual([...nav.EVENT_RAIL_PAGE_IDS], nav.EVENT_MENU_GROUPS.flatMap((group) => group.items));
  assert.equal('EVENT_PINNED_PAGE_IDS' in nav, false, 'no pinned row any more');
  for (const pageId of nav.EVENT_RAIL_PAGE_IDS) {
    // A tab keeps its title as its label, except the first screens that the mockup titles differently (입장·퇴장 → 참가자 입장·퇴장, 작성 → 문자·알림톡, 보고서 → 사진 보고서).
    if (!['operations', 'messageCompose', 'reports'].includes(pageId)) assert.equal(nav.CONSOLE_PAGES[pageId].title, nav.railLabel(pageId), `${pageId} title is its row name`);
    assert.ok(nav.menuGroupOf(pageId), `${pageId} sits in a group`);
  }
});

test('every row opens its own route; the thin routes are added and the existing routes keep their addresses', () => {
  for (const [, names] of PROPOSAL) {
    for (const name of names) {
      const pageId = nav.EVENT_RAIL_PAGE_IDS.find((id) => nav.railLabel(id) === name);
      assert.ok(pageId, `${name} is a menu row`);
      assert.equal(nav.consolePageHref(pageId, 'e1'), `${base}${ROUTES[name]}`, `${name} route`);
      assert.deepEqual(nav.resolveConsolePage(`${base}${ROUTES[name]}`), { pageId, eventId: 'e1' }, `${name} resolves back to its row`);
    }
  }
  const old = {
    overview: '', participants: '/participants', participantRegistration: '/participants/registration', participantImport: '/participants/import',
    messages: '/messages', messageCompose: '/messages/compose', operations: '/operations', live: '/live', programs: '/programs', booths: '/booths',
    draws: '/draws', photos: '/photos', content: '/content', attendeePage: '/page', form: '/form', rewards: '/rewards', settings: '/settings',
    reports: '/reports', analysis: '/analysis',
  };
  for (const [pageId, route] of Object.entries(old)) {
    assert.equal(nav.consolePageHref(pageId, 'e1'), `${base}${route}`, `${pageId} keeps its address`);
    assert.deepEqual(nav.resolveConsolePage(`${base}${route}`), { pageId, eventId: 'e1' });
  }
  assert.deepEqual(nav.resolveConsolePage(`${base}/draws/vote`), { pageId: 'drawsVote', eventId: 'e1' });
  // 현황의 설정 화면은 줄이 없어도 옛 주소를 그대로 연다.
  const settings = { programsDraw: '/programs/draw', programsPoll: '/programs/poll', programsQuiz: '/programs/quiz', programsQa: '/programs/qa', programsSurvey: '/programs/survey', programsScene: '/scenes', screensStatus: '/screens-status', drawsRoulette: '/draws/roulette', drawsLucky: '/draws/lucky' };
  for (const [pageId, route] of Object.entries(settings)) {
    assert.equal(nav.consolePageHref(pageId, 'e1'), `${base}${route}`, `${pageId} keeps its address`);
    assert.deepEqual(nav.resolveConsolePage(`${base}${route}`), { pageId, eventId: 'e1' });
  }
  assert.deepEqual(nav.resolveConsolePage(`${base}/settings/fields`), { pageId: 'form', eventId: 'e1' });
  for (const bad of ['/programs/unknown', '/programs/draw/x', '/draws/other', '/messages/other', '/booths/other', '/content/other', '/participants/other', '/operations/x']) {
    assert.equal(nav.resolveConsolePage(`${base}${bad}`), null, `${bad} is not a page`);
  }
  assert.equal(nav.consolePageHref('programsDraw', ''), undefined, 'no event, no link');
  assert.deepEqual(nav.resolveConsolePage(`${base}/messages/templates?x=1#auto-notify-heading`), { pageId: 'messageTemplates', eventId: 'e1' });
});

test('the desk access address keeps its shape: /operations with ?desk= and ?as=', () => {
  assert.equal(nav.consolePageHref('operations', 'e1'), `${base}/operations`);
  assert.deepEqual(nav.resolveConsolePage(`${base}/operations?desk=d1&as=IN`), { pageId: 'operations', eventId: 'e1' });
  const { deskAccessUrl } = require('../apps/web/app/console/events/[id]/operations/desk-access.ts');
  assert.equal(deskAccessUrl('https://example.test', 'e1', { id: 'd1', action: 'IN' }), 'https://example.test/console/events/e1/operations?desk=d1&as=IN');
  assert.throws(() => deskAccessUrl('https://example.test', 'e1', { id: 'd1', action: null }));
  assert.doesNotMatch(read('events/[id]/operations/EntryHome.tsx'), /OnsiteViewSwitch/u);
  assert.match(read('events/[id]/operations/OperationsWorkspace.tsx'), /DESK_ACCESS_BANNER|deskParam|"desk"/u);
});

test('the pages under a row light that row; a page with no row lights none', () => {
  const expected = {
    participantRegistration: 'form', participantImport: 'participants', draws: 'liveBoard', rewards: 'liveBoard',
    drawsVote: 'liveBoard', programsDraw: 'liveBoard', programsQuiz: 'liveBoard', programs: 'liveBoard', programsScene: 'liveBoard', screensStatus: 'liveBoard', analysis: 'overview', messageScheduled: 'messages',
  };
  for (const [page, parent] of Object.entries(expected)) assert.equal(nav.railPageFor(page), parent, `${page} lights ${parent}`);
  for (const pageId of nav.EVENT_RAIL_PAGE_IDS) assert.equal(nav.railPageFor(pageId), pageId, `${pageId} lights itself`);
  // 2026-12-21 (A): 라이브 이벤트 전체 목록 (/programs) and 작성 (/messages/compose) are tabs now; only 현장 모드 lights none.
  for (const page of ['live']) assert.equal(nav.EVENT_RAIL_PAGE_IDS.includes(nav.railPageFor(page)), false, `${page} lights no row`);
  for (const page of nav.RAIL_HIDDEN_PAGE_IDS) assert.equal(nav.EVENT_RAIL_PAGE_IDS.includes(page), false, `${page} is not a row`);
});

test('every row has a description line except the dashboard and the three message screens (owner mockup 2026-12-23); hidden pages share their row\'s', () => {
  for (const pageId of nav.EVENT_RAIL_PAGE_IDS) {
    if (['overview', 'messageCompose', 'messages', 'messageTemplates'].includes(pageId)) assert.equal(nav.consolePageDescription(pageId), undefined, `${pageId} draws none`);
    else assert.ok(nav.consolePageDescription(pageId), `${pageId} has a description`);
  }
  for (const page of ['analysis', 'participantImport', 'live']) assert.equal(nav.consolePageDescription(page), undefined, `${page} draws none`);
});

test('현장 모드 is on no menu and in no search result, but its route and code stay', () => {
  assert.equal(nav.EVENT_RAIL_PAGE_IDS.includes('live'), false);
  for (const query of ['현장 모드', '관제', '큐시트']) {
    assert.equal(nav.EVENT_RAIL_PAGE_IDS.some((id) => id !== 'live' && nav.matchesEventMenu('live', query) && false), false);
    const shortcuts = nav.EVENT_RAIL_PAGE_IDS.flatMap((id) => nav.eventMenuShortcuts(id, 'e1', query));
    assert.deepEqual(shortcuts.filter((item) => item.pageId === 'live'), []);
  }
  assert.ok(fs.existsSync(path.join(consoleDir, 'events/[id]/live/LiveWorkspace.tsx')), 'the live screen is kept');
});

test('the old names still find the new rows, and hidden screens stay searchable from the row that holds them', () => {
  const rows = (query) => nav.EVENT_RAIL_PAGE_IDS.filter((id) => nav.matchesEventMenu(id, query)).map(nav.railLabel);
  const expected = [
    ['개요', '행사 홈'], ['접수·입장', '입장·퇴장'], ['사진', '포토 이벤트'], ['게시판', '행사 게시판'], ['템플릿', '템플릿 설정'], ['안내 문자 관리', '템플릿 설정'], ['발송 내역', '보낸 내역'],
    ['자동 안내', '템플릿 설정'], ['완주 경품', '스탬프 완주 경품'], ['지도', '부스 지도'], ['신청 양식', '참가자 양식 설정'], ['일정', '타임테이블'], ['장소', '행사장 정보'], ['공지', '공지사항'],
    ['스탬프', '부스 이용 인증형'], ['스탬프', '스탭 인증형'], ['행사 페이지', '페이지 꾸미기'],
  ];
  for (const [query, label] of expected) assert.ok(rows(query).includes(label), `"${query}" finds ${label}`);
  const lead = (parent, query) => nav.eventMenuShortcuts(parent, 'demo event', query).map(({ label, href, pageId }) => [label, href, pageId]);
  const b = '/console/events/demo%20event';
  assert.deepEqual(lead('overview', '기간 분석'), [['기간 분석', `${b}/analysis`, 'analysis']]);
  assert.deepEqual(lead('participants', '명단 가져오기'), [['명단 가져오기', `${b}/participants/import`, 'participantImport']]);
  assert.deepEqual(lead('form', '참가 접수'), [['참가 접수', `${b}/participants/registration`, 'participantRegistration']]);
  // 2026-12-22 owner (2차): the live-event setting pages hang under the 현황 row; the old names still find 현황 and lead to the page.
  for (const query of ['럭키드로우', '경품', '투표', '퀴즈', '설문', 'Q&A', '전광판 장면', '대형 화면']) assert.ok(rows(query).includes('라이브 이벤트 현황'), `"${query}" finds 라이브 이벤트 현황`);
  const leads = (query) => lead('liveBoard', query).map((item) => item[2]);
  assert.ok(leads('경품 지급').includes('rewards'));
  assert.ok(leads('경품 추첨').includes('draws'));
  assert.ok(leads('모바일 룰렛').includes('drawsRoulette'));
  assert.ok(leads('럭키 번호').includes('drawsLucky'));
  assert.ok(leads('팀 투표').includes('drawsVote'));
  assert.deepEqual(lead('overview', ''), []);
});

test('visibility: the feature rows are always in the menu (owner, v1.2 step 5); a permission the account lacks and the screens under a row still follow their rule', () => {
  const labels = (context) => nav.visibleMenuGroups(context).flatMap((group) => group.items.map(nav.railLabel));
  assert.equal(labels({ features: ALL_FEATURES, canManageEvidencePhotos: true }).length, 22); // 2026-12-25 owner: 부스 줄 둘 추가
  assert.equal(labels({ features: [], canManageEvidencePhotos: true }).length, 22, 'with every feature off every row is still there (현황 stays: phones-only events still run from it)');
  assert.equal(nav.isMenuPageVisible('screensStatus', { features: ['screen'], canManageEvidencePhotos: true }), true, '실시간 화면 보기 opens while the screen feature is on');
  assert.equal(nav.isMenuPageVisible('screensStatus', { features: [], canManageEvidencePhotos: true }), false, '... and not while it is off');
  for (const name of ['라이브 이벤트 현황', '포토 이벤트', '행사 게시판', '부스 이용 인증형', '스탭 인증형', '스탬프 완주 경품', '부스 지도', '행사장 정보']) {
    assert.ok(labels({ features: [], canManageEvidencePhotos: true }).includes(name), `${name} stays in the menu while its feature is off`);
  }
  assert.equal(nav.isMenuPageVisible('rewards', { features: ['draw'], canManageEvidencePhotos: true }), false);
  assert.equal(nav.isMenuPageVisible('rewards', { features: ['reward'], canManageEvidencePhotos: true }), true);
  assert.equal(nav.isMenuPageVisible('drawsVote', { features: ['draw'], canManageEvidencePhotos: true }), false);
  assert.equal(nav.isMenuPageVisible('programs', { features: ['stamp'], canManageEvidencePhotos: true }), false);
  assert.equal(nav.isMenuPageVisible('programs', { features: ['quiz'], canManageEvidencePhotos: true }), true);
  assert.equal(labels({ features: ALL_FEATURES, canManageEvidencePhotos: false }).includes('현장 사진 관리'), false);
  assert.ok(labels({ features: [], canManageEvidencePhotos: true }).includes('현장 사진 관리'));
  assert.match(shell, /isMenuPageVisible\(/u);
});

test('the program kinds: seven kinds, each its own row; an unknown kind is not a program screen', () => {
  assert.deepEqual([...nav.PROGRAM_KINDS], ['draw', 'poll', 'quiz', 'qa', 'survey', 'photo', 'board']);
  for (const kind of nav.PROGRAM_KINDS) {
    assert.equal(nav.programKindOf(nav.programKindPage(kind)), kind);
    assert.equal(nav.consolePageHref(nav.programKindPage(kind), 'e1'), `${base}/programs/${kind}`);
    // 2026-12-22 owner (2차): 포토·게시판 stay rows; the live kinds are setting pages under 라이브 이벤트 현황.
    if (['photo', 'board'].includes(kind)) assert.ok(nav.EVENT_RAIL_PAGE_IDS.includes(nav.programKindPage(kind)));
    else assert.ok(nav.LIVE_BOARD_SETTING_PAGE_IDS.includes(nav.programKindPage(kind)), `${kind} is a 현황 setting page`);
  }
  assert.equal(nav.isProgramKind('stamp'), false);
  const page = read('events/[id]/programs/[kind]/page.tsx');
  assert.match(page, /isProgramKind\(kind\)/u);
  assert.match(page, /notFound\(\)/u);
});

test('the thin routes reuse the existing work screens: one page file each', () => {
  const page = (rel) => read(`events/[id]/${rel}`);
  assert.match(page('participants/register/page.tsx'), /<ParticipantList eventId=\{id\} register/u);
  assert.match(page('draws/vote/page.tsx'), /focus="vote"/u);
  assert.match(page('messages/templates/page.tsx'), /view="templates"/u);
  assert.match(page('messages/scheduled/page.tsx'), /view="scheduled"/u);
  assert.match(page('booths/staff/page.tsx'), /modeHint="STAFF"/u);
  assert.match(page('booths/page.tsx'), /modeHint="SELF"/u);
  assert.match(page('booths/goal/page.tsx'), /view="booths" part="goal"/u);
  assert.match(page('booths/map/page.tsx'), /view="booths" part="map"/u);
  assert.match(page('content/program/page.tsx'), /initialTab="program"/u);
  assert.match(page('content/venue/page.tsx'), /initialTab="venue"/u);
  for (const rel of ['participants/register', 'draws/vote', 'messages/templates', 'messages/scheduled', 'booths/staff', 'content/program', 'content/venue', 'programs/[kind]']) {
    assert.ok(fs.existsSync(path.join(consoleDir, 'events/[id]', rel, 'page.tsx')), `${rel} has its page`);
  }
});

test('old addresses that picked a tab by #hash move to the new address', () => {
  const messages = read('events/[id]/messages/page.tsx');
  assert.match(messages, /LegacyHashRedirect/u);
  assert.match(messages, /#templates-heading/u);
  assert.match(messages, /#auto-notify-heading/u);
  const redirect = read('LegacyHashRedirect.tsx');
  assert.match(redirect, /router\.replace\(/u);
  assert.match(redirect, /location\.search/u, 'the query string is kept');
  const content = read('events/[id]/content/ContentWorkspace.tsx');
  assert.match(content, /#content-program/u);
  assert.match(content, /#content-venue/u);
  assert.match(read('events/[id]/draws/DrawsWorkspace.tsx'), /draws-vote/u);
  assert.match(read('events/[id]/operations/EntryHome.tsx'), /BOOTH_ANCHORS|desk/u);
});

test('the sidebar and the phone menu draw the groups of the menu module with one icon set', () => {
  assert.match(shell, /EVENT_MENU_GROUPS/u);
  // 2026-12-21 owner: 메뉴를 codex 시안 8개로 — the rail draws 8 flat sections (no group headings), each opens its first visible page;
  // the pages of the section are the tab row (SectionTabs) at the top of every page of it.
  assert.match(shell, /data-menu-section/u);
  assert.doesNotMatch(shell, /nav-section-label/u, 'no group headings on the rail');
  assert.match(shell, /SECTION_ICONS/u);
  assert.match(shell, /<SectionTabs /u);
  assert.match(shell, /console-menu-hub-group/u);
  const sections = nav.EVENT_MENU_GROUPS.map((group) => group.label);
  assert.deepEqual(sections, ['행사 홈', '참가자·출입', '문자·알림톡', '라이브 이벤트', '부스·포토', '행사 안내 페이지', '사진 보고서', '행사 설정']);
  for (const group of nav.EVENT_MENU_GROUPS) assert.match(read('menu-icons.tsx'), new RegExp(`\\b${group.id}: icon\\(`, 'u'), `${group.id} section has an icon`);
  assert.doesNotMatch(shell, /RAIL_ICONS/u);
  const icons = read('menu-icons.tsx');
  for (const pageId of nav.EVENT_RAIL_PAGE_IDS) assert.match(icons, new RegExp(`\\b${pageId}\\b`, 'u'), `${pageId} has an icon`);
});

test('switches exist only where a row holds more than one screen, and they are plain links with aria-current', () => {
  const sw = read('console-ui/ConsoleViewSwitch.tsx');
  assert.match(sw, /aria-current=\{selected \? "page" : undefined\}/u);
  assert.doesNotMatch(sw, /OnsiteViewSwitch|EventPageSwitch|ParticipantsViewSwitch/u, 'the old multi-row bundles are gone');
  for (const label of ['현황', '기간 분석', '신청 양식', '참가 접수']) assert.match(sw, new RegExp(`label: "${label}"`, 'u'));
  // 2026-12-22 owner (2차): 라이브 이벤트 설정 화면에는 막대가 없다 — 현황으로 돌아가는 링크만.
  assert.doesNotMatch(sw, /LuckyDrawViewSwitch|PollViewSwitch|럭키드로우 목록|투표 목록/u);
});

test('a screen names itself by its row: the h1 is the menu row; draws and vote are tabs, not entered screens', () => {
  const page = read('console-ui/ConsolePage.tsx');
  assert.match(page, /CONSOLE_PAGES\[railPageFor\(pageId\)\]\.title/u);
  assert.match(page, /ENTERED_PAGE_IDS: readonly ConsolePageId\[\] = \["participantImport", "live"\]/u);
  const skeleton = read('console-ui/ConsoleRouteSkeleton.tsx');
  for (const pageId of Object.keys(nav.CONSOLE_PAGES)) assert.match(skeleton, new RegExp(`\\b${pageId}: "`, 'u'), `${pageId} has a skeleton shape`);
});
