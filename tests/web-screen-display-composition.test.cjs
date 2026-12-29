"use strict";

// 독립 스크린 페이지(/display/[token])의 구성 계약을 소스에서 확인한다(HT06·HT15·HT21·HT22 중 화면 쪽).
// 장면과 상태 전달은 읽기만 하고(하나뿐인 쓰기는 TV 앞에서 누르기: tests/web-screen-press.test.cjs), 저장 없음, 주소 비밀 보호(no-referrer·noindex·no-store), 기존 전광판 보존, 세로·가로 대응.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const displayDir = "apps/web/app/display/[token]";
const names = ["page.tsx", "ScreenDisplay.tsx", "ScreenScenes.tsx", "screen-feed.ts", "screen-scenes.module.css"];
const sources = Object.fromEntries(names.map((name) => [name, read(`${displayDir}/${name}`)]));
const board = read("apps/web/app/screen/[slug]/DisplayBoard.tsx");
const proxy = read("apps/web/proxy.ts");

test("the page is dynamic, not indexed, sends no referrer and renders the feed and the fullscreen toggle", () => {
  const page = sources["page.tsx"];
  assert.match(page, /export const dynamic = "force-dynamic"/u);
  assert.match(page, /referrer: "no-referrer"/u);
  assert.match(page, /robots: \{ index: false, follow: false \}/u);
  assert.match(page, /title: "스크린 · EVENTOUCH"/u);
  assert.match(page, /<ScreenDisplay key=\{token\} token=\{token\} publicBase=\{configuredPublicBase\(\)\} \/>/u);
  assert.match(page, /<FullscreenToggle \/>/u);
  assert.match(page, /className="display-page"/u);
});

test("the proxy gives /display/ no-referrer, no-store and noindex without touching other paths", () => {
  assert.match(proxy, /pathname\.startsWith\("\/display\/"\)/u);
  const block = proxy.slice(proxy.indexOf("isDisplayPath(request.nextUrl.pathname)"));
  assert.match(block, /"referrer-policy", "no-referrer"/u);
  assert.match(block, /"cache-control", "no-store"/u);
  assert.match(block, /"x-robots-tag", "noindex"/u);
  // 기본 머리글은 그대로다.
  assert.match(proxy, /"referrer-policy": "strict-origin-when-cross-origin"/u);
});

test("the scenes and the feed only read: no storage, no writes, no controls, no cookies sent by fetch", () => {
  for (const name of ["ScreenDisplay.tsx", "ScreenScenes.tsx", "screen-feed.ts"]) {
    const text = sources[name];
    assert.doesNotMatch(text, /localStorage|sessionStorage|indexedDB|document\.cookie|caches\./u, `${name}: nothing is stored on the device`);
    assert.doesNotMatch(text, /<button|ProductButton|onClick|onKeyDown|<input|<textarea|<form/u, `${name}: no operator controls`);
    assert.doesNotMatch(text, /method:\s*["'](POST|PUT|PATCH|DELETE)/iu, `${name}: no write request`);
    assert.doesNotMatch(text, /consoleFetch|\/api\/auth\/|\/commands/u, `${name}: no operator session or command path`);
  }
  const feed = sources["screen-feed.ts"];
  assert.ok((feed.match(/credentials: "omit"/gu) ?? []).length >= 2, "reads send no cookies");
  // EventSource는 같은 출처라 쿠키가 가지만 이 화면은 읽고 쓰지 않는다. 자격 증명 모드만 명시하고 계약 주석에 적는다.
  assert.match(feed, /new EventSource\(`\$\{base\}\/stream`, \{ withCredentials: false \}\)/u);
  assert.match(feed, /EventSource는 같은 출처라 쿠키가 그대로 가지만/u);
  assert.ok((feed.match(/referrerPolicy: "no-referrer"/gu) ?? []).length >= 2, "reads carry no referrer");
  // 개인정보 필드는 화면 코드가 읽을 이유가 없다: 서버가 보낸 이름·소속만 그린다.
  assert.doesNotMatch(sources["ScreenScenes.tsx"], /\bphone\b|\bemail\b|\bticket\b|participantId|answers/u);
});

test("the external board has no operator keys: only the press of this TV reaches it, and the live scenes still draw", () => {
  assert.match(sources["ScreenDisplay.tsx"], /<Board slug=\{slug\} publicBase=\{publicBase\} external=\{feed\} readOnly press=\{press\} \/>/u);
  assert.match(board, /readOnly = false/u);
  // 퀴즈 키는 꺼도 라이브 퀴즈 장면(quizKeys.live)은 공개 읽기에서 그대로 그려야 한다.
  assert.match(board, /state\.kind === "ready" && !readOnly && state\.data\.display\.type === "quiz" && state\.data\.quizLive !== null/u);
  assert.match(board, /active: !readOnly && drawScene && Boolean\(boardReady\?\.eventId\)/u);
  assert.match(board, /useQuizBoardKeys\(\s*state\.kind === "ready" \? state\.data\.quizLive : null/u, "the public live quiz still reaches the scene");
});

test("transport nits: abortable reads, alive timeout, visibility refresh, no-EventSource fallback, key per token", () => {
  const feed = sources["screen-feed.ts"];
  assert.match(feed, /typeof EventSource === "undefined"/u, "a browser without EventSource stays in fallback polling");
  assert.match(feed, /lifecycle\.abort\(\)/u, "in-flight reads are aborted on unmount");
  assert.match(feed, /fetch\(`\$\{base\}\/alive`, \{[^}]*signal: controller\.signal/u, "alive has a timeout/abort");
  assert.match(feed, /document\.addEventListener\("visibilitychange", onVisible\)/u);
  assert.match(feed, /document\.removeEventListener\("visibilitychange", onVisible\)/u);
  assert.match(feed, /terminalStatus\(response\.status, await errorCode\(response\)\)/u, "404/410 are terminal only with our code");
  assert.match(feed, /next\.onopen = \(\) => \{ if \(source === next\) dispatch\(\{ type: "stream-open" \}\); \};/u);
  assert.match(sources["page.tsx"], /<ScreenDisplay key=\{token\} token=\{token\}/u);
});

test("scene frame and timetable: the stale line uses the server clock; the event date, other-day dates and live use it too", () => {
  const scenes = sources["ScreenScenes.tsx"];
  assert.match(scenes, /staleSince\(lastGoodMs, \(nowMs \|\| Date\.now\(\)\) \+ offsetMs\)/u, "server lastGoodMs is compared with a server-clock now");
  assert.match(scenes, /sessionLive\(session, eventDate, now\)/u);
  assert.match(scenes, /const date = session\.date \|\| fallbackDate;/u);
  assert.match(scenes, /session\.date && session\.date !== eventDate \? session\.date\.slice\(5\)/u, "another day keeps its MM-DD");
  assert.match(scenes, /<SceneFrame scene="timetable" dateLabel=\{dateLabel\}/u, "the date pill, as on the legacy program frame");
  assert.match(scenes, /key=\{`\$\{index\}-\$\{session\.id \|\| session\.title\}`\}/u, "index-safe keys");
});

test("the external rotation keeps each frame for ROTATION_MS: it ticks every second and advances only when frameSince is old enough", () => {
  assert.match(board, /now - prev\.frameSince >= ROTATION_MS\s*\?\s*\{ \.\.\.prev, frame: prev\.frame \+ 1, frameSince: now \}/u);
  assert.match(board, /\}, 1000\);\s*return \(\) => window\.clearInterval\(id\);\s*\}, \[externalOn\]\);/u);
});

test("portrait board scenes stack the join card under the question; landscape and phone rules stay untouched", () => {
  const css = read("apps/web/app/screen/[slug]/board-stage.module.css");
  const portrait = css.slice(css.indexOf("@media (orientation: portrait) and (min-width: 761px)"));
  assert.ok(portrait.length > 100, "the portrait block exists");
  // 세로 규칙은 독립 스크린(data-surface="display")에만 걸린다: 기존 /screen/[slug] 보드는 그대로다.
  const selectors = portrait.split("{").map((part) => part.split("}").pop().trim()).filter((part) => part.startsWith(".dark"));
  assert.ok(selectors.length > 8, "the portrait rules are present");
  for (const selector of selectors) assert.ok(selector.startsWith('.dark[data-surface="display"]'), `${selector} is scoped to the display surface`);
  assert.equal((board.match(/data-surface=\{readOnly \? "display" : undefined\}/gu) ?? []).length, 2, "both the scene section and the rotation section carry the surface mark");
  assert.equal((board.match(/data-surface=/gu) ?? []).length, 2, "no other place sets it");
  assert.match(portrait, /\[data-join="true"\]\[data-quiz\] \{ grid-template-rows: auto auto minmax\(0, 1fr\); \}/u);
  assert.match(portrait, /\.joinCard \{[^}]*grid-row: 3;[^}]*justify-self: center;/u);
  // 가로 전광판의 QR 카드 규칙(오른쪽 열)은 그 자리에 그대로다.
  assert.match(css, /\.joinCard \{\s*grid-column: 2;\s*grid-row: 1 \/ span 2;/u);
  assert.match(css, /\.joinQr \{ width: min\(30vh, 100%\); height: auto; aspect-ratio: 1; \}/u);
});

test("an external board never polls; the shared apply path and the poll loop keep their asserted strings", () => {
  // 외부 피드면 폴링 효과는 곧바로 돌아간다.
  assert.match(board, /\/\/ The screen feed owns the transport for an external board\.\s*if \(externalRef\.current\) return;/u);
  assert.match(board, /applyPayloadRef\.current = \(payload: object\) =>/u);
  assert.match(board, /if \(!applyPayloadRef\.current\(payload\)\) failed = true;/u);
  // 다른 시험이 읽는 폴링 코드와 문구는 그 자리에 그대로다.
  for (const kept of [
    "const POLL_MS = 5000;", "const ACTIVE_DRAW_POLL_MS = 1000;", "const POLL_TIMEOUT_MS = 8000;", "const ROTATION_MS = 5000;",
    "serverOffsetRef.current = serverDate - Date.now();", 'res.headers.get("date")',
    "`/api/public/events/${encodeURIComponent(slug)}`", "[slug, pollDelay]", "backoff = failed;",
    "document.addEventListener(\"visibilitychange\", onVisibilityChange);", "행사장 화면 출력이 꺼져 있습니다",
    "화면을 켜면 행사 안내가 표시됩니다", "잠시 후 화면이 표시됩니다", "연결 확인 중 · 마지막 화면입니다",
    "행사를 찾을 수 없습니다", 'aria-label="화면 오류"', "useScreenWakeLock(true);",
  ]) assert.ok(board.includes(kept), `${kept} stays in DisplayBoard`);
  assert.match(board, /backoff = failed;\s*scheduleNext\(\);/u);
  assert.doesNotMatch(board, /<button|ProductButton|새로고침|다시 시도|운영자|확인하세요/u, "the venue board still says nothing to operate");
  // 같은 이름의 export는 그대로 하나뿐이다.
  assert.equal((board.match(/export default function DisplayBoard\(/gu) ?? []).length, 1);
});

test("revoked, ended and the standby stages say what the spec says and keep no last frame", () => {
  const display = sources["ScreenDisplay.tsx"];
  assert.ok(display.includes("이 화면의 연결이 끝났습니다"));
  assert.ok(display.includes("행사가 종료되었습니다"));
  for (const key of ['"not-ready"', '"feature-off"', '"desk-missing"']) assert.ok(display.includes(key), `${key} has its own words`);
  assert.match(display, /useScreenWakeLock\(true\)/u);
  assert.match(display, /stageStyles\.stateStage/u, "the same neutral dark stage as the board's own states");
  // 종료 상태에서는 피드가 봉투를 비운다.
  assert.match(sources["screen-feed.ts"], /function terminal\([^)]*\): FeedState \{[^}]*envelope: null/su);
});

test("the feed follows the transport contract: watchdog, alive, backoff, stale line, no polling while live", () => {
  const feed = sources["screen-feed.ts"];
  assert.match(feed, /WATCHDOG_MS = 35000/u);
  assert.match(feed, /STALE_MS = 35000/u);
  assert.match(feed, /ALIVE_MS = 30000/u);
  assert.match(feed, /RECONNECT_DELAYS_MS = \[3000, 6000, 12000, 24000, 30000\]/u);
  assert.match(feed, /`\$\{base\}\/alive`/u);
  assert.doesNotMatch(feed, /x-screen-version|versionAhead/u, "alive is presence only");
  assert.match(feed, /REPLACED_PAUSE_MS = 60000/u);
  assert.match(feed, /reason === "replaced" \? REPLACED_PAUSE_MS : 0/u);
  assert.match(feed, /response\.status === 429\) return \{ kind: "busy" \}/u);
  assert.match(feed, /state\.phase === "fallback"\s*\?\s*\{ active: true/u, "polling exists only in fallback");
  assert.match(sources["ScreenScenes.tsx"], /연결 확인 중 · 마지막 화면입니다/u);
});

test("the new scenes size from min(vw, vh), handle portrait, keep Korean words whole and use tokens only", () => {
  const css = sources["screen-scenes.module.css"];
  assert.match(css, /--u: min\(1vw, 1vh\)/u);
  assert.match(css, /@media \(orientation: portrait\)/u);
  assert.match(css, /word-break: keep-all/u);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/u, "no raw hex colours");
  assert.doesNotMatch(css, /rgba?\(/u, "colours come from tokens");
  // 같은 무대 클래스를 쓴다: 새 장면이 새 디자인 체계를 만들지 않는다.
  assert.match(sources["ScreenScenes.tsx"], /display-board \$\{stageStyles\.dark\}/u);
  assert.match(sources["ScreenScenes.tsx"], /className="display-header"/u);
  assert.match(sources["ScreenScenes.tsx"], /className="display-footer"/u);
});
