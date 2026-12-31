'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('an empty prize list says so without adding a heading the page did not ask for', () => {
  const rewards = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/events/[id]/rewards/RewardsHome.tsx'), 'utf8');
  for (const title of ['아직 경품 받을 사람이 없습니다', '여기에는 찾는 경품이 없습니다', '찾는 경품이 없습니다']) assert.match(rewards, new RegExp(`<ConsoleEmptyState [^\\n]*title="${title}"`, 'u'));
  assert.doesNotMatch(rewards, /titleAs=/u);
  const empty = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/console-ui/ConsoleEmptyState.tsx'), 'utf8');
  assert.match(empty, /titleAs: Title = "p"/u);
});


test('landing hero scene is a named region and mobile inquiry has a landmark', () => {
  // Reopened 2026-11-25 (hero 가안): the tab panel is gone; the scene is a labelled section.
  const landing = fs.readFileSync(path.join(__dirname, '../apps/web/app/page.tsx'), 'utf8');
  assert.match(landing, /<section className=\{styles\.consoleEvidence\} aria-label="운영자 화면 구성 예시"/);
  assert.doesNotMatch(landing, /role="tabpanel"/);
  assert.match(landing, /<nav className=\{styles\.mobileCta\} aria-label="모바일 도입 문의"/);
});

test('staff assignment link derives its accessible name from all visible content', () => {
  const staff = fs.readFileSync(path.join(__dirname, '../apps/web/app/staff/StaffHub.tsx'), 'utf8');
  const link = staff.match(/<ProductLink className=\{workStyles\.hubRowLink\}[^>]*>/);
  assert.ok(link);
  assert.doesNotMatch(link[0], /aria-label=/);
});

test('engagement status text uses ink chosen for the event background', () => {
  const css = fs.readFileSync(path.join(__dirname, '../apps/web/app/event/[slug]/engage/engage.module.css'), 'utf8');
  assert.match(css, /\.state\s*\{[^}]*color: var\(--engage-ink, var\(--ink\)\)/s);
});
