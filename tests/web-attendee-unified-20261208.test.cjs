'use strict';
// 2026-12-08 (Y7): the attendee screens as one product. Source assertions pin the structure that browser audits then
// measure (390/320/1440); the rendered test covers the three home layouts. Safety contracts (issue, recheck, recovery,
// receipts, URL cleanup) keep their own tests and are only re-asserted here where this change touches their screen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { React, renderComponent } = require('./helpers/render-web-component.cjs');

const app = path.join(__dirname, '..', 'apps', 'web', 'app');
const read = (...parts) => fs.readFileSync(path.join(app, ...parts), 'utf8');
const slug = (...parts) => read('event', '[slug]', ...parts);
const home = slug('home', 'HomeShell.tsx');
const rouletteCard = slug('home', 'RouletteCard.tsx');
const landing = slug('home', 'AttendeeHomeLanding.tsx');
const ticket = slug('ticket', 'TicketView.tsx');
const ticketCss = slug('ticket', 'ticket.module.css');
const engage = slug('engage', 'EngageClient.tsx');
const engageCss = slug('engage', 'engage.module.css');
const guide = slug('page.tsx');
const guideCss = slug('public-event.module.css');
const theme = slug('event-theme.ts');

test('Y7 home: every layout drops the second application entry; the ticket entry says it holds both', () => {
  for (const layout of ['tile', 'poster', 'instagram']) {
    const document = renderComponent('../event/[slug]/home/AttendeeHomeLanding', {
      eventName: '검증 행사', hasTicket: true, keyvisual: null, defaultHomeBanner: 'neutral', slug: 'demo', onOpen() {},
      homeStyle: { heroTitle: '', heroSubtitle: '', heroLayout: 'centered', textAlign: 'center', textTone: 'light', overlay: 'none', titleScale: 'normal', imageFocus: 'center', layout },
    });
    const labels = [...document.querySelectorAll('button, a')].map((node) => node.textContent.replace(/\s+/g, ' ').trim());
    assert.ok(!labels.some((label) => /^내 신청 정보/.test(label)), `${layout}: no 내 신청 정보 entry of its own`);
    assert.ok(labels.some((label) => label.includes('모바일 티켓')), `${layout}: the one ticket entry stays`);
    // Reopened 2026-12-16 (AD9⑥, then 기획안 p107): the details stay folded under the ticket (next test); the ticket tile's small line is
    // the ticket's own state (2026-12-23: the home has no 신청 정보 tile any more).
    assert.equal(document.querySelector('[data-home-tile="qr"]').textContent.replace(/\s+/g, ' ').trim(), '모바일 티켓입장 QR', `${layout}: a ticket with no known status says 입장 QR`);
  }
  const pending = renderComponent('../event/[slug]/home/AttendeeHomeLanding', {
    eventName: '검증 행사', hasTicket: true, keyvisual: null, defaultHomeBanner: 'neutral', slug: 'demo', onOpen() {},
    attendee: { name: '검증', status: '승인 대기' },
    homeStyle: { heroTitle: '', heroSubtitle: '', heroLayout: 'centered', textAlign: 'center', textTone: 'light', overlay: 'none', titleScale: 'normal', imageFocus: 'center' },
  });
  assert.match(pending.querySelector('[data-home-tile="qr"]').textContent, /승인 대기/u, 'an application that is not confirmed yet says so on the ticket tile');
  assert.equal(pending.querySelectorAll('[data-home-tile]').length, 4, 'still four tiles, none of them a screen of its own');
});

test('Y7 ticket: one pass, the application details folded under it, and ?view=application opens them', () => {
  assert.match(ticket, /const wantsApplication = openApplication \|\| mode === "application";/u, 'the old mode prop still means the same ticket with the details open');
  assert.doesNotMatch(ticket, /if \(mode === "application"\) \{/u, 'no second screen for the application');
  assert.match(ticket, /<details className=\{styles\.applicationDetails\} ref=\{applicationRef\} open=\{wantsApplication \|\| undefined\}>/u);
  // The folded section sits in both the QR branch and the no-QR (pending, waitlist, cancelled, unusable) branch.
  assert.equal((ticket.match(/\{applicationDetails\}/g) ?? []).length, 2);
  const qr = ticket.indexOf('<QRCode value={state.ticket}');
  assert.ok(ticket.indexOf('{applicationDetails}', qr) > ticket.indexOf('{facts}', qr), 'the details come after the facts, below the code');
  assert.match(ticket, /applicationRef\.current\?\.scrollIntoView\(\{ block: "start" \}\);/u, 'a deep link lands on the section');
  assert.doesNotMatch(ticket, /querySelector\("summary"\)/u, 'focus stays on the home\'s back button (the existing contract)');
  assert.match(ticket, /state\.application\.map\(\(row, index\) => <div key=\{`\$\{row\.label\}-\$\{index\}`\}><dt>/u, 'the rows are still only the attendee\'s own published fields');
  assert.match(ticketCss, /\.applicationDetails > summary \{[^}]*min-height: 44px/su);
});

test('Y7 ticket: the home\'s ticket wears the published theme and its titles stay second-level under the home h1', () => {
  assert.match(home, /theme=\{\{ homeStyle: state\.homeStyle, keyvisual: state\.keyvisual, defaultHomeBanner: state\.defaultHomeBanner, accent: state\.accent \}\}/u);
  assert.match(home, /readAttendeeTheme\(slug, publicData\.workspace\)/u, 'the one theme reader, no second fetch');
  assert.doesNotMatch(ticket, /<h1\b|embedded/u, 'the one h1 is the line at the top, on its own address and in the home alike');
  assert.doesNotMatch(ticket, /className="sr-only">모바일 티켓/u, 'no hidden second h1');
  assert.match(ticketCss, /\.ticketMessage h1,\s*\.ticketMessage h2 \{/u);
  assert.match(home, /<AttendeeTopBar title=\{screenTitle \?\? state\.eventName\}/u);
  assert.equal((home.match(/<h1\b/g) ?? []).length, 1, 'the failed-load panel is the only other h1, never on the same screen as the line at the top');
  assert.match(home, /<h2 id="stamp-progress-title"/u);
});

test('Y7 ticket: a short phone keeps the whole code and its quiet zone above the content; the next step flows after the pass', () => {
  // 2026-12-29: a phone browser shows 660-800px of a 844px screen, and there the bar and the bottom menu still lay over the code's lower edge.
  const flows = ticketCss.slice(ticketCss.indexOf('@media (max-height: 840px)'));
  assert.match(flows, /^@media[^{]*\{\s*\.pass \[data-bottom-action\] \{[^}]*position: static;/su, 'the bar no longer covers the code');
  assert.match(flows, /\.pass \[data-bottom-action-spacer\] \{[^}]*display: none;/su);
  const short = ticketCss.slice(ticketCss.indexOf('@media (max-height: 740px)'));
  assert.match(short, /\.ticketQr \{[^}]*width: min\(100%, 340px, 40svh\);/su);
  // The scan size and the white quiet zone are the base rules, unchanged by the short-phone rule.
  assert.match(ticketCss, /\.ticketQr \{[^}]*min-width: 200px;[^}]*padding: var\(--s5\);[^}]*background: var\(--paper\);/su);
  assert.doesNotMatch(short, /\.ticketQr \{[^}]*(padding|min-width)/su);
  assert.match(ticket, /<QRCode value=\{state\.ticket\} size=\{220\} \/>/u);
});

test('Y7 ticket: "처음 신청하기" follows the real intake and the guide label says what it does', () => {
  assert.match(ticket, /signup\?: SignupAvailability \| null;/u);
  assert.match(ticket, /const canApply = !signup \|\| signup\.kind === "open";/u);
  assert.match(ticket, /\{signup && signup\.kind !== "open" \? ` \$\{signup\.title\}` : ""\}/u, 'a closed intake says why in the same message');
  assert.match(ticket, /label: "행사 안내 보기", href: ticketBase/u);
  assert.doesNotMatch(ticket + home + landing, /행사 안내 확인/u);
  assert.match(theme, /export async function loadAttendeeEntry\(slug: string\)/u);
  assert.match(theme, /return \(await loadAttendeeEntry\(slug\)\)\.theme;/u, 'the theme loader and the entry loader share one read');
  assert.match(slug('ticket', 'page.tsx'), /signup=\{signup\}/u);
  assert.match(home, /const signup = signupAvailability\(\{\s*stage: text\(event\.stage\),/u, 'the home takes it from the same public read');
  assert.doesNotMatch(home, /signup: null,/u, 'a cancelled ticket needs the apply policy too');
  assert.match(ticket, /!signup \|\| signup\.kind === "open" \? \(\s*<p className=\{styles\.ticketMessageActions\}>\s*<ProductLink className=\{styles\.buttonSecondary\} href=\{`\/event\/\$\{encodeURIComponent\(slug\)\}\/register`\}>다시 신청하기/u, 'the cancelled-ticket re-apply follows the same intake rule');
  assert.match(home, /\{canApply \? \(\s*<ProductLink className="button button-secondary" href=\{`\/event\/\$\{encodeURIComponent\(slug\)\}\/register`\}>/u);
  assert.match(home, /\{canApply \? <ProductLink className="button button-secondary" href=\{`\$\{base\}\/register`\}>처음 신청하기<\/ProductLink> : null\}/u);
});

test('owner 2026-12-29 「상단 부분이 너무 복잡해」: every attendee screen opens with the same one line — ← and its name', () => {
  const bar = slug('ui', 'AttendeeTopBar.tsx');
  const barCss = slug('ui', 'AttendeeTopBar.module.css');
  assert.equal((bar.match(/<h1\b/g) ?? []).length, 1);
  assert.match(bar, /aria-label=\{backLabel\}/u, 'the arrow is named after where it goes');
  assert.match(barCss, /\.bar \{[^}]*position: sticky;/su, 'it stays while the list scrolls');
  assert.match(barCss, /\.title \{[^}]*overflow-wrap: anywhere;/su, 'a long name wraps and is read whole');
  assert.doesNotMatch(barCss, /text-overflow|line-clamp/u);
  assert.match(barCss, /\.back \{[^}]*(?:width|min-width): var\(--s7\);/su, 'a 48px target');
  for (const [name, source] of [['home', home], ['engage', engage], ['guide', guide], ['program', slug('program', 'page.tsx')], ['ticket', slug('ticket', 'page.tsx')], ['ticket search', slug('ticket', 'recover', 'page.tsx')]]) {
    assert.match(source, /import AttendeeTopBar from "/u, name);
    assert.doesNotMatch(source, /className=\{styles\.(?:detailHeader|detailTitle|detailEventName|guideHeader|pageHeader|returnLink)\}/u, `${name}: no header of its own`);
  }
});

test('Y7 guide: one back arrow, the screen named at the top and the event in the first card; no duplicate home or ticket links', () => {
  // Reopened 2026-12-16: the console's attendee preview keeps ?preview=attendee on the way back.
  assert.match(guide, /<AttendeeTopBar title="행사 안내" href=\{`\$\{guideHref\}\/home\$\{attendeePreview \? "\?preview=attendee" : ""\}`\} backLabel="참가자 홈으로 돌아가기" \/>/u);
  assert.match(guide, /<h2 className=\{styles\.eventName\}>\{event\.name\}<\/h2>/u);
  assert.doesNotMatch(guide, /<h1\b/u);
  assert.doesNotMatch(guide, /참가자 홈 <span/u, 'the repeated 참가자 홈 buttons at the foot are gone');
  assert.doesNotMatch(guide, /← 홈|className=\{styles\.guideEntry\}/u);
  assert.doesNotMatch(guideCss, /guideEntry/u);
  // Public address, anchors, auto refresh and the sign-up/ticket choice stay.
  for (const id of ['public-program', 'public-booth-map', 'public-venue']) assert.match(guide, new RegExp(`id: "${id}"|id="${id}"`, 'u'));
  assert.match(guide, /<GuideAutoRefresh slug=\{slug\} renderedAt=\{Date\.now\(\)\} \/>/u);
  // Reopened 2026-12-16 (AD1): a tab that holds a ticket sees no signup or ticket button here (the ticket is a home
  // tile); only a ticketless visitor gets 참가 신청하기 and the ticket search, since this address is also the promo page.
  assert.equal((guide.match(/<TabTicketChoice slug=\{slug\} whenPresent=\{null\}>/g) ?? []).length, 2, 'both ticket choices draw nothing for a ticket holder');
  assert.doesNotMatch(guide, /다른 참가자 신청 \(새 탭\)|label="내 티켓 열기"/u);
  assert.match(guide, /이미 신청했다면 내 티켓 찾기/u);
  // Reopened 2026-12-16 (AD1): the notices left the guide for the home (공지사항 tile, stories and the notice menu, which
  // keep the shared GuideNoticeList; see 'Y7 notices' and web-rich-text).
  assert.doesNotMatch(guide, /<GuideNoticeList|import GuideNoticeList|public-notices|workspace\.notices/u);
});

test('Y7 notices: the home and the guide render the same list, from the same public notices', () => {
  assert.match(home, /import GuideNoticeList from "\.\.\/GuideNoticeList";/u);
  assert.match(home, /<GuideNoticeList\s+notices=\{notices\}/u);
  assert.doesNotMatch(home, /styles\.noticeItem|styles\.noticePinned|<RichText/u, 'the home keeps no list of its own');
});

test('Y7 hub: one list, open rows first, locked games below one explanation, no fake chevron, programs by their own titles', () => {
  const hub = home.slice(home.indexOf('function PlayHub('), home.indexOf('function NoticeTab('));
  assert.match(hub, /\) : hasTicket \? \(\s*<div className=\{styles\.playCard\}>\s*<AttendeeList label="참여할 수 있는 것">\s*\{games\.map\(gameRow\)\}\s*\{programRows\}/u, 'with a ticket: the games, then the programs, in one list');
  assert.match(hub, /<PlayNeedTicket slug=\{slug\} recoveryBlocked=\{recoveryBlocked\} organizerContact=\{organizerContact\} \/>[\s\S]*?<AttendeeList label="티켓이 있으면 열리는 것">\s*\{games\.map\(gameRow\)\}\s*\{programRows\}/u, 'without a ticket the games and the programs are all locked rows below one explanation');
  // The program state wording and the kinds' names are the library's (the home's extra rows read the same ones).
  assert.match(read('..', 'lib', 'attendee-home-extras.ts'), /export function programState\(program: Pick<HomeProgram, "status">\): ProgramState \{\s*return program\.status === "CLOSED" \? "ended" : !program\.status \|\| program\.status === "OPEN" \? "open" : "waiting";/u, 'the public status decides the order');
  assert.match(hub, /const stateOrder = \{ open: 0, waiting: 1, ended: 2 \}/u, 'open programs first, then waiting, then ended');
  assert.match(hub, /href=\{`\$\{base\}\/engage\?program=\$\{encodeURIComponent\(program\.id\)\}&from=play`\}\s*disabled=\{!hasTicket\}/u, 'a program row is a link only with a ticket (the real screen needs one); without it the row is disabled like the games, with no dummy click handler');
  assert.doesNotMatch(hub, /onClick=\{\(\) => undefined\}/u);
  assert.match(hub, /trailing=\{hasTicket \? undefined : "티켓 필요"\}/u, 'a locked row shows a chip where the chevron would be');
  assert.doesNotMatch(hub, /meta=\{hasTicket \? row\.meta : "티켓이 있으면 열려요"\}/u);
  assert.equal((hub.match(/티켓을 확인하면 열려요/g) ?? []).length, 1, 'the lock is explained once');
  assert.match(hub, /keys\.flatMap\(\(key\) => \(key in PLAY_ROWS \? \[\{ key, row: PLAY_ROWS\[key as keyof typeof PLAY_ROWS\] \}\] : \[\]\)\)/u, 'the operator order and the enabled games decide the rows');
  assert.match(home, /keys=\{playMenuKeys\(state\.homeMenus, state\.unavailable, state\.rankedVote\)\}/u, 'a ranked vote with no teams is not offered in the hub either');
  assert.match(read('..', 'lib', 'attendee-home-extras.ts'), /export function playMenuKeys\(/u, 'the hub and the extra rows read their keys through one filter (visibleMenuKeys)');
  assert.match(read('..', 'lib', 'attendee-home-menus.ts'), /export type HomeProgram = \{ id: string; title: string; type\?: string; status\?: string \};/u);
  assert.match(home, /\.\.\.\(typeof item\.type === "string" \? \{ type: item\.type \} : \{\}\)/u);
});

test('Y7 hub: the lucky card and the roulette card are headed correctly', () => {
  // 2026-12-29: the roulette is named once, by the line at the top of its screen.
  assert.match(home, /const screenTitle = shownWheelLook\?\.title \|\| shownWheel\?\.name \|\| activeMenu\?\.label;/u);
  assert.doesNotMatch(rouletteCard, /eticket|<h2/u);
  assert.match(home, /<p className=\{styles\.eticketHead\}>럭키 티켓<\/p>\s*<p className=\{styles\.eticketSub\}>럭키드로우 번호<\/p>/u);
});

test('Y7 engage: a picked program is its own work screen, rendered once, never foldable; the plain address keeps the list', () => {
  assert.match(engage, /const focused = requestedProgram \? state\.modules\.find\(\(module\) => module\.id === requestedProgram\) \?\? null : null;/u);
  assert.equal((engage.match(/renderModule\(focused, 0, false\)/g) ?? []).length, 1, 'the picked program is rendered in one place');
  assert.match(engage, /\{focused \? \(\s*<>\s*\{\/\* The header already names this program[^}]*\*\/\}\s*\{module\.type === "photo" \? null : <p className=\{styles\.focusedState\}>\{stateChip\}<\/p>\}/u, 'the only card has no summary at all, so nothing can fold it away');
  assert.match(engage, /<details className=\{styles\.programDisclosure\} open=\{!folded && index === 0\}>/u, 'the list keeps its disclosure; nothing opens by a ?program= link there');
  assert.match(engage, /aria-labelledby=\{focused \? "engage-screen-title" : `engage-\$\{module\.id\}`\}/u, 'the picked program section is named by the header title');
  assert.match(engage, /const backHref = fromPlay \? hubHref : fromProgram \? programHref : `\/event\/\$\{encodeURIComponent\(slug\)\}\/home`;/u);
  assert.match(engage, /\{focused \? null : \(\s*<footer className=\{styles\.pageFooter\}>/u);
  assert.equal((engage.match(/titleId="engage-screen-title"/gu) ?? []).length, 2, 'the visible header title is the focus target and the screen\'s one h1');
  assert.doesNotMatch(engage, /focusedTitle/u, 'no hidden duplicate title is left to focus or scroll to');
  assert.match(engage, /document\.getElementById\("engage-screen-title"\)\?\.focus\(\{ preventScroll: true \}\);/u, 'focus lands on the visible title');
  assert.doesNotMatch(engage.slice(engage.indexOf('useEffect(() => {\n    if (!requestedProgram'), engage.indexOf('const setQuestionEditDirty')), /scrollIntoView/u, 'the picked program no longer scrolls to a hidden title');
  assert.match(engage, /\{focused \? "이 프로그램의 내용은 미리 확인할 수 있습니다\." : "프로그램 목록은 미리 확인할 수 있습니다\."\}/u, 'the pending line names what is on screen');
  assert.match(engage, /\{requestedProgram && !focused \? <AttendeeStateMessage kind="info" icon="check" title="선택한 프로그램은 현재 표시할 수 없습니다\./u, 'a program that disappears is said so on every refresh');
  assert.match(engage, /const selectedFound = state\.kind === "ready" && state\.modules\.some/u);
  assert.match(engage, /아직 시작 전입니다\. 운영자가 열면 이 화면에서 참여할 수 있어요\./u, 'a program that is not open yet says so');
  assert.match(engage, /다른 참여 보기/u);
  // The submit, receipt, pending-recovery and leave-guard code is the same code: the screen only chooses what to show.
  for (const kept of ['{receiptRecovery}{pendingRecovery}', 'useUnsavedNavigationGuard', 'useGuestReceipts']) assert.ok(engage.includes(kept), kept);
  assert.doesNotMatch(engage, /styles\.pageHeader|styles\.wordmark|styles\.compactHeading|styles\.returnLink/u);
  assert.doesNotMatch(engageCss, /\.pageHeader|\.wordmark|\.compactHeading|\.returnLink/u, 'no dead header rules left behind');
});

test('2026-12-29 owner: one photo to a screen, swiped sideways, with dots under it from the second photo on', () => {
  const gallery = slug('engage', 'PhotoGallery.tsx');
  const css = slug('engage', 'photo-feed.module.css');
  assert.match(css, /\.feed \{[^}]*display: flex;[^}]*scroll-snap-type: x mandatory;/su);
  assert.match(css, /\.feed li \{[^}]*flex: 0 0 100%;[^}]*scroll-snap-stop: always;/su, 'a hard swipe still turns one photo');
  assert.match(gallery, /\{total > 1 \? \(/u, 'a single photo has no dots');
  assert.match(gallery, /className=\{styles\.dots\} aria-hidden="true"/u, 'the dots only show the place; the words say it');
  assert.match(gallery, /aria-label=\{`\$\{total\}장 가운데 \$\{n \+ 1\}번째 사진, /u);
  assert.match(css, /\.words \{[^}]*min-height: 2\.7em;[^}]*-webkit-line-clamp: 2;[^}]*line-height: 1\.35;/su, 'a short or missing caption keeps two lines, so the dots never move');
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\) \{\s*\.turn \{ display: none; \}/u, 'the arrows are for a mouse');
  assert.match(gallery, /event\.key === "ArrowRight"/u);
  assert.doesNotMatch(gallery + slug('engage', 'PhotoFeed.tsx'), /더 보기|useMore/u, 'more photos are drawn on the way, with nothing to press');
});

test('2026-12-29 owner: photos come first and large, upload sits in the header menu and asks once; scores are whole 44px cells', () => {
  const feed = slug('engage', 'PhotoFeed.tsx');
  const feedCss = slug('engage', 'photo-feed.module.css');
  assert.match(engage, /<RowMenu large name=\{focused\.title\} items=\{\[\{ key: "photo", label: "사진 올리기"/u);
  assert.match(engage, /const photoMenu = focused\?\.type === "photo" && focused\.status === "OPEN" && state\.approved \?/u, 'only while photos are taken, and only for someone who may send one');
  assert.match(feed, /question="이 사진을 올릴까요\?"/u);
  assert.match(feed, /photo\.status === "APPROVED" && photo\.fileId/u, 'the owner kept the approval: nothing unapproved is drawn');
  assert.match(feed, /운영자가 확인하고 있습니다/u, 'and the sender is told where it stands');
  assert.match(feedCss, /--photo: clamp\(240px, calc\(100svh - var\(--around\)\), 500px\);/u, 'the photo, its words and the dots fit one screen');
  assert.match(feedCss, /\.frame \{[^}]*height: var\(--photo\);/su);
  assert.match(feedCss, /\.frame img \{[^}]*object-fit: cover;/su);
  assert.match(engage, /setPhotoSelected\(\(current\) => \(\{ \.\.\.current, \[photo\.moduleKey\]: "" \}\)\);/u, 'a successful send clears the chosen photo');
  assert.match(engage, /Object\.values\(photoSelected\)\.some\(Boolean\)/u, 'an unsent chosen photo still guards leaving the screen');
  assert.match(engageCss, /\.moduleCard \.scoreChoice input \{[^}]*position: absolute;[^}]*inset: 0;[^}]*width: 100%;[^}]*height: 100%;/su, 'the radio fills its 52px cell');
  assert.match(engageCss, /@media \(max-width: 380px\) \{\s*\.moduleCard \.scoreChoice \{[^}]*flex-direction: column;/su);
  assert.match(engageCss, /\.moduleCard \.scoreChoice span \{ white-space: nowrap; \}/u);
});

test('Y7: nothing of the proposal stage is left in the product code', () => {
  for (const [name, source] of [['home', home], ['landing', landing], ['ticket', ticket], ['ticketCss', ticketCss], ['engage', engage], ['engageCss', engageCss], ['guide', guide], ['guideCss', guideCss]]) {
    assert.doesNotMatch(source, /PROPOSAL/u, name);
  }
});

test('Y7 review fixes: locked programs, back names, empty landmarks, :has fallback, photo name, notices, standalone ticket', () => {
  // M1/M2: a program row needs a ticket like the real screen and is ordered by its public status.
  assert.match(home, /\.\.\.\(typeof item\.status === "string" \? \{ status: item\.status \} : \{\}\)/u, 'the public status reaches the hub');
  // L1: the arrow is named after the screen it really returns to (hub, mobile ticket or home).
  assert.match(home, /activeTab === "play" \? "play" : activeTab === "qr" \|\| activeTab === "application" \? "ticket" : null/u);
  assert.match(home, /\{ name: "모바일 티켓", moved: "모바일 티켓으로" \}/u);
  // L2: no empty landmark when there is nothing to list.
  // Reopened 2026-12-16 (AD10): the home's 참가 메뉴 is the four fixed tiles, so even with every optional entry off it
  // never stands empty; the guide's link row exists only with its one link (AD1).
  const bare = renderComponent('../event/[slug]/home/AttendeeHomeLanding', {
    eventName: '검증 행사', hasTicket: false, keyvisual: null, defaultHomeBanner: 'neutral', slug: 'demo', onOpen() {},
    unavailable: ['notice', 'lucky', 'roulette', 'vote', 'stamp'], homeMenus: { hidden: ['notice', 'lucky', 'roulette', 'vote', 'stamp'] },
    homeStyle: { heroTitle: '', heroSubtitle: '', heroLayout: 'centered', textAlign: 'center', textTone: 'light', overlay: 'none', titleScale: 'normal', imageFocus: 'center' },
  });
  assert.equal(bare.querySelectorAll('nav[aria-label="참가 메뉴"]').length, 1);
  assert.ok(bare.querySelectorAll('nav[aria-label="참가 메뉴"] [data-home-tile]').length > 0, 'the menu landmark is never empty');
  assert.match(guide, /acceptingSignup && !recoveryBlocked \? \(\s*<nav className=\{styles\.guideLinks\} aria-label="행사 안내와 참여">\s*<ProductLink/u);
  // L3: the drawn radio dot replaces the native one only where :has() works.
  assert.match(engageCss, /@supports selector\(:has\(\*\)\) \{\s*\.moduleCard \.scoreChoice input \{ position: absolute;/u);
  // L4: the chosen photo's name never outlives the screen it was chosen on.
  assert.match(slug('engage', 'PhotoFeed.tsx'), /useEffect\(\(\) => \(\) => setNameRef\.current\(""\), \[\]\);/u);
  // L5: the no-ticket and failed screens use the same way back as the list and keep one link per destination.
  assert.equal((engage.match(/<AttendeeTopBar title="참여하기" href=\{backHref\} backLabel=\{backLabel\} \/>/gu) ?? []).length, 2);
  assert.match(engage, /const backLabel = fromPlay \? "참여하기로 돌아가기" : fromProgram \? "프로그램으로 돌아가기" : "참가자 홈으로 돌아가기";/u);
  assert.doesNotMatch(engage, /secondary=\{\{ label: "참가자 홈으로"/u, 'the header arrow is the way home; no second link to it');
  // L7: notices under the screen's h1 are h2 and the way to the guide stays under a non-empty list.
  assert.match(home, /<GuideNoticeList\s+notices=\{notices\}\s+headingLevel=\{2\}/u);
  // 2026-12-10: the notice list no longer ends in a guide link; the home's date·place line is that way.
  assert.doesNotMatch(home, /styles\.noticeMore/u);
  assert.match(slug('GuideNoticeList.tsx'), /const Heading = headingLevel === 2 \? "h2" : "h3";/u);
  // L8: the standalone ticket is "모바일 티켓" and its way back is the shared arrow.
  assert.match(slug('ticket', 'page.tsx'), /<AttendeeTopBar title="모바일 티켓" [^>]*backLabel="참가자 홈으로 돌아가기"/u);
  assert.doesNotMatch(slug('ticket', 'page.tsx'), /public-page-header|compact-wordmark|← 참가자 홈으로/u);
});
