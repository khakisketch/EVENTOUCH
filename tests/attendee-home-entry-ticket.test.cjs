// The client kept the participant home at its initial simple shape: a QR is
// not handed to every participant, so the landing is the activity entries and
// the ticket opens from the first one. The entry QR stays on the ticket
// screen, where the desk actually scans it.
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

test("the landing is the simple entry list and prints no QR", () => {
  assert.match(landing, /<nav className=\{L\.menus\} aria-label="참가 메뉴">/u);
  // Preview and attendee use the same feature guard; legacy default order
  // and the mandatory ticket are exercised by web:home-menus:audit.
  assert.match(landing, /!unavailable\.includes\(menu\.key\)/u);
  assert.match(landing, /const ordered = \["qr", \.\.\.menuSettings\.order\]/u);
  // Ticket need reads on the corresponding entry (a lock, with the words for screen readers), not in a detached banner.
  assert.match(landing, /L\.lockIcon/u);
  assert.match(landing, /<span className="sr-only"> \(티켓 필요\)<\/span>/u);
  // No QR is drawn on the landing itself: an attendee without a ticket must
  // still see a complete home.
  assert.doesNotMatch(landing, /QRCode/u);
  assert.doesNotMatch(landing, /styles\.entryTicket/u);
  assert.doesNotMatch(landing, /내 입장 티켓/u);
});

test("the ticket stays one tap away in the first entry", () => {
  assert.match(landing, /\{ key: "qr", label: "모바일 티켓", category: "Utility" \}/u);
  assert.match(landing, /HOME_MENUS: Menu\[\] = \[\s*\{ key: "qr"/u);
  assert.match(landing, /onOpen=\{onOpen \? \(\) => onOpen\(menu\.key\)/u);
  assert.match(landing, /onClick=\{\(\) => onOpen\?\.\("qr"\)\}/u, "the ticket card opens the ticket");
  assert.match(shell, /onOpen=\{openTab\}/u);
  // Reopened 2026-12-08 (Y7): "qr" and the compatibility "application" are the same ticket; the latter opens the folded application details.
  assert.match(shell, /\(activeTab === "qr" \|\| activeTab === "application"\) && \(\s*<TicketView[\s\S]*?initialTicket=\{state\.ticketToken\}[\s\S]*?embedded[\s\S]*?signup=\{state\.signup\}[\s\S]*?openApplication=\{activeTab === "application"\}[\s\S]*?theme=\{\{ homeStyle: state\.homeStyle, keyvisual: state\.keyvisual, defaultHomeBanner: state\.defaultHomeBanner, accent: state\.accent \}\}/u,
    "the home's ticket wears the published theme, like the standalone /ticket");
  // The ticket itself is unchanged: the desk scans the QR on that screen.
  assert.match(ticketView, /<QRCode value=\{state\.ticket\} size=\{220\} \/>/u);
});

test("ticket need reads on the entry itself while additional paths may scroll", () => {
  assert.match(landing, /hasTicket: boolean/u);
  assert.match(landing, /L\.lockIcon/u);
  assert.match(landing, /티켓 필요/u);
  // Reopened 2026-11-29: no per-entry "티켓 필요" text; one line above the menus says it once.
  assert.doesNotMatch(landing, /L\.needTicket/u);
  // Reopened 2026-12-01: the note above the menus became the heading of the ticket-only
  // list; the per-entry words stay in the accessible name.
  assert.match(landing, /title="티켓이 있으면 열려요"/u);
  assert.match(landing, /const lockedMenus = entries\.filter\(needsTicket\);/u);
  assert.doesNotMatch(landing, /티켓이 있어야 쓸 수 있습니다/u);
  assert.doesNotMatch(landing, /styles\.ticketNeeded/u);
  assert.doesNotMatch(landing, /티켓이 있어야 일부 기능/u);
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

test("a locked tile keeps its lock beside the label so a 320px tile wraps it instead of clipping it", () => {
  const css = read("apps/web/app/event/[slug]/home/home-layouts.module.css");
  assert.match(landing, /<span className=\{L\.tileCopy\}>\s*<span className=\{L\.tileLabel\}>\{menu\.label\}\{lock\}<\/span>/u);
  assert.match(landing, /<span className=\{L\.entryLabel\}>\{menu\.label\}\{lock\}<\/span>/u, "poster and photo layouts carry the same lock");
  assert.match(css, /\.tileCopy\s*\{[^}]*display:\s*grid[^}]*min-width:\s*0[^}]*white-space:\s*normal/su);
  assert.match(css, /\.lockIcon\s*\{[^}]*flex:\s*none/su);
});
