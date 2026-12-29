'use strict';

// Roster quick presets are shortcuts, not a second filter system: they must
// call the same setters as the advanced selects (same URL sync, selection
// scope and reset contract), and stay keyboard/touch reachable.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const list = fs.readFileSync(path.join(ROOT, 'apps/web/app/console/events/[id]/participants/ParticipantList.tsx'), 'utf8');

test('roster presets reuse the select setters and stay discoverable', () => {
  assert.match(list, /ariaLabel="명단 보기"/u, 'presets are a labelled group (CountTabs renders aria-pressed buttons)');
  // Reopened 2026-11-24: an extra 출입 filter on top of a status keeps that status tab lit (the old find alone lit nothing).
  assert.match(list, /const chosenPreset = ticketFilter \? undefined : rosterPresets\.find\(\(preset\) => statusFilter === preset\.status && attendanceFilter === preset\.attendance\)/u);
  assert.match(list, /\?\? rosterPresets\.find\(\(preset\) => statusFilter === preset\.status && preset\.attendance === ""\);/u);
  assert.match(list, /value=\{chosenPreset\?\.key \?\? null\}/u);
  assert.match(list, /function applyRosterPreset\(preset: RosterPreset\) \{\s*setStatusFilter\(preset\.status\);\s*setAttendanceFilter\(preset\.attendance\);\s*setTicketFilter\(""\);\s*\}/u, 'presets write through the same setters and clear the ticket-only filter');
  for (const [key, status, attendance] of [['pending', 'PENDING', ''], ['approved', 'APPROVED', ''], ['not-entered', 'APPROVED', 'NOT_ENTERED'], ['all', '', '']]) {
    assert.match(list, new RegExp(`key: "${key}", label: "[^"]+", status: "${status}", attendance: "${attendance}"`, 'u'), `${key} preset keeps its filter pair`);
  }
  // 미입장 follows the established drill-down (확정 + NOT_ENTERED), not a new rule.
  assert.match(list, /matchesAttendance\(person, "NOT_ENTERED"\)/u, 'not-entered uses the shared attendance predicate');
  // Counts ignore status/attendance so chips show distribution, not their own filter.
  assert.match(list, /presetBase\.filter\(\(person\) => person\.status === "PENDING"\)/u, 'pending count is scope-based');
});

// 참가자 명단(시안 04). 구성은 DESIGN.md의 참가자 명단 절이 정본이고, 소유자가 정한 것만 바꾼다.
const parts = fs.readFileSync(path.join(ROOT, 'apps/web/app/console/events/[id]/participants/roster-parts.tsx'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'apps/web/app/console/events/[id]/participants/participants.module.css'), 'utf8');

test('the roster stays one flat list: tabs filter it, a row opens the details, and the pager appears only when needed', () => {
  assert.match(list, /<CountTabs\s+ariaLabel="명단 보기"/u, 'view filters are one row of count tabs');
  assert.match(list, /srLabel: `\$\{preset\.label\} \$\{many\(preset\.count, "명"\)\}`/u, 'the tab keeps its full accessible name');
  assert.match(list, /count: preset\.key === "all" \|\| preset\.count > 0 \? preset\.count : undefined/u, 'a zero is not drawn (the name still says it)');
  assert.doesNotMatch(css, /\.funnel/u, 'no strip of cards');
  assert.match(list, /\{totalPages > 1 \? <RosterPager /u, 'no pager on a single page');
  assert.match(list, /\{totalPages > 1 \? <a className="skip-link" href="#roster-next-page"/u, 'no skip link to a pager that is not there');
  assert.match(parts, /id="roster-previous-page" variant="secondary" disabled=\{page <= 1\}/u);
  assert.match(parts, /id="roster-next-page" variant="secondary" disabled=\{page >= pages\}/u);
  assert.match(list, /<FindField id="roster-search" label="이름·소속·연락처로 찾기"/u, 'the search field says what it finds');
  assert.match(list, /icon=\{<FilterIcon \/>\} onClick=\{\(\) => setFiltersOpen\(true\)\}/u);
  assert.doesNotMatch(list, /<ConsoleAvatar name=\{person\.name\}/u, 'roster rows carry no initial avatar');
  assert.ok(list.includes('onClick={(event) => openDetailsFromRow(event, person.id)}'), 'the whole row opens the details');
  assert.match(css, /\.table tbody tr \{[^}]*cursor: pointer;/su);
  assert.match(css, /\.table td \{\s*block-size: 57px;/u);
});

test('details are a centred window that steps through the filtered list, with one main action', () => {
  assert.match(list, /<ConsoleDialog title=\{<>참가자 상세<span className="sr-only"> · \{selectedPerson\.name\}<\/span><\/>\} titleId=\{`participant-details-\$\{selectedPerson\.id\}`\}/u);
  assert.doesNotMatch(list, /presentation="(inspector|drawer|popup)"/u, 'no docked panel');
  assert.match(list, /aria-label="이전 참가자"/u);
  assert.match(list, /aria-label="다음 참가자"/u);
  assert.match(list, /event\.key !== "ArrowUp" && event\.key !== "ArrowDown"/u, 'arrow keys step through people');
  assert.match(list, /variant="primary" className=\{styles\.sheetPrimary\}/u, 'the window carries the one approve action');
  assert.doesNotMatch(list, /styles\.mobileContact/u, 'the phone number stays in the details on a phone');
});

test('chosen people: one bar names the count, keeps the main action outside and the rest in the menu on a phone', () => {
  assert.match(parts, /role="group" aria-label="고른 참가자에게 할 일"/u);
  assert.match(parts, /role="status" id="roster-selection-count"/u, 'the count is announced');
  assert.match(parts, /const shown = phone \? actions\.filter\(\(action\) => action\.main\) : actions;/u);
  assert.match(parts, /aria-label="선택 해제"/u);
  assert.match(list, /label: "그룹 바꾸기", icon: <UsersIcon \/>/u);
  assert.match(list, /label: "메시지 보내기", icon: <MessageIcon \/>/u);
  assert.match(css, /\.selection \{\s*position: sticky;/u, 'the bar floats, so the list does not jump');
});

test('phone rows tell people with the same name apart', () => {
  assert.match(list, /digits\.length >= 4 \? `뒷자리 \$\{digits\.slice\(-4\)\}` : ""/);
  assert.match(list, /\{identityOrg\(person\)\}\{\[phoneTailUnlessShown\(person\), presenceLabel\(person\)\]\.filter\(Boolean\)\.map\(/);
  assert.doesNotMatch(list, /검색으로 이동/);
});
