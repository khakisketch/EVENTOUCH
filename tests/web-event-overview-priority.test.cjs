'use strict';

// Source contract only; rendered ordering and interaction require the isolated build audit.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', 'apps/web/app/console/events/[id]');
const source = fs.readFileSync(path.join(root, 'EventOverview.tsx'), 'utf8');
const css = fs.readFileSync(path.join(root, 'event-overview.module.css'), 'utf8');

test('operator reading order puts the stage board first, then work beside the schedule', () => {
  const render = source.slice(source.indexOf('<div className={overview.canManageEvent ?'));
  // V3.3 V17 (2026-12-02): on the board stages 지금 할 일 and the schedule are the two columns of one grid under the stage board.
  // 2026-12-21 owner: 행사 홈을 codex 시안대로 — the home board (입장 카드 + 4칸) leads on every stage; the stage card and readiness sit below the work grid.
  const board = render.indexOf('{homeBoard}');
  const grid = render.indexOf('<div className={board.workGrid}>');
  const queue = render.indexOf('{nowSection}', grid);
  const schedule = render.indexOf('<OverviewSchedule', grid);
  assert.ok(board >= 0 && board < grid, 'the stage board leads');
  assert.ok(queue > grid && queue < schedule, '지금 할 일 is the first column, the schedule the second');
  assert.doesNotMatch(source, /preparing && nowItems\.length \? nowSection : null/u, 'no orange exception strip above the prep board (the overview keeps zero primary actions and no top task card)');
  // Ended stage: the queue still precedes the summary and the schedule.
  const endedQueue = render.indexOf('currentStage !== "ARCHIVED" ? nowSection : null');
  assert.ok(endedQueue > grid && endedQueue < render.indexOf('headingId="event-summary-heading"'), 'the ended queue precedes its summary');
  assert.match(render, /\) : currentStage !== "ARCHIVED" \? nowSection : null/u, 'archived stage suppresses only the queue section');
  assert.match(css, /"queue metrics" "runbook runbook"/);
  assert.match(css, /"queue" "metrics" "runbook"/);
});

test('finished and preparation priorities precede the schedule without an archived empty queue', () => {
  const render = source.slice(source.indexOf('<div className={overview.canManageEvent ?'));
  const status = render.indexOf('headingId="event-close-status-heading"');
  const queue = render.indexOf('currentStage !== "ARCHIVED" ? nowSection : null');
  const metrics = render.indexOf('headingId="event-summary-heading"');
  const schedule = render.lastIndexOf('headingId="event-runbook-heading"');
  assert.ok(status >= 0 && status < queue && queue < metrics && metrics < schedule);
  assert.match(render, /\) : currentStage !== "ARCHIVED" \? nowSection : null/u, 'archived events omit the active queue');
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
  assert.match(source, /\{homeBoard\}/u);
  assert.doesNotMatch(source, /prepCards/u, 'no separate readiness section under the board');
  // 2026-12-14 (owner): the steps moved out of the readiness card into the 「진행 단계」 card (StageProgress), shown in every stage.
  assert.match(source, /\{stageCard\}\s*\{prepHero\}/u, 'stage reads as steps, not an arrow sentence');
  assert.match(fs.readFileSync(path.join(root, 'StageProgress.tsx'), 'utf8'), /<ol className=\{styles\.steps\}>/u);
  assert.doesNotMatch(source, /<span aria-hidden="true"> → <\/span>/u);
  assert.match(source, /<Link className=\{board\.footAction\} variant="secondary" href=\{`\$\{base\}#event-stage`\} onClick=\{\(\) => setStageRequest\(\(count\) => count \+ 1\)\}>\{goLiveReady \? "진행 중으로 전환"/u, 'one go-live action in the board');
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
  // Header (V3.3 V7, 2026-12-02): the title is the event name, the one description line is its date, time and place, and the
  // header carries no stage chip, intake pill or D-day pill (the intake state is the 참가 접수 check, the D-day sits in the schedule's day heads).
  assert.doesNotMatch(css, /\.dDay\b/u, 'the countdown pill is gone');
  assert.doesNotMatch(source, /IntakeStatusPill|badges=\{|dDayLabel|stageBadges/u, 'no pill in the overview header');
  // 2026-12-21 (A, codex 01): the h1 is the page's own title 「행사 홈」 (the shell's top bar names the event); the description line is still its date/time/place.
  assert.match(source, /description=\{eventMeta\} eventLine=\{false\}/u, 'the description is the date/time/place line');
  assert.doesNotMatch(source, /title=\{overview\.name/u, 'the h1 is no longer the event name');
  assert.match(source, /<CalendarIcon \/>\{eventDayLine\}/u, 'the date line carries the prototype calendar mark');
  assert.match(source, /<MapPinIcon \/>\{overview\.venue\}/u, 'the place carries the prototype pin mark');
  assert.match(source, /`일정 \$\{rangeDay\(firstDay\)\}–\$\{rangeDay\(lastDay\)\}`/u, 'published schedule on other days is told as a range after the saved date');
  assert.match(source, /firstDay\.slice\(0, 4\) === lastDay\.slice\(0, 4\) \? date\.slice\(5\) : date/u, 'a range that crosses years carries the year');
  assert.match(source, /`\$\{overview\.start\} 시작`/u, 'a start-only time is not read as a range');
  assert.match(source, /`\$\{overview\.end\} 종료`/u, 'an end-only time says 종료');
  assert.match(source, /program\.published/u, 'only published schedule items extend the range');
  assert.doesNotMatch(source, /StageMenu|IntakeMenu|StageIntakeMenus|stageTone/u, 'no stage chip or stage/intake menu in the overview header');
  assert.doesNotMatch(source, /phoneHeaderOnly/u, 'the live overview keeps its header row');
  // Recent activity: Reopened 2026-11-20 (디자인 시스템 적용) — shared ListRow rows: avatar, name + action pill, desk, clock.
  for (const marker of ['styles.checkTime', 'styles.checkLine', '<ConsoleAvatar', '<StatusPill', '<ListRow']) assert.ok(source.includes(marker), marker);
  // Exactly one primary on live: the hero owns it, so the queue never adds another.
  // Reopened 2026-11-20: while live, the one orange action opens 현장 모드; before that it opens 출입 관리.
  // Reopened 2026-12-01 (MVP 운영 단순화): the overview no longer links to 현장 모드; the one field link is 접수·입장, now 입장·퇴장 현황 (L3a: was 현장 관리).
  assert.match(source, /<Link variant=\{live \? "primary" : "ghost"\} href=\{`\$\{base\}\/operations`\}>입장·퇴장 열기<\/Link>/u); // v1.2 (2026-12-17): the menu row is 입장·퇴장 현황
  // 2026-12-25: an ended event's 입장·퇴장 screen only says 「끝난 행사입니다」, so the home leads to the report instead.
  assert.match(source, /const fieldOperationsLink = finished \? null : \(/u);
  assert.match(source, /const homeAction = finished\s*\? <Link className=\{board\.homeOpen\} href=\{`\$\{base\}\/reports`\}>결과 보고서 보기/u);
  assert.equal((source.match(/\{homeAction\}/gu) || []).length, 2, 'both forms of the home card use the same action');
  assert.doesNotMatch(source, /\/live`|현장 모드 열기/u, 'the overview has no link to 현장 모드');
  assert.match(queue, /variant=\{index === 0 \? "primary" : "ghost"\}/u);
  // V3.3 V22 (2026-12-02): each readiness cell is one link (the whole cell) with a status icon, the name and its status text.
  assert.match(source, /<Link variant="ghost" className=\{board\.checkCell\} href=\{item\.href\}>/u);
  assert.match(source, /<span className=\{board\.checkMark\} data-state=\{item\.state\} role="img"/u);
  assert.match(source, /<ul className=\{board\.checkGrid\}>/u, 'two-column task cells');
  assert.doesNotMatch(boardCss, /:only-child/u, 'no selector that depends on the foot having one child');
  assert.match(boardCss, /\.checkGrid \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/su);
  assert.equal((source.match(/key: "(intake|desk|program|page|message)"/g) || []).length, 5, 'five readiness cards');
  // V3.3 V19: the day schedule is date chips + a short list on both board stages; the 시간표 button opens the existing time bar.
  assert.match(source, /<OverviewSchedule programs=\{overview\.programs\}/u);
  assert.doesNotMatch(source, /OverviewTimelineNow|timelineSummary/u, 'the old current/next head line is gone');
  const schedule = fs.readFileSync(path.join(root, 'OverviewSchedule.tsx'), 'utf8');
  assert.match(schedule, /<OverviewTimeline programs=\{programs\} eventDate=\{eventDate\} eventStart=\{eventStart\} eventEnd=\{eventEnd\} now=\{now\} bars \/>/u, 'the time bar is the 시간표 view');
});

// Reopened 2026-11-29 (owner: 운영 현황부터 기존 구도 유지하면서 압축): same composition, less empty height,
// so 지금 할 일 and the schedule title reach the first screen of a 1366x650 body. No text shrinks and no 44px target drops.
test('live overview compaction removes repeats and blank height without changing the composition', () => {
  const boardCss = fs.readFileSync(path.join(root, 'event-overview-board.module.css'), 'utf8');
  const shared = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/console-ui.module.css'), 'utf8');
  const liveAt = source.indexOf('const liveBoard = live ? (');
  const liveBoard = source.slice(liveAt, source.indexOf('// 기록이 0건이면 최근 출입은'));
  // One stage pill: the header owns 진행 중, the dark card has no second chip and no legend/roster link under the bar.
  assert.doesNotMatch(source, /liveChip/u);
  assert.doesNotMatch(boardCss, /\.liveChip/u);
  assert.doesNotMatch(liveBoard, /entryLegend\(|liveRosterLinks/u, 'no 입장·미입장 legend under the live card');
  assert.match(liveBoard, /className=\{board\.liveTop\}>\s*<p className=\{board\.liveLabel\}>누적 입장<\/p>\s*\{fieldOperationsLink\}/u, 'label and the one primary share a row');
  assert.match(fs.readFileSync(path.join(root, 'OverviewSchedule.tsx'), 'utf8'), /sub: distance === 0 \? "오늘"/u, 'the event day still reads 오늘 in the schedule chips once the header pill is gone');
  // A read failure is not an empty count: the dark card says 확인 불가 instead of a 0.
  assert.match(liveBoard, /<strong className=\{board\.liveUnknown\}>확인 불가<\/strong>/u);
  // Kept: the 집계 기준 note, the attendance-review warning, every roster link and the 기간 분석 line.
  assert.match(liveBoard, /<div className=\{board\.liveFoot\}>\{liveEntryBasis\}<\/div>/u);
  assert.match(liveBoard, /className=\{`\$\{styles\.metricConfig\} \$\{board\.liveNote\}`\}/u);
  assert.ok(!liveBoard.includes('board.liveFlow') && !liveBoard.includes('오늘 신청'), 'the live board has no today/7-day figures line (mostly zeros during the event); 기간 분석 is reached from 결과');
  // Reopened 2026-12-01 (owner: 카드로 충분하다): the live card stands alone; the four KPI rows beside it are gone.
  // 신청·참가 확정·미입장 are in the card's foot sentence, 승인 대기 stays in 지금 할 일, the roster is one rail item away.
  assert.doesNotMatch(liveBoard, /<ListRow as="div" density="dense"|board\.kpis|board\.kpiValue/u, 'no KPI list beside the live card');
  assert.match(fs.readFileSync(path.join(root, 'event-overview-board.module.css'), 'utf8'), /\.live \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/u, 'the live card spans the board');
  assert.doesNotMatch(liveBoard, /\bmeta=/u);
  assert.match(boardCss, /\.boardLayout\.boardLayout \{[^}]*gap: var\(--s4\)/su, 'board gap is one step tighter');
  assert.match(boardCss, /\.liveMain \{[^}]*grid-template-rows: minmax\(0, 1fr\) auto/su, 'the dark card fills the card when only a note follows');
  // Preparation keeps both cards and every item; each cell tells its name and its status text.
  assert.match(source, /<span className=\{board\.checkCopy\}><strong>\{item\.label\}<\/strong><small>\{item\.text\}<\/small><\/span>/u);
  assert.match(source, /id="event-readiness-heading"/u);
  assert.match(source, /<div className=\{board\.countCard\}>/u);
  // Header (V3.3 2026-12-02, shared frame): the title row carries the check time + refresh at the right, badges sit under the title; phones stack event name, title, buttons, badges.
  assert.match(shared, /\.pageActions \{\s*grid-area: actions;/u);
  assert.match(shared, /\.pageBadges \{\s*grid-area: badges;/u);
  assert.match(shared, /grid-template-areas: "back" "meta" "title" "desc" "actions" "switch" "badges";/u, 'a header with several buttons stacks event name, title, description, buttons, tabs, badges');
  assert.match(shared, /\.pageHeader:not\(\[data-actions="below"\]\) \{\s*grid-template-columns: minmax\(0, 1fr\) auto;\s*grid-template-areas: "back back" "meta meta" "title actions"/u, 'phones keep the refresh (every single action, W10) on the title row');
  assert.match(boardCss, /\.workColumn \[data-console-section-head\] \{ min-height: var\(--control-min-size\); \}/u, '지금 할 일 머리는 일정 머리와 같은 높이라 제목 기준선이 같다');
  assert.doesNotMatch(boardCss, /\.prepHero \{ background/u, '행사 준비 카드는 흰 카드다');
  // Polish 2026-12-02: the in-sentence 「일정 추가」 link of an empty schedule is a 44px target on every width.
  const scheduleCss = fs.readFileSync(path.join(root, 'overview-schedule.module.css'), 'utf8');
  assert.match(scheduleCss, /\.empty a \{[^}]*display: inline-flex[^}]*min-block-size: var\(--control-min-size\)/u);
  // Nothing shrinks to get there.
  assert.doesNotMatch(boardCss, /overflow: hidden[^}]*\.kpis|\.kpis \{[^}]*overflow: (hidden|auto)/u);
});

test('compact work rows and mobile page action retain readable names and controls', () => {
  const queue = fs.readFileSync(path.join(__dirname, "..", "apps/web/app/console/console-ui/ConsoleTaskQueue.tsx"), "utf8");
  const queueCss = fs.readFileSync(path.join(__dirname, "..", "apps/web/app/console/console-ui/console-task-queue.module.css"), "utf8");
  assert.match(source, /<ConsoleTaskQueue items=\{queueItems\}/);
  assert.match(queue, /item\.hint \? <p className=\{styles\.hint\}>/);
  assert.match(source, /variant=\{boardStage \? "rows" : undefined\}/u, 'prep and live share the icon rows; the ended stage keeps its single task');
  // 2026-12-01: 참가자 페이지 열기·링크 복사는 헤더에서 빠졌다. 공유는 참가자 화면의 행사 안내 QR 창이 맡고, 헤더에는 확인 시각과 새로고침만 남는다.
  assert.doesNotMatch(source, /참가자 페이지 열기|참가자 페이지 링크 복사|copyParticipantLink|participantPageHref|linkCopied|ExternalLinkIcon|pageLink/u);
  // 2026-12-14: 「새 공지 올리기」 is a bar above the 진행 단계 card, not a header button; the header keeps the check time.
  assert.match(source, /const headerActions = overview\.canManageEvent \? \(\s*<>\s*<span className=\{`\$\{styles\.overviewUpdated\} console-header-updated`\}>/u, '확인 시각 묶음은 관리 권한이 있을 때만 머리에 둔다');
  assert.match(source, /<ConsoleRefreshButton label="새로고침" text=\{`\$\{updatedTime\} 기준 새로고침`\} hint=\{`\$\{updatedLabel\} \$\{updatedTime\}`\}/u, '2026-12-21: the check time reads on the one refresh button (and stays its tooltip)');
  assert.doesNotMatch(source, /console-header-group/u);
  assert.match(source, /href=\{eventCloseHref\(eventId\)\}/);
  assert.match(queueCss, /\.queue > li \{ display: grid; grid-template-columns: minmax\(0, 1fr\) auto;/);
  assert.match(queueCss, /\.action\s*\{[^}]*min-height: var\(--control-min-size\)/s);
  const tokens = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/tokens.css'), 'utf8');
  assert.match(tokens, /--control-min-size:\s*44px/u, 'shared control token retains the 44px floor');
  assert.doesNotMatch(css, /pageLink/u, '열기 링크 스타일은 헤더와 함께 사라졌다');
  assert.match(css, /@media \(max-width: 768px\) \{\s*\.overviewUpdated > time \{ position: absolute;/u, '폰에서는 새로고침 아이콘만 제목 줄 오른쪽에 그리고, 확인 시각은 DOM과 단추 툴팁에 남긴다');
  const shared = fs.readFileSync(path.join(__dirname, "..", "apps/web/app/console/console-ui/console-ui.module.css"), "utf8");
  assert.match(shared, /grid-template-areas: "back" "meta" "title" "desc" "actions" "switch" "badges";/, "phone header gives the buttons (here the check time + refresh) their own row under the title");
});

// 2026-11-19: below the stage board each stage keeps only its own companions, as cards.
test('stage decks split the lower overview by event stage', () => {
  assert.match(source, /data-stage=\{preparing \? "prep" : live \? "live" : "done"\}/u, 'the canvas names its stage');
  assert.match(source, /\{overview\.canManageEvent \? null : recentThin \? \(/u, 'no recent-entries list in the manager overview (V3.3 V20); only the assigned-desk view draws it');
  assert.match(source, /className=\{styles\.periodStat\}><small>오늘 신청<\/small>/u, 'the signup flow is number tiles');
  assert.match(source, /aria-label=\{`최종 입장률 \$\{overview\.entryRate\}%`\}/u, 'the final summary leads with the result ring');
  const boardCss = fs.readFileSync(path.join(root, 'event-overview-board.module.css'), 'utf8');
  assert.match(boardCss, /@media \(min-width: 1180px\) \{\s*\.workGrid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/u, '지금 할 일 and the schedule sit side by side on desktop only; phones stack them');
  assert.doesNotMatch(css, /data-stage="(prep|live)"|\.liveOverview|\.queueIdle|\.queueExceptions|\.timelineCard/u, 'the old board-stage deck rules are gone');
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
  // V3.3 V17 (2026-12-02): 지금 할 일 on the board stages is a titled column of icon rows; each row is one full-row link that tells its count once.
  assert.doesNotMatch(source, /nowWarnLine/u, 'the lone amber line is gone: 경품 지급 대기 is a normal row');
  assert.match(source, /title="지금 할 일"/u, 'the heading never carries a count');
  assert.match(source, /action=\{boardStage \? \(nowItems\.length \? <span className=\{styles\.queueCount\}>\{nowItems\.length\}건<\/span> : undefined\) : \(/u, '2026-12-21 (codex 01): the board stages show the count as 「N건」 only');
  assert.match(source, /"reward-waiting": \(\) => "수령 대기"/u);
  assert.match(source, /approval: \(\) => "확정 전 신청"/u);
  assert.match(source, /empty=\{boardStage \? "지금 처리할 일이 없습니다\."/u, 'empty is one short line (2026-12-21 시안 words)');
  assert.match(source, /"지금 확인할 운영 항목이 없습니다\."/u, 'other stages keep their all-clear line');
  const queue = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/ConsoleTaskQueue.tsx'), 'utf8');
  const queueCss = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/console-task-queue.module.css'), 'utf8');
  assert.match(queue, /<Link variant="ghost" className=\{styles\.row\} href=\{item\.href\}>/u, 'the row is one quiet link whose name is its visible text: icon, name, judgment, count');
  assert.match(queue, /<span className=\{styles\.rowName\}>\{item\.title\}<\/span>/u);
  assert.match(queue, /judgment \? <span className=\{styles\.rowNote\}>\{judgment\}<\/span> : null/u, 'one judgment line');
  assert.match(queueCss, /\.row\.row \{[^}]*grid-template-columns: 40px minmax\(0, 1fr\) auto 18px[^}]*min-block-size: 72px/su, 'every row is a 72px target: icon, copy, count, chevron');
  assert.match(queue, /<span className=\{styles\.liveMark\} aria-hidden="true">!<\/span>/u, 'the warning mark is decoration');
  assert.match(queue, /<div className=\{styles\.liveStatus\} role="status">/u, 'the status slot is always rendered');
  assert.match(queueCss, /\.rowChevron \{[^}]*transition: transform var\(--exit\) var\(--ease-out\);/su);
  assert.match(queueCss, /prefers-reduced-motion: reduce\) \{\s*\.rowChevron, \.moreChevron \{ transition: none; \}/u);
  assert.match(queue, /<ChevronRightIcon className=\{styles\.rowChevron\} \/>/u, 'the arrow is the shared chevron icon');
  assert.match(queue, /notice \? <p className=\{styles\.liveNotice\}>/u, 'partial data is announced beside any known rows');
  assert.match(queueCss, /\.liveNotice \{[^}]*border: 1px solid var\(--warning-line\)[^}]*background: var\(--warning-soft\)/su, 'partial data uses warning tokens, never the green all-clear');
  // Fold (V18): more than three ordinary tasks fold behind one aria-expanded button; the three never-fold keys and the partial notice stay in view and are not counted.
  assert.match(queue, /NEVER_FOLD_TASK_KEYS: readonly string\[\] = \["cancellation-review", "message-attention", "reward-attention"\]/u);
  assert.match(queue, /const FOLD_AFTER = 3;/u);
  assert.match(queue, /!NEVER_FOLD_TASK_KEYS\.includes\(item\.key\) && \+\+ordinary > FOLD_AFTER/u);
  assert.match(queue, /aria-expanded=\{expanded\}/u);
  assert.match(queue, /`나머지 \$\{folded\.length\}개 보기`/u);
});

test('preparation card counts required items and says so in its bar name and sub line', () => {
  assert.match(source, /const requiredKeys = currentStage === "READY" \? \["intake", "desk"\] : \["intake"\];/u, 'required = 접수, plus 현장 준비 from 운영 준비');
  // V3.3 V22: "n/m 필수 준비" and a bar replace the ring; no orange top card and no ring on the prep board.
  assert.match(source, /<p className=\{board\.prepFraction\}><strong>\{requiredDone\}<\/strong><span>\/\{requiredItems\.length\} 필수 준비<\/span><\/p>/u);
  assert.match(source, /<div className=\{board\.readyTrack\} role="progressbar" aria-label=\{`필수 항목 \$\{requiredItems\.length\}개 중 \$\{requiredDone\}개 완료, 선택 항목 \$\{optionalItems\.length\}개 중 \$\{optionalDone\}개 완료`\}/u);
  assert.match(source, /const readySub = holdBack \? holdBack\.text : `선택 항목 \$\{optionalDone\}\/\$\{optionalItems\.length\} 완료`;/u);
  assert.match(source, /\{optionalDone < optionalItems\.length \? <p>선택 항목은 나중에 해도 됩니다\.<\/p> : null\}/u, 'no empty paragraph in the foot');
  // V22: READY with every required check done but the switch held back (pending approvals, an unreadable roster, a due send) still shows one remaining action.
  assert.match(source, /const holdBack = currentStage === "READY" && readyRequired\.length === 0 && !goLiveReady/u);
  assert.match(source, /href: `\$\{base\}\/participants\?status=PENDING`/u);
  assert.match(source, /\(nextTodo \?\? holdBack\)!\.href/u, 'the one remaining action is the first open check, else what holds the switch back');
  assert.match(source, /holdBack \? `\$\{nextStageText\} 단계로 넘어가기 전에 확인할 것이 있습니다`/u, 'never "준비가 됐습니다" while the switch is held back');
  assert.match(source, /양식 게시됨 · 접수 대기 · 운영 준비로 전환하면 공개됩니다/u, 'a published DRAFT says 접수 대기 and that it is not public yet');
  assert.match(source, /description=\{"\\u00a0"\}/u, 'the loading and failed headers reserve the description line');
  assert.match(source, /const nextTodo = readyRequired\[0\] \?\? null;/u, 'one remaining action: the first required item that is still open');
  assert.doesNotMatch(source, /className=\{board\.ring\} style=\{\{ "--p": readyPercent/u, 'the prep ring is gone (the ended summary keeps its own)');
  assert.match(source, /const readyPercent = requiredItems\.length \? Math\.round\(\(requiredDone \/ requiredItems\.length\) \* 100\) : 0;/u);
  assert.doesNotMatch(source, /준비 완료<\/span>|readyItems\.length\}<\/strong>/u, 'the old whole-list 0/5 counter is gone');
  assert.equal((source.match(/key: "(intake|desk|program|page|message)"/g) || []).length, 5, 'the five check cards stay');
});

// 2026-12-02 review follow-ups for the live 지금 할 일 (F2, F3).
test('every task key has row copy and unknown keys still read as "title count"', () => {
  const work = fs.readFileSync(path.join(__dirname, '..', 'apps/web/lib/participation-work.ts'), 'utf8');
  const participationKeys = [...work.matchAll(/tasks\.push\(\{ key: "([a-z-]+)"/gu)].map((match) => match[1]);
  assert.deepEqual(participationKeys.sort(), ['photo', 'post', 'qa'], 'the participation task keys this test pins');
  const overviewKeys = [...source.matchAll(/key: "([a-z-]+)",\s*title:/gu)].map((match) => match[1]);
  const copyBlock = source.slice(source.indexOf('const rowJudgment'), source.indexOf('const queueItems'));
  for (const key of new Set([...participationKeys, ...overviewKeys])) {
    if (key === 'golive' || key === 'reports') continue; // not board tasks
    assert.ok(copyBlock.includes(key === 'approval' ? 'approval:' : `"${key}":`) || copyBlock.includes(`${key}:`), `rowJudgment covers ${key}`);
  }
  assert.match(source, /\(rowJudgment\[item\.key\] \?\? \(\(row: NowItem\) => row\.hint\)\)\(item\)/u, 'unknown keys read their title and count with their own hint');
  assert.match(source, /const queuePartial = !\(overview\.participantsAvailable && overview\.modulesAvailable\);/u, '경품 읽기 실패는 서버가 []로 정규화해 구별할 수 없어 partial에 넣지 않는다');
  assert.doesNotMatch(source, /rewardsUnreadable/u, 'no dead defensive flag');
});

// 2026-12-02 V3.3 V19·V20 (docs/design-decisions.md): 일정 and 최근 출입 in the overview.
test('일정: date chips + a short list; 시간표 opens the bars for every day; the dated list stays only in the bar file', () => {
  const timeline = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/OverviewTimeline.tsx'), 'utf8');
  const timelineCss = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/overview-timeline.module.css'), 'utf8');
  const schedule = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/OverviewSchedule.tsx'), 'utf8');
  const scheduleCss = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/events/[id]/overview-schedule.module.css'), 'utf8');
  // The 시간표 view is the existing bar: G1's "today is not among the drawn days" dated list, the day cap and its note stay.
  assert.match(timeline, /const asList = !bars && !days\.includes\(today\);/u, 'the bar view (시간표) never falls back to the list');
  assert.match(timeline, /if \(asList\) return <ScheduleList programs=\{programs\} days=\{days\} today=\{today\} hidden=\{hidden\} \/>;/u);
  assert.match(timeline, /<h3 className=\{styles\.listHead\}>\{label\.name\} \{label\.sub\}<\/h3>/u, 'day head reads "12.12 토 · D-10"');
  assert.match(timeline, /aria-label=\{`\$\{label\.name\} 일정 \$\{rows\.length\}개`\}/u, 'the list keeps its accessible name');
  assert.match(timeline, /data-next=\{program === next \? "" : undefined\}/u, 'one next row');
  const listPart = timeline.slice(timeline.indexOf('function ScheduleList'), timeline.indexOf('export default function OverviewTimeline'));
  assert.doesNotMatch(listPart, /data-track|이후 일정 없음|styles\.now\b/u, 'no bar, now line or picture caption in the list');
  assert.match(timeline, /minutes\(program\.start\) === null \? "시간 미정"/u, 'untimed programs are rows, not hidden');
  assert.match(timeline, /다른 행사일 \{hidden\}일 더 있음/u, 'the day cap keeps its note');
  assert.match(timelineCss, /\.listRow\[data-next\] strong \{ font-weight: var\(--fw-heavy\); \}/u);
  const barPart = timeline.slice(timeline.indexOf('export default function OverviewTimeline'));
  for (const marker of ['data-track=""', 'styles.now}', '{clock(lastEnd)} 이후 일정 없음']) assert.ok(barPart.includes(marker), marker);
  // V19: chips (at most the four days the bar draws), the "other days" note with a link, one band only when the picked day is today, the 시간표 button.
  assert.match(schedule, /const \{ days, hidden \} = timelineDays\(programs, now\);/u, 'chips are the days the bar draws: at most four');
  assert.match(schedule, /now=\{now\} bars \/>/u, 'the 시간표 view always draws bars');
  // M3: the chips are one single-select radio group with a roving tabindex and arrow keys.
  assert.match(schedule, /role="radiogroup" aria-label="일정 날짜"/u);
  assert.match(schedule, /role="radio" aria-checked=\{selected\} tabIndex=\{selected \? 0 : -1\}/u);
  assert.match(schedule, /event\.key === "ArrowRight" \|\| event\.key === "ArrowDown"/u);
  assert.match(schedule, /useId\(\)/u, 'ids come from useId, not fixed strings');
  assert.match(schedule, /<div className=\{styles\.liveSlot\} aria-live="polite">/u, 'the current band sits in a polite live region that stays rendered');
  assert.match(schedule, /aria-expanded=\{showAll\} aria-controls=\{rowsId\}/u);
  assert.match(schedule, /다른 행사일 \{hidden\}일 더 있음 · <Link href=\{contentHref\}>일정 관리에서 보기<\/Link>/u);
  assert.match(schedule, /const running = isToday && summary\?\.kind === "running" \? summary : null;/u, 'the current band and the 진행 중 mark are for today only');
  assert.match(schedule, /status === "current" \? <span className=\{styles\.state\}>진행 중<\/span>/u);
  assert.match(schedule, /const \[picked, setPicked\] = useState<string \| null>\(null\);/u, 'the picked day, fold and 시간표 view are component state, so an auto refresh keeps them');
  assert.match(schedule, /picked && days\.includes\(picked\) \? picked/u, 'a picked day that is still drawn survives the refresh');
  assert.match(schedule, /aria-pressed=\{timetable\} aria-controls=\{bodyId\}/u);
  assert.match(schedule, /`\$\{rows\.length\}개 일정 모두 보기`/u);
  assert.match(schedule, /aria-expanded=\{showAll\}/u);
  assert.match(schedule, /등록된 일정이 없습니다\. <Link href=\{contentHref\}>타임테이블에서 일정 추가<\/Link>/u, 'the empty hint and link stay');
  assert.match(schedule, /minutes\(program\.start\) !== null/u);
  assert.match(source, /title=\{runbookIsToday \? "오늘의 일정" : "행사 일정"\} contentHref=\{`\$\{base\}\/content\/program`\}/u);
  assert.match(scheduleCss, /\.chip \{[^}]*min-height: var\(--control-min-size\)/su, 'chips keep the 44px target');
  assert.match(scheduleCss, /\.row \{[^}]*min-height: var\(--control-min-size\)/su);
});

test('최근 출입: only the assigned-desk view lists it; a manager read failure shows on the entry card, not as an empty list', () => {
  const start = source.indexOf('recentThin ? (');
  const thin = source.slice(start, source.indexOf('<ConsoleSection\n        headingId="event-recent-heading"'));
  assert.match(source, /const recentThin = overview\.checksAvailable && overview\.recent\.length === 0;/u);
  assert.match(source, /\{overview\.canManageEvent \? null : recentThin \? \(/u, 'the manager overview has no recent-entries block');
  assert.doesNotMatch(source, /title=\{overview\.canManageEvent \? "최근 출입"|"최근 출입"\s*:/u, 'the manager title 최근 출입 is gone');
  assert.match(thin, />배정 데스크 최근 출입<\/h2>/u);
  assert.match(thin, /아직 기록이 없습니다/u);
  assert.doesNotMatch(thin, /현장 관리/u, 'the desk view has no 현장 관리 link');
  assert.match(thin, /<RecentRefreshButton onClick=\{reloadOverview\} busy=\{refreshing\} \/>/u, 'the refresh button keeps its place and name');
  assert.doesNotMatch(source, /현장 관리에서 입장을 받으면|담당 데스크에서 입장 기록이 생기면/u, 'no sentence repeats 현장 관리');
  assert.equal((source.match(/id="event-recent-heading"/g) || []).length, 1, 'one thin-line heading; the card heading comes from ConsoleSection');
  assert.match(source, /!overview\.checksAvailable \? <ConsoleEmptyState kind="error-soft" title="출입 기록을 확인할 수 없습니다"/u, 'unreadable records keep their own state in the desk view');
  // The unreadable manager overview: the entry card says 확인 불가 (not a 0) and the page feedback names the unread source. No extra read is made for it.
  assert.match(source, /<strong className=\{board\.liveUnknown\}>확인 불가<\/strong>/u);
  assert.match(source, /!overview\.checksAvailable \? "출입 기록" : ""/u);
});

// 2026-12-02 review fixes for the live queue and the schedule/recent block.
test('overview queue: the row layer fills the item, the status slot stays in the accessibility tree, :has has a fallback', () => {
  const queueCss = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/console/console-ui/console-task-queue.module.css'), 'utf8');
  assert.match(queueCss, /\.row\.row:active \{ transform: none; \}/u, 'the anchor is never transformed');
  assert.match(queueCss, /\.row:active \.rowCopy, \.row:active \.rowChevron \{ transform: translateY\(1px\); \}/u);
  assert.match(queueCss, /\.liveStatus:empty \{ position: absolute;/u);
  assert.doesNotMatch(queueCss, /\.liveStatus:empty \{[^}]*display: none/u, 'display:none would drop the live region from the tree');
  assert.match(queueCss, /@supports not selector\(:has\(\*\)\) \{\s*\.row:focus-visible \{ outline: 3px solid var\(--focus\)/u);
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
