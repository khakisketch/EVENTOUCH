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
const CSS = require('./helpers/message-sources.cjs').readMessageStyles();

test('list uses shared bucket helpers for filter, counts and sort', () => {
  assert.match(WS, /applyListFilter\(state\.campaigns, listFilter, nowMs, blockedById\)/u);
  assert.match(WS, /countListBuckets\(state\.campaigns, nowMs, blockedById\)/u);
  assert.match(WS, /sortListCampaigns\(/u);
  assert.match(WS, /import \{\s*applyListFilter,/u);
});

test('toolbar is five filters: four bucket capsules plus overlapping attention toggle, search and channel', () => {
  for (const key of ['all', 'scheduled', 'sent', 'failed']) assert.match(WS, new RegExp(`key: "${key}"`, 'u'));
  assert.match(WS, /id="message-history-search"/u);
  assert.doesNotMatch(WS, /id="message-history-status"/u);
});

test('the detail is a centred popup and owns execute/retry/cancel/sync/reload', () => {
  assert.match(DRAWER, /지금 보내기/u);
  assert.match(DRAWER, /재시도/u);
  assert.match(DRAWER, /결과 새로고침/u);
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
  assert.match(WS, /이전 작업 확인 필요/u);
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

test('drawer mirrors page-level result notice and action error', () => {
  assert.match(DRAWER, /\{notice \? <ConsoleNotice tone=\{notice\.kind\} role="status">\{notice\.message\}<\/ConsoleNotice> : null\}/u);
  assert.match(DRAWER, /actionError \? <ConsoleNotice tone="danger"/u);
  assert.match(WS, /notice=\{campaignNotice\}/u);
  assert.match(WS, /actionError=\{campaignError\}/u);
});
