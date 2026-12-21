'use strict';

// Slice-1 contract for apps/web: the browser talks to the new app's own
// origin under /api/* only, and the public event page reads the existing
// public projection. These are static source assertions on purpose: they pin
// the migration seam without booting Next.js inside the suite. Live rendering
// of the slice is verified against the demo servers outside the suite
// (evidence under /tmp/opencode/eventouch-captures/web-slice1-*.png).

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps', 'web');

function read(rel) {
  return fs.readFileSync(path.join(WEB, rel), 'utf8');
}

function readSurfaceModules(rel) {
  const directory = path.join(WEB, rel);
  return fs.readdirSync(directory, { recursive: true })
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .sort()
    .map((file) => fs.readFileSync(path.join(directory, file), 'utf8'))
    .join('\n');
}

test('web-proxy-keeps-the-same-origin-api-contract', () => {
  const config = read('next.config.ts');
  assert.match(config, /source:\s*"\/api\/:path\*"/);
  assert.match(config, /destination:.*\/api\/:path\*/);
  assert.match(config, /EVENTOUCH_API_URL/);
  assert.doesNotMatch(config, /http:\/\/127\.0\.0\.1:8776\/[^a]/);
});

test('web-event-page-reads-the-public-projection-and-handles-unknown-slugs', () => {
  const page = read('app/event/[slug]/page.tsx');
  assert.match(page, /\/api\/public\/events\//);
  assert.match(page, /notFound\(\)/);
  assert.match(page, /cache:\s*"no-store"/);
  assert.doesNotMatch(page, /\/api\/events\/\$\{/);
});

test('web-slice-does-not-take-over-writes', () => {
  const sources = ['app/page.tsx', 'app/event/[slug]/page.tsx', 'app/event/[slug]/not-found.tsx']
    .map(read)
    .join('\n');
  assert.doesNotMatch(sources, /method:\s*"POST"/i);
  assert.doesNotMatch(sources, /\/commands/);
});

test('web-service-entry-sends-everyone-through-the-shared-login', () => {
  // Attendees arrive by event link, never here; operators get one door.
  const home = read('app/page.tsx');
  assert.match(home, /\/login/);
  assert.match(home, /\/staff/);
  assert.match(home, /\/console/);
  assert.match(home, /행사 링크/);
  assert.match(home, /앱 설치 없이/);
  assert.doesNotMatch(home, /\/commands/);
  assert.doesNotMatch(home, /localStorage/);
  assert.doesNotMatch(home, /sessionStorage/);
  // SaaS landing (B): email-only inquiry, no form storage, policy notice. Reopened 2026-11-25
  // (owner): the inquiry is a dialog form that hands its answers to the visitor's mail app;
  // the site itself still stores and posts nothing.
  const inquiry = read('app/LandingInquiry.tsx');
  assert.match(inquiry, /supportMailto\(SUBJECT\)/);
  assert.doesNotMatch(inquiry, /fetch\(|\/commands|\/api\/|localStorage|sessionStorage/);
  assert.match(inquiry, /입력한 내용은 이 사이트에 저장되지 않습니다/);
  assert.match(home, /<LandingInquiry /);
  // Persuade hierarchy: the hero asks for inquiry, login stays a utility.
  assert.match(home, /도입 문의하기/);
  assert.match(home, /styles\.loginLink/);
  // Honest messaging claim plus real product evidence, not mockups. The
  // evidence set carries the operating flow: console, attendee, staff, report.
  assert.match(home, /실제 발송은 발송 연결과 발신번호가 준비된 경우에만 시도/);
  assert.match(home, /모의 발송이나 미연동 상태에서는 실제로 전달되지 않/);
  assert.match(home, /화면 구성 예시/);
  // Reopened 2026-11-25 (hero 가안): the hero is one still scene (live count + ticket); no tab-driven preview.
  assert.match(home, /<ProductPreview variant="live" \/>/);
  // Reopened 2026-11-25 (직접 눌러 보는 섹션): the journey previews gave way to the hands-on check-in phones.
  const playSource = read('app/LandingPlay.tsx');
  for (const variant of ['ticket', 'staff']) {
    assert.match(playSource, new RegExp(`<ProductPreview variant="${variant}"`));
  }

  // Auth lookup must not block public content; it has a deadline and fallback.
  assert.match(home, /AbortController/);
  assert.match(home, /4000/);
  // Header login and FAQ interactions remain accessible at touch size.
  const landingCss = read('app/landing.module.css');
  assert.match(landingCss, /\.loginLink\s*\{[^}]*min-height:\s*44px/s);
  assert.match(landingCss, /\.faqItem summary:focus-visible/);
  assert.match(landingCss, /prefers-reduced-motion/);
});

test('web-registration-posts-to-the-public-signup-contract', () => {
  const form = read('app/event/[slug]/register/RegisterForm.tsx');
  assert.match(form, /\/api\/events\/.*\/signup/);
  assert.match(form, /formVersion/);
  assert.match(form, /commandId/);
  assert.match(form, /consent/);
  const page = read('app/event/[slug]/register/page.tsx');
  assert.match(page, /registrationOpen/);
  assert.match(page, /publishedVersion/);
});

test('web-attendee-verification-precedes-signup-and-recovery-without-accounts', () => {
  // Verified-only events prove phone possession before signup; the grant is
  // bound to the exact digits and dies when the number is edited.
  const form = read('app/event/[slug]/register/RegisterForm.tsx');
  assert.match(form, /verificationRequired/);
  assert.match(form, /verification\/request/);
  assert.match(form, /verification\/confirm/);
  assert.match(form, /verificationGrant/);
  assert.match(form, /연락처 인증을 먼저 완료하세요/);
  assert.match(form, /verificationVersionRef\.current \+= 1/);
  assert.match(form, /setGrant\(""\)/);
  // Readiness is stated before submission, not discovered through it; the
  // sent code is confirmed with its window and a resend path.
  assert.match(form, /인증을 마쳐야 신청할 수 있습니다/);
  // The phone field precedes the request action; submission directs the
  // attendee back to the verification panel until the grant is obtained.
  assert.ok(form.indexOf('{fields.map(renderField)}') < form.indexOf('id="verification-panel"'));
  assert.match(form, /신청하려면 위에서 연락처 인증을 완료하세요/);
  assert.match(form, /인증번호 다시 받기/);
  assert.match(form, /10분 안에 입력하세요/);
  assert.doesNotMatch(form, /localStorage/);
  assert.doesNotMatch(form, /sessionStorage/);
  const page = read('app/event/[slug]/register/page.tsx');
  assert.match(page, /verificationRequired/);
  assert.match(page, /이미 신청했다면 내 티켓 찾기/);
  // Reopened 2026-11-24: the closed page names its own reason (see web-public-registration-stage-gate).
  assert.match(page, /availability\.title/);
  assert.match(page, /loadVerificationMode/);
  assert.match(page, /VerificationUnavailable/);
  const unavailable = read('app/event/[slug]/VerificationUnavailable.tsx');
  // The attendee is told what cannot be done, not which transport sits behind it ("모의 발송", "문자 발송 설정").
  assert.match(unavailable, /인증 문자를 보낼 수 없어 연락처 확인을 마칠 수 없습니다/);
  assert.doesNotMatch(unavailable, /모의 발송|문자 발송 설정|eyebrow/);
  // Recovery reconnects by verified number; the session cookie set by the
  // server does the rest. No account, no stored secret on the device.
  const recover = read('app/event/[slug]/ticket/recover/RecoverForm.tsx');
  assert.match(recover, /verification\/request/);
  assert.match(recover, /verification\/confirm/);
  assert.match(recover, /RECOVER/);
  assert.match(recover, /\/ticket/);
  assert.match(recover, /인증번호 다시 받기/);
  assert.match(recover, /setSent\(false\)/);
  assert.doesNotMatch(recover, /setPhone\(""\)/);
  assert.doesNotMatch(recover, /localStorage/);
  assert.doesNotMatch(recover, /sessionStorage/);
  const recoverPage = read('app/event/[slug]/ticket/recover/page.tsx');
  assert.match(recoverPage, /RecoverForm/);
  // The ticket screen falls back to the session when the tab holds no
  // bearer, and points home instead of dead-ending. Recovery entries stay
  // but step aside with device + operator guidance where no SMS code can
  // arrive (mock/none transports).
  const view = read('app/event/[slug]/ticket/TicketView.tsx');
  assert.match(view, /ticket\/recover/);
  assert.match(view, /연락처 인증으로 티켓 다시 찾기/);
  assert.match(view, /신청 연락처 인증으로 다시 연결/);
  // Reopened 2026-11-24: the boundary is the browser that registered, not the tab (see attendee-guidance.ts).
  assert.match(view, /noTicketHereNote\(organizerContact\)/);
  assert.match(read('app/event/[slug]/attendee-guidance.ts'), /같은 브라우저에서 열어 주세요/);
  // The recovery note stays a quiet footnote; the wording changed with it.
  assert.match(view, /이 브라우저에서는 티켓을 다시 열 수 있습니다/);
  const event = read('app/event/[slug]/page.tsx');
  // 표현 고정 갱신(2026-10-25 외부 대면 마감): 조건+행동 한 레이블의 가운데점
  // 제거. ux-copy — 같은 단어, 390px 줄바꿈 noise 감소. 동작 계약 변경 없음.
  assert.match(event, /이미 신청했다면 내 티켓 찾기/);
  assert.match(event, /참가자 홈/);
  const home = read('app/event/[slug]/home/page.tsx');
  assert.match(home, /HomeShell/);
  // Detail components may be extracted without changing this surface's
  // API/bearer contracts. Rendering and navigation have separate live audits.
  const shell = readSurfaceModules('app/event/[slug]/home');
  assert.match(shell, /lucky\.assign/);
  assert.match(shell, /roulette\.spin/);
  assert.match(shell, /vote\.ranked/);
  // Same tab-scoped bearer contract as the ticket screen: sessionStorage is
  // allowed, localStorage is not, and the bearer travels in the header.
  assert.match(shell, /authorization:\s*`Bearer /);
  assert.match(shell, /sessionStorage/);
  assert.doesNotMatch(shell, /localStorage/);
  assert.match(shell, /history\.replaceState/);
  assert.match(shell, /\/ticket\/recover/);
  assert.match(shell, /\/commands/);
  // The phone screenshot, not the slide's explanatory bars, is the visual
  // reference. Keep every destination; rendered layout and home/detail
  // separation are verified in the browser rather than pinning slide labels.
  assert.match(shell, /참가자 개인 QR|모바일 티켓/);
  // One name per feature (2026-12-16): the plan's names live in the one label table the home, the hub and the headers read.
  const names = read('lib/attendee-home-extras.ts');
  assert.match(names, /lucky: "럭키드로우"/);
  assert.match(names, /roulette: "룰렛 이벤트"/);
  assert.match(names, /vote: "투표\/설문"/);
  assert.match(names, /stamp: "스탬프 투어"/);
  assert.match(shell, /PLAY_ROWS/);
  // Detail behavior consumes real independent operator settings, not a
  // hardcoded wheel or stage-program gate. Visual fidelity is rendered QA,
  // not a pin on an English title or implementation-specific CSS class.
  assert.match(shell, /rouletteView/);
  assert.match(shell, /voteConfig/);
  assert.match(shell, /pickCount/);
  assert.match(shell, /prizes/);
});

test('web-attendee-home-command-contracts', () => {
  const repoRead = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const commands = repoRead('server/commands/attendee-experience.js');
  assert.match(commands, /lucky\.assign/);
  assert.match(commands, /roulette\.spin/);
  assert.match(commands, /vote\.ranked/);
  assert.match(commands, /team\.save/);
  assert.match(commands, /draw\.program\.save/);
  assert.match(commands, /draw\.program\.run/);
  assert.match(commands, /luckyNumbers/);
  assert.match(commands, /rouletteResults/);
  assert.match(commands, /drawPrograms/);
  // Program runs mirror into the linked draw module's published history so
  // the venue display shows the same result without a second publish step.
  assert.match(commands, /drawHistory/);
  assert.match(commands, /published: true/);
  // Mobile roulette is configured independently of stage draw programs.
  assert.match(commands, /roulette\.config\.save/);
  assert.match(commands, /vote\.config\.save/);
  assert.match(commands, /특정 시간에 운영됩니다/);
  const results = repoRead('server/commands/content-results.js');
  assert.match(results, /럭키번호/);
  assert.match(results, /\/home\?ticket=/);
  const domain = repoRead('server/commands/domain.js');
  assert.match(domain, /attendee-experience/);
  assert.match(domain, /attendeeExperience\.COMMANDS/);
  assert.match(domain, /attendeeExperience\.GUEST_COMMANDS/);
  const projection = repoRead('server/public-events.js');
  assert.match(projection, /teams/);
  assert.match(projection, /voteCounts/);
  assert.match(projection, /drawPrograms/);
  assert.match(projection, /roulette/);
  assert.match(projection, /rouletteView/);
  assert.match(projection, /voteConfig/);
  assert.match(projection, /lucky/);
  const draws = readSurfaceModules('app/console/events/[id]/draws');
  assert.match(draws, /team\.save/);
  assert.match(draws, /draw\.program\.save/);
  assert.match(draws, /draw\.program\.run/);
  // MC touch now selects the screen in the draw's own transaction/receipt,
  // rather than committing a prize before a separate display request.
  assert.match(draws, /showOnScreen:\s*true/);
  assert.match(draws, /vote\.config\.save/);
  assert.match(draws, /roulette\.config\.save/);
  assert.match(draws, /lucky\.preassign/);
  assert.match(draws, /reward\.assign/);
  assert.match(draws, /\/commands/);
  const board = readSurfaceModules('app/screen/[slug]');
  assert.match(board, /drawHistory/);
  assert.match(board, /luckyNumber/);
  assert.match(board, /COMPANY/);
  const messaging = readMessageWorkspaceSource();
  assert.match(messaging, /럭키번호/);
  // The rail renders registry destinations, not literal duplicate routes.
  const shellNav = read('app/console/ConsoleShell.tsx');
  assert.match(shellNav, /group\.items\.filter\(\(id\) => isPageVisible\(id\) && matchesEventMenu/);
  // Reopened 2026-11-21 (참가자 화면 허브): see railLabel().
  assert.match(shellNav, /railLabel\(pageId\)/);
  assert.match(shellNav, /consolePageHref\(pageId, eventId/);
  const navigation = read('app/console/console-navigation.ts');
  // v1.2 (2026-12-17): the draws screen is the 무대 진행 tab of 럭키드로우; the route table (EVENT_PAGE_PATHS) is the one place of the addresses.
  assert.match(navigation, /draws: \{ label: "무대 진행"/);
  assert.match(navigation, /^  draws: "draws",$/m);
  assert.match(navigation, /return rest \? `\$\{base\}\/\$\{rest\}` : base;/);
  const staff = readSurfaceModules('app/staff');
  assert.match(staff, /reward\.lookup/);
  assert.match(staff, /reward\.collect/);
  assert.doesNotMatch(staff, /workspaceRewards\.filter/);
});

test('web-ticket-keeps-the-bearer-out-of-history-and-persistent-storage', () => {
  const view = read('app/event/[slug]/ticket/TicketView.tsx');
  assert.match(view, /authorization:\s*`Bearer /);
  assert.match(view, /history\.replaceState/);
  // The bearer survives a venue refresh in the tab session only; it must
  // never land in persistent storage or outlive the tab.
  assert.match(view, /sessionStorage/);
  assert.doesNotMatch(view, /localStorage/);
  // The QR encodes the same raw token the staff scanners accept.
  assert.match(view, /<QRCode value=\{[^}]*ticket[^}]*\}/);
  // An unusable ticket never reads as confirmed; a transient lookup failure
  // retries with the stored bearer instead of dead-ending.
  assert.match(view, /결제 확인 필요/);
  assert.match(view, /setReloadTick/);
  // A submitted application reads as a receipt with next steps, never as a
  // broken ticket; the usable ticket links onward to participation.
  assert.match(view, /신청이 접수되었습니다/);
  assert.match(view, /대기 명단에 등록되어 있습니다/);
  // 2026-12-08 (Y7): the next step is the one 참여하기 hub, not a second list at /engage.
  assert.match(view, /label: "참여하기"/);
  assert.match(view, /\/home\?view=play/);
  // Reopened 2026-11-24: "이 브라우저에서 티켓을 찾지 못했습니다" (the browser is the boundary, see attendee-guidance).
  assert.match(view, /이 브라우저에서 티켓을 찾지 못했습니다/);
  // Entry tone follows usability, and the failure is announced.
  assert.match(view, /data-tone/);
  // Reopened 2026-11-20: the failure is an AttendeeStateMessage (error kind announces as role=alert).
  assert.match(view, /<AttendeeStateMessage kind="error"/);
});

test('web-staff-uses-session-bootstrap-and-server-checked-commands', () => {
  const login = read('app/login/LoginForm.tsx');
  assert.match(login, /\/api\/auth\/login/);
  assert.doesNotMatch(login, /localStorage/);
  assert.doesNotMatch(login, /sessionStorage/);
  // The shared login honors a validated return destination and keeps
  // STAFF on the assignment hub instead of the operator console.
  assert.match(login, /safeNextPath/);
  assert.match(login, /\/staff/);
  assert.match(login, /\/console/);
  const guard = read('app/auth-redirect.ts');
  assert.match(guard, /safeNextPath/);
  assert.match(guard, /\/login\?next=/);
  const hub = read('app/staff/StaffHub.tsx');
  const staffBootstrap = read('app/staff/staff-bootstrap.ts');
  assert.match(staffBootstrap, /operatorFetch\("\/api\/bootstrap"/);
  assert.match(hub, /readStaffBootstrap\(controller\)/);
  assert.match(hub, /\/staff\/events\//);
  assert.doesNotMatch(hub, /\/commands/);
  assert.doesNotMatch(hub, /localStorage/);
  assert.doesNotMatch(hub, /sessionStorage/);
  // The failed-state retry actually refetches instead of idling on loading.
  assert.match(hub, /setReloadTick\(\(tick\) => tick \+ 1\)/);
  const work = read('app/staff/StaffEventWork.tsx');
  assert.match(work, /readStaffBootstrap\(controller, signal(?:\)|, )/);
  assert.match(work, /\/commands/);
  assert.match(work, /check\.scan/);
  assert.match(work, /assignmentId/);
  // No ticket bearer may be persisted on the device.
  assert.doesNotMatch(work, /localStorage/);
  assert.doesNotMatch(work, /sessionStorage/);
  // A valid mis-scan is corrected where it happened: the latest record of
  // this session carries a reason-backed correction; the server still owns
  // desk scope and authorship.
  assert.match(work, /check\.correct/);
  assert.match(work, /정정 사유/);
  assert.match(work, /최신 기록 정정/);
  assert.match(work, /correctableCheck/);
  // SELF booth codes are scannable QR with a copy path, not bare text.
  assert.match(work, /react-qr-code/);
  assert.match(work, /ET:BOOTH:/);
  assert.match(work, /코드 복사/);
});

test('web-camera-scan-degrades-to-manual-entry-without-a-camera', () => {
  // Shared by staff check-in and participant booth stamping.
  const scanner = read('app/CameraScan.tsx');
  // Guarded access: never crash where getUserMedia is missing or denied.
  assert.match(scanner, /navigator\.mediaDevices/);
  assert.match(scanner, /getUserMedia/);
  assert.match(scanner, /직접 입력/);
  // Decoded strings go through the same server-checked submit, never a
  // local decision.
  assert.match(scanner, /onDetected/);
  assert.doesNotMatch(scanner, /fetch\(/);
  const console_ = read('app/staff/StaffEventWork.tsx');
  assert.match(console_, /CameraScan/);
  assert.match(console_, /submitTicket\(code\)/);
});

test('web-display-polls-public-content-and-never-blanks-on-a-drop', () => {
  const board = read('app/screen/[slug]/DisplayBoard.tsx');
  assert.match(board, /\/api\/public\/events\//);
  assert.match(board, /set(?:Interval|Timeout)/);
  // MC-touch freshness is checked by the live workflow, not the retired
  // literal five-second cadence. Either timer implementation may be used.
  // A failed poll keeps the last good frame; only the first load may fail.
  assert.match(board, /prev\.kind === "ready"/);
  assert.doesNotMatch(board, /localStorage/);
  assert.doesNotMatch(board, /sessionStorage/);
});

test('web-console-home-reads-bootstrap-before-any-write-paths', () => {
  const login = read('app/login/LoginForm.tsx');
  assert.match(login, /\/staff/);
  assert.match(login, /\/console/);
  // Accounts are invitation-only. A forgotten password goes through the
  // holder's verified-email self-service first ("이메일+수동 예외"); holders
  // with no proven channel stay on the organization owner and the separately
  // decided manual process.
  assert.match(login, /조직 관리자에게 재설정을 요청/);
  assert.match(login, /이메일로 직접 재설정/);
  const home = read('app/console/ConsoleHome.tsx');
  // Home reads the lightweight directory (never the full bootstrap, never
  // local storage); event creation stays the only write.
  assert.match(home, /\/api\/console\/directory/);
  assert.doesNotMatch(home, /\/api\/bootstrap/);
  assert.doesNotMatch(home, /localStorage/);
  assert.doesNotMatch(home, /sessionStorage/);
  // Event creation is the only write on the home and goes through the
  // idempotent organisation endpoint via the dialog.
  const dialog = read('app/console/CreateEventDialog.tsx');
  assert.match(dialog, /\/api\/events/);
  assert.match(dialog, /commandId/);
  assert.doesNotMatch(dialog, /localStorage/);
  assert.doesNotMatch(dialog, /sessionStorage/);
  const overview = read('app/console/events/[id]/EventOverview.tsx');
  assert.doesNotMatch(overview, /localStorage/);
  assert.doesNotMatch(overview, /sessionStorage/);
});

test('web-console-home-is-a-card-grid-with-a-calendar-date-filter', () => {
  const home = read('app/console/ConsoleHome.tsx');
  assert.doesNotMatch(home, /먼저 확인/);
  // The header is one registry heading plus the create trigger; the
  // schedule order needs no visible explainer above the filters. The H1
  // comes from the ConsolePage registry (this file owns no heading).
  assert.doesNotMatch(home, /오늘과 가까운 일정부터/);
  // V3.3 V14: 새 행사 만들기 is the page header's primary action (ConsolePage headerActions); the file still owns no heading.
  assert.match(home, /<ConsolePage pageId="events" headerActions=\{headerCreate\}/);
  assert.doesNotMatch(home, /<ConsolePageHeader\b|<h1\b/);
  // Keep one page heading, a visible result count near the list, and a
  // screen-reader status announcement without adding a second live region.
  assert.doesNotMatch(home, /aria-live/);
  assert.match(home, /className="sr-only" role="status"/);
  assert.match(home, /date: typeof event\.date/);
  assert.match(home, /start: typeof event\.start/);
  assert.match(home, /event\.date > todayKey/);
  assert.match(home, /eventRecency/);
  // Past dates use the same D arithmetic as future ones (D-70 / D+3), so a
  // past date beside an active stage never reads as a contradiction.
  assert.match(home, /return `D\+\$\{days\}`/);
  // A card with no date but a time says so instead of showing a bare clock
  // under 일정 미정.
  assert.match(home, /시간 \$\{time\}/);
  // B2: the running event is one dark card; the calendar draws chips per day and lists the picked day in a side panel.
  assert.match(home, /className=\{styles\.eventGrid\}/);
  assert.match(home, /className=\{styles\.eventRow\}/);
  assert.match(home, /className=\{styles\.liveCard\}/);
  assert.match(home, /styles\.dayCell/);
  assert.match(home, /selectedDate/);
  assert.match(home, /styles\.agenda\b/);
  // The four stable filters are ink-underline tabs with their counts.
  // Reopened 2026-11-20: the stage filter is CountTabs (role="group" aria-pressed buttons).
  assert.match(home, /<CountTabs\s+ariaLabel="진행 단계"/);
  assert.match(home, /value=\{filter\}\s+onChange=\{\(key\) => setFilter\(key as EventFilter\)\}/);
  assert.match(home, /FILTERS\.map\(\(item\) =>/);
  assert.match(home, /counts\[item\.id\]/);
  // V3.3 V14: no 승인 대기만 filter and no pending-based urgency. The count stays a directory summary
  // (never a client-side roster scan) and is shown as a quiet link on the row.
  assert.doesNotMatch(home, /승인 대기 있는 행사만|setNeedsWork|workFilter|b\.pending - a\.pending/);
  assert.match(home, /event\.pending > 0/);
  assert.match(home, /typeof event\.pending === "number" \? event\.pending : 0/);
  assert.doesNotMatch(home, /nextAction|승인 처리하기|현장 보기|이어서 만들기/);
  assert.match(home, /일정 미정/);
  // A recoverable connection failure restores shell navigation with the list.
  assert.match(home, /eventouch:shell-reload/);
  const shell = read('app/console/ConsoleShell.tsx');
  assert.match(shell, /eventouch:shell-reload/);
  // Only the rail's new-tab rows of an event without a public page say aria-disabled (a disabled row with its reason, no dead link; V3.3 V13).
  assert.equal((shell.match(/aria-disabled="true"/g) ?? []).length, 2); // 2026-12-21 owner: 메뉴를 codex 시안 8개로: the top bar's 참가자 페이지 열기 says it too
  assert.match(shell, /<button type="button" className="console-nav-item console-rail-open" aria-disabled="true"/);
  // One wordmark, one heading, one name: no breadcrumb bar, tagline,
  // footer line, or two-line operator identity competing above the work.
  assert.doesNotMatch(shell, /topbarLabel/);
  assert.doesNotMatch(shell, /console-topbar/);
  assert.doesNotMatch(shell, /console-footer/);
  assert.doesNotMatch(shell, /console-tagline/);
  assert.doesNotMatch(shell, /<small>\{roleLabel\}<\/small>/);
  assert.match(home, /aria-pressed=\{view === "cards"\}/);
  for (const label of ['전체', '준비 중', '진행 중', '종료·보관']) {
    assert.match(home, new RegExp(label));
  }
  assert.match(home, /className=\{styles\.eventRowMain\}/);
  assert.match(home, /className=\{styles\.eventDateTime\}/);
  // The approved directory summary leaves statistics in the event home.
  // Only a nonempty approval queue earns a small follow-up link. The count
  // rides the directory summary (server-counted), never a local scan.
  assert.doesNotMatch(home, /eventMetrics|등록 인원|현재 입장/);
  assert.match(home, /pending: typeof event\.pending === "number" \? event\.pending : 0/);
  assert.doesNotMatch(home, /countPending/);
  assert.match(home, /event\.pending > 0 \? \(\s*<>[\s\S]*?<ProductLink\s+className=\{styles\.rowAction\}/);
  const overview = read('app/console/events/[id]/EventOverview.tsx');
  assert.match(overview, /headingId="event-metrics-heading"/);
  assert.match(overview, /overview\.registered/);
  assert.match(overview, /overview\.everIn/);
  const eventCard = home.slice(home.indexOf('function EventRow('), home.indexOf('export default function ConsoleHome()'));
  assert.match(eventCard, /<ProductLink[\s\S]*className=\{styles\.eventRowOpen\}/);
  assert.match(eventCard, /href=\{`\/console\/events\/\$\{encodeURIComponent\(event\.id\)\}`\}/);
  assert.match(eventCard, /participants\?status=PENDING/);
  // The pending queue is its own link outside the overview link; no nested
  // anchors, no per-card duplicate, and no always-empty footer on the card.
  assert.doesNotMatch(eventCard, /<a\b/);
  assert.match(eventCard, /<\/ProductLink>[\s\S]*styles\.rowAction[\s\S]*?승인 대기/);
  assert.doesNotMatch(eventCard, /복제/);
  assert.doesNotMatch(home, /localStorage/);
  assert.doesNotMatch(home, /sessionStorage/);
  // The create dialog mounts the shared shell: creation focus rides nameRef
  // through initialFocusRef, Escape/backdrop/focus-return live centrally
  // with the busy gate, and in-flight writes still block fake cancels.
  const dialog = read('app/console/CreateEventDialog.tsx');
  assert.match(dialog, /<ConsoleDialog/);
  assert.match(dialog, /titleId="create-event-title"/);
  assert.match(dialog, /initialFocusRef=\{nameRef\}/);
  assert.match(dialog, /canClose=\{canClose\}/);
  assert.match(dialog, /busy=\{submitting \|\| clientSaving \|\| checkingResult\}/);
  assert.match(dialog, /disabled=\{submitting \|\| checkingResult\}/);
  const shellDialog = read('app/console/console-ui/ConsoleDialog.tsx');
  assert.match(shellDialog, /role="dialog"/);
  assert.match(shellDialog, /aria-modal=\{docked \? undefined : true\}/);
  assert.match(shellDialog, /event\.key === "Escape"/);
  assert.match(shellDialog, /event\.key !== "Tab"/);
  assert.match(shellDialog, /previouslyFocused/);
  assert.match(shellDialog, /initialFocusRef/);
  assert.doesNotMatch(dialog, /addEventListener\("keydown"/);
  assert.doesNotMatch(dialog, /document\.body\.style\.overflow/);
  // Escape/backdrop never fake-cancel an in-flight write.
  assert.match(dialog, /if \(submitGateRef\.current \|\| checkingResult\) return false/);
  const dialogCss = read('app/globals.css');
  assert.match(dialogCss, /\.dialog-backdrop/);
  assert.match(dialogCss, /\.dialog-actions/);
  const css = read('app/console/console-home.module.css');
  assert.doesNotMatch(css, /\.eventRecency/, 'V3.3: rows have no countdown column; today and tomorrow turn the date tile ink');
  assert.match(css, /\.eventDateTime/);
  assert.match(css, /\.eventRowMain/);
  assert.doesNotMatch(css, /\.eventCardTop/);
  assert.match(css, /\.eventRowOpen:focus-visible/);
  assert.match(css, /\.rowAction:focus-visible/);
  assert.match(css, /\.rowAction\s*\{[^}]*min-height:\s*44px/s);
  assert.match(css, /\.eventGrid/);
  assert.match(css, /\.dayCell/);
  // Korean titles wrap at word boundaries, never mid-syllable; unbreakable
  // strings still break so narrow cards never overflow.
  assert.match(css, /\.eventName\s*\{[^}]*word-break:\s*keep-all/s);
  assert.match(css, /\.eventRow\s*\{/, 'B2 rows are flat rows, not cards');
  // 2026-12-02 (V3.3 V14): the list is dark running-event cards plus full-width bordered rows (no card grid).
  assert.doesNotMatch(home, /cardGrid|EventCard/);
  assert.match(home, /className=\{styles\.liveCard\}/);
  assert.match(css, /\.liveCard\s*\{/);
  assert.doesNotMatch(css, /min-height: 40px/);
});

test('web-invite-accept-and-team-reset-cover-invitation-only-accounts', () => {
  // Invitation links are single-use bearers: the page reads public metadata
  // and never persists the token.
  const invite = read('app/invite/[token]/InviteAccept.tsx');
  assert.match(invite, /\/api\/auth\/invitations\/\$\{encodeURIComponent\(token\)\}\/accept/);
  assert.match(invite, /new-password/);
  assert.doesNotMatch(invite, /localStorage/);
  assert.doesNotMatch(invite, /sessionStorage/);
  const invitePage = read('app/invite/[token]/page.tsx');
  assert.match(invitePage, /\/api\/auth\/invitations\//);
  assert.doesNotMatch(invitePage, /localStorage/);
  // Password resets are owner-only, idempotent by command id, and revoke
  // other sessions; the UI gates on the same owner-only rule the server
  // enforces. team.manage grants no team writes anywhere, so the UI never
  // consults it; orgPermissions normalizes to [] when missing and only ever
  // explains. Reset and invite dialogs mount the shared shell with
  // caller-owned dismissal gates; focus mechanics live centrally.
  const team = read('app/console/team/TeamWorkspace.tsx');
  assert.match(team, /\/api\/auth\/accounts\/\$\{encodeURIComponent\(account\.id\)\}\/password/);
  assert.match(team, /commandId/);
  assert.doesNotMatch(team, /team\.manage/, "team.manage grants no team writes");
  assert.match(team, /orgPermissions: Array\.isArray\(account\.orgPermissions\)/u, "missing orgPermissions normalizes to []");
  assert.match(team, /const isOwner = role === "AGENCY" \|\| mine\?\.orgOwner === true;/u);
  assert.match(team, /const canManageTeam = isOwner;/u, "reset stays owner-only");
  assert.match(team, /<ConsoleDialog/);
  assert.match(team, /titleId="reset-title"/);
  assert.match(team, /titleId="invite-title"/);
  assert.match(team, /canClose=\{canCloseResetDialog\}/);
  assert.match(team, /canClose=\{canCloseInviteDialog\}/);
  // Invitation issuing moved in from the legacy app: agency-only create with
  // a once-shown link, pending list, and idempotent revoke.
  assert.match(team, /\/api\/auth\/invitations/);
  assert.match(team, /confirmsInvitation\(payload, data\)/);
  assert.match(team, /\/invite\/\$\{encodeURIComponent\(issuedToken\)\}/);
  assert.match(team, /초대 링크는 발급 시 한 번만 표시됩니다/);
  assert.match(team, /대기 중인 초대/);
  assert.match(team, /초대 철회/);
  assert.match(team, /\/revoke/);
  assert.doesNotMatch(team, /localStorage/);
  assert.doesNotMatch(team, /sessionStorage/);
  // Operations visibility is read-only: integration status from the health
  // probe, recent activity from scoped workspaces, login protection from the
  // agency-only security endpoint. Credentials are never entered on screen.
  const ops = read('app/console/team/OperationsPanels.tsx');
  assert.match(ops, /\/api\/health/);
  assert.match(ops, /\/api\/auth\/security/);
  assert.match(ops, /연동 상태/);
  assert.match(ops, /최근 활동/);
  assert.match(ops, /로그인 보호 상태/);
  assert.match(ops, /성공한 로그인은 기록하지 않으므로/);
  assert.match(ops, /이 화면에서는 입력하지 않습니다/);
  assert.doesNotMatch(ops, /localStorage/);
  assert.doesNotMatch(ops, /sessionStorage/);
  const shell = read('app/console/ConsoleShell.tsx');
  // Team lives behind the registry href, not a literal duplicate route.
  assert.match(shell, /consolePageHref\("team"\)/);
  const navigation = read('app/console/console-navigation.ts');
  assert.match(navigation, /team: \{ label: "팀·권한"/);
  assert.match(navigation, /case "team":/);
});

test('web-participant-status-goes-through-the-operator-command-path', () => {
  const list = read('app/console/events/[id]/participants/ParticipantList.tsx');
  assert.match(list, /participant\.status/);
  assert.match(list, /\/commands/);
  assert.match(list, /assignmentId|membership|canManage/);
  assert.doesNotMatch(list, /localStorage/);
  assert.doesNotMatch(list, /sessionStorage/);
  // Long lists stay findable; unknown server statuses never read as pending.
  assert.match(list, /이름·소속·연락처 검색/);
  assert.doesNotMatch(list, /전체 상태/, "the status select left the filter (2026-11-24); status tabs carry every status");
  assert.match(list, /상태 확인 필요/);
  assert.match(list, /다시 불러오기/);
  // Approval is explicit on pending rows, with identity on the row; only
  // cancellation asks twice. The full digits stay in exports, not on screen.
  // The overview approval CTA lands pre-filtered via ?status=.
  assert.match(list, /URLSearchParams\(window\.location\.search\)/);
  assert.match(list, /styles\.participantIdentity/);
  assert.match(read('app/console/events/[id]/participants/participants.module.css'), /\.participantIdentity(?:\s*,[^{}]*)?\s*\{/);
  assert.match(list, /maskPhone/);
  assert.match(list, /"승인"/);
  assert.match(list, /승인 중/);
  assert.match(list, /발급된 티켓은 무효화/);
  assert.match(list, /\*\*\*\*/);
  // Export stays client-side; import lives behind the management gate.
  assert.match(list, /participantExportFilename\(state\.eventName, "csv"\)/);
  assert.match(list, /<ImportWizard eventId=\{eventId\}/);
  // Group assignment and reward registration live on the rows, scoped to
  // the visible selection; both ride the command path.
  assert.match(list, /group\.assign/);
  assert.match(list, /reward\.create/);
  assert.match(list, /effectiveSelection/);
  assert.match(list, /그룹 지정/);
  assert.match(list, /경품 등록/);
  assert.doesNotMatch(list, /localStorage/);
  assert.doesNotMatch(list, /sessionStorage/);
});

test('web-booth-mode-and-map-editor-are-operations-owned', () => {
  const ops = read('app/console/events/[id]/operations/OperationsWorkspace.tsx');
  // Mode switching is explicit, acknowledges the direction, and blocks once
  // visits exist (server also refuses; the UI explains why).
  assert.match(ops, /booth\.mode/);
  assert.match(ops, /acknowledge:\s*true/);
  assert.match(ops, /방식을 바꿀 수 없습니다/);
  // Map editing normalizes placement to 0..1 and publishes through the
  // versioned commands.
  assert.match(ops, /booth\.map\.save/);
  assert.match(ops, /booth\.map\.publish/);
  assert.match(ops, /booth\.map\.unpublish/);
  assert.match(ops, /expectedDraftVersion/);
  assert.match(ops, /expectedPublishedVersion/);
  // Display output honours the same contract the public board reads, and
  // impossible choices are never offered.
  // Reopened 2026-11-20: the display picker and its command moved to 현장 모드.
  const live = read('app/console/events/[id]/live/LiveWorkspace.tsx') + read('app/console/events/[id]/live/LivePanes.tsx') + read('app/console/events/[id]/live/live-schedule.ts');
  assert.match(live, /display\.set/);
  assert.match(live, /행사장 화면 출력 선택/);
  assert.match(live, /module\.revealed/);
  assert.match(live, /module\.draws\[0\]/);
  assert.match(live, /payload\.drawId = drawId/);
  // The public page renders only the published map with its markers.
  const publicPage = read('app/event/[slug]/page.tsx');
  assert.match(publicPage, /source\.published/);
  assert.match(publicPage, /public-booth-map/);
  assert.match(publicPage, /mapPoint/);
  assert.doesNotMatch(publicPage, /boothMap\.draft/);
});

test('web-rewards-fulfil-on-the-command-path-with-honest-gift-status', () => {
  const rewards = read('app/console/events/[id]/rewards/RewardsWorkspace.tsx');
  assert.match(rewards, /reward\.fulfill/);
  assert.match(rewards, /reward\.cancel/);
  assert.match(rewards, /\/commands/);
  // GIFT fulfilment is a mock in v1: the status says NEEDS_CONNECTION, and
  // the UI prints the placeholder code instead of a real coupon.
  assert.match(rewards, /NEEDS_CONNECTION/);
  assert.match(rewards, /기프티콘 미연동/);
  assert.match(rewards, /기프티콘 지급\(모의\)/);
  assert.match(rewards, /v1/);
  // The irreversible payout confirms in place, in the console's one grammar.
  assert.match(rewards, /ConsoleConfirm/);
  assert.doesNotMatch(rewards, /window\.confirm/);
  assert.match(rewards, /eventouch:shell-reload/);
  assert.doesNotMatch(rewards, /localStorage/);
  assert.doesNotMatch(rewards, /sessionStorage/);
});

test('web-participant-import-maps-and-reviews-before-the-command-path', () => {
  const wizard = read('app/console/events/[id]/participants/import/ImportWizard.tsx');
  assert.match(wizard, /participant\.import/);
  assert.match(wizard, /\/commands/);
  assert.match(wizard, /commandId/);
  assert.match(wizard, /submittingRef/);
  assert.match(wizard, /1048576/);
  assert.match(wizard, /1,000/);
  assert.match(wizard, /양식 CSV/);
  assert.match(wizard, /EVENTOUCH_import_template\.csv/);
  assert.match(wizard, /동의 기록은 가져오기만으로 생성하지 않습니다/);
  // The wizard opens on the participants grant and names the missing grant
  // when it is absent; reads (steps, template, back link) never gate.
  assert.match(wizard, /canWriteImport/);
  assert.match(wizard, /canWriteEvent\(\s*\{\s*role: gate\.role, userId: gate\.userId, memberships: gate\.memberships, eventId\s*\},\s*"participant\.import"\s*\)/u);
  assert.match(wizard, /가져오기 권한이 없습니다/);
  assert.doesNotMatch(wizard, /localStorage/);
  assert.doesNotMatch(wizard, /sessionStorage/);
  // Excel workbooks are read in the browser (first sheet, header row) and
  // flow into the same column mapping and validation as CSV. The parser
  // loads lazily only for an actual Excel file: CSV/TXT/template flows
  // never pay for it, and no new dependency is added.
  assert.doesNotMatch(wizard, /from "xlsx"/, "no static xlsx import remains");
  assert.match(wizard, /await import\("xlsx"\)/u);
  assert.match(wizard, /parseWorkbook/);
  assert.match(wizard, /\.xlsx\?/);
});

test('web-messaging-uses-operator-commands-and-keeps-ticket-bearers-out-of-history', () => {
  const messaging = readMessageWorkspaceSource();
  assert.match(messaging, /template\.save/);
  assert.match(messaging, /message\.create/);
  assert.match(messaging, /message\.retry/);
  assert.match(messaging, /message\.sync/);
  assert.match(messaging, /message\.cancel/);
  assert.match(messaging, /\/api\/events\/\$\{encodeURIComponent\(eventId\)\}\/commands/);
  assert.match(messaging, /workspaces/);
  assert.match(messaging, /deliveries/);
  assert.match(messaging, /messageStatusLabel/);
  assert.match(messaging, /deliveryStatusLabel/);
  assert.match(messaging, /data\?\.field/);
  // Sending a campaign confirms in place (one grammar for irreversible
  // commands); the dialog close gates keep the shared canClose contract.
  assert.match(messaging, /ConsoleConfirm/);
  assert.doesNotMatch(messaging, /window\.confirm/);
  assert.doesNotMatch(messaging, /localStorage/);
  assert.doesNotMatch(messaging, /sessionStorage/);
  assert.doesNotMatch(messaging, /recipientSnapshot|ticketToken|Bearer /);
  // Recipient subsets stay selectable without scanning the full list; a
  // failed load recovers in place.
  assert.match(messaging, /이름·소속·연락처 검색/);
  assert.match(messaging, /visibleRecipients/);
  assert.match(messaging, /다시 불러오기/);
  // Visible add/remove preserves other views; explicit full clear is separate.
  // One tri-state native checkbox drives the visible set (check adds the
  // visible recipients by union, uncheck removes only them); the full clear
  // stays its own explicit control.
  assert.match(messaging, /필터 결과 \{visibleRecipients\.length\}명 모두 선택/u);
  assert.match(messaging, /node\.indeterminate = someVisibleSelected/u);
  assert.match(messaging, /setAllRecipients\(event\.target\.checked, visibleRecipients\)/u);
  assert.match(messaging, /id="recipient-clear-all"/);
  assert.match(messaging, /\[\.\.\.new Set\(\[\.\.\.current, \.\.\.ids\]\)\]/);
  assert.match(messaging, /eventouch:shell-reload/);
  // Unknown values never read as a concrete channel or status.
  assert.match(messaging, /채널 확인 필요/);
  assert.match(messaging, /상태 확인 필요/);
  // MMS carries a photo: channel option, JPEG upload under 200KB, file id on
  // the create payload, and the honest surcharge note. Bytes never travel
  // through the command path.
  assert.match(messaging, /MMS · 사진/);
  assert.match(messaging, /campaign-image/);
  assert.match(messaging, /imageFileId/);
  // Reopened 2026-11-24: the 200KB limit is now a constant and the photo is shrunk to it in the browser.
  assert.match(messaging, /MMS_IMAGE_MAX_BYTES = 200000/);
  assert.match(messaging, /fitImage\(file, MMS_IMAGE_MAX_BYTES, \{ requireJpeg: true \}\)/);
  assert.match(messaging, /별도 요금/);
});

test('web-console-shell-keeps-decided-navigation-and-clients-read-only', () => {
  const shell = read('app/console/ConsoleShell.tsx');
  const globalStyles = read('app/globals.css');
  assert.match(shell, /행사/);
  assert.match(shell, /고객사/);
  assert.match(shell, /nav/i);
  // In-place switching (rail C1, 2026-12-01): the current event reads as a card
  // (stage, name, date and venue, approvals waiting elsewhere) that opens the
  // switch list; the separate triage list is gone. The phone drawer shows the same card.
  // 2026-12-21 owner: 메뉴를 codex 시안 8개로: the event card left the rail (top bar), the drawer keeps its card.
  assert.match(shell, /console-event-card/);
  assert.match(shell, /nav-stage-dot/);
  // The stage reads as a dot with its label (visible on the expanded rail, text only for assistive tech when collapsed).
  assert.match(shell, /<span className="console-event-stage-label">\{stageLabel\(stage\)\}<\/span>/);
  assert.equal((shell.match(/\{renderEventCard\(\)\}/g) || []).length, 1, 'only the phone drawer draws the card now');
  assert.doesNotMatch(shell, /손봐야 할 행사|nav-triage|nav-event-pick|triage/);
  assert.match(shell, /pending=\{switcherPending\}/, 'the switch list carries the waiting counts');
  assert.match(shell, /nav-badge/);
  // The 행사 root link already lands on the list home, so no separate
  // view-all link competes with it.
  assert.doesNotMatch(shell, /전체 행사 보기/);
  // Content authoring and the reward desk are registry destinations inside
  // the event branch; the shell keeps badges, permissions and feature gates.
  const navigation = read('app/console/console-navigation.ts');
  // v1.2 (2026-12-17): the content row is named 공지사항 (행사 페이지 is the attendee home design row); addresses live in EVENT_PAGE_PATHS.
  assert.match(navigation, /content: \{ label: "공지사항", title: "공지사항"/);
  assert.match(navigation, /rewards: \{ label: "경품 지급"/);
  assert.match(navigation, /^  content: "content",$/m);
  assert.match(navigation, /^  rewards: "rewards",$/m);
  // Five hubs own the rail: the active hub expands its pages, the other four
  // stay one row, and the phone menu carries the same map without a
  // horizontal strip.
  assert.match(shell, /group\.items\.filter\(\(id\) => isPageVisible\(id\) && matchesEventMenu/);
  assert.match(shell, /consolePageHref\(pageId, eventId/);
  // v1.2 (2026-12-17): the feature gates moved from literals in the shell to the one pure rule (PAGE_FEATURE_ANY: rewards by `reward`).
  assert.match(shell, /isMenuPageVisible\(pageId, menuContext\)/);
  assert.match(navigation, /rewards: \["reward"\],/);
  assert.match(shell, /currentEventMeta/);
  assert.match(shell, /renderEventHubs/);
  assert.match(shell, /renderMobileEventMenu/);
  assert.match(globalStyles, /\.nav-event-card/);
  assert.match(globalStyles, /\.console-event-card/);
  assert.doesNotMatch(globalStyles, /\.nav-event-pick|\.nav-triage/);
  assert.match(globalStyles, /\.console-hub-subnav/);
  assert.match(globalStyles, /\.console-menu-subnav/);
  assert.doesNotMatch(shell, /EVENT_PAGE_IDS\.map\(\(pageId\)/, 'the flat twelve-row rail is gone');
  assert.doesNotMatch(shell, /mobile-event-nav/, 'the horizontal event strip is gone; the menu carries the map');
  assert.doesNotMatch(globalStyles, /\.mobile-event-nav\s*\{/, 'no strip styles remain');
  assert.doesNotMatch(shell, /mobile-primary-nav/, 'global destinations no longer occupy a persistent bottom bar');
  assert.match(shell, /aria-expanded=\{[^}]*\}/, 'top menu exposes its disclosure state');
  assert.match(shell, /renderEventsLink\("workspace-events-link-global", true\)/, 'there is an explicit list escape beyond the logo (「전체 행사」 on event screens)');
  assert.match(read('app/console/console-ui/EventSwitcher.tsx'), />전체 행사 목록<NavLinkPending edge \/><\/Link>/);
  assert.match(shell, /aria-current=\{isHome \? "page" : isEventPath \? "location"/);
  assert.match(shell, /mobileOperatorTriggerRef\.current\?\.contains\(target\)/);
  assert.doesNotMatch(globalStyles, /\.mobile-primary-nav\s*\{[^}]*position:\s*fixed;/s, 'no replacement bottom dock');
  assert.match(globalStyles, /safe-area-inset-bottom/);
  // Exactly one account trigger per viewport: the two-class hide rule must
  // beat .operator-block's later display:flex on desktop, and the mobile
  // rule must win it back inside the media query.
  assert.match(globalStyles, /\.operator-block\.operator-mobile-trigger\s*\{[^}]*display:\s*none/s);
  assert.match(globalStyles, /\.operator-block\.operator-mobile-trigger\s*\{[^}]*grid-area:\s*profile/s);
  const clients = read('app/console/clients/ClientsList.tsx');
  // Clients read the lightweight directory through the shared transport
  // (imported under its fetch name); records live on the organization REST
  // path (agency-only on the server), never the event command path.
  assert.match(clients, /import \{ consoleFetch as fetch \} from "\.\.\/\.\.\/\.\.\/lib\/console-api";/u);
  assert.match(clients, /fetch\("\/api\/console\/directory"/u);
  assert.doesNotMatch(clients, /fetch\("\/api\/bootstrap"/u);
  assert.match(clients, /\/api\/clients/);
  assert.match(clients, /method:\s*"POST"/i);
  assert.doesNotMatch(clients, /\/commands/);
  assert.match(clients, /\/files\?name=/);
  assert.match(clients, /logoFileId/);
  assert.match(clients, /docFileId/);
  assert.match(clients, /사업자등록증/);
  assert.match(clients, /600KB/);
  assert.match(clients, /canManage/);
  assert.match(clients, /다시 불러오기/);
  assert.doesNotMatch(clients, /localStorage/);
  assert.doesNotMatch(clients, /sessionStorage/);
});

test('web-retry-keeps-one-command-id-per-attempt-on-signup-and-scan', () => {
  // A lost response must replay the same request id, or the retry becomes a
  // second registration / a confusing duplicate scan.
  const register = read('app/event/[slug]/register/RegisterForm.tsx');
  // The immutable body contains both the ID and the original input; keeping
  // only an ID could replay an old ticket against edited personal details.
  assert.match(register, /attemptRef = useRef<\{ body: Record<string, unknown> \} \| null>/);
  assert.match(register, /\/signup`, attemptRef\.current\.body\)/);
  assert.match(read('app/event/[slug]/attendee-request.ts'), /body: JSON\.stringify\(body\)/);
  assert.match(register, /disabled=\{submitting \|\| retryPending \|\| signupSuperseded\}/);
  assert.match(register, /retryPending \|\| !rejected/);
  assert.match(register, /addEventListener\("beforeunload", warnBeforeLeaving\)/);
  // Reopened 2026-11-20: the unpredictable request id (a signup id can recover its ticket) is lib/command-id, shared by every attendee write.
  assert.match(register, /from "\.\.\/\.\.\/\.\.\/\.\.\/lib\/command-id"/);
  assert.match(read('lib/command-id.ts'), /crypto\.getRandomValues/);
  const staff = read('app/staff/StaffEventWork.tsx');
  assert.match(staff, /pendingScanIdRef\.current/);
  // A pending scan belongs to one ticket + assignment, never the next person
  // in line. Keep it for network/5xx uncertainty, not just thrown fetches.
  assert.match(staff, /pendingScanIdRef = useRef\(new Map<string, string>\(\)\)/);
  assert.match(staff, /JSON\.stringify\(\[activeScope\.eventId, activeAssignment!\.id, activeTask, payload\]\)/);
  assert.match(staff, /pendingScanRef = useRef<PendingScan \| null>\(null\)/);
  for (const field of ['commandId', 'command', 'assignmentId', 'payload']) {
    assert.match(staff, new RegExp(`${field}: pending\\.${field}`), `replay preserves ${field}`);
  }
  assert.match(staff, /res\.status >= 500 \|\| \[408, 425, 429\]\.includes\(res\.status\)/);
});

test('web-event-stage-moves-forward-through-the-command-path-only', () => {
  const overview = read('app/console/events/[id]/EventOverview.tsx');
  const settings = read('app/console/events/[id]/settings/SettingsWorkspace.tsx');
  const shell = read('app/console/ConsoleShell.tsx');
  // 2026-12-14 (owner): the stage moved to the 개요; StageTransition is the one executor (same command path).
  const stageExec = read('app/console/events/[id]/StageTransition.tsx');
  assert.match(settings, /stage: text\(event\.stage\)\.toUpperCase\(\)/);
  assert.match(stageExec, /\/commands/);
  assert.match(stageExec, /command: "event\.stage"/);
  assert.match(overview, /승인 대기/);
  assert.doesNotMatch(overview, /승인대기/);
  assert.match(shell, /participants\?status=PENDING/);
  assert.doesNotMatch(stageExec, /window\.confirm/);
  assert.match(stageExec, /setConfirming\(true\)/);
  const confirmation = read('app/console/console-ui/StageTransitionConfirmation.tsx');
  assert.match(stageExec, /<StageTransitionConfirmation/);
  assert.match(confirmation, /정말 전환합니다/);
  assert.match(confirmation, /취소/);
  assert.match(stageExec, /commandIdRef\.current \?\?= randomCommandId\(\)/);
  assert.match(stageExec, /const payload = \{\s*stage:\s*attempt\.stage\s*\}/);
  // Metrics follow the event stage instead of a fixed four-card grid; the
  // dedicated event-home contract pins each stage's metric set.
  assert.match(overview, /metricsForStage\(overview, currentStage, base\)/);
  assert.match(overview, /<time[^>]+dateTime/);
  assert.match(overview, /formatCheckTime\(check\.at\)/);
  // The saved intake flag is not public availability in DRAFT or ENDED.
  assert.match(overview, /\["READY", "LIVE"\]\.includes\(currentStage\) && overview\.registrationOpen/);
  // V3.3 (V7·V21, 2026-12-02): the overview header carries no pill at all; the intake wording lives in the 참가 접수 check, and neither
  // the overview nor any removed pill sends a stage or intake command or links into the stage/intake steps.
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/IntakeStatusPill.tsx')), false, 'the unused intake pill is deleted');
  assert.doesNotMatch(overview, /className="notice"/);
  assert.doesNotMatch(overview, /problemsForStage|event-operations-heading|event-stage-heading/);
  assert.doesNotMatch(read('app/console/events/[id]/page.tsx'), /eyebrow/);
  // The UI may hint at prerequisites but never replaces server authorization.
  assert.match(overview, /stageTransitionGuard\(/);
  assert.doesNotMatch(overview, /stage:\s*"(LIVE|ARCHIVED)"\s*\}/);
  // A failed load recovers in place; unknown stages read as undecided.
  assert.match(overview, /<ConsoleStatePanel/);
  assert.match(overview, /단계 미정/);
  // Every screen retry also wakes the shell navigation.
  for (const file of [
    'app/console/events/[id]/EventOverview.tsx',
    'app/console/events/[id]/participants/ParticipantList.tsx',
    'app/console/clients/ClientsList.tsx',
    'app/console/events/[id]/operations/OperationsWorkspace.tsx',
    'app/console/events/[id]/settings/SettingsWorkspace.tsx',
  ]) {
    assert.match(read(file), /eventouch:shell-reload/);
  }
});

test('web-operations-uses-desk-booth-and-assignment-commands-only', () => {
  const ops = read('app/console/events/[id]/operations/OperationsWorkspace.tsx');
  for (const command of ['desk.save', 'desk.set-open', 'booth.save', 'staff.assign', 'staff.unassign']) {
    assert.match(ops, new RegExp(command.replace('.', '\\.')));
  }
  assert.match(ops, /\/commands/);
  assert.doesNotMatch(ops, /localStorage/);
  assert.doesNotMatch(ops, /sessionStorage/);
  // The screen may surface prerequisites but never computes authorization.
  assert.doesNotMatch(ops, /access\.|authorize\(/);
  // Every dialog mounts the shared shell with caller-owned dismissal
  // gates; field rejections surface inside the open dialog through the
  // shared DialogError row, and unknown values never render as raw codes.
  // Cancel affordances stay disabled while their dialog is busy.
  assert.match(ops, /<ConsoleDialog/);
  assert.match(ops, /canClose=\{canClose\}/);
  assert.match(ops, /busy=\{busy\}/);
  assert.match(ops, /disabled=\{busy\}/);
  assert.match(ops, /function DialogError/);
  assert.match(ops, /<DialogError failure=\{failure\} id="desk-dialog-error" \/>/);
  assert.match(ops, /<DialogError failure=\{failure\} id="assign-dialog-error" \/>/);
  const shellDialog = read('app/console/console-ui/ConsoleDialog.tsx');
  assert.match(shellDialog, /role="dialog"/);
  assert.match(shellDialog, /aria-modal=\{docked \? undefined : true\}/);
  assert.match(shellDialog, /event\.key === "Escape"/);
  assert.match(shellDialog, /event\.key !== "Tab"/);
  assert.match(shellDialog, /previouslyFocused/);
  assert.doesNotMatch(ops, /\?\? desk\.action/);
  assert.doesNotMatch(ops, /\?\? booth\.status/);
  assert.doesNotMatch(ops, /\?\? assignment\.accountId/);
  assert.doesNotMatch(ops, /\?\? target\.action/);
});

test('web-display-honors-the-operator-selection-from-the-public-projection', () => {
  const board = read('app/screen/[slug]/DisplayBoard.tsx');
  assert.match(board, /display\.type/);
  for (const type of ['notice', 'poll', 'quiz', 'draw', 'qa', 'photo']) {
    assert.match(board, new RegExp(`"${type}"`));
  }
  // Counts arrive aggregate-only from the server; the board never renders
  // voter identity.
  assert.match(board, /counts/);
  assert.doesNotMatch(board, /participantId/);
  // A dropped poll keeps the last frame but says so; long content is capped
  // so projection never pushes the footer off-screen.
  assert.match(board, /stale/);
  assert.match(board, /연결 확인 중/);
  assert.match(board, /display-idle/);
});

// Reopened 2026-11-26: the venue screen is read by guests. It carries no refresh
// control and no operator instruction; the poll loop alone recovers it.
test('web-display-failed-first-load-and-stale-recover-by-polling-with-neutral-copy', () => {
  // stale은 마지막 화면을 그대로 두고 스스로 다시 읽는다. idle도 선택 화면과
  // 같은 푸터를 써서 idle→선택 전환에 틀이 흔들리지 않는다.
  const board = read('app/screen/[slug]/DisplayBoard.tsx');
  assert.match(board, /aria-label="화면 오류"/);
  assert.match(board, /잠시 후 화면이 표시됩니다/);
  assert.doesNotMatch(board, /ProductButton|<button|새로고침|다시 시도|운영자|확인하세요/);
  assert.match(board, /\[slug, pollDelay\]/);
  assert.match(board, /backoff = failed;\s*scheduleNext\(\);/);
  const idle = board.slice(board.indexOf('display-board display-idle'));
  assert.match(idle, /display-footer/);
});

test('web-display-disabled-state-names-the-output-as-off-without-operator-instructions', () => {
  // 2026-11-27: the disabled state names the actual cause (venue output off) so
  // staff do not read it as a fault, while staying guest-facing: no operator
  // instruction and no control.
  const board = read('app/screen/[slug]/DisplayBoard.tsx');
  assert.match(board, /행사장 화면 출력이 꺼져 있습니다/);
  assert.match(board, /화면을 켜면 행사 안내가 표시됩니다/);
  const disabled = board.slice(board.indexOf('state.kind === "disabled"'), board.indexOf('const { data, frame, stale } = state;'));
  assert.doesNotMatch(disabled, /<button|ProductButton|운영자|확인하세요/);
});

test('web-staff-booth-work-uses-the-booth-visit-command-and-stamp-mode', () => {
  const staff = read('app/staff/StaffEventWork.tsx');
  assert.match(staff, /booth\.visit/);
  assert.match(staff, /stampMode/);
  assert.match(staff, /boothAssignments/);
  // The self-scan mode is a notice, never a staff-side certification, and it
  // names the participant path (home > 부스 인증) the QR code feeds.
  assert.match(staff, /참가자가 직접 인증하는 방식/);
  assert.match(staff, /참가자 홈 &gt; 부스 인증/);
  // …so the camera action stays out of SELF mode. A revoked assignment
  // preserves the last result but locks the camera and exposes recovery.
  assert.match(staff, /const selfBooth = activeTask === "booth" && activeScope\.stampMode === "SELF"/);
  assert.match(staff, /const cameraMounted = !selfBooth/);
  assert.match(staff, /setAssignmentStale\(true\)/);
  assert.match(staff, /setCameraOpen\(false\)/);
  assert.match(staff, /배정 다시 확인/);
  // Booth availability is stated truthfully: WAITING and CLOSED are distinct
  // and non-open booths cannot be selected.
  const availability = read('lib/booth-availability.ts');
  assert.match(availability, /booth\.status === "WAITING"[^\n]+"운영 대기"/);
  assert.match(availability, /booth\.status === "CLOSED"[^\n]+"운영 종료"/);
  assert.match(staff, /const status = boothOperatingStatus\(booth, boothClock\?\.now \?\? null, boothClock\?\.uncertaintyMs\)/);
  assert.match(staff, /disabled=\{!boothCanAttempt\(status\)\}/);
  assert.match(staff, /부스 상태 다시 확인/);
  // A silent refresh never strands an operator on an empty screen.
  assert.match(staff, /scopeRef/);
  assert.doesNotMatch(staff, /localStorage/);
});

test('web-staff-desk-shows-direction-and-prints-nametags-in-kiosk-mode', () => {
  const staff = read('app/staff/StaffEventWork.tsx');
  // The scan action comes from the desk; the operator must see it.
  assert.match(staff, /퇴장/);
  assert.match(staff, /이 데스크는/);
  // Kiosk is a display mode on the same assignment and login, never an
  // unattended self check-in.
  // 2026-11-10: 모드 전환 버튼 문구 대신 role=switch와 고정 라벨로 표시한다.
  assert.match(staff, /role="switch"/);
  assert.match(staff, /키오스크/);
  assert.match(staff, /kiosk-mode/);
  assert.match(staff, /무인 셀프 체크인은 지원하지 않습니다/);
  // Nametags preserve the confirmed scan name and resolve the current
  // company under the staff member's live access before preview and print.
  assert.match(staff, /네임택 인쇄/);
  assert.match(staff, /<NameTagPrint identity=\{/);
  assert.match(staff, /resolveIdentity=\{\(signal\) => readNameTagIdentity\(targetEventId, result\.participantId, result\.name/);
  assert.match(staff, /readStaffBootstrap\(new AbortController\(\), signal\)/);
  assert.match(staff, /typeof person\.company !== "string"/);
  assert.match(read('app/ui/NameTagPrint.tsx'), /if \(resolverRef\.current\) void verify\(true\)/);
  // Focus follows the sheet in and back to the ticket field on close; the
  // recent list carries time so the last scan is verifiable in a queue.
  assert.match(read('app/ui/NameTagPrint.tsx'), /previewRef\.current\?\.focus\(\)/);
  assert.match(staff, /formatCheckTime\(check\.at\)/);
  const css = read('app/globals.css');
  assert.match(read('app/ui/name-tag-print.module.css'), /body\.nametag-printing/);
  assert.match(css, /\.kiosk-mode/);
});

test('web-shared-login-keeps-safe-return-destinations-only', () => {
  const guard = read('app/auth-redirect.ts');
  assert.match(guard, /safeNextPath/);
  assert.match(guard, /startsWith\("\/console/);
  assert.doesNotMatch(guard, /http/);
  const legacyLogin = read('app/staff/login/page.tsx');
  assert.match(legacyLogin, /\/login\?next=/);
  assert.match(legacyLogin, /safeNextPath/);
  const shell = read('app/console/ConsoleShell.tsx');
  assert.match(shell, /loginHrefForLocation/);
  assert.match(shell, /\/login/);
  assert.doesNotMatch(shell, /router\.replace\("\/staff\/login"\)/);
  const invite = read('app/invite/[token]/InviteAccept.tsx');
  // The accept screen keeps the single shared login entry but carries the
  // role-aware return through the shared guard: staff to the assignment
  // hub, an event-scoped manager to that event, anyone else to the console.
  // A bare href="/login" would drop that return, so every destination is
  // pinned here instead of the bare path.
  assert.match(invite, /from "\.\.\/\.\.\/auth-redirect"/);
  assert.match(invite, /loginHref\(loginNextForRole\(invitation\.role, invitation\.eventId\)\)/);
  assert.match(invite, /if \(role === "STAFF"\) return "\/staff"/);
  assert.match(invite, /`\/console\/events\/\$\{eventId\}`/);
  assert.match(invite, /return "\/console"/);
  assert.doesNotMatch(invite, /href="\/login"/);
  // Protected screens preserve the requested destination on 401 instead of
  // dropping it at a bare login path.
  for (const file of [
    'app/console/ConsoleHome.tsx',
    'app/console/clients/ClientsList.tsx',
    'app/console/events/[id]/EventOverview.tsx',
    'app/staff/StaffHub.tsx',
    'app/staff/StaffEventWork.tsx',
  ]) {
    assert.match(read(file), /loginHrefForLocation/);
  }
});

test('web-staff-hub-links-event-work-without-downloading-all-desks-upfront', () => {
  const hubPage = read('app/staff/page.tsx');
  assert.match(hubPage, /StaffHub/);
  assert.doesNotMatch(hubPage, /StaffConsole/);
  const eventPage = read('app/staff/events/[eventId]/page.tsx');
  assert.match(eventPage, /StaffEventWork/);
  assert.match(eventPage, /params/);
  const scope = read('app/staff/staff-scope.ts');
  assert.match(scope, /buildStaffScopes/);
  assert.match(scope, /DESK/);
  assert.match(scope, /BOOTH/);
});

test('web-reports-combine-live-analysis-with-snapshot-reports', () => {
  const reports = read('app/console/events/[id]/reports/ReportsWorkspace.tsx');
  // Analysis mirrors the server snapshot formulas; reports go through the
  // existing idempotent domain command path.
  for (const command of ['report.create', 'report.update', 'report.publish', 'report.successor']) {
    assert.match(reports, new RegExp(command.replace('.', '\\.')));
  }
  assert.match(reports, /\/commands/);
  assert.match(reports, /누적 입장/);
  assert.match(reports, /누적 입장률/);
  assert.match(reports, /재입장을 중복 집계하지 않습니다/);
  for (const label of ['운영 요약', '참가·입장', '프로그램·부스', '만족도', '승인 사진']) {
    assert.match(reports, new RegExp(label));
  }
  // Published versions lock; the next version branches explicitly.
  assert.match(reports, /완료로 표시하면 이 버전은 편집할 수 없습니다/);
  assert.match(reports, /고객사에 자동 전송되지는 않습니다/);
  assert.match(reports, /현재 집계를 새로 반영/);
  assert.match(reports, /이 보고서의 집계 유지/);
  assert.match(reports, /원본 데이터 파일 저장/);
  // Cover: subtitle and note survive create/edit/versioning.
  assert.match(reports, /subtitle/);
  assert.match(reports, /coverNote/);
  assert.match(reports, /표지 부제목/);
  assert.match(reports, /표지 문구/);
  assert.match(reports, /reportCover/);
  // No customer portal: publish records shared state, never a share link.
  assert.doesNotMatch(reports, /shareToken/);
  assert.doesNotMatch(reports, /공유 링크/);
  // Reopened 2026-12-06 (owner: W69 보고서 작업 공간): the create/edit dialog is a docked inline editor with
  // caller-owned focus and dismissal gates; snapshot/share/command/lock semantics below stay pinned.
  assert.doesNotMatch(reports, /<ConsoleDialog/);
  assert.match(reports, /ref=\{saveRef\}/);
  assert.match(reports, /confirmDialogClose\(\)/);
  const shellDialog = read('app/console/console-ui/ConsoleDialog.tsx');
  assert.match(shellDialog, /event\.key === "Escape"/);
  assert.match(shellDialog, /previouslyFocused/);
  assert.match(reports, /보고서 항목을 하나 이상 선택하세요/);
  assert.doesNotMatch(reports, /localStorage/);
  assert.doesNotMatch(reports, /sessionStorage/);
  const page = read('app/console/events/[id]/reports/page.tsx');
  assert.match(page, /ReportsWorkspace/);
  // Every screen retry also wakes the shell navigation.
  assert.match(reports, /eventouch:shell-reload/);
});

test('web-settings-uses-the-preparation-command-set', () => {
  const settings = read('app/console/events/[id]/settings/SettingsWorkspace.tsx');
  for (const command of ['event.update', 'event.features', 'form.publish', 'form.close']) {
    assert.match(settings, new RegExp(command.replace('.', '\\.')));
  }
  assert.match(settings, /\/commands/);
  assert.doesNotMatch(settings, /localStorage/);
  // The guarded preview editor is the only attendee-page writer; settings
  // links to it rather than silently overwriting a concurrently edited draft.
  assert.doesNotMatch(settings, /runCommand\("attendee\.page\.(?:save|publish)"/);
  assert.match(settings, /\/page/);
  const editor = read('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(editor, /expectedDraftVersion/);
  assert.match(editor, /attendee\.page\.save/);
  assert.match(editor, /attendee\.page\.publish/);
  // Field errors name their control; toggles remain three grouped decisions.
  assert.match(settings, /describedBy/);
  assert.match(settings, /FEATURE_GROUPS/);
  assert.match(settings, /참여 프로그램/);
  // Phone-verification opt-in rides event.basics.save from 참가자 › 참가 접수 (V3.3); settings sends the loaded value unchanged.
  const registration = read('app/console/events/[id]/participants/registration/RegistrationWorkspace.tsx');
  assert.match(registration, /verificationRequired/);
  assert.match(registration, /참가 신청 전 연락처 인증 필요/);
  assert.doesNotMatch(settings, /참가 신청 전 연락처 인증 필요/);
  // The shell renders every live event destination from the registry hubs,
  // not literal duplicate routes.
  const shell = read('app/console/ConsoleShell.tsx');
  assert.match(shell, /group\.items\.filter\(\(id\) => isPageVisible\(id\) && matchesEventMenu/);
  // Reopened 2026-11-21 (참가자 화면 허브): the rail label comes from railLabel(), which returns the page label except for the merged 참가자 화면 item.
  assert.match(shell, /railLabel\(pageId\)/);
  assert.match(shell, /consolePageHref\(pageId, eventId/);
  const navigation = read('app/console/console-navigation.ts');
  for (const route of ['participants', 'messages', 'operations', 'settings', 'reports']) {
    assert.match(navigation, new RegExp(`^  ${route}: "${route}",$`, 'm'), `${route} keeps its address in the route table`);
  }
});

test('web-event-duplicate-copies-configuration-without-records', () => {
  const home = read('app/console/ConsoleHome.tsx');
  const dialog = read('app/console/CreateEventDialog.tsx');
  // A2: no per-card duplicate. Duplication lives in the create dialog's
  // stage-labeled source select over permission-available events, reusing the
  // same duplicate endpoint and copy contract.
  assert.doesNotMatch(home, /onDuplicate|setDuplicateSource/);
  assert.match(home, /duplicateSources=\{state\.events\.map/);
  assert.match(dialog, /duplicateSources\?: DuplicateCandidate\[\]/);
  assert.match(dialog, /\/api\/events\/\$\{encodeURIComponent\(effectiveDuplicate\.id\)\}\/duplicate/);
  assert.match(dialog, /참가자·티켓·입장·발송·당첨 기록/);
  assert.doesNotMatch(dialog, /localStorage|sessionStorage/);
  const homeCss = read('app/console/console-home.module.css');
  assert.doesNotMatch(homeCss, /\.eventCardAction[^s]/s);
});


test('web-overview-shows-calendar-period-registration-and-entry-counts', () => {
  const overview = read('app/console/events/[id]/EventOverview.tsx');
  assert.match(overview, /type PeriodCounts/);
  assert.match(overview, /applicationsIn/);
  assert.match(overview, /entriesIn/);
  // Explicit definitions contract: cancelled applications never enter the
  // registration base, corrected records never enter entries, and entries
  // count unique participants per period (not raw scans).
  assert.match(overview, /String\(person\.status \|\| ""\)\.toUpperCase\(\) !== "CANCELLED"/u);
  assert.match(overview, /check\.corrected !== true/u);
  assert.match(overview, /new Set\(/u);
  assert.match(overview, /participantId \|\| check\.id/u);
  // The definitions text and the table/chart live on the dedicated 기간 분석
  // screen; the overview keeps only today's counts and a link to it.
  const analysis = read('app/console/events/[id]/analysis/PeriodAnalysisWorkspace.tsx');
  assert.match(analysis, /신청은 신청 상태가 취소인 기록을 제외합니다\./u);
  assert.match(analysis, /입장은 정정된 기록을 제외하며 같은 날의 재입장은 중복 집계하지 않습니다\./u);
  assert.match(analysis, /aria-label="선택 기간 일별 신청·입장"/u);
  for (const label of ['오늘', '어제', '최근 7일', '행사 전체', '직접 선택']) {
    assert.match(analysis, new RegExp(label));
  }
  assert.match(overview, /overview\.periods\.today\.applications/u);
  assert.match(overview, /overview\.periods\.last7\.applications/u);
  assert.match(overview, /href=\{`\$\{base\}\/analysis`\}/u);
  assert.doesNotMatch(overview, /PeriodDetails|analysisDetails/u);
  assert.match(overview, /recentCompact/u);
  assert.doesNotMatch(overview, /recentCompactEmpty|recentEmptyLine/u, 'no sentence under the thin line; no second empty-state markup');
  const css = read('app/console/events/[id]/event-overview.module.css');
  assert.match(css, /\.periodLine\s*\{/u);
  assert.match(css, /\.recentCompact\s*\{/u);
});
