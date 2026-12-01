'use strict';

// Source contract only; rendered ordering and interaction require the isolated build audit.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', 'apps/web/app/console/events/[id]');
const source = fs.readFileSync(path.join(root, 'EventOverview.tsx'), 'utf8');
const css = fs.readFileSync(path.join(root, 'event-overview.module.css'), 'utf8');

test('operator reading order puts work and actual metrics before the schedule', () => {
  const render = source.slice(source.indexOf('<div className={overview.canManageEvent ?'));
  const queue = render.indexOf('{!preparing && currentStage !== "ARCHIVED" ? nowSection : null}');
  const metrics = render.indexOf('headingId="event-metrics-heading"');
  const schedule = render.lastIndexOf('headingId="event-runbook-heading"');
  assert.ok(queue >= 0 && queue < metrics && metrics < schedule, 'active queue precedes metrics and schedule');
  assert.match(render, /!preparing && currentStage !== "ARCHIVED" \? nowSection : null/u, 'archived stage suppresses only the queue section');
  // Reopened 2026-11-27: before the event the queue is an exception strip above the board, shown only with items.
  assert.ok(render.indexOf('{preparing && nowItems.length ? nowSection : null}') < render.indexOf('{prepHero}'));
  assert.match(css, /"queue metrics" "runbook runbook"/);
  assert.match(css, /"queue" "metrics" "runbook"/);
});

test('finished and preparation priorities precede the schedule without an archived empty queue', () => {
  const render = source.slice(source.indexOf('<div className={overview.canManageEvent ?'));
  const status = render.indexOf('headingId="event-close-status-heading"');
  const queue = render.indexOf('{!preparing && currentStage !== "ARCHIVED" ? nowSection : null}');
  const metrics = render.indexOf('headingId="event-metrics-heading"');
  const schedule = render.lastIndexOf('headingId="event-runbook-heading"');
  assert.ok(status >= 0 && status < queue && queue < metrics && metrics < schedule);
  assert.match(render, /!preparing && currentStage !== "ARCHIVED" \? nowSection : null/u, 'archived events omit the active queue');
  assert.ok(schedule > metrics, 'schedule follows the metrics in JSX');
  assert.match(source, /preparing \? \(/u, 'preparation branch remains explicit');
  assert.match(source, /id="event-readiness-heading"/u, 'preparation keeps its readiness section');
  assert.match(render, /href=\{eventCloseHref\(eventId\)\}/);
  assert.match(render, /href=\{`\$\{base\}\/reports`\}/);
  assert.match(css, /"status status" "metrics metrics" "runbook runbook"/);
  assert.match(css, /"status" "metrics" "runbook"/);
});

test('overview retains accurate filters, counts and recovery surfaces', () => {
  assert.match(source, /status=PENDING/);
  assert.match(source, /const notEnteredRosterHref = `\$\{approvedRosterHref\}&attendance=NOT_ENTERED`;/);
  assert.match(source, /approvedRosterHref = `\$\{base\}\/participants\?status=APPROVED`/);
  assert.match(source, /overview\.everIn/);
  assert.match(source, /overview\.approved/);
  assert.match(source, /overview\.confirmedNotEntered/);
  for (const marker of ['기간 분석', '현재·다음 일정', '최근 출입', '이전에 불러온 내용은 유지됩니다']) {
    assert.ok(source.includes(marker), marker);
  }
});

// Overview design: approved 2026-11-13, reopened and redesigned by the owner on 2026-11-19 (readiness board before the event, entry board during it). See DESIGN.md "운영 현황 확정 구성"; change only with a new user decision.
test('approved overview design stays locked', () => {
  // Stage boards (2026-11-19): preparing = ring + counts + cards, live = dark entry card + four KPI cards.
  const boardCss = fs.readFileSync(path.join(root, 'event-overview-board.module.css'), 'utf8');
  // Reopened 2026-11-27 (owner: 화살표가 너무 많고 아래 영역이 쓸모없다): the readiness card holds the stage
  // steps, ring, go-live action and checklist; the count card holds counts, capacity bar and 14-day trend.
  assert.match(source, /\{prepHero\}\s*\{liveBoard\}/u);
  assert.doesNotMatch(source, /prepCards/u, 'no separate readiness section under the board');
  assert.match(source, /<ol className=\{board\.steps\} aria-label="진행 단계">/u, 'stage reads as steps, not an arrow sentence');
  assert.doesNotMatch(source, /<span aria-hidden="true"> → <\/span>/u);
  assert.match(source, /<Link variant="secondary" href=\{`\$\{base\}\/settings#settings-stage`\}>\{goLiveReady \? "진행 중으로 전환"/u, 'one go-live action in the board');
  assert.doesNotMatch(source, /ArrowRightIcon/u, 'no arrow glyphs on the overview');
  assert.match(boardCss, /\.ring \{[^}]*conic-gradient\(var\(--brand\)/su, 'readiness reads as a ring');
  assert.match(boardCss, /\.liveDark \{[^}]*var\(--ink\)/su, 'the live card is ink');
  assert.match(boardCss, /\.boardLayout\.boardLayout \{[^}]*align-items: stretch/su, 'the board stretches across the page');
  const queue = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/ConsoleTaskQueue.tsx'), 'utf8');
  // Entry: ink bar, one legend, one roster link, shared by live and finished summaries.
  // Reopened 2026-11-29 (운영 현황 압축): the live card no longer repeats 입장/미입장 under the bar; only the finished summary keeps the legend.
  assert.equal((source.match(/\{entryLegend\((true|currentStage !== "ARCHIVED")\)\}/g) || []).length, 1, 'only the finished summary keeps the legend');
  assert.match(source, /\{entryLegend\(currentStage !== "ARCHIVED"\)\}/u);
  assert.equal((source.match(/className=\{styles\.liveRosterLinks\}/g) || []).length, 1, 'one legend block');
  assert.doesNotMatch(source, /styles\.(entryFoot|notEntered)\b/u, 'no roster tiles');
  assert.match(css, /\.entryFill \{[^}]*background: var\(--ink\)/su, 'progress reads in ink');
  assert.match(css, /\.entryRate \{\s*color: var\(--ink\)/u);
  // Header (reopened 2026-12-02, E1·E2): no stage chip and no stage/intake menu; the intake state and D-day are read-only
  // StatusPill, and the live overview keeps that slim header row on wide screens.
  assert.doesNotMatch(css, /\.dDay\b/u, 'the countdown is a StatusPill now, not custom text');
  assert.match(source, /<StatusPill tone="neutral" title="일정 표시이며 단계는 자동 변경되지 않습니다\.">/u);
  assert.doesNotMatch(css, /\.intakeBadge/u, 'the intake state is the IntakeStatusPill now');
  assert.match(source, /<IntakeStatusPill stage=\{currentStage\} registrationOpen=\{overview\.registrationOpen\} \/>/u);
  assert.doesNotMatch(source, /StageMenu|IntakeMenu|StageIntakeMenus|stageTone/u, 'no stage chip or stage/intake menu in the overview header');
  assert.doesNotMatch(source, /phoneHeaderOnly/u, 'the live overview keeps its header row (the intake and countdown pills live there)');
  // Recent activity: Reopened 2026-11-20 (디자인 시스템 적용) — shared ListRow rows: avatar, name + action pill, desk, clock.
  for (const marker of ['styles.checkTime', 'styles.checkLine', '<ConsoleAvatar', '<StatusPill', '<ListRow']) assert.ok(source.includes(marker), marker);
  // Exactly one primary on live: the hero owns it, so the queue never adds another.
  // Reopened 2026-11-20: while live, the one orange action opens 현장 모드; before that it opens 출입 관리.
  // Reopened 2026-12-01 (MVP 운영 단순화): the overview no longer links to 현장 모드; the one field link is 현장 관리.
  assert.match(source, /<Link variant=\{live \? "primary" : "ghost"\} href=\{`\$\{base\}\/operations`\}>현장 관리 열기<\/Link>/u);
  assert.doesNotMatch(source, /\/live`|현장 모드 열기/u, 'the overview has no link to 현장 모드');
  assert.match(queue, /variant=\{index === 0 \? "primary" : "ghost"\}/u);
  // Reopened 2026-11-27: each readiness row is one link (whole row), the destination name sits muted at the end.
  assert.match(source, /href=\{item\.href\}\s*data-state=\{item\.state\}/u);
  assert.match(source, /trailing=\{<span className=\{board\.checkGo\}>\{item\.action\}<\/span>\}/u);
  assert.equal((source.match(/key: "(intake|desk|program|page|message)"/g) || []).length, 5, 'five readiness cards');
  // The day schedule is a time bar on both board stages.
  assert.match(source, /<OverviewTimeline programs=\{overview\.programs\}/u);
  // 2026-11-29: the current/next line is the section description (title row on wide screens), not a line under the bars.
  assert.match(source, /description=\{timelineSummary\?\.kind === "running" \? <OverviewTimelineNow summary=\{timelineSummary\} \/> : undefined\}/u, 'only the running summary shares the head');
  assert.match(source, /\{timelineSummary\?\.kind === "next" \? <OverviewTimelineNow summary=\{timelineSummary\} \/> : null\}/u, 'the next line sits under the head');
  assert.match(source, /const timelineSummary = boardStage \? timelineNow\(overview\.programs, runbookDate, now\) : null;/u);
  assert.match(fs.readFileSync(path.join(root, 'event-overview.module.css'), 'utf8'), /\.timelineCard \[data-console-section-head\]:has\(p\) \{[^}]*"title desc action"/u);
});

// Reopened 2026-11-29 (owner: 운영 현황부터 기존 구도 유지하면서 압축): same composition, less empty height,
// so 지금 할 일 and the schedule title reach the first screen of a 1366x650 body. No text shrinks and no 44px target drops.
test('live overview compaction removes repeats and blank height without changing the composition', () => {
  const boardCss = fs.readFileSync(path.join(root, 'event-overview-board.module.css'), 'utf8');
  const shared = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/console-ui.module.css'), 'utf8');
  const liveAt = source.indexOf('const liveBoard = live ? (');
  const liveBoard = source.slice(liveAt, source.indexOf('const boardStage = preparing || live;'));
  // One stage pill: the header owns 진행 중, the dark card has no second chip and no legend/roster link under the bar.
  assert.doesNotMatch(source, /liveChip/u);
  assert.doesNotMatch(boardCss, /\.liveChip/u);
  assert.doesNotMatch(liveBoard, /entryLegend\(|liveRosterLinks/u, 'no 입장·미입장 legend under the live card');
  assert.match(liveBoard, /className=\{board\.liveTop\}>\s*<p className=\{board\.liveLabel\}>누적 입장<\/p>\s*\{fieldOperationsLink\}/u, 'label and the one primary share a row');
  assert.match(source, /\{dDay === "D-day" \? "오늘" : dDay\}/u, 'the event day still reads 오늘 once the card chip is gone');
  // Kept: the 집계 기준 note, the attendance-review warning, every roster link and the 기간 분석 line.
  assert.match(liveBoard, /<div className=\{board\.liveFoot\}>\{liveEntryBasis\}<\/div>/u);
  assert.match(liveBoard, /className=\{`\$\{styles\.metricConfig\} \$\{board\.liveNote\}`\}/u);
  assert.ok(!liveBoard.includes('board.liveFlow') && !liveBoard.includes('오늘 신청'), 'the live board has no today/7-day figures line (mostly zeros during the event); 기간 분석 is reached from 결과');
  // Reopened 2026-12-01 (owner: 카드로 충분하다): the live card stands alone; the four KPI rows beside it are gone.
  // 신청·참가 확정·미입장 are in the card's foot sentence, 승인 대기 stays in 지금 할 일, the roster is one rail item away.
  assert.doesNotMatch(liveBoard, /<ListRow as="div" density="dense"|board\.kpis|board\.kpiValue|board\.rowHint/u, 'no KPI list beside the live card');
  assert.match(fs.readFileSync(path.join(root, 'event-overview-board.module.css'), 'utf8'), /\.live \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/u, 'the live card spans the board');
  assert.doesNotMatch(liveBoard, /\bmeta=/u);
  assert.match(boardCss, /\.rowHint \{[^}]*color: var\(--muted\)[^}]*font-size: var\(--text-xs\)/su);
  assert.match(boardCss, /\.boardLayout\.boardLayout \{[^}]*gap: var\(--s4\)/su, 'board gap is one step tighter');
  assert.match(boardCss, /\.liveMain \{[^}]*grid-template-rows: minmax\(0, 1fr\) auto/su, 'the dark card fills the card when only a note follows');
  // Preparation keeps both cards and every item; its check rows take the same inline hint.
  assert.match(source, /title=\{<>\{item\.label\}<small className=\{board\.rowHint\}>\{item\.text\}<\/small><\/>\}/u);
  assert.match(source, /id="event-readiness-heading"/u);
  assert.match(source, /<div className=\{board\.countCard\}>/u);
  // Header: on wide screens the stage pill, intake and D-day lead the one top row and the check time + refresh close it (badges before actions); phones keep their rows.
  assert.match(shared, /\.pageHeader\[data-rail-named\] \.pageBadges \{ order: 1; \}\s*\.pageHeader\[data-rail-named\] \.pageActions \{ order: 2; margin-left: auto; \}/u);
  assert.match(shared, /grid-template-areas: "back back" "title title" "meta meta" "badges updated";/u, 'phone header keeps the badge row beside the check time');
  // Nothing shrinks to get there.
  assert.doesNotMatch(boardCss, /\.rowHint \{[^}]*font-size: (1[0-1]|[0-9])px/u);
  assert.doesNotMatch(boardCss, /overflow: hidden[^}]*\.kpis|\.kpis \{[^}]*overflow: (hidden|auto)/u);
});

test('compact work rows and mobile page action retain readable names and controls', () => {
  const queue = fs.readFileSync(path.join(__dirname, "..", "apps/web/app/console/console-ui/ConsoleTaskQueue.tsx"), "utf8");
  const queueCss = fs.readFileSync(path.join(__dirname, "..", "apps/web/app/console/console-ui/console-task-queue.module.css"), "utf8");
  assert.match(source, /<ConsoleTaskQueue items=\{queueItems\}/);
  assert.match(queue, /item\.hint \? <p className=\{styles\.hint\}>/);
  // 2026-12-01: 참가자 페이지 열기·링크 복사는 헤더에서 빠졌다. 공유는 참가자 화면의 행사 안내 QR 창이 맡고, 헤더에는 확인 시각과 새로고침만 남는다.
  assert.doesNotMatch(source, /참가자 페이지 열기|참가자 페이지 링크 복사|copyParticipantLink|participantPageHref|linkCopied|ExternalLinkIcon|pageLink/u);
  assert.match(source, /const headerActions = overview\.canManageEvent \? \(\s*<span className=\{`\$\{styles\.overviewUpdated\} console-header-updated`\}>/u, '확인 시각 묶음은 관리 권한에만 달려 있다');
  assert.match(source, /<ConsoleRefreshButton label="새로고침"/u);
  assert.doesNotMatch(source, /console-header-group/u);
  assert.match(source, /href=\{eventCloseHref\(eventId\)\}/);
  assert.match(queueCss, /\.queue > li \{ display: grid; grid-template-columns: minmax\(0, 1fr\) auto;/);
  assert.match(queueCss, /\.action\s*\{[^}]*min-height: var\(--control-min-size\)/s);
  const tokens = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/tokens.css'), 'utf8');
  assert.match(tokens, /--control-min-size:\s*44px/u, 'shared control token retains the 44px floor');
  assert.doesNotMatch(css, /pageLink/u, '열기 링크 스타일은 헤더와 함께 사라졌다');
  assert.match(css, /@media \(max-width: 768px\) \{\s*\.updatedLabel \{ display: none; \}/u, '폰에서는 확인 시각 접두어를 줄여 배지 줄에 맞춘다');
  const shared = fs.readFileSync(path.join(__dirname, "..", "apps/web/app/console/console-ui/console-ui.module.css"), "utf8");
  assert.match(shared, /grid-template-areas: "back back" "title title" "meta meta" "badges updated";/, "phone overview header keeps the check time in the badge row (no title-row actions any more)");
});

// 2026-11-19: below the stage board each stage keeps only its own companions, as cards.
test('stage decks split the lower overview by event stage', () => {
  assert.match(source, /data-stage=\{preparing \? "prep" : live \? "live" : "done"\}/u, 'the canvas names its stage');
  assert.match(source, /preparing && overview\.canManageEvent && overview\.checksAvailable && overview\.recent\.length === 0 \? null/u, 'no empty entry log before the event');
  assert.match(source, /className=\{styles\.periodStat\}><small>오늘 신청<\/small>/u, 'the signup flow is number tiles');
  assert.match(source, /aria-label=\{`최종 입장률 \$\{overview\.entryRate\}%`\}/u, 'the final summary leads with the result ring');
  assert.match(css, /\.cardDeck\[data-stage="live"\] > \.regionRecent \{ grid-column: 2; grid-row: span 3; \}/u, 'live feed sits beside the schedule on desktop');
  assert.match(css, /@media \(min-width: 1101px\) \{\s*\.cardDeck\[data-stage="prep"\] > \.regionRunbook/u, 'two-column placement is desktop-only');
});

// Reopened 2026-11-24 (owner: 경품 대기 한 줄, 링 필수 기준). See DESIGN.md "운영 현황 확정 구성".
test('live "지금 할 일" counts 경품 지급 대기 with the same definition as 현장 모드', () => {
  const rewardStatus = fs.readFileSync(path.join(__dirname, '..', 'apps/web/lib/reward-status.ts'), 'utf8');
  const liveModel = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/live/live-model.ts'), 'utf8');
  // One bucket definition feeds both screens: 현장 모드 buckets rewards with rewardBucket === "waiting".
  assert.match(liveModel, /rewardBucket\(text\(reward\.status\), rewardParticipantIssue\(owner\)\)/u);
  assert.match(liveModel, /if \(bucket !== "waiting"\) continue;/u);
  assert.match(rewardStatus, /else if \(bucket === "waiting"\) counts\.waiting \+= 1;/u);
  assert.match(source, /rewardWaiting: Array\.isArray\(event\.features\) && event\.features\.includes\("reward"\)\s*\? countRewardAttention\(workspace\)\?\.waiting \?\? null : null,/u, 'off or unreadable 경품 stays null');
  // Only while live, only above zero, and as a ghost link row, never a new primary.
  assert.match(source, /if \(live && overview\.rewardWaiting !== null && overview\.rewardWaiting > 0\) \{\s*nowItems\.push\(\{\s*key: "reward-waiting",\s*title: "경품 지급 대기",\s*count: `\$\{overview\.rewardWaiting\}건`,/u);
  const rowAt = source.indexOf('key: "reward-waiting"');
  const row = source.slice(rowAt, source.indexOf('});', rowAt));
  assert.match(row, /action: "경품 지급"/u);
  assert.match(row, /href: `\$\{base\}\/rewards`/u);
  assert.ok(source.indexOf('key: "approval"') < rowAt && source.indexOf('key: "message-attention"') < rowAt, 'it joins the same list after the existing 확인 필요 rows');
  // Reopened 2026-12-02 (F1–F4): live 지금 할 일 is a thin titled band; each task is one full-row link that tells its count once.
  assert.doesNotMatch(source, /nowWarnLine/u, 'the lone amber line is gone: 경품 지급 대기 is a normal row');
  assert.match(source, /title="지금 할 일"/u, 'the heading never carries a count');
  assert.match(source, /action=\{!live && \(nowItems\.length \|\| !preparing\)/u, 'live shows no total count or header action');
  assert.match(source, /"reward-waiting": \{ lead: "경품 ", tail: " 지급" \}/u);
  assert.match(source, /approval: \{ lead: "신청 ", tail: " 검토" \}/u);
  assert.match(source, /empty=\{live \? "지금 확인할 항목 없음"/u, 'live empty is one short line');
  assert.match(source, /"지금 확인할 운영 항목이 없습니다\."/u, 'other stages keep their all-clear line');
  assert.match(css, /\.liveOverview \.queueLive \{[^}]*border-top: 1px solid var\(--line\)[^}]*background: transparent/su, 'a hairline and no gray card');
  assert.match(css, /\.liveOverview \.queueIdle \{[^}]*background: var\(--success-soft\)/su, 'all-clear stays green');
  const queue = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/ConsoleTaskQueue.tsx'), 'utf8');
  const queueCss = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/console-task-queue.module.css'), 'utf8');
  assert.match(queue, /<Link variant="ghost" className=\{styles\.liveRow\} href=\{item\.href\} aria-describedby=\{item\.note \? `task-note-\$\{item\.key\}` : undefined\}>/u, 'the live row is one quiet link whose name is its visible action and count, described by its note');
  assert.match(queue, /<\/Link>\s*\{item\.note \? <span className=\{styles\.liveNote\} id=\{`task-note-\$\{item\.key\}`\}>/u, 'the note is outside the anchor, so the name matches the visible link text');
  assert.match(queueCss, /\.liveRow::after \{ content: ""; position: absolute; inset: 0;/u, 'the row layer makes the whole item the target');
  assert.match(queue, /<span className=\{styles\.liveMark\} aria-hidden="true">!<\/span>/u, 'the warning mark is decoration');
  assert.match(queue, /<div className=\{styles\.liveStatus\} role="status">/u, 'the status slot is always rendered');
  assert.doesNotMatch(queueCss, /auto-fit/u, 'columns keep their width with one or two tasks');
  assert.match(queueCss, /\.liveChevron \{ transition: transform var\(--exit\) var\(--ease-out\); \}/u);
  assert.match(queueCss, /prefers-reduced-motion: reduce\) \{\s*\.liveChevron \{ transition: none; \}/u);
  assert.match(queue, /<ChevronRightIcon className=\{styles\.liveChevron\} \/>/u, 'the arrow is the shared chevron icon');
  assert.match(queue, /notice \? <p className=\{styles\.liveNotice\}>/u, 'partial data is announced beside any known rows');
  assert.match(queueCss, /\.liveNotice \{[^}]*border: 1px solid var\(--warning-line\)[^}]*background: var\(--warning-soft\)/su, 'partial data uses warning tokens, never the green all-clear');
  assert.match(queueCss, /\.liveQueue \{[^}]*repeat\(auto-fill, minmax\(min\(100%, 280px\), 1fr\)\)/su, 'rows sit side by side and wrap instead of hiding');
  assert.match(queueCss, /\.liveRow\.liveRow \{[^}]*min-block-size: var\(--control-min-size\)/su, 'every row keeps the 44px target');
});

test('preparation ring counts required items and says so in its name and sub line', () => {
  assert.match(source, /const requiredKeys = currentStage === "READY" \? \["intake", "desk"\] : \["intake"\];/u, 'required = 접수, plus 현장 준비 from 운영 준비');
  assert.match(source, /<div><strong>\{requiredDone\}<\/strong><span>\/\{requiredItems\.length\} 필수<\/span><\/div>/u);
  assert.match(source, /aria-label=\{`필수 항목 \$\{requiredItems\.length\}개 중 \$\{requiredDone\}개 완료, 선택 항목 \$\{optionalItems\.length\}개 중 \$\{optionalDone\}개 완료`\}/u);
  assert.match(source, /`필수 \$\{requiredDone\}\/\$\{requiredItems\.length\} · 선택 \$\{optionalDone\}\/\$\{optionalItems\.length\}\.\$\{optionalDone < optionalItems\.length \? " 선택 항목은 나중에 해도 됩니다\." : ""\}`/u);
  assert.match(source, /const readyPercent = requiredItems\.length \? Math\.round\(\(requiredDone \/ requiredItems\.length\) \* 100\) : 0;/u);
  assert.doesNotMatch(source, /준비 완료<\/span>|readyItems\.length\}<\/strong>/u, 'the old whole-list 0/5 ring is gone');
  assert.equal((source.match(/key: "(intake|desk|program|page|message)"/g) || []).length, 5, 'the five check cards stay');
});

// 2026-12-02 review follow-ups for the live 지금 할 일 (F2, F3).
test('every task key has live row copy and unknown keys still read as "title count"', () => {
  const work = fs.readFileSync(path.join(__dirname, '..', 'apps/web/lib/participation-work.ts'), 'utf8');
  const participationKeys = [...work.matchAll(/tasks\.push\(\{ key: "([a-z-]+)"/gu)].map((match) => match[1]);
  assert.deepEqual(participationKeys.sort(), ['photo', 'post', 'qa'], 'the participation task keys this test pins');
  const overviewKeys = [...source.matchAll(/key: "([a-z-]+)",\s*title:/gu)].map((match) => match[1]);
  const copyBlock = source.slice(source.indexOf('const liveRowCopy'), source.indexOf('const queueItems'));
  for (const key of new Set([...participationKeys, ...overviewKeys])) {
    if (key === 'golive' || key === 'reports') continue; // not live tasks
    assert.ok(copyBlock.includes(key === 'approval' ? 'approval:' : `"${key}":`) || copyBlock.includes(`${key}:`), `liveRowCopy covers ${key}`);
  }
  assert.match(source, /liveRowCopy\[item\.key\] \?\? \{ lead: `\$\{item\.title\} `, tail: "", note: \(row: NowItem\) => row\.hint \}/u, 'unknown keys read "title count" with their own hint');
  assert.match(source, /const queuePartial = !\(overview\.participantsAvailable && overview\.modulesAvailable\);/u, '경품 읽기 실패는 서버가 []로 정규화해 구별할 수 없어 partial에 넣지 않는다');
  assert.doesNotMatch(source, /rewardsUnreadable/u, 'no dead defensive flag');
});

// 2026-12-02 G1–G6 (docs/design-decisions.md): 행사 일정 and 최근 출입 in the overview.
test('행사 일정: a date that is not today is a dated list; today keeps the time bar; the next line has no chip', () => {
  const timeline = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/OverviewTimeline.tsx'), 'utf8');
  const timelineCss = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/overview-timeline.module.css'), 'utf8');
  // G1: the branch is "today is not among the drawn days"; the day cap and its note are the existing hiding rule and stay.
  assert.match(timeline, /const asList = !days\.includes\(today\);/u);
  assert.match(timeline, /if \(asList\) return <ScheduleList programs=\{programs\} days=\{days\} today=\{today\} hidden=\{hidden\} \/>;/u);
  assert.match(timeline, /<h3 className=\{styles\.listHead\}>\{label\.name\} \{label\.sub\}<\/h3>/u, 'day head reads "12.12 토 · D-10"');
  assert.match(timeline, /aria-label=\{`\$\{label\.name\} 일정 \$\{rows\.length\}개`\}/u, 'the list keeps its accessible name');
  assert.match(timeline, /data-next=\{program === next \? "" : undefined\}/u, 'one next row');
  assert.match(timeline, /minutes\(program\.start\) === null \? "시간 미정"/u, 'untimed programs are rows, not hidden');
  assert.match(timeline, /다른 행사일 \{hidden\}일 더 있음/u, 'the day cap keeps its note');
  const listPart = timeline.slice(timeline.indexOf('function ScheduleList'), timeline.indexOf('export default function OverviewTimeline'));
  assert.doesNotMatch(listPart, /data-track|이후 일정 없음|styles\.now\b/u, 'no bar, now line or picture caption in the list');
  assert.match(timelineCss, /\.listRow\[data-next\] strong \{ font-weight: var\(--fw-heavy\); \}/u);
  // G2: today's bar, now line and running summary are untouched.
  const barPart = timeline.slice(timeline.indexOf('export default function OverviewTimeline'));
  for (const marker of ['data-track=""', 'styles.now}', '{clock(lastEnd)} 이후 일정 없음']) assert.ok(barPart.includes(marker), marker);
  // G3: no gray chip; the next line starts with the time; the link is the D3 shape to the same destination.
  assert.doesNotMatch(timelineCss, /nowLine\[data-kind="next"\]/u);
  assert.match(source, /action=\{<Link className=\{styles\.goLink\} href=\{`\$\{base\}\/content`\}><span className=\{styles\.rosterGo\}>일정 관리<span aria-hidden="true">›<\/span><\/span><\/Link>\}/u);
  assert.doesNotMatch(source, /<Link variant="ghost" href=\{`\$\{base\}\/content`\}>일정 관리<\/Link>/u);
  // G4: phones use the same list; there is no second phone-only list.
  assert.doesNotMatch(timelineCss.slice(timelineCss.indexOf('.list {'), timelineCss.indexOf('/* 폰: 막대 대신')), /display: none/u);
  assert.match(source, /등록된 프로그램이 없습니다\. <Link href=\{`\$\{base\}\/content`\}>일정 추가<\/Link>/u, 'the empty hint and link stay');
});

test('최근 출입: zero records is one thin line, the desk view has no link, unreadable is not empty, records keep the card', () => {
  const start = source.indexOf('recentThin ? (');
  const thin = source.slice(start, source.indexOf('<ConsoleSection\n        headingId="event-recent-heading"'));
  assert.match(source, /const recentThin = overview\.checksAvailable && overview\.recent\.length === 0;/u);
  assert.match(source, /preparing && overview\.canManageEvent && overview\.checksAvailable && overview\.recent\.length === 0 \? null : recentThin/u, 'preparing managers still get no line at all');
  assert.match(thin, /overview\.canManageEvent \? "최근 출입" : "배정 데스크 최근 출입"/u);
  assert.match(thin, /아직 기록이 없습니다/u);
  assert.match(thin, /\{overview\.canManageEvent \? \(\s*<Link className=\{`\$\{styles\.goLink\} \$\{styles\.recentGo\}`\} href=\{`\$\{base\}\/operations`\}><span className=\{styles\.rosterGo\}>현장 관리<span aria-hidden="true">›<\/span><\/span><\/Link>\s*\) : null\}/u, 'the 현장 관리 link is for managers only');
  assert.match(thin, /<RecentRefreshButton onClick=\{reloadOverview\} busy=\{refreshing\} \/>/u, 'the refresh button keeps its place and name');
  assert.doesNotMatch(source, /현장 관리에서 입장을 받으면|담당 데스크에서 입장 기록이 생기면/u, 'no sentence repeats 현장 관리');
  assert.equal((source.match(/id="event-recent-heading"/g) || []).length, 1, 'one thin-line heading; the card heading comes from ConsoleSection');
  assert.match(source, /!overview\.checksAvailable \? <ConsoleEmptyState kind="error-soft" title="출입 기록을 확인할 수 없습니다"/u, 'unreadable records keep their own state');
  assert.match(css, /\.cardDeck \.recentCompact\.regionRecent \{[^}]*border: 0;[^}]*border-top: 1px solid var\(--line\);[^}]*border-radius: 0;[^}]*background: transparent;/su, 'the thin line is not the card');
});

// 2026-12-02 review fixes for the live queue and the schedule/recent block.
test('live queue: the row layer survives :active, the status slot stays in the accessibility tree, :has has a fallback', () => {
  const queueCss = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/console-task-queue.module.css'), 'utf8');
  assert.match(queueCss, /\.liveRow\.liveRow:active \{ transform: none; \}/u, 'a transformed anchor would become the layer\'s containing block');
  assert.match(queueCss, /\.liveRow:active \.liveLabel, \.liveRow:active \.liveChevron \{ transform: translateY\(1px\); \}/u);
  assert.match(queueCss, /\.liveStatus:empty \{ position: absolute;/u);
  assert.doesNotMatch(queueCss, /\.liveStatus:empty \{[^}]*display: none/u, 'display:none would drop the live region from the tree');
  assert.match(queueCss, /@supports not selector\(:has\(\*\)\) \{\s*\.liveRow:focus-visible \{ outline: 3px solid var\(--focus\)/u);
});

test('thin 최근 출입 is placed only on the board stages; ended and archived keep the named recent area', () => {
  assert.match(css, /\.cardDeck\[data-stage="prep"\] > \.recentCompact,\s*\.cardDeck\[data-stage="live"\] > \.recentCompact \{ grid-column: 1 \/ -1; grid-row: auto; align-self: start; \}/u);
  assert.doesNotMatch(css, /^\.cardDeck > \.recentCompact/mu, 'an unscoped rule would override `grid-area: recent` for ended and archived events');
  assert.match(css, /\.regionRecent \{ grid-area: recent; \}/u);
});

test('the recent refresh button hands focus to the card variant after the thin line is replaced', () => {
  assert.match(source, /let recentRefreshPressedAt = 0;/u);
  assert.match(source, /id="event-recent-refresh"/u);
  assert.match(source, /document\.activeElement === document\.body/u);
});

test('phone schedule list aligns titles with one fixed time column', () => {
  const timelineCss = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/overview-timeline.module.css'), 'utf8');
  assert.match(timelineCss, /@media \(max-width: 640px\) \{\s*\.listRow \{ grid-template-columns: 7\.5em minmax\(0, 1fr\); \}/u);
});
