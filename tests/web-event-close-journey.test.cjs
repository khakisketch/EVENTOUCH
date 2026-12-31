'use strict';

// Static contract for the event-close journey audit (scripts/web-event-close-journey-audit.cjs). The rendered proof comes from
// running the audit itself; these lines only pin what must never be loosened in it: the isolated stack, no real send, the order
// that the archive lock forces, the press budget and the final proof from the raw rows.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'web-event-close-journey-audit.cjs'), 'utf8');

test('event-close audit boots the isolated stack and logs the owner in through the real form', () => {
  for (const part of [/startAuditFixture\(\)/, /#login-email/, /#login-password/, /FIXTURE_PASSWORD/, /fixture\.close\(\)/]) assert.match(source, part);
  assert.doesNotMatch(source, /39511/, 'the protected review API is never referenced');
});

test('event-close audit starts from a running event with unfinished work', () => {
  for (const part of [/participant\.create/, /status: 'PENDING'/, /module\.save/, /type: 'survey'/, /registrationOpen, true/, /reports start at 0/, /the journey starts at LIVE/]) assert.match(source, part);
});

test('event-close audit forbids any real send', () => {
  assert.match(source, /delete process\.env\[key\]/, 'provider keys are deleted');
  assert.match(source, /SOLAPI_API_KEY.*SOLAPI_API_SECRET/);
  assert.match(source, /EVENTOUCH_SMS_MOCK = '1'/);
  assert.match(source, /real send is forbidden/);
  assert.match(source, /\['SIMULATED', true\]/, 'the campaign is proven to be a practice record');
});

test('event-close audit tells people the result before the archive lock', () => {
  const notify = source.indexOf("phase = 'result-notify'"), archive = source.indexOf("phase = 'archive'");
  assert.ok(notify > 0 && archive > notify, 'ARCHIVED rejects every command write');
});

test('event-close audit keeps the whole closing in one window and never raises its budget', () => {
  assert.match(source, /PRESS_BUDGET = 8;/);
  assert.match(source, /presses <= PRESS_BUDGET/);
  assert.match(source, /closing never leaves the page it started on/);
});

test('event-close audit proves the stages, the report and the lost answer from the raw rows', () => {
  assert.match(source, /SELECT payload FROM event_workspaces/);
  assert.match(source, /the ENDED intermediate is real/);
  assert.match(source, /event\.stage, 'ARCHIVED'/);
  assert.match(source, /new Set\(attempts\)\.size, 1/, 'a lost answer is asked again with the same request');
  assert.match(source, /a held Enter never confirms the archive/);
});

test('event-close audit looks at desktop and phones, axe, overflow and 44px targets', () => {
  assert.match(source, /\[1280, 900\], \[390, 844\], \[320, 640\]/);
  for (const part of [/axe\.run/, /scrollWidth - window\.innerWidth/, /43\.5/, /round-close\/linear/]) assert.match(source, part);
});
