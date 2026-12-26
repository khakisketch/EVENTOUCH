'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const postcss = webRequire('postcss');
const file = path.join(__dirname, '../apps/web/app/console/events/[id]/participants/participants.module.css');
const normalize = (text) => text.replace(/\s+/g, ' ').trim();
function propertyAt(selector, property, width) {
  let value;
  postcss.parse(fs.readFileSync(file, 'utf8')).walkRules((rule) => {
    if (normalize(rule.selector) !== selector) return;
    for (let parent = rule.parent; parent && parent.type !== 'root'; parent = parent.parent) {
      if (parent.type !== 'atrule' || parent.name !== 'media') continue;
      const max = /max-width:\s*(\d+)px/.exec(parent.params);
      const min = /min-width:\s*(\d+)px/.exec(parent.params);
      if ((max && width > Number(max[1])) || (min && width < Number(min[1]))) return;
    }
    rule.walkDecls(property, (decl) => { value = normalize(decl.value); });
  });
  return value;
}
for (const width of [320, 390]) {
  test(`mobile roster uses an intentional two-row action grid at ${width}px`, () => {
    // Reopened 2026-11-20: the native status picker left the toolbar (count tabs carry the
    // views), so tools and import share row 1 and creation owns row 2.
    // Owner 2026-12-22: search and 필터 share row 1; 새로고침, 내보내기 and 명단 가져오기 stay in view on row 2 (no ⋯ menu).
    assert.equal(propertyAt('.workbenchControls [data-console-toolbar="main"]', 'grid-template-columns', width), 'minmax(0, 1fr) auto');
    assert.equal(propertyAt('.workbenchControls .searchField[data-toolbar-span="full"]', 'grid-row', width), '1');
    assert.equal(propertyAt('.workbenchControls .filterToggle', 'grid-column', width), '2');
    assert.equal(propertyAt('.workbenchControls span[data-toolbar-inline].utilityPair', 'grid-column', width), '1 / -1', 'the visible buttons own the second row');
    assert.equal(propertyAt('.workbenchControls span[data-toolbar-inline].utilityPair', 'flex-wrap', width), 'wrap');
    // V3.3 (2026-12-02): 참가자 추가 moved into the page header, so the toolbar has no primary to dock any more.
    const list = fs.readFileSync(path.join(path.dirname(file), 'ParticipantList.tsx'), 'utf8');
    assert.match(list, /headerActions=\{canMutateStatus \? \(\s*<ProductButton type="button" className="button button-primary" aria-label="참가자 추가"/u, 'creation is the page header action');
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /\[data-variant="primary"\]\)\s*\{[^}]*position:\s*fixed/u, 'nothing docks over the screen');
    assert.ok(propertyAt('.workbenchControls [data-console-toolbar="main"]', 'display', width) !== 'none');
  });
}
