'use strict';

// 참가자 명단 필터(W12, 2026-12-02): 「필터」는 아래 목록을 밀지 않고 겹쳐 뜨는 카드이며,
// 그룹·출입·티켓은 단일 선택 칩(radio)이다. 구조와 닫기 동작만 소스로 고정한다(렌더 증거는 감사가 맡는다).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const dir = path.join(__dirname, '../apps/web/app/console/events/[id]/participants');
const list = fs.readFileSync(path.join(dir, 'ParticipantList.tsx'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'participants.module.css'), 'utf8');

test('roster filter card overlays the list instead of pushing it down', () => {
  assert.match(css, /\.filterPopover\s*\{[^}]*position:\s*absolute/su);
  assert.match(css, /\.filterPopover\s*\{[^}]*z-index:\s*4/su, 'above the sticky table head, below the fixed phone top bar (z 5)');
  assert.match(css, /\.filterPopover\s*\{[^}]*width:\s*min\(420px,\s*100%\)/su, 'never wider than the toolbar box, so never past the rail or the viewport');
  assert.match(css, /\.filterPopover\s*\{[^}]*max-height:\s*min\(560px,\s*var\(--filter-room/su, 'never taller than the room left on screen');
  assert.match(css, /\.filterPopover\s*\{[^}]*overflow:\s*auto/su, 'long content scrolls inside the card');
  assert.match(css, /\.workbenchControls\s*\{\s*position:\s*relative/su, 'the card hangs from the toolbar box, not from the pill');
  assert.match(css, /\.filterAnchor\s*\{[^}]*display:\s*contents/su, 'the anchor makes no box');
  assert.match(css, /@media \(min-width: 769px\) \{[^}]*\.workbenchControls \.filterToggle \{[^}]*width:\s*15rem/su, 'the desktop pill keeps one width, so applying a filter never wraps the toolbar');
  assert.match(css, /\.filterPopover\[data-open="false"\]\s*\{[^}]*display:\s*none/su);
  assert.doesNotMatch(css, /\.advancedFilters/u, 'the in-flow panel rules are gone');
  const phone = css.match(/@media \(max-width:\s*768px\) \{[\s\S]*?\.filterPopover \{[^}]*\}/u);
  assert.ok(phone && /left:\s*0;\s*right:\s*0/u.test(phone[0]), 'phones: the card spans the content width');
});

test('roster filters are three named single-choice chip groups', () => {
  assert.match(list, /function FilterChoiceGroup/u);
  assert.match(list, /role="radiogroup" aria-labelledby=\{labelId\}/u);
  assert.match(list, /<input type="radio" name=\{name\}[^>]*checked=\{value === option\.value\}[^>]*onChange=\{\(\) => onChange\(option\.value\)\}/u, 'native radio, applied at once');
  for (const [id, label, setter] of [['roster-group-label', '그룹별 보기', 'setGroupFilter'], ['roster-attendance-label', '출입 상태별 보기', 'setAttendanceFilter'], ['roster-ticket-label', '티켓 상태별 보기', 'setTicketFilter']]) {
    assert.match(list, new RegExp(`labelId="${id}"\\s+label="${label}"[\\s\\S]*?onChange=\\{${setter}\\}`, 'u'), `${label} writes through ${setter}`);
  }
  assert.doesNotMatch(list, /<select aria-labelledby="roster-(group|attendance|ticket)-label"/u, 'the three selects are gone');
  assert.match(css, /\.filterChip\s*\{[^}]*min-height:\s*44px/su, 'chips are 44px touch targets');
  assert.match(css, /\.filterChip:has\(input:checked\)\s*\{[^}]*background:\s*var\(--ink\)/su, 'chosen chip is ink-filled like CountTabs');
  assert.match(css, /\.filterChip:has\(input:checked\)::before\s*\{[^}]*content:\s*"\\2713"/su, 'chosen chip also carries a check mark (forced colors drop the fill)');
});

test('roster filter card closes with a count button, Escape and an outside press', () => {
  assert.match(list, /id="roster-filter-done"[\s\S]*?\{visiblePeople\.length\}명 보기/u, 'the close button states how many people the filters show');
  assert.match(list, /event\.key !== "Escape"[\s\S]*?stopImmediatePropagation\(\);\s*filterToggleRef\.current\?\.focus\(\);\s*setFiltersOpen\(false\)/u, 'Escape closes wherever focus is and returns it to the toggle');
  assert.match(list, /addEventListener\("keydown", onKeyDown, true\)/u, 'Escape is handled in the capture phase');
  assert.match(list, /addEventListener\("pointerdown", onPointerDown, true\)/u, 'a press outside closes the card (capture phase)');
  assert.match(list, /!filterAnchorRef\.current\?\.contains\(target\)\) setFiltersOpen\(false\)/u, 'the toggle and the card count as inside');
  assert.match(list, /onBlur=\{[\s\S]*?!event\.currentTarget\.contains\(next\)\) setFiltersOpen\(false\)/u, 'Tab out of the card closes it');
  assert.match(list, /function closeAdvancedFilters\(\)[\s\S]*?advancedFiltersRef\.current\?\.contains\(active\)[\s\S]*?filterToggleRef\.current\?\.focus\(\)/u, 'closing from inside returns focus to the toggle');
  assert.match(list, /id="roster-filter-toggle"[\s\S]*?aria-expanded=\{filtersOpen\}[\s\S]*?aria-controls="roster-advanced-filters"/u, 'the toggle keeps its disclosure wiring');
});

test('roster filter card never opens by itself and keeps the reset', () => {
  assert.equal((list.match(/setFiltersOpen\(true\)/gu) || []).length, 1, 'only the toggle opens the card (a filtered link must not cover the list)');
  assert.match(list, /hasAnyFilter \? \([\s\S]*?id="roster-filter-reset"[\s\S]*?clearRosterFilters\(\); filterToggleRef\.current\?\.focus\(\);[\s\S]*?검색·필터 초기화/u, 'reset shows only when something is applied and hands focus to the toggle');
  assert.match(list, /!state\.groups\.includes\(groupFilter\)/u, 'a group from the link that is not in the list still shows as the pressed chip');
  const hook = list.indexOf('const filterAnchorRef');
  assert.ok(hook > 0 && hook < list.indexOf('if (state.kind === "loading")'), 'the card hooks sit before the loading branch');
});
