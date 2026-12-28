'use strict';

// Reopened 2026-11-20 (attendee consolidation): the console phone previews wear the
// attendee look (a1/a2) with the guide's own sections, attendeeLook lives in lib, the
// guide reads the published look through readAttendeeTheme, and a pinned notice glyph
// stays visible on a dark event color.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'apps/web');
const read = (file) => fs.readFileSync(path.join(WEB, file), 'utf8');

test('console phone previews wear the attendee look and keep no private ink algorithm', () => {
  const guide = read('app/event/[slug]/page.tsx');
  assert.match(guide, /readAttendeeTheme\(slug, workspace\)/u, 'the guide reads the published look in one place');
  assert.doesNotMatch(guide, /function keyvisualSource|function text\(/u);
  for (const part of ['GuideSection', 'GuideVenueCard']) assert.match(guide, new RegExp(`<${part}\\b`, 'u'), `the public guide draws its sections with ${part}`);
  // 2026-12-10 (owner, keep it simple): notices live in the home story rail, not on the guide page.
  assert.doesNotMatch(guide, /<GuideNoticeList\b/u);
  // 양식 설정의 휴대폰은 참가자가 보는 신청 화면의 부품을 그대로 그린다.
  const form = read('app/console/events/[id]/form/FormPreview.tsx');
  assert.match(form, /event\/\[slug\]\/register\/ask-parts"/u);
  assert.doesNotMatch(form, /function readableInk|function luminance|attendeeLook\(/u);
  const setup = read('app/console/events/[id]/settings/SetupPhone.tsx');
  assert.match(setup, /homeSurfaceStyle\(/u);
  assert.doesNotMatch(setup, /function readableInk|function luminance/u, 'the ink comes from lib/attendee-home');
  assert.ok(fs.existsSync(path.join(WEB, 'lib/attendee-look.ts')), 'attendeeLook lives in lib');
  assert.ok(!fs.existsSync(path.join(WEB, 'app/event/[slug]/attendee-look.ts')));
});

test('a pinned notice glyph takes the bubble ink, not the svg default that vanished on a dark event color', () => {
  const css = read('app/event/[slug]/public-event.module.css');
  // .menuIcon sets color on the svg itself, so the bubble's color never reached the glyph.
  assert.match(read('app/event/[slug]/home/home.module.css'), /\.menuIcon\s*\{[^}]*color:\s*var\(--ink\)/u);
  assert.match(css, /\.noticeList li\[data-pinned\] \.noticeIcon\s*\{[^}]*background:\s*var\(--ev-accent[^}]*color:\s*var\(--ev-on-accent/u);
  assert.match(css, /\.noticeList li\[data-pinned\] \.noticeIcon :global\(svg\)\s*\{\s*color:\s*inherit;/u);
});

test('the preview head of 화면 꾸미기 says why a choice is off and uses the shared segment', () => {
  const head = read('app/console/console-ui/PreviewHead.tsx');
  assert.match(head, /import \{ Seg \} from "\.\/Seg"/u);
  assert.match(head, /describedBy=\{audienceDisabled \? audienceReasonId : undefined\}/u, 'a disabled choice says why to assistive tech');
  const theme = read('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.equal((theme.match(/<PreviewHead/gu) ?? []).length, 2, 'the studio rail and its full view');
  assert.match(theme, /audience=\{previewHasTicket \? "registered" : "first"\}/u);
});
