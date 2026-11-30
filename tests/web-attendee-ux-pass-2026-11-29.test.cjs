"use strict";

// Attendee UX pass 2026-11-29: the ticketless engage screen has a way forward, the application's
// progress line reads as one line with a clear link, the consent block states retention honestly,
// and the home says "티켓 필요" once instead of under every entry.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const EVENT = "apps/web/app/event/[slug]";

test("engage without a ticket offers signup when intake is open and only the facts when it is closed", () => {
  const engage = read(`${EVENT}/engage/EngageClient.tsx`);
  assert.match(engage, /\| \{ kind: "missing"; eventName: string; signup: SignupAvailability \| null; contact: string \}/u);
  assert.match(engage, /signupAvailability\(\{ stage, registrationOpen: publicWorkspace\.registrationOpen === true/u, "the same availability the event page uses");
  assert.match(engage, /const signupOpen = state\.signup\?\.kind === "open";/u);
  assert.match(engage, /primary=\{\{ label: "참가 신청하기", href: registerHref \}\} secondary=\{\{ label: "참가자 홈으로", href: homeHref \}\}/u);
  assert.match(engage, /\{signupOpen && !recoveryBlocked \? <ProductLink variant="ghost" href=\{recoverHref\}>이미 신청했다면 내 티켓 다시 찾기<\/ProductLink> : null\}/u);
  // Closed: the reason and the organizer's contact, no signup button.
  assert.match(engage, /state\.signup && !signupOpen \? \(\s*<AttendeeStateMessage kind="info" title=\{state\.signup\.title\}>/u);
  assert.match(engage, /organizerContactLine\(contact\)/u);
});

test("the application progress line shares one size and the jump is a labelled underlined link", () => {
  const form = read(`${EVENT}/register/RegisterForm.tsx`);
  const css = read(`${EVENT}/register/register.module.css`);
  assert.match(form, /\{nextProgressStep\.label\}\{versionNeedsRefresh \? "" : " 칸으로 이동"\}/u);
  assert.doesNotMatch(form, /바로가기/u);
  const message = css.match(/\.progressMessage\s*\{[^}]*\}/su)[0];
  const jump = css.match(/\.progressJumpText\s*\{[^}]*\}/su)[0];
  for (const rule of ["font-size: var(--small)", "font-weight: 600"]) {
    assert.ok(message.includes(rule) && jump.includes(rule), `message and jump share ${rule}`);
  }
  assert.match(jump, /text-decoration:\s*underline/u);
  assert.match(css.match(/\.progressJump\s*\{[^}]*\}/su)[0], /min-height:\s*44px/u);
  // Nothing remaining hides the jump, as before.
  assert.match(form, /\{nextProgressStep \? \(/u);
});

test("the consent block points at the notice's own retention line and names who to ask", () => {
  const form = read(`${EVENT}/register/RegisterForm.tsx`);
  assert.doesNotMatch(form, /파기 기준은 행사 주최 측/u);
  assert.match(form, /consentText\.includes\("보유 기간"\) \? "보관 기간은 위 안내의 ‘보유 기간’에 적힌 대로입니다\." : "보관 기간은 주최 측이 정합니다\."/u);
  assert.doesNotMatch(form, /기간이 지나면 주최 측이 삭제를 처리/u);
  assert.match(form, /삭제 요청·보관 기간 문의: <strong>\{recoveryContact \|\| "행사 주최 측"\}<\/strong>/u);
  // No retention number is invented in the form; the default notice carries its own (server/consent-template.js).
  assert.doesNotMatch(form, /6개월|\d+일 (후|뒤)/u);
  const privacy = read("apps/web/app/privacy/page.tsx");
  assert.match(privacy, /파기는 주최 측이 요청하고 처리합니다/u, "the privacy draft says the same: the organizer deletes, nothing is automatic");
});

test("the home explains the lock once and keeps the words for assistive technology", () => {
  const landing = read(`${EVENT}/home/AttendeeHomeLanding.tsx`);
  // 2026-12-01: the one-line note above the menus became the heading of the ticket-only
  // list, so the explanation is still said once and still not repeated on every entry.
  assert.equal((landing.match(/티켓이 있으면 열려요/gu) ?? []).length, 1);
  assert.match(landing, /title="티켓이 있으면 열려요"/u);
  assert.doesNotMatch(landing, /<span className=\{L\.needTicket\}>/u);
  // Tiles, round icons and rows all take the same lock; the ticket-holding home is unchanged.
  assert.match(landing, /const needsTicket = \(menu: Menu\) => !hasTicket && NEEDS_TICKET\.has\(menu\.key\);/u);
  assert.match(landing, /const lock = needsTicket \?/u);
  assert.equal((landing.match(/\{menu\.label\}\{lock\}/gu) ?? []).length, 2);
});
