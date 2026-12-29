// Owner decision 2026-12-09 (시안 「참가자 홈 시안 4」): the landing shows what matters now (the
// 「지금 진행 중」 card and an open program) and the bottom capsule (AttendeeDock) leads on:
// 메뉴 · 티켓 · 참여하기 on the home, only ︿ and ✕ on the ticket. A QR is still never drawn on the
// landing; the entry QR stays on the ticket screen, where the desk actually scans it.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const landing = read("apps/web/app/event/[slug]/home/AttendeeHomeLanding.tsx");
const shell = read("apps/web/app/event/[slug]/home/HomeShell.tsx");
const ticketView = read("apps/web/app/event/[slug]/ticket/TicketView.tsx");

test("the landing is the plan's four menus, one to a line with its live word, and prints no QR", () => {
  // Owner decision 2026-12-10 (plan image: 행사 키비주얼 + 모바일 티켓 · 행사 안내 · 공지사항 · 프로그램).
  const stories = read("apps/web/app/event/[slug]/home/HomeStories.tsx");
  const tiles = read("apps/web/app/event/[slug]/home/HomeTiles.tsx");
  assert.match(landing, /<HomeTiles\b/u);
  // Owner 2026-12-23 (picture): the second tile is 행사 안내 (the date, place and timetable page), the fourth the 프로그램 page (the events).
  // The application stays folded under the ticket, so the ticket tile says its status when it is not a plain confirmed one.
  for (const label of ["모바일 티켓", "행사 안내", "공지사항", "프로그램"]) assert.match(tiles, new RegExp(`title="${label}"`, "u"));
  assert.doesNotMatch(tiles, /title="신청 정보"/u);
  assert.match(tiles, /href=\{`\$\{base\}\/program`\}/u);
  assert.match(tiles, /href=\{`\$\{base\}\$\{guideQuery\}`\}/u);
  assert.match(tiles, /const live = !preview && Boolean\(onOpen\) && Boolean\(slug\);/u, "the console's picture of the home opens nothing");
  assert.equal((tiles.match(/picture=\{!live\}/gu) ?? []).length, 4);
  // The ticket tile says in or out; the notices tile counts what is new (a new or edited notice) and opens the viewer.
  assert.match(landing, /if \(status === "입장 중"\) return \{ state: "in", label: "입장 중" \}/u);
  assert.match(landing, /if \(status === "입장 완료"\) return \{ state: "out", label: "퇴장" \}/u);
  assert.match(landing, /id: `notice:\$\{notice\.id \|\| notice\.title\}@\$\{notice\.at \?\? ""\}`/u);
  // 2026-12-10 (later the same day): the notices open as stories with the event as the account
  // (「원형 피드를 누르면 나오는 그것처럼」); with no notice the tile opens the empty notice screen.
  assert.match(tiles, /useNoticeViewer\(stories, seen, remember, \{/u);
  assert.match(tiles, /onClick=\{\(button\) => \{ if \(stories\.length\) show\(button\); else onOpen\?\.\("notice"\); \}\}/u);
  assert.match(tiles, /\{viewer\}/u);
  // A story card leads with the notice's first picture, and the caption drops the pictures it already shows.
  assert.match(stories, /const image = richImageIds\(story\.body\)\[0\];/u);
  assert.match(stories, /const caption = story\.body\.replace\(IMAGE, ""\)\.trim\(\);/u);
  // No greeting, circles, schedule or 「지금」 card on the home any more.
  assert.doesNotMatch(landing, /<HomeStories\b|<Agenda\b|<SpotlightCard\b|data-home-hello/u);
  assert.doesNotMatch(landing, /statusChip|function Welcome/u);
  // Seen notices are remembered for the tab only, never on the device.
  assert.match(stories, /window\.sessionStorage\.getItem\(SEEN_PREFIX \+ slug\)/u);
  assert.doesNotMatch(stories, /localStorage/u);
  assert.doesNotMatch(tiles, /localStorage/u);
  assert.doesNotMatch(landing, /QRCode/u);
  assert.doesNotMatch(landing, /styles\.entryTicket/u);
  assert.doesNotMatch(landing, /내 입장 티켓/u);
});

test("the ticket is one tap away on the home's first tile", () => {
  assert.match(landing, /\{ key: "qr", label: "모바일 티켓", category: "Utility" \}/u);
  assert.match(shell, /onOpen=\{openTab\}/u);
  // Reopened 2026-12-08 (Y7): "qr" and the compatibility "application" are the same ticket; the latter opens the folded application details.
  assert.match(shell, /\(activeTab === "qr" \|\| activeTab === "application"\) && \(\s*<TicketView\s*sample=\{Boolean\(state\.preview\)\}[\s\S]*?initialTicket=\{state\.ticketToken\}[\s\S]*?docked[\s\S]*?signup=\{state\.signup\}[\s\S]*?openApplication=\{activeTab === "application"\}[\s\S]*?theme=\{\{ homeStyle: state\.homeStyle, keyvisual: state\.keyvisual, defaultHomeBanner: state\.defaultHomeBanner, accent: state\.accent \}\}/u,
    "the home's ticket wears the published theme, like the standalone /ticket");
  // The ticket itself is unchanged: the desk scans the QR on that screen.
  assert.match(ticketView, /<QRCode value=\{state\.ticket\} size=\{220\} \/>/u);
  // Inside the home nothing is drawn over the ticket's lower edge (no 참여하기 bar).
  assert.match(ticketView, /\{docked \? null : <BottomAction label="다음 행동"/u);
});

test("no bottom capsule: every screen, the ticket too, leaves by the ← at the top", () => {
  // Owner 2026-12-11: the ticket's 「︿ 위로 올리면 메뉴 | ✕」 capsule was in the way; the home's four tiles are the menu.
  assert.doesNotMatch(shell, /AttendeeDock|dockMode/u);
  // 2026-12-29: a roulette's screen is named after that roulette; every other screen after its menu.
  assert.match(shell, /const screenTitle = shownWheelLook\?\.title \|\| shownWheel\?\.name \|\| activeMenu\?\.label;/u);
  assert.match(shell, /<AttendeeTopBar title=\{screenTitle \?\? state\.eventName\} titleId=\{SCREEN_TITLE\} backLabel=\{`\$\{backTarget\.moved\} 돌아가기`\} onBack=\{returnToMenu\} \/>/u);
  assert.match(read("apps/web/app/event/[slug]/home/HomeHero.tsx"), /data-home-guide=""/u);
  assert.match(shell, /hasTicket=\{state\.hasTicket && Boolean\(state\.ticketToken\)\}/u);
});

test("an attendee without a ticket is told how to get one", () => {
  // Reopened 2026-11-24: the boundary is the browser that registered, not the tab (the signup cookie reopens it).
  assert.match(shell, /이 브라우저에서 티켓을 찾지 못했습니다\./u);
  assert.match(shell, /noTicketHereNote\(organizerContact\)/u);
  assert.doesNotMatch(shell, /브라우저 탭/u);
  assert.match(shell, /행사 안내 보기/u);
  assert.doesNotMatch(shell, /행사 안내 확인/u);
  assert.match(shell, /처음 신청하기/u);
  assert.match(shell, /\{canApply \? \(\s*<ProductLink className="button button-secondary" href=\{`\/event\/\$\{encodeURIComponent\(slug\)\}\/register`\}>/u, 'closed intake offers no apply link');
  assert.match(shell, /\/register/u);
});

test("the ticket bearer still lives in tab memory only", () => {
  // The token is read from tab memory and kept in the shell's state; it is
  // never written to persistent storage.
  // Reopened 2026-11-20: the tab bearer is read through lib/attendee-ticket-storage (one key for home, ticket and engage).
  // Reopened 2026-11-30: home and engage run the tab/URL/storage steps through lib/attendee-ticket-intake; ticket/TicketView keeps its own contract.
  const intake = read("apps/web/lib/attendee-ticket-intake.ts");
  assert.match(shell, /import \{ consumeTicketIntake, fetchAttendeeTicket, forgetRefusedTicket, settleVerifiedTicket \} from "\.\.\/\.\.\/\.\.\/\.\.\/lib\/attendee-ticket-intake"/u);
  assert.match(shell, /consumeTicketIntake\(slug, ticketRef\.current\)/u);
  assert.match(intake, /import \{ clearStoredTicket, readStoredTicket, storeTicket \} from "\.\/attendee-ticket-storage"/u);
  assert.match(read("apps/web/lib/attendee-ticket-storage.ts"), /window\.sessionStorage\.getItem\(TICKET_STORAGE_PREFIX \+ slug\)/u);
  assert.doesNotMatch(shell, /window\.sessionStorage/u);
  assert.doesNotMatch(intake, /window\.sessionStorage|localStorage/u);
  // A rejected link and an explicit session selection must take precedence
  // over the old tab bearer; the normal path retains the same order.
  assert.match(intake, /const ticket = rejected \? REJECTED_TICKET_BEARER : explicitSession \? "" : fromLink \|\| getAllowedTicketForTab\(slug\) \|\| currentTicket \|\| \(storageUsable \? readStoredTicket\(slug\) : ""\)/u);
  assert.match(shell, /const resolvedTicket = ticket \|\| text\(ticketData\.participant\.ticket\)/u);
  assert.match(shell, /ticketToken: resolvedTicket/u);
  assert.match(shell, /ticketRef\.current = resolvedTicket/u);
  assert.match(shell, /ticketSlugRef\.current !== slug/u);
  assert.doesNotMatch(shell, /localStorage/u);
  assert.doesNotMatch(ticketView, /localStorage\./u);
});

