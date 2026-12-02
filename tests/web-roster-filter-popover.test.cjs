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
  assert.match(css, /\.filterPopover\s*\{[^}]*width:\s*min\(420px,\s*var\(--filter-w,\s*420px\)\)/su, 'at most 420px, narrowed by the measured room so it never passes the toolbar box');
  assert.match(css, /\.filterScroll\s*\{[^}]*max-height:\s*min\(560px,\s*var\(--filter-room/su, 'never taller than the room left on screen');
  assert.match(css, /\.filterScroll\s*\{[^}]*overflow:\s*auto/su, 'long content scrolls inside the card (the outer box keeps the caret unclipped)');
  assert.match(css, /\.filterAnchor\s*\{[^}]*position:\s*relative/su, 'desktop: the card hangs from the pill that was pressed');
  assert.match(css, /\.filterPopover\[data-align="end"\]\s*\{[^}]*right:\s*0/su, 'it flips to the pill\'s right edge when the left start would leave the toolbar box');
  assert.match(css, /\.filterToggle\s*\{[^}]*width:\s*7\.5rem/su, 'the pill keeps one compact width, so applying a filter never wraps the toolbar or moves the card');
  assert.match(css, /\.filterBadge\s*\{/u, 'the applied count is a small badge');
  assert.match(css, /\.filterChip:has\(input:checked\)::before\s*\{[^}]*content:\s*"\\2713"\s*\/\s*""/su, 'the check mark has empty alt text, so the accessible name stays 「전체 그룹」');
  assert.match(css, /\.workbenchControls\s*\{\s*position:\s*relative;\s*\}\s*\n\s*\.workbenchControls \.filterAnchor\s*\{\s*display:\s*contents/su, 'phones: the anchor makes no box and the card hangs from the toolbar box');
  assert.match(css, /\.filterPopover::before\s*\{[^}]*var\(--filter-caret/su, 'phones: a caret points at the pill');
  const ui = fs.readFileSync(path.join(__dirname, '../apps/web/app/console/console-ui/console-ui.module.css'), 'utf8');
  assert.match(ui, /\.toolbarFilters > label\s*\{\s*margin-bottom:\s*0/u, 'a labelled filter adds no margin, so it lines up with the buttons beside it');
  assert.match(css, /\.filterPopover\[data-open="false"\]\s*\{[^}]*display:\s*none/su);
  assert.doesNotMatch(css, /\.advancedFilters/u, 'the in-flow panel rules are gone');
  assert.match(css, /@media \(max-width:\s*768px\) \{[\s\S]*?\.filterPopover, \.filterPopover\[data-align="end"\] \{[^}]*left:\s*0;\s*right:\s*0;\s*width:\s*auto/u, 'phones: the card spans the content width, whatever the flip');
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
  assert.match(list, /event\.key !== "Escape"\) return;\s*[^\n]*\n\s*if \(document\.querySelector\("\[aria-modal='true'\]"\)\) return;/u, 'a modal or drawer keeps its own Escape');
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
  assert.match(list, /group: \(params\.get\("group"\) \?\? ""\)\.trim\(\)/u, 'a group from the link is trimmed, so " VIP" is the VIP chip');
  assert.match(list, /const reveal = !filterRevealedRef\.current;/u, 'the card scrolls into view once per opening, not on every state change');
  assert.match(list, /<span>필터<\/span>\{" "\}[\s\S]*?className=\{styles\.filterBadge\}>\{advancedActiveCount\}<span className="sr-only">개 적용 중<\/span>/u, 'the accessible name is the visible 「필터 N」 plus a screen-reader-only 「개 적용 중」 (label in name)');
  assert.match(list, /title=\{advancedActiveCount > 0 \? `필터 · \$\{advancedActiveCount\}개 적용 중 · \$\{advancedSummary\}`/u, 'the applied values live in the title');
  assert.match(list, /panel\.setAttribute\("data-align", "end"\)/u, 'the card flips when it would leave the toolbar box');
  const hook = list.indexOf('const filterAnchorRef');
  assert.ok(hook > 0 && hook < list.indexOf('if (state.kind === "loading")'), 'the card hooks sit before the loading branch');
});
