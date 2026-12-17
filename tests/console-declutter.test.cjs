'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'apps/web/app', file), 'utf8');

test('overview explains registration and approval once beside their values', () => {
  const source = read('console/events/[id]/EventOverview.tsx');
  assert.match(source, /label: "신청"[^\n]*detail: overview\.cancellationReview \? "신청 상태 기준" : "취소 제외 등록"/u);
  assert.match(source, /label: overview\.cancellationReview \? "승인 상태" : "참가 확정"[^\n]*detail: overview\.cancellationReview \? "취소 확인 필요 인원 포함" : "승인된 참가자"/u);
  // Reopened 2026-11-20 (디자인 시스템 적용): the dead metric-card grid is gone; the preparation chips keep the label.
  assert.match(source, /<span>\{metric\.label\}<\/span>/u);
  assert.doesNotMatch(source, /신청은 취소 제외 · 확정은 승인된 참가자/u);
  // Reopened 2026-11-27: capacity is the bar under the count; the waitlist is its own count tile.
  assert.match(source, /" · 정원 제한 없음"[\s\S]*?<strong>\{overview\.waitlist\}<\/strong><span>대기 명단<\/span>/u, 'capacity and waitlist remain separate configuration facts');
});

test('finished overview has one close entry beside its preconditions', () => {
  const source = read('console/events/[id]/EventOverview.tsx');
  // Reopened 2026-12-16 (AF6): the 「진행 단계」 card is now built between the header actions and the page's return, and its
  // 종료 step links 결과 보고서 to the same close flow (eventCloseHref, with its own steps and confirmations) in the body.
  // So the header is read as the headerActions statement itself, not everything up to the return.
  const start = source.indexOf('const headerActions');
  const header = source.slice(start, source.indexOf(') : null;', start));
  assert.match(header, /<ConsoleRefreshButton\b/u, 'the slice is the header actions');
  // 비가역 마감은 헤더가 아닌 본문 마감 구역의 단일 진입점으로만 둔다.
  assert.doesNotMatch(header, /eventCloseHref/u);
  assert.doesNotMatch(header, /행사 마감 확인/u);
  assert.match(source, /\{finished \? \([\s\S]*?headingId="event-close-status-heading"[\s\S]*?href=\{eventCloseHref\(eventId\)\}/u);
  assert.match(source, /자동으로 단계를 바꾸지 않습니다/u);
});

test('public pages keep the top identity without a duplicate identity-only footer', () => {
  // Reopened 2026-12-06 (owner: W74 홈 제외 상속 제거): the event guide opens with the event name and its own
  // compact title, not the home banner; like the home, it carries no separate brand header.
  const guide = read('event/[slug]/page.tsx');
  assert.doesNotMatch(guide, /<HomeHero\b/u, 'the event guide does not inherit the home banner');
  // Reopened 2026-12-08 (Y7): the event name is the one h1 and "행사 안내" is the line above it, beside one back arrow.
  assert.match(guide, /<p className=\{styles\.eventName\}>행사 안내<\/p><h1>\{event\.name\}<\/h1>/u, 'the event guide names itself');
  assert.doesNotMatch(guide, /public-page-footer/u, 'the event guide has no repeated brand/page-label row');
  // Reopened 2026-12-06 (owner: W74 홈 제외 상속 제거): the register page opens with the event name and a compact title.
  const register = read('event/[slug]/register/page.tsx');
  assert.match(register, /<header className=\{styles\.compactHeading\}><p>\{data\.name\}<\/p><h1>참가 신청<\/h1><\/header>/u, 'the register page names the event and itself');
  assert.doesNotMatch(register, /public-page-footer/u, 'the register page has no repeated brand/page-label row');
  for (const file of ['event/[slug]/ticket/recover/page.tsx']) {
    const source = read(file);
    assert.match(source, /<header\s+className=(?:"|\{`)public-page-header(?=["\s`])/u, `${file} keeps its orientation header`);
    assert.match(source, /EVENTOUCH/u);
    assert.doesNotMatch(source, /public-page-footer/u, `${file} has no repeated brand/page-label row`);
  }
  assert.doesNotMatch(read('globals.css'), /public-page-footer/u, 'removed footer has no orphan styling');
  assert.match(read('event/[slug]/engage/EngageClient.tsx'), /<footer[\s\S]*?모바일 티켓[\s\S]*?행사 안내로/u, 'task navigation in a real footer is retained');
});

test('theme draft status lives in the save region, the single announcement', () => {
  const source = read('console/events/[id]/page/ThemeWorkspace.tsx');
  // The studio dropped the mirrored editing-head status: the settings list stays quiet and
  // only the save region (right under it) names the state and is live.
  assert.doesNotMatch(source, /editStatusLine/u);
  assert.equal((source.match(/aria-live="polite"/g) || []).length, 1);
  assert.match(source, /id="theme-save"[\s\S]*?<p className="sr-only" aria-live="polite">[\s\S]*?저장되지 않은 변경/u);
  // Reopened 2026-12-01 (option A, 게시 상태는 한 곳): the 저장된 초안 card, its two explanatory
  // sentences and the header pill are gone. The publish state is the hub chip beside the title
  // (AttendeeScreenStatus); the page itself only keeps the one live announcement and the last-publish
  // evidence, which rides the chip's popover as `note` (2026-12-01, 공통 부분 일관성: no header date/meta line).
  assert.doesNotMatch(source, /versionSummary|workflowHelp|아직 게시하지 않았습니다|게시한 뒤 저장한 변경이 있습니다|headerStateLabel|<StatusPill/u);
  assert.match(source, /titleAddon=\{<AttendeeScreenStatus note=\{state\.publishedAt \? `최근 게시 \$\{formatPublishedAt\(state\.publishedAt\)\}` : undefined\} \/>\}/u, 'the ready screen hands the last-publish evidence to the chip popover');
  assert.doesNotMatch(source, /headerMeta|data-meta-note|data-meta-date/u, 'no header meta line carries it any more');
});
