'use strict';

// Console-unification outcome audit contract: scripts/web-console-audit.cjs
// must drive every console page through the owned isolated fixture against
// the real API, with the registry H1s, the shared frame assertions and every
// representative interaction pinned. Static source assertions plus registry
// cross-checks on purpose: they pin the seam without booting databases,
// browsers, or servers (main runs the audit serially).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('console audit reports missing ffmpeg before creating evidence or starting a fixture', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'console-audit-ffmpeg-test-'));
  try {
    const captureRoot = path.join(parent, 'captures');
    fs.mkdirSync(captureRoot, { mode: 0o700 });
    const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/web-console-audit.cjs')], {
      cwd: ROOT,
      env: { ...process.env, PATH: parent, TMPDIR: parent, EVENTOUCH_CAPTURE_ROOT: captureRoot },
      encoding: 'utf8', timeout: 10000,
    });
    assert.notEqual(run.status, 0, 'a missing camera-audit dependency must fail');
    assert.match(run.stderr, /ffmpeg.*필요/, 'the error must identify the missing dependency');
    assert.equal(fs.existsSync(path.join(captureRoot, 'console')), false, 'do not create evidence or start a fixture before preflight');
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
});

// The audit's SCREENS keys are menu-module page ids; three keys name a page the way operators reach it. The H1 each one must pin is
// read from the menu module, so this test never spells a menu name.
const nav = require('../apps/web/app/console/console-navigation.ts');
const AUDIT_KEY_PAGE = { import: 'participantImport', gates: 'operations' };

test('the audit covers every page of the menu and the pages entered from them, each with the menu module\'s title', () => {
  const { SCREENS } = require('../scripts/web-console-audit.cjs');
  const keys = SCREENS.map((screen) => screen.key);
  assert.equal(new Set(keys).size, keys.length, 'every key is used once');
  for (const pageId of [...nav.MAIN_PAGE_IDS, 'team', ...nav.EVENT_RAIL_PAGE_IDS, 'import', 'gates', 'content', 'attendeePage']) {
    assert.ok(keys.includes(pageId), `${pageId} is swept`);
  }
  for (const screen of SCREENS) {
    const pageId = AUDIT_KEY_PAGE[screen.key] ?? screen.key;
    assert.ok(nav.CONSOLE_PAGES[pageId], `audit key ${screen.key} is a menu-module page`);
    assert.equal(screen.title, screen.key === 'gates' ? '출입구 설정' : nav.CONSOLE_PAGES[pageId].title, `${screen.key} pins its H1 as the menu module spells it`);
    assert.equal(screen.path, screen.scope === 'organization' ? nav.consolePageHref(pageId) : `${nav.consolePageHref(pageId, 'EVENT').replace('/EVENT', '/:id')}${screen.key === 'gates' ? '?setup=1' : ''}`, `${screen.key} opens the page's own address`);
    assert.ok(screen.marker.css, `${screen.key} waits for something only the loaded page draws`);
  }
});

test('console-audit-drives-the-owned-isolated-fixture-and-nothing-else', () => {
  const source = read('scripts/web-console-audit.cjs');
  assert.match(source, /startAuditFixture\(\)/, 'boots the owned fixture with no external base');
  assert.doesNotMatch(source, /WEB_BASE/, 'never targets an external running build');
  assert.match(source, /fixture\.close\(\)/, 'unwinds gateway, owned Next and harness');
  assert.match(source, /launchBrowser/, 'uses the portable browser launcher');
  assert.doesNotMatch(source, /addScriptTag/, 'no script injection through the page pipeline');
  assert.doesNotMatch(source, /bypassCSP/, 'no CSP weakening');
});

test('console-audit-cannot-really-send', () => {
  const source = read('scripts/web-console-audit.cjs');
  assert.match(source, /delete process\.env\[key\]/, 'provider keys are deleted');
  assert.match(source, /SOLAPI_API_KEY/, 'solapi key is in the deleted set');
  assert.match(source, /EVENTOUCH_SMS_MOCK.*=.*'1'/, 'sms mock is forced');
  assert.match(source, /simulate: true/, 'every campaign is simulated');
  assert.doesNotMatch(source, /simulate: false/, 'no real-send campaign');
});

test('console-audit-checks-phone-composition-and-real-two-tab-recovery', () => {
  const source = read('scripts/web-console-audit.cjs');
  for (const phase of ['phone/home-composition', 'phone/calendar', 'events/calendar-and-header@1440', 'phone/roster-disclosure', 'phone/section-destinations', 'phone/preview-status', 'theme/two-tab-field-merge']) {
    assert.ok(source.includes(phase), `${phase} is a browser outcome`);
  }
  for (const phase of ['phone/global-navigation', 'roles/mobile-global-navigation']) {
    assert.ok(source.includes(phase), `${phase} is exercised in the real browser`);
  }
  assert.match(source, /cancelled leave left the page or closed the menu/, 'top menu cancellation keeps the page and menu');
  assert.match(source, /cancelled leave discarded the page draft/, 'top menu cancellation preserves the editing context');
  assert.match(source, /outside pointer stole input focus/, 'pointer dismissal preserves the actual target');
  assert.match(source, /for \(const width of \[360, 412\]\)/);
  assert.match(source, /first event starts below the first screen: \$\{first\?\.y\}px, limit 700px/, 'first task content has an independent visibility target (V3.3: within 700px)');
  assert.match(source, /first\.y >= 700/, 'the events home keeps its first event within the first 700px');
  assert.match(source, /stage filter button below 44px/, 'stage filter buttons keep their touch target');
  assert.match(source, /filter reset discarded selection/);
  assert.match(source, /the tab row moves between its pages/, 'switching pages of one menu keeps the tab row in place');
  assert.match(source, /the header moved between the skeleton and the final screen/);
  assert.match(source, /preview status squeezed into vertical Korean/);
  assert.match(source, /const second = await context\.newPage\(\)/, 'actual second tab, not a fake conflict response');
  assert.match(source, /merged fields not persisted/, 'merge is checked against real API state');
  const css = read('apps/web/app/globals.css');
  assert.match(css, /html:has\(\.console-shell\)\s*\{[^}]*scroll-padding-top:[^}]*scroll-padding-bottom:/s, 'anchors and focus account for the sticky rail and content edge');
});

test('console-audit-asserts-the-shared-frame-not-just-headings', () => {
  const source = read('scripts/web-console-audit.cjs');
  assert.match(source, /single H1|h1Count !== 1/, 'exactly one H1 per menu');
  assert.match(source, /\[data-event-bar\]/, 'the bar above names the event');
  assert.match(source, /the page header repeats the event name of the bar/, 'and the page never says it again');
  assert.match(source, /행사 \/ \${eventName}/, 'the old breadcrumb fails the run');
  assert.match(source, /organization page must not render an event context/, 'org pages stay context-free');
  assert.match(source, /← 운영 현황/, 'the legacy back row fails the run');
  // Loaded markers resolve in product source, not only in the audit.
  const web = (rel) => read(`apps/web/app/console/${rel}`);
  for (const [marker, file, pattern] of [
    ['#console-event-directory', 'ConsoleHome.tsx', /console-event-directory/],
    ['[data-event-home]', 'events/[id]/home/EventHome.tsx', /data-event-home/],
    ['[data-form-home]', 'events/[id]/form/FormHome.tsx', /data-form-home/],
    ['#roster-search', 'events/[id]/participants/ParticipantList.tsx', /roster-search/],
    ['[data-sent-history]', 'events/[id]/messages/list/SentHistory.tsx', /data-sent-history/],
    ['[data-live-board] [data-board-card]', 'events/[id]/live-board/LiveBoardWorkspace.tsx', /data-live-board=""[\s\S]*data-board-card=/],
    ['form[data-goal-form]', 'events/[id]/booths/GoalHome.tsx', /<form [^>]*data-goal-form/],
    ['[data-report-bar]', 'events/[id]/reports/ReportsWorkspace.tsx', /data-report-bar/],
    ['[data-gate-home]', 'events/[id]/operations/GateHome.tsx', /data-gate-home/],
    ['[data-notice-write]', 'events/[id]/notices/NoticesWorkspace.tsx', /data-notice-write/],
    ['#theme-save-draft', 'events/[id]/page/ThemeWorkspace.tsx', /theme-save-draft/],
  ]) {
    assert.ok(source.includes(marker), `loaded marker kept: ${marker}`);
    assert.match(web(file), pattern, `${marker} is drawn by ${file}`);
  }
  assert.match(web('events/[id]/page/ThemeWorkspace.tsx'), /id="home-intro"/);
  assert.match(web('events/[id]/reports/ReportsWorkspace.tsx'), /openSlides\(detail, true\)/);
});

test('console-audit-keeps-every-representative-interaction', () => {
  const source = read('scripts/web-console-audit.cjs');
  assert.match(source, /status=APPROVED&attendance=NOT_ENTERED/, 'overview deep link is exact');
  assert.match(source, /보기 밖 1명/, 'cross-filter hidden selection remains visible');
  assert.match(source, /selection did not survive the cross-filter excursion/, 'returning to the filter still verifies the original selection');
  assert.match(source, /저장하지 않은 변경/, 'draft-guard confirm is asserted');
  assert.match(source, /tab loop left the window/, 'a window keeps the focus');
  assert.match(source, /leaving did not restore focus/, 'and gives it back');
  assert.match(source, /route\.fulfill\(\{ status: 502/, 'labeled 502 injection, never a fake 200');
  assert.match(source, /saveIds\[0\] !== saveIds\[1\]/, 'unchanged retries must replay the receipt id');
  assert.match(source, /최신 초안이 달라졌습니다/, 'optimistic 409 conflict is asserted');
  assert.match(source, /내 변경을 최신 초안에 적용/, 'apply-latest keeps the local edit');
  assert.match(source, /getByRole\('main', \{ name: '슬라이드' \}\)/, 'the printed slide tab is asserted');
  assert.match(source, /print contains unselected page content/, 'print cleanup is asserted');
  assert.match(source, /published snapshot moved/, 'frozen counts survive a real check-in');
  assert.match(source, /participant\.status.*CANCELLED|ENDED participant\.status/, 'ENDED enforcement is asserted');
  assert.match(source, /notice\.save.*ARCHIVED|ARCHIVED notice\.save/, 'ARCHIVED enforcement is asserted');
  assert.match(source, /보관한 행사라 볼 수만 있습니다\./, 'archived read-only copy is asserted');
  assert.match(source, /\/login/, 'anonymous access bounces to login');
  assert.match(source, /행사를 찾을 수 없거나 접근 권한이 없습니다/, 'unassigned staff cannot read an event outside their projection');
  assert.match(source, /const real = await route\.fetch\(\)/, 'response loss happens after an actual server commit');
  assert.match(source, /saveIds\[2\] === saveIds\[3\]/, 'a changed payload must bind a new receipt id');
});

test('console-audit-covers-centralized-writes-under-response-loss', () => {
  const source = read('scripts/web-console-audit.cjs');
  // One shared writer, per-window real selectors and commands — no fakes.
  assert.equal(source.match(/await assertLostAnswer\(page, \{/g).length, 3, 'the three windows share one lost-answer writer');
  for (const phase of ['writes/response-loss-client', 'writes/response-loss-notice', 'writes/response-loss-gate']) {
    assert.ok(source.includes(`check('${phase}'`), `${phase} runs`);
  }
  for (const selector of ['#client-name', '#client-contact', '#client-email', '#notice-body', '[data-gate-add]', '[data-notice-write]']) {
    assert.ok(source.includes(selector), `real field kept: ${selector}`);
  }
  assert.match(source, /\*\*\/api\/clients/);
  assert.match(source, /command === 'notice\.save'/);
  assert.match(source, /command === 'desk\.save'/);
  // The first mutation really commits (route.fetch asserted 2xx); only the
  // browser's copy is replaced, and never with a fake 200.
  assert.match(source, /const live = await route\.fetch\(\)/);
  assert.match(source, /live commit failed with/);
  assert.match(source, /응답 유실 검증/);
  assert.doesNotMatch(source, /fulfill\(\{ status: 200/);
  // The product repeats the request once by itself, so two answers are lost before the window may say it does not know. The words
  // stay, closing never promises that nothing was saved, and the same press again lands exactly one record on one receipt id.
  assert.match(source, /if \(seenIds\.length > 2\) \{ await route\.continue\(\); return; \}/);
  assert.match(source, /unchanged retry must replay the receipt id/);
  assert.match(source, /expected exactly one new record/);
  assert.equal(source.match(/await last\.kept\(\);/g).length, 2, 'typed words survive staying and the lost answer');
  assert.match(source, /확인하지 않고 닫을까요\?/);
  assert.match(source, /unexpected draft confirm after settled write/, 'settled writes guard nothing');
  for (const shot of ['writes-client-dialog-error.png', 'writes-notice-dialog-error.png', 'writes-gate-dialog-error.png']) {
    assert.ok(source.includes(shot), `error-state dialog captured: ${shot}`);
  }
});

test('console-audit-pins-assigned-staff-read-only-and-outsider-denial', () => {
  const source = read('scripts/web-console-audit.cjs');
  assert.match(source, /이 계정은 볼 수만 있습니다\. 명단을 바꾸려면 담당 운영자에게 권한을 요청하세요\./, 'assigned staff reads and is told whom to ask');
  assert.match(source, /was offered the import action/, 'staff gets no import action');
  assert.match(source, /was offered the group write/, 'staff gets no group write');
  assert.match(source, /was offered write-only bulk selection/, 'read-only staff does not get mutation-only row selectors');
  assert.match(source, /이 계정은 볼 수만 있습니다\. 출입구를 바꾸려면 담당 운영자에게 권한을 요청하세요\./, 'the entrance settings stay read-only for staff');
  assert.match(source, /assigned staff was offered a new entrance/);
  assert.match(source, /assigned manager lost the import action/, 'manager import workflow retained');
});

test('an edited page asks before it is left, and a one-question window asks inside itself', () => {
  const web = (rel) => read(`apps/web/app/console/${rel}`);
  assert.match(web('console-ui/StepDialog.tsx'), /useConsoleDraftGuard\(quit !== null, quit\?\.sub\)/, 'a window with typed answers registers itself');
  assert.match(web('events/[id]/booths/GoalHome.tsx'), /useConsoleDraftGuard\(facts\.using && dirty\)/);
  assert.match(web('events/[id]/page/ThemeWorkspace.tsx'), /useConsoleDraftGuard\(/);
  const audit = read('scripts/web-console-audit.cjs');
  for (const phase of ['guard/theme-dirty-navigate', 'guard/goal-dirty-navigate']) assert.ok(audit.includes(`check('${phase}'`), `${phase} is its own phase`);
  assert.match(audit, /cancel path: draft input was not preserved/);
  assert.match(audit, /staying dropped the typed question/);
});

test('console-audit-proves-one-event-can-be-dressed-without-touching-the-rest', () => {
  const source = read('scripts/web-console-audit.cjs');
  assert.ok(source.includes("check('live/event-look'"), 'the look of one event is its own phase');
  assert.match(source, /a look saved elsewhere was written over without a word/, 'a look saved elsewhere survives');
  assert.match(source, /words nobody can read on purple are offered/);
  assert.match(source, /the TV does not wear the chosen background/, 'the real TV page is read, not the preview');
  assert.match(source, /the phone does not wear the chosen background/, 'the real phone page is read, not the preview');
  assert.match(source, /looks of removed events stayed/);
});

test('console-audit-fails-loud-and-keeps-evidence-out-of-the-repo', () => {
  const source = read('scripts/web-console-audit.cjs');
  assert.match(source, /defaultCaptureDir\(`console-unification-\$\{runStamp\(\)\}`\)/, 'captures default to a fresh private per-user leaf outside the repo');
  assert.doesNotMatch(source, /apps\/web\/public/, 'no committed images');
  assert.match(source, /BLOCKING\.has\(violation\.impact\)/, 'serious/critical axe fails the run');
  assert.match(source, /horizontal overflow/, 'overflow fails the run');
  assert.match(source, /process\.exitCode = 1/, 'collected failures fail the run');
  assert.match(source, /if \(ONLY\) \{[\s\S]*?process\.exitCode = 3;/, 'a run of chosen phases never ends as a pass');
  assert.doesNotMatch(read('.github/workflows/ci.yml'), /CONSOLE_AUDIT_ONLY/, 'CI runs every phase');
  assert.match(source, /scrollTo\(0, 0\)/, 'captures reset scroll to avoid sticky artifacts');
});
