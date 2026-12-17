'use strict';

// Approved rewards composition (2026-11-14): an oversight screen, not a
// handout desk. One row of count tabs (was: summary card with ring + tiles), then a
// flat ledger by urgency with recipient avatars. Change it only on a new owner
// decision.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'apps/web/app/console/events/[id]/rewards');
const read = (name) => fs.readFileSync(path.join(DIR, name), 'utf8');
const rewards = read('RewardsWorkspace.tsx');
const css = read('rewards.module.css');

test('approved rewards design stays locked: summary card, then a ledger by urgency', () => {
  // Reopened 2026-11-20 (owner: 카드 띠도 개수 탭으로): the summary card (ring + three tiles) is one
  // row of count tabs; the progress stays a quiet "지급 완료 n / m" text beside it.
  assert.match(rewards, /<CountTabs\s+className=\{styles\.rewardTabs\}\s+ariaLabel="상태별 보기"/u);
  assert.doesNotMatch(rewards, /styles\.ring|styles\.tile|styles\.summary/u, 'no ring or tiles');
  for (const tone of ['attention', 'waiting', 'received']) assert.match(rewards, new RegExp(`key: "${tone}"`, 'u'), `${tone} tab`);
  assert.match(rewards, /key: "attention", label: "확인 필요", count: countAttention, tone: "wait"/u, 'blocked prizes are waiting work (amber)');
  assert.match(rewards, /label: "확인 필요"[\s\S]*label: "지급 대기"[\s\S]*label: "완료·취소"/u, 'groups read 확인 필요 → 지급 대기 → 완료·취소');
  // Reopened 2026-11-20 (디자인 시스템 적용): rows are the shared ListRow + ConsoleAvatar + StatusPill; 완료·취소 is folded.
  assert.match(rewards, /<ListRow[\s\S]{0,200}leading=\{<ConsoleAvatar name=\{unassigned \? "\?"/u, 'rows lead with the recipient, an unassigned company win shows "?"');
  assert.match(rewards, /<StatusPill tone="ok" size="sm">수령 완료<\/StatusPill>/u);
  assert.match(rewards, /group\.key === "done"[\s\S]{0,400}<details key=\{group\.key\} className=\{styles\.doneFold\}/u, '완료·취소 is folded away from the waiting work');
  assert.doesNotMatch(rewards, /ConsoleToolbar|consoleUiStyles\.recordRow/u, 'no toolbar or record rows');
});

test('a blocked prize never offers 수령 처리; cancel hides inside the row; confirms and recovery stay', () => {
  assert.match(rewards, /const canFulfill = state\.featureOn && canAct && \(reward\.status === "READY" \|\| reward\.status === "FAILED"\) && !reward\.participantIssue;/u);
  assert.match(rewards, /variant="destructive"[\s\S]{0,260}경품 취소<\/ProductButton>/u, 'cancel lives in the expanded row');
  assert.match(rewards, /aria-expanded=\{expanded\}\s+aria-controls=\{bodyId\}/u, 'the row opens with a 상세 disclosure button');
  assert.match(rewards, /<ConsoleConfirm/u, 'fulfil and cancel keep their in-place confirmation');
  assert.match(rewards, /reward-recovery-heading/u, 'uncertain-outcome recovery stays at the top');
  assert.match(rewards, /id=\{`reward-participant-\$\{reward\.id\}`\} role="note"/u, 'the full reason sentence stays readable');
  // Reopened 2026-11-26: the link uses the menu name 럭키드로우·투표.
  assert.match(rewards, /럭키드로우·투표에서 수령자 지정/u);
  assert.match(rewards, /참가자 명단에서 확인/u);
  assert.match(rewards, /기프티콘 지급\(모의\)/u, 'gift fulfilment still says mock');
});

test('state is shape + colour, tokens only, 44px targets, one line per row on phones', () => {
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/u);
  // State is the StatusPill word plus the avatar tone (ok / wait / neutral), never colour alone.
  assert.match(rewards, /const avatarTone: ConsoleAvatarTone = reward\.status === "RECEIVED" \? "ok"/u);
  // Reopened 2026-11-20 (shared gaps): the 44px action floor is the one shared `.product-action` rule (product-ui.css);
  // per-screen `min-height: 44px` repeats were no-ops and are gone.
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'app', 'product-ui.css'), 'utf8'), /\.product-action \{[^}]*min-block-size: var\(--control-min-size\)/su, 'every action keeps a 44px target');
  assert.doesNotMatch(css, /\.rowFoot :global\(\.product-action\)/u, '44px targets come from the shared floor');
  assert.match(css, /@media \(max-width: 768px\)[\s\S]*\.rowActions\s*\{[^}]*padding/u, 'on phones the action drops under the row');
  assert.doesNotMatch(css, /font-weight:\s*[1-9]\d\d\b/u, 'weights are tokens');
});

// Reopened 2026-11-19: same composition, stronger presentation. The search carries a
// glyph, group headings a mark and count (the tile share bars went with the tiles on 2026-11-20).
test('Reopened 2026-11-19: search has a glyph, groups have a mark and count', () => {
  assert.match(rewards, /<SearchIcon \/>/u);
  assert.match(rewards, /className=\{styles\.groupCount\}/u);
  assert.match(css, /\.row \+ \.row \{ border-top: 1px solid var\(--line\); \}/u);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/u);
});

// Narrow read-only reward detail (2026-12-03, W23): the expanded row reads the
// existing source (draw / roulette / stamp / absent legacy), the handout times
// (registration vs actual handout, unreceive history with reason and the
// earlier handout it undid), and nothing else. No inference, no new surface.
test('expanded detail shows the existing source, handout times and unreceive history (read-only)', () => {
  // Source is a closed read of source.kind; unknown or absent kinds read as no origin record.
  assert.match(rewards, /sourceKind: "" \| "draw" \| "roulette" \| "stamp"/u);
  assert.match(rewards, /source\?\.kind === "draw" \|\| source\?\.kind === "roulette" \|\| source\?\.kind === "stamp" \? source\.kind : ""/u);
  // The source sentence stands alone: no unassigned recipient guard, no
  // permission checks. Links are display-only disclosure, not write-gated.
  assert.doesNotMatch(rewards, /\{!unassigned \? \(\s*<p>\s*출처/u);
  // Registration vs actual handout stay apart; gift handout still says mock and never claims real fulfilment.
  assert.match(rewards, /등록 \{formatTime\(reward\.at\)\}/u);
  assert.match(rewards, /수령 \$\{reward\.claimAt \? formatTime\(reward\.claimAt\) : "시각 기록 없음"\}/u);
  assert.match(rewards, /미수령\(기프티콘 미연동, 실제 발송 아님\)/u);
  // Known-unreceived states say 미수령; an unknown status says 상태 확인 필요,
  // never a false claim of either handout or non-handout.
  assert.match(rewards, /reward\.status === "READY" \|\| reward\.status === "PENDING" \|\| reward\.status === "FAILED"[\s\S]{0,120}\? " · 미수령"/u);
  assert.match(rewards, /: " · 상태 확인 필요"/u);
  // Every unreceive keeps its reason and the earlier handout time it undid.
  assert.match(rewards, /row\.kind !== "unreceive"[\s\S]{0,200}priorClaimAt/u);
  assert.match(rewards, /수령 취소 \{formatTime\(entry\.at\)\}/u);
  assert.match(rewards, /직전 수령 \$\{formatTime\(entry\.priorClaimAt\)\}/u);
  assert.match(rewards, /사유: \$\{entry\.reason\}/u);
  // No actor ids enter client state and no name is inferred.
  assert.doesNotMatch(rewards, /claimActor|assignedBy|actorName|actor\.name/u);
  assert.doesNotMatch(rewards, /claim\?\.actor|row\.actor|entry\.actor/u);
});

test('detail navigation reuses existing pages only: confirmed draw program, roulette setup, stamp goal (ghost links)', () => {
  // A draw link appears only when the program still exists in this bootstrap.
  assert.match(rewards, /drawProgramKnown: programId \? drawTitles\.has\(programId\) : false/u);
  assert.match(rewards, /reward\.sourceKind === "draw" && reward\.drawProgramKnown \? <>/u);
  assert.match(rewards, /<ProductLink variant="ghost" href=\{drawHref\}>럭키드로우·투표에서 보기/u);
  // Roulette links need the draw feature that owns the setup page.
  assert.match(rewards, /drawOn: Array\.isArray\(event\.features\) && event\.features\.includes\("draw"\)/u);
  assert.match(rewards, /reward\.sourceKind === "roulette" && reward\.drawOn \? <>/u);
  assert.match(rewards, /\/draws#draws-roulette.*룰렛 설정 보기 ›/su);
  // Stamp links are gated on the active stamp feature; a turned-off goal never advertises its setup.
  assert.match(rewards, /stampOn: Array\.isArray\(event\.features\) && event\.features\.includes\("stamp"\)/u);
  assert.match(rewards, /reward\.sourceKind === "stamp" && reward\.stampOn \? <>/u);
  assert.match(rewards, /\/booths#ops-stamp-goal.*스탬프 완주 설정 보기 ›/su);
  // X7 (2026-12-08): 부스 관리 opens the 부스 tab; nothing here leads to the reception setup view's booth anchors any more.
  assert.match(rewards, /\/booths`\}>부스 관리<\/ProductLink>/u);
  assert.doesNotMatch(rewards, /operations\?setup=1|operations#ops-/u);
  // No new secondary (white bordered) buttons: the ceiling test pins ProductButton at 4.
  const tags = [];
  const re = /<ProductButton\b/g;
  let found;
  while ((found = re.exec(rewards))) {
    let i = found.index + 14, depth = 0, quote = null;
    for (; i < rewards.length; i++) {
      const c = rewards[i];
      if (quote) { if (c === quote && rewards[i - 1] !== '\\') quote = null; continue; }
      if (depth > 0 && (c === '"' || c === "'" || c === '`')) { quote = c; continue; }
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    tags.push(rewards.slice(found.index, i));
  }
  assert.equal(tags.filter((tag) => /variant="secondary"/.test(tag)).length, 4);
});
