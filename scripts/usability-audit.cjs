'use strict';
const assert = require('node:assert/strict');
const {
  atStep, waitForStep, pressStep, topWindow, noticeRow, confirmAction, openStudioPanel, chooseScheduleDate, openMessageMore, openRecipientList, closeRecipientList, confirmMessageSend,
} = require('./ui-journey-helpers.cjs');
const { FORM, askOf, nextButton, readyToApply, waitToLeave } = require('./audit-apply.cjs');


// Usability audit: measures how many user operations it takes to finish real
// field goals in the running product, and where operators/attendees get
// stuck. Source-contract tests prove strings exist; axe/overflow audits prove
// rendering health. Neither proves a goal is reachable. This fills that gap.
//
// Coverage: 22 goals (13 operator, 2 organization owner, 7 attendee), so every product capability has a measured goal. Each goal starts where the menu
// (or the attendee home) puts a person and walks only the controls a person sees; the caps never changed when the screens did.
//
// Execution: serial (`npm run audit:usability`). Environment: startAuditFixture
// boots an owned Next production server bound to the real isolated API
// harness on a loopback port (same shape as the web/mobile/console audits).
// No preview, production, or user data is touched: all writes land in the
// harness's random PostgreSQL schema, dropped on fixture.close().
//
// Messaging posture is forced before any helper loads: provider keys are
// deleted, EVENTOUCH_SMS_MOCK=1 is set, and campaigns are sent without
// simulate so they land as NEEDS_CONNECTION (recorded, never delivered). Since V3.3 (결정 2) an immediate real send is not offered
// without a connection, so the message tasks use the mock record and a real reservation.
//
// What each task measures:
//   steps          user operations to reach the goal (click/fill/select/check
//                  each count once). null on failure.
//   scrolls        vertical scroll events during the task (finding-cost proxy;
//                  includes Playwright actionability scrolls). Must be <= 6.
//   resultVisible  the goal-achieved copy is actually on screen.
//   serverState    the goal is also confirmed in server state (bootstrap);
//                  null with a reason when not confirmable.
//   errors         pageerror events, 4xx/5xx API/document responses, and
//                  failure copy. Any one fails the task.
//   keyboardStops  Actual shortest keyboard path to the task's primary
//                  action button (cap 40). Unreachable fails. Definition:
//                  - focusable skip link present -> Tab once to it, Enter to
//                    move focus into #main-content (verified by checking
//                    document.activeElement), then Tabs inside main. The
//                    value is 1 + in-main Tabs. A skip link that does not
//                    actually move focus fails the task (verified per page).
//                  - target inside an open modal dialog -> Tabs inside the
//                    focus trap (the skip link is unreachable behind it).
//                  - target outside #main-content, or no skip link ->
//                    top-only Tabs, marked as such in the result.
//   keyboardStopsRaw  The naive top-only Tab sweep, always recorded for
//                  transparency. The pass criterion applies to the corrected
//                  keyboardStops; tasks whose raw exceeds 40 are named in the
//                  report instead of being hidden.
//
// Thresholds (also written into the report): operator tasks must finish in
// <= 12 steps, attendee tasks in <= 10 steps; scrolls <= 6 per task;
// keyboardStops <= 40. The caps are justified in the console report from the
// actually achieved values, never loosened to force a pass.
//
// Evidence: result JSON + per-task screenshots under
// /tmp/eventouch-private-<uid>/eventouch-captures/usability-<YYYYMMDD>-<run>/ (never in the repo; fresh per run).
//
// What this tool cannot measure (by design): comprehension, preference,
// satisfaction, screen-reader experience, real-device touch behavior, and
// real message delivery. Those need humans; see the report output.

for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) {
  delete process.env[key];
}
process.env.EVENTOUCH_SMS_MOCK = '1';

const crypto = require('node:crypto');
const fs = require('node:fs');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const path = require('node:path');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { personButton } = require('./roster-filter-helpers.cjs');

const OPERATOR_STEP_CAP = 12;
const ATTENDEE_STEP_CAP = 10;
const SCROLL_CAP = 6;
const KEYBOARD_CAP = 40;

// First line of the error plus the locator it waited for, so a blocked task names its control.
function blockedReason(error) {
  const message = String((error && error.message) || error);
  const waited = message.match(/waiting for ([^\n]+)/);
  return message.split('\n')[0] + (waited ? ` (${waited[1].replace(/\u001b\[\d+m/g, '').slice(0, 160)})` : '');
}

const FAILURE_COPY = /(실패|못했습니다|오류|Application error|Something went wrong|Minified React)/;

// Smallest valid 1x1 PNG for the photo-upload goal (server/files.js accepts
// image/png under 8MB and inspects its dimensions).
const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const IMPORT_CSV = '이름,연락처,이메일,소속\n사용성 명단 가,01011112222,,\n사용성 명단 나,01033334444,,\n';

function datestamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
}

const CAPTURE_DIR = process.env.EVENTOUCH_CAPTURE_ROOT
  ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'usability')
  : path.join(defaultCaptureDir(), `usability-${datestamp()}-${runStamp()}`);

function sessionValue(cookie) {
  return decodeURIComponent(String(cookie).slice('etko_session='.length));
}

function commandId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

async function apiCommand(helpers, baseUrl, cookie, eventId, command, payload, assignmentId) {
  const response = await helpers.requestJson(baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST',
    cookie,
    body: { commandId: commandId('usability-audit'), command, payload, ...(assignmentId ? { assignmentId } : {}) },
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`seed ${command}: ${response.status} ${JSON.stringify(response.json)}`);
  }
  return response.json;
}

async function readBootstrap(helpers, baseUrl, cookie) {
  const response = await helpers.requestJson(baseUrl, '/api/bootstrap', { cookie });
  if (response.status !== 200) throw new Error(`bootstrap: ${response.status}`);
  return response.json.state;
}

// Test-only setup through real commands and helpers (never UI): the step
// counts below must reflect the product as a user finds it, not our setup.
async function extendFixtureSeed(fixture) {
  const { harness, helpers, manager, staff, eventId, suffix } = fixture;
  const baseUrl = harness.baseUrl;
  const managerCookie = manager.cookie;
  const run = (command, payload) => apiCommand(helpers, baseUrl, managerCookie, eventId, command, payload);

  // Booth work needs the stamp feature; the base fixture does not enable it.
  await run('event.features', { features: ['draw', 'poll', 'reward', 'screen', 'venue', 'stamp'] });
  // The register form must show the consent agreement the task fills in.
  await run('form.publish', { consentText: '사용성 감사: 이름·연락처를 행사 운영에만 씁니다.' });

  // Task 1: one genuinely pending participant to approve.
  const pendingName = '사용성 대기 김';
  const imported = await run('participant.import', {
    rows: [{ name: pendingName, phone: '01088881111', company: '사용성 업체' }],
  });
  const pendingPerson = (imported.participants || [])[0];
  if (!pendingPerson) throw new Error('seed participant.import: no participant returned');
  await run('participant.status', { id: pendingPerson.id, status: 'PENDING' });

  // Task 8: an open booth in SELF mode (no visits exist yet, so the mode is
  // still switchable) plus one voting team and an open 1-pick vote (task 9).
  const booth = (await run('booth.save', {
    name: '사용성 부스', zone: '가구역', status: 'OPEN', capacity: 0, limit: 1,
  })).booth;
  await run('booth.mode', { mode: 'SELF', acknowledge: true });
  await run('team.save', { name: '사용성 팀 가' });
  await run('vote.config.save', { pickCount: 1, status: 'OPEN' });

  // Added goals: a published notice (notice reading + display output),
  // an open roulette config, and an open published draw program with a
  // drawable pool (two checked-in participants), all through real commands.
  const noticeTitle = '사용성 공지';
  await run('notice.save', { title: noticeTitle, body: '사용성 감사 안내 본문입니다.', published: true });
  await run('roulette.config.save', {
    prizes: [{ label: '사용성 룰렛 경품', quantity: null, weight: 1 }],
    status: 'OPEN',
  });
  const drawModule = (await run('module.save', { type: 'draw', title: '사용성 추첨 무대' })).module;
  await run('module.status', { id: drawModule.id, status: 'OPEN' });
  const programName = '사용성 무대 럭키드로우';
  await run('draw.program.save', {
    name: programName, quota: 2, moduleId: drawModule.id, eligibility: 'PERSON',
    eligibleGroups: [], eligibleCompanies: [], overlap: 'NONE', prizeTiers: null,
    status: 'OPEN', published: true,
  });
  const live = await readBootstrap(helpers, baseUrl, managerCookie);
  const programId = String((live.workspaces[eventId].drawPrograms || []).find((item) => item.name === programName)?.id || '');
  if (!programId) throw new Error('seed draw.program.save: program missing');
  const eventName = String((live.events || []).find((item) => item.id === eventId)?.name || '');
  if (!eventName) throw new Error('seed: event name missing');
  const noticeId = String((live.workspaces[eventId].notices || []).find((item) => item.title === noticeTitle)?.id || '');
  if (!noticeId) throw new Error('seed notice.save: published notice missing');
  const scanTargets = live.workspaces[eventId].participants
    .filter((person) => person.status === 'APPROVED' && person.ticket)
    .slice(0, 2);
  if (scanTargets.length < 2) throw new Error('seed: fewer than 2 approved participants to check in');
  for (const person of scanTargets) {
    await apiCommand(helpers, baseUrl, staff.cookie, eventId,
      'check.scan', { deskId: fixture.deskId, ticket: person.ticket }, `audit-assign-${suffix}`.toLowerCase());
  }

  // Organization-level goals (clients, invitations) require the agency
  // owner; the manager flow below uses this session without inventing any
  // permission.
  const ownerId = `audit-owner-${suffix}`;
  const ownerCookie = await helpers.sessionCookie(harness, ownerId);

  return {
    pendingName,
    boothId: String(booth.id),
    teamName: '사용성 팀 가',
    deskAssignId: `audit-assign-${suffix}`.toLowerCase(),
    noticeTitle,
    noticeId,
    programName,
    programId,
    eventName,
    ownerCookie,
  };
}

// Per-task instrumentation. Steps count explicit user operations only;
// keyboard probing Tabs are a separate metric and never inflate steps.
function createTask(key, title, actor, stepCap) {
  return {
    key, title, actor, stepCap,
    steps: 0,
    blocked: false,
    // serverExempt is true only when the goal itself has no server effect by
    // definition (e.g. stopping at the import review step). It is recorded
    // in the report, never a quiet pass.
    serverExempt: false,
    // failureIgnore holds regexes for static success-state copy that the
    // generic failure-word scan must skip (e.g. the import review's
    // "오류 0행" — zero errors displayed as a state, not a failure).
    // pageerror events, 4xx/5xx responses and role=alert text still fail.
    failureIgnore: [],
    scrolls: null,
    keyboardStops: null,
    keyboardStopsRaw: null,
    keyboardSkip: '',
    skipLink: '',
    skipVerified: false,
    keyboardNote: '',
    resultVisible: false,
    resultNote: '',
    serverState: null,
    serverNote: '',
    errors: [],
    passed: false,
    detail: '',
    milliseconds: 0,
  };
}

async function act(task, fn) {
  task.steps += 1;
  return fn();
}

// The count lives in sessionStorage so a goal that crosses pages (home → program → game) keeps one running total.
async function installScrollCounter(page) {
  const counter = () => {
    const KEY = 'usability-audit-scrolls';
    let last = window.scrollY;
    let counted = 0;
    window.addEventListener('scroll', () => {
      // One gesture, one count: a smooth scrollIntoView animation fires many scroll events, but the user experiences a single jump. Count a
      // new scroll only after the previous one settled (>400ms) and moved >80px.
      const now = Date.now();
      if (Math.abs(window.scrollY - last) > 80 && now - counted > 400) {
        sessionStorage.setItem(KEY, String((Number(sessionStorage.getItem(KEY)) || 0) + 1));
        counted = now;
      }
      last = window.scrollY;
    }, { passive: true });
  };
  await page.evaluate(() => sessionStorage.setItem('usability-audit-scrolls', '0'));
  await page.addInitScript(counter);
  await page.evaluate(counter);
}

async function readScrolls(page) {
  return page.evaluate(() => Number(sessionStorage.getItem('usability-audit-scrolls')) || 0).catch(() => 0);
}

function attachErrorListeners(page, task, baseUrl) {
  page.on('pageerror', (error) => {
    task.errors.push(`pageerror: ${String((error && error.message) || error).split('\n')[0]}`);
  });
  page.on('response', (response) => {
    const status = response.status();
    if (status < 400) return;
    const url = response.url();
    if (!url.startsWith(baseUrl)) return;
    if (url.includes('/api/') || response.request().resourceType() === 'document') {
      task.errors.push(`http ${status}: ${url.split('?')[0].slice(url.indexOf('/', 8))}`);
    }
  });
}

// Visible failure copy at task end. Only rendered text counts, and a
// closed status-filter <select> is never a live failure surface: its
// option list is excluded at the DOM boundary (hidden in place while the
// scan reads), so an unselected "발송 실패" choice cannot flag while a
// visible "발송 실패" chip or "발송이 실패했습니다" hint elsewhere stays
// in the scan and still fails. No global string subtraction runs: text
// belonging to other visible elements is never removed. Alerts,
// pageerrors and bad HTTP always fail regardless of this scan.
async function collectFailureCopy(page, task) {
  const texts = await page.evaluate(() => {
    const alerts = [...document.querySelectorAll('[role="alert"]')]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((element) => element.innerText.replace(/\s+/g, ' ').trim());
    const body = (() => {
      const root = document.body;
      if (!root || typeof root.innerText !== 'string') return '';
      try {
        // DOM-boundary exclusion: hide only the select elements themselves
        // while reading native innerText, then restore. Native spacing is
        // preserved so task failureIgnore patterns keep matching, and only
        // select/option content leaves the scan.
        const selects = [...root.querySelectorAll('select')];
        const previous = selects.map((element) => element.getAttribute('style'));
        try {
          // Override even an existing !important display declaration. Restore
          // the entire original attribute (or its absence), including priority.
          for (const element of selects) element.setAttribute('style', 'display: none !important;');
          return root.innerText.replace(/\s+/g, ' ').slice(0, 4000);
        } finally {
          for (let index = 0; index < selects.length; index += 1) {
            if (previous[index] === null) selects[index].removeAttribute('style');
            else selects[index].setAttribute('style', previous[index]);
          }
        }
      } catch {
        return root.innerText.replace(/\s+/g, ' ').slice(0, 4000);
      }
    })();
    return { alerts, body };
  }).catch(() => ({ alerts: [], body: '' }));
  for (const alert of texts.alerts) {
    task.errors.push(`화면 오류 문구: ${alert.slice(0, 120)}`);
  }
  let scanBody = texts.body;
  for (const pattern of task.failureIgnore || []) {
    scanBody = scanBody.replace(pattern, '');
  }
  const match = scanBody.match(FAILURE_COPY);
  if (match && texts.alerts.length === 0) {
    const index = scanBody.indexOf(match[0]);
    task.errors.push(`실패류 문구: …${scanBody.slice(Math.max(0, index - 40), index + 80)}…`);
  }
}

// Tab from the ready state until focus lands on the target. The target is
// tagged in-DOM so the check survives re-renders; a full cycle back to the
// start without landing counts as unreachable (focus trap / hidden control).
async function activeInfo(page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!active || active === document.body) return { where: 'body', isSkip: false };
    return {
      where: 'element',
      isSkip: active.tagName === 'A' && active.classList.contains('skip-link'),
    };
  }).catch(() => ({ where: 'unknown', isSkip: false }));
}

async function resetFocus(page) {
  await page.evaluate(() => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    document.body.setAttribute('tabindex', '-1');
    document.body.focus();
  }).catch(() => {});
}

async function focusedMainId(page) {
  return page.evaluate(
    () => (document.activeElement ? document.activeElement.id || '' : ''),
  ).catch(() => '');
}

// Skip-link verification (pass criterion 4): runs on the ready page BEFORE
// any task act, so no modal can be open yet and the real first-Tab path is
// observed without trap interference. Passes only when Tab lands on the
// skip link AND Enter moves focus to #main-content (document.activeElement
// check). A present-but-non-moving link marks the task broken, which fails
// it in finishTask. Runs before the scroll counter is installed, so the
// verification's own scrolling never pollutes the scrolls metric.
async function verifySkipLink(page, task) {
  try {
    await resetFocus(page);
    await page.keyboard.press('Tab');
    const first = await activeInfo(page);
    if (!first.isSkip) {
      task.skipLink = 'absent';
      task.skipVerified = false;
      task.detail += ' [스킵 링크 없음: 최상단 Tab 경로로 측정]';
      return;
    }
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    if ((await focusedMainId(page)) === 'main-content') {
      task.skipLink = 'present';
      task.skipVerified = true;
    } else {
      task.skipLink = 'broken';
      task.skipVerified = false;
    }
  } catch (error) {
    task.skipLink = 'absent';
    task.skipVerified = false;
    task.detail += ` [스킵 링크 확인 불가: ${String((error && error.message) || error).split('\n')[0]}]`;
  } finally {
    await resetFocus(page);
  }
}

// Corrected keyboard measurement: the actual shortest path, caps unchanged.
// keyboardStopsRaw always records the naive top-only sweep for transparency.
// keyboardStops records the shortest reachable real path and the pass
// criterion judges it. Candidate routes per task:
//   - raw: top-only Tabs (always measured).
//   - corrected: skip-link / modal-trap / outside-main handling (existing).
//   - hook: a product-wide "jump to next goal" control carrying
//     data-skip-to="<target id>". Tabs to the hook + 1 activation. The hook
//     must be focusable, precede the target in document order (otherwise it
//     cannot help), and share the target's dialog scope; activation is
//     verified to land focus on the target, otherwise the hook is ignored.
// keyboardSkip names the jump control used (null when none won).
async function probeKeyboard(page, task, locator, label) {
  const sweepFor = async (max, key) => {
    for (let stops = 1; stops <= max; stops += 1) {
      await page.keyboard.press('Tab');
      const landed = await page.evaluate((wanted) => {
        const active = document.activeElement;
        return !!(active && active.dataset && active.dataset[wanted] === '1');
      }, key).catch(() => false);
      if (landed) return stops;
    }
    return null;
  };
  const sweep = (max) => sweepFor(max, 'usTarget');
  const rawText = (value) => (value === null ? '40회 초과' : `${value}회`);

  // Jump-hook route. Returns { value, desc } on success, { broken: true }
  // when the hook exists but does not move focus, or null when unusable.
  // Reopened 2026-11-24 (owner: 시안 A): a hook may also land on a control that PRECEDES the target in the same
  // scope (the composer's skip link lands in the message body, a few Tabs before the send review). That is the real
  // shortest keyboard path, so it competes with the direct hook: value = Tabs to the hook + 1 activation + the Tabs
  // from the landing control to the target. A hook that points at the target itself still wins ties by being shortest.
  const probeHook = async (targetId) => {
    if (!targetId) return null;
    const found = await page.evaluate((id) => {
      const target = document.getElementById(id);
      if (!target) return null;
      const candidates = [...document.querySelectorAll('[data-skip-to]')]
        .map((hook) => ({ hook, landing: document.getElementById(hook.getAttribute('data-skip-to') || '') }))
        .filter(({ landing }) => landing && (landing === target || (landing.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)));
      if (!candidates.length) return null;
      // The hook that points at the target itself is the canonical shortcut; otherwise the nearest landing before it.
      candidates.sort((a, b) => (b.landing === target) - (a.landing === target));
      const { hook, landing } = candidates[0];
      const tag = hook.tagName;
      const focusable = /^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(tag)
        || (typeof hook.tabIndex === 'number' && hook.tabIndex >= 0);
      if (!focusable) return { usable: false, reason: 'not-focusable' };
      // A hook behind its target in tab order cannot shorten the path.
      if (!(hook.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)) {
        return { usable: false, reason: 'behind-target' };
      }
      // A modal trap makes an outside hook unreachable and vice versa.
      const hookDialog = hook.closest ? hook.closest('[role="dialog"]') : null;
      const targetDialog = target.closest ? target.closest('[role="dialog"]') : null;
      if ((hookDialog || null) !== (targetDialog || null)) {
        return { usable: false, reason: 'scope-mismatch' };
      }
      hook.dataset.usHook = '1';
      const hookLabel = (hook.innerText || hook.getAttribute('aria-label') || hook.id || tag)
        .replace(/\s+/g, ' ').trim().slice(0, 24);
      return { usable: true, label: `${tag.toLowerCase()} "${hookLabel}"`, landingId: landing.id, direct: landing === target };
    }, targetId).catch(() => null);
    if (!found || !found.usable) return null;
    try {
      await resetFocus(page);
      const viaTop = await sweepFor(KEYBOARD_CAP, 'usHook');
      // 2026-12-21: 레일 메뉴가 한 줄 늘어도(라이브 진행) 실제 키보드 사용자는 「본문으로 건너뛰기」 → 본문 안 이동 수단으로 간다.
      // 검증된 스킵 링크가 있으면 그 경로(Tab 1 + 본문 안 Tab)도 실제로 눌러 재고, 더 짧은 쪽을 쓴다(스킵 경로 집계와 같은 셈법).
      let viaSkip = null;
      if (task.skipLink === 'present') {
        await resetFocus(page);
        await page.keyboard.press('Tab');
        if ((await activeInfo(page)).isSkip) {
          await page.keyboard.press('Enter');
          await page.waitForTimeout(300);
          if ((await focusedMainId(page)) === 'main-content') {
            const inMain = await sweepFor(KEYBOARD_CAP, 'usHook');
            if (inMain !== null) viaSkip = 1 + inMain;
          }
        }
      }
      if (viaTop === null && viaSkip === null) return null;
      const useSkip = viaSkip !== null && (viaTop === null || viaSkip < viaTop);
      if (!useSkip) { await resetFocus(page); await sweepFor(KEYBOARD_CAP, 'usHook'); }
      const toHook = useSkip ? viaSkip : viaTop;
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      const landed = await page.evaluate((id) => {
        const active = document.activeElement;
        return !!active && (active.id === id || (active.dataset && active.dataset.usTarget === '1'));
      }, found.landingId).catch(() => false);
      if (!landed) return { broken: true, desc: found.label };
      if (found.direct) return { value: toHook + 1, desc: found.label };
      // Continue from the landing control to the target with real Tabs (already on the target counts 0 more).
      const onTarget = await page.evaluate(() => !!document.activeElement?.dataset?.usTarget).catch(() => false);
      const rest = onTarget ? 0 : await sweep(KEYBOARD_CAP);
      if (rest === null) return null;
      return { value: toHook + 1 + rest, desc: `${found.label} → #${found.landingId}` };
    } finally {
      await clearHookMark();
      await resetFocus(page);
    }
  };

  const clearHookMark = async () => {
    await page.evaluate(() => {
      for (const marked of document.querySelectorAll('[data-us-hook]')) delete marked.dataset.usHook;
    }).catch(() => {});
  };
  try {
    await locator.first().waitFor({ state: 'visible', timeout: 10000 });
    await locator.first().evaluate((element) => { element.dataset.usTarget = '1'; });
    // Raw path first: naive top-only sweep, always recorded.
    await resetFocus(page);
    const raw = await sweep(KEYBOARD_CAP);
    task.keyboardStopsRaw = raw;

    const placement = await locator.first().evaluate((element) => ({
      inDialog: !!(element.closest && element.closest('[role="dialog"]')),
      inMain: !!(element.closest && element.closest('#main-content')),
    })).catch(() => ({ inDialog: false, inMain: false }));

    // Existing corrected route first (skip-link / modal / outside-main);
    // the jump hook below competes with it and the raw path.
    let corrected = null;
    let correctedRoute = '';
    if (placement.inDialog) {
      // Modal trap: the skip link sits unreachable behind the dialog and the
      // dialog holds every Tab inside itself, so the real path starts where
      // the dialog put focus. Count within the trap.
      await locator.first().evaluate((element) => {
        const dialog = element.closest('[role="dialog"]');
        if (dialog) dialog.focus();
      }).catch(() => {});
      corrected = await sweep(KEYBOARD_CAP);
      correctedRoute = 'modal-trap';
      task.keyboardNote = corrected === null
        ? `${label}에 모달 안에서 Tab ${KEYBOARD_CAP}회 내 도달 불가`
        : `${label}까지 모달 안 Tab ${corrected}회(포커스 트랩 안 최단 경로, raw ${rawText(raw)})`;
    } else if (!placement.inMain) {
      corrected = raw;
      correctedRoute = 'top-only';
      task.keyboardNote = raw === null
        ? `${label}에 최상단 Tab ${KEYBOARD_CAP}회 내 도달 불가(본문 밖 목표)`
        : `${label}까지 최상단 Tab ${raw}회(본문 밖 목표)`;
    } else if (task.skipLink !== 'present') {
      corrected = raw;
      correctedRoute = 'top-only';
      task.keyboardNote = raw === null
        ? `${label}에 Tab ${KEYBOARD_CAP}회 내 도달 불가(스킵 링크 ${task.skipLink === 'broken' ? '미동작' : '없음'})`
        : `${label}까지 Tab ${raw}회(스킵 링크 ${task.skipLink === 'broken' ? '미동작' : '없음'} — 최상단 경로)`;
    } else {
      // Skip path, re-run for real and counted: Tab to the verified skip
      // link, Enter into #main-content, then Tabs inside main.
      await resetFocus(page);
      await page.keyboard.press('Tab');
      if (!(await activeInfo(page)).isSkip) {
        corrected = raw;
        correctedRoute = 'top-only';
        task.keyboardNote = `${label}까지 Tab ${raw === null ? `${KEYBOARD_CAP}회 내 도달 불가` : `${raw}회`}(스킵 링크 재현 불안정 — 최상단 경로로 대체)`;
      } else {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);
        if ((await focusedMainId(page)) !== 'main-content') {
          task.skipLink = 'broken';
          task.skipVerified = false;
          task.keyboardStops = null;
          task.keyboardStopsRaw = raw;
          task.keyboardSkip = null;
          task.keyboardNote = `${label}: 측정 중 스킵 링크가 포커스를 옮기지 못함(준비 시에는 동작) — 실패로 기록`;
          return null;
        }
        const inMain = await sweep(KEYBOARD_CAP);
        if (inMain === null) {
          corrected = null;
          correctedRoute = 'skip-link';
          task.keyboardNote = `${label}에 본문 안에서 Tab ${KEYBOARD_CAP}회 내 도달 불가(스킵 이후)`;
        } else {
          corrected = 1 + inMain;
          correctedRoute = 'skip-link';
          task.keyboardNote = `${label}까지 스킵 경로 Tab 1+${inMain}=${corrected}회(Enter 1회, raw ${rawText(raw)})`;
        }
      }
    }

    // Jump-hook route: Tabs to the data-skip-to control + 1 activation.
    // The target id is what the hook points at; without an id no hook can
    // exist for this goal.
    const targetId = await locator.first().evaluate((element) => element.id || '').catch(() => '');
    const hook = await probeHook(targetId);
    if (hook && hook.broken) {
      task.detail += ` [이동 수단 미동작: ${hook.desc} — Enter 후 목표 미도달, 경로에서 제외]`;
    }
    const hookValue = hook && !hook.broken && hook.value !== null && hook.value !== undefined ? hook.value : null;

    // Shortest reachable real path wins. Ties prefer the jump hook (the
    // canonical shortcut), then the corrected route, then raw.
    const contenders = [
      ...(hookValue !== null ? [{ value: hookValue, route: 'hook' }] : []),
      ...(corrected !== null ? [{ value: corrected, route: correctedRoute }] : []),
      ...(raw !== null ? [{ value: raw, route: 'top-only' }] : []),
    ];
    if (!contenders.length) {
      task.keyboardStops = null;
      task.keyboardSkip = null;
      if (!task.keyboardNote) task.keyboardNote = `${label}에 Tab ${KEYBOARD_CAP}회 내 도달 불가`;
      return null;
    }
    contenders.sort((a, b) => a.value - b.value);
    const best = contenders[0];
    task.keyboardStops = best.value;
    task.keyboardSkip = best.route === 'hook' ? hook.desc : null;
    task.keyboardNote = `${task.keyboardNote} · 최단 ${best.value}회(${best.route === 'hook' ? `이동 수단 ${hook.desc}` : best.route}, raw ${rawText(raw)}${hookValue !== null ? `, 이동수단 ${hookValue}회` : ', 이동수단 없음'})`;
    return task.keyboardStops;
  } catch (error) {
    task.keyboardStops = null;
    task.keyboardNote = `${label} 키보드 측정 불가: ${String((error && error.message) || error).split('\n')[0]}`;
    return null;
  } finally {
    await locator.first().evaluate((element) => { delete element.dataset.usTarget; }).catch(() => {});
  }
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(CAPTURE_DIR, name) }).catch(() => {});
}

// A single isVisible() snapshot races the list refetch that follows every
// successful write (load(true)/reload). Wait instead, so the check observes
// the settled list the operator actually ends on.
async function settledVisible(locator, timeout = 10000) {
  try {
    await locator.first().waitFor({ state: 'visible', timeout });
    return true;
  } catch {
    return false;
  }
}

async function main() {
  prepareCaptureDir(CAPTURE_DIR);
  process.env.TMPDIR = ensureRunTmpDir(CAPTURE_DIR);
  let fixture;
  try {
    fixture = await startAuditFixture();
  } catch (error) {
    process.stderr.write(`[usability-audit] fixture: ${error && error.message}\n`);
    process.exitCode = 2;
    return;
  }
  const tasks = [];
  let browser;
  const startedAll = Date.now();
  try {
    let seed;
    try {
      seed = await extendFixtureSeed(fixture);
    } catch (error) {
      process.stderr.write(`[usability-audit] seed: ${error && error.message}\n`);
      process.exitCode = 2;
      return;
    }
    const { helpers, eventId, slug } = fixture;
    const baseUrl = fixture.baseUrl;
    const managerSession = sessionValue(fixture.manager.cookie);
    const ownerSession = sessionValue(seed.ownerCookie);
    browser = await launchBrowser();

    const newOperatorPage = async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await context.addCookies([{ name: 'etko_session', value: managerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      return { context, page };
    };
    // Organization-level goals (clients, invitations) need the agency
    // owner: the same console UI, measured as the actor who can do it.
    const newOwnerPage = async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      return { context, page };
    };
    const newAttendeePage = async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const page = await context.newPage();
      return { context, page };
    };

    const finishTask = async (task, page, started) => {
      task.milliseconds = Date.now() - started;
      // A blocked task never reached its goal: steps is null by definition,
      // never a partial count that could read as progress.
      if (task.blocked) task.steps = null;
      if (!task.keyboardNote) task.keyboardNote = '미측정(과제 중단)';
      task.scrolls = await readScrolls(page);
      await collectFailureCopy(page, task);
      const stepOk = task.steps !== null && task.steps <= task.stepCap;
      const scrollOk = task.scrolls !== null && task.scrolls <= SCROLL_CAP;
      const keyboardOk = task.keyboardStops !== null && task.keyboardStops <= KEYBOARD_CAP;
      const serverOk = task.serverState !== null || task.serverExempt;
      // A present-but-non-moving skip link fails the task outright: the
      // shortcut the keyboard path depends on is broken.
      const skipOk = task.skipLink !== 'broken';
      task.passed = stepOk && scrollOk && keyboardOk && task.resultVisible && serverOk && task.errors.length === 0 && skipOk;
      if (!stepOk) task.detail += ` [steps ${task.steps}/${task.stepCap}]`;
      if (!scrollOk) task.detail += ` [scrolls ${task.scrolls}/${SCROLL_CAP}]`;
      if (!keyboardOk) task.detail += ` [keyboard ${task.keyboardNote}]`;
      if (!skipOk) task.detail += ' [스킵 링크 미동작: Tab→Enter 후 #main-content로 포커스 이동 없음]';
      if (!task.resultVisible) task.detail += ` [결과 문구 미확인: ${task.resultNote}]`;
      if (!serverOk) task.detail += ` [서버 미확인: ${task.serverNote}]`;
      tasks.push(task);
    };

    const event = `/console/events/${encodeURIComponent(eventId)}`;
    const phone = `/event/${encodeURIComponent(slug)}`;
    const openAs = { operator: newOperatorPage, owner: newOwnerPage, attendee: newAttendeePage };
    const brief = (text, length = 60) => String(text).replace(/\s+/g, ' ').trim().slice(0, length);

    /** 한 목표의 뼈대: 그 사람의 화면을 열어 재고(body), 끝난 화면을 찍고, 막히면 「막힘」으로 남긴다. */
    const goal = async (number, key, title, actor, body) => {
      const task = createTask(key, title, actor, actor === 'attendee' ? ATTENDEE_STEP_CAP : OPERATOR_STEP_CAP);
      const started = Date.now();
      const { context, page } = await openAs[actor]();
      attachErrorListeners(page, task, baseUrl);
      try {
        await body(task, page);
        await shot(page, `task-${number}-${key}.png`);
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        task.resultNote = task.resultNote || '목표 미달성';
        await shot(page, `task-${number}-${key}-blocked.png`);
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    };
    /** 재기 시작: 첫 화면이 다 보이면 스킵 링크를 확인하고, 그때부터 스크롤을 센다(다른 화면으로 넘어가도 이어서 센다). */
    const begin = async (task, page, address, ready) => {
      await page.goto(`${baseUrl}${address}`, { waitUntil: 'networkidle', timeout: 30000 });
      await ready.first().waitFor({ state: 'visible', timeout: 15000 });
      await verifySkipLink(page, task);
      await installScrollCounter(page);
    };
    /** 서버에 정말 남았는지 다시 읽는다. read는 확인되면 { ok }, 아니면 { miss: 까닭 }을 준다. */
    const fromServer = async (task, read, cookie = fixture.manager.cookie) => {
      try {
        const state = await readBootstrap(helpers, baseUrl, cookie);
        const { ok, miss } = read(state.workspaces[eventId], state);
        task.serverState = ok || null;
        if (!ok) task.serverNote = miss;
      } catch (error) {
        task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
      }
    };
    const signedUp = (workspace) => workspace.participants.find((item) => item.phone === '01055554444');

    // ---- 1. 승인 대기인 한 사람 확정 (operator) ----
    await goal(1, 'approve', '대기 참가자 1명 승인', 'operator', async (task, page) => {
      const search = page.locator('#roster-search');
      await begin(task, page, `${event}/participants`, search);
      await act(task, () => search.fill('사용성 대기'));
      await act(task, () => page.getByRole('checkbox', { name: `${seed.pendingName} 고르기` }).check());
      const approve = page.locator('#roster-approve-selected');
      await probeKeyboard(page, task, approve, '선택 승인 버튼');
      await act(task, () => approve.click());
      // 실행하는 버튼은 먼저 묻는다(owner 2026-12-22): 답하는 것도 한 걸음이다.
      await act(task, () => confirmAction(page, '승인'));
      const notice = page.getByText(/참가를 승인했습니다/).first();
      await notice.waitFor({ timeout: 15000 });
      // The chip is read off the person's own table row: the status filter holds copies of the same label.
      const row = page.locator('table tbody tr').filter({ hasText: seed.pendingName }).first();
      task.resultVisible = await settledVisible(row.getByText('참가 확정', { exact: true }));
      task.resultNote = `승인 안내 "${brief(await notice.innerText())}" + 목록에 참가 확정 표시`;
      await fromServer(task, (workspace) => {
        const person = workspace.participants.find((item) => item.name === seed.pendingName);
        return person?.status === 'APPROVED' ? { ok: `bootstrap status=${person.status}` } : { miss: `서버 status=${person ? person.status : '없음'}` };
      });
    });

    // ---- 2. 한 사람 직접 등록 (operator) ----
    await goal(2, 'direct-add', '참가자 1명 직접 등록', 'operator', async (task, page) => {
      const directName = '사용성 직접 김';
      await begin(task, page, `${event}/participants`, page.locator('#roster-search'));
      await act(task, () => page.getByRole('button', { name: '참가자 추가', exact: true }).click());
      await page.locator('#participant-add-name').waitFor({ state: 'visible', timeout: 10000 });
      await act(task, () => page.locator('#participant-add-name').fill(directName));
      await act(task, () => page.locator('#participant-add-phone').fill('01077776666'));
      const submit = page.locator('button[type="submit"][form="participant-add-form"]');
      await probeKeyboard(page, task, submit, '등록 버튼');
      await act(task, () => submit.click());
      const notice = page.getByText(/님을 등록했습니다/).first();
      await notice.waitFor({ timeout: 15000 });
      task.resultVisible = (await notice.innerText()).includes(directName) && await settledVisible(page.locator('table tbody tr').getByText(directName, { exact: true }));
      task.resultNote = `등록 안내 "${brief(await notice.innerText())}" + 목록에 이름 표시`;
      await fromServer(task, (workspace) => (workspace.participants.some((item) => item.name === directName) ? { ok: 'bootstrap에 등록됨' } : { miss: '서버 참가자 목록에 이름 없음' }));
    });

    // 문자를 쓰는 두 목표가 같이 하는 앞부분: 받는 사람 한 명 고르기 → 내용 적기. 「문자·알림톡」을 누르면 바로 쓰는 화면이다.
    const writeMessage = async (task, page, words) => {
      // "실패·취소" is the sent list's always-rendered filter chip (count 0 here), not a failure; alerts, pageerrors, bad HTTP and words like
      // "못했습니다" still fail.
      task.failureIgnore = [/실패·취소/g];
      await begin(task, page, `${event}/messages/compose`, page.locator('#recipient-pick-open'));
      await act(task, () => openRecipientList(page));
      await act(task, () => page.locator('ul[aria-label="참가자 선택"] input[type="checkbox"]').first().check());
      await act(task, () => closeRecipientList(page));
      await act(task, () => page.locator('#campaign-body').fill(words));
    };
    const review = async (page) => {
      await page.locator('#campaign-submit').click();
      await page.locator('#campaign-final').waitFor({ state: 'visible', timeout: 10000 });
    };

    // ---- 3. 한 사람에게 보내기 (operator) ----
    // 발송 연결이 없는 격리에서는 바로 보내기가 막히므로 기본값인 연습 기록까지 잰다.
    await goal(3, 'message', '메시지 1명에게 발송 요청', 'operator', async (task, page) => {
      const title = `사용성 발송 ${datestamp()}`;
      await writeMessage(task, page, '{{이름}}님 사용성 감사 안내입니다.');
      await probeKeyboard(page, task, page.locator('#campaign-submit'), '발송 전 확인 버튼');
      await act(task, () => review(page));
      assert.equal(await page.locator('#campaign-simulate').isChecked(), true, '미연동 기본값은 연습 기록');
      await act(task, () => openMessageMore(page));
      await act(task, () => page.locator('#campaign-title').fill(title));
      await act(task, () => confirmMessageSend(page, '연습 기록 남기기'));
      await page.getByText('연습 기록을 남겼습니다').first().waitFor({ timeout: 15000 });
      // The status is read off the new history row itself, scoped by the exact campaign title.
      const historyItem = page.locator('[data-history-row]').filter({ hasText: title }).first();
      const titleExact = await settledVisible(historyItem.getByText(title, { exact: true }));
      const statusExact = await settledVisible(historyItem.getByText('연습 · 보내지 않음', { exact: true }));
      task.resultVisible = titleExact && statusExact;
      task.resultNote = `보낸 내역에 "${title}" + 상태 "연습 · 보내지 않음" 표시`;
      await fromServer(task, (workspace) => {
        const campaign = workspace.messages.find((item) => item.title === title);
        return campaign ? { ok: `bootstrap message status=${campaign.status}` } : { miss: '서버 발송 기록에 제목 없음' };
      });
      // Frame the verified history row for inspectable evidence. The scroll is a real user cost and stays in the measured scrolls
      // (caps unchanged); it runs after the result check, never before.
      await historyItem.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    });

    // ---- 4. 부스 하나 만들기 (operator) ----
    await goal(4, 'booth', '부스 1개 만들고 운영 상태 확인', 'operator', async (task, page) => {
      const boothName = '사용성 현장 부스';
      await begin(task, page, `${event}/booths`, page.locator('[data-booth-add]'));
      await act(task, () => page.locator('[data-booth-add]').click());
      await act(task, async () => (await atStep(page, 'name')).getByLabel('부스 이름', { exact: true }).fill(boothName));
      await act(task, () => pressStep(page, 'name', '다음'));
      await act(task, async () => (await atStep(page, 'mode')).locator('[data-choice="SELF"]').click());
      const submit = (await atStep(page, 'all')).getByRole('button', { name: '추가하기', exact: true });
      await probeKeyboard(page, task, submit, '추가하기 버튼');
      await act(task, () => submit.click());
      await page.locator('[data-console-notice]').getByText(/추가했습니다/).first().waitFor({ timeout: 15000 });
      const row = page.locator('[data-booth-row]').filter({ hasText: boothName }).first();
      task.resultVisible = await settledVisible(row.getByText('운영 중', { exact: true }));
      task.resultNote = `목록의 줄 "${brief(await row.innerText().catch(() => ''))}"`;
      await fromServer(task, (workspace) => {
        const booth = workspace.booths.find((item) => item.name === boothName);
        return booth?.status === 'OPEN' ? { ok: `bootstrap status=${booth.status} 인증 ${booth.used}회` } : { miss: `서버 부스 status=${booth ? booth.status : '없음'}` };
      });
    });

    // ---- 5. (스탭 배정)은 재지 않는다: 2026-12-02 스탭 배정 동결 뒤로 새로 배정하는 자리가 없다. ----

    // ---- 6. 참가 신청하고 티켓 받기 (attendee, no session) ----
    let attendeeTicket = '';
    await goal(6, 'signup', '참가 신청 후 티켓 발급', 'attendee', async (task, page) => {
      const answers = { name: '사용성 신청 김', phone: '01055554444' };
      await begin(task, page, `${phone}/register`, page.locator(FORM));
      await readyToApply(page);
      // 한 화면에 하나씩 묻는다: 적는 것과 넘어가는 것을 따로 센다. 고르는 답은 누르면 바로 넘어가고, 답이 없는 항목은 「건너뛰기」 한 번이다.
      for (let ask = await askOf(page); ask !== 'send'; ask = await askOf(page)) {
        const value = answers[ask.slice('field:'.length)];
        if (value !== undefined) await act(task, () => page.locator(`[id="field-${ask.slice('field:'.length)}"]`).fill(value));
        await act(task, () => nextButton(page).click());
        await waitToLeave(page, ask);
      }
      await act(task, () => page.locator('#consent').check());
      const submit = page.getByRole('button', { name: '신청하기', exact: true });
      await probeKeyboard(page, task, submit, '신청하기 버튼');
      await act(task, () => submit.click());
      await page.waitForURL(/\/ticket\?ticket=/, { timeout: 20000 });
      attendeeTicket = new URL(page.url()).searchParams.get('ticket') || '';
      task.resultVisible = attendeeTicket !== '' && await settledVisible(page.getByRole('img', { name: /QR/ }), 15000);
      task.resultNote = '티켓 화면 이동 + QR 표시';
      await fromServer(task, (workspace) => {
        const person = signedUp(workspace);
        return person ? { ok: `bootstrap status=${person.status} ticket=${person.ticket ? '발급됨' : '없음'}` } : { miss: '서버 참가자 목록에 연락처 없음' };
      });
    });

    // Setup for the stamp only (not a counted user goal): a SELF booth visit needs an APPROVED, checked-in participant. The signup above is already
    // APPROVED (approvalRequired=false); the check-in goes through the real staff command path with the real desk assignment.
    if (attendeeTicket) {
      try {
        await apiCommand(helpers, fixture.harness.baseUrl, fixture.staff.cookie, eventId,
          'check.scan', { deskId: fixture.deskId, ticket: attendeeTicket }, seed.deskAssignId);
      } catch (error) {
        const task = createTask('checkin-setup', '부스 인증용 체크인(측정 외 준비)', 'setup', 0);
        task.detail = `체크인 준비 실패: ${error.message.split('\n')[0]}`;
        task.serverNote = '준비 단계이므로 판정에서 제외';
        tasks.push(task);
      }
    }

    /** 참가자의 시작은 늘 행사 홈의 네 칸이다. */
    const fromHome = async (task, page) => {
      if (!attendeeTicket) throw new Error('참가 신청(과제 6)의 티켓이 없어 할 수 없음');
      const tiles = page.locator('nav[aria-label="참가 메뉴"]');
      await begin(task, page, `${phone}/home?ticket=${encodeURIComponent(attendeeTicket)}`, tiles);
      return tiles;
    };
    /** 네 칸의 「프로그램」 → 그 이벤트의 줄: 두 걸음. */
    const fromProgram = async (task, page, view) => {
      const tiles = await fromHome(task, page);
      await act(task, () => tiles.getByRole('link', { name: /프로그램/ }).click());
      const row = page.locator(`main a[href*="view=${view}"]`);
      await row.waitFor({ state: 'visible', timeout: 15000 });
      await act(task, () => row.click());
    };

    // ---- 7. 내 티켓 열기 (attendee) ----
    await goal(7, 'ticket', '티켓 화면 열기', 'attendee', async (task, page) => {
      const tile = (await fromHome(task, page)).getByRole('button', { name: /모바일 티켓/ });
      await probeKeyboard(page, task, tile, '모바일 티켓 칸');
      await act(task, () => tile.click());
      task.resultVisible = await settledVisible(page.getByRole('img', { name: /QR/ }), 15000);
      task.resultNote = '참가자 홈→모바일 티켓→QR 표시';
      await fromServer(task, (workspace) => {
        const person = signedUp(workspace);
        return person?.status === 'APPROVED' ? { ok: `bootstrap status=${person.status}(QR 발급 조건)` } : { miss: `서버 status=${person ? person.status : '없음'}` };
      });
    });

    // ---- 8. 부스 코드를 적어 스탬프 받기 (attendee) ----
    await goal(8, 'stamp', '부스 인증(코드 직접 입력)', 'attendee', async (task, page) => {
      await fromProgram(task, page, 'stamp');
      // 카메라가 기본이고, 코드는 「QR을 읽을 수 없나요? 코드로 입력하기」 안에 있다(한 걸음 더).
      await act(task, () => page.locator('summary', { hasText: '코드로 입력하기' }).first().click());
      await page.locator('#booth-code').waitFor({ state: 'visible', timeout: 15000 });
      await act(task, () => page.locator('#booth-code').fill(`ET:BOOTH:${eventId}:${seed.boothId}`));
      const submit = page.getByRole('button', { name: '인증하기', exact: true });
      await probeKeyboard(page, task, submit, '인증하기 버튼');
      await act(task, () => submit.click());
      const done = page.getByText(/인증을 기록했습니다/).first();
      task.resultVisible = await settledVisible(done, 15000);
      task.resultNote = `인증 결과 "${brief(await done.innerText().catch(() => ''))}"`;
      await fromServer(task, (workspace) => {
        const visits = workspace.visits || [];
        return visits.some((visit) => String(visit.boothId) === seed.boothId) ? { ok: 'bootstrap visits에 부스 인증 기록됨' } : { miss: `서버 visits ${visits.length}건 중 해당 부스 없음` };
      });
    });

    // ---- 9. 팀에 투표하기 (attendee) ----
    await goal(9, 'vote', '팀 투표 제출', 'attendee', async (task, page) => {
      await fromProgram(task, page, 'vote');
      await page.locator('[aria-label="투표 대상 팀"]').waitFor({ state: 'visible', timeout: 15000 });
      await act(task, () => page.getByLabel(`${seed.teamName} 선택`, { exact: true }).click());
      const submit = page.getByRole('button', { name: '투표 제출', exact: true });
      await probeKeyboard(page, task, submit, '투표 제출 버튼');
      await act(task, () => submit.click());
      task.resultVisible = await settledVisible(page.getByText('투표가 접수되었습니다'), 15000);
      task.resultNote = '제출 결과 "투표가 접수되었습니다" 표시';
      await fromServer(task, (workspace) => ((workspace.votes || []).length ? { ok: `bootstrap votes ${workspace.votes.length}건` } : { miss: '서버 votes 비어 있음' }));
    });

    // ---- 10. 고객사 추가 (owner; AGENCY-only affordance) ----
    await goal(10, 'client-add', '고객사 등록', 'owner', async (task, page) => {
      const clientName = '사용성 고객사';
      await begin(task, page, '/console/clients', page.locator('#client-list-heading'));
      await act(task, () => page.getByRole('button', { name: '고객사 추가', exact: true }).click());
      await act(task, async () => (await atStep(page, 'name')).locator('#client-name').fill(clientName));
      await act(task, () => pressStep(page, 'name', '다음'));
      await act(task, async () => (await atStep(page, 'contact')).locator('#client-contact').fill('사용성 담당'));
      await act(task, () => pressStep(page, 'contact', '다음'));
      const submit = (await atStep(page, 'email')).getByRole('button', { name: '이메일 없이 추가', exact: true });
      await probeKeyboard(page, task, submit, '이메일 없이 추가 버튼');
      await act(task, () => submit.click());
      await page.getByText(`${clientName} 고객사를 추가했습니다.`).first().waitFor({ timeout: 15000 });
      task.resultVisible = await settledVisible(page.locator('ul[aria-label="고객사 목록"]').getByText(clientName, { exact: true }));
      task.resultNote = `목록에 "${clientName}" 표시`;
      await fromServer(task, (workspace, state) => (state.clients.some((item) => item.name === clientName) ? { ok: 'bootstrap 고객사에 등록됨' } : { miss: '서버 고객사 목록에 이름 없음' }), seed.ownerCookie);
    });

    // ---- 11. 팀원 한 명 초대 (owner; invite needs the organizer) ----
    await goal(11, 'invite', '구성원 1명 초대', 'owner', async (task, page) => {
      const inviteName = '사용성 초대 김';
      const inviteEmail = 'usability-invite@example.test';
      const start = page.getByRole('button', { name: '팀원 초대', exact: true }).first();
      await begin(task, page, '/console/team', start);
      await act(task, () => start.click());
      await act(task, async () => (await atStep(page, 'name')).locator('#invite-name').fill(inviteName));
      await act(task, () => pressStep(page, 'name', '다음'));
      await act(task, async () => (await atStep(page, 'email')).locator('#invite-email').fill(inviteEmail));
      await act(task, () => pressStep(page, 'email', '다음'));
      await act(task, async () => (await atStep(page, 'role')).locator('[data-choice="MANAGER"]').click());
      if (await waitForStep(page, ['event', 'review']) === 'event') await act(task, () => pressStep(page, 'event', '나중에 정하기'));
      const submit = (await atStep(page, 'review')).getByRole('button', { name: '초대하기', exact: true });
      await probeKeyboard(page, task, submit, '초대하기 버튼');
      await act(task, () => submit.click());
      // 링크는 이때 한 번만 보인다.
      const link = await atStep(page, 'link');
      task.resultVisible = await settledVisible(link.getByText(`${inviteName}님을 초대했습니다`)) && await settledVisible(link.getByText(/\/invit/));
      task.resultNote = `"${inviteName}님을 초대했습니다" + 한 번만 보이는 초대 링크 표시`;
      await fromServer(task, (workspace, state) => ((state.invitations || []).some((item) => item.email === inviteEmail && item.status === 'PENDING')
        ? { ok: 'bootstrap 초대가 PENDING으로 대기' } : { miss: `서버 초대 없음(이메일 ${inviteEmail})` }), seed.ownerCookie);
    });

    // ---- 12. 문자 예약하기 (operator) ----
    await goal(12, 'message-scheduled', '메시지 예약 등록', 'operator', async (task, page) => {
      const title = `사용성 예약 ${datestamp()}`;
      // The product reads datetime-local as Korean time. Compute the wall clock in KST explicitly: on a UTC runner local getters would land 9h in
      // the past and trip the "must be future" validation.
      const scheduled = new Date(Date.now() + (9 + 2) * 3600 * 1000).toISOString().slice(0, 16);
      await writeMessage(task, page, '{{이름}}님 사용성 감사 예약 안내입니다.');
      await act(task, () => chooseScheduleDate(page));
      await act(task, () => page.locator('#campaign-scheduled').fill(scheduled));
      await probeKeyboard(page, task, page.locator('#campaign-submit'), '예약 전 확인 버튼');
      await act(task, () => review(page));
      await act(task, () => page.locator('#campaign-simulate').setChecked(false)); // 연결이 없을 때의 기본값은 연습이다.
      await act(task, () => openMessageMore(page));
      await act(task, () => page.locator('#campaign-title').fill(title));
      await act(task, () => confirmMessageSend(page, '예약하기'));
      await page.getByText('예약했습니다. 정한').first().waitFor({ timeout: 15000 });
      const historyItem = page.locator('[data-history-row]').filter({ hasText: title }).first();
      const titleExact = await settledVisible(historyItem.getByText(title, { exact: true }));
      const statusExact = await settledVisible(historyItem.getByText('예약', { exact: true }));
      task.resultVisible = titleExact && statusExact;
      task.resultNote = `보낸 내역에 "${title}" + 상태 "예약" 표시`;
      await fromServer(task, (workspace) => {
        const campaign = workspace.messages.find((item) => item.title === title);
        return campaign?.status === 'SCHEDULED' ? { ok: `bootstrap message status=${campaign.status}` } : { miss: `서버 예약 status=${campaign ? campaign.status : '없음'}` };
      });
      // The scroll that frames the row stays in the measured scrolls, as above.
      await historyItem.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    });

    // ---- 13. 참가자 화면 문구를 초안으로 저장 (operator) ----
    await goal(13, 'page-draft', '참가자 페이지 초안 저장', 'operator', async (task, page) => {
      const versionOf = (workspace) => Number(workspace.pageExperience?.draftVersion) || 0;
      const before = versionOf((await readBootstrap(helpers, baseUrl, fixture.manager.cookie)).workspaces[eventId]);
      // 행사 설정의 「화면 꾸미기」에서 「자세한 설정」으로 들어간다(메뉴에는 따로 없다).
      const look = page.locator('[data-row="look"]').getByRole('button');
      await begin(task, page, `${event}/settings`, look);
      await act(task, () => look.click());
      await act(task, () => pressStep(page, 'look', '자세한 설정'));
      await page.locator('#theme-save-draft').waitFor({ state: 'visible', timeout: 15000 });
      await act(task, () => openStudioPanel(page, 'exposure'));
      const intro = page.locator('#home-intro');
      await act(task, async () => intro.fill(`${await intro.inputValue()} 사용성 문구`.trim()));
      const submit = page.locator('#theme-save-draft');
      await probeKeyboard(page, task, submit, '초안 저장 버튼');
      await act(task, () => submit.click());
      const saved = page.getByText('초안을 저장했습니다. 참가자 화면에는 게시 전까지 적용되지 않습니다.').first();
      task.resultVisible = await settledVisible(saved, 15000) && await settledVisible(page.locator('main').getByText(/^게시 전/));
      task.resultNote = '저장 안내 + 「게시 전」 표시';
      await fromServer(task, (workspace) => {
        const after = versionOf(workspace);
        return after > before ? { ok: `bootstrap 초안 버전 ${before}→${after}` } : { miss: `서버 초안 버전 그대로(${after})` };
      });
    });

    // ---- 14. 명단에서 경품 주기 (operator) ----
    await goal(14, 'reward', '경품 1건 등록', 'operator', async (task, page) => {
      const rewardName = '사용성 감사 경품';
      const targetName = '사용성 직접 김';
      const search = page.locator('#roster-search');
      await begin(task, page, `${event}/participants`, search);
      await act(task, () => search.fill('사용성 직접'));
      await act(task, () => personButton(page, targetName).click());
      await act(task, () => page.getByRole('button', { name: '경품 등록', exact: true }).click());
      const ask = await atStep(page, 'reward');
      await act(task, () => ask.getByLabel('경품 이름', { exact: true }).fill(rewardName));
      const submit = ask.getByRole('button', { name: '등록', exact: true });
      await probeKeyboard(page, task, submit, '등록 버튼');
      await act(task, () => submit.click());
      await page.getByText(new RegExp(`${targetName}님에게 줄 .*등록했습니다`)).first().waitFor({ timeout: 15000 });
      await page.goto(`${baseUrl}${event}/rewards`, { waitUntil: 'networkidle', timeout: 30000 });
      const row = page.locator('[data-reward]').filter({ hasText: rewardName }).first();
      task.resultVisible = await settledVisible(row.getByText(targetName, { exact: false }));
      task.resultNote = `「경품 지급」의 줄 "${brief(await row.innerText().catch(() => ''))}"`;
      await fromServer(task, (workspace) => (workspace.rewards.some((item) => item.name === rewardName) ? { ok: 'bootstrap 경품에 등록됨' } : { miss: '서버 경품 목록에 이름 없음' }));
    });

    /** 「이벤트 진행」에서 그 카드의 버튼을 눌러 진행 창을 연다: 한 걸음. */
    const openRun = async (task, page, card) => {
      const press = page.locator(`[data-board-card="${card}"] [data-board-press]`);
      await begin(task, page, `${event}/live-board`, press);
      await act(task, () => press.click());
    };

    // 행사장 대형 화면을 켜 둔다(15·20): 띄울 화면이 있어야 「어느 화면에 띄울까요?」에 고를 것이 생긴다. 로그인하지 않은 다른 브라우저다.
    const stage = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const board = await stage.newPage();
    await board.goto(`${baseUrl}/screen/${encodeURIComponent(slug)}`, { waitUntil: 'networkidle', timeout: 30000 });
    /** 「어느 화면에 띄울까요?」에서 행사 대형 화면에 띄운다. 켜져 있는 화면이 하나뿐이면 창이 미리 골라 두므로 한 걸음이다. */
    const putOnMain = async (task, page, probe = false) => {
      const main = (await atStep(page, 'where')).locator('[data-choice="main"]');
      await main.waitFor({ state: 'visible', timeout: 20000 });
      if (await main.getAttribute('aria-pressed') !== 'true') await act(task, () => main.click());
      const submit = (await atStep(page, 'where')).getByRole('button', { name: /곳에 띄우기$/ });
      if (probe) await probeKeyboard(page, task, submit, '띄우기 버튼');
      await act(task, () => submit.click());
    };

    // ---- 15. 추첨을 화면에 띄우고 한 명 뽑기 (operator) ----
    await goal(15, 'draw-run', '추첨 실행', 'operator', async (task, page) => {
      const card = `draw:${seed.programId}`;
      await openRun(task, page, card);
      await putOnMain(task, page);
      const run = await atStep(page, `run-${card}`);
      const spin = run.getByRole('button', { name: '돌리기', exact: true });
      await probeKeyboard(page, task, spin, '돌리기 버튼');
      await act(task, () => spin.click());
      const stop = run.getByRole('button', { name: '멈추기', exact: true });
      await stop.waitFor({ state: 'visible', timeout: 15000 });
      await act(task, () => stop.click());
      const result = await atStep(page, `run-${card}`);
      task.resultVisible = await settledVisible(result.getByRole('heading', { name: '당첨자가 나왔습니다', exact: true }), 30000);
      task.resultNote = `진행 창 "${brief(await result.innerText().catch(() => ''))}"`;
      await fromServer(task, (workspace) => {
        const winners = workspace.drawPrograms.find((item) => item.name === seed.programName)?.winners ?? [];
        return winners.length ? { ok: `bootstrap 당첨 ${winners.length}명 기록됨` } : { miss: '서버 럭키드로우 프로그램에 당첨 기록 없음' };
      });
    });

    // ---- 16. 팀 투표를 마감하고 결과 보이기 (operator) ----
    await goal(16, 'vote-close', '팀 투표 마감', 'operator', async (task, page) => {
      await openRun(task, page, 'teamVote');
      const close = (await atStep(page, 'run-teamVote')).getByRole('button', { name: '투표 마감', exact: true });
      await probeKeyboard(page, task, close, '투표 마감 버튼');
      await act(task, () => close.click());
      await act(task, () => topWindow(page).getByRole('button', { name: '마감하기', exact: true }).click());
      task.resultVisible = await settledVisible((await atStep(page, 'run-teamVote')).getByRole('heading', { name: '투표를 마감했습니다', exact: true }), 15000);
      task.resultNote = '진행 창에 "투표를 마감했습니다" 표시';
      await fromServer(task, (workspace) => {
        const config = workspace.voteConfig || {};
        return config.status === 'CLOSED' && config.resultsPublished === true ? { ok: 'bootstrap 투표 마감·결과 공개' } : { miss: `서버 voteConfig=${JSON.stringify(config).slice(0, 80)}` };
      });
    });

    // ---- 17. 현장 사진 올리기 (operator) ----
    await goal(17, 'photo', '현장 사진 업로드', 'operator', async (task, page) => {
      const photoName = 'usability-photo.png';
      const start = page.locator('[data-photo-upload]');
      await begin(task, page, `${event}/photos`, start);
      await act(task, () => start.click());
      // 구역을 누르면 바로 사진 고르는 창이 열린다.
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), act(task, async () => (await atStep(page, 'where')).locator('[data-choice]').first().click())]);
      await act(task, () => chooser.setFiles({ name: photoName, mimeType: 'image/png', buffer: Buffer.from(TINY_PNG_BASE64, 'base64') }));
      const submit = (await atStep(page, 'check')).getByRole('button', { name: '올리기', exact: true });
      await probeKeyboard(page, task, submit, '올리기 버튼');
      await act(task, () => submit.click());
      const done = page.getByText(/에 사진 1장을 올렸습니다/).first();
      await done.waitFor({ timeout: 30000 });
      task.resultVisible = await settledVisible(page.locator('[data-photo]'));
      task.resultNote = `안내 "${brief(await done.innerText())}" + 목록에 사진 표시`;
      await fromServer(task, (workspace) => {
        const photos = workspace.evidencePhotos || [];
        return photos.some((item) => String(item?.image?.name || '').includes(photoName)) ? { ok: `bootstrap 현장 사진 ${photos.length}장 중 파일 확인` } : { miss: `서버 evidencePhotos ${photos.length}장 중 파일 없음` };
      });
    });

    // ---- 18. 명단 파일을 확인하는 데까지 (operator; review only) ----
    await goal(18, 'import', '명단 가져오기', 'operator', async (task, page) => {
      // The goal ends at the review step by definition: no server write is expected, so the pass criterion exempts serverState (recorded here).
      task.serverExempt = true;
      task.serverNote = '검토 단계가 목표라 서버 반영 없음이 정상(반영 미수행)';
      await begin(task, page, `${event}/participants`, page.locator('#roster-import-open'));
      await act(task, () => page.locator('#roster-import-open').click());
      const popup = page.getByRole('dialog', { name: '명단 가져오기', exact: true });
      await popup.locator('input[type="file"]').waitFor({ state: 'attached', timeout: 15000 });
      await act(task, () => popup.locator('input[type="file"]').setInputFiles({ name: 'usability-roster.csv', mimeType: 'text/csv', buffer: Buffer.from(IMPORT_CSV, 'utf8') }));
      const found = popup.getByRole('region', { name: '가져올 명단 확인', exact: true });
      const submit = popup.getByRole('button', { name: '2명 등록', exact: true });
      task.resultVisible = await settledVisible(found.getByText('사용성 명단 가', { exact: true }), 15000) && await submit.isEnabled();
      task.resultNote = '확인 화면에 두 사람과 「2명 등록」 표시';
      await probeKeyboard(page, task, submit, '2명 등록 버튼');
    });

    // ---- 19. 결과 보고서 만들기 (operator) ----
    await goal(19, 'report', '보고서 생성', 'operator', async (task, page) => {
      const start = page.getByRole('button', { name: '보고서 만들기', exact: true }).first();
      await begin(task, page, `${event}/reports`, start);
      await act(task, () => start.click());
      const submit = (await atStep(page, 'make')).getByRole('button', { name: '보고서 만들기', exact: true });
      await probeKeyboard(page, task, submit, '보고서 만들기 버튼');
      await act(task, () => submit.click());
      await page.getByText('보고서를 만들었습니다').first().waitFor({ timeout: 15000 });
      const reportTitle = `${seed.eventName} 결과 보고서`;
      const field = page.locator('#report-title');
      await field.waitFor({ state: 'visible', timeout: 15000 });
      task.resultVisible = await field.inputValue() === reportTitle && await settledVisible(page.locator('#report-detail [data-slide-frame]'), 15000);
      task.resultNote = `제목 "${await field.inputValue()}" + 슬라이드 표시`;
      await fromServer(task, (workspace) => {
        const report = workspace.reports.find((item) => item.title === reportTitle);
        return report ? { ok: `bootstrap 보고서 status=${report.status}` } : { miss: '서버 보고서 목록에 제목 없음' };
      });
    });

    // ---- 20. 공지를 행사장 대형 화면에 띄우기 (operator) ----
    await goal(20, 'display', '공지를 대형 화면에 띄우기', 'operator', async (task, page) => {
      // 공지사항은 행사 설정의 다섯째 줄에서 연다.
      const notices = page.locator('[data-row="notices"]').getByRole('link');
      await begin(task, page, `${event}/settings`, notices);
      await act(task, () => notices.click());
      const show = noticeRow(page, seed.noticeTitle).getByRole('button', { name: `${seed.noticeTitle} 화면에 띄우기`, exact: true });
      await show.waitFor({ state: 'visible', timeout: 15000 });
      await act(task, () => show.click());
      await putOnMain(task, page, true);
      task.resultVisible = await settledVisible((await atStep(page, 'on')).getByText(/행사 대형 화면/), 15000);
      task.resultNote = '띄운 뒤 창에 나오는 곳 표시';
      await fromServer(task, (workspace) => {
        const display = workspace.display || {};
        return display.type === 'notice' && String(display.noticeId) === seed.noticeId ? { ok: 'bootstrap 대형 화면이 그 공지로 저장됨' } : { miss: `서버 display=${JSON.stringify(display).slice(0, 80)}` };
      });
    });

    await stage.close().catch(() => {});

    // ---- 21. 공지 읽기 (attendee) ----
    await goal(21, 'notice-read', '공지 읽기', 'attendee', async (task, page) => {
      const tile = (await fromHome(task, page)).getByRole('button', { name: /공지사항/ });
      await probeKeyboard(page, task, tile, '공지사항 칸');
      await act(task, () => tile.click());
      task.resultVisible = await settledVisible(page.getByText(seed.noticeTitle, { exact: true })) && await settledVisible(page.getByText('사용성 감사 안내 본문입니다.', { exact: true }));
      task.resultNote = '공지의 제목 + 본문 표시';
      await fromServer(task, (workspace) => ((workspace.notices || []).some((item) => item.title === seed.noticeTitle && item.published === true) ? { ok: 'bootstrap 공지 게시됨(노출 조건)' } : { miss: '서버에 게시된 공지 없음' }));
    });

    // ---- 22. 내 럭키번호 보기 (attendee) ----
    await goal(22, 'lucky', '럭키드로우 번호 받기', 'attendee', async (task, page) => {
      await fromProgram(task, page, 'lucky');
      const issue = page.getByRole('button', { name: '럭키번호 발급', exact: true });
      const number = page.locator('[aria-label^="럭키번호 "]').first();
      // 승인할 때 번호를 먼저 나눠 주므로 보통은 바로 보인다. 아직 없으면 「럭키번호 발급」을 누른다.
      await issue.or(number).first().waitFor({ state: 'visible', timeout: 15000 });
      if (await issue.isVisible()) {
        await probeKeyboard(page, task, issue, '럭키번호 발급 버튼');
        await act(task, () => issue.click());
      } else {
        task.detail += ' [번호가 이미 발급되어 있어 발급 버튼 없이 바로 보임]';
        await probeKeyboard(page, task, page.getByRole('button', { name: /돌아가기$/ }).or(page.getByRole('link', { name: /돌아가기$/ })).first(), '번호 화면의 돌아가기');
      }
      task.resultVisible = await settledVisible(number, 15000) && /^럭키번호 \d+번$/.test(await number.getAttribute('aria-label') ?? '');
      task.resultNote = `"${await number.getAttribute('aria-label').catch(() => '')}" 표시`;
      await fromServer(task, (workspace) => {
        const person = signedUp(workspace);
        const hit = (workspace.luckyNumbers || []).find((item) => person && item.participantId === person.id);
        return hit ? { ok: `bootstrap 럭키번호 ${hit.number}번 기록됨` } : { miss: '서버 luckyNumbers에 기록 없음' };
      });
    });

    // ---- 23. 룰렛 돌리기 (attendee) ----
    await goal(23, 'roulette', '룰렛 돌리기', 'attendee', async (task, page) => {
      await fromProgram(task, page, 'roulette');
      const start = page.getByRole('button', { name: 'START · 서버 추첨 시작', exact: true });
      await start.waitFor({ state: 'visible', timeout: 15000 });
      await probeKeyboard(page, task, start, 'START 버튼');
      await act(task, () => start.click());
      await page.getByText('내 당첨 경품').first().waitFor({ timeout: 25000 });
      task.resultVisible = await settledVisible(page.getByText('사용성 룰렛 경품', { exact: true }));
      task.resultNote = '당첨 결과 "내 당첨 경품" + 경품명 표시';
      await fromServer(task, (workspace) => {
        const person = signedUp(workspace);
        const hit = (workspace.rouletteResults || []).find((item) => person && item.participantId === person.id);
        return hit ? { ok: `bootstrap 룰렛 결과 "${hit.label}" 기록됨` } : { miss: '서버 rouletteResults에 기록 없음' };
      });
    });
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (fixture) await fixture.close().catch(() => {});
  }

  // ---- Report ----
  const measured = tasks.filter((task) => task.actor !== 'setup');
  const report = {
    tool: 'usability-audit',
    date: datestamp(),
    milliseconds: Date.now() - startedAll,
    caps: {
      operatorSteps: OPERATOR_STEP_CAP,
      attendeeSteps: ATTENDEE_STEP_CAP,
      scrolls: SCROLL_CAP,
      keyboardStops: KEYBOARD_CAP,
    },
    justification: '상한 근거: 운영자 과제는 검색·선택·확인의 3~6회 실제 조작에 여유를 둔 12회, 참가자 과제는 메뉴 진입 1회+입력 1~3회+제출 1회에 여유를 둔 10회. scrolls 6회는 한 화면 목표에서 찾기 스크롤이 6회를 넘으면 정보 구조 결함으로 본다. keyboard 40회는 Tab 이동 한계선이다.',
    tasks: measured.map((task) => ({
      key: task.key,
      title: task.title,
      actor: task.actor,
      steps: task.steps,
      blocked: task.blocked,
      stepCap: task.stepCap,
      scrolls: task.scrolls,
      keyboardStops: task.keyboardStops,
      keyboardStopsRaw: task.keyboardStopsRaw,
      keyboardSkip: task.keyboardSkip || null,
      skipLink: task.skipLink,
      skipVerified: task.skipVerified,
      serverExempt: task.serverExempt,
      keyboardNote: task.keyboardNote,
      resultVisible: task.resultVisible,
      resultNote: task.resultNote,
      serverState: task.serverState,
      serverNote: task.serverNote,
      errors: task.errors,
      passed: task.passed,
      detail: task.detail.trim(),
      milliseconds: task.milliseconds,
    })),
    passed: measured.every((task) => task.passed),
  };
  fs.writeFileSync(path.join(CAPTURE_DIR, 'result.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });

  const line = (text) => process.stdout.write(`${text}\n`);
  line('');
  line('== 사용성 감사 결과 (실제 목표 달성까지의 조작 측정) ==');
  line('과제 | 조작(상한) | 스크롤 | kb(최단) | raw(최상단) | 이동수단 경유 | 서버반영 | 결과');
  const kbText = (task, value) => {
    if (value !== null) return `${value}회`;
    return task.blocked ? '미측정' : '40회 초과';
  };
  const serverText = (task) => {
    if (task.serverState) return String(task.serverState).slice(0, 22);
    if (task.serverExempt) return '면제(검토 단계)';
    return '—';
  };
  for (const task of measured) {
    const stepText = task.steps === null ? '미완' : `${task.steps}회`;
    const viaText = task.keyboardSkip ? String(task.keyboardSkip) : '—';
    line(`- ${task.title} | ${stepText}(${task.stepCap}) | ${task.scrolls}회 | ${kbText(task, task.keyboardStops)} | ${kbText(task, task.keyboardStopsRaw)} | ${viaText} | ${serverText(task)} | ${task.passed ? '통과' : '실패'}`);
  }
  // Transparency over the corrected metric: name every task whose naive
  // top-only path exceeds the cap, even when the corrected path passes.
  const rawOver = measured.filter((task) => task.keyboardStopsRaw === null && !task.blocked);
  if (rawOver.length) {
    line('');
    line('== 최상단 Tab 경로가 40회를 넘는 과제(정정 전 raw, 숨기지 않음) ==');
    for (const task of rawOver) {
      line(`- ${task.title}: raw 40회 초과 → 정정 ${kbText(task, task.keyboardStops)} (${task.keyboardNote})`);
    }
  }
  line('');
  line('== 스킵 링크 포커스 이동 검증(과제 페이지 준비 상태에서 Tab→Enter 실측) ==');
  for (const task of measured) {
    const verdict = task.skipLink === 'present'
      ? '동작 확인(Tab→본문으로 건너뛰기→Enter→#main-content 포커스)'
      : task.skipLink === 'broken'
        ? '미동작(Enter 후 #main-content로 포커스 이동 없음) — 과제 실패'
        : '없음(최상단 Tab 경로로 측정)';
    line(`- ${task.title}: ${verdict}`);
  }
  const failures = measured.filter((task) => !task.passed);
  if (failures.length) {
    line('');
    line('== 실패·아슬한 과제와 구체적 지점 ==');
    for (const task of failures) {
      line(`[${task.title}] ${task.detail.trim() || '(상세 없음)'}`);
      for (const error of task.errors) line(`  - 오류: ${error}`);
      if (!task.resultVisible) line(`  - 화면: ${task.resultNote || '결과 문구 미확인'}`);
      if (!task.serverState && !task.serverExempt) line(`  - 서버: ${task.serverNote || '미확인'}`);
      if (!task.serverState && task.serverExempt) line(`  - 서버: 면제(목표가 검토 단계까지라 반영 없음이 정상: ${task.serverNote})`);
    }
  } else {
    line('');
    line('== 실패·아슬한 과제 ==');
    line('없음. 전 과제 통과.');
  }
  line('');
  line('== 목표당 조작 수 나쁜 화면 순 ==');
  const ranked = [...measured].sort((a, b) => (b.steps ?? 99) - (a.steps ?? 99));
  for (const task of ranked) {
    const stepText = task.steps === null ? '미완' : `${task.steps}회`;
    line(`- ${task.title}: ${stepText}(상한 ${task.stepCap}) · scrolls ${task.scrolls}회 · keyboard ${kbText(task, task.keyboardStops)}(raw ${kbText(task, task.keyboardStopsRaw)})${task.errors.length ? ` · 오류 ${task.errors.length}건` : ''}`);
  }
  line('');
  line('== 이 도구가 아직 못 재는 것 ==');
  line('- 이해도·선호·만족도: 조작 수는 재지만 왜 헷갈렸는지는 모른다. 관찰 인터뷰가 필요하다.');
  line('- 스크린리더 실청취: Tab 도달만 재고 낭독 순서는 재지 않는다.');
  line('- 실기기 터치·카메라 스캔·발열/네트워크 열악 환경: Chromium 에뮬레이션과 격리망만 본다.');
  line('- 실제 메시지 전달: 공급사 미연동 격리이므로 모의 발송 기록과 예약 등록까지만 확인한다(V3.3 결정 2: 미연동 즉시 실제 발송은 막힘).');
  line('- 장기 학습 효과: 첫 시도 1회만 재고 반복 사용 숙련도 변화는 모른다.');
  line('');
  line('== 재현 방법 ==');
  line(`1. npm --prefix apps/web run build (격리 Next 산출물 필요)`);
  line(`2. EVENTOUCH_A11Y_DATABASE_URL='postgres://...' npm run audit:usability (직렬 실행)`);
  line(`3. 결과: ${path.join(CAPTURE_DIR, 'result.json')} + 같은 폴더 과제 캡처`);
  line(`근거 파일: scripts/usability-audit.cjs, scripts/audit-fixture.cjs`);
  line('');
  line(`[usability-audit] ${measured.filter((task) => task.passed).length}/${measured.length} 통과 (${Math.round((Date.now() - startedAll) / 1000)}s)`);

  if (!report.passed) {
    for (const task of failures) {
      process.stderr.write(`[usability-audit] FAIL: ${task.title} — ${(task.detail.trim() || task.errors[0] || task.serverNote || task.resultNote).slice(0, 200)}\n`);
    }
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`[usability-audit] failed: ${error && error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { collectFailureCopy, FAILURE_COPY };
