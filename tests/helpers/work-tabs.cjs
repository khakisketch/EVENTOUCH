'use strict';

// Source text of the shared work-tab definitions (apps/web/app/console/console-ui/console-work-tabs.ts): the one home of the
// names, order and ids of the tabs inside 행사 설정, 참여 프로그램 and 메시지. Source-contract tests read it where they used to
// look for the literals in the workspaces, which now take them from here.
const fs = require('node:fs');
const path = require('node:path');

const WORK_TABS = fs.readFileSync(path.join(__dirname, '..', '..', 'apps', 'web', 'app', 'console', 'console-ui', 'console-work-tabs.ts'), 'utf8');

module.exports = { WORK_TABS };
