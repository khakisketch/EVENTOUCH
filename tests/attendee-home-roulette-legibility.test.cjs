// Participant roulette legibility + vote-hierarchy behavior contracts (static).
// No browser/DB/server: asserts the source keeps sector-legend-server mapping,
// position-independent helper copy, exact-own vote marking, and untouched
// spin/result mechanics.
"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const shell = fs.readFileSync(
  path.join(root, "apps/web/app/event/[slug]/home/HomeShell.tsx"),
  "utf8"
);
// 2026-12-29: the roulette card (wheel, legend, result) moved out of the shell; the console's 「화면 꾸미기」 draws the same one.
const card = fs.readFileSync(
  path.join(root, "apps/web/app/event/[slug]/home/RouletteCard.tsx"),
  "utf8"
);

// 2026-12-30: the wheel's picture itself is WheelFace.tsx; the TV draws the same one (screen/[slug]/WheelScene.tsx).
const face = fs.readFileSync(
  path.join(root, "apps/web/app/event/[slug]/home/WheelFace.tsx"),
  "utf8"
);

// 2026-12-29 (owner, 시안): the names are written inside the wheel, one line under it, one button at the bottom of the screen.
const { loadWebModule } = require("./helpers/web-module.cjs");
const { WHEEL_HUB, WHEEL_RIM, NAME_LINE, nameWidth, wheelNames } = loadWebModule("lib/wheel-names.ts");

/** Every corner of a name's block, measured inside its own slice: from the hub to the rim, and between the slice's two sides. */
function stays(count, fit) {
  return fit.lines.every((lines) => {
    const half = Math.max(...lines.map(nameWidth)) * fit.size / 2, tall = lines.length * fit.size * NAME_LINE / 2;
    const inner = fit.radius - tall, outer = fit.radius + tall;
    return inner > WHEEL_HUB && Math.hypot(half, outer) < WHEEL_RIM && (count < 3 || Math.atan2(half, inner) < Math.PI / count);
  });
}

test("prize names go inside the wheel only when every one of them fits its slice", () => {
  const short = ["커피 쿠폰", "텀블러", "에코백", "여행용 우산", "다음 기회에"];
  for (let count = 1; count <= 10; count += 1) {
    const fit = wheelNames(Array.from({ length: count }, (_, index) => short[index % short.length]));
    assert.ok(fit && fit.size >= 16 && stays(count, fit), `${count}: ${JSON.stringify(fit)}`);
  }
  const mockup = wheelNames(short);
  assert.deepEqual([mockup.size, mockup.lines], [20, short.map((name) => [name])], "the owner's mockup: one line, 20 of 320");
  assert.deepEqual(wheelNames(["스타벅스 기프티콘 5만원권", "꽝", "에코백", "텀블러"]).lines[0], ["스타벅스", "기프티콘 5만원권"], "a longer one breaks between words");
  for (const names of [
    ["아주아주기이이이이인경품이름입니다하나둘셋", "꽝", "에코백", "텀블러"], // no word to break at
    ["프리미엄 무선 노이즈 캔슬링 헤드폰 한정판 실버 에디션", "꽝", "에코백", "텀블러"],
    Array.from({ length: 20 }, () => "커피 쿠폰"),
    ["커피", ""], [],
  ]) assert.equal(wheelNames(names), null, JSON.stringify(names));
});

test("whatever the names and their number, a name that is written stays in its slice", () => {
  const pool = ["꽝", "1등", "텀블러", "커피 쿠폰", "다음 기회에", "여행용 접이식 우산", "Airpods Pro 2", "5만원 상품권", "치킨", "ABC MART 상품권", "행운의 열쇠 🔑"];
  let drawn = 0;
  for (let count = 1; count <= 20; count += 1) for (let from = 0; from < pool.length; from += 1) {
    const fit = wheelNames(Array.from({ length: count }, (_, index) => pool[(from + index * 3) % pool.length]));
    if (fit) { drawn += 1; assert.ok(stays(count, fit), `${count}/${from}: ${JSON.stringify(fit)}`); }
  }
  assert.ok(drawn > 40, `${drawn}`);
});

test("names that do not fit leave numbers on the wheel and one name to a line under it", () => {
  assert.match(card, /names \|\| !prizes\.length \? null : \(\s*<ol className=\{styles\.wheelPrizes\} aria-label="룰렛 경품 목록">/u);
  assert.match(card, /<li key=\{prize\.id\}><b>\{wheelNumber\(prize, index\)\}<\/b><span>\{prize\.label/u, "the number on the slice is the number in the list");
  assert.match(face, />\{wheelNumber\(prize, index\)\}<\/text>/u, "both sides number it with the same function");
  assert.match(face, /transform=\{`rotate\(\$\{-rest\} \$\{number\.x\} \$\{number\.y\}\)`\}/u, "numbers stand upright at rest: 6 and 9 are not mixed up");
  assert.match(card, /rest=\{rotation\}/u);
  assert.match(face, /fill=\{readableInk\(fill\)\}/u, "a name reads on whatever colour its slice has");
});

test("the wheel stops on the server's prize, and one button says where the spin is", () => {
  assert.match(card, /ROULETTE_SPIN_TURNS \* 360 \+ wheelRest\(settlingIndex/u);
  assert.match(card, /wheelRest\(resultIndex, prizes\.length\)/u);
  assert.match(card, /function roulettePrizeIndex\(prizes: RoulettePrize\[\], result: RouletteResult\)/u);
  assert.match(shell, /prefers-reduced-motion/u);
  assert.match(card, /onTransitionEnd/u);
  assert.match(card, /label: result \? "이미 돌렸습니다" : spinning \? "돌아가는 중" : look\?\.button \|\| "돌리기", disabled: result !== null \|\| spinning/u);
  assert.match(card, /<p>내 결과 · <strong>\{result\.label/u);
  assert.match(card, /look\?\.guide \|\| "한 번 돌릴 수 있습니다\."/u);
  assert.match(card, /칸의 크기는 당첨 확률과 관계없습니다\./u);
  assert.match(card, /pointing=\{!result \|\| resultIndex >= 0\}/u, "a prize that is no longer on the wheel is not pointed at");
});

test("published vote rows keep full order/counts and mark only stored picks", () => {
  // Sort and shape unchanged: full list, count desc then order asc.
  assert.match(shell, /b\.count - a\.count \|\| a\.team\.order - b\.team\.order/u);
  // Own markers derive exactly from stored picks intersected with teams.
  assert.match(shell, /ownPicks\.map\(\(pick\) => pick\.teamId\)\.filter\(\(teamId\) => teams\.some/u);
  assert.match(shell, /ownTeamIds\?\.has\(team\.id\) === true/u);
  assert.match(shell, /내 선택<\/span>/u);
});

test("vote guidance on the published background uses adaptive ink, never fixed gray", () => {
  const css = fs.readFileSync(
    path.join(root, "apps/web/app/event/[slug]/home/home.module.css"),
    "utf8"
  );
  // Titles follow the adaptive ink (fallback preserves today's rendering);
  // secondary copy follows the adaptive copy. Unconditional muted (#626B78)
  // reads 3.79:1 on the default #B9DEF0 and collapses on dark styles.
  for (const selector of ["\\.voteSubmittedText", "\\.voteStateTitle", "\\.voteTitle"]) {
    assert.match(
      css,
      // Reopened 2026-11-20: the ground ink comes from the attendee surface first (--ev-ground-ink).
      new RegExp(`${selector}\\s*\\{[^}]*color:\\s*var\\(--ev-ground-ink,\\s*var\\(--home-background-ink,\\s*var\\(--ink\\)\\)\\)`, "u"),
      `${selector} must use adaptive ink`
    );
  }
  for (const selector of ["\\.voteSubmittedNote", "\\.voteStateNote", "\\.voteCount"]) {
    assert.match(
      css,
      new RegExp(`${selector}\\s*\\{[^}]*color:\\s*var\\(--ev-ground-ink,\\s*var\\(--home-background-copy\\)\\)`, "u"),
      `${selector} must use adaptive copy`
    );
  }
  // Scope guard: the bright result panel keeps its own card-scoped colors.
  // If the container inherited adaptive (white-on-dark) ink, chips and counts
  // inside the light panel would flip to unreadable white-on-light.
  const submittedBlock = css.match(/\.voteSubmitted\s*\{[^}]*\}/u);
  assert.ok(submittedBlock, ".voteSubmitted block exists");
  assert.doesNotMatch(submittedBlock[0], /home-background-(ink|copy)/u);
});

test("home surface ink guarantees the 4.5 floor into the mid-luminance band", () => {
  // Brand-adjacent dark/light first; pure black/white escalation only when
  // neither clears the floor (with margin). Mid-tones like #75828E fall in
  // the gap where both brand candidates sit below 4.5:1.
  // The ink rule lives in lib/attendee-home.ts (readableInk) so the home, the
  // event guide, engagement and the event palette share one algorithm.
  // Reopened 2026-11-20: moved out of home-surface.ts by the attendee
  // design-system foundation; the 4.55 guard and the black/white escalation are unchanged.
  const surface = fs.readFileSync(path.join(root, "apps/web/lib/home-surface.ts"), "utf8");
  const ink = fs.readFileSync(path.join(root, "apps/web/lib/attendee-home.ts"), "utf8");
  assert.match(shell, /homeSurfaceStyle\(state\.homeStyle\)/u, "the home draws its ground through the shared helper");
  assert.match(surface, /readableInk\(homeStyle\.backgroundColor\)/u, "the ground ink is the shared pick");
  assert.match(surface, /"--home-background-copy": ink/u);
  assert.match(ink, /contrastRatio\(INK_DARK, color\) >= contrastRatio\(INK_LIGHT, color\)/u);
  assert.match(ink, /export const INK_FLOOR = 4\.55/u);
  assert.match(ink, /contrastRatio\(ink, color\) < INK_FLOOR/u);
  assert.match(ink, /"#000000"/u);
});

test("participant guidance/result copy wraps by eojeol, data and banner untouched", () => {
  const css = fs.readFileSync(
    path.join(root, "apps/web/app/event/[slug]/home/home.module.css"),
    "utf8"
  );
  // No mid-syllable breaking anywhere on the participant surface.
  assert.doesNotMatch(css, /word-break:\s*break-all/u);
  const keepAllBlocks = css.match(/[^{}]*\{[^}]*word-break:\s*keep-all[^}]*\}/g) || [];
  assert.ok(keepAllBlocks.length > 0, "at least one keep-all rule exists");
  const guidanceCovered = keepAllBlocks.some(
    (block) => block.includes(".eticketNote") && block.includes(".wheelWords")
  );
  assert.ok(guidanceCovered, "broken notes (eticket, under the wheel) share the keep-all rule");
  // Customer published banner and prize/team/result/winner data names must not
  // be pulled into the chrome wrapping rule: no content change, only wrapping.
  for (const block of keepAllBlocks) {
    assert.doesNotMatch(
      block,
      /\.eventTitle|\.heroSubtitle|\.wheelPrizes|\.teamName|\.luckyWinnerList|\.personalRewardItem/u
    );
  }
});
