// Contracts from the whole-product information review: what each screen puts
// in front of the operator. These pin approved copy and the desk edit path;
// they do not replace the rendered console audit or server behavior tests.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..", "apps", "web", "app");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("import review names immediate confirmation and the untouched consent record", () => {
  const wizard = read("console/events/[id]/participants/import/ImportWizard.tsx");
  assert.match(
    wizard,
    /등록하면 바로 「참가 확정」이 됩니다\. 개인정보 동의 기록은 생기지 않습니다\./u
  );
});

test("draw program target text names the check-in requirement", () => {
  const draws = read("console/events/[id]/draws/DrawsWorkspace.tsx");
  assert.match(draws, /지금 입장 중인 승인 참가자 전체 대상/u);
  assert.doesNotMatch(draws, /승인 입장 참가자 전체 대상/u);
});

test("attendee home keeps six Korean task labels without exposing category keys", () => {
  const landing = read("event/[slug]/home/AttendeeHomeLanding.tsx");
  assert.ok(landing.includes('label: "모바일 티켓"') && landing.includes('label: "공지사항"'));
  // One name per feature (2026-12-16): the screen headers read the plan's names from the one label table.
  for (const key of ["lucky", "roulette", "vote", "stamp"]) assert.ok(landing.includes(`label: HOME_MENU_LABELS.${key}`), key);
  assert.doesNotMatch(landing, />\{menu\.category\}</u);
  // Reopened 2026-12-11: the home's own entries are the four tiles, in Korean words (no bottom capsule); 2026-12-23 the second is 행사 안내.
  const tiles = read("event/[slug]/home/HomeTiles.tsx");
  for (const label of ["모바일 티켓", "행사 안내", "공지사항", "프로그램"]) assert.ok(tiles.includes(`title="${label}"`), label);
  // The extra menus under the tiles carry the plan's own names (기획안 p107).
  const extras = read("../lib/attendee-home-extras.ts");
  for (const label of ["럭키드로우", "투표/설문", "퀴즈", "Q&A", "만족도 평가", "스탬프 투어", "포토 이벤트", "행사장 정보", "행사 게시판"]) assert.ok(extras.includes(`: "${label}",`), label);
});

test("settings offers no payment controls: this product does not process payments", () => {
  const settings = read("console/events/[id]/settings/SettingsWorkspace.tsx");
  // The price field is gone from the screen (the server value stays preserved
  // in saves); with no price input there is no price explanation either.
  assert.doesNotMatch(settings, /id="set-price"/u);
  assert.doesNotMatch(settings, /Number\(basics\.price\) > 0 \?/u);
  assert.doesNotMatch(settings, /참가비 \(원\)/u);
  // The payment toggle is gone from the feature screen (server id stays for
  // API compatibility); the group no longer advertises a payment feature.
  assert.doesNotMatch(settings, /\{ id: "payment", label: "결제" \}/u);
  assert.doesNotMatch(settings, /label: "유료·경품"/u);
});

test("participant home offers self-service booth stamping in the ticket tab", () => {
  const home = read("event/[slug]/home/HomeShell.tsx");
  assert.match(read("../lib/attendee-home-extras.ts"), /!enabled\.has\("stamp"\) \? \["stamp" as const\]/u);
  assert.match(home, /\.\.\.featureUnavailableMenus\(enabled\)/u);
  assert.match(home, /activeTab === "stamp" && !state\.unavailable\.includes\(activeTab\) && \(\s*<StampTab/su);
  assert.match(home, /state\.unavailable\.includes\(activeTab\)[\s\S]*?현재 이 행사에서 제공하지 않습니다/u);
  assert.match(home, /postGuestCommand\(state\.eventId, "stamp", "booth\.visit", \{ code \}\)/u);
  // A camera app hands over the whole scanned text; the token from ET:BOOTH:
  // on is what the server validates, and the field is unused without a ticket.
  assert.match(home, /const marker = "ET:BOOTH:";/u);
  assert.match(home, /return \(at === -1 \? value : value\.slice\(at\)\)\.trim\(\)/u);
  assert.match(home, /if \(!hasTicket\) return <NeedTicket slug=\{slug\} \/>;/u);
  assert.match(home, /부스 QR을 스캔하여 인증하세요\./u);
  // The participant scans in-app with the shared camera component; the decoded
  // string goes through the same submit as a typed code, and the listener
  // stays outside the render-scoped helpers. The scanner (and its decoder)
  // loads lazily only when opened: no static import, ssr off, rendered only
  // while cameraOpen.
  assert.match(home, /import dynamic from "next\/dynamic";/u);
  assert.match(home, /const CameraScan = dynamic\(\(\) => import\("\.\.\/\.\.\/\.\.\/CameraScan"\), \{\s*ssr: false,\s*\}\);/su);
  assert.doesNotMatch(home, /import CameraScan from/u, "the scanner is never in the home bundle");
  // Mockup ⑩ (2026-12-16): the board's QR button opens the full-screen scanner; a stamp result closes it for the modal.
  assert.match(home, /if \(selfScan && cameraOpen && canVisit && !stampStatus\) \{/u);
  assert.match(home, /onDetected=\{\(scanned\) => \{ void submit\(scanned\); \}\}/u);
  assert.match(home, /manualHint="오른쪽 위 「코드 입력」으로 부스 코드를 넣으세요\."/u);
  assert.match(home, /function openStampDialog\(state: StampDialogState\) \{\s*closeScanner\(\);/su);
  const scanner = read("CameraScan.tsx");
  assert.doesNotMatch(scanner, /fetch\(/u, 'the camera never decides anything');
  // The decoder is lazy too: jsQR loads only when a scan actually starts,
  // never in the route bundle; the camera stays decode-only either way.
  assert.doesNotMatch(scanner, /from ["']jsqr["']/u, 'no static decoder import');
  assert.doesNotMatch(scanner, /import ["']jsqr["']/u);
  assert.match(scanner, /await import\("jsqr"\)/u);
  assert.match(scanner, /manualHint = "티켓 코드를 직접 입력하세요\."/u);
  const landing = read("event/[slug]/home/AttendeeHomeLanding.tsx");
  assert.match(landing, /export type HomeMenuKey = "qr" \| "application" \| "notice" \| "play" \| "lucky" \| "roulette" \| "vote" \| "stamp";/u);
  assert.match(landing, /\{ key: "stamp", label: HOME_MENU_LABELS\.stamp, category: "Engagement" \}/u);
  assert.match(landing, /\{ key: "vote", label: HOME_MENU_LABELS\.vote, category: "Engagement" \}/u);
  const staff = read("staff/StaffEventWork.tsx");
  assert.match(staff, /참가자 홈 &gt; 부스 인증에서 카메라로 바로 인증하도록 안내/u);
});

test("the stage team vote is named 팀 투표, apart from the poll module (2026-12-22: 순위는 퀴즈 순위만)", () => {
  const draws = read("console/events/[id]/draws/DrawsWorkspace.tsx");
  assert.match(draws, /key: "vote", type: "vote"[^}]*name: "팀 투표"/u);
  assert.match(draws, /<h2 className=\{styles\.stageTitle\}>팀 투표<\/h2>/u);
  assert.match(draws, /unit: "표"/u);
  assert.doesNotMatch(draws, /모바일 투표/u);
});
