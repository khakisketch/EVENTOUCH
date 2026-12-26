'use strict';
const { openPlayHub } = require('./attendee-play-hub.cjs');
const assert = require('node:assert/strict');
const { confirmAction, messageStep, openStudioPanel, chooseScheduleDate, openMessagePanel, closeMessagePanel, openMessageMore, openRecipientList, confirmMessageSend } = require('./ui-journey-helpers.cjs');


// Usability audit: measures how many user operations it takes to finish real
// field goals in the running product, and where operators/attendees get
// stuck. Source-contract tests prove strings exist; axe/overflow audits prove
// rendering health. Neither proves a goal is reachable. This fills that gap.
//
// Coverage: 23 goals (11 operator + 3 attendee in the original set of 9,
// plus 11 operator and 3 attendee additions), so every product capability
// has a measured goal. The original 9 tasks keep their exact measurement
// and pass criteria; the additions follow the same instrumentation.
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

  // Task 5: a second, unassigned staffer so the assign flow really picks an
  // account. accounts.active defaults to true (001_initial.sql).
  const staff2Id = `usability-staff2-${suffix}`.toLowerCase();
  await helpers.insertAccount(harness.database, {
    orgId: helpers.LEGACY_ORG,
    id: staff2Id, role: 'STAFF', name: '사용성 스태프', email: `${staff2Id}@example.test`,
  });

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
    staff2Id,
    staff2Name: '사용성 스태프',
    deskAssignId: `audit-assign-${suffix}`.toLowerCase(),
    noticeTitle,
    noticeId,
    programName,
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

async function installScrollCounter(page) {
  await page.evaluate(() => {
    window.__usScrolls = 0;
    window.__usLastY = window.scrollY;
    window.__usLastCount = 0;
    window.__usOnScroll = () => {
      // One gesture, one count: a smooth scrollIntoView animation fires many
      // scroll events, but the user experiences a single jump. Count a new
      // scroll only after the previous one settled (>400ms) and moved >80px.
      const now = Date.now();
      if (Math.abs(window.scrollY - window.__usLastY) > 80 && now - window.__usLastCount > 400) {
        window.__usScrolls += 1;
        window.__usLastCount = now;
      }
      window.__usLastY = window.scrollY;
    };
    window.addEventListener('scroll', window.__usOnScroll, { passive: true });
  });
}

async function readScrolls(page) {
  return page.evaluate(() => Number(window.__usScrolls) || 0).catch(() => 0);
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

// Visible-leaf text wait: unlike locator.first(), this cannot get pinned to
// a stale unmounted duplicate (e.g. the upload preview row that unmounts
// when recording starts while the identical job-history row renders below).
async function settledVisibleText(page, text, timeout = 15000) {
  try {
    await page.waitForFunction(
      (wanted) => [...document.querySelectorAll('p, span, strong, li, h3, h4')]
        .some((element) => element.textContent.trim() === wanted
          && element.getBoundingClientRect().width > 0
          && element.getBoundingClientRect().height > 0),
      text,
      { timeout },
    );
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

    // ---- Task 1: approve one pending participant (operator) ----
    {
      const task = createTask('approve', '대기 참가자 1명 승인', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('input[placeholder*="이름·소속·연락처"]').first().waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => page.locator('input[placeholder*="이름·소속·연락처"]').first().fill('사용성 대기'));
        await act(task, () => page.getByRole('checkbox', { name: `${seed.pendingName} 선택` }).check());
        await probeKeyboard(page, task, page.locator('#roster-approve-selected'), '선택 승인 버튼');
        await act(task, () => page.locator('#roster-approve-selected').click());
        // 2026-12-22: every run is asked first in a popup; answering it is an operator step.
        await act(task, () => confirmAction(page, '1명 승인'));
        await page.getByText(/명을 승인했습니다/).first().waitFor({ timeout: 15000 });
        const notice = await page.getByText(/명을 승인했습니다/).first().innerText().catch(() => '');
        // Scope the chip to the person's table row: the desktop roster
        // renders rows as <tr> (the mobile <ul> card list is display:none at
        // this viewport), and the status filter holds hidden copies of the
        // same labels, so an unscoped first-match would read the filter, not
        // the list. The notice above already names the approved person.
        const row = page.locator('table tbody tr').filter({ hasText: seed.pendingName }).first();
        const approvedChip = await settledVisible(row.getByText('참가 확정', { exact: true }));
        task.resultVisible = notice.includes(seed.pendingName) && approvedChip;
        task.resultNote = `승인 안내 "${notice.replace(/\s+/g, ' ').slice(0, 60)}" + 목록에 참가 확정 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const person = state.workspaces[eventId].participants.find((item) => item.name === seed.pendingName);
          task.serverState = person && person.status === 'APPROVED' ? `bootstrap status=${person.status}` : null;
          if (!task.serverState) task.serverNote = `서버 status=${person ? person.status : '없음'}`;
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-1-approve.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        task.resultNote = task.resultNote || '목표 미달성';
        await shot(page, 'task-1-approve-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 2: register one participant directly (operator) ----
    {
      const task = createTask('direct-add', '참가자 1명 직접 등록', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      const directName = '사용성 직접 김';
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('input[placeholder*="이름·소속·연락처"]').first().waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => page.getByRole('button', { name: '참가자 추가', exact: true }).click());
        await page.locator('#participant-add-name').waitFor({ state: 'visible', timeout: 10000 });
        await act(task, () => page.locator('#participant-add-name').fill(directName));
        await act(task, () => page.locator('#participant-add-phone').fill('01077776666'));
        const submit = page.locator('button[type="submit"][form="participant-add-form"]');
        await probeKeyboard(page, task, submit, '등록 버튼');
        await act(task, () => submit.click());
        await page.getByText(/님을 등록했습니다/).first().waitFor({ timeout: 15000 });
        const notice = await page.getByText(/님을 등록했습니다/).first().innerText().catch(() => '');
        const inList = await settledVisible(page.getByText(directName, { exact: true }));
        task.resultVisible = notice.includes(directName) && inList;
        task.resultNote = `등록 안내 "${notice.replace(/\s+/g, ' ').slice(0, 60)}" + 목록에 이름 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const person = state.workspaces[eventId].participants.find((item) => item.name === directName);
          task.serverState = person ? `bootstrap에 등록됨(id=${String(person.id).slice(0, 18)}…)` : null;
          if (!task.serverState) task.serverNote = '서버 참가자 목록에 이름 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-2-direct-add.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-2-direct-add-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 3: request a message send to one person (operator) ----
    {
      const task = createTask('message', '메시지 1명에게 발송 요청', 'operator', OPERATOR_STEP_CAP);
      // "실패·취소" is the message list's always-rendered filter tab label (count 0 here), not a failure; alerts, pageerrors,
      // bad HTTP and words like "못했습니다" still fail.
      task.failureIgnore = [/실패·취소/g];
      const started = Date.now();
      const title = `사용성 발송 ${datestamp()}`;
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/messages`, { waitUntil: 'networkidle', timeout: 30000 });
        await act(task, () => page.locator('#message-compose-open').click());
        // Reopened 2026-11-24 (owner: 시안 A): the composer is one sentence; the sentence is the composer-open marker.
        await page.locator('#campaign-recipients-title').waitFor();
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        // 받는 사람 구역 → 직접 고르기 대화상자 → one checkbox. The step buttons are gone, so there is nothing to press
        // between zones: the body is always mounted and the 발송 검토 button sits in the dock. The optional record title
        // (kept here so the history row can be found by name) opens from 더 보기.
        // Reopened 2026-11-26: 직접 고르기 is a modal dialog (#recipient-direct-open); the old inline summary id is gone.
        await act(task, () => openRecipientList(page));
        await act(task, () => page.locator('ul[aria-label="참가자 선택"] input[type="checkbox"]').first().check());
        // 완료 closes the dialog (inside openMessageMore) before the next zone, the way an operator who is done choosing would.
        await act(task, () => closeMessagePanel(page, 'who'));
        await act(task, () => page.locator('#campaign-body').fill('{{이름}}님 사용성 감사 안내입니다.'));
        // V3.3 결정 2: 공급사 미연동 격리에서는 즉시 실제 발송이 막히므로(비활성+사유) 이 과제는 기본값인 모의 발송 기록 경로를 잰다.
        await messageStep(page, 3);
        await probeKeyboard(page, task, page.locator('#campaign-submit'), '발송 전 확인 버튼');
        await act(task, () => page.locator('#campaign-submit').click());
        await page.locator('#campaign-final').waitFor({ state: 'visible', timeout: 10000 });
        assert.equal(await page.locator('#campaign-simulate').isChecked(), true, '미연동 기본값은 모의 발송');
        await act(task, () => openMessageMore(page));
        await act(task, () => page.locator('#campaign-title').fill(title));
        await act(task, () => confirmMessageSend(page, '연습 기록 남기기'));
        await page.getByText('연습 기록을 남겼습니다').first().waitFor({ timeout: 15000 });
        // Read the status off the new history table row itself: the page also
        // carries a static "모의 발송도 전달되지 않습니다" warning, so a
        // body-wide match would prove nothing about this campaign. History
        // renders one [data-history-row] per campaign (deliveries are nested inside
        // a collapsed detail), so the row — not a global <li> — is scoped by
        // the exact campaign title.
        const historyItem = page.locator('[data-history-row]').filter({ hasText: title }).first();
        const historyTitle = await settledVisible(historyItem);
        const titleExact = historyTitle ? await settledVisible(historyItem.getByText(title, { exact: true })) : false;
        const itemText = await historyItem.innerText().catch(() => '');
        const statusRead = itemText.includes('연결 필요') ? '연결 필요'
          : ['연습 · 보내지 않음', '예약', '발송 요청', '전달'].find((word) => itemText.includes(word)) || ''; // the history pill reads 「연습 · 보내지 않음」 (exact text)
        const statusExact = historyTitle && statusRead ? await settledVisible(historyItem.getByText(statusRead, { exact: true })) : false;
        task.resultVisible = historyTitle && titleExact && statusRead !== '' && statusExact;
        task.resultNote = `발송 기록에 "${title}" 표시 + 상태 "${statusRead || '읽히지 않음'}"`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const campaign = state.workspaces[eventId].messages.find((item) => item.title === title);
          task.serverState = campaign ? `bootstrap message status=${campaign.status}` : null;
          if (!task.serverState) task.serverNote = '서버 발송 기록에 제목 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        // Frame the verified history row for inspectable evidence. The
        // scroll is a real user cost and stays in the measured scrolls
        // (caps unchanged); it runs after the result check, never before.
        try {
          await historyItem.scrollIntoViewIfNeeded({ timeout: 5000 });
        } catch {
          // Keep the end-state viewport on framing failure.
        }
        await shot(page, 'task-3-message.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-3-message-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 4: create one booth and check its operating state (operator) ----
    {
      const task = createTask('booth', '부스 1개 만들고 운영 상태 확인', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      const boothName = '사용성 현장 부스';
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        // 2026-12-08 (X3): 부스는 현장 운영 보드가 아니라 자기 화면(/booths)에서 만든다.
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/booths`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('#ops-booths').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => page.getByRole('button', { name: '부스 추가', exact: true }).click());
        // 2026-12-25 (owner): step 1 of the popup asks the 인증 방식 (행사 기본값 preselected); 「다음」 opens the booth's fields.
        await act(task, () => page.getByRole('button', { name: '다음', exact: true }).click());
        await page.locator('#booth-name').waitFor({ state: 'visible', timeout: 10000 });
        await act(task, () => page.locator('#booth-name').fill(boothName));
        await act(task, () => page.locator('#booth-status').selectOption('OPEN'));
        const submit = page.getByRole('button', { name: '부스 저장', exact: true });
        await probeKeyboard(page, task, submit, '부스 저장 버튼');
        await act(task, () => submit.click());
        await page.getByText('부스를 저장했습니다').first().waitFor({ timeout: 15000 });
        const inList = await settledVisible(page.getByText(boothName, { exact: true }));
        const bodyText = await page.evaluate(() => document.body.innerText).catch(() => '');
        const metaRead = bodyText.includes('진행') && bodyText.includes('인증');
        task.resultVisible = inList && metaRead;
        task.resultNote = `목록에 "${boothName}" + 상태/인증 표시 ${metaRead ? '있음' : '없음'}`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const booth = state.workspaces[eventId].booths.find((item) => item.name === boothName);
          task.serverState = booth ? `bootstrap status=${booth.status} 인증 ${booth.used}회` : null;
          if (!task.serverState) task.serverNote = '서버 부스 목록에 이름 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-4-booth.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-4-booth-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 5 (assign one staffer) is retired: staff assignment has no entry on 현장 관리 since the 2026-12-02 staff
    // freeze, so there is no operator goal to measure. The hidden-entry contract is asserted in web-live-mode-audit,
    // web-operations-recovery-audit, web-task-flow-audit and web-round-next-handoff-audit.

    // ---- Task 6: apply and get a ticket (attendee, no session) ----
    let attendeeTicket = '';
    {
      const task = createTask('signup', '참가 신청 후 티켓 발급', 'attendee', ATTENDEE_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newAttendeePage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/event/${encodeURIComponent(slug)}/register`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('form.registration-form').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => page.locator('#field-name').fill('사용성 신청 김'));
        await act(task, () => page.locator('#field-phone').fill('01055554444'));
        const consent = page.locator('#consent');
        if (await consent.count()) {
          await act(task, () => consent.check());
        } else {
          task.detail += ' [동의 체크박스 없음: consentText 미노출]';
        }
        const submit = page.getByRole('button', { name: '신청하기', exact: true });
        await probeKeyboard(page, task, submit, '신청하기 버튼');
        await act(task, () => submit.click());
        await page.waitForURL(/\/ticket\?ticket=/, { timeout: 20000 });
        attendeeTicket = new URL(page.url()).searchParams.get('ticket') || '';
        const qr = page.getByRole('img', { name: /QR/ }).first();
        await qr.waitFor({ state: 'visible', timeout: 15000 });
        task.resultVisible = attendeeTicket !== '' && await qr.isVisible().catch(() => false);
        task.resultNote = '티켓 화면 이동 + QR 표시';
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const person = state.workspaces[eventId].participants.find((item) => item.phone === '01055554444');
          task.serverState = person ? `bootstrap status=${person.status} ticket=${person.ticket ? '발급됨' : '없음'}` : null;
          if (!task.serverState) task.serverNote = '서버 참가자 목록에 연락처 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-6-signup.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-6-signup-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // Setup for task 8 only (not a counted user goal): the SELF booth visit
    // requires an APPROVED + checked-in participant. The signup above is
    // already APPROVED (approvalRequired=false); the check-in goes through
    // the real staff command path with the real desk assignment.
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

    // ---- Task 7: open the ticket screen (attendee) ----
    {
      const task = createTask('ticket', '티켓 화면 열기', 'attendee', ATTENDEE_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newAttendeePage();
      attachErrorListeners(page, task, baseUrl);
      try {
        if (!attendeeTicket) throw new Error('과제 6의 티켓이 없어 티켓을 열 수 없음');
        await page.goto(`${baseUrl}/event/${encodeURIComponent(slug)}/home?ticket=${encodeURIComponent(attendeeTicket)}`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('nav[aria-label="참가 메뉴"]').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        const menu = page.getByRole('button', { name: /모바일 티켓/ }).first();
        await probeKeyboard(page, task, menu, '모바일 티켓 메뉴');
        await act(task, () => menu.click());
        const qr = page.getByRole('img', { name: /QR/ }).first();
        await qr.waitFor({ state: 'visible', timeout: 15000 });
        task.resultVisible = await qr.isVisible().catch(() => false);
        task.resultNote = '참가자 홈→모바일 티켓→QR 표시';
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const person = state.workspaces[eventId].participants.find((item) => item.phone === '01055554444');
          task.serverState = person && person.status === 'APPROVED' ? `bootstrap status=${person.status}(QR 발급 조건)` : null;
          if (!task.serverState) task.serverNote = `서버 status=${person ? person.status : '없음'}`;
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-7-ticket.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-7-ticket-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 8: stamp a booth by typing the code (attendee) ----
    {
      const task = createTask('stamp', '부스 인증(코드 직접 입력)', 'attendee', ATTENDEE_STEP_CAP);
      const started = Date.now();
      const code = `ET:BOOTH:${eventId}:${seed.boothId}`;
      const { context, page } = await newAttendeePage();
      attachErrorListeners(page, task, baseUrl);
      try {
        if (!attendeeTicket) throw new Error('과제 6의 티켓이 없어 인증할 수 없음');
        await page.goto(`${baseUrl}/event/${encodeURIComponent(slug)}/home?ticket=${encodeURIComponent(attendeeTicket)}`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('nav[aria-label="참가 메뉴"]').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        // 2026-12-01: 게임·투표·부스 인증은 홈의 '참여하기' 허브 안으로 모였다(한 걸음이 늘어난다).
        await act(task, () => openPlayHub(page));
        await act(task, () => page.getByRole('button', { name: /스탬프 투어/ }).first().click());
        // 2026-12-16: 스탬프 투어 화면은 카메라 스캔이 기본이고, 코드 입력은 「QR을 읽을 수 없나요? 코드로 입력하기」 접힘 안에 있다(한 걸음 더).
        await act(task, () => page.locator('summary', { hasText: '코드로 입력하기' }).first().click());
        await page.locator('#booth-code').waitFor({ state: 'visible', timeout: 15000 });
        await act(task, () => page.locator('#booth-code').fill(code));
        const submit = page.getByRole('button', { name: '인증하기', exact: true });
        await probeKeyboard(page, task, submit, '인증하기 버튼');
        await act(task, () => submit.click());
        await page.getByText(/인증을 기록했습니다/).first().waitFor({ timeout: 15000 });
        const done = await page.getByText(/인증을 기록했습니다/).first().innerText().catch(() => '');
        task.resultVisible = done.length > 0;
        task.resultNote = `인증 결과 "${done.replace(/\s+/g, ' ').slice(0, 60)}"`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const visits = state.workspaces[eventId].visits || [];
          const hit = visits.find((visit) => String(visit.boothId) === seed.boothId);
          task.serverState = hit ? `bootstrap visits에 부스 인증 기록됨` : null;
          if (!task.serverState) task.serverNote = `서버 visits ${visits.length}건 중 해당 부스 없음`;
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-8-stamp.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-8-stamp-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 9: submit a rank vote (attendee) ----
    {
      const task = createTask('vote', '팀 투표 제출', 'attendee', ATTENDEE_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newAttendeePage();
      attachErrorListeners(page, task, baseUrl);
      try {
        if (!attendeeTicket) throw new Error('과제 6의 티켓이 없어 투표할 수 없음');
        await page.goto(`${baseUrl}/event/${encodeURIComponent(slug)}/home?ticket=${encodeURIComponent(attendeeTicket)}`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('nav[aria-label="참가 메뉴"]').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        // 2026-12-01: 게임·투표·부스 인증은 홈의 '참여하기' 허브 안으로 모였다(한 걸음이 늘어난다).
        await act(task, () => openPlayHub(page));
        await act(task, () => page.getByRole('button', { name: /^투표\/설문/ }).first().click());
        await page.locator('[aria-label="투표 대상 팀"]').waitFor({ state: 'visible', timeout: 15000 });
        await act(task, () => page.getByLabel(`${seed.teamName} 선택`, { exact: true }).click());
        const submit = page.getByRole('button', { name: '투표 제출', exact: true });
        await probeKeyboard(page, task, submit, '투표 제출 버튼');
        await act(task, () => submit.click());
        await page.getByText('투표가 접수되었습니다').first().waitFor({ timeout: 15000 });
        task.resultVisible = true;
        task.resultNote = '제출 결과 "투표가 접수되었습니다" 표시';
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const votes = state.workspaces[eventId].votes || [];
          task.serverState = votes.length ? `bootstrap votes ${votes.length}건` : null;
          if (!task.serverState) task.serverNote = '서버 votes 비어 있음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-9-vote.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-9-vote-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 10: register a client (owner; AGENCY-only affordance) ----
    {
      const task = createTask('client-add', '고객사 등록', 'owner', OPERATOR_STEP_CAP);
      const started = Date.now();
      const clientName = '사용성 고객사';
      const { context, page } = await newOwnerPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/clients`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('#client-list-heading').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => page.getByRole('button', { name: '고객사 추가', exact: true }).click());
        await page.locator('#client-name').waitFor({ state: 'visible', timeout: 10000 });
        await act(task, () => page.locator('#client-name').fill(clientName));
        await act(task, () => page.locator('#client-contact').fill('사용성 담당'));
        const submit = page.locator('button[type="submit"][form="client-form"]');
        await probeKeyboard(page, task, submit, '저장 버튼');
        await act(task, () => submit.click());
        await page.getByText('고객사를 등록했습니다').first().waitFor({ timeout: 15000 });
        const inList = await settledVisible(page.locator('ul[aria-label="고객사 목록"]').getByText(clientName, { exact: true }));
        task.resultVisible = inList;
        task.resultNote = `목록에 "${clientName}" 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, seed.ownerCookie);
          task.serverState = state.clients.find((item) => item.name === clientName) ? 'bootstrap 고객사에 등록됨' : null;
          if (!task.serverState) task.serverNote = '서버 고객사 목록에 이름 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-10-client.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-10-client-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 11: invite one member (owner; invite needs the organizer) ----
    {
      const task = createTask('invite', '구성원 1명 초대', 'owner', OPERATOR_STEP_CAP);
      const started = Date.now();
      const inviteName = '사용성 초대 김';
      const inviteEmail = 'usability-invite@example.test';
      const { context, page } = await newOwnerPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/team`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.getByRole('button', { name: '팀원 초대', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => page.getByRole('button', { name: '팀원 초대', exact: true }).click());
        await page.locator('#invite-name').waitFor({ state: 'visible', timeout: 10000 });
        await act(task, () => page.locator('#invite-name').fill(inviteName));
        await act(task, () => page.locator('#invite-email').fill(inviteEmail));
        await act(task, () => page.locator('#invite-role').selectOption('MANAGER'));
        const submit = page.locator('button[type="submit"][form="invite-form"]');
        await probeKeyboard(page, task, submit, '초대 링크 발급 버튼');
        await act(task, () => submit.click());
        await page.getByText(/님을 초대했습니다/).first().waitFor({ timeout: 15000 });
        const inPending = await settledVisible(page.locator('ul[aria-label="대기 중인 초대 목록"]').getByText(inviteName));
        const linkShown = await settledVisible(page.getByText('발급된 초대 링크'));
        task.resultVisible = inPending && linkShown;
        task.resultNote = `대기 목록에 "${inviteName}" + 한 번만 보이는 초대 링크 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, seed.ownerCookie);
          const invitation = (state.invitations || []).find((item) => item.email === inviteEmail);
          task.serverState = invitation && invitation.status === 'PENDING' ? 'bootstrap 초대가 PENDING으로 대기' : null;
          if (!task.serverState) task.serverNote = `서버 초대 없음(이메일 ${inviteEmail})`;
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-11-invite.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-11-invite-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 12: register a scheduled message (operator) ----
    {
      const task = createTask('message-scheduled', '메시지 예약 등록', 'operator', OPERATOR_STEP_CAP);
      // "실패·취소" is the message list's always-rendered filter tab label (count 0 here), not a failure; alerts, pageerrors,
      // bad HTTP and words like "못했습니다" still fail.
      task.failureIgnore = [/실패·취소/g];
      const started = Date.now();
      const title = `사용성 예약 ${datestamp()}`;
      // The product reads datetime-local as Korean time. Compute the wall
      // clock in KST explicitly: on a UTC runner the local getters above
      // would land 9h in the past and trip the "must be future" validation.
      const scheduled = new Date(Date.now() + (9 + 2) * 3600 * 1000).toISOString().slice(0, 16);
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/messages`, { waitUntil: 'networkidle', timeout: 30000 });
        await act(task, () => page.locator('#message-compose-open').click());
        await page.locator('#campaign-recipients-title').waitFor(); // Reopened 2026-11-24 (시안 A): see the 발송 요청 task
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        // Reopened 2026-11-26: 직접 고르기 is a modal dialog (#recipient-direct-open); the old inline summary id is gone.
        await act(task, () => openRecipientList(page));
        await act(task, () => page.locator('ul[aria-label="참가자 선택"] input[type="checkbox"]').first().check());
        await act(task, () => page.locator('#campaign-body').fill('{{이름}}님 사용성 감사 예약 안내입니다.'));
        await messageStep(page, 3);
        // Reopened 2026-11-24 (시안 A): the 시점 pill opens its panel, then 날짜·시각 지정 is chosen (one operator step here).
        await act(task, () => chooseScheduleDate(page));
        await act(task, () => page.locator('#campaign-scheduled').fill(scheduled));
        await probeKeyboard(page, task, page.locator('#campaign-submit'), '예약 전 확인 버튼');
        await act(task, () => page.locator('#campaign-submit').click());
        await page.locator('#campaign-final').waitFor({ state: 'visible', timeout: 10000 });
        await page.locator('#campaign-simulate').setChecked(false); // Reopened 2026-11-24: 미연동 기본값은 모의 발송
        await act(task, () => openMessageMore(page));
        await act(task, () => page.locator('#campaign-title').fill(title));
        await act(task, () => confirmMessageSend(page, '예약하기'));
        await page.getByText('예약했습니다. 정한').first().waitFor({ timeout: 15000 });
        const historyItem = page.locator('[data-history-row]').filter({ hasText: title }).first();
        const historyTitle = await settledVisible(historyItem);
        const titleExact = historyTitle ? await settledVisible(historyItem.getByText(title, { exact: true })) : false;
        const itemText = await historyItem.innerText().catch(() => '');
        const statusExact = historyTitle ? await settledVisible(historyItem.getByText('예약됨', { exact: true })) : false;
        task.resultVisible = historyTitle && titleExact && itemText.includes('예약') && statusExact;
        task.resultNote = `발송 기록에 "${title}" + 상태 "예약됨" 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const campaign = state.workspaces[eventId].messages.find((item) => item.title === title);
          task.serverState = campaign ? `bootstrap message status=${campaign.status}` : null;
          if (!task.serverState) task.serverNote = '서버 발송 기록에 제목 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        // Frame the verified history row for inspectable evidence. The
        // scroll is a real user cost and stays in the measured scrolls
        // (caps unchanged); it runs after the result check, never before.
        try {
          await historyItem.scrollIntoViewIfNeeded({ timeout: 5000 });
        } catch {
          // Keep the end-state viewport on framing failure.
        }
        await shot(page, 'task-12-scheduled.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-12-scheduled-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 13: save an attendee-page draft (operator) ----
    {
      const task = createTask('page-draft', '참가자 페이지 초안 저장', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      let before = 0;
      try {
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          before = Number(state.workspaces[eventId].pageExperience?.draftVersion) || 0;
        } catch {
          before = 0;
        }
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/page`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('#theme-save-draft').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        // The intro lives in the studio's 소개와 공개 범위 panel; opening it is one operator step.
        await act(task, () => openStudioPanel(page, 'exposure'));
        const current = await page.locator('#home-intro').inputValue().catch(() => '');
        await act(task, () => page.locator('#home-intro').fill(`${current} 사용성 문구`.trim()));
        const submit = page.getByRole('button', { name: '초안 저장', exact: true });
        await probeKeyboard(page, task, submit, '초안 저장 버튼');
        await act(task, () => submit.click());
        await page.getByText('초안을 저장했습니다').first().waitFor({ timeout: 15000 });
        // 2026-12-01: the 저장된 초안 card is gone. The saved state is read from the save region's live text
        // (저장된 초안 / 현재 초안 게시됨 / 저장되지 않은 변경) and the header chip (게시 전 N건 / 게시됨). The version bump
        // itself is still checked via bootstrap below.
        const liveText = ((await page.locator('#theme-save [aria-live]').first().textContent({ timeout: 5000 }).catch(() => '')) || '').trim();
        const chipText = ((await page.locator('[data-attendee-status-chip]').first().innerText({ timeout: 5000 }).catch(() => '')) || '').trim();
        const versionText = [liveText, chipText].filter(Boolean).join(' · ');
        task.resultVisible = /저장된 초안|게시됨|게시 전 \d+건/.test(versionText);
        task.resultNote = `저장 안내 + 게시 상태 표시 "${versionText.replace(/\s+/g, ' ').slice(0, 50)}"`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const after = Number(state.workspaces[eventId].pageExperience?.draftVersion) || 0;
          task.serverState = after > before ? `bootstrap 초안 버전 ${before}→${after}` : null;
          if (!task.serverState) task.serverNote = `서버 초안 버전 그대로(${after})`;
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-13-page-draft.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-13-page-draft-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 14: register one reward from the roster (operator) ----
    {
      const task = createTask('reward', '경품 1건 등록', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      const rewardName = '사용성 감사 경품';
      const targetName = '사용성 직접 김';
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('input[placeholder*="이름·소속·연락처"]').first().waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        // "지급 대기·실패" is this screen's always-rendered status-filter
        // option label, not a failure. Ignore exactly that static label;
        // alerts, pageerrors, bad HTTP and words like "못했습니다" still fail.
        task.failureIgnore = [/지급 대기·실패/];
        await act(task, () => page.locator('input[placeholder*="이름·소속·연락처"]').first().fill('사용성 직접'));
        // Wide viewports expose the reward action directly on approved rows;
        // narrower ones hide it behind the row-tools toggle. Follow what is
        // actually rendered instead of assuming one shape.
        if (await page.getByRole('button', { name: `${targetName} 참가자 상세` }).count()) {
          await act(task, () => page.getByRole('button', { name: `${targetName} 참가자 상세` }).click());
        }
        await act(task, () => page.getByRole('button', { name: '경품 등록', exact: true }).click());
        await page.locator('#reward-name').waitFor({ state: 'visible', timeout: 10000 });
        await act(task, () => page.locator('#reward-name').fill(rewardName));
        const submit = page.locator('button[type="submit"][form="reward-create-form"]');
        await probeKeyboard(page, task, submit, '등록 버튼');
        await act(task, () => submit.click());
        await page.getByText(/님의 경품을 등록했습니다/).first().waitFor({ timeout: 15000 });
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/rewards`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.getByRole('region', { name: '경품 지급 목록' }).waitFor({ state: 'visible', timeout: 15000 });
        const inList = await settledVisible(page.locator('ul[aria-label^="경품 목록"]').getByText(rewardName, { exact: true }));
        task.resultVisible = inList;
        task.resultNote = `경품 목록에 "${rewardName}" 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          task.serverState = state.workspaces[eventId].rewards.find((item) => item.name === rewardName)
            ? 'bootstrap 경품에 등록됨' : null;
          if (!task.serverState) task.serverNote = '서버 경품 목록에 이름 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-14-reward.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-14-reward-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 15: run a stage draw (operator) ----
    {
      const task = createTask('draw-run', '추첨 실행', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/draws`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.getByRole('button', { name: '화면 없이 1명 바로 뽑기', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        const runButton = page.getByRole('button', { name: '화면 없이 1명 바로 뽑기', exact: true });
        await probeKeyboard(page, task, runButton, '추첨 실행 버튼');
        await act(task, () => runButton.click());
        await page.getByRole('button', { name: '추첨 실행', exact: true }).waitFor({ state: 'visible', timeout: 10000 });
        await act(task, () => page.getByRole('button', { name: '추첨 실행', exact: true }).click());
        await page.getByText(/결과를 추첨했습니다/).first().waitFor({ timeout: 15000 });
        const notice = await page.getByText(/결과를 추첨했습니다/).first().innerText().catch(() => '');
        task.resultVisible = notice.length > 0;
        task.resultNote = `실행 결과 "${notice.replace(/\s+/g, ' ').slice(0, 60)}"`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const program = state.workspaces[eventId].drawPrograms.find((item) => item.name === seed.programName);
          const winners = program && Array.isArray(program.winners) ? program.winners.length : 0;
          task.serverState = winners > 0 ? `bootstrap 당첨 ${winners}명 기록됨` : null;
          if (!task.serverState) task.serverNote = '서버 럭키드로우 프로그램에 당첨 기록 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-15-draw.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-15-draw-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 16: save the rank-vote config (operator) ----
    {
      const task = createTask('vote-config', '투표 설정 저장', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        // v1.2: 팀 투표 is the second tab of the 투표/설문 row (/draws/vote); open it from the 투표/설문 screen's switch.
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/draws/vote`, { waitUntil: 'networkidle', timeout: 30000 });
        const voteStage = page.getByRole('button', { name: /^팀 투표/ }).first();
        if (await voteStage.count() && await voteStage.getAttribute('aria-pressed') === 'false') await act(task, () => voteStage.click());
        const voteSetup = page.locator('summary').filter({ hasText: /^투표 설정/ }).first();
        if (!await voteSetup.evaluate((el) => el.parentElement.open)) await act(task, () => voteSetup.click());
        await page.locator('#vote-pick-count').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => page.locator('#vote-pick-count').fill('1'));
        await act(task, () => page.getByRole('checkbox', { name: '참가자에게 집계 결과 공개' }).check());
        const submit = page.getByRole('button', { name: '투표 설정 저장', exact: true });
        await probeKeyboard(page, task, submit, '투표 설정 저장 버튼');
        await act(task, () => submit.click());
        await page.getByText('투표 설정을 저장했습니다').first().waitFor({ timeout: 15000 });
        task.resultVisible = true;
        task.resultNote = '설정 저장 안내 "투표 설정을 저장했습니다" 표시';
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const config = state.workspaces[eventId].voteConfig || {};
          task.serverState = config.resultsPublished === true && Number(config.pickCount) === 1
            ? 'bootstrap 집계 공개 켜짐·선택 수 1' : null;
          if (!task.serverState) task.serverNote = `서버 voteConfig=${JSON.stringify(config).slice(0, 80)}`;
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-16-vote-config.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-16-vote-config-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 17: upload a field photo (operator) ----
    {
      const task = createTask('photo', '현장 사진 업로드', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      const photoName = 'usability-photo.png';
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/photos`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('#evidence-photo-sections').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => page.getByRole('button', { name: '사진 선택', exact: true }).first().click());
        await act(task, () => page.locator('#evidence-photo-files').setInputFiles({
          name: photoName, mimeType: 'image/png', buffer: Buffer.from(TINY_PNG_BASE64, 'base64'),
        }));
        const uploadButton = page.getByRole('button', { name: '1장 올리기', exact: true });
        await uploadButton.waitFor({ state: 'visible', timeout: 10000 });
        await probeKeyboard(page, task, uploadButton, '사진 올리기 버튼');
        await act(task, () => uploadButton.click());
        // The recorded-state label ("보관함에 등록됨") is a job-row state
        // that this screen does not render as text; the real on-screen
        // success is the save notice plus the file row. Assert those (the
        // row may carry extra metadata, so match by substring, not exact).
        await page.getByText(/사진을 등록했습니다/).first().waitFor({ timeout: 30000 });
        const fileVisible = await settledVisibleText(page, photoName, 15000);
        task.resultVisible = fileVisible;
        task.resultNote = `저장 안내 + 구간에 "${photoName}" 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const photos = state.workspaces[eventId].evidencePhotos || [];
          task.serverState = photos.some((item) => String(item?.image?.name || '').includes(photoName))
            ? `bootstrap 증빙 사진 ${photos.length}장 중 파일 확인` : null;
          if (!task.serverState) task.serverNote = `서버 evidencePhotos ${photos.length}장 중 파일 없음`;
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-17-photo.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-17-photo-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 18: reach the import review step (operator; review only) ----
    {
      const task = createTask('import', '명단 가져오기', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      // The goal ends at the review step by definition: no server write is
      // expected, so the pass criterion exempts serverState (recorded here).
      task.serverExempt = true;
      task.serverNote = '검토 단계가 목표라 서버 반영 없음이 정상(반영 미수행)';
      // "오류 N행" and the "오류 행은…" help sentence are the review
      // screen's static success-state copy; without this the generic
      // failure-word scan would false-positive on them. Documented,
      // narrow, no loosening: alerts, pageerrors and bad HTTP still fail.
      task.failureIgnore = [/오류 \d+행/g, /오류 행은 제외되며 원본 파일에서 수정 후 다시 가져올 수 있습니다\./];
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants/import`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('input[type="file"]').first().waitFor({ state: 'attached', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => page.locator('input[type="file"]').first().setInputFiles({
          name: 'usability-roster.csv', mimeType: 'text/csv', buffer: Buffer.from(IMPORT_CSV, 'utf8'),
        }));
        await page.locator('[class*="heroNumber"]').getByText('2', { exact: true }).waitFor({ timeout: 15000 });
        const countText = await page.locator('[class*="heroNumber"]').first().innerText().catch(() => '');
        const firstName = await settledVisible(page.locator('ul[aria-label="적용될 값 미리보기"]').getByText('사용성 명단 가', { exact: true }));
        task.resultVisible = countText.includes('2') && firstName;
        task.resultNote = `검토 단계 "${countText.replace(/\s+/g, ' ').slice(0, 50)}" + 미리보기에 이름 표시`;
        await probeKeyboard(page, task, page.getByRole('button', { name: /^2명 등록$/ }), '2명 등록 버튼');
        await shot(page, 'task-18-import.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-18-import-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 19: create a report (operator) ----
    {
      const task = createTask('report', '보고서 생성', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      const reportTitle = '사용성 결과 보고서';
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/reports`, { waitUntil: 'networkidle', timeout: 30000 });
        // 2026-12-23: 「보고서 만들기」 단추가 가운데 팝업을 연다.
        const openCreate = page.getByRole('button', { name: '보고서 만들기', exact: true }).first();
        await openCreate.waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => openCreate.click());
        await page.locator('#report-title').waitFor({ state: 'visible', timeout: 10000 });
        await act(task, () => page.locator('#report-title').fill(reportTitle));
        const submit = page.getByRole('dialog', { name: '보고서 만들기', exact: true }).getByRole('button', { name: '보고서 만들기', exact: true });
        await probeKeyboard(page, task, submit, '보고서 만들기 버튼');
        await act(task, () => submit.click());
        await page.getByText('보고서 초안을 만들었습니다').first().waitFor({ timeout: 15000 });
        // 새 보고서가 「보고서 이력」의 탭으로 보이는지 확인한다. 이력은 펼친 채로 시작하므로(2026-12-25) 접어 둔 때에만 연다(확인 동작이며 과제 단계에는 세지 않는다).
        const historyTab = page.getByRole('tablist', { name: '보고서 선택' }).getByRole('tab', { name: new RegExp(reportTitle) });
        const history = page.locator('details').filter({ has: page.locator(':scope > summary', { hasText: /^보고서 이력/ }) }).first();
        if (!await history.evaluate((element) => element.open).catch(() => true)) await history.locator(':scope > summary').click().catch(() => {});
        const inList = await settledVisible(historyTab);
        const bodyText = await page.evaluate(() => document.body.innerText).catch(() => '');
        task.resultVisible = inList && bodyText.includes('작성 중');
        task.resultNote = `목록에 "${reportTitle}" + 상태 "작성 중" 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const report = state.workspaces[eventId].reports.find((item) => item.title === reportTitle);
          task.serverState = report ? `bootstrap 보고서 status=${report.status}` : null;
          if (!task.serverState) task.serverNote = '서버 보고서 목록에 제목 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-19-report.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-19-report-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 20: set the display-board output (operator) ----
    {
      const task = createTask('display', '전광판 출력', 'operator', OPERATOR_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newOperatorPage();
      attachErrorListeners(page, task, baseUrl);
      try {
        // Reopened 2026-11-20: the venue-display output is set from 현장 모드, not 출입 관리.
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/live`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('#live-display-pick').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        await act(task, () => page.locator('#live-display-pick').selectOption(`notice|${seed.noticeId}`));
        const submit = page.getByRole('button', { name: '출력 적용', exact: true });
        await probeKeyboard(page, task, submit, '출력 적용 버튼');
        await act(task, () => submit.click());
        await page.getByText('행사장 화면 출력을 바꿨습니다').first().waitFor({ timeout: 15000 });
        const bodyText = await page.evaluate(() => document.body.innerText).catch(() => '');
        task.resultVisible = bodyText.includes(seed.noticeTitle);
        task.resultNote = `적용 안내 + 현재 출력에 "${seed.noticeTitle}" 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const display = state.workspaces[eventId].display || {};
          task.serverState = display.type === 'notice' && String(display.noticeId) === seed.noticeId
            ? 'bootstrap 전광판이 공지 출력으로 저장됨' : null;
          if (!task.serverState) task.serverNote = `서버 display=${JSON.stringify(display).slice(0, 80)}`;
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-20-display.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-20-display-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 21: read a notice (attendee) ----
    {
      const task = createTask('notice-read', '공지 읽기', 'attendee', ATTENDEE_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newAttendeePage();
      attachErrorListeners(page, task, baseUrl);
      try {
        if (!attendeeTicket) throw new Error('과제 6의 티켓이 없어 공지를 열 수 없음');
        await page.goto(`${baseUrl}/event/${encodeURIComponent(slug)}/home?ticket=${encodeURIComponent(attendeeTicket)}`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('nav[aria-label="참가 메뉴"]').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        const noticeMenu = page.getByRole('button', { name: /공지사항/ }).first();
        // Probe before the tab switch: opening the tab unmounts the home
        // menu, so the menu entry itself is the measurable primary action.
        await probeKeyboard(page, task, noticeMenu, '공지사항 메뉴');
        await act(task, () => noticeMenu.click());
        const titleVisible = await settledVisible(page.getByText(seed.noticeTitle, { exact: true }));
        const bodyVisible = await settledVisible(page.getByText('사용성 감사 안내 본문입니다.', { exact: true }));
        task.resultVisible = titleVisible && bodyVisible;
        task.resultNote = `공지 목록에 제목 + 본문 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const notice = (state.workspaces[eventId].notices || []).find((item) => item.title === seed.noticeTitle);
          task.serverState = notice && notice.published === true ? 'bootstrap 공지 게시됨(목록·본문 노출 조건)' : null;
          if (!task.serverState) task.serverNote = '서버에 게시된 공지 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-21-notice.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-21-notice-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 22: take a lucky number (attendee) ----
    {
      const task = createTask('lucky', '럭키드로우 번호 받기', 'attendee', ATTENDEE_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newAttendeePage();
      attachErrorListeners(page, task, baseUrl);
      try {
        if (!attendeeTicket) throw new Error('과제 6의 티켓이 없어 번호를 받을 수 없음');
        await page.goto(`${baseUrl}/event/${encodeURIComponent(slug)}/home?ticket=${encodeURIComponent(attendeeTicket)}`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('nav[aria-label="참가 메뉴"]').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        // 2026-12-01: 게임·투표·부스 인증은 홈의 '참여하기' 허브 안으로 모였다(한 걸음이 늘어난다).
        await act(task, () => openPlayHub(page));
        await act(task, () => page.getByRole('button', { name: /^럭키드로우/ }).first().click());
        const issue = page.getByRole('button', { name: '럭키번호 발급', exact: true });
        const issuedNumber = page.getByText(/[0-9]+번/).first();
        // 2026-12-16: 서버가 승인 때 럭키번호를 먼저 발급해 두므로(autoIssueLuckyNumber) 참가자는 보통 버튼 없이 번호를 바로 본다.
        // 아직 발급 전인 참가자를 위한 「럭키번호 발급」은 그대로 남아 있어, 보이면 예전처럼 누른다.
        await issue.or(issuedNumber).first().waitFor({ state: 'visible', timeout: 15000 });
        if (await issue.isVisible()) {
          await probeKeyboard(page, task, issue, '럭키번호 발급 버튼');
          await act(task, () => issue.click());
        } else {
          task.detail += ' [번호가 이미 발급되어 있어 발급 버튼 없이 바로 보임]';
          await probeKeyboard(page, task, page.getByRole('button', { name: /돌아가기$/ }).or(page.getByRole('link', { name: /돌아가기$/ })).first(), '번호 화면의 돌아가기 컨트롤');
        }
        // Wait for the issued number itself (digits + 번): the menu label
        // already contains "번호", so a bare /번/ would match before issuing.
        await page.getByText(/[0-9]+번/).first().waitFor({ timeout: 15000 });
        const numberText = await page.getByText(/[0-9]+번/).first().innerText().catch(() => '');
        task.resultVisible = /[0-9]+번/.test(numberText);
        task.resultNote = `발급된 번호 "${numberText.replace(/\s+/g, ' ').slice(0, 20)}" 표시`;
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const person = state.workspaces[eventId].participants.find((item) => item.phone === '01055554444');
          const hit = (state.workspaces[eventId].luckyNumbers || []).find((item) => person && item.participantId === person.id);
          task.serverState = hit ? `bootstrap 럭키번호 ${hit.number}번 기록됨` : null;
          if (!task.serverState) task.serverNote = '서버 luckyNumbers에 기록 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-22-lucky.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-22-lucky-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }

    // ---- Task 23: spin the roulette (attendee) ----
    {
      const task = createTask('roulette', '룰렛 돌리기', 'attendee', ATTENDEE_STEP_CAP);
      const started = Date.now();
      const { context, page } = await newAttendeePage();
      attachErrorListeners(page, task, baseUrl);
      try {
        if (!attendeeTicket) throw new Error('과제 6의 티켓이 없어 룰렛을 돌릴 수 없음');
        await page.goto(`${baseUrl}/event/${encodeURIComponent(slug)}/home?ticket=${encodeURIComponent(attendeeTicket)}`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.locator('nav[aria-label="참가 메뉴"]').waitFor({ state: 'visible', timeout: 15000 });
        await verifySkipLink(page, task);
        await installScrollCounter(page);
        // 2026-12-01: 게임·투표·부스 인증은 홈의 '참여하기' 허브 안으로 모였다(한 걸음이 늘어난다).
        await act(task, () => openPlayHub(page));
        await act(task, () => page.getByRole('button', { name: /룰렛 이벤트/ }).first().click());
        const start = page.getByRole('button', { name: 'START · 서버 추첨 시작', exact: true });
        await start.waitFor({ state: 'visible', timeout: 15000 });
        await probeKeyboard(page, task, start, 'START 버튼');
        await act(task, () => start.click());
        await page.getByText('내 당첨 경품').first().waitFor({ timeout: 25000 });
        const prizeVisible = await settledVisible(page.getByText('사용성 룰렛 경품', { exact: true }));
        task.resultVisible = prizeVisible;
        task.resultNote = '당첨 결과 "내 당첨 경품" + 경품명 표시';
        try {
          const state = await readBootstrap(helpers, baseUrl, fixture.manager.cookie);
          const person = state.workspaces[eventId].participants.find((item) => item.phone === '01055554444');
          const hit = (state.workspaces[eventId].rouletteResults || []).find((item) => person && item.participantId === person.id);
          task.serverState = hit ? `bootstrap 룰렛 결과 "${hit.label}" 기록됨` : null;
          if (!task.serverState) task.serverNote = '서버 rouletteResults에 기록 없음';
        } catch (error) {
          task.serverNote = `bootstrap 확인 불가: ${error.message.split('\n')[0]}`;
        }
        await shot(page, 'task-23-roulette.png');
      } catch (error) {
        task.blocked = true;
        task.detail += ` 막힘: ${blockedReason(error)}`;
        await shot(page, 'task-23-roulette-blocked.png');
      } finally {
        await finishTask(task, page, started);
        await context.close().catch(() => {});
      }
    }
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
