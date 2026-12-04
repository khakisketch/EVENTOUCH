'use strict';

// W16/W17: unified management list + detail drawer (plan messages-flow-20261202 §5 3-1/3-2).
// Source-contract test in the style of web-message-status-buckets.test.cjs:
// no browser, no sends. Paths are worktree-relative (repo root = worktree root).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WS = fs.readFileSync('apps/web/app/console/events/[id]/messages/MessagingWorkspace.tsx', 'utf8');
const DRAWER = fs.readFileSync('apps/web/app/console/events/[id]/messages/list/CampaignDetailDrawer.tsx', 'utf8');
const TABS = fs.readFileSync('apps/web/app/console/console-ui/console-work-tabs.ts', 'utf8');
const CSS = fs.readFileSync('apps/web/app/console/events/[id]/messages/MessagingWorkspace.module.css', 'utf8');

test('work tabs are exactly 발송 관리 · 자동 안내 · 템플릿, no 예약 발송 tab', () => {
  assert.match(TABS, /id: "history-heading", label: "발송 관리"/u);
  assert.doesNotMatch(TABS, /예약 발송/u);
  assert.doesNotMatch(TABS, /scheduled-heading/u);
  for (const label of ['발송 관리', '자동 안내', '템플릿']) assert.match(TABS, new RegExp(`label: "${label}"`, 'u'));
});

test('list uses shared bucket helpers for filter, counts and sort', () => {
  assert.match(WS, /applyListFilter\(state\.campaigns, listFilter, nowMs, blockedById\)/u);
  assert.match(WS, /countListBuckets\(state\.campaigns, nowMs, blockedById\)/u);
  assert.match(WS, /sortListCampaigns\(/u);
  assert.match(WS, /import \{\s*applyListFilter,/u);
});

test('toolbar is five filters: four bucket capsules plus overlapping attention toggle, search and channel', () => {
  for (const key of ['all', 'scheduled', 'sent', 'failed']) assert.match(WS, new RegExp(`key: "${key}"`, 'u'));
  assert.match(WS, /toggle=\{\{ key: "attention"/u);
  assert.match(WS, /id="message-history-search"/u);
  assert.match(WS, /id="message-history-channel"/u);
  assert.doesNotMatch(WS, /id="message-history-status"/u);
});

test('six columns: 메시지 · 채널 · 대상 · 발송 일시 · 상태 · 발송 방식, no 작업 column', () => {
  for (const col of ['메시지', '채널', '대상', '발송 일시', '상태', '발송 방식']) assert.match(WS, new RegExp(`>${col}<`, 'u'));
  assert.doesNotMatch(WS, /<th[^>]*>작업</u);
});

test('rows carry no command buttons; title opens the drawer', () => {
  assert.match(WS, /setDetailCampaignId\(detailOpen \? null : campaign\.id\)/u);
  assert.doesNotMatch(WS, /발송 실행.*onClick.*setHistoryPending|onClick.*setHistoryPending.*발송 실행/u);
});

test('drawer mounts ConsoleDialog presentation=drawer and owns execute/retry/cancel/sync/reload', () => {
  assert.match(DRAWER, /presentation="drawer"/u);
  assert.match(DRAWER, /발송 실행/u);
  assert.match(DRAWER, /재시도/u);
  assert.match(DRAWER, /발송 결과 확인/u);
  assert.match(DRAWER, /예약 취소|발송 취소/u);
  assert.match(DRAWER, /내용·대상 불러오기|이 내용으로 새로 작성|예약 수정/u);
  assert.match(DRAWER, /RecipientChangeReview/u);
  assert.match(DRAWER, /LockedProviderReference/u);
});

test('old scheduled hash absorbs into the scheduled bucket (Q3)', () => {
  assert.match(WS, /hash !== "scheduled-heading"/u);
  assert.match(WS, /setHistoryBucket\("scheduled"\)/u);
});

test('status pills: one representative pill plus attention plus ambiguous-receipt pill only', () => {
  assert.match(WS, /이전 작업 처리 확인 필요/u);
  assert.doesNotMatch(WS, /모의 예약·전달 없음<\/StatusPill>/u);
});

test('legacy scheduled hash absorbs on mount and hash navigation without fighting attention', () => {
  assert.match(WS, /function absorbScheduledHash\(\)/u);
  assert.ok(WS.indexOf("// Event switch resets") < WS.indexOf("function absorbScheduledHash()"), "legacy hash must apply after event reset");
  assert.match(WS, /window\.addEventListener\("hashchange", absorbScheduledHash\)/u);
  assert.match(WS, /window\.addEventListener\("popstate", absorbScheduledHash\)/u);
  assert.match(WS, /if \(typeof window === "undefined" \|\| attentionParam === "1"\) return;/u);
});

test('reload opens a fresh compose page, so there is no overwrite confirm on the list', () => {
  // W14/W20: composing is its own route; a record reloads into an empty draft there.
  assert.doesNotMatch(WS, /confirmLabel="불러오기"|작성 중인 발송 내용·선택이 교체됩니다/u);
  assert.match(WS, /so no overwrite confirm: load directly\./u);
  assert.match(WS, /내용을 불러왔습니다 · 받는 사람은 비워 두었습니다\. 새로 고르세요\./u);
});

test('attention selection resets bucket and channel to the plain list', () => {
  assert.match(WS, /setAttentionOnly\(pressed\); setDetailCampaignId\(null\); setHistoryBucket\("all"\); setHistoryChannel\("ALL"\);/u);
});

test('drawer mirrors page-level result notice and action error', () => {
  assert.match(DRAWER, /\{notice \? <ConsoleNotice tone=\{notice\.kind\} role="status">\{notice\.message\}<\/ConsoleNotice> : null\}/u);
  assert.match(DRAWER, /actionError \? <ConsoleNotice tone="danger"/u);
  assert.match(WS, /notice=\{campaignNotice\}/u);
  assert.match(WS, /actionError=\{campaignError\}/u);
});

test('phone rows collapse to two lines (title/status, time/source)', () => {
  assert.match(CSS, /\.historyChannel, \.historyCount \{ grid-row: 2;/u);
  assert.match(CSS, /\.historySource \{ grid-column: 2 \/ -1; grid-row: 3;/u);
});
