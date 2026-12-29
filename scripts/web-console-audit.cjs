'use strict';
const { openPlayHub } = require('./attendee-play-hub.cjs');
const {
  atStep, pressStep, closeStep, pickMenu, confirmAction, openMenuPage, menuTab, menuPath, pageTitle, menuGroups,
  openSettingsBasics, openPart, openStudioPanel, studioReview, startReportCreate, startStageTransition, reportBar, noticeRow,
} = require('./ui-journey-helpers.cjs');

// Permanent real-browser outcome audit of the console: every menu page (and the
// pages entered from it) renders inside the shared ConsolePage frame with one
// registry H1 and one event bar, and the representative journeys behave against
// the real isolated API.
//
// Execution: serial, by main (`npm run web:console:audit`).
// Environment: startAuditFixture boots an owned Next production server bound
// to the real isolated API harness (same shape as the a11y/mobile/web
// audits). No preview, production, or user data is touched: all writes land
// in the harness's random PostgreSQL schema, dropped on fixture.close().
//
// Messaging posture is forced before any helper loads: provider keys are
// deleted, EVENTOUCH_SMS_MOCK=1 is set, and every campaign uses
// simulate=true, so nothing can actually send.
//
// Evidence: full-page captures under
// /tmp/eventouch-private-<uid>/eventouch-captures/console-unification-<run>/ (never in the repo; fresh per run).
// Print is covered by DOM/print-emulation simulation, never a physical
// printer.
//
// Batched checks: independent phases collect errors and every failure fails
// the run; a phase never stops at the first bad selector.

for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) {
  delete process.env[key];
}
process.env.EVENTOUCH_SMS_MOCK = '1';

const crypto = require('node:crypto');
const fs = require('node:fs');
const { prepareCaptureDir, ensureCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const axeSource = require('axe-core').source;
const { launchBrowser, loadPlaywright, launchOptions } = require('./audit-browser.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { auditLongListBoundaries } = require('./web-console-boundaries.cjs');
const { openPerson, rosterMenu, rosterFilterPillName, chooseRosterFilter, openRosterFilters, closeRosterFilters, rosterFilterRadio } = require('./roster-filter-helpers.cjs');

const BLOCKING = new Set(['serious', 'critical']);
const CAPTURE_DIR = process.env.EVENTOUCH_CAPTURE_ROOT
  ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'console')
  : defaultCaptureDir(`console-unification-${runStamp()}`);
const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
];
// 고치는 동안 몇 단계만 돌려 볼 때 쓴다(CONSOLE_AUDIT_ONLY='phone/|guard/'). 일부만 돌면 통과로 끝나지 않는다. CI는 쓰지 않는다.
const ONLY = process.env.CONSOLE_AUDIT_ONLY ? new RegExp(process.env.CONSOLE_AUDIT_ONLY, 'u') : null;

// Titles come from the menu module; the menu test pins the proposal's words. A page reached from another page (명단 가져오기, 화면 꾸미기 …)
// shows its own title. marker = something only the loaded page draws: the frame alone also renders for loading and error states.
const EVENT = '/console/events/:id';
const menuPage = (key, suffix, css, title = pageTitle(key)) => ({ key, path: `${EVENT}${suffix}`, title, scope: 'event', marker: { css } });
const SCREENS = [
  { key: 'events', path: '/console', title: pageTitle('events'), scope: 'organization', marker: { css: '#console-event-directory' } },
  { key: 'clients', path: '/console/clients', title: pageTitle('clients'), scope: 'organization', marker: { css: '#client-list-heading' } },
  { key: 'team', path: '/console/team', title: pageTitle('team'), scope: 'organization', marker: { css: '#team-members' } },
  // 왼쪽 메뉴의 화면
  menuPage('overview', '', '[data-event-home]'),
  menuPage('form', '/form', '[data-form-home]'),
  menuPage('participants', '/participants', '#roster-search'),
  menuPage('participantOnsite', '/participants/register', '#participant-add-form'),
  menuPage('messageCompose', '/messages/compose', '[data-mode="compose"]'),
  menuPage('messages', '/messages', '[data-sent-history]'),
  menuPage('messageTemplates', '/messages/templates', '[data-templates]'),
  menuPage('operations', '/operations', 'main p:text-is("입장 받는 중")'), // 진행 중인 행사라 접수 화면이 바로 열린다
  menuPage('liveBoard', '/live-board', '[data-live-board] [data-board-card]'),
  menuPage('programsPhoto', '/programs/photo', '[data-posts="photo"]'),
  menuPage('rewards', '/rewards', '[data-rewards] [data-reward]'),
  menuPage('booths', '/booths', '[data-booth-table]'),
  menuPage('boothsMap', '/booths/map', '[data-map-do="picture"]'),
  menuPage('boothsGoal', '/booths/goal', 'form[data-goal-form]'),
  menuPage('reports', '/reports', '[data-report-bar]'),
  menuPage('photos', '/photos', '[data-section]'),
  menuPage('analysis', '/analysis', '#stat-chart-title'),
  menuPage('settings', '/settings', '[data-row="basics"]'),
  // 메뉴의 화면에서 이어지는 화면
  menuPage('import', '/participants/import', '#participant-import-file-heading', pageTitle('participantImport')),
  menuPage('gates', '/operations?setup=1', '[data-gate-home]', '출입구 설정'),
  menuPage('content', '/content', '[data-notice-write]'),
  menuPage('attendeePage', '/page', '#theme-save-draft'),
  // 저장해 둔 주소로만 열리는 옛 화면
  menuPage('live', '/live', '[data-live-room]'),
  menuPage('programs', '/programs', '[data-create-event]'),
  menuPage('draws', '/draws', 'section[aria-label="무대"]'),
];
const screenOf = (key) => {
  const found = SCREENS.find((screen) => screen.key === key);
  if (!found) throw new Error(`unknown screen ${key}`);
  return found;
};

const ERROR_TEXT = ['Application error', 'Something went wrong', 'Minified React'];

function commandId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function sessionValue(cookie) {
  return decodeURIComponent(String(cookie).slice('etko_session='.length));
}

async function apiCommand(helpers, baseUrl, cookie, eventId, command, payload, assignmentId) {
  const response = await helpers.requestJson(baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST',
    cookie,
    body: { commandId: commandId('console-audit'), command, payload, ...(assignmentId ? { assignmentId } : {}) },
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

// Seeds every approved non-payment feature with representative data through
// real commands only. Throws on the first failure: a half-seeded audit
// would assert against the wrong content.
async function extendFixtureSeed(fixture) {
  const { harness, helpers, manager, staff, eventId } = fixture;
  const baseUrl = harness.baseUrl;
  const managerCookie = manager.cookie;
  const staffCookie = staff.cookie;
  const ownerId = `audit-owner-${fixture.suffix}`;
  const ownerCookie = await helpers.sessionCookie(harness, ownerId);
  const run = (cookie, command, payload, assignmentId) => apiCommand(helpers, baseUrl, cookie, eventId, command, payload, assignmentId);
  await run(managerCookie, 'event.features', {
    features: ['poll', 'quiz', 'qa', 'draw', 'survey', 'stamp', 'photo', 'board', 'screen', 'venue', 'reward'],
  });

  const people = [];
  const rows = [
    ['통합 확정 입장', '01010100001', '감사 업체 1'],
    ['통합 확정 퇴장', '01010100002', '감사 업체 1'],
    ['통합 확정 미입장', '01010100003', '감사 업체 2'],
    ['통합 대기 하나', '01010100004', '감사 업체 2'],
    ['통합 대기 둘', '01010100005', '감사 업체 3'],
    ['통합 취소 건', '01010100006', '감사 업체 3'],
  ].map(([name, phone, company]) => ({ name, phone, company }));
  const imported = await run(managerCookie, 'participant.import', { rows });
  const importedPeople = imported.participants || [];
  if (importedPeople.length !== rows.length) {
    throw new Error(`seed participant.import: expected ${rows.length} people, got ${importedPeople.length}`);
  }
  const byName = Object.fromEntries(importedPeople.map((person) => [person.name, person]));
  const approve = async (name) => {
    await run(managerCookie, 'participant.status', { id: byName[name].id, status: 'APPROVED' });
  };
  await approve('통합 확정 입장');
  await approve('통합 확정 퇴장');
  await approve('통합 확정 미입장');
  for (const name of ['통합 대기 하나', '통합 대기 둘']) {
    await run(managerCookie, 'participant.status', { id: byName[name].id, status: 'PENDING' });
  }
  await run(managerCookie, 'participant.status', { id: byName['통합 취소 건'].id, status: 'CANCELLED' });
  // PENDING pair stays pending; the base fixture's 8 approved rows stay
  // never-entered so the deep-link subset stays deterministic.
  for (const name of ['통합 확정 입장', '통합 확정 퇴장']) people.push(byName[name]);

  // Real desk scans through the assigned staffer: one stays inside, one
  // leaves, so everIn/inside subsets are genuinely populated.
  const tickets = {};
  {
    const state = await readBootstrap(helpers, baseUrl, managerCookie);
    for (const person of state.workspaces[eventId].participants) tickets[person.name] = person.ticket;
  }
  const scan = async (ticket) => {
    await run(staffCookie, 'check.scan', { deskId: fixture.deskId, ticket }, `audit-assign-${fixture.suffix}`);
  };
  await scan(tickets['통합 확정 입장']);
  await scan(tickets['통합 확정 퇴장']);
  // The fixture desk only takes IN passes, so a dedicated OUT desk covers
  // the left subset through the same assigned staffer.
  const outDesk = (await run(managerCookie, 'desk.save', {
    name: '통합 감사 퇴장 데스크', action: 'OUT', mode: 'desk', open: true,
  })).desk;
  await helpers.insertAssignment(harness.database, {
    id: `console-audit-assign-${fixture.suffix}`, accountId: staff.id, eventId, type: 'DESK', targetId: outDesk.id,
  });
  await run(staffCookie, 'check.scan', { deskId: outDesk.id, ticket: tickets['통합 확정 퇴장'] }, `console-audit-assign-${fixture.suffix}`);

  await run(managerCookie, 'notice.save', { title: '통합 감사 둘째 안내', body: '둘째 날 일정이 추가됐습니다.' });
  const survey = await run(managerCookie, 'module.save', {
    type: 'survey', title: '통합 감사 만족도', questions: '전반 만족\n장소 만족',
  });
  await run(managerCookie, 'module.status', { id: survey.module.id, status: 'OPEN' });
  const qa = await run(managerCookie, 'module.save', { type: 'qa', title: '통합 감사 질문' });
  await run(managerCookie, 'module.status', { id: qa.module.id, status: 'OPEN' });
  const askerTicket = tickets['통합 확정 미입장'];
  await helpers.requestJson(baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST',
    bearer: askerTicket,
    body: { commandId: commandId('console-audit'), command: 'question.submit', payload: { moduleId: qa.module.id, text: '중식은 제공되나요?' } },
  }).then((response) => {
    if (response.status !== 201) throw new Error(`seed question.submit: ${response.status} ${JSON.stringify(response.json)}`);
  });
  {
    const state = await readBootstrap(helpers, baseUrl, managerCookie);
    const question = state.workspaces[eventId].questions.find((item) => item.text === '중식은 제공되나요?');
    if (!question) throw new Error('seed question.submit: question missing from workspace');
    await run(managerCookie, 'question.manage', {
      id: question.id, answer: '네, 12시부터 제공됩니다.', approved: true,
    });
  }

  await run(managerCookie, 'template.save', {
    name: '통합 감사 안내', channel: 'SMS', body: '{{이름}}님 {{행사명}} 안내입니다.',
  });
  const campaign = await run(managerCookie, 'message.create', {
    ids: [byName['통합 확정 미입장'].id], title: '통합 감사 발송', channel: 'SMS',
    body: '{{이름}}님 {{행사명}} 안내입니다.', simulate: true,
  });
  if (campaign.message.status !== 'SIMULATED') throw new Error('seed message.create: expected SIMULATED');

  await run(managerCookie, 'reward.create', {
    participantId: byName['통합 확정 미입장'].id, method: 'ONSITE', name: '통합 감사 기념품',
  });

  const report = await run(managerCookie, 'report.create', {
    title: '통합 감사 결과', subtitle: '동결 검증용', summary: '스냅샷 동결 검증',
    sections: ['overview', 'attendance'], color: '#123456',
  });
  await run(managerCookie, 'report.publish', { id: report.report.id });

  const client = await helpers.requestJson(baseUrl, '/api/clients', {
    method: 'POST',
    cookie: ownerCookie,
    body: { name: '통합 감사 고객사', contact: '김담당', email: 'client@example.test', commandId: commandId('console-audit') },
  });
  if (client.status !== 201 && client.status !== 200) {
    throw new Error(`seed client.save: ${client.status} ${JSON.stringify(client.json)}`);
  }
  const invitation = await helpers.requestJson(baseUrl, '/api/auth/invitations', {
    method: 'POST',
    cookie: ownerCookie,
    body: { commandId: commandId('console-audit'), name: '통합 감사 매니저', email: `invite-${fixture.suffix}@example.test`, role: 'MANAGER', eventId },
  });
  if (invitation.status !== 201 && invitation.status !== 200) {
    throw new Error(`seed invitation.create: ${invitation.status} ${JSON.stringify(invitation.json)}`);
  }

  // Read-only events: direct payload seeding (no transitions to fake).
  // participant.* mutations stop at ENDED; domain writes stop at ARCHIVED.
  const readonlyPerson = (tag) => ({
    id: `console-audit-ro-${tag}-${fixture.suffix}`,
    name: `읽기전용 ${tag}`, phone: '01010100999', email: '', company: '감사 업체 9',
    group: '일반', status: 'APPROVED', registrationType: 'PRE', inside: false, everIn: true,
    revoked: false, ticket: `ET:${eventId}:T-readonly-${tag}`, ticketExpiresAt: '',
    paymentStatus: 'FREE', answers: {}, consent: null, createdAt: new Date().toISOString(),
  });
  for (const [tag, stage] of [['ended', 'ENDED'], ['archived', 'ARCHIVED']]) {
    const id = `console-audit-${tag}-${fixture.suffix}`;
    const workspace = helpers.emptyWorkspace();
    workspace.participants = [readonlyPerson(tag)];
    await helpers.insertEvent(harness.database, {
      orgId: helpers.LEGACY_ORG,
      id,
      slug: id,
      payload: {
        id, slug: id, name: tag === 'ended' ? '읽기전용 종료 행사' : '읽기전용 보관 행사',
        date: '2027-01-16', start: '09:00', end: '17:00', capacity: 200, stage,
        features: ['draw', 'poll', 'reward', 'screen', 'venue'],
      },
      workspace,
    });
  }

  // A multi-day event with PUBLISHED schedule items in the current month, so the calendar checks always find chips:
  // stored day = the 10th, published items on the 10th, 11th and 12th (the 11th and 12th are schedule-only days).
  // A draft-only item far away must never widen the range.
  const now = new Date();
  const calendarMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const calendarEventId = `console-audit-calendar-${fixture.suffix}`;
  const calendarWorkspace = helpers.emptyWorkspace();
  calendarWorkspace.program = [
    { id: 'cal-1', published: true, date: `${calendarMonth}-10`, start: '10:00', end: '11:00', title: '첫날 세션', place: '대강당' },
    { id: 'cal-2', published: true, date: `${calendarMonth}-12`, start: '10:00', end: '11:00', title: '마지막 날 세션', place: '대강당' },
    { id: 'cal-3', published: false, date: `${calendarMonth}-25`, start: '10:00', end: '11:00', title: '게시 전 세션', place: '대강당' },
  ];
  await helpers.insertEvent(harness.database, {
    orgId: helpers.LEGACY_ORG,
    id: calendarEventId,
    slug: calendarEventId,
    payload: {
      id: calendarEventId, slug: calendarEventId, name: '통합 감사 달력 행사',
      date: `${calendarMonth}-10`, start: '09:00', end: '18:00', capacity: 100, stage: 'READY', features: [],
    },
    workspace: calendarWorkspace,
  });

  // Unassigned staffer: session only, no membership or desk, for the
  // direct-access visibility check (no permission is invented for them).
  const outsiderId = `console-audit-outsider-${fixture.suffix}`;
  await helpers.insertAccount(harness.database, {
    orgId: helpers.LEGACY_ORG,
    id: outsiderId, role: 'STAFF', name: '통합 감사 외부 스태프', email: `${outsiderId}@example.test`,
  });
  const outsiderCookie = await helpers.sessionCookie(harness, outsiderId);

  // One open booth with a single allowed visit per participant, switched to
  // SELF before any visit exists (the mode freezes after the first one). The
  // attendee booth-stamp phase stamps with a checked-in participant.
  const booth = (await run(managerCookie, 'booth.save', {
    name: '통합 감사 부스', zone: 'A구역', status: 'OPEN', capacity: 0, limit: 1,
  })).booth;
  await run(managerCookie, 'booth.mode', { mode: 'SELF', acknowledge: true });
  // The staffer covers both tasks so the SELF booth QR can be rendered from
  // the real staff screen for the participant camera-scan phase.
  await helpers.insertAssignment(harness.database, {
    id: `console-audit-booth-assign-${fixture.suffix}`.toLowerCase(),
    accountId: staff.id, eventId, type: 'BOOTH', targetId: booth.id,
  });
  // A draw program on a published draw module: the runs list needs a real
  // program, and an unpublished one shows the run prerequisites honestly.
  const drawModule = (await run(managerCookie, 'module.save', { type: 'draw', title: '통합 감사 추첨 무대' })).module;
  await run(managerCookie, 'module.status', { id: drawModule.id, status: 'OPEN' });
  const drawProgram = (await run(managerCookie, 'draw.program.save', {
    name: '통합 감사 럭키드로우 프로그램',
    quota: 2,
    moduleId: drawModule.id,
    eligibility: 'PERSON',
    eligibleGroups: [],
    eligibleCompanies: [],
    overlap: 'EVENT',
    prizeTiers: null,
    status: 'OPEN',
    published: false,
  })).program;
  if (!drawProgram?.id) throw new Error('seed draw.program.save: program missing');

  return {
    ownerCookie,
    outsiderCookie,
    boothId: String(booth.id),
    calendarEventName: '통합 감사 달력 행사',
    endedEventId: `console-audit-ended-${fixture.suffix}`,
    archivedEventId: `console-audit-archived-${fixture.suffix}`,
  };
}

function screenPath(screen, eventId) {
  return screen.path.replace(':id', encodeURIComponent(eventId));
}

async function waitForMarker(page, marker, timeout = 15000) {
  await page.locator(marker.css).first().waitFor({ state: 'visible', timeout });
}

// The shared frame contract: exactly one H1 with the registry title, one event bar that names the event
// (none on organization pages), the name never repeated under it (owner 2026-12-28), and one real loaded
// marker: ConsolePage renders the same shell for error states, so the H1 alone cannot prove the screen loaded.
async function assertConsoleScreen(page, screen, eventId, eventName) {
  if (screen.key === 'events') {
    // AF1 (owner 2026-12-14): the first console landing of a tab opens the sole 진행 중 event's home instead of the list. The
    // redirect happens before the directory is drawn, so wait for whichever comes first, then take the operator's way to the
    // list: the 「전체 행사」 row (rail on wide screens, global menu on phones). Later visits in the same tab show the list as is.
    await page.waitForFunction(() => location.pathname !== '/console' || document.querySelector('#console-event-directory'), null, { timeout: 15000 });
    if (new URL(page.url()).pathname === `/console/events/${eventId}`) {
      if (await page.locator('.desktop-side-nav').isVisible()) {
        await page.locator('.desktop-side-nav a[href="/console"]').first().click();
      } else {
        await page.locator('.console-global-trigger').click();
        await page.locator('#console-global-menu').waitFor({ state: 'visible', timeout: 10000 });
        await page.locator('#console-global-menu a[href="/console"]').first().click();
      }
      await page.waitForURL((target) => target.pathname === '/console', { timeout: 15000 });
    }
  }
  const url = page.url();
  const pathname = new URL(url).pathname;
  // The gate settings are the ?setup=1 view of 입장·퇴장, so a registry path may carry a query. The route must
  // match; the screen's loaded marker below proves which view opened.
  if (pathname !== new URL(screenPath(screen, eventId), url).pathname) {
    throw new Error(`${screen.key}: landed on ${pathname} (login redirect or reroute)`);
  }
  // Client-side navigation lands before the page's bootstrap data arrives, so
  // wait for the loaded marker first; the structural checks below then run
  // against the real screen instead of its loading state.
  await waitForMarker(page, screen.marker);
  const h1Count = await page.locator('main h1').count();
  if (h1Count !== 1) throw new Error(`${screen.key}: expected a single H1, found ${h1Count}`);
  const h1Text = (await page.locator('main h1').first().innerText()).trim();
  if (h1Text !== screen.title) {
    throw new Error(`${screen.key}: H1 is ${JSON.stringify(h1Text)}, expected ${JSON.stringify(screen.title)}`);
  }
  // No legacy back row or breadcrumb: the menu owns navigation, the event bar owns context.
  if (await page.getByRole('link', { name: '← 운영 현황' }).count()) throw new Error(`${screen.key}: legacy back row is present`);
  if (await page.getByRole('link', { name: `행사 / ${eventName}` }).count()) throw new Error(`${screen.key}: the 행사 / event breadcrumb link must not render`);
  const bar = page.locator('[data-event-bar]');
  if (screen.scope === 'organization') {
    if (await bar.count()) throw new Error(`${screen.key}: organization page must not render an event context`);
  } else {
    if (await bar.count() !== 1 || !await bar.isVisible() || !(await bar.innerText()).includes(eventName)) throw new Error(`${screen.key}: the event bar does not name ${JSON.stringify(eventName)}`);
    const header = await page.locator('main header').filter({ has: page.locator('h1') }).last().innerText();
    if (header.includes(eventName)) throw new Error(`${screen.key}: the page header repeats the event name of the bar: ${JSON.stringify(header)}`);
  }
  for (const text of ERROR_TEXT) {
    if (await page.getByText(text, { exact: false }).count()) {
      throw new Error(`${screen.key}: rendered an error boundary (found ${JSON.stringify(text)})`);
    }
  }
}

async function headerGeometry(page) {
  return page.evaluate(() => {
    const h1 = document.querySelector('main h1');
    const header = h1 ? h1.closest('header') : null;
    if (!h1 || !header) return null;
    const box = header.getBoundingClientRect();
    // 2026-12-02 (V3.3): every header draws its visible title (행사 운영 too), so every header takes part in the geometry rule.
    return { x: box.x, width: box.width, fontSize: window.getComputedStyle(h1).fontSize, collapsed: false };
  });
}

async function axeViolations(page) {
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const results = await window.axe.run({ include: [document], exclude: [['[data-slide-frame]']] }, { // a report slide is the document in the owner's template colours, not the screen
      resultTypes: ['violations'],
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.length,
    }));
  });
}

async function overflow(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
}

async function saveShot(page, name) {
  await page.evaluate(() => window.scrollTo(0, 0));
  // Park the pointer where it hovers nothing actionable to avoid sticky
  // hover artifacts in the capture (best effort, viewport-relative).
  const size = page.viewportSize() || { width: 1280, height: 900 };
  await page.mouse.move(size.width - 2, size.height - 2);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(CAPTURE_DIR, name), fullPage: true });
}

// 한글 낱말이 두 줄로 쪼개졌는지: 글자마다 실제로 그려진 줄을 읽는다("추가하세 / 요"). 어절 사이에서 바뀐 줄은 괜찮고, 다른 칸의 글자와는 견주지 않는다.
async function brokenWords(locator) {
  return locator.evaluate((node) => {
    const range = document.createRange(), chars = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      for (let i = 0; i < text.data.length; i += 1) {
        range.setStart(text, i); range.setEnd(text, i + 1);
        const rect = range.getClientRects()[0];
        chars.push({ char: text.data[i], top: rect ? Math.round(rect.top) : null, home: text.parentNode });
      }
    }
    return chars.flatMap((char, index) => {
      const previous = chars[index - 1];
      return previous && previous.home === char.home && char.top !== null && previous.top !== null && char.top !== previous.top && /[가-힣]/.test(previous.char) && /[가-힣]/.test(char.char)
        ? [`${previous.char}/${char.char}`] : [];
    });
  });
}

/** 메뉴의 줄: 넓은 화면은 왼쪽에 늘 있고, 휴대폰은 「메뉴」를 눌러야 보인다. pageId가 든 주제의 줄을 돌려준다. */
async function menuRow(page, pageId) {
  if (!await page.locator('.desktop-side-nav').isVisible()) {
    const menu = page.locator('#console-global-menu');
    if (!await menu.isVisible()) await page.locator('.console-global-trigger').click();
    await menu.waitFor({ state: 'visible', timeout: 10000 });
  }
  return openMenuPage(page, pageId);
}

// Shared lost-answer writer for the one-question windows (고객사, 공지, 출입구). The first matching request really
// commits through route.fetch() (asserted 2xx, never a fake 200) and only the browser's copy of the answer becomes
// a 502. The product sends the same request once more by itself (use-safe-post), so that answer is lost as well:
// only then may the window say it does not know. It must stay open with the typed values, and pressing the same
// button again must finish with exactly one new record on one command id. Leaving by the menu afterwards asks nothing.
async function assertLostAnswer(page, {
  label, goto, openWindow, answer, submitName, frozen, routePattern, matchRequest, failureText, shot, readRecords, isNewRecord, settled, leave,
}) {
  await goto();
  const before = await readRecords();
  const native = [];
  const onNative = async (dialog) => { native.push(dialog.message()); await dialog.dismiss(); };
  page.on('dialog', onNative);
  // Closing a window with typed answers asks once, inside the same window; staying keeps them, leaving discards them.
  await openWindow();
  let last = await answer();
  await page.keyboard.press('Escape');
  const quit = page.locator('[data-step-dialog][data-small="quit"]');
  await quit.waitFor({ state: 'visible', timeout: 10000 });
  await quit.getByRole('button', { name: /^계속/ }).click();
  await quit.waitFor({ state: 'detached', timeout: 10000 });
  await last.kept();
  await page.keyboard.press('Escape');
  await quit.getByRole('button', { name: /^그만/ }).click();
  await page.locator('[data-step-dialog]').waitFor({ state: 'detached', timeout: 10000 });
  await openWindow();
  last = await answer();

  const seenIds = [];
  let liveFailure = null;
  await page.route(routePattern, async (route) => {
    let body = null;
    try { body = JSON.parse(route.request().postData() || 'null'); } catch { /* not ours */ }
    if (!body || !matchRequest(body)) { await route.continue(); return; }
    seenIds.push(body.commandId);
    if (seenIds.length > 2) { await route.continue(); return; }
    const live = await route.fetch();
    const status = live.status();
    await live.text().catch(() => '');
    if (status < 200 || status >= 300) { liveFailure = status; await route.fulfill({ response: live }); return; }
    await route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: '응답 유실 검증' }) });
  });
  try {
    await last.step.getByRole('button', { name: submitName, exact: true }).click();
    try {
      await last.step.getByRole('alert').getByText(failureText, { exact: false }).waitFor({ timeout: 20000 });
    } catch (waitError) {
      // The route handler runs off the press: a non-2xx live commit means there was nothing to lose, so report that instead of a bare timeout.
      if (liveFailure !== null) throw new Error(`${label}: live commit failed with ${liveFailure}; refusing to inject loss`);
      throw waitError;
    }
    if (seenIds.length !== 2) throw new Error(`${label}: the window reported a lost answer after ${seenIds.length} request(s), expected 2`);
    await last.kept();
    if (frozen && await page.locator(frozen).isEnabled()) throw new Error(`${label}: unresolved input must stay frozen`);
    await page.screenshot({ path: path.join(CAPTURE_DIR, shot) });
    // Closing now must not promise that nothing was saved.
    await page.keyboard.press('Escape');
    await quit.getByText('확인하지 않고 닫을까요?', { exact: true }).waitFor({ timeout: 10000 });
    await quit.getByRole('button', { name: /^(계속 확인하기|돌아가기)$/ }).click();
    await quit.waitFor({ state: 'detached', timeout: 10000 });
    await last.step.getByRole('button', { name: submitName, exact: true }).click();
    await settled();
  } finally {
    await page.unroute(routePattern).catch(() => {});
  }
  const after = await readRecords();
  const fresh = after.filter(isNewRecord);
  if (after.length !== before.length + 1 || fresh.length !== 1) {
    throw new Error(`${label}: expected exactly one new record (${before.length} -> ${after.length}, ${fresh.length} matching)`);
  }
  if (seenIds.length < 2 || seenIds.some((id) => id !== seenIds[0])) throw new Error(`${label}: unchanged retry must replay the receipt id (saw ${JSON.stringify(seenIds)})`);
  // No false guard after the settled write.
  await leave();
  page.off('dialog', onNative);
  if (native.length) throw new Error(`${label}: unexpected draft confirm after settled write (${JSON.stringify(native)})`);
}

async function main() {
  // The synthetic QR camera feed uses ffmpeg. Fail before starting the
  // isolated fixture instead of reporting a later dependent scan failure.
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 5000 });
  } catch {
    throw new Error('ffmpeg가 필요합니다. 콘솔 카메라 감사를 실행하기 전에 설치하고 PATH를 확인하세요.');
  }
  prepareCaptureDir(CAPTURE_DIR);
  process.env.TMPDIR = ensureRunTmpDir(CAPTURE_DIR);
  ensureCaptureDir(path.join(CAPTURE_DIR, 'sweep'));
  for (const folder of ['settings', 'operator']) ensureCaptureDir(path.join(CAPTURE_DIR, folder));
  let fixture;
  try {
    fixture = await startAuditFixture();
  } catch (error) {
    process.stderr.write(`[console-audit] fixture: ${error && error.message}\n`);
    process.exitCode = 2;
    return;
  }
  const failures = [];
  const moderate = [];
  const phases = [];
  const wanted = (label) => !ONLY || ONLY.test(label);
  const check = async (label, fn) => {
    if (!wanted(label)) return;
    const started = Date.now();
    try {
      await fn();
      phases.push({ label, passed: true, milliseconds: Date.now() - started });
    } catch (error) {
      const message = error && error.message || String(error);
      const waited = message.match(/waiting for ([^\n]+)/);
      const blocker = message.match(/<[^>]+> (?:from <[^>]+> subtree )?intercepts pointer events/);
      const stack = (error && error.stack || '').split('\n').find((line) => line.includes('web-console-audit.cjs:')) || '';
      failures.push(`${label}: ${message.split('\n')[0]}${waited ? ` (${waited[1].replace(/\u001b\[\d+m/g, '').slice(0, 170)})` : ''}${blocker ? ` [${blocker[0].slice(0, 140)}]` : ''}${stack ? ` @${stack.trim().split(':').slice(-2, -1)}` : ''}`);
      phases.push({ label, passed: false, milliseconds: Date.now() - started, error: String(error && error.message || error) });
    }
    fs.writeFileSync(path.join(CAPTURE_DIR, 'progress.json'), JSON.stringify({ phases, failures }, null, 2), { mode: 0o600 });
  };

  let browser;
  try {
    const extended = await extendFixtureSeed(fixture).catch((error) => {
      failures.push(`seed: ${error.message.split('\n')[0]}`);
      return null;
    });
    if (!extended) throw new Error(`extended seed failed: ${failures[0]}; aborting browser phases`);

    const { helpers, eventId } = fixture;
    const baseUrl = fixture.baseUrl;
    const state = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
    const eventName = state.events.find((item) => item.id === eventId).name;
    const ownerSession = sessionValue(extended.ownerCookie);
    const eventPath = `/console/events/${encodeURIComponent(eventId)}`;

    browser = await launchBrowser();
    const newContext = async (options) => {
      const context = await browser.newContext(options);
      context.setDefaultTimeout(15000); // 한 번 누르기가 15초를 넘으면 실패다. 화면을 여는 시간은 따로 30초다.
      context.setDefaultNavigationTimeout(30000);
      context.on('page', (page) => page.on('pageerror', (error) => failures.push(`pageerror ${new URL(page.url()).pathname}: ${error.message}`)));
      return context;
    };
    /** 그 계정으로 화면 하나를 열어 쓰고 닫는다. session이 null이면 로그인하지 않은 사람이다. */
    const onPage = async ({ width = 1280, height = width < 600 ? 844 : 900, session = ownerSession }, use) => {
      const context = await newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
      if (session) await context.addCookies([{ name: 'etko_session', value: session, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      const go = async (key, query = '') => {
        await page.goto(`${baseUrl}${screenPath(screenOf(key), eventId)}${query}`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, screenOf(key), eventId, eventName);
      };
      try { return await use(page, go, context); } finally { await context.close(); }
    };
    /** 서로 상관없는 일을 셋씩 나란히 한다. */
    const threeAtATime = async (items, work) => {
      const queue = [...items];
      await Promise.all([0, 1, 2].map(async () => { while (queue.length) await work(queue.shift()); }));
    };
    const inEvent = (state) => state.workspaces[eventId];
    const nowInEvent = async () => inEvent(await readBootstrap(helpers, baseUrl, extended.ownerCookie));
    const run = (command, payload, cookie = extended.ownerCookie, assignmentId) => apiCommand(helpers, baseUrl, cookie, eventId, command, payload, assignmentId);
    /** 참가자 명단의 상태 칩. */
    const rosterTab = (page, key) => page.locator(`[data-count-tabs] [data-tab="${key}"]`);
    const countOf = async (locator) => Number(/([\d,]+)명?\s*$/.exec((await locator.innerText()).trim())?.[1]?.replace(/,/g, '') ?? NaN);

    // Phase A — every console page at both widths: one H1, the event bar, a loaded marker,
    // common header geometry, no overflow, axe.
    const geometries = [];
    for (const viewport of VIEWPORTS) {
      const tag = `${viewport.width}x${viewport.height}`;
      const screens = SCREENS.filter((screen) => wanted(`${screen.key}@${tag}`));
      if (!screens.length) continue;
      const context = await newContext({ viewport });
      await context.addCookies([{
        name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl,
      }]);
      await threeAtATime(screens, async (screen) => {
        const label = `${screen.key}@${tag}`;
        const page = await context.newPage();
        await check(label, async () => {
          await page.goto(`${baseUrl}${screenPath(screen, eventId)}`, { waitUntil: 'networkidle', timeout: 30000 });
          await page.waitForTimeout(1200);
          await assertConsoleScreen(page, screen, eventId, eventName);
          if (screen.key === 'events') {
            for (const card of await page.locator('main article').all()) {
              // 행사 카드 격자(2026-12-01)의 카드 이름은 h4, 한 줄 행의 이름은 h3다.
              // The name link also carries a visually hidden date/stage/열기 tail (its accessible name); the event name is the heading without it.
              const name = (await card.locator('h3, h4').first().evaluate((heading) => {
                const copy = heading.cloneNode(true);
                copy.querySelectorAll('.sr-only').forEach((node) => node.remove());
                return copy.textContent;
              })).trim();
              const event = state.events.find((item) => item.name === name);
              if (!event) throw new Error(`unexpected event card ${name}`);
              const pending = (state.workspaces[event.id]?.participants || []).filter((person) => person.status === 'PENDING').length;
              if (await card.locator('dl').count() || /등록 인원|현재 입장/.test(await card.textContent())) throw new Error('directory regained dashboard KPIs');
              const queue = card.getByRole('link', { name: `${name} 승인 대기 ${pending}명 처리`, exact: true });
              if (pending > 0) {
                if (!await queue.isVisible() || await queue.getAttribute('href') !== `/console/events/${encodeURIComponent(event.id)}/participants?status=PENDING`) throw new Error('pending follow-up missing or misdirected');
                const bounds = await queue.boundingBox();
                if (!bounds || bounds.height < 44) throw new Error('approval follow-up lost its touch height');
              } else if (/승인 대기/.test(await card.textContent())) throw new Error('empty approval queue should not occupy a card');
              if (await card.locator('a a, a button').count()) throw new Error('nested card controls');
              // A2: no per-card duplicate and no always-empty footer. The
              // actions row exists only for a real pending queue; duplication
              // lives in the create dialog's source select.
              if (await card.getByRole('button', { name: '복제', exact: true }).count()) throw new Error('per-row duplicate still rendered');
              // B2 flat rows: one entry link per row (the event name inside it); the approval follow-up stays outside.
              const entry = card.locator(`a[href="/console/events/${encodeURIComponent(event.id)}"]`);
              if ((await entry.count()) !== 1) throw new Error('row entry link missing or duplicated');
              if (!((await entry.first().innerText()) || '').includes(name)) throw new Error('row entry lost the event identity');
              // Polish 2026-12-02: the name link sits inside the row's heading and covers the row; the approval link is its sibling in the quiet line.
              const entryHref = `/console/events/${encodeURIComponent(event.id)}`;
              if (!await card.locator(`h3 a[href="${entryHref}"], h4 a[href="${entryHref}"]`).first().isVisible()) throw new Error('row entry link left the row title');
            }
          }
          if (screen.key === 'team' && viewport.width === 1280) {
            // A wide action rail used to squeeze some long member names and
            // emails into a tiny column even on desktop. Check the rendered
            // identity column rather than merely asserting zero page overflow.
            const widths = await page.locator('ul[aria-label="구성원 목록"] > li').evaluateAll((rows) =>
              rows.map((row) => row.querySelector('[class*="personMain"]')?.getBoundingClientRect().width ?? 0));
            if (!widths.length || Math.min(...widths) < 200) {
              throw new Error(`team identity column is compressed at desktop width: ${JSON.stringify(widths)}`);
            }
          }
          if (screen.key === 'overview') {
            // 「지금 할 일」의 한 줄은 통째로 누르는 것 하나다: 이름·까닭·개수가 같은 44px 자리에 있고, 줄 안에 또 누를 것이 없다.
            const row = page.locator('[data-task="pending"]');
            const target = row.locator('a, button');
            if (await target.count() !== 1) throw new Error('the approval task is not one pressable row');
            const waiting = inEvent(state).participants.filter((person) => person.status === 'PENDING').length;
            const [box, rowBox, words] = [await target.boundingBox(), await row.boundingBox(), (await target.innerText()).replace(/\s+/g, ' ')];
            if (!box || !rowBox || box.height < 44 || box.width < rowBox.width - 2) throw new Error(`the approval task is not a full-row target: ${JSON.stringify({ box, rowBox })}`);
            if (!words.includes('승인 대기') || !words.includes(String(waiting))) throw new Error(`the approval task does not say ${waiting} waiting: ${words}`);
            if (!(await target.getAttribute('href')).endsWith('/participants?status=PENDING')) throw new Error('the approval task is misdirected');
          }
          const geometry = await headerGeometry(page);
          if (!geometry) throw new Error('header geometry unreadable');
          geometries.push({ viewport: tag, scope: screen.scope, screen: screen.key, ...geometry });
          const box = await overflow(page);
          if (box.scrollWidth > box.innerWidth + 1) {
            throw new Error(`horizontal overflow ${box.scrollWidth}px > ${box.innerWidth}px`);
          }
          for (const violation of await axeViolations(page)) {
            if (BLOCKING.has(violation.impact)) {
              throw new Error(`axe ${violation.id} (${violation.impact}, ${violation.nodes} nodes)`);
            }
            moderate.push(`${label}: ${violation.id} (${violation.impact})`);
          }
        });
        await saveShot(page, `sweep/${screen.key}-${tag}.png`).catch(() => {});
        await page.close();
      });
      await context.close();
    }
    // Short Korean copy must wrap between words. Measure the painted glyph lines so it cannot end as "추가하세 / 요".
    for (const width of [320, 390]) {
      await check(`content-empty-wrap@${width}`, () => onPage({ width }, async (page, go) => {
        await go('overview');
        const empty = page.getByText('등록된 일정이 없습니다.', { exact: true });
        await empty.waitFor();
        const broken = await brokenWords(empty);
        if (broken.length) throw new Error(`empty schedule copy breaks inside Korean words: ${JSON.stringify(broken)}`);
        await empty.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(CAPTURE_DIR, `content-empty-${width}.png`) });
      }));
    }
    // How registration is received is asked one question at a time, from the ⋯ of the 참가 신청 row while it is open: every sentence stays legible.
    for (const width of [320, 390, 1280]) {
      await check(`settings-policy-wrap@${width}`, () => onPage({ width }, async (page, go) => {
        await go('form');
        await pickMenu(page.locator('main [data-row="link"]'), '신청 받는 방식 바꾸기');
        const read = async (key) => {
          const step = await atStep(page, key);
          const broken = await brokenWords(step);
          if (broken.length) throw new Error(`registration policy (${key}) breaks inside Korean words: ${JSON.stringify(broken)}`);
          const box = await overflow(page);
          if (box.scrollWidth > box.innerWidth + 1) throw new Error(`registration policy (${key}) causes horizontal overflow`);
          await page.screenshot({ path: path.join(CAPTURE_DIR, `settings-policy-${key}-${width}.png`) });
          return step;
        };
        for (const [line, key] of [['정원', 'count'], ['확정', 'approve'], ['휴대폰 인증', 'verify'], ['문의처', 'contact'], ['개인정보 동의 안내', 'consent']]) {
          await (await read('rules')).getByRole('button', { name: new RegExp(`^${line}`) }).click();
          await (await read(key)).getByRole('button', { name: '이전 질문', exact: true }).click();
        }
        await atStep(page, 'rules');
      }));
    }
    // The draw form's selected-group chips are dynamically created; they do
    // not exist in the ordinary sweep. Measure their real button boxes and
    // center hit targets on small screens, then remove one with the keyboard.
    for (const width of [320, 390]) {
      await check(`draw-filter-chips@${width}`, async () => {
        const context = await newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
        try {
          await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
          const page = await context.newPage();
          await page.goto(`${baseUrl}${screenPath(SCREENS.find((screen) => screen.key === 'draws'), eventId)}`, { waitUntil: 'networkidle' });
          await waitForMarker(page, SCREENS.find((screen) => screen.key === 'draws').marker);
          // Check painted text lines, not only CSS or element overflow. The
          // execution premise previously split Korean words on the phone.
          const wrap = await page.evaluate(() => {
            const nodes = [...document.querySelectorAll('[id^="run-blockers-"], #stage-screen-prerequisite')].filter(e => e.getClientRects().length);
            const range = document.createRange(), broken = [];
            for (const node of nodes) {
              const chars = [];
              const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
              let text;
              while ((text = walker.nextNode())) {
                for (let i = 0; i < text.data.length; i++) {
                  range.setStart(text, i); range.setEnd(text, i + 1);
                  const rect = range.getClientRects()[0];
                  chars.push({ char: text.data[i], top: rect ? Math.round(rect.top) : null });
                }
              }
              for (let i = 1; i < chars.length; i++) {
                if (chars[i].top !== null && chars[i - 1].top !== null && chars[i].top !== chars[i - 1].top && /[가-힣]/.test(chars[i - 1].char) && /[가-힣]/.test(chars[i].char)) {
                  broken.push(`${chars[i - 1].char}/${chars[i].char}`);
                }
              }
            }
            return { checked: nodes.length, broken };
          });
          if (!wrap.checked || wrap.broken.length) throw new Error(`Korean draw premise breaks inside words: ${JSON.stringify(wrap)}`);
          // The group filter lives in the 추첨 프로그램 만들기 dialog, which 참여 이벤트 opens through /draws?new=program (2026-12-01: no header button).
          await page.goto(`${baseUrl}${screenPath(SCREENS.find((screen) => screen.key === 'draws'), eventId)}?new=program`, { waitUntil: 'networkidle' });
          // 2026-12-22: the target filters are folded under 「고급 설정」.
          await page.locator('[data-draw-advanced] > summary').click();
          const input = page.locator('#draw-groups-input');
          await input.fill('알파 운영팀');
          await input.press('Enter');
          await input.fill('베타 운영팀');
          await input.press('Enter');
          const first = page.getByRole('button', { name: '알파 운영팀 제외', exact: true });
          const second = page.getByRole('button', { name: '베타 운영팀 제외', exact: true });
          await first.scrollIntoViewIfNeeded();
          await second.scrollIntoViewIfNeeded();
          const boxes = [];
          for (const button of [first, second]) {
            const box = await button.boundingBox();
            if (!box || box.width < 44 || box.height < 44) throw new Error(`chip button below 44px: ${JSON.stringify(box)}`);
            const hit = await button.evaluate((element) => {
              const rect = element.getBoundingClientRect();
              const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
              return target === element || element.contains(target);
            });
            if (!hit) throw new Error('chip center hit lands outside its own button');
            boxes.push(box);
          }
          const [a, b] = boxes;
          if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) {
            throw new Error('adjacent chip buttons overlap');
          }
          await page.screenshot({ path: path.join(CAPTURE_DIR, `draw-filter-chips-${width}.png`) });
          await first.focus();
          await page.keyboard.press('Enter');
          if (await first.count() !== 0 || !await second.isVisible()) throw new Error('keyboard removal changed the wrong chip');
        } finally {
          await context.close();
        }
      });
    }
    await check('frame/common-header-geometry', async () => {
      // Shared alignment and the responsive title scale apply to every menu,
      // including the first entry in each scope.
      const groups = new Map();
      for (const entry of geometries) {
        const key = `${entry.viewport}|${entry.scope}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(entry);
      }
      for (const [key, allEntries] of groups) {
        // 현장 모드(보류된 화면)는 접힌 아이콘 레일이 기본이라 본문 시작 위치가 다르다. 메뉴에 있는 화면끼리 머리 정렬을 비교한다.
        const entries = allEntries.filter((entry) => !entry.collapsed && entry.screen !== 'live');
        if (entries.length < 2) continue;
        const first = entries[0];
        const expectedSize = Number(first.viewport.split('x')[0]) <= 768 ? '26px' : '30px';
        for (const entry of entries) {
          for (const field of ['x', 'width']) {
            if (Math.abs(entry[field] - first[field]) > 2) {
              throw new Error(`${key}: header ${field} ${entry[field]} vs ${first[field]}`);
            }
          }
          if (entry.fontSize !== expectedSize) throw new Error(`${key}/${entry.screen}: H1 font-size ${entry.fontSize} vs ${expectedSize}`);
        }
      }
    });

    // V3.3 V14-V16: events list header action, retired 승인 대기만, dark running-event card, calendar controls,
    // roving-focus keyboard model and the side panel that starts level with the grid.
    await check('events/calendar-and-header@1440', async () => {
      const context = await newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      const screen = SCREENS.find((item) => item.key === 'events');
      try {
        await page.goto(`${baseUrl}/console?needsWork=1`, { waitUntil: 'networkidle' });
        await assertConsoleScreen(page, screen, eventId, eventName);
        if (new URL(page.url()).searchParams.has('needsWork')) throw new Error('an old ?needsWork=1 stayed in the URL');
        if (await page.getByText('승인 대기만', { exact: false }).count()) throw new Error('retired 승인 대기만 filter is still drawn');
        const header = page.locator('[data-console-page="events"] header');
        const create = header.getByRole('button', { name: '새 행사 만들기', exact: true });
        const createBox = await create.boundingBox();
        const titleBox = await header.getByRole('heading', { level: 1, name: '행사', exact: true }).boundingBox();
        if (!createBox || !titleBox || createBox.x < titleBox.x + titleBox.width) throw new Error(`새 행사 만들기 is not the header's right-hand action: ${JSON.stringify({ createBox, titleBox })}`);
        // Running-event card: dark surface, text at 4.5:1 or more; the waiting-approval link is text, not a fill.
        // Every running event is its own dark card (two running events = two cards).
        const live = page.locator('section[aria-labelledby^="console-live-event"]');
        const liveEvents = state.events.filter((item) => item.stage === 'LIVE').length;
        if (await live.count() !== liveEvents) throw new Error(`${await live.count()} dark running-event cards for ${liveEvents} running events`);
        // The rest are full-width bordered rows stacked one under another, not a card grid.
        const rowBoxes = await page.locator('main article').evaluateAll((rows) => rows.slice(0, 4).map((row) => { const box = row.getBoundingClientRect(); return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), border: getComputedStyle(row).borderTopWidth }; }));
        if (rowBoxes.length >= 2 && (rowBoxes.some((box) => box.x !== rowBoxes[0].x || box.width !== rowBoxes[0].width || box.border !== '1px') || rowBoxes[1].y <= rowBoxes[0].y)) {
          throw new Error(`event rows are not full-width stacked bordered rows: ${JSON.stringify(rowBoxes)}`);
        }
        if (rowBoxes.length && rowBoxes[0].width < 600) throw new Error(`event row is not full width: ${JSON.stringify(rowBoxes[0])}`);
        if (await live.count()) {
          const ratios = await live.first().evaluate((card) => {
            // Computed colors are rgb()/rgba(), or color(srgb 0-1 ...) for color-mix() tokens.
            const parse = (value) => (value.match(/[\d.]+/g) || []).slice(0, 3).map((number) => Number(number) * (value.startsWith('color(') ? 255 : 1));
            const lum = ([r, g, b]) => { const f = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
            const background = parse(getComputedStyle(card).backgroundColor);
            return [...card.querySelectorAll('h3, p, a')].map((node) => {
              const color = parse(getComputedStyle(node).color);
              const alpha = Number((getComputedStyle(node).color.match(/[\d.]+/g) || [])[3] ?? 1);
              const mixed = color.map((value, index) => value * alpha + background[index] * (1 - alpha));
              const [a, b] = [lum(mixed), lum(background)].sort((x, y) => y - x);
              return { text: node.textContent.trim().slice(0, 20), ratio: (a + 0.05) / (b + 0.05) };
            });
          });
          const weak = ratios.filter((entry) => entry.ratio < 4.5);
          if (weak.length) throw new Error(`running-event card text below 4.5:1: ${JSON.stringify(weak)}`);
        }
        const queueLinks = await page.locator('main a[aria-label$="명 처리"]').evaluateAll((links) => links.map((link) => getComputedStyle(link).backgroundColor));
        if (queueLinks.some((color) => color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent')) throw new Error(`a waiting-approval link is filled: ${JSON.stringify(queueLinks)}`);

        await page.goto(`${baseUrl}/console?view=calendar`, { waitUntil: 'networkidle' });
        await assertConsoleScreen(page, screen, eventId, eventName);
        const grid = page.locator('[data-calendar-grid="true"]');
        const agenda = page.locator('[data-calendar-agenda="true"]');
        await grid.waitFor({ state: 'visible' });
        const [gridBox, agendaBox] = [await grid.boundingBox(), await agenda.boundingBox()];
        if (!gridBox || !agendaBox || Math.abs(gridBox.y - agendaBox.y) > 1 || agendaBox.x < gridBox.x + gridBox.width) {
          throw new Error(`the day list is not a right-hand panel level with the grid: ${JSON.stringify({ gridBox, agendaBox })}`);
        }
        for (const name of ['이전 달', '다음 달']) {
          const state = await page.getByRole('button', { name, exact: true }).evaluate((button) => ({ svg: Boolean(button.querySelector('svg')), text: button.textContent.trim() }));
          if (!state.svg || state.text) throw new Error(`${name} is not an SVG-only button: ${JSON.stringify(state)}`);
        }
        const yearSelect = page.getByRole('combobox', { name: '연도', exact: true });
        const monthSelect = page.getByRole('combobox', { name: '월', exact: true });
        const today = await page.evaluate(() => { const now = new Date(); return { year: now.getFullYear(), month: now.getMonth(), key: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` }; });
        await page.getByRole('button', { name: '다음 달', exact: true }).click();
        const moved = Number(await monthSelect.inputValue());
        if (moved !== (today.month + 1) % 12) throw new Error(`다음 달 did not move the month select (${moved})`);
        await page.getByRole('button', { name: '오늘', exact: true }).click();
        if (Number(await monthSelect.inputValue()) !== today.month || Number(await yearSelect.inputValue()) !== today.year) throw new Error('오늘 did not return to the current month');
        if (await page.locator(`#calendar-day-${today.key}`).getAttribute('aria-pressed') !== 'true') throw new Error('오늘 did not select today');
        // Roving tabindex: exactly one tab stop in the grid; arrows move focus, Enter selects.
        const tabStops = await page.locator('[data-calendar-grid="true"] button[id^="calendar-day-"]:not([tabindex="-1"])').count();
        if (tabStops !== 1) throw new Error(`${tabStops} day buttons are tab stops, expected 1`);
        const shift = (key, days) => { const [y, m, d] = key.split('-').map(Number); const date = new Date(y, m - 1, d + days); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };
        await page.locator(`#calendar-day-${today.key}`).focus();
        await page.keyboard.press('ArrowRight');
        if (await page.evaluate(() => document.activeElement?.id) !== `calendar-day-${shift(today.key, 1)}`) throw new Error('ArrowRight did not move focus to the next day');
        await page.keyboard.press('ArrowDown');
        if (await page.evaluate(() => document.activeElement?.id) !== `calendar-day-${shift(today.key, 8)}`) throw new Error('ArrowDown did not move focus one week on');
        await page.keyboard.press('Enter');
        const picked = shift(today.key, 8);
        if (await page.locator(`#calendar-day-${picked}`).getAttribute('aria-pressed') !== 'true') throw new Error('Enter did not select the focused day');
        // Month edges turn the page: walk back past the 1st.
        await page.getByRole('button', { name: '오늘', exact: true }).click();
        const first = `${today.key.slice(0, 7)}-01`;
        await page.locator(`#calendar-day-${first}`).focus();
        await page.keyboard.press('ArrowLeft');
        const previousMonth = (today.month + 11) % 12;
        if (Number(await monthSelect.inputValue()) !== previousMonth) throw new Error('ArrowLeft past the 1st did not turn to the previous month');
        if (await page.evaluate(() => document.activeElement?.id) !== `calendar-day-${shift(first, -1)}`) throw new Error('focus did not follow across the month edge');
        // Chips (back on the current month, where the seeded multi-day event lives): real overview links; the stored
        // day is a strong chip, schedule-only days a light one; the unpublished item far away never widens the range.
        await page.getByRole('button', { name: '오늘', exact: true }).click();
        const chips = await grid.locator('a[data-kind]').evaluateAll((links) => links.map((link) => {
          const cell = link.closest('div').parentElement;
          return {
            kind: link.getAttribute('data-kind'),
            href: link.getAttribute('href'),
            name: link.textContent.trim(),
            day: Number(cell.querySelector('button[id^="calendar-day-"]').id.slice(-2)),
            background: getComputedStyle(link).backgroundColor,
          };
        }));
        if (!chips.length) throw new Error('the current month shows no event chips although a seeded event lives in it');
        for (const chip of chips) if (!/^\/console\/events\/[^/]+$/.test(chip.href || '')) throw new Error(`calendar chip does not open the overview: ${JSON.stringify(chip)}`);
        const seeded = chips.filter((chip) => chip.name.includes(extended.calendarEventName));
        const seededDate = seeded.filter((chip) => chip.kind === 'date').map((chip) => chip.day);
        const seededSchedule = seeded.filter((chip) => chip.kind === 'schedule').map((chip) => chip.day).sort((a, b) => a - b);
        if (seededDate.join() !== '10' || seededSchedule.join() !== '11,12') throw new Error(`published schedule range wrong: stored day ${seededDate}, schedule-only days ${seededSchedule} (expected 10 / 11,12)`);
        const dateColors = new Set(chips.filter((chip) => chip.kind === 'date').map((chip) => chip.background));
        const scheduleColors = new Set(chips.filter((chip) => chip.kind === 'schedule').map((chip) => chip.background));
        if ([...scheduleColors].some((color) => dateColors.has(color))) throw new Error('a schedule-only chip looks like a stored-day chip');
        await page.screenshot({ path: path.join(CAPTURE_DIR, 'desktop-events-calendar-1440.png') });
      } finally {
        await page.close();
        await context.close();
      }
    });

    // M2 (W8-W10 review, menu of 2026-12-28): switching between the pages of one menu never moves the tab row, on any width, and a direct
    // visit that waits for the account and its data keeps the title and the tab row where the final screen puts them.
    const tabGroups = menuGroups().filter((group) => group.items.length > 1);
    if (tabGroups.length < 5) throw new Error(`the menu should hold several pages in at least five groups, saw ${tabGroups.length}`);
    const headerY = (page) => page.evaluate(() => {
      const header = document.querySelector('main h1')?.closest('header');
      if (!header) return null;
      // While a stylesheet of the page is still on its way the browser has painted nothing: there is no position to compare yet.
      if ([...document.querySelectorAll('link[rel="stylesheet"]')].some((link) => !link.sheet)) return null;
      const at = (node) => node ? Math.round(node.getBoundingClientRect().y * 10) / 10 : null;
      return { h1: at(header.querySelector('h1')), tabs: at(header.querySelector('[data-section-tabs]')), busy: Boolean(document.querySelector('[aria-busy="true"]')) };
    });
    for (const width of [1280, 820, 390, 320]) {
      await check(`tabs/one-height@${width}`, () => onPage({ width }, async (first, go, context) => {
        const found = new Map(tabGroups.map((group) => [group.label, []]));
        await threeAtATime(tabGroups.flatMap((group) => group.items.map((item) => ({ group, ...item }))), async ({ group, pageId, label }) => {
          const page = await context.newPage();
          await page.goto(`${baseUrl}${menuPath(pageId, eventId)}`, { waitUntil: 'networkidle' });
          await page.waitForFunction(() => document.querySelector('main h1') && !document.querySelector('[aria-busy="true"]'));
          const y = await headerY(page);
          if (!y || y.tabs === null) throw new Error(`${group.label}/${label}@${width}: no tab row in the header`);
          found.get(group.label).push({ label, h1: y.h1, tabs: y.tabs });
          await page.close();
        });
        for (const [group, rows] of found) {
          if (new Set(rows.map((row) => `${row.h1}/${row.tabs}`)).size !== 1) throw new Error(`${group}@${width}: the tab row moves between its pages: ${JSON.stringify(rows)}`);
        }
      }));
    }
    for (const width of [390, 320]) {
      await check(`phone/first-entry-motion@${width}`, () => onPage({ width }, async (first, go, context) => {
        const DELAY = 1500;
        const pages = menuGroups().flatMap((group) => group.items).filter((item) => item.pageId !== 'overview');
        await threeAtATime(pages, async ({ pageId, label }) => {
          const page = await context.newPage();
          // Every API answer takes a while: the skeleton (account and role unknown) stays on screen, then the real screen arrives.
          await page.route('**/api/**', async (route) => { await new Promise((resolve) => setTimeout(resolve, DELAY)); await route.continue().catch(() => {}); });
          try {
            page.goto(`${baseUrl}${menuPath(pageId, eventId)}`, { waitUntil: 'commit' }).catch(() => {});
            const started = Date.now();
            const seen = [];
            let settled = 0;
            while (Date.now() - started < 25000 && settled < 3) {
              const y = await headerY(page).catch(() => null);
              if (y) {
                seen.push(y);
                settled = !y.busy && Date.now() - started > DELAY ? settled + 1 : 0;
              }
              await new Promise((resolve) => setTimeout(resolve, 150));
            }
            if (settled < 3) throw new Error(`${label}@${width}: the screen never finished loading`);
            if (!seen.some((item) => item.busy)) throw new Error(`${label}@${width}: the skeleton was never seen, so the check proved nothing`);
            const places = [...new Set(seen.map((item) => `${item.h1}/${item.tabs}`))];
            if (places.length !== 1) throw new Error(`${label}@${width}: the header moved between the skeleton and the final screen: ${JSON.stringify(places)}`);
          } finally {
            await page.close();
          }
        });
      }));
    }

    // Phone composition is an outcome, not just zero document overflow.
    // These are the screenshot-feedback widths; keep both independently.
    for (const width of [360, 412]) {
      const context = await newContext({ viewport: { width, height: 780 }, reducedMotion: 'reduce' });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      const go = async (key, query = '') => {
        const screen = SCREENS.find((item) => item.key === key);
        await page.goto(`${baseUrl}${screenPath(screen, eventId)}${query}`, { waitUntil: 'networkidle' });
        await assertConsoleScreen(page, screen, eventId, eventName);
      };
      const shot = (name) => page.screenshot({ path: path.join(CAPTURE_DIR, `phone-${name}-${width}.png`) });
      try {
        await check(`phone/home-composition@${width}`, async () => {
          await go('events');
          // B2 directory (owner decision 2026-11-14): search spans the content column inside the page gutter,
          // the stage filter is a row of 44px buttons and the first event row starts on the first screen.
          const layout = await page.getByRole('searchbox', { name: '행사명·고객사·장소 검색', exact: true }).evaluate(input => {
            const main = document.querySelector('main').getBoundingClientRect();
            const box = input.getBoundingClientRect();
            return { input: { left: box.left, right: box.right, width: box.width }, main: { left: main.left, right: main.right }, viewport: innerWidth };
          });
          if (layout.input.left < 16 - 1 || layout.input.right > layout.viewport - 16 + 1 || layout.input.width < (layout.viewport - 32) * 0.6) {
            throw new Error(`search does not fill the phone column inside the 16px gutter: ${JSON.stringify(layout)}`);
          }
          const first = await page.locator('main article').first().boundingBox();
          // V3.3 V14 (W10): the phone header is the title row (제목 + 새 행사 만들기), description, stage filter, then the search row
          // (search + icon-only view switch) above the dark running-event card; the first event must still start within the first 700px.
          if (!first || first.y >= 700) throw new Error(`first event starts below the first screen: ${first?.y}px, limit 700px`);
          // The page's one primary action is in the header (above the search), never in the toolbar row.
          const headerAction = await page.locator('[data-console-page="events"] header').getByRole('button', { name: '새 행사 만들기', exact: true }).boundingBox();
          const searchBox = await page.getByRole('searchbox', { name: '행사명·고객사·장소 검색', exact: true }).boundingBox();
          if (!headerAction || !searchBox || headerAction.y + headerAction.height > searchBox.y) throw new Error(`새 행사 만들기 is not above the search: ${JSON.stringify({ headerAction, searchBox })}`);
          // The 승인 대기만 filter is retired; an old ?needsWork=1 is ignored without an error and dropped from the URL.
          if (await page.getByText('승인 대기만', { exact: false }).count()) throw new Error('retired 승인 대기만 filter is still drawn');
          await go('events', '?needsWork=1');
          if (new URL(page.url()).searchParams.has('needsWork')) throw new Error('needsWork stayed in the URL');
          await go('events');
          for (const tab of await page.getByRole('group', { name: '진행 단계' }).getByRole('button').all()) {
            const box = await tab.boundingBox();
            if (!box || box.height < 44) throw new Error(`stage filter button below 44px: ${JSON.stringify(box)}`);
          }
          // W8 (2026-12-02, revised): the 목록 | 달력 switch sits at the right end of the SEARCH row (never its own row under it); phones show icons only,
          // each still a 44px target named 목록 / 달력. W10: the header's one action (새 행사 만들기) shares the title's line on phones.
          const viewGroup = page.getByRole('group', { name: '목록 보기 방식', exact: true });
          const viewBox = await viewGroup.boundingBox();
          const viewSearch = await page.getByRole('searchbox', { name: '행사명·고객사·장소 검색', exact: true }).boundingBox();
          if (!viewBox || !viewSearch) throw new Error('view switch or search missing');
          if (Math.abs((viewBox.y + viewBox.height / 2) - (viewSearch.y + viewSearch.height / 2)) > 4 || viewBox.x < viewSearch.x + viewSearch.width - 1) throw new Error(`view switch is not at the right end of the search row: ${JSON.stringify({ viewBox, viewSearch })}`);
          for (const name of ['목록', '달력']) {
            const button = viewGroup.getByRole('button', { name, exact: true });
            const box = await button.boundingBox();
            if (!box || box.height < 44 || box.width < 44) throw new Error(`${name} below 44px: ${JSON.stringify(box)}`);
            // L5: the title names the icon only while the words are hidden (phones); wide screens show the words.
            if ((await button.getAttribute('title')) !== (width <= 768 ? name : null)) throw new Error(`${name} title is wrong for ${width}px: ${await button.getAttribute('title')}`);
            if (width <= 768 && Math.round(box.width) > 48) throw new Error(`${name} is not icon-only on a phone: ${box.width}px`);
          }
          if (await page.getByText('콜시트').count()) throw new Error('the retired 콜시트 name is still drawn');
          const viewTitle = await page.locator('[data-console-page="events"] header h1').boundingBox();
          if (headerAction && viewTitle && Math.abs((headerAction.y + headerAction.height / 2) - (viewTitle.y + viewTitle.height / 2)) > 4) throw new Error(`새 행사 만들기 is not on the title line: ${JSON.stringify({ headerAction, viewTitle })}`);
          await shot('events');
          await page.getByRole('searchbox', { name: '행사명·고객사·장소 검색', exact: true }).fill('존재하지 않는 검색');
          await page.getByRole('button', { name: '필터 초기화', exact: true }).click();
          if (await page.getByRole('searchbox', { name: '행사명·고객사·장소 검색', exact: true }).inputValue()) throw new Error('home reset lost');
        });
        await check(`phone/calendar@${width}`, async () => {
          await go('events', '?view=calendar');
          const grid = page.locator('[data-calendar-grid="true"]');
          const agenda = page.locator('[data-calendar-agenda="true"]');
          await grid.waitFor({ state: 'visible' });
          const gridBox = await grid.boundingBox();
          const agendaBox = await agenda.boundingBox();
          if (!gridBox || !agendaBox || agendaBox.y < gridBox.y + gridBox.height - 1) throw new Error(`the day list is not below the grid: ${JSON.stringify({ gridBox, agendaBox })}`);
          if (gridBox.x < 16 - 1 || gridBox.x + gridBox.width > width - 16 + 1) throw new Error(`calendar leaves the 16px gutter: ${JSON.stringify(gridBox)}`);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          if (overflow !== 0) throw new Error(`calendar overflows the phone by ${overflow}px`);
          // Every press area is at least 44px: the day buttons (whole cell), month buttons, selects and 오늘.
          const small = await page.evaluate(() => [...document.querySelectorAll('[data-calendar-grid="true"] button, [data-console-page="events"] select')]
            .concat([...document.querySelectorAll('button')].filter((button) => ['이전 달', '다음 달', '오늘'].includes(button.getAttribute('aria-label') || button.textContent.trim())))
            .map((element) => { const box = element.getBoundingClientRect(); return { label: element.getAttribute('aria-label') || element.textContent.trim(), width: Math.round(box.width), height: Math.round(box.height) }; })
            .filter((box) => box.width < 44 || box.height < 44));
          if (small.length) throw new Error(`calendar controls below 44px: ${JSON.stringify(small.slice(0, 5))}`);
          // Chips give way to dots on phones (the cell button and the list below are the way in); the current month
          // holds the seeded multi-day event, so both kinds of dot must be drawn.
          await page.getByRole('button', { name: '오늘', exact: true }).click();
          const chipsShown = await page.evaluate(() => [...document.querySelectorAll('[data-calendar-grid="true"] a[data-kind]')].some((link) => link.getClientRects().length > 0));
          if (chipsShown) throw new Error('event chips are still drawn in the phone calendar');
          const dotKinds = await page.evaluate(() => [...document.querySelectorAll('[data-calendar-grid="true"] i[data-kind]')].filter((dot) => dot.getClientRects().length > 0).map((dot) => dot.getAttribute('data-kind')));
          if (!dotKinds.includes('date') || !dotKinds.includes('schedule')) throw new Error(`phone calendar dots missing a kind: ${JSON.stringify([...new Set(dotKinds)])}`);
          await shot('events-calendar');
        });
        await check(`phone/card-follow-up@${width}`, async () => {
          const waiting = (await nowInEvent()).participants.filter((person) => person.status === 'PENDING').length;
          const landed = async () => {
            await page.waitForURL((url) => url.pathname === `${eventPath}/participants` && url.searchParams.get('status') === 'PENDING');
            await assertConsoleScreen(page, screenOf('participants'), eventId, eventName);
            if (await rosterTab(page, 'pending').getAttribute('aria-pressed') !== 'true') throw new Error('the queue did not press its 승인 대기 tab');
          };
          await go('events');
          // Start from the whole directory: a stage filter chosen earlier in this tab may still be applied.
          await page.getByRole('group', { name: '진행 단계' }).getByRole('button', { name: /^전체/ }).click();
          // The running event is the page's one dark card: its queue and its home are one keyboard press away.
          const liveCard = page.locator('section[aria-labelledby^="console-live-event"]').filter({ has: page.getByRole('heading', { name: eventName }) });
          await liveCard.getByRole('link', { name: `${eventName} 승인 대기 ${waiting}명 처리`, exact: true }).focus();
          await page.keyboard.press('Enter');
          await landed();
          await go('events');
          await liveCard.getByRole('link', { name: /행사 홈 열기/ }).click();
          await page.waitForURL((url) => url.pathname === eventPath);
          await assertConsoleScreen(page, screenOf('overview'), eventId, eventName);
          await page.locator('[data-task="pending"]').locator('a').focus();
          await page.keyboard.press('Enter');
          await landed();
          // Copying an event lives in the 「새 행사 만들기」 window: name → 지난 행사 복사하기 → which event → the prefilled name. Leaving
          // asks once, throws the copy away and gives the focus back to the button that opened the window.
          await go('events');
          const create = page.getByRole('button', { name: '새 행사 만들기', exact: true });
          await create.click();
          await pressStep(page, 'name', '지난 행사 복사하기');
          await (await atStep(page, 'source')).getByRole('button', { name: new RegExp(`^${eventName}`) }).click();
          const copied = await (await atStep(page, 'name')).getByRole('textbox').inputValue();
          if (copied !== `${eventName} 복사본`) throw new Error(`choosing the event to copy did not prefill the name: ${copied}`);
          await shot('copy-event');
          await page.keyboard.press('Escape');
          await page.locator('[data-step-dialog][data-small="quit"]').getByRole('button', { name: '그만 만들기', exact: true }).click();
          await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
          if (!await create.evaluate((node) => node === document.activeElement)) throw new Error('closing the window did not return focus to 새 행사 만들기');
        });
        await check(`phone/global-navigation@${width}`, async () => {
          await go('events');
          const trigger = page.locator('.console-global-trigger');
          const menu = page.locator('#console-global-menu');
          const account = page.getByRole('button', { name: /^계정 메뉴,/ });
          const search = page.getByRole('searchbox', { name: '행사명·고객사·장소 검색', exact: true });
          if (await page.locator('.mobile-primary-nav').count()) throw new Error('bottom navigation still rendered');
          const box = await trigger.boundingBox();
          if (!box || box.height < 44 || await menu.isVisible()) throw new Error('top trigger missing or popup initially open');
          await trigger.focus();
          await page.keyboard.press('Enter');
          await page.waitForFunction(() => document.activeElement?.id === 'workspace-events-link-global');
          // Rail C1 (2026-12-01; V3.3 2026-12-02): organization screens list 행사 · 고객사 · 팀·권한 as one vertical list.
          if ((await menu.getByRole('link').allInnerTexts()).join('|') !== '행사|고객사|팀·권한') throw new Error('owner global destinations changed');
          await shot('global-menu');
          await page.keyboard.press('Tab');
          if (!(await menu.getByRole('link', { name: '고객사', exact: true }).evaluate((e) => e === document.activeElement))) throw new Error('Tab skipped second destination');
          await page.keyboard.press('Tab');
          if (!(await menu.getByRole('link', { name: '팀·권한', exact: true }).evaluate((e) => e === document.activeElement))) throw new Error('Tab skipped third destination');
          await page.keyboard.press('Tab');
          await menu.waitFor({ state: 'hidden' });
          if (await page.evaluate(() => document.activeElement?.closest('#console-global-menu') !== null)) throw new Error('Tab trapped in global menu');
          await trigger.click();
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => document.activeElement?.classList.contains('console-global-trigger'));
          if (await menu.isVisible()) throw new Error('Escape left popup open');
          await page.keyboard.press('Space');
          await page.waitForFunction(() => document.activeElement?.id === 'workspace-events-link-global');
          // The trigger's own 「메뉴」 tooltip fades out after focus leaves; until then Escape closes the tooltip first.
          await page.waitForFunction(() => ![...document.querySelectorAll('[popover]:popover-open')].some((node) => node.textContent.trim() === '메뉴'));
          await page.keyboard.press('Escape');
          await menu.waitFor({ state: 'hidden' });
          await trigger.click();
          await search.click();
          if (await menu.isVisible() || !(await search.evaluate((e) => e === document.activeElement))) throw new Error('outside pointer stole input focus');
          await account.click();
          await page.locator('#operator-menu').waitFor({ state: 'visible' });
          await trigger.click();
          await page.waitForFunction(() => document.activeElement?.id === 'workspace-events-link-global');
          if (await page.locator('#operator-menu').isVisible()) throw new Error('both global and account menus open');
          await account.click();
          if (await menu.isVisible()) throw new Error('account open left global menu open');
          await page.keyboard.press('Escape');
          await trigger.click();
          await menu.getByRole('link', { name: '고객사', exact: true }).click();
          await page.waitForURL('**/console/clients');
          await menu.waitFor({ state: 'hidden' });
          await trigger.click();
          await menu.getByRole('link', { name: '고객사', exact: true }).click();
          await menu.waitFor({ state: 'hidden' });
          // An unsaved draft of the page editor: the menu asks before it leaves. Staying keeps the page, the menu and the words.
          await go('attendeePage');
          await openStudioPanel(page, 'exposure');
          const intro = page.locator('#home-intro');
          const typed = `${await intro.inputValue()} 미저장`;
          await intro.fill(typed);
          await trigger.click();
          const rejected = page.waitForEvent('dialog');
          const rejectClick = menu.getByRole('link', { name: '전체 행사', exact: true }).click();
          const rejectDialog = await rejected;
          const guardMessage = rejectDialog.message();
          await rejectDialog.dismiss();
          await rejectClick;
          if (!guardMessage.includes('저장하지 않은 변경')) throw new Error(`unexpected page draft guard: ${JSON.stringify(guardMessage)}`);
          if (!new URL(page.url()).pathname.endsWith('/page') || !await menu.isVisible()) throw new Error('cancelled leave left the page or closed the menu');
          await shot('global-menu-guard-cancel');
          await page.keyboard.press('Escape');
          await menu.waitFor({ state: 'hidden' });
          if (await intro.inputValue() !== typed) throw new Error('cancelled leave discarded the page draft');
          await trigger.click();
          const accepted = page.waitForEvent('dialog');
          const acceptClick = menu.getByRole('link', { name: '전체 행사', exact: true }).click();
          await (await accepted).accept();
          await acceptClick;
          await page.waitForURL('**/console');
          await menu.waitFor({ state: 'hidden' });
          await page.setViewportSize({ width: 320, height: 568 });
          await trigger.click();
          const bounds = await menu.boundingBox();
          if (!bounds || bounds.x < 0 || bounds.x + bounds.width > 321) throw new Error('global popup clipped at 320px');
          const logoClipped = await page.locator('.console-brand .console-wordmark').evaluate((e) => e.scrollWidth > e.clientWidth + 1);
          if (logoClipped) throw new Error('menu crowds the wordmark at 320px');
          for (const violation of await axeViolations(page)) {
            if (BLOCKING.has(violation.impact)) throw new Error(`open menu axe ${violation.id}`);
          }
          await shot('global-menu-320');
          await page.setViewportSize({ width: 1280, height: 900 });
          await menu.waitFor({ state: 'hidden' });
          await page.waitForFunction(() => document.querySelector('.console-global-trigger')?.getAttribute('aria-expanded') === 'false');
          if (await trigger.isVisible() || !await page.locator('.desktop-side-nav').isVisible()) throw new Error('desktop navigation regressed after resize');
          await page.setViewportSize({ width, height: 780 });
          if (await menu.isVisible()) throw new Error('popup reopened after returning to mobile');
        });
        await check(`phone/roster-disclosure@${width}`, async () => {
          await go('participants');
          const filters = page.locator('#roster-filters');
          if (await filters.isVisible()) throw new Error('the filters cover the clean first screen');
          const selected = page.getByRole('checkbox', { name: '통합 확정 미입장 고르기', exact: true });
          const first = await page.getByRole('checkbox', { name: / 고르기$/ }).first().boundingBox();
          if (!first || first.y > 600) throw new Error(`roster starts too late: ${first?.y}px`);
          await shot('participants');
          await selected.check();
          await openRosterFilters(page);
          await rosterFilterRadio(page, 'attendance', 'INSIDE').check();
          await closeRosterFilters(page);
          if (!/^필터 1 걸림: /.test(await rosterFilterPillName(page))) throw new Error(`the closed filter does not say that one is on: ${await rosterFilterPillName(page)}`);
          if (await selected.count()) throw new Error('the attendance filter left a person who never entered in view');
          await openRosterFilters(page);
          await page.locator('#roster-filter-reset').click();
          await closeRosterFilters(page);
          if (!await selected.isChecked()) throw new Error('filter reset discarded selection');
          const download = page.waitForEvent('download');
          await rosterMenu(page, /^CSV 내보내기/);
          if (!(await download).suggestedFilename().endsWith('.csv')) throw new Error('CSV no longer downloads');
          // A deep link presses the status chip it means; what no chip says stands on the filter button, and the window shows the choice.
          await go('participants', '?attendance=INSIDE');
          if (await filters.isVisible() || !/^필터 1 걸림: /.test(await rosterFilterPillName(page))) throw new Error('attendance deep link does not show its filter on the button');
          await openRosterFilters(page);
          if (!await rosterFilterRadio(page, 'attendance', 'INSIDE').isChecked()) throw new Error('attendance deep link is not the chosen filter');
          await closeRosterFilters(page);
          await go('participants', '?status=PENDING');
          if (await rosterTab(page, 'pending').getAttribute('aria-pressed') !== 'true') throw new Error('pending deep link does not press its status tab');
          await shot('participants-filtered');
        });
        await check(`phone/section-destinations@${width}`, async () => {
          // Every page of the menu is two presses away: the menu row, then the tab. Each tab is a 44px target inside the phone.
          await go('overview');
          for (const group of menuGroups()) {
            for (const { pageId, label } of group.items) {
              const row = await menuRow(page, pageId);
              const firstPage = new URL(await row.getAttribute('href'), baseUrl).pathname;
              await row.click();
              await page.waitForURL((url) => url.pathname === firstPage);
              // The page draws its header again when its data arrives: measure the tab once the first page has settled.
              await assertConsoleScreen(page, screenOf(group.items.find((item) => menuPath(item.pageId, eventId) === firstPage).pageId), eventId, eventName);
              if (group.items.length > 1) {
                const tab = menuTab(page, pageId);
                await tab.scrollIntoViewIfNeeded();
                const box = await tab.boundingBox();
                if (!box || box.x < 0 || box.x + box.width > width + 1 || box.height < 44) throw new Error(`${label}: clipped or undersized tab ${JSON.stringify(box)}`);
                if (await tab.getAttribute('aria-current') !== 'page') await tab.click();
              }
              await page.waitForURL((url) => url.pathname === menuPath(pageId, eventId));
              await assertConsoleScreen(page, screenOf(pageId), eventId, eventName);
              // 현장 등록 opens its form at once; it closes like any window.
              if (await page.locator('#participant-add-form').isVisible()) {
                await page.keyboard.press('Escape');
                await page.locator('#participant-add-form').waitFor({ state: 'detached' });
              }
            }
          }
          // 행사 설정 is one list of five rows; each opens a window or a page, and the name question is a 44px field.
          for (const part of ['basics', 'look', 'schedule', 'venue', 'notices']) {
            const box = await page.locator(`[data-row="${part}"]`).locator('a, button').first().boundingBox();
            if (!box || box.x < 0 || box.x + box.width > width + 1 || box.height < 44) throw new Error(`settings: clipped or undersized row ${part} ${JSON.stringify(box)}`);
          }
          await shot('settings');
          const nameBox = await (await openSettingsBasics(page, 'name')).getByRole('textbox').boundingBox();
          if (!nameBox || nameBox.height < 44) throw new Error('settings: basics name field undersized');
          await shot('settings-name');
          // Saved addresses of the older menus still arrive: 행사장 정보 opens its window, 진행 단계 lands on the overview's stage line.
          await page.goto(`${baseUrl}${eventPath}/content/venue`, { waitUntil: 'networkidle' });
          await page.waitForURL((url) => url.pathname === `${eventPath}/settings`);
          await page.locator('[data-step-dialog]').waitFor();
          await shot('anchor');
          // A hash-only goto from /settings is a same-document jump (no remount, no redirect): arrive from another page like a saved bookmark does.
          await go('participants');
          await page.goto(`${baseUrl}${eventPath}/settings#settings-stage`, { waitUntil: 'networkidle' });
          // The overview takes over, asks the next step at once, and leaves nothing in the address.
          await page.waitForURL((url) => url.pathname === eventPath, { timeout: 15000 });
          await page.locator('[data-step-dialog]').waitFor();
          if (new URL(page.url()).hash) throw new Error(`the old stage address stays in the bar: ${page.url()}`);
          await closeStep(page);
          const stageBox = await page.locator('#event-stage').boundingBox();
          if (!stageBox || stageBox.x < 0 || stageBox.x + stageBox.width > width + 1) throw new Error(`overview: clipped 진행 단계 ${JSON.stringify(stageBox)}`);
        });
        await check(`phone/preview-status@${width}`, async () => {
          await go('attendeePage');
          // On a phone the studio hides its inline preview; 크게 보기 opens the full-screen stage. Its source
          // audience switch (첫 방문 / 등록 후) must stay one readable line;
          // the source switch only appears while the two screens differ (W56).
          await page.getByRole('button', { name: '크게 보기', exact: true }).click();
          const status = page.getByRole('dialog', { name: '참가자 홈 미리보기' }).getByRole('radiogroup', { name: '미리보기 대상' }).getByRole('radio', { name: '첫 방문', exact: true }).first();
          await status.scrollIntoViewIfNeeded();
          const lines = await status.evaluate((element) => {
            // Count painted lines of the label's own text nodes (wrapper boxes would add their own tops).
            const tops = new Set();
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
            for (let text = walker.nextNode(); text; text = walker.nextNode()) {
              if (!text.data.trim()) continue;
              const range = document.createRange(); range.selectNodeContents(text);
              for (const rect of range.getClientRects()) if (rect.width > 0) tops.add(Math.round(rect.top));
            }
            return tops.size;
          });
          const box = await status.boundingBox();
          if (!box || lines !== 1 || box.width < 40) throw new Error(`preview status squeezed into vertical Korean: ${JSON.stringify({ lines, box })}`);
          await status.scrollIntoViewIfNeeded();
          await shot('preview');
          await page.getByRole('dialog', { name: '참가자 홈 미리보기' }).getByRole('button', { name: '닫기', exact: true }).first().click();
          await go('reports');
          await shot('reports');
        });
      } finally {
        await page.close();
        await context.close();
      }
    }

    // Phase B — overview deep link: confirmed-but-never-entered is a real
    // subset with visible filters; reload/back/selection survive it.
    await check('overview/confirmed-not-entered', () => onPage({}, async (page, go) => {
      await go('overview');
      await page.goto(`${baseUrl}${eventPath}/participants?status=APPROVED&attendance=NOT_ENTERED`, { waitUntil: 'networkidle', timeout: 30000 });
      await waitForMarker(page, screenOf('participants').marker);
      const people = (await nowInEvent()).participants;
      const expected = people.filter((person) => person.status === 'APPROVED' && person.everIn !== true);
      if (!expected.length) throw new Error('seed has no never-entered approved people');
      if (expected.length >= people.length) throw new Error('subset is not a subset');
      const chip = rosterTab(page, 'not-entered');
      const holds = async (when) => {
        if (await chip.getAttribute('aria-pressed') !== 'true') throw new Error(`${when}: the 미입장 tab is not pressed`);
        if (await countOf(chip) !== expected.length) throw new Error(`${when}: the 미입장 tab says ${await chip.innerText()}, expected ${expected.length}`);
        // The entered subset is genuinely absent while a never-entered name is present.
        if (await page.getByText('통합 확정 입장', { exact: false }).count()) throw new Error(`${when}: entered person leaks into the not-entered subset`);
        if (!await page.getByText('통합 확정 미입장', { exact: false }).count()) throw new Error(`${when}: never-entered person missing from the subset`);
      };
      await holds('deep link');
      await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
      await waitForMarker(page, screenOf('participants').marker);
      await holds('reload');
      // Selection survives a cross-filter excursion: choose a person, filter
      // them away, come back — the choice is still there.
      const person = page.getByRole('checkbox', { name: '통합 확정 미입장 고르기', exact: true });
      await person.check();
      await chooseRosterFilter(page, 'attendance', 'INSIDE');
      await page.locator('#roster-selection-count').getByText(/보기 밖 1명/).waitFor({ timeout: 10000 });
      await chip.click();
      if (!await person.isChecked()) throw new Error('selection did not survive the cross-filter excursion');
      // The first tab restores the full list and carries its total.
      const all = rosterTab(page, 'all');
      await all.click();
      if (await all.getAttribute('aria-pressed') !== 'true' || await countOf(all) !== people.length) throw new Error(`the 전체 tab does not carry the total ${people.length}: ${await all.innerText()}`);
      // Filters replace the current entry rather than adding route visits:
      // Back still returns to the actual overview entry we came from.
      await page.goBack({ waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForURL(`${baseUrl}${eventPath}`, { timeout: 10000 });
      await saveShot(page, 'overview-deep-link.png');
    }));

    // Phase C — shared draft guard: an edited page followed by a real press
    // on the side menu asks first; dismiss stays with the value preserved,
    // accept navigates. A missing confirm is a real failure, never rerouted
    // to an easier page. (A one-question window asks inside itself: Phase D.)
    const assertDraftGuard = async (page, { screen, open, field, draftValue, reasonFragment }) => {
      await page.goto(`${baseUrl}${screenPath(screenOf(screen), eventId)}`, { waitUntil: 'networkidle', timeout: 30000 });
      await waitForMarker(page, screenOf(screen).marker);
      if (open) await open(page);
      const input = field(page);
      await input.fill(draftValue);
      const link = await openMenuPage(page, 'messages');
      let asked = null;
      page.once('dialog', async (dialog) => { asked = dialog.message(); await dialog.dismiss(); });
      await link.click();
      await page.waitForTimeout(800);
      if (!asked || !asked.includes(reasonFragment)) throw new Error(`cancel path: no draft confirm (saw ${JSON.stringify(asked)})`);
      if (new URL(page.url()).pathname !== screenPath(screenOf(screen), eventId)) throw new Error(`cancel path: left the page to ${page.url()}`);
      if (await input.inputValue() !== draftValue) throw new Error('cancel path: draft input was not preserved');
      page.once('dialog', (dialog) => dialog.accept());
      await link.click();
      await page.waitForURL((url) => url.pathname === menuPath('messageCompose', eventId), { timeout: 15000 });
      await assertConsoleScreen(page, screenOf('messageCompose'), eventId, eventName);
    };
    await check('guard/theme-dirty-navigate', () => onPage({}, (page) => assertDraftGuard(page, {
      screen: 'attendeePage', field: (target) => target.locator('#home-intro'), open: (target) => openStudioPanel(target, 'exposure'),
      draftValue: `가드 검증 소개 ${Date.now()}`, reasonFragment: '저장하지 않은 변경',
    })));
    await check('guard/goal-dirty-navigate', () => onPage({}, (page) => assertDraftGuard(page, {
      screen: 'boothsGoal', field: (target) => target.getByLabel('처음에 주는 이용권'), draftValue: '7', reasonFragment: '저장하지 않은 변경',
    })));

    // Phase D — one-question window: focus starts in it and never leaves it,
    // Escape on typed answers asks once (staying keeps them), and leaving
    // gives the focus back to the button that opened it.
    await check('dialog/create-focus-loop', () => onPage({}, async (page, go) => {
      await go('liveBoard');
      const opener = page.locator('[data-live-board-create]');
      const inside = () => page.evaluate(() => { const top = [...document.querySelectorAll('[aria-modal="true"]')].at(-1); return Boolean(top && top.contains(document.activeElement)); });
      await opener.click();
      const kind = await atStep(page, 'kind');
      if (!await inside()) throw new Error('initial focus is not in the window');
      await kind.locator('[data-choice="vote"]').click();
      const question = page.locator('[data-step-dialog]').getByRole('textbox', { name: '질문', exact: true });
      await question.waitFor();
      if (!await question.evaluate((node) => node === document.activeElement)) throw new Error('the question is not ready to be typed');
      for (let index = 0; index < 12; index += 1) {
        await page.keyboard.press('Tab');
        if (!await inside()) throw new Error(`tab loop left the window after ${index + 1} presses`);
      }
      await question.fill('통합 감사 포커스 검증');
      const quit = page.locator('[data-step-dialog][data-small="quit"]');
      await page.keyboard.press('Escape');
      await quit.getByRole('button', { name: '계속 만들기', exact: true }).click();
      await quit.waitFor({ state: 'detached' });
      if (await question.inputValue() !== '통합 감사 포커스 검증') throw new Error('staying dropped the typed question');
      await page.keyboard.press('Escape');
      await quit.getByRole('button', { name: '그만 만들기', exact: true }).click();
      await page.locator('[data-step-dialog]').waitFor({ state: 'detached', timeout: 10000 });
      if (!await opener.evaluate((node) => node === document.activeElement)) throw new Error('leaving did not restore focus to 이벤트 만들기');
    }));

    // Two actual tabs edit disjoint fields from the same draft version.
    // Merge must retain the other operator's title, not replace the whole
    // homeStyle object with the stale local snapshot.
    await check('theme/two-tab-field-merge', async () => {
      const context = await newContext({ viewport: { width: 412, height: 780 }, reducedMotion: 'reduce' });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const first = await context.newPage();
      const second = await context.newPage();
      second.on('dialog', (dialog) => dialog.accept());
      try {
        const href = `${baseUrl}/console/events/${encodeURIComponent(eventId)}/page`;
        await first.goto(href, { waitUntil: 'networkidle' });
        await second.goto(href, { waitUntil: 'networkidle' });
        const title = `동시 편집 제목 ${Date.now()}`;
        // Use a canonical value: the server intentionally trims outer
        // whitespace; that normalization is not a lost merge field.
        const intro = '현장 운영 인수인계 안내입니다. '.repeat(6).trim();
        await openStudioPanel(first, 'text');
        await first.locator('#home-hero-title').fill(title);
        await openStudioPanel(second, 'exposure');
        await second.locator('#home-intro').fill(intro);
        await first.getByRole('button', { name: '초안 저장', exact: true }).click();
        await first.getByText('초안을 저장했습니다.', { exact: false }).first().waitFor();
        await second.getByRole('button', { name: '초안 저장', exact: true }).click();
        await second.getByRole('heading', { name: '최신 초안이 달라졌습니다' }).waitFor();
        await second.getByRole('button', { name: '최신 초안 확인', exact: true }).click();
        await second.getByRole('button', { name: '내 변경을 최신 초안에 적용' }).click();
        // The merge is confirmed in place (one grammar for irreversible
        // commands), so the operator presses the confirming button.
        await second.getByRole('button', { name: '내 변경 유지하기', exact: true }).click();
        await second.getByText(/저장 대상으로 준비했습니다/).first().waitFor();
        await openStudioPanel(second, 'text');
        const mergedTitle = await second.locator('#home-hero-title').inputValue();
        await openStudioPanel(second, 'exposure');
        if (mergedTitle !== title || await second.locator('#home-intro').inputValue() !== intro) throw new Error('two-tab merge discarded a disjoint field');
        await second.getByRole('button', { name: '초안 저장', exact: true }).click();
        await second.getByText('초안을 저장했습니다.', { exact: false }).first().waitFor();
        const current = (await readBootstrap(helpers, baseUrl, extended.ownerCookie)).workspaces[eventId].pageExperience;
        if (current.draft.homeStyle.heroTitle !== title || current.draft.intro !== intro) throw new Error(`merged fields not persisted: ${JSON.stringify({ title: current.draft.homeStyle.heroTitle, intro: current.draft.intro })}`);
        await second.locator('#home-intro').scrollIntoViewIfNeeded();
        await second.screenshot({ path: path.join(CAPTURE_DIR, 'theme-two-tab-merge-phone.png') });
      } finally {
        await first.close();
        await second.close();
        await context.close();
      }
    });

    // Phase E — lose the RESPONSE AFTER a real commit. Unchanged retries
    // replay the same receipt; edits bind a new intent and must not replay
    // the earlier payload. The stale version then conflicts honestly.
    await check('theme/save-conflict-publish', async () => {
      const context = await newContext({ viewport: { width: 1280, height: 900 } });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      const saveIds = [];
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/page`, { waitUntil: 'networkidle', timeout: 30000 });
        await openStudioPanel(page, 'exposure');
        await page.locator('#home-intro').waitFor({ state: 'visible', timeout: 15000 });
        const committed = `통합 감사 확정 소개 ${Date.now()}`;
        await page.locator('#home-intro').fill(committed);
        await page.getByRole('button', { name: '초안 저장', exact: true }).click();
        await page.getByText('초안을 저장했습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        const live = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
        const draftVersion = live.workspaces[eventId].pageExperience.draftVersion;
        // Labeled response-loss injection: route.fetch really commits first,
        // then only the browser-visible response becomes 502 (never fake 200).
        let injectOnce = true;
        await page.route('**/api/events/*/commands', async (route) => {
          const request = route.request();
          let body = null;
          try { body = JSON.parse(request.postData() || 'null'); } catch { /* non-JSON passes through */ }
          if (injectOnce && body && body.command === 'attendee.page.save') {
            injectOnce = false;
            saveIds.push(body.commandId);
            const real = await route.fetch();
            if (real.status() !== 200) throw new Error(`save before response loss: ${real.status()}`);
            await route.fulfill({ status: 502, contentType: 'application/json', body: '{}' });
            return;
          }
          if (body && (body.command === 'attendee.page.save' || body.command === 'attendee.page.publish-reviewed')) {
            saveIds.push(body.commandId);
          }
          await route.continue();
        });
        const edited = `${committed} · 추가 편집`;
        await page.locator('#home-intro').fill(edited);
        await page.getByRole('button', { name: '초안 저장', exact: true }).click();
        await page.getByText('저장 응답을 확인하지 못했습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        if ((await page.locator('#home-intro').inputValue()) !== edited) {
          throw new Error('failed save overwrote the local edit');
        }
        // Unchanged retry must settle the already-committed same request.
        await page.getByRole('button', { name: '초안 저장', exact: true }).click();
        await page.getByText('초안을 저장했습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        if (saveIds.length < 2 || saveIds[0] !== saveIds[1]) {
          throw new Error(`unchanged retry must replay the receipt id (saw ${JSON.stringify(saveIds)})`);
        }
        // A second lost response followed by another edit must bind a NEW id.
        const second = `${edited} · 응답 유실`;
        await page.locator('#home-intro').fill(second);
        injectOnce = true;
        await page.getByRole('button', { name: '초안 저장', exact: true }).click();
        await page.getByText('저장 응답을 확인하지 못했습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        const finalEdit = `${second} · 보존할 새 입력`;
        await page.locator('#home-intro').fill(finalEdit);
        await page.getByRole('button', { name: '초안 저장', exact: true }).click();
        await page.getByRole('heading', { name: '최신 초안이 달라졌습니다' }).waitFor({ timeout: 15000 });
        if ((await page.locator('#home-intro').inputValue()) !== finalEdit) {
          throw new Error('conflict overwrote the local edit');
        }
        if (saveIds.length < 4 || saveIds[2] === saveIds[3]) {
          throw new Error(`changed payload reused an old receipt id (saw ${JSON.stringify(saveIds)})`);
        }
        await page.getByRole('button', { name: '최신 초안 확인', exact: true }).click();
        await page.getByRole('button', { name: '내 변경을 최신 초안에 적용' }).waitFor({ state: 'visible', timeout: 15000 });
        await page.getByRole('button', { name: '내 변경을 최신 초안에 적용' }).click();
        await page.getByRole('button', { name: '내 변경 유지하기', exact: true }).click();
        await page.getByText(/저장 대상으로 준비했습니다/).first().waitFor({ timeout: 15000 });
        if ((await page.locator('#home-intro').inputValue()) !== finalEdit) {
          throw new Error('apply-latest dropped the local edit');
        }
        await page.unroute('**/api/events/*/commands');
        await page.getByRole('button', { name: '초안 저장', exact: true }).click();
        await page.getByText('초안을 저장했습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        await (await studioReview(page)).getByRole('button', { name: '게시하기', exact: true }).click();
        await page.getByText('게시했습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        const published = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
        const experience = published.workspaces[eventId].pageExperience;
        if (experience.published.intro !== finalEdit) {
          throw new Error('published intro is not the applied local edit');
        }
        if (!(experience.draftVersion >= draftVersion + 2)) {
          throw new Error(`draft version did not advance (saw ${experience.draftVersion})`);
        }
        await saveShot(page, 'theme-conflict-publish.png');
      } finally {
        await page.unroute('**/api/events/*/commands').catch(() => {});
        await page.close();
        await context.close();
      }
    });

    await auditLongListBoundaries({ fixture, extended, baseUrl, eventId, ownerSession, newContext, check, captureDir: CAPTURE_DIR });

    // Phase F — report print emits only the chosen saved snapshot: open the
    // saved report, stub window.print in the slide tab it opens and check that
    // only the slides print. Snapshot counts stay frozen after a real scan.
    await check('report/print-snapshot', () => onPage({}, async (page, go, context) => {
      const reportText = async () => {
        await reportBar(page).waitFor({ timeout: 10000 });
        return (await page.locator('#report-detail').innerText()).replace(/\s+/g, ' ');
      };
      await go('reports');
      const snapshotText = await reportText();
      if (!snapshotText.includes('통합 감사 결과')) throw new Error(`the saved report is not open: ${snapshotText.slice(0, 120)}`);
      // 2026-12-23: 「PDF 저장」 opens the saved report's slides in a new tab and prints that tab.
      await context.addInitScript(() => { window.print = () => { window.__printed = true; }; });
      const [deck] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'PDF 저장', exact: true }).click()]);
      await deck.waitForFunction(() => window.__printed === true, null, { timeout: 15000 });
      const seen = (await deck.getByRole('main', { name: '슬라이드' }).innerText()).replace(/\s+/g, ' ');
      // 2026-12-23: the slides head with the event, not the report's name; the tab is titled with the chosen report.
      const deckTitle = await deck.title();
      if (!deckTitle.includes('통합 감사 결과') || !seen.includes(eventName)) {
        throw new Error(`print deck missed the chosen snapshot (title ${JSON.stringify(deckTitle)}, saw ${JSON.stringify(seen.slice(0, 120))})`);
      }
      await deck.emulateMedia({ media: 'print' });
      const leaked = await deck.evaluate(() => [...document.querySelectorAll('button, a, nav, header, input')]
        .filter((node) => !node.closest('main[aria-label="슬라이드"]') && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
        .map((node) => (node.textContent || node.tagName).trim().slice(0, 40)));
      if (leaked.length) throw new Error(`print contains unselected page content: ${JSON.stringify(leaked)}`);
      await deck.screenshot({ path: path.join(CAPTURE_DIR, 'report-print-emulated.png'), fullPage: true });
      await deck.pdf({ path: path.join(CAPTURE_DIR, 'report-print-emulated.pdf'), preferCSSPageSize: true, printBackground: true });
      await deck.close();
      // A real check-in after publication must not move the frozen counts. The page says once, above the slides, that the numbers moved on.
      const scanTarget = (await nowInEvent()).participants.find((person) => person.name === '통합 확정 미입장');
      await run('check.scan', { deskId: fixture.deskId, ticket: scanTarget.ticket }, fixture.staff.cookie, `audit-assign-${fixture.suffix}`);
      await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
      const after = await reportText();
      const moved = page.locator('#report-detail').getByText('이 보고서를 만든 뒤 숫자가 바뀌었습니다.', { exact: false });
      await moved.waitFor({ timeout: 10000 });
      const told = (await moved.locator('xpath=ancestor-or-self::*[@role][1]').innerText()).replace(/\s+/g, ' ');
      if (after.replace(told, '').replace(/\s+/g, ' ') !== snapshotText) throw new Error('published snapshot moved after a real check-in');
    }));

    // Phase G — archived/ended availability mirrors the server: mutations
    // 409 through the real API, reads/exports stay available in the UI.
    await check('readonly/stage-gates', async () => {
      const live = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
      const refused = async (id, command, payload, label) => {
        const response = await helpers.requestJson(baseUrl, `/api/events/${id}/commands`, { method: 'POST', cookie: extended.ownerCookie, body: { commandId: commandId('console-audit'), command, payload } });
        if (response.status !== 409) throw new Error(`${label}: ${response.status}`);
      };
      await refused(extended.endedEventId, 'participant.status', { id: live.workspaces[extended.endedEventId].participants[0].id, status: 'CANCELLED' }, 'ENDED participant.status');
      await refused(extended.archivedEventId, 'notice.save', { title: '보관 후 쓰기', body: '거부되어야 함' }, 'ARCHIVED notice.save');
      await onPage({}, async (page) => {
        const see = async (id, suffix, sentence) => {
          await page.goto(`${baseUrl}/console/events/${encodeURIComponent(id)}${suffix}`, { waitUntil: 'networkidle', timeout: 30000 });
          await page.locator('main').getByText(sentence, { exact: false }).first().waitFor({ timeout: 15000 });
        };
        await see(extended.archivedEventId, '/participants', '보관한 행사라 볼 수만 있습니다. 내보내기는 할 수 있습니다.');
        if (!await page.locator('#roster-search').isVisible()) throw new Error('archived reads unavailable');
        if (await page.getByRole('button', { name: '참가자 추가', exact: true }).count() || await page.getByRole('checkbox').count()) throw new Error('the archived roster offers a write');
        await see(extended.archivedEventId, '/page', '보관한 행사라 볼 수만 있습니다.');
        const saves = page.getByRole('button', { name: '초안 저장', exact: true });
        if (await saves.count() && await saves.isEnabled()) throw new Error('archived save affordance is enabled');
        for (const [suffix, press] of [['/content', '[data-notice-write]'], ['/operations?setup=1', '[data-gate-add]'], ['/booths', '[data-booth-add]'], ['/live-board', '[data-live-board-create]'], ['/form', '[data-intake="open"]']]) {
          await see(extended.archivedEventId, suffix, '보관한 행사라 볼 수만 있습니다.');
          if (await page.locator(press).count()) throw new Error(`archived ${suffix} still offers ${press}`);
        }
        // An address that opens a window keeps the same promise.
        for (const suffix of ['/settings?open=basics', '/settings?open=look', '/settings?open=schedule', '/settings?open=venue', '/content?notice=new', '/live-board?make=1']) {
          await see(extended.archivedEventId, suffix, '보관한 행사라 볼 수만 있습니다.');
          await page.waitForTimeout(400);
          if (await page.locator('[aria-modal="true"]').count()) throw new Error(`archived ${suffix} opens a window`);
        }
        await see(extended.endedEventId, '/participants', '끝난 행사라 참가자를 바꿀 수 없습니다. 그룹 바꾸기와 내보내기는 할 수 있습니다.');
        await saveShot(page, 'readonly-ended.png');
      });
    });

    // Phases W1–W3 — one-question windows under a lost answer (assertLostAnswer): the write really commits, the browser never
    // hears it, the window says so and keeps the words, and the same press again ends with exactly one record.
    const stamp = Date.now();
    const goMessages = (page) => async () => {
      await (await menuRow(page, 'messages')).click();
      await page.waitForURL((url) => url.pathname === menuPath('messageCompose', eventId), { timeout: 15000 });
    };
    await check('writes/response-loss-client', () => onPage({}, async (page, go) => {
      const name = `유실 검증 고객사 ${stamp}`;
      const email = page.locator('#client-email');
      await assertLostAnswer(page, {
        label: 'writes/response-loss-client',
        goto: () => go('clients'),
        openWindow: () => page.getByRole('button', { name: '고객사 추가', exact: true }).first().click(),
        answer: async () => {
          await page.locator('#client-name').fill(name);
          await pressStep(page, 'name', '다음');
          await page.locator('#client-contact').fill('유실 담당');
          await pressStep(page, 'contact', '다음');
          await email.fill(`writeloss-${stamp}@example.test`);
          return { step: await atStep(page, 'email'), kept: async () => { if (await email.inputValue() !== `writeloss-${stamp}@example.test`) throw new Error('the typed address is gone'); } };
        },
        submitName: '고객사 추가',
        frozen: '#client-email',
        routePattern: '**/api/clients',
        matchRequest: (body) => body.name === name,
        failureText: '고객사가 추가됐는지 확인하지 못했습니다. 한 번 더 눌러도 두 번 추가되지 않습니다.',
        shot: 'writes-client-dialog-error.png',
        settled: async () => {
          await page.locator('[data-step-dialog]').waitFor({ state: 'detached', timeout: 20000 });
          await page.getByRole('list', { name: '고객사 목록' }).getByText(name).first().waitFor();
        },
        readRecords: async () => (await readBootstrap(helpers, baseUrl, extended.ownerCookie)).clients,
        isNewRecord: (client) => client?.name === name,
        leave: async () => {
          await page.locator('.desktop-side-nav a[href="/console"]').first().click();
          await page.waitForURL((url) => url.pathname === '/console', { timeout: 15000 });
        },
      });
    }));
    await check('writes/response-loss-notice', () => onPage({ width: 390 }, async (page, go) => {
      const title = `유실 검증 공지 ${stamp}`;
      const words = '응답 유실 재시도 검증 본문입니다.';
      const body = page.locator('#notice-body');
      await assertLostAnswer(page, {
        label: 'writes/response-loss-notice',
        goto: () => go('content'),
        openWindow: () => page.locator('[data-notice-write]').first().click(),
        answer: async () => {
          await (await atStep(page, 'notice-title')).getByLabel('공지 제목', { exact: true }).fill(title);
          await pressStep(page, 'notice-title', '다음');
          await body.click();
          await page.keyboard.type(words);
          return { step: await atStep(page, 'notice-body'), kept: async () => { if (!(await body.innerText()).includes(words)) throw new Error('the typed notice is gone'); } };
        },
        submitName: '다음',
        routePattern: '**/api/events/*/commands',
        matchRequest: (request) => request.command === 'notice.save' && request.payload?.title === title,
        failureText: '응답을 확인하지 못했습니다. 같은 버튼을 다시 누르면 같은 요청을 다시 보냅니다.',
        shot: 'writes-notice-dialog-error.png',
        settled: async () => {
          await atStep(page, 'where', 20000);
          await closeStep(page);
          await noticeRow(page, title).waitFor();
        },
        readRecords: async () => (await nowInEvent()).notices,
        isNewRecord: (notice) => notice?.title === title,
        leave: goMessages(page),
      });
    }));
    await check('writes/response-loss-gate', () => onPage({}, async (page, go) => {
      const name = `유실 검증 출입구 ${stamp}`;
      await assertLostAnswer(page, {
        label: 'writes/response-loss-gate',
        goto: () => go('gates'),
        openWindow: () => page.locator('[data-gate-add]').click(),
        answer: async () => {
          await (await atStep(page, 'name')).getByLabel('출입구 이름', { exact: true }).fill(name);
          await pressStep(page, 'name', '다음');
          await (await atStep(page, 'action')).locator('[data-choice="IN"]').click();
          const step = await atStep(page, 'all');
          return { step, kept: () => step.getByRole('button', { name: new RegExp(name) }).waitFor() };
        },
        submitName: '추가하기',
        routePattern: '**/api/events/*/commands',
        matchRequest: (body) => body.command === 'desk.save' && body.payload?.name === name,
        failureText: '응답을 확인하지 못했습니다. 같은 버튼을 다시 누르면 같은 요청을 다시 보냅니다.',
        shot: 'writes-gate-dialog-error.png',
        settled: async () => {
          await page.locator('[data-step-dialog]').waitFor({ state: 'detached', timeout: 20000 });
          await page.locator('li[data-row]').filter({ hasText: name }).waitFor();
        },
        readRecords: async () => (await nowInEvent()).desks,
        isNewRecord: (desk) => desk?.name === name,
        leave: goMessages(page),
      });
    }));

    // Editing an entrance is a real operator need (typo or direction fixes after creation): each answer saves by
    // itself, a new name keeps it receiving, and turning 입장 into 퇴장 asks first and then stops it.
    await check('ops/gate-edit', () => onPage({}, async (page, go) => {
      const name = `편집 검증 출입구 ${stamp}`;
      const deskOf = async (wanted) => (await nowInEvent()).desks.find((desk) => desk.name === wanted);
      const added = (await run('desk.save', { name, action: 'IN', mode: 'desk', open: true })).desk;
      await go('gates');
      const row = page.locator(`[data-row="${added.id}"]`);
      await pickMenu(row, '고치기');
      await (await atStep(page, 'all')).getByRole('button', { name: /^이름/ }).click();
      const field = (await atStep(page, 'name')).getByLabel('출입구 이름', { exact: true });
      if (await field.inputValue() !== name) throw new Error('the name question lost the current name');
      await field.fill(`${name} 수정`);
      await pressStep(page, 'name', '바꾸기');
      const list = await atStep(page, 'all');
      await list.getByRole('button', { name: new RegExp(`${name} 수정`) }).waitFor();
      const renamed = await deskOf(`${name} 수정`);
      if (!renamed || renamed.id !== added.id || renamed.action !== 'IN' || renamed.open !== true) throw new Error(`the new name changed something else: ${JSON.stringify(renamed)}`);
      await list.getByRole('button', { name: /^받는 것/ }).click();
      await (await atStep(page, 'action')).locator('[data-choice="OUT"]').click();
      const turn = await atStep(page, 'turn');
      if ((await deskOf(`${name} 수정`)).action !== 'IN') throw new Error('the direction changed before it was confirmed');
      await turn.getByRole('button', { name: '바꾸기', exact: true }).click();
      await (await atStep(page, 'all')).getByRole('button', { name: /^받는 것 ?퇴장/ }).waitFor();
      await closeStep(page);
      const turned = await deskOf(`${name} 수정`);
      if (turned.action !== 'OUT' || turned.open !== false) throw new Error(`gate update mismatch: ${JSON.stringify(turned)}`);
      await row.getByText('멈춤', { exact: true }).waitFor();
      await row.getByRole('button', { name: `${name} 수정 다시 받기`, exact: true }).waitFor();
      ensureCaptureDir(path.join(CAPTURE_DIR, 'ops'));
      await saveShot(page, 'ops/gate-edit.png');
    }));
    // The participant map is the published version only; saving a draft used
    // to look done. The page says which of the two participants see, at every step, and its three buttons fit a phone.
    await check('ops/map-draft-publish', () => onPage({ width: 390 }, async (page, go) => {
      const mapPicture = path.join(CAPTURE_DIR, 'ops-map-fixture.png');
      fs.writeFileSync(mapPicture, Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKUlEQVR4nO3NMQEAAAjDMMC/52ECvlRA00nqs3m9AwAAAAAAAAAAgMMWx/EDPS4YA2MAAAAASUVORK5CYII=',
        'base64'
      ), { mode: 0o600 });
      const says = (text) => page.locator('main header').getByText(text, { exact: true }).waitFor({ timeout: 15000 });
      const fits = async (when) => {
        for (const width of [360, 390]) {
          await page.setViewportSize({ width, height: 844 });
          const box = await overflow(page);
          if (box.scrollWidth > box.innerWidth + 1) throw new Error(`${when}@${width}: horizontal overflow ${box.scrollWidth}px`);
          const cut = await page.locator('main h1').evaluate((node) => node.scrollWidth > node.clientWidth + 1 || node.getClientRects().length > 1 || node.getBoundingClientRect().height > 60);
          if (cut) throw new Error(`${when}@${width}: the buttons cut the title`);
        }
      };
      // The booth map has its own page (/booths/map); the address it had inside 현장 운영 is carried there.
      await page.goto(`${baseUrl}${eventPath}/operations#ops-booth-map`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForURL((url) => url.pathname === menuPath('boothsMap', eventId), { timeout: 15000 });
      await assertConsoleScreen(page, screenOf('boothsMap'), eventId, eventName);
      await page.locator('[data-map-do="picture"]').click();
      const picture = await atStep(page, 'picture');
      // A sandboxed browser may not share the host's /tmp namespace.
      await picture.locator('input[type="file"]').setInputFiles({
        name: 'ops-map-fixture.png', mimeType: 'image/png', buffer: fs.readFileSync(mapPicture),
      });
      await picture.getByRole('button', { name: '이 그림으로 하기', exact: true }).click();
      await page.locator('[data-booth-map]').waitFor({ timeout: 15000 });
      await says('아직 참가자 휴대폰에 나오지 않습니다.');
      if ((await nowInEvent()).boothMap?.published) throw new Error('uploading a picture already published the map');
      const place = async (press) => {
        await page.locator(`[data-booth-map] [data-row="${extended.boothId}"]`).getByRole('button').click();
        const step = await atStep(page, `place-${extended.boothId}`);
        const spot = await step.locator('[data-map-picture]').boundingBox();
        await page.mouse.click(spot.x + spot.width * press, spot.y + spot.height * press);
        await step.getByRole('button', { name: '이 자리로 정하기', exact: true }).click();
        // The first round walks on to the next booth without a place; the rest can wait.
        await step.waitFor({ state: 'detached', timeout: 15000 });
        if (await page.locator('[data-step-dialog]').count()) await page.getByRole('button', { name: '나머지는 나중에', exact: true }).click();
        await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
      };
      await place(0.4);
      await fits('draft map');
      await page.locator('[data-map-do="publish"]').click();
      await page.locator('[data-step-dialog]').getByRole('button', { name: '게시하기', exact: true }).click();
      await page.locator('[data-step-dialog]').waitFor({ state: 'detached', timeout: 15000 });
      await says('참가자 휴대폰의 「행사 안내」에 나오는 중입니다.');
      await fits('published map');
      const first = (await nowInEvent()).boothMap.published;
      if (!first?.version || first.points.length < 1) throw new Error(`booth map not published in API state: ${JSON.stringify(first)}`);
      await place(0.7);
      await says('바꾼 내용이 아직 참가자 휴대폰에 나오지 않습니다.');
      if ((await nowInEvent()).boothMap.published.version !== first.version) throw new Error('moving a booth changed the published map');
      await fits('changed map');
      // Three buttons beside a phone title are too many: only the one to press now stays outside.
      await page.locator('main header [data-row-menu]').click();
      const others = await page.getByRole('menuitem').allInnerTexts();
      if (others.join() !== '배치도 바꾸기,게시 내리기') throw new Error(`the map menu offers ${others.join()}`);
      await page.keyboard.press('Escape');
      await page.getByRole('menuitem').first().waitFor({ state: 'hidden' });
      ensureCaptureDir(path.join(CAPTURE_DIR, 'ops'));
      await saveShot(page, 'ops/map-changed.png');
    }));

    // Two older screens are reached by saved addresses only. While they exist they must stay honest: the draw names the server's pool
    // rule (currently inside: an approved participant who has entered and not left) and what is still missing before it can run, and the
    // event list still leads to it.
    await check('draws/target-condition-copy', () => onPage({}, async (page, go) => {
      await go('draws');
      // Master-detail: choose the program's stage row, then read its stage card.
      await page.getByRole('button', { name: /통합 감사 럭키드로우 프로그램/ }).first().click();
      const program = page.locator('section[aria-label="무대"]');
      await program.getByRole('heading', { name: '통합 감사 럭키드로우 프로그램' }).waitFor({ timeout: 10000 });
      if (!await program.getByText('지금 입장 중인 승인 참가자 전체 대상', { exact: false }).count()) {
        throw new Error('draw target condition does not name the currently-inside requirement');
      }
      await page.getByText(/실행 전제:/).first().waitFor({ timeout: 10000 });
      ensureCaptureDir(path.join(CAPTURE_DIR, 'draws'));
      await saveShot(page, 'draws/target-condition.png');
    }));
    await check('programs/draw-link', () => onPage({}, async (page, go) => {
      await go('programs');
      // Only the opened row is shown, so choose the draw program's row first; its link reads 「무대에서 …」.
      const drawRow = page.getByRole('button', { name: /통합 감사 럭키드로우 프로그램/ }).first();
      if (await drawRow.count()) await drawRow.click();
      const link = page.getByRole('link', { name: /^무대에서 / }).first();
      if (!await link.count() || !(await link.getAttribute('href')).includes('/draws')) throw new Error('programs list does not link to the draws screen');
    }));

    // The look of one event (owner, 2026-12-29): the window behind the card's ⋯ writes that event only, never offers words nobody could
    // read, says so when another look was saved first, and the venue TV and the phones then show exactly what was chosen.
    await check('live/event-look', () => onPage({}, async (page, go, context) => {
      const title = `꾸미기 검증 투표 ${stamp}`, wheelName = `꾸미기 검증 룰렛 ${stamp}`;
      const looks = async () => (await nowInEvent()).liveStyle;
      const paint = async (moduleId, style) => run('live.style.save', { scope: 'program', moduleId, expectedRevision: (await looks())?.revision || 0, style });
      const poll = (await run('module.save', { type: 'poll', title, options: ['가', '나'], pollStyle: 'bar' })).module;
      await run('module.status', { id: poll.id, status: 'OPEN' });
      await run('roulette.config.save-reviewed', { create: true, expectedVersion: 0, name: wheelName, status: 'DRAFT', prizes: [{ id: '', label: '합성 기념품', quantity: 3, noReward: false }] });
      const wheel = (await nowInEvent()).roulettes.find((item) => item.name === wheelName);
      const openLook = async (name) => {
        await go('liveBoard');
        await pickMenu(page.locator('[data-board-card]').filter({ hasText: name }), '화면 꾸미기');
        return atStep(page, 'event-look');
      };
      const swatch = (look, group, name) => look.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true });
      /** 그 자리에 실제로 칠해진 바탕색. */
      const behind = (target, x, y) => target.evaluate(([left, top]) => {
        for (let node = document.elementFromPoint(left, top); node; node = node.parentElement) {
          const color = getComputedStyle(node).backgroundColor;
          if (!/^rgba\(.*, 0\)$|^transparent$/.test(color)) return color;
        }
        return 'none';
      }, [x, y]);

      let look = await openLook(title);
      await swatch(look, '배경', '보라').click();
      if (!await swatch(look, '글자색', '흰색').count() && !await swatch(look, '글자색', '연노랑').count()) throw new Error('no readable words offered on purple');
      if (await swatch(look, '글자색', '벽돌색').count() || await swatch(look, '글자색', '검정').count()) throw new Error('words nobody can read on purple are offered');
      await look.getByLabel('안내 글', { exact: true }).fill('휴대폰으로 골라 주세요');
      await paint(`roulette:${wheel.id}`, { bgColor: '#cde7ff' });
      await look.getByRole('button', { name: '저장', exact: true }).click();
      await look.getByText(/그사이 다른 곳에서/).waitFor();
      if ((await looks()).programs[poll.id]) throw new Error('a look saved elsewhere was written over without a word');
      await look.getByRole('button', { name: '저장', exact: true }).click();
      await look.waitFor({ state: 'detached' });
      const kept = (await looks()).programs;
      if (kept[poll.id]?.bgColor !== '#5a1e7a' || kept[poll.id]?.guide !== '휴대폰으로 골라 주세요' || kept[`roulette:${wheel.id}`]?.bgColor !== '#cde7ff') throw new Error(`the look was not kept as chosen: ${JSON.stringify(kept)}`);

      look = await openLook(wheelName);
      if (await swatch(look, '배경', '하늘색').getAttribute('aria-pressed') !== 'true') throw new Error('the window does not show the look that is in use');
      await swatch(look, '돌림판', '초록').click();
      await look.getByLabel('돌리는 버튼의 글', { exact: true }).fill('행운!');
      ensureCaptureDir(path.join(CAPTURE_DIR, 'live'));
      await saveShot(page, 'live/event-look.png');
      await look.getByRole('button', { name: '저장', exact: true }).click();
      await look.waitFor({ state: 'detached' });

      await run('display.set', { type: 'poll', moduleId: poll.id });
      const venue = await context.newPage();
      await venue.goto(`${baseUrl}/screen/${encodeURIComponent(fixture.slug)}`, { waitUntil: 'networkidle', timeout: 30000 });
      await venue.getByText('휴대폰으로 골라 주세요', { exact: true }).waitFor();
      const wall = await behind(venue, 4, 300);
      if (wall !== 'rgb(90, 30, 122)') throw new Error(`the TV does not wear the chosen background: ${wall}`);
      await saveShot(venue, 'live/event-look-tv.png');
      await run('display.set', { type: 'idle' });

      const opened = (await nowInEvent()).roulettes.find((item) => item.id === wheel.id);
      await run('roulette.config.save-reviewed', { id: wheel.id, expectedVersion: opened.version, status: 'OPEN' });
      const guest = (await nowInEvent()).participants.find((person) => person.status === 'APPROVED' && person.ticket);
      await onPage({ width: 390, session: null }, async (phone) => {
        await phone.goto(`${baseUrl}/event/${encodeURIComponent(fixture.slug)}/ticket?ticket=${encodeURIComponent(guest.ticket)}`, { waitUntil: 'networkidle', timeout: 30000 });
        await phone.goto(`${baseUrl}/event/${encodeURIComponent(fixture.slug)}/home?view=roulette&wheel=${encodeURIComponent(wheel.id)}&from=program`, { waitUntil: 'networkidle', timeout: 30000 });
        const start = phone.getByRole('button', { name: /^행운!/ });
        await start.waitFor();
        const card = await phone.getByRole('list', { name: '룰렛 경품 목록' }).evaluate((node) => {
          for (let at = node.parentElement; at; at = at.parentElement) { const color = getComputedStyle(at).backgroundColor; if (!/^rgba\(.*, 0\)$/.test(color)) return color; }
          return 'none';
        });
        if (card !== 'rgb(205, 231, 255)') throw new Error(`the phone does not wear the chosen background: ${card}`);
        const box = await overflow(phone);
        if (box.scrollWidth > box.innerWidth + 1) throw new Error(`the phone page is ${box.scrollWidth}px wide`);
        await saveShot(phone, 'live/event-look-phone.png');
      });

      // A removed event takes its look with it.
      await run('module.remove', { id: poll.id });
      const spun = (await nowInEvent()).roulettes.find((item) => item.id === wheel.id);
      await run('roulette.delete', { id: wheel.id, expectedVersion: spun.version });
      const left = Object.keys((await looks()).programs || {}).filter((key) => key === poll.id || key === `roulette:${wheel.id}`);
      if (left.length) throw new Error(`looks of removed events stayed: ${left.join(', ')}`);
    }));

    // The participant's own way to the stamps: 참가자 홈 → 프로그램 → 스탬프 투어.
    const openStampTour = async (page) => {
      await page.locator('nav[aria-label="참가 메뉴"]').getByRole('link', { name: /프로그램/ }).click();
      const row = page.locator('main a[href*="view=stamp"]');
      await row.waitFor({ state: 'visible', timeout: 15000 });
      await row.click();
    };

    // The SELF booth QR is scanned by the participant inside their own tab
    // (the ticket bearer never leaves it). Render the real staff QR, feed it
    // to Chromium as a fake camera and let jsQR decode it in the participant
    // screen; the decoded code goes through the same server-checked submit.
    await check('attendee/booth-scan-stamp', async () => {
      const qrShot = path.join(CAPTURE_DIR, 'attendee/booth-qr.png');
      const qrPadded = path.join(CAPTURE_DIR, 'attendee/booth-qr-padded.png');
      const qrVideo = path.join(CAPTURE_DIR, 'attendee/booth-qr.y4m');
      ensureCaptureDir(path.dirname(qrShot));
      const staffContext = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
      await staffContext.addCookies([{ name: 'etko_session', value: sessionValue(fixture.staff.cookie), httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const staffPage = await staffContext.newPage();
      try {
        await staffPage.goto(`${baseUrl}/staff/events/${encodeURIComponent(eventId)}`, { waitUntil: 'networkidle', timeout: 30000 });
        await staffPage.getByRole('group', { name: '업무 종류', exact: true }).getByRole('button', { name: '부스', exact: true }).click();
        await staffPage.locator('#staff-booth').selectOption(extended.boothId);
        const qr = staffPage.getByRole('img', { name: '통합 감사 부스 인증 QR', exact: true });
        await qr.waitFor({ timeout: 10000 });
        await qr.scrollIntoViewIfNeeded();
        const qrGraphic = qr.locator('svg').first();
        await qrGraphic.waitFor({ timeout: 10000 });
        await qrGraphic.screenshot({ path: qrShot });
        await saveShot(staffPage, 'attendee/booth-staff-qr.png');
      } finally {
        await staffPage.close();
        await staffContext.close();
      }
      // A quiet zone and nearest-neighbour upscale make the rendered SVG
      // decodable frame after frame; ffmpeg turns it into a fake camera feed.
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', qrShot,
        '-vf', 'scale=iw*3:ih*3:flags=neighbor,pad=iw+240:ih+240:120:120:color=white',
        '-frames:v', '1', qrPadded]);
      // yuv420p needs even dimensions: an odd frame size produces a video the
      // fake camera cannot open, and the scan would silently never decode.
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-i', qrPadded,
        '-vf', 'scale=600:600:flags=neighbor', '-t', '10', '-r', '10', '-pix_fmt', 'yuv420p', qrVideo]);
      const { chromium } = loadPlaywright();
      // Native Chromium sees CAPTURE_DIR directly. A sandboxed executable can
      // opt into a shared, browser-readable temporary media root. Only our
      // random directory/file is created there and it is removed on every exit.
      const mediaRoot = process.env.EVENTOUCH_CAMERA_MEDIA_ROOT;
      const mediaDir = mediaRoot ? fs.mkdtempSync(path.join(path.resolve(mediaRoot), 'eventouch-camera-')) : null;
      const cameraVideo = mediaDir ? path.join(mediaDir, 'booth-qr.y4m') : qrVideo;
      let scanBrowser;
      try {
        if (mediaDir) fs.copyFileSync(qrVideo, cameraVideo);
        scanBrowser = await chromium.launch({
          ...launchOptions(),
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-video-capture=${cameraVideo}`,
          ],
        });
        const context = await scanBrowser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
        const page = await context.newPage();
        page.on('pageerror', (error) => failures.push(`pageerror attendee scan: ${error.message}`));
        const state = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
        const person = state.workspaces[eventId].participants.find(
          (item) => item.inside === true && item.status === 'APPROVED'
        );
        if (!person || !person.ticket) throw new Error('no checked-in participant with a ticket for stamping');
        await page.goto(`${baseUrl}/event/${encodeURIComponent(fixture.slug)}/home?ticket=${encodeURIComponent(person.ticket)}`, { waitUntil: 'networkidle', timeout: 30000 });
        await openStampTour(page);
        await page.getByRole('button', { name: '부스 QR 스캔하기', exact: true }).click();
        await page.getByText(/인증을 기록했습니다/).first().waitFor({ timeout: 30000 });
        const after = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
        const visits = after.workspaces[eventId].visits.filter(
          (visit) => visit.boothId === extended.boothId && visit.participantId === person.id
        );
        if (visits.length !== 1) throw new Error(`expected 1 scanned booth visit, got ${visits.length}`);
        const boothRow = after.workspaces[eventId].booths.find((item) => item.id === extended.boothId);
        if (Number(boothRow.used) !== 1) throw new Error(`booth.used expected 1, got ${boothRow.used}`);
        await page.getByRole('dialog').getByText('스탬프를 획득하셨습니다.').waitFor({ timeout: 10000 });
        await saveShot(page, 'attendee/booth-scan-done.png');
        await context.close();
      } finally {
        if (scanBrowser) await scanBrowser.close();
        if (mediaDir) {
          if (fs.existsSync(cameraVideo)) fs.unlinkSync(cameraVideo);
          fs.rmdirSync(mediaDir);
        }
      }
    });

    // The manual code path stays for phones without a usable camera, and the
    // per-booth visit limit is enforced by the server, not the screen.
    await check('attendee/booth-self-stamp', async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      page.on('pageerror', (error) => failures.push(`pageerror attendee booth stamp: ${error.message}`));
      try {
        const state = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
        const person = state.workspaces[eventId].participants.find(
          (item) => item.inside === true && item.status === 'APPROVED'
        );
        if (!person || !person.ticket) throw new Error('no checked-in participant with a ticket for stamping');
        const ticketHome = `${baseUrl}/event/${encodeURIComponent(fixture.slug)}/home?ticket=${encodeURIComponent(person.ticket)}`;
        const openStamp = async () => {
          await page.goto(ticketHome, { waitUntil: 'networkidle', timeout: 30000 });
          await openStampTour(page);
        };
        const field = page.getByLabel('부스 코드', { exact: true });
        await openStamp();
        await page.getByRole('listitem').filter({ hasText: '통합 감사 부스 스탬프, 획득함' }).waitFor();
        await page.getByText(/지금 인증할 수 있는 부스가 없습니다/).waitFor();
        if (await field.count()) throw new Error('manual entry was offered when every booth was exhausted');

        const { booth: alternative } = await apiCommand(helpers, baseUrl, fixture.manager.cookie, eventId, 'booth.save', {
          name: '통합 감사 수동 인증 부스', status: 'OPEN', capacity: 0, limit: 1,
        });
        await openStamp();
        const submitCode = async (boothId) => {
          if (!await field.isVisible()) await page.getByText('코드로 입력하기').click();
          await field.fill(`ET:BOOTH:${eventId}:${boothId}`);
          const [response] = await Promise.all([
            page.waitForResponse(item => new URL(item.url()).pathname === `/api/events/${eventId}/commands` &&
              item.request().method() === 'POST' && item.request().postDataJSON().command === 'booth.visit'),
            page.getByRole('button', { name: '인증하기', exact: true }).click(),
          ]);
          return response;
        };
        const duplicate = await submitCode(extended.boothId);
        if (duplicate.status() !== 409 || (await duplicate.json()).code !== 'BOOTH_LIMIT_REACHED') {
          throw new Error('the server must refuse a typed code for the booth already stamped by camera');
        }
        const limitDialog = page.getByRole('dialog');
        await limitDialog.getByText('스탬프 횟수 초과').waitFor({ timeout: 15000 });
        await limitDialog.getByRole('button', { name: '확인' }).click();
        const after = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
        const visits = after.workspaces[eventId].visits.filter(
          (visit) => visit.boothId === extended.boothId && visit.participantId === person.id
        );
        if (visits.length !== 1) throw new Error(`expected the scan visit only, got ${visits.length}`);
        const boothRow = after.workspaces[eventId].booths.find((item) => item.id === extended.boothId);
        if (Number(boothRow.used) !== 1) throw new Error(`booth.used expected 1, got ${boothRow.used}`);
        await saveShot(page, 'attendee/booth-stamp-limit.png');
        const manual = await submitCode(alternative.id);
        if (manual.status() !== 201) throw new Error(`an available booth rejected manual entry: ${manual.status()}`);
        await page.getByRole('status').filter({ hasText: /인증을 기록했습니다/ }).waitFor();
        await page.getByRole('dialog').getByRole('button', { name: '확인' }).click();
        await page.getByText(/지금 인증할 수 있는 부스가 없습니다/).waitFor();
        const final = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
        const ownVisits = final.workspaces[eventId].visits.filter(visit => visit.participantId === person.id);
        if (ownVisits.length !== 2 || !ownVisits.some(visit => visit.boothId === alternative.id)) {
          throw new Error('expected one camera stamp and one manual stamp for two different booths');
        }
      } finally {
        await page.close();
        await context.close();
      }
    });
    await check('attendee/booth-stamp-needs-ticket', async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      page.on('pageerror', (error) => failures.push(`pageerror attendee booth ticket: ${error.message}`));
      try {
        await page.goto(`${baseUrl}/event/${encodeURIComponent(fixture.slug)}/home`, { waitUntil: 'networkidle', timeout: 30000 });
        // The program list is public, so the stamps open; what they need is said there. The 참여하기 list keeps the row closed.
        await openStampTour(page);
        await page.getByText('이 브라우저에서 티켓을 찾지 못했습니다.').first().waitFor({ timeout: 10000 });
        if (await page.getByRole('button', { name: '부스 QR 스캔하기', exact: true }).count()) throw new Error('scanning was offered without a ticket');
        await saveShot(page, 'attendee/booth-stamp-no-ticket-tour.png');
        await openPlayHub(page);
        await page.getByText('참여하려면 티켓을 확인해 주세요.').first().waitFor({ timeout: 10000 });
        const boothRow = page.getByRole('button', { name: /^스탬프 투어/ }).first();
        if (!await boothRow.isDisabled()) throw new Error('booth row is pressable without a ticket');
        if (!/티켓 필요/.test(await boothRow.innerText())) throw new Error('booth row does not say it needs a ticket');
        // The fixture forces SMS mock, so no recovery code can arrive and the
        // recover screen itself refuses: the dead-end link must stay hidden
        // while device + operator guidance reads on screen.
        await page.getByText('신청을 완료한 기기의 같은 브라우저에서 열어 주세요', { exact: false }).first().waitFor({ timeout: 10000 });
        if (await page.getByRole('link', { name: '내 티켓 찾기' }).count()) {
          throw new Error('recovery link shown where no code can arrive');
        }
        await page.getByRole('link', { name: '처음 신청하기' }).first().waitFor({ timeout: 5000 });
        await saveShot(page, 'attendee/booth-stamp-no-ticket.png');
      } finally {
        await page.close();
        await context.close();
      }
    });

    // A price without the payment feature is silently not charged. 행사 설정 A5 (owner decision 2026-11-15) removed the dead 참가비
    // field: neither the price nor a payment switch may come back, on the page or in any of its windows.
    await check('settings/no-price-field', () => onPage({}, async (page, go) => {
      await go('settings');
      const clean = async (where) => {
        const words = await page.locator('main, [aria-modal="true"]').allInnerTexts();
        if (/참가비|결제/.test(words.join(' '))) throw new Error(`${where}: a price or payment setting is back`);
      };
      await clean('settings');
      for (const part of ['basics', 'schedule', 'venue']) {
        await openPart(page, part);
        await clean(part);
        await closeStep(page);
      }
      await saveShot(page, 'settings/no-price.png');
    }));

    // What an operator must be told before a press that cannot be taken back or that leaves people out, each on its own screen.
    await check('operator/report-pending-note', () => onPage({}, async (page, go) => {
      const waiting = (await nowInEvent()).participants.filter((person) => person.status === 'PENDING').length;
      if (!waiting) throw new Error('nobody is waiting, so the note cannot be proved');
      await go('reports');
      const step = await startReportCreate(page);
      await step.getByText(`승인 대기 ${waiting}명은 확정되지 않은 채로 담깁니다.`, { exact: true }).waitFor({ timeout: 10000 });
      await saveShot(page, 'operator/report-pending-note.png');
      await closeStep(page);
    }));
    await check('operator/hidden-selection-scope', () => onPage({}, async (page, go) => {
      // Chosen people whom a search hides are counted on the bar, on the button and in the window that would change the rest.
      await go('participants');
      for (const name of ['통합 대기 하나', '통합 대기 둘']) await page.getByRole('checkbox', { name: `${name} 고르기`, exact: true }).check();
      await page.locator('#roster-search').fill('통합 대기 둘');
      await page.locator('#roster-selection-count').getByText('지금 보기에 1명 · 보기 밖 1명', { exact: true }).waitFor({ timeout: 10000 });
      await page.locator('[data-selection-bar]').getByRole('button', { name: '그룹 바꾸기 · 1명', exact: true }).click();
      const step = await atStep(page, 'group');
      await step.getByText('지금 보기에 없는 1명은 빼고 바꿉니다.', { exact: true }).waitFor();
      await saveShot(page, 'operator/group-scope.png');
      await closeStep(page);
    }));
    await check('operator/end-event-words', () => onPage({}, async (page, go) => {
      // Ending cannot be undone: the last window says so, lists what changes, and nothing has been sent on the way to it.
      await go('overview');
      const before = await nowInEvent();
      const { step } = await startStageTransition(page, '종료', { events: 'keep' });
      await step.getByText('종료하면 되돌릴 수 없습니다.', { exact: false }).waitFor();
      if (!await step.getByRole('list', { name: '종료하면 달라지는 것', exact: true }).getByRole('listitem').count()) throw new Error('the window does not list what ending changes');
      await saveShot(page, 'operator/end-event-words.png');
      await step.getByRole('button', { name: '취소', exact: true }).click();
      await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
      const after = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
      if (after.events.find((event) => event.id === eventId).stage !== 'LIVE') throw new Error('looking at the last window ended the event');
      if (JSON.stringify(inEvent(after).modules) !== JSON.stringify(before.modules)) throw new Error('walking to the last window changed the open events');
    }));

    // Rewards: a prize names its draw, and a company's prize is given to one of its people right in its row (no trip to the draw).
    await check('rewards/company-prize-recipient', async () => {
      const program = ((await nowInEvent()).drawPrograms || [])[0];
      if (!program) throw new Error('no draw program to draw from');
      await run('draw.program.save', { id: program.id, published: true });
      await run('draw.program.run', { id: program.id, count: 1 });
      // A company draw leaves the prize without a recipient: the row's one press asks who takes it.
      const companyProgram = (await run('draw.program.save', {
        name: '통합 감사 업체 추첨', quota: 1, moduleId: program.moduleId,
        eligibility: 'COMPANY', eligibleGroups: [], eligibleCompanies: [],
        overlap: 'NONE', prizeTiers: null, status: 'OPEN', published: true,
      })).program;
      await run('draw.program.run', { id: companyProgram.id, count: 1 });
      await onPage({}, async (page, go) => {
        await go('rewards');
        await page.locator('[data-reward]').filter({ hasText: '통합 감사 럭키드로우 프로그램' }).first().waitFor({ timeout: 10000 });
        const row = page.locator('[data-reward][data-state="pick"]').filter({ hasText: '통합 감사 업체 추첨' }).first();
        const id = await row.getAttribute('data-reward');
        await row.locator('[data-reward-press="pick"]').click();
        const person = (await atStep(page, 'pick')).locator('button[class*="choice"]').first();
        const name = (await person.locator('b').first().innerText()).trim();
        await person.click();
        await (await atStep(page, 'sure')).getByRole('button', { name: '정하기', exact: true }).click();
        // The person is standing there: the same window goes on to 「받아 갔나요?」, which may wait.
        await page.locator('[data-step-dialog]').getByRole('button', { name: '나중에 하기', exact: true }).click({ timeout: 15000 });
        await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
        await page.locator(`[data-reward="${id}"][data-state="hand"]`).filter({ hasText: name }).waitFor();
        const now = await nowInEvent();
        const prize = now.rewards.find((reward) => reward.id === id);
        const taker = now.participants.find((item) => item.id === prize?.participantId);
        if (taker?.name !== name) throw new Error(`the prize went to ${taker?.name ?? 'nobody'}, not to ${name}`);
        await saveShot(page, 'operator/rewards-company-recipient.png');
      });
    });

    // Adding one participant by hand is a working path of its own: no file,
    // no import wizard, and the record lands with a ticket.
    await check('operator/add-participant', () => onPage({}, async (page, go) => {
      await go('participants');
      await page.getByRole('button', { name: '참가자 추가', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '참가자 추가', exact: true });
      const name = `통합 감사 수동 ${stamp}`;
      const phone = `010${String(stamp).slice(-8)}`;
      await dialog.locator('#participant-add-name').fill(name);
      await dialog.locator('#participant-add-phone').fill(phone);
      await dialog.locator('#participant-add-company').fill('감사 업체 9');
      await dialog.locator('#participant-add-type').getByText('사전 등록', { exact: true }).click();
      await dialog.getByRole('button', { name: '등록', exact: true }).click();
      await dialog.waitFor({ state: 'detached', timeout: 15000 });
      await page.locator('#roster-search').fill(name);
      await page.locator('main').getByText(name, { exact: true }).first().waitFor({ timeout: 15000 });
      const created = (await nowInEvent()).participants.find((person) => person.name === name);
      if (!created) throw new Error('manually added participant is missing from the roster');
      if (created.phone !== phone) throw new Error('manual participant kept a different phone');
      if (created.status !== 'APPROVED') throw new Error(`manual participant status is ${created.status}`);
      if (created.registrationType !== 'PRE') throw new Error(`manual participant is ${created.registrationType}, not a pre-registration`);
      if (!created.ticket) throw new Error('manual participant got no ticket');
      await saveShot(page, 'operator/added-participant.png');
    }));

    // Bulk approval: one action settles a pile of waiting applications.
    await check('operator/bulk-approve', () => onPage({}, async (page, go) => {
      await go('participants', '?status=PENDING');
      const waiting = async () => (await nowInEvent()).participants.filter((person) => person.status === 'PENDING').length;
      const count = await waiting();
      if (count < 2) throw new Error(`expected several waiting participants, got ${count}`);
      for (const name of ['통합 대기 하나', '통합 대기 둘']) await page.getByRole('checkbox', { name: `${name} 고르기`, exact: true }).check();
      await page.locator('[data-selection-bar]').getByRole('button', { name: '승인 2명', exact: true }).click();
      await confirmAction(page, '승인');
      await page.getByText('2명의 참가를 승인했습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
      const left = await waiting();
      if (left !== count - 2) throw new Error(`bulk approval left ${left} waiting of ${count}`);
      await saveShot(page, 'operator/bulk-approve.png');
    }));

    await check('roles/mobile-global-navigation', async () => {
      for (const [role, cookie] of [['MANAGER', fixture.manager.cookie], ['STAFF', fixture.staff.cookie]]) {
        await onPage({ width: 360, height: 780, session: sessionValue(cookie) }, async (page) => {
          await page.goto(`${baseUrl}${eventPath}/participants`, { waitUntil: 'networkidle' });
          await waitForMarker(page, screenOf('participants').marker);
          const trigger = page.locator('.console-global-trigger');
          if (role === 'STAFF') {
            if (await trigger.count()) throw new Error('staff was offered an empty or unauthorized global menu');
          } else {
            await trigger.click();
            const menu = page.locator('#console-global-menu');
            await menu.waitFor({ state: 'visible', timeout: 10000 });
            // The phone menu carries the whole permitted map. The root escape stays first, and every other destination
            // must stay inside the accessible event — no cross-event leakage, no unauthorized org destinations.
            const links = menu.getByRole('link');
            if (await links.count() < 2 || (await links.first().innerText()).trim() !== '전체 행사') {
              throw new Error('manager global menu lost its list escape or event map');
            }
            for (const link of await links.all()) {
              const href = await link.getAttribute('href');
              if (href !== '/console' && !(href && href.startsWith(eventPath))) {
                throw new Error(`manager global destination escapes the permitted scope: ${href}`);
              }
            }
            if (!await menu.getByText('현재 행사', { exact: true }).count()) {
              throw new Error('manager global menu names no current event section');
            }
            for (const group of menuGroups()) {
              if (!await menu.getByRole('link', { name: group.label, exact: true }).count()) throw new Error(`manager global menu lost ${group.label}`);
            }
          }
          await page.screenshot({ path: path.join(CAPTURE_DIR, `phone-global-menu-${role.toLowerCase()}.png`) });
        });
      }
    });

    // Phase H — role visibility from the real session only: anonymous
    // bounces to login, an unassigned staffer gets the fail message with no
    // event read, assigned staff reads without mutating, and the manager
    // keeps its assignment workflows. Nothing is invented: the server stays
    // the permission authority (403 contract unchanged).
    await check('roles/visibility', async () => {
      const importButton = (page) => page.locator('#roster-import-open');
      const openRoster = (page, options) => page.goto(`${baseUrl}${eventPath}/participants`, { waitUntil: 'networkidle', timeout: 30000, ...options });
      await onPage({ session: null }, async (page) => {
        await openRoster(page, { waitUntil: 'domcontentloaded' });
        await page.waitForURL(/\/login/, { timeout: 15000 });
      });
      await onPage({ session: sessionValue(extended.outsiderCookie) }, async (page) => {
        await openRoster(page);
        await page.getByText('행사를 찾을 수 없거나 접근 권한이 없습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        if (await importButton(page).count()) throw new Error('unassigned staff was offered the import action');
      });
      await onPage({ session: sessionValue(fixture.staff.cookie) }, async (page) => {
        // Assigned staff reads participants but gets no write affordances: the
        // sentence says whom to ask, the search stays, and the import, adding,
        // group and bulk-selection controls do not exist.
        await openRoster(page);
        await page.getByText('이 계정은 볼 수만 있습니다. 명단을 바꾸려면 담당 운영자에게 권한을 요청하세요.', { exact: true }).waitFor({ timeout: 15000 });
        if (!await page.locator('#roster-search').isVisible()) throw new Error('assigned staff lost participant read access');
        if (await importButton(page).count()) throw new Error('assigned staff was offered the import action');
        if (await page.getByRole('button', { name: '참가자 추가', exact: true }).count()) throw new Error('assigned staff was offered the add action');
        if (await page.getByRole('checkbox', { name: / 고르기$/ }).count()) throw new Error('assigned staff was offered write-only bulk selection');
        await openPerson(page, '통합 확정 미입장');
        if (await page.getByRole('button', { name: /그룹/ }).count()) throw new Error('assigned staff was offered the group write');
        await saveShot(page, 'roles-staff-person.png');
        // The entrance settings stay readable and say why nothing can be pressed.
        await page.goto(`${baseUrl}${eventPath}/operations?setup=1`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.getByText('이 계정은 볼 수만 있습니다. 출입구를 바꾸려면 담당 운영자에게 권한을 요청하세요.', { exact: true }).waitFor({ timeout: 15000 });
        if (!await page.locator('li[data-row]').count()) throw new Error('assigned staff lost the entrance list');
        if (await page.locator('[data-gate-add]').count()) throw new Error('assigned staff was offered a new entrance');
        await saveShot(page, 'roles-staff-gates.png');
      });
      await onPage({ session: sessionValue(fixture.manager.cookie) }, async (page) => {
        await openRoster(page);
        await waitForMarker(page, screenOf('participants').marker);
        if (!await importButton(page).count()) throw new Error('assigned manager lost the import action');
        if (!await page.getByRole('checkbox', { name: / 고르기$/ }).count()) throw new Error('assigned manager lost bulk selection');
      });
    });
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (fixture) await fixture.close().catch((error) => failures.push(`fixture cleanup: ${error.message}`));
    fs.writeFileSync(path.join(CAPTURE_DIR, 'verification.json'), JSON.stringify({
      at: new Date().toISOString(), buildId: fs.readFileSync(path.join(__dirname, '../apps/web/.next/BUILD_ID'), 'utf8').trim(),
      partial: ONLY ? ONLY.source : null, viewports: VIEWPORTS, phases, failures, moderate,
    }, null, 2), { mode: 0o600 });
  }

  for (const line of moderate) process.stdout.write(`[console-audit] moderate: ${line}\n`);
  if (failures.length) {
    for (const line of failures) process.stderr.write(`[console-audit] FAIL: ${line}\n`);
    process.exitCode = 1;
    return;
  }
  if (ONLY) {
    // A partial run proves only what it ran. It must never be read as a pass.
    process.stderr.write(`[console-audit] 부분 실행: CONSOLE_AUDIT_ONLY=${ONLY.source}, ${phases.length}개 단계만 확인했습니다.\n`);
    process.exitCode = 3;
    return;
  }
  process.stdout.write(`[console-audit] console unification outcomes hold across ${SCREENS.length} pages\n`);
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`[console-audit] failed: ${error && error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { SCREENS, CAPTURE_DIR, extendFixtureSeed };
