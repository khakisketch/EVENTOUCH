const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Reopened 2026-11-26 (console menu and settings audit fixes).
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, 'apps/web/app/console', file), 'utf8');

const shell = read('ConsoleShell.tsx');

test('the dead 서비스 연동 item and its permission mention are gone', () => {
  assert.doesNotMatch(shell, /서비스 연동|canManageIntegrations|integrations\.manage|operator-menu-status/u);
  assert.match(shell, /canManageTeam \? "팀·권한" : null,\s*\]/u);
  assert.match(shell, /\{canManageTeam \? \(\s*<div className="operator-menu-divider"/u);
});

