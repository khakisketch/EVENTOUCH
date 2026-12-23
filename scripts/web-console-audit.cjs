'use strict';
const { openPlayHub } = require('./attendee-play-hub.cjs');
const { confirmAction, openMenuPage, menuTitle, pageTitle, chooseRadio, openSettingsBasics, openStudioPanel, openReportAnalysis, selectSavedReport, startReportCreate, startStageTransition } = require('./ui-journey-helpers.cjs');

// Permanent real-browser outcome audit for the console unification: every
// console menu renders inside the shared ConsolePage frame with one
// registry H1 and one compact event context, and the representative
// interactions behave against the real isolated API.
//
// Execution: serial, by main (`npm run web:console:audit` once wired).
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
const {  } = require('./audit-staff-direction.cjs');
const { rosterFilterPillName, rosterFilterValue, chooseRosterFilter, rosterFilterRadio } = require('./roster-filter-helpers.cjs');

const BLOCKING = new Set(['serious', 'critical']);
const CAPTURE_DIR = process.env.EVENTOUCH_CAPTURE_ROOT
  ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'console')
  : defaultCaptureDir(`console-unification-${runStamp()}`);
const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
];

// Titles come from the menu module (menuTitle: the row name is the screen's h1); the menu test pins the proposal's words.
const SCREENS = [
  { key: 'events', path: '/console', title: '행사', scope: 'organization', marker: { css: '#console-event-directory' } },
  { key: 'clients', path: '/console/clients', title: '고객사', scope: 'organization', marker: { css: '#client-list-heading' } },
  { key: 'team', path: '/console/team', title: '팀·권한', scope: 'organization', marker: { css: '#team-members' } },
  { key: 'overview', path: '/console/events/:id', title: menuTitle('overview'), scope: 'event', marker: { css: '#event-metrics-heading' } },
  { key: 'participants', path: '/console/events/:id/participants', title: menuTitle('participants'), scope: 'event', marker: { css: 'input[placeholder="이름·소속·연락처"]' } },
  { key: 'import', path: '/console/events/:id/participants/import', title: pageTitle('participantImport'), scope: 'event', marker: { css: '#participant-import-file-heading' } },
  { key: 'messages', path: '/console/events/:id/messages', title: menuTitle('messages'), scope: 'event', marker: { css: '#history-heading' } },
  { key: 'operations', path: '/console/events/:id/operations?setup=1', title: menuTitle('operations'), scope: 'event', marker: { css: '#ops-board, #ops-desks' } }, // 진행 중에는 데스크 보드가, 그 밖에는 1단계가 먼저 보인다
  { key: 'live', path: '/console/events/:id/live', title: menuTitle('live'), scope: 'event', marker: { css: '[data-live-room]' } },
  { key: 'programs', path: '/console/events/:id/programs', title: pageTitle('programs'), scope: 'event', marker: { css: '[data-create-event]' } },
  { key: 'draws', path: '/console/events/:id/draws', title: pageTitle('draws'), scope: 'event', marker: { css: 'section[aria-label="무대"]' } },
  { key: 'photos', path: '/console/events/:id/photos', title: menuTitle('photos'), scope: 'event', marker: { css: '#evidence-photo-sections' } },
  { key: 'content', path: '/console/events/:id/content', title: menuTitle('content'), scope: 'event', marker: { css: '#content-panel' } },
  { key: 'attendeePage', path: '/console/events/:id/page', title: menuTitle('attendeePage'), scope: 'event', marker: { css: '#theme-save-draft' } },
  { key: 'rewards', path: '/console/events/:id/rewards', title: pageTitle('rewards'), scope: 'event', marker: { role: 'region', name: '경품 지급 목록' } },
  { key: 'settings', path: '/console/events/:id/settings', title: menuTitle('settings'), scope: 'event', marker: { role: 'tab', name: '기본 정보' } },
  { key: 'reports', path: '/console/events/:id/reports', title: menuTitle('reports'), scope: 'event', marker: { role: 'tab', name: '보고서' } },
  { key: 'analysis', path: '/console/events/:id/analysis', title: menuTitle('analysis'), scope: 'event', marker: { css: '#period-preset-2' } },
];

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
  if (marker.css) {
    await page.locator(marker.css).first().waitFor({ state: 'visible', timeout });
  } else {
    await page.getByRole(marker.role, { name: marker.name }).first().waitFor({ state: 'visible', timeout });
  }
}

// 2026-12-23 (owner 시안): 「이벤트 만들기」 is a two-step chooser; 「내용 작성」 opens the create popup.
async function openNewProgram(page, kind) {
  await page.locator('[data-create-event]').first().click();
  await page.getByRole('button', { name: kind }).first().click();
  await page.getByRole('button', { name: /내용 작성 →$/ }).click();
}

// The shared frame contract: exactly one H1 with the registry title, the
// the phone-only event name on event scope (no breadcrumb), and one real loaded marker —
// ConsolePage renders the same shell for error states, so the H1 alone
// cannot prove the screen loaded.
async function assertConsoleScreen(page, screen, eventId, eventName) {
  if (screen.key === 'events') {
    // AF1 (owner 2026-12-14): the first console landing of a tab opens the sole 진행 중 event's overview instead of the list. The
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
  // Reopened 2026-11-25: the desk setup view is opened by ?setup=1 or any #ops- link, so a registry path may
  // carry a query. The route must match; the screen's loaded marker below proves which view opened.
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
  // 2026-12-22 (owner 시안): the overview's title is 「행사 홈」 like every other screen's; its description line is the date and place.
  if (h1Text !== screen.title) {
    throw new Error(`${screen.key}: H1 is ${JSON.stringify(h1Text)}, expected ${JSON.stringify(screen.title)}`);
  }
  // No legacy back row: the rail owns navigation, the frame owns context.
  if (await page.getByRole('link', { name: '← 운영 현황' }).count()) {
    throw new Error(`${screen.key}: legacy back row is present`);
  }
  // 2026-12-01: the 행사 / {name} breadcrumb is gone everywhere. Wide screens read the event in the rail;
  // phones (rail collapsed) keep the plain, non-link event name under the title (no date line, 2026-12-01).
  const breadcrumbCount = await page.getByRole('link', { name: `행사 / ${eventName}` }).count();
  if (breadcrumbCount !== 0) {
    throw new Error(`${screen.key}: the 행사 / event breadcrumb link must not render`);
  }
  const phoneName = page.locator('main [class*="pageMeta"]');
  const phoneNameCount = await phoneName.count();
  if (screen.key === 'overview') {
    // The overview draws no separate phone event-name line.
    if (phoneNameCount && await phoneName.first().isVisible()) throw new Error('overview: no separate event-name line above the title');
  } else if (screen.scope === 'event') {
    if (phoneNameCount !== 1) throw new Error(`${screen.key}: expected one phone event-name span, found ${phoneNameCount}`);
    const nameVisible = await phoneName.first().isVisible();
    const phone = (page.viewportSize()?.width ?? 1280) <= 768;
    if (nameVisible !== phone) {
      throw new Error(`${screen.key}: event name should be ${phone ? 'visible on phones' : 'hidden on wide screens'}`);
    }
    if (phone && !(await phoneName.first().innerText()).includes(eventName)) {
      throw new Error(`${screen.key}: phone event name does not show ${JSON.stringify(eventName)}`);
    }
    if (await phoneName.first().evaluate((node) => Boolean(node.closest('a')))) {
      throw new Error(`${screen.key}: phone event name must be plain text, not a link`);
    }
  }
  if (screen.scope === 'organization' && phoneNameCount !== 0) {
    throw new Error(`${screen.key}: organization page must not render an event name line`);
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

// Shared lost-response writer for the centralized write dialogs (clients,
// notices, desks): the first matching mutation really commits through
// route.fetch() — asserted 2xx, never a fake 200 — and only the browser's
// copy of the response is replaced with a 502. The shared dialog must show
// the alert with entered values intact and stay open; the unchanged retry
// must close the dialog and land exactly one new record with the same
// command id. A sidebar navigation afterwards must not confirm (pending
// refs cleared — no false guard). Loaded markers gate entry: the normal H1
// alone never suffices.
async function assertResponseLossRetry(page, helpers, baseUrl, eventId, eventName, {
  label, screen, openName, fields, submitName, routePattern,
  matchRequest, failureText, dialogShot, readRecords, isNewRecord,
  guardSelector, guardPathname, hubSelector, hubPathname, retryName = submitName, expectFrozen = false,
  // inline: an editor that opens in place instead of a dialog (공지·안내). It has no Escape dismissal;
  // success is its save notice rather than the dialog closing.
  inline = null,
  // Reopened 2026-11-24: a hash that opens a folded section (진행 중 설정 2단계) before the first click.
  hash = '',
}) {
  await page.goto(`${baseUrl}${screenPath(screen, eventId)}${hash}`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(800);
  await assertConsoleScreen(page, screen, eventId, eventName);
  const before = await readRecords();
  await page.getByRole('button', { name: openName }).first().click();
  const dialog = inline ? page.locator(inline.container) : page.getByRole('dialog');
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  for (const field of fields) await page.locator(field.selector).fill(field.value);
  if (!inline) {
  // Exactly one owner asks about discarding a dirty dialog. Accepting the
  // shared Escape gate must not call another confirming onClose handler.
  const discardPrompts = [];
  const acceptDiscard = async (confirm) => {
    discardPrompts.push(confirm.message());
    await confirm.accept();
  };
  page.on('dialog', acceptDiscard);
  try {
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached', timeout: 10000 });
    if (discardPrompts.length !== 1) throw new Error(`${label}: dirty dismissal asked ${discardPrompts.length} times, expected once`);
  } finally {
    page.off('dialog', acceptDiscard);
  }
  await page.getByRole('button', { name: openName }).first().click();
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  for (const field of fields) await page.locator(field.selector).fill(field.value);
  }
  const seenIds = [];
  let injected = false;
  let liveFailure = null;
  await page.route(routePattern, async (route) => {
    const request = route.request();
    let body = null;
    try {
      body = JSON.parse(request.postData() || 'null');
    } catch {
      await route.continue();
      return;
    }
    if (!body || !matchRequest(body)) {
      await route.continue();
      return;
    }
    seenIds.push(body.commandId);
    if (!injected) {
      injected = true;
      const live = await route.fetch();
      const status = live.status();
      await live.text().catch(() => '');
      if (status < 200 || status >= 300) {
        liveFailure = status;
        await route.fulfill({ response: live });
        return;
      }
      await route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: '응답 유실 검증' }) });
      return;
    }
    await route.continue();
  });
  try {
    await dialog.getByRole('button', { name: submitName, exact: true }).click();
    try {
      await dialog.getByText(failureText, { exact: false }).first().waitFor({ timeout: 15000 });
    } catch (waitError) {
      // The route handler runs off the submit: a non-2xx live commit means
      // there was nothing to lose, so report that instead of a bare timeout.
      if (liveFailure !== null) throw new Error(`${label}: live commit failed with ${liveFailure}; refusing to inject loss`);
      throw waitError;
    }
    for (const field of fields) {
      // A rich editor (contenteditable) has no inputValue; read its text instead.
      const actual = await page.locator(field.selector).evaluate((element) => 'value' in element ? element.value : element.innerText.trim());
      if (actual !== field.value) throw new Error(`${label}: lost response overwrote ${field.selector}`);
      if (expectFrozen && await page.locator(field.selector).evaluate((element) => 'value' in element ? !element.matches(':disabled') && !element.readOnly : element.isContentEditable)) throw new Error(`${label}: unresolved input must stay frozen`);
    }
    if (!await dialog.isVisible()) throw new Error(`${label}: editor closed on the lost response`);
    // Capture the actual error-state dialog as-is: no scroll reset, which
    // would move the fixed overlay's backdrop relative to the viewport.
    await page.screenshot({ path: path.join(CAPTURE_DIR, dialogShot) });
    await dialog.getByRole('button', { name: retryName, exact: true }).click();
    if (inline) await page.getByText(inline.doneText, { exact: false }).first().waitFor({ timeout: 15000 });
    else await dialog.waitFor({ state: 'detached', timeout: 15000 });
  } finally {
    await page.unroute(routePattern).catch(() => {});
  }
  const after = await readRecords();
  const fresh = after.filter(isNewRecord);
  if (after.length !== before.length + 1 || fresh.length !== 1) {
    throw new Error(`${label}: expected exactly one new record (${before.length} -> ${after.length}, ${fresh.length} matching)`);
  }
  if (seenIds.length < 2 || seenIds[0] !== seenIds[1]) {
    throw new Error(`${label}: unchanged retry must replay the receipt id (saw ${JSON.stringify(seenIds)})`);
  }
  // No false guard after the settled write: the pending refs cleared.
  let unexpectedConfirm = null;
  page.on('dialog', async (confirm) => {
    unexpectedConfirm = confirm.message();
    await confirm.dismiss();
  });
  // Hub rail: a collapsed hub renders no sublink, and the phone rail is
  // gone entirely, so reach the destination the way an operator does —
  // through the hub header on desktop, through the menu on phones. The
  // dialog listener above stays attached, so a false guard on the
  // intermediate step fails the phase exactly like one on the last step.
  if (hubSelector && hubPathname && !(await page.locator(guardSelector).first().isVisible().catch(() => false))) {
    if (await page.locator('.desktop-side-nav').isVisible()) {
      await page.locator(hubSelector).first().click();
      await page.waitForFunction(
        (expected) => window.location.pathname === expected || window.location.pathname.endsWith(expected),
        hubPathname,
        { timeout: 15000 },
      );
    } else {
      await page.locator('.console-global-trigger').click();
      await page.locator('#console-global-menu').waitFor({ state: 'visible', timeout: 10000 });
    }
  }
  if (guardPathname.endsWith('/messages')) await openMenuPage(page, 'messages');
  await page.locator(guardSelector).first().click();
  await page.waitForTimeout(800);
  if (unexpectedConfirm !== null) {
    throw new Error(`${label}: unexpected draft confirm after settled write (${JSON.stringify(unexpectedConfirm)})`);
  }
  // AF1 (owner 2026-12-14): the first landing of a tab on the list opens the sole 진행 중 event's overview, so a guard that
  // leaves for /console may arrive at that overview instead of the list. Both are the guard's destination, with no draft confirm.
  const arrivals = guardPathname === '/console' ? ['/console', `/console/events/${eventId}`] : [guardPathname];
  await page.waitForFunction(
    (expected) => expected.some((path) => window.location.pathname === path || window.location.pathname.endsWith(path)),
    arrivals,
    { timeout: 15000 },
  );
  const landed = new URL(page.url()).pathname;
  if (!arrivals.some((path) => landed === path || landed.endsWith(path))) {
    throw new Error(`${label}: guard navigation landed on ${page.url()}`);
  }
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
  const check = async (label, fn) => {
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

    browser = await launchBrowser();
    const newContext = async (options) => {
      const context = await browser.newContext(options);
      context.on('page', (page) => page.on('pageerror', (error) => failures.push(`pageerror ${new URL(page.url()).pathname}: ${error.message}`)));
      return context;
    };

    // Phase A — all 17 menus, both viewports: one H1, context, loaded
    // marker, common header geometry, no overflow, axe.
    const geometries = [];
    for (const viewport of VIEWPORTS) {
      const tag = `${viewport.width}x${viewport.height}`;
      const context = await newContext({ viewport });
      await context.addCookies([{
        name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl,
      }]);
      for (const screen of SCREENS) {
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
          if (screen.key === 'overview' && viewport.width === 1280) {
            // V3.3 (2026-12-02): each task is one full-row link (icon, name, judgment, count once, chevron);
            // the arrow sits inside the same 44px target as the text, and the queue has no gray card.
            const queue = page.locator(':is(section,[role="region"])[aria-labelledby="event-now-heading"]');
            const link = queue.locator('[data-task="approval"]').getByRole('link', { name: /^승인 대기.*\d+명$/ });
            const [box, textBox, arrowBox] = await Promise.all([
              link.boundingBox(),
              link.locator('strong').boundingBox(), // the count sits inside the label, left of the arrow
              link.locator('[class*="rowChevron"]').boundingBox(),
            ]);
            if (!box || !textBox || !arrowBox || box.height < 44 || textBox.x < box.x - 1 || arrowBox.x + arrowBox.width > box.x + box.width + 1 || arrowBox.x < textBox.x + textBox.width - 1) {
              throw new Error(`overview task link is not one row with its arrow: ${JSON.stringify({ box, textBox, arrowBox })}`);
            }
            const surface = await queue.evaluate((element) => getComputedStyle(element).backgroundColor);
            if (surface !== 'rgba(0, 0, 0, 0)') throw new Error(`live task band must not be a filled card: ${surface}`);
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
      }
      await context.close();
    }
    // The empty schedule is short Korean UI copy, not an unbreakable token.
    // Measure the painted glyph lines so it cannot end as "추가하세 / 요".
    for (const width of [320, 390]) {
      await check(`content-empty-wrap@${width}`, async () => {
        const context = await newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
        try {
          await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
          const page = await context.newPage();
          // v1.2: 타임테이블 is its own page (/content/program); its h2 names the content region.
          await page.goto(`${baseUrl}${screenPath(SCREENS.find((screen) => screen.key === 'content'), eventId)}/program`, { waitUntil: 'networkidle' });
          const programPanel = page.locator('#content-panel');
          if (await programPanel.getAttribute('aria-labelledby') !== 'content-tab-program') throw new Error('content region is not named by the program entry');
          await programPanel.waitFor({ state: 'visible' });
          const empty = programPanel.getByText('등록된 일정이 없습니다.', { exact: false });
          await empty.waitFor();
          const broken = await empty.evaluate((node) => {
            const range = document.createRange(), chars = [];
            const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
            let text;
            while ((text = walker.nextNode())) {
              for (let i = 0; i < text.data.length; i++) {
                range.setStart(text, i); range.setEnd(text, i + 1);
                const rect = range.getClientRects()[0];
                chars.push({ char: text.data[i], top: rect ? Math.round(rect.top) : null });
              }
            }
            return chars.flatMap((char, index) => {
              const previous = chars[index - 1];
              return previous && char.top !== null && previous.top !== null && char.top !== previous.top && /[가-힣]/.test(previous.char) && /[가-힣]/.test(char.char)
                ? [`${previous.char}/${char.char}`] : [];
            });
          });
          if (broken.length) throw new Error(`content empty copy breaks inside Korean words: ${JSON.stringify(broken)}`);
          await empty.scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(CAPTURE_DIR, `content-empty-${width}.png`) });
        } finally {
          await context.close();
        }
      });
    }
    // Keep the registration policy's real help text legible at the widths
    // operators use. Reading painted character positions catches breaks such
    // as "상 / 태" that page-level overflow checks cannot see.
    for (const width of [320, 390, 1280]) {
      await check(`settings-policy-wrap@${width}`, async () => {
        const context = await newContext({ viewport: { width, height: width === 1280 ? 900 : 844 }, reducedMotion: 'reduce' });
        try {
          await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
          const page = await context.newPage();
          // V3.3 (2026-12-02): the registration policy lives on 참가자 › 참가 접수 (it was in the 행사 설정 basics drawer).
          await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants/registration`, { waitUntil: 'networkidle' });
          await page.locator('#registration-band-title').waitFor({ state: 'visible', timeout: 15000 });
          // The policy fields (정원 · 재입장 · 연락처 인증) sit in the 「설정 변경」 drawer of 참가 접수 now; open it like an operator.
          await page.getByRole('button', { name: '설정 변경', exact: true }).click();
          const hint = page.getByText('인증번호는 신청자의 휴대전화로 발송됩니다.', { exact: false });
          await hint.waitFor();
          const broken = await hint.evaluate((node) => {
            const range = document.createRange(), chars = [];
            const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
            let text;
            while ((text = walker.nextNode())) {
              for (let i = 0; i < text.data.length; i++) {
                range.setStart(text, i); range.setEnd(text, i + 1);
                const rect = range.getClientRects()[0];
                chars.push({ char: text.data[i], top: rect ? Math.round(rect.top) : null });
              }
            }
            return chars.flatMap((char, index) => {
              const previous = chars[index - 1];
              return previous && char.top !== null && previous.top !== null && char.top !== previous.top && /[가-힣]/.test(previous.char) && /[가-힣]/.test(char.char)
                ? [`${previous.char}/${char.char}`] : [];
            });
          });
          if (broken.length) throw new Error(`registration policy copy breaks inside Korean words: ${JSON.stringify(broken)}`);
          const box = await overflow(page);
          if (box.scrollWidth > box.innerWidth + 1) throw new Error('registration policy causes horizontal overflow');
          await hint.scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(CAPTURE_DIR, `settings-policy-${width}.png`) });
        } finally {
          await context.close();
        }
      });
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

    // M2 (W8-W10 review): on phones (390, 320) the screens of one bundle draw their tab row at ONE y, and a direct visit that
    // waits 3s for the account and its data keeps the tab row (and the title) where the final screen puts them.
    for (const width of [390, 320]) {
      const BUNDLES = {
        // v1.2: the bundle switches are gone; the screens that still carry a switch are grouped by their row.
        // 참가자 현황 has no tab row on phones (the 기간 분석 link replaces it), so only the analysis screen carries one.
        [menuTitle('overview')]: ['analysis'],
        // 2026-12-22 (owner 시안): 경품 추첨 and 경품 지급 are separate menu rows with no tab row.
        [menuTitle('form')]: ['form', 'participants/registration'],
        [menuTitle('reports')]: ['reports'],
      };
      const SINGLE_TAB_SCREENS = ['programs', 'messages', 'settings'];
      const headerY = (page) => page.evaluate(() => {
        const header = document.querySelector('main h1')?.closest('header');
        if (!header) return null;
        // 행사 페이지 pages have no tab row in the header any more: their switch is the 「편집할 페이지」 index beside the content.
        const tabs = header.querySelector('[data-console-view-switch], [role="tablist"]') ?? document.querySelector('nav[aria-label="편집할 페이지"]');
        return { h1: Math.round(header.querySelector('h1').getBoundingClientRect().y * 10) / 10, tabs: tabs ? Math.round(tabs.getBoundingClientRect().y * 10) / 10 : null, busy: Boolean(document.querySelector('[aria-busy="true"]')) };
      });
      await check(`phone/bundle-tab-y@${width}`, async () => {
        const context = await newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
        await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
        const page = await context.newPage();
        try {
          for (const [bundle, screens] of Object.entries(BUNDLES)) {
            const ys = [];
            for (const screen of screens) {
              await page.goto(`${baseUrl}/console/events/${eventId}/${screen}`, { waitUntil: 'networkidle' });
              await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
              const y = await headerY(page);
              if (!y || y.tabs === null) throw new Error(`${bundle}/${screen}@${width}: no tab row in the header`);
              ys.push({ screen, ...y });
            }
            if (new Set(ys.map((item) => item.tabs)).size !== 1) throw new Error(`${bundle}@${width}: tab rows differ between screens: ${JSON.stringify(ys)}`);
          }
        } finally {
          await page.close();
          await context.close();
        }
      });
      await check(`phone/first-entry-motion@${width}`, async () => {
        const context = await newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
        await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
        try {
          for (const screen of [...Object.values(BUNDLES).flat(), ...SINGLE_TAB_SCREENS]) {
            const page = await context.newPage();
            // Every API answer takes 3s: the skeleton (account and role unknown) stays on screen, then the real screen arrives.
            await page.route('**/api/**', async (route) => { await new Promise((resolve) => setTimeout(resolve, 3000)); await route.continue().catch(() => {}); });
            try {
              page.goto(`${baseUrl}/console/events/${eventId}/${screen}`, { waitUntil: 'commit' }).catch(() => {});
              const started = Date.now();
              const seen = [];
              let settled = 0;
              while (Date.now() - started < 20000 && settled < 3) {
                const y = await headerY(page).catch(() => null);
                if (y) {
                  seen.push(y);
                  if (!y.busy && Date.now() - started > 3000) settled += 1;
                }
                await new Promise((resolve) => setTimeout(resolve, 150));
              }
              if (settled < 3) throw new Error(`${screen}@${width}: the screen never finished loading`);
              if (!seen.some((item) => item.busy)) throw new Error(`${screen}@${width}: the skeleton was never seen, so the check proved nothing`);
              if (new Set(seen.map((item) => item.tabs)).size !== 1 || new Set(seen.map((item) => item.h1)).size !== 1) {
                throw new Error(`${screen}@${width}: the header moved between the skeleton and the final screen: ${JSON.stringify([...new Set(seen.map((item) => `${item.h1}/${item.tabs}`))])}`);
              }
            } finally {
              await page.close();
            }
          }
        } finally {
          await context.close();
        }
      });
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
          await go('events');
          // Start from the whole directory: a stage filter chosen earlier in this tab may still be applied.
          await page.getByRole('group', { name: '진행 단계' }).getByRole('button', { name: /^전체/ }).click();
          // B2 shows the running event as the page's one card (개요 열기); its approvals are reached
          // through the overview queue. Other events keep the row follow-up.
          // Every running event is its own dark card (ids console-live-event, console-live-event-2, ...).
          const liveCard = page.locator('section[aria-labelledby^="console-live-event"]').filter({ has: page.getByRole('heading', { name: eventName }) });
          const liveIsAudited = await liveCard.count() > 0;
          if (liveIsAudited) {
            await liveCard.getByRole('link', { name: /개요 열기/ }).click();
            await page.waitForURL((url) => url.pathname === `/console/events/${eventId}`);
            const queue = page.locator('[data-task="approval"]').getByRole('link', { name: /^승인 대기.*\d+명$/ });
            await queue.focus();
          } else {
            const card = page.locator('main article').filter({ has: page.getByRole('heading', { name: eventName }) });
            await card.getByRole('link', { name: new RegExp(`^${eventName} 승인 대기 \\d+명 처리$`) }).focus();
          }
          await page.keyboard.press('Enter');
          await page.waitForURL((url) => url.pathname === `/console/events/${eventId}/participants` && url.searchParams.get('status') === 'PENDING');
          await assertConsoleScreen(page, SCREENS.find((item) => item.key === 'participants'), eventId, eventName);
          if (await page.getByRole('group', { name: '빠른 상태 보기', exact: true }).getByRole('button', { name: /^승인 대기/ }).getAttribute('aria-pressed') !== 'true') throw new Error('card queue did not apply its pending filter');
          await go('events');
          // A2: duplication lives in the create dialog, not on cards. Open
          // it, switch to copy mode, take the stage-labeled source, then
          // cancel: the prefilled copy is discarded and focus returns to
          // the create entry.
          await page.getByRole('button', { name: '새 행사 만들기', exact: true }).click();
          const createDialog = page.getByRole('dialog');
          await createDialog.waitFor({ state: 'visible' });
          await createDialog.getByText('기존 행사 복제', { exact: false }).click();
          await createDialog.locator('#create-source').selectOption({ value: eventId });
          if ((await createDialog.locator('#create-name').inputValue()) !== `${eventName} 복사본`) throw new Error('dialog source select did not prefill the copy');
          if (!/행사 복제/.test(await createDialog.innerText())) throw new Error('dialog did not enter duplicate mode');
          await createDialog.getByRole('button', { name: '취소', exact: true }).click();
          await createDialog.waitFor({ state: 'detached' });
          if ((await page.evaluate(() => document.activeElement && document.activeElement.textContent)) !== '새 행사 만들기') throw new Error('dialog cancel did not return focus to the create entry');
          await (liveIsAudited ? liveCard.getByRole('link', { name: /개요 열기/ }) : page.locator('main article').filter({ has: page.getByRole('heading', { name: eventName }) }).locator('a').first()).click();
          await page.waitForURL((url) => url.pathname === `/console/events/${eventId}`);
          await assertConsoleScreen(page, SCREENS.find((item) => item.key === 'overview'), eventId, eventName);
          if (!await page.locator('#event-metrics-heading').isVisible()) throw new Error('event statistics no longer reachable from identity');
          await go('events');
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
          await go('settings');
          await openSettingsBasics(page);
          const value = await page.locator('#set-name').inputValue();
          await page.locator('#set-name').fill(`${value} 미저장`);
          // Basics edit in a modal drawer; close it (the draft stays, the card says 저장 안 됨) before the menu.
          const closeBasics = async () => { await page.keyboard.press('Escape'); await page.getByRole('dialog', { name: '기본 정보' }).waitFor({ state: 'hidden' }); };
          await closeBasics();
          await trigger.click();
          // Event screens carry no 고객사 / 팀·권한 in the menu (V3.3 V13): the guarded leave goes through the 「← 전체 행사」 link.
          const rejected = page.waitForEvent('dialog');
          const rejectClick = menu.getByRole('link', { name: '전체 행사', exact: true }).click();
          const rejectDialog = await rejected;
          const guardMessage = rejectDialog.message();
          await rejectDialog.dismiss();
          await rejectClick;
          if (!guardMessage.includes('저장하지 않은 행사 설정 변경')) throw new Error(`unexpected settings draft guard: ${JSON.stringify(guardMessage)}`);
          if (!new URL(page.url()).pathname.endsWith('/settings') || !await menu.isVisible()) throw new Error('cancelled leave left the page or closed the menu');
          await shot('global-menu-guard-cancel');
          await page.keyboard.press('Escape');
          await menu.waitFor({ state: 'hidden' });
          await openSettingsBasics(page);
          if (await page.locator('#set-name').inputValue() !== `${value} 미저장`) throw new Error('cancelled leave discarded the settings draft');
          await closeBasics();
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
          const toggle = page.locator('#roster-filter-toggle');
          if (await toggle.getAttribute('aria-expanded') !== 'false') throw new Error('clean roster filters not collapsed');
          if (await page.locator('#roster-advanced-filters').isVisible()) throw new Error('advanced filters consume clean first screen');
          const first = await page.locator('main li').first().boundingBox();
          if (!first || first.y > 600) throw new Error(`roster starts too late: ${first?.y}px`);
          await shot('participants');
          const selected = page.getByRole('checkbox', { name: '통합 확정 미입장 선택' });
          await selected.check();
          await toggle.click();
          await rosterFilterRadio(page, 'attendance', 'INSIDE').check();
          await toggle.click();
          if (!(await rosterFilterPillName(page)).includes('1개 적용 중')) throw new Error('collapsed active filter hidden');
          await toggle.click();
          await page.locator('#roster-filter-reset').click();
          if (!await selected.isChecked()) throw new Error('filter reset discarded selection');
          const download = page.waitForEvent('download');
          await page.getByRole('button', { name: /CSV 내보내기/ }).click();
          if (!(await download).suggestedFilename().endsWith('.csv')) throw new Error('CSV no longer downloads');
          // 2026-11-24: 상태는 탭이 맡는다(필터 안의 상태 선택은 없다). 패널을 여는 딥링크는 출입·그룹·티켓 조건이다.
          await go('participants', '?attendance=NOT_ENTERED');
          // 2026-12-02 (W12): 필터 카드는 목록 위에 겹쳐 뜨므로 딥링크로는 열지 않는다. 알약이 적용된 필터를 말하고, 열면 그 칩이 눌려 있다.
          if (await toggle.getAttribute('aria-expanded') !== 'false' || await page.locator('#roster-advanced-filters').isVisible() || !(await rosterFilterPillName(page)).includes('1개 적용 중')) throw new Error('attendance deep link does not show its filter on the pill');
          await toggle.click();
          if (!await rosterFilterRadio(page, 'attendance', 'NOT_ENTERED').isChecked()) throw new Error('attendance deep link chip is not selected');
          await toggle.click();
          await go('participants', '?status=PENDING');
          if (await page.getByRole('group', { name: '빠른 상태 보기', exact: true }).getByRole('button', { name: /^승인 대기/ }).getAttribute('aria-pressed') !== 'true') throw new Error('pending deep link does not press its status tab');
          await shot('participants-filtered');
        });
        await check(`phone/section-destinations@${width}`, async () => {
          // Each confirmed screen has its own navigator: draws a stage list, content a kind tablist;
          // operations is one board with no section switch. Every target stays on screen and 44px tall.
          for (const [key, selector] of [['draws', 'button[aria-pressed]']]) {
            await go(key);
            const links = page.locator(selector);
            if (!await links.count()) throw new Error(`${key}: no section links`);
            for (const link of await links.all()) {
              if (!await link.isVisible()) continue;
              const box = await link.boundingBox();
              if (!box || box.x < 0 || box.x + box.width > width + 1 || box.height < 44) throw new Error(`${key}: clipped or undersized ${await link.innerText()}`);
            }
            await shot(key);
          }
          await go('operations');
          await shot('operations');
          // The old #content-venue anchor now picks the 장소 entry of the 행사 안내 index, whose panel must sit below the sticky rail.
          await page.goto(`${baseUrl}${screenPath(SCREENS.find((item) => item.key === 'content'), eventId)}/venue`, { waitUntil: 'networkidle' });
          const target = await page.locator('#content-panel').boundingBox();
          const rail = await page.locator('.console-sidebar').boundingBox();
          if (!target || !rail || target.y < rail.y + rail.height - 1) throw new Error('content panel covered by sticky rail');
          await shot('anchor');
          // Settings is one workbench page (not tab nav): the event card
          // and the two work panels are always visible, basics editing opens
          // a drawer, and the section anchors keep deep links.
          await go('settings');
          // Reopened 2026-12-01: 행사 단계 is one folded line after the features; open it before measuring the zone.
          // Reopened 2026-12-02 (V3.3 V35): three tabs show one zone at a time; choosing 진행 단계 also opens the stage fold.
          // 진행 단계 is no longer a settings tab (owner 2026-12-14): the overview's card is measured below instead.
          for (const [name, id, tab] of [['기본 정보', 'panel-settings-basics', '기본 정보'], ['사용 기능', 'panel-settings-features', '운영 기능']]) {
            await page.getByRole('tab', { name: tab, exact: true }).click();
            const section = page.locator(`#${id}:visible`).first();
            if (!await section.count()) throw new Error(`settings: missing zone ${name}`);
            await section.scrollIntoViewIfNeeded();
            const box = await section.boundingBox();
            if (!box || box.x < 0 || box.x + box.width > width + 1) throw new Error(`settings: clipped zone ${name}`);
          }
          // The old 진행 단계 address (#settings-stage) lands on the overview's 「진행 단계」 card, which must fit the phone like the zones above.
          // A hash-only goto from /settings is a same-document jump (no remount, no redirect): arrive from another page like a saved bookmark does.
          await page.goto(`${baseUrl}/console/events/${eventId}/participants`, { waitUntil: 'networkidle' });
          await page.goto(`${baseUrl}/console/events/${eventId}/settings#settings-stage`, { waitUntil: 'networkidle' });
          await page.waitForURL((target) => target.pathname === `/console/events/${eventId}` && target.hash === '#event-stage', { timeout: 15000 });
          const stageCard = page.locator('section#event-stage');
          await stageCard.waitFor({ state: 'visible', timeout: 15000 });
          const stageBox = await stageCard.boundingBox();
          if (!stageBox || stageBox.x < 0 || stageBox.x + stageBox.width > width + 1) throw new Error('overview: clipped 진행 단계 card');
          await go('settings');
          // Basics editing opens a drawer with a 44px form.
          await page.getByRole('tab', { name: '기본 정보', exact: true }).click();
          await page.getByRole('button', { name: '수정', exact: true }).click();
          await page.locator('#set-name').waitFor({ state: 'visible', timeout: 15000 });
          const nameBox = await page.locator('#set-name').boundingBox();
          if (!nameBox || nameBox.height < 44) throw new Error('settings: basics name field undersized');
          await shot('settings');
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
    await check('overview/confirmed-not-entered', async () => {
      const context = await newContext({ viewport: { width: 1280, height: 900 } });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      try {
        // Reopened 2026-12-01: the live overview's entry card stands alone (no '미입장 명단 보기' link), so the not-entered roster is opened by its
        // shared deep link — the same address the roster's own 확정자 중 미입장 tab produces — and the filters, reload and selection are checked from there.
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants?status=APPROVED&attendance=NOT_ENTERED`, { waitUntil: 'networkidle', timeout: 30000 });
        await waitForMarker(page, SCREENS.find((screen) => screen.key === 'participants').marker);
        const live = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
        const people = live.workspaces[eventId].participants;
        const expected = people.filter((person) => person.status === 'APPROVED' && person.everIn !== true);
        if (!expected.length) throw new Error('seed has no never-entered approved people');
        if (expected.length >= people.length) throw new Error('subset is not a subset');
        const countText = (await page.locator('[role="status"]').filter({ hasText: /전체 \d+명/ }).first().innerText()).replace(/\s+/g, ' ');
        if (!countText.includes(`${expected.length}명 / 전체 ${people.length}명`)) {
          throw new Error(`filtered count is ${JSON.stringify(countText)}`);
        }
        // The status tab and the filter pill carry the deep link (the card stays closed), the attendance chip is pressed
        // once the card is opened, and the entered subset is genuinely absent while a never-entered name is present.
        const statusPressed = await page.getByRole('group', { name: '빠른 상태 보기', exact: true }).getByRole('button', { name: /^확정자 중 미입장/ }).getAttribute('aria-pressed');
        const attendanceValue = await rosterFilterValue(page, 'attendance');
        if (statusPressed !== 'true' || attendanceValue !== 'NOT_ENTERED') {
          throw new Error(`filters show not-entered tab pressed=${statusPressed} attendance=${attendanceValue}`);
        }
        if (!(await rosterFilterPillName(page)).includes('1개 적용 중')) throw new Error('the filter pill does not name the deep-link filter');
        await page.locator('#roster-filter-toggle').click();
        if (!await rosterFilterRadio(page, 'attendance', 'NOT_ENTERED').isChecked()) throw new Error('the attendance chip is not pressed for the deep-link filter');
        await page.locator('#roster-filter-toggle').click();
        if (await page.getByText('통합 확정 입장', { exact: false }).count()) {
          throw new Error('entered person leaks into the not-entered subset');
        }
        if (!await page.getByText('통합 확정 미입장', { exact: false }).count()) {
          throw new Error('never-entered person missing from the subset');
        }
        await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
        await waitForMarker(page, SCREENS.find((screen) => screen.key === 'participants').marker);
        if ((await page.getByRole('group', { name: '빠른 상태 보기', exact: true }).getByRole('button', { name: /^확정자 중 미입장/ }).getAttribute('aria-pressed')) !== 'true' ||
          (await rosterFilterValue(page, 'attendance')) !== 'NOT_ENTERED') {
          throw new Error('reload did not restore the shared deep-link filters');
        }
        // Selection survives a cross-filter excursion: check a row, filter
        // it away, come back — the choice is still there.
        await page.getByRole('checkbox', { name: '통합 확정 미입장 선택' }).check();
        await chooseRosterFilter(page, 'attendance', 'INSIDE');
        await page.locator('#roster-selection-count').getByText(/필터 밖 \d+명/, { exact: false }).first().waitFor({ timeout: 10000 });
        await chooseRosterFilter(page, 'attendance', 'NOT_ENTERED');
        if (!await page.getByRole('checkbox', { name: '통합 확정 미입장 선택' }).isChecked()) {
          throw new Error('selection did not survive the cross-filter excursion');
        }
        // Reset through the visible filters restores the full list and URL.
        await page.getByRole('group', { name: '빠른 상태 보기', exact: true }).getByRole('button', { name: /^전체/ }).click();
        await chooseRosterFilter(page, 'attendance', '');
        // Reopened 2026-12-01: the standing '전체 N명' line is gone; an unfiltered roster has an empty result count and the 전체 tab carries the total.
        const resetCount = (await page.locator('.participant-count').first().innerText()).replace(/\s+/g, ' ').trim();
        if (resetCount !== '') throw new Error(`reset roster still shows a result count ${JSON.stringify(resetCount)}`);
        const allTab = page.getByRole('group', { name: '빠른 상태 보기', exact: true }).getByRole('button', { name: /^전체 · \d+명/ });
        if (!(await allTab.getAttribute('aria-pressed') === 'true') || !(await allTab.innerText()).includes(String(people.length))) {
          throw new Error(`reset 전체 tab does not carry the total ${people.length}`);
        }
        // Filters replace the current entry rather than adding route visits:
        // Back still returns to the actual overview entry we came from.
        await page.goBack({ waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForURL(`${baseUrl}/console/events/${encodeURIComponent(eventId)}`, { timeout: 10000 });
        if (new URL(page.url()).pathname !== `/console/events/${encodeURIComponent(eventId)}`) {
          throw new Error(`back landed on ${page.url()}`);
        }
        await saveShot(page, 'overview-deep-link.png');
      } finally {
        await page.close();
        await context.close();
      }
    });

    // Phase C — shared draft guard, settings first (the success criterion):
    // a dirty #set-name followed by a real sidebar messages link confirms;
    // dismiss stays with the value preserved, accept navigates. The theme
    // surface gets the same treatment as an additional guarded workspace.
    // A missing confirm is a real failure, never rerouted to an easier page.
    // open: reveal the field (a drawer or studio panel); close: put a modal editor away before the
    // operator reaches the menu, keeping its draft.
    const assertDraftGuard = async (page, { fromPath, toSuffix, viaSuffix, inputSelector, draftValue, reasonFragment, open, close }) => {
      await page.goto(`${baseUrl}${fromPath}`, { waitUntil: 'networkidle', timeout: 30000 });
      if (open) await open(page);
      await page.locator(inputSelector).waitFor({ state: 'visible', timeout: 15000 });
      await page.locator(inputSelector).fill(draftValue);
      if (close) await close(page);
      const cancelNav = async (link) => {
        let dialogMessage = null;
        const handler = async (dialog) => {
          dialogMessage = dialog.message();
          await dialog.dismiss();
        };
        page.on('dialog', handler);
        try {
          await link.click();
          await page.waitForTimeout(800);
        } finally {
          page.removeAllListeners('dialog');
        }
        if (!dialogMessage || !dialogMessage.includes(reasonFragment)) {
          throw new Error(`cancel path: no draft confirm (saw ${JSON.stringify(dialogMessage)})`);
        }
        if (new URL(page.url()).pathname !== fromPath) {
          throw new Error(`cancel path: left the page to ${page.url()}`);
        }
        if (open) await open(page);
        if ((await page.locator(inputSelector).inputValue()) !== draftValue) {
          throw new Error('cancel path: draft input was not preserved');
        }
        if (close) await close(page);
      };
      const acceptNav = async (link, arrived) => {
        page.on('dialog', async (dialog) => dialog.accept());
        try {
          await Promise.all([
            page.waitForURL(arrived, { timeout: 15000 }),
            link.click(),
          ]);
        } finally {
          page.removeAllListeners('dialog');
        }
        return new URL(page.url()).pathname;
      };
      // 2026-12-22: side menu sections fold; open the one that holds the destination.
      if (toSuffix === '/messages') await openMenuPage(page, 'messages');
      const direct = page.locator(`.desktop-side-nav a[href$="${toSuffix}"]`);
      if (viaSuffix && (await direct.count()) === 0) {
        // Hub rail: the destination subpage only renders once its hub is
        // active, so the guard is exercised on the hub header first (same
        // confirm hook, same assertions), then the subpage is reached clean.
        const viaLink = page.locator(`.desktop-side-nav a[href$="${viaSuffix}"]`).first();
        await cancelNav(viaLink);
        const landedVia = await acceptNav(viaLink, new RegExp(`${viaSuffix.replace(/\//g, '\\/')}($|[?#])`));
        if (!landedVia.endsWith(viaSuffix)) throw new Error(`accept path: hub landed on ${landedVia}`);
        const targetLink = page.locator(`.desktop-side-nav a[href$="${toSuffix}"]`).first();
        await targetLink.click();
        await page.waitForFunction(
          (expected) => window.location.pathname === expected || window.location.pathname.endsWith(expected),
          toSuffix,
          { timeout: 15000 },
        );
        if (!new URL(page.url()).pathname.endsWith(toSuffix)) throw new Error(`hub path: landed on ${page.url()}`);
        return;
      }
      const targetLink = direct.first();
      await cancelNav(targetLink);
      const arrived = new RegExp(`${toSuffix.replace(/\//g, '\\/')}($|[?#])`);
      const landed = await acceptNav(targetLink, arrived);
      if (!landed.endsWith(toSuffix)) throw new Error(`accept path: landed on ${page.url()}`);
    };
    await check('guard/settings-dirty-navigate', async () => {
      const context = await newContext({ viewport: { width: 1280, height: 900 } });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      try {
        const settingsPath = `/console/events/${encodeURIComponent(eventId)}/settings`;
        await page.goto(`${baseUrl}${settingsPath}`, { waitUntil: 'networkidle', timeout: 30000 });
        await openSettingsBasics(page);
        const original = await page.locator('#set-name').inputValue();
        await assertDraftGuard(page, {
          // Basics edit in a drawer; closing it keeps the draft (the card shows 저장 안 됨).
          open: (target) => openSettingsBasics(target),
          close: async (target) => { await target.keyboard.press('Escape'); await target.getByRole('dialog', { name: '기본 정보' }).waitFor({ state: 'hidden' }); },
          fromPath: settingsPath,
          toSuffix: '/messages',
          viaSuffix: '/participants',
          inputSelector: '#set-name',
          draftValue: `${original} · 가드 검증`,
          reasonFragment: '저장하지 않은 행사 설정',
        });
      } finally {
        await page.close();
        await context.close();
      }
    });
    await check('guard/theme-dirty-navigate', async () => {
      const context = await newContext({ viewport: { width: 1280, height: 900 } });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      try {
        await assertDraftGuard(page, {
          fromPath: `/console/events/${encodeURIComponent(eventId)}/page`,
          toSuffix: '/messages',
          viaSuffix: '/participants',
          inputSelector: '#home-intro',
          open: (target) => openStudioPanel(target, 'exposure'),
          draftValue: `가드 검증 소개 ${Date.now()}`,
          reasonFragment: '저장하지 않은 변경',
        });
      } finally {
        await page.close();
        await context.close();
      }
    });

    // Phase D — shared create dialog: initial focus, tab loop, dirty
    // Escape confirm (dismiss preserves, accept closes + restores focus).
    await check('dialog/create-focus-loop', async () => {
      const context = await newContext({ viewport: { width: 1280, height: 900 } });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/programs`, { waitUntil: 'networkidle', timeout: 30000 });
        await openNewProgram(page, /^투표/);
        await page.locator('#program-title').waitFor({ state: 'visible', timeout: 10000 });
        if (await page.evaluate(() => document.activeElement && document.activeElement.id) !== 'program-title') {
          throw new Error('initial focus is not on the dialog title input');
        }
        for (let index = 0; index < 12; index += 1) {
          await page.keyboard.press('Tab');
        }
        const escaped = await page.evaluate(() => {
          const dialog = document.querySelector('[role="dialog"]');
          const active = document.activeElement;
          return !dialog || !(active instanceof Node && dialog.contains(active));
        });
        if (escaped) throw new Error('tab loop left the dialog');
        await page.locator('#program-title').fill('통합 감사 포커스 검증');
        let dialogMessage = null;
        page.on('dialog', async (dialog) => {
          dialogMessage = dialog.message();
          await dialog.dismiss();
        });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
        if (!dialogMessage || !dialogMessage.includes('작성 중인 콘텐츠 내용')) {
          throw new Error(`dirty Escape: no confirm (saw ${JSON.stringify(dialogMessage)})`);
        }
        if (!await page.locator('#program-title').isVisible()) throw new Error('dirty Escape dismiss closed the dialog');
        if ((await page.locator('#program-title').inputValue()) !== '통합 감사 포커스 검증') {
          throw new Error('dirty Escape dismiss dropped the draft');
        }
        page.removeAllListeners('dialog');
        page.on('dialog', async (dialog) => dialog.accept());
        await page.keyboard.press('Escape');
        await page.locator('#program-title').waitFor({ state: 'detached', timeout: 10000 });
        const restored = await page.evaluate(() => document.activeElement && document.activeElement.textContent);
        if (!String(restored || '').includes('이벤트 만들기')) {
          throw new Error('confirmed cancel did not restore focus to the opener');
        }
      } finally {
        await page.close();
        await context.close();
      }
    });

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
        await page.getByRole('button', { name: '변경 사항 검토', exact: true }).click();
        await page.getByRole('button', { name: '게시하기', exact: true }).click();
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
    await check('report/print-snapshot', async () => {
      const context = await newContext({ viewport: { width: 1280, height: 900 } });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/reports`, { waitUntil: 'networkidle', timeout: 30000 });
        await waitForMarker(page, SCREENS.find((screen) => screen.key === 'reports').marker);
        const openFirstReport = async (target) => {
          // Reports are tabs: switch to 보고서 if the close hub is showing, then pick the first report tab.
          // The saved reports are tabs inside the folded 「보고서 이력」; selectSavedReport opens that fold when the tab is hidden.
          if (!await target.getByRole('tablist', { name: '보고서 선택' }).count() && !await target.locator('summary').filter({ hasText: /^보고서 이력/ }).count()) await target.getByRole('tab', { name: '보고서', exact: true }).click();
          if (!await target.locator('#report-detail').isVisible().catch(() => false)) await selectSavedReport(target, /./);
          await target.locator('#report-detail').waitFor({ state: 'visible', timeout: 10000 });
        };
        await openFirstReport(page);
        const snapshotText = (await page.locator('#report-detail').innerText()).replace(/\s+/g, ' ');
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
        if (seen.includes('결과 분석')) throw new Error('print deck leaked the live analysis section');
        await deck.emulateMedia({ media: 'print' });
        const leaked = await deck.evaluate(() => [...document.querySelectorAll('button, a, nav, header, input')]
          .filter((node) => !node.closest('main[aria-label="슬라이드"]') && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
          .map((node) => (node.textContent || node.tagName).trim().slice(0, 40)));
        if (leaked.length) throw new Error(`print contains unselected page content: ${JSON.stringify(leaked)}`);
        await deck.screenshot({ path: path.join(CAPTURE_DIR, 'report-print-emulated.png'), fullPage: true });
        await deck.pdf({ path: path.join(CAPTURE_DIR, 'report-print-emulated.pdf'), preferCSSPageSize: true, printBackground: true });
        await deck.close();
        await page.emulateMedia({ media: 'screen' });
        // A real check-in after publication must not move the frozen counts.
        const scanTarget = (await readBootstrap(helpers, baseUrl, extended.ownerCookie))
          .workspaces[eventId].participants.find((person) => person.name === '통합 확정 미입장');
        await apiCommand(helpers, baseUrl, fixture.staff.cookie, eventId, 'check.scan', {
          deskId: fixture.deskId, ticket: scanTarget.ticket,
        }, `audit-assign-${fixture.suffix}`);
        await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
        await openFirstReport(page);
        const afterText = (await page.locator('#report-detail').innerText()).replace(/\s+/g, ' ');
        if (afterText !== snapshotText) throw new Error('published snapshot moved after a real check-in');
      } finally {
        await page.close();
        await context.close();
      }
    });

    // Phase G — archived/ended availability mirrors the server: mutations
    // 409 through the real API, reads/exports stay available in the UI.
    await check('readonly/stage-gates', async () => {
      const live = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
      const endedPerson = live.workspaces[extended.endedEventId].participants[0];
      const archivedPerson = live.workspaces[extended.archivedEventId].participants[0];
      const endedStatus = await helpers.requestJson(baseUrl, `/api/events/${extended.endedEventId}/commands`, {
        method: 'POST',
        cookie: extended.ownerCookie,
        body: { commandId: commandId('console-audit'), command: 'participant.status', payload: { id: endedPerson.id, status: 'CANCELLED' } },
      });
      if (endedStatus.status !== 409) throw new Error(`ENDED participant.status: ${endedStatus.status}`);
      const archivedNotice = await helpers.requestJson(baseUrl, `/api/events/${extended.archivedEventId}/commands`, {
        method: 'POST',
        cookie: extended.ownerCookie,
        body: { commandId: commandId('console-audit'), command: 'notice.save', payload: { title: '보관 후 쓰기', body: '거부되어야 함' } },
      });
      if (archivedNotice.status !== 409) throw new Error(`ARCHIVED notice.save: ${archivedNotice.status}`);
      const context = await newContext({ viewport: { width: 1280, height: 900 } });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(extended.archivedEventId)}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.getByText('보관된 행사는 변경할 수 없습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        if (!await page.locator('input[placeholder="이름·소속·연락처"]').count()) {
          throw new Error('archived reads unavailable');
        }
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(extended.archivedEventId)}/page`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.getByText('보관된 행사는 읽기 전용입니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        if (await page.getByRole('button', { name: '초안 저장', exact: true }).isEnabled()) {
          throw new Error('archived save affordance is enabled');
        }
        await page.goto(`${baseUrl}/console/events/${encodeURIComponent(extended.endedEventId)}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.getByText('종료된 행사는 참가자를 변경할 수 없습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        await saveShot(page, 'readonly-ended.png');
      } finally {
        await page.close();
        await context.close();
      }
    });

    // Phases W1–W3 — centralized write dialogs under a lost response: the
    // first mutation really commits (route.fetch, asserted 2xx) and only
    // the browser's copy is replaced with a 502. Shared-dialog alert,
    // intact inputs, open dialog; unchanged retry closes it with exactly
    // one new record on the same receipt id; settled writes guard nothing.
    const stamp = Date.now();
    const ownerCtxFor = async (viewport) => {
      const context = await browser.newContext({ viewport });
      await context.addCookies([{ name: 'etko_session', value: ownerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      return context;
    };
    await check('writes/response-loss-client', async () => {
      const clientName = `유실 검증 고객사 ${stamp}`;
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      try {
        await assertResponseLossRetry(page, helpers, baseUrl, eventId, eventName, {
          label: 'writes/response-loss-client',
          screen: SCREENS.find((screen) => screen.key === 'clients'),
          openName: '고객사 추가',
          fields: [
            { selector: '#client-name', value: clientName },
            { selector: '#client-contact', value: '유실 담당' },
            { selector: '#client-email', value: `writeloss-${stamp}@example.test` },
          ],
          submitName: '저장',
          routePattern: '**/api/clients',
          matchRequest: (body) => body && body.name === clientName,
          failureText: '저장 결과를 확인하지 못했습니다',
          retryName: '같은 요청 다시 시도',
          expectFrozen: true,
          dialogShot: 'writes-client-dialog-error.png',
          readRecords: async () => (await readBootstrap(helpers, baseUrl, extended.ownerCookie)).clients,
          isNewRecord: (client) => client && client.name === clientName,
          guardSelector: 'a[href="/console"]:visible',
          guardPathname: '/console',
        });
      } finally {
        await page.close();
        await context.close();
      }
    });
    await check('writes/response-loss-notice', async () => {
      const noticeTitle = `유실 검증 공지 ${stamp}`;
      const context = await ownerCtxFor({ width: 390, height: 844 });
      const page = await context.newPage();
      try {
        await assertResponseLossRetry(page, helpers, baseUrl, eventId, eventName, {
          label: 'writes/response-loss-notice',
          screen: SCREENS.find((screen) => screen.key === 'content'),
          openName: '공지 작성',
          fields: [
            { selector: '#content-notice-title', value: noticeTitle },
            { selector: '#content-notice-body', value: '응답 유실 재시도 검증 본문입니다.' },
          ],
          submitName: '초안 저장',
          routePattern: '**/api/events/*/commands',
          matchRequest: (body) => body && body.command === 'notice.save' && body.payload && body.payload.title === noticeTitle,
          failureText: '저장 결과를 확인하지 못했습니다',
          retryName: '같은 요청 다시 시도',
          expectFrozen: true,
          dialogShot: 'writes-notice-dialog-error.png',
          inline: { container: '#content-panel', doneText: /공지 초안을 저장했습니다|콘텐츠 변경이 반영된 것을 확인했습니다/ },
          readRecords: async () => (await readBootstrap(helpers, baseUrl, extended.ownerCookie)).workspaces[eventId].notices,
          isNewRecord: (notice) => notice && notice.title === noticeTitle,
          guardSelector: 'a[href$="/messages"]:visible',
          guardPathname: `/console/events/${encodeURIComponent(eventId)}/messages`,
          hubSelector: '.desktop-side-nav a.console-workspace-link[href*="/participants"]',
          hubPathname: `/console/events/${encodeURIComponent(eventId)}/participants`,
        });
      } finally {
        await page.close();
        await context.close();
      }
    });
    await check('writes/response-loss-desk', async () => {
      const deskName = `유실 검증 데스크 ${stamp}`;
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      try {
        await assertResponseLossRetry(page, helpers, baseUrl, eventId, eventName, {
          label: 'writes/response-loss-desk',
          screen: SCREENS.find((screen) => screen.key === 'operations'),
          openName: '데스크 추가',
          hash: '#ops-desks',
          fields: [{ selector: '#desk-name', value: deskName }],
          submitName: '데스크 저장',
          routePattern: '**/api/events/*/commands',
          matchRequest: (body) => body && body.command === 'desk.save' && body.payload && body.payload.name === deskName,
          failureText: '처리 결과를 확인하지 못했습니다',
          retryName: '같은 요청 다시 시도',
          expectFrozen: true,
          dialogShot: 'writes-desk-dialog-error.png',
          readRecords: async () => (await readBootstrap(helpers, baseUrl, extended.ownerCookie)).workspaces[eventId].desks,
          isNewRecord: (desk) => desk && desk.name === deskName,
          guardSelector: 'a[href$="/messages"]:visible',
          guardPathname: `/console/events/${encodeURIComponent(eventId)}/messages`,
          hubSelector: '.desktop-side-nav a.console-workspace-link[href*="/participants"]',
          hubPathname: `/console/events/${encodeURIComponent(eventId)}/participants`,
        });
      } finally {
        await page.close();
        await context.close();
      }
    });

    // Desk edit is a real operator need (typo/direction fixes after creation);
    // the dialog must reuse the existing desk.save update path, keep the
    // current open state, and require the server's direction confirmation.
    await check('ops/desk-edit', async () => {
      const deskName = `편집 검증 데스크 ${stamp}`;
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}/console/events/${eventId}/operations#ops-desks`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'operations'), eventId, eventName);
        await page.getByRole('button', { name: '데스크 추가' }).click();
        const addDialog = page.getByRole('dialog');
        await addDialog.locator('#desk-name').fill(deskName);
        await addDialog.getByRole('button', { name: '데스크 저장' }).click();
        const row = page.getByRole('listitem').filter({ hasText: deskName }).first();
        await row.waitFor({ timeout: 10000 });
        // A location row opens its detail dialog; 데스크 편집 lives there.
        const openDeskEdit = async (name) => {
          await page.getByRole('listitem').filter({ hasText: name }).first().getByRole('button').first().click();
          await page.getByRole('dialog').getByRole('button', { name: '데스크 편집', exact: true }).click();
        };
        await openDeskEdit(deskName);
        const editDialog = page.getByRole('dialog');
        if (!await editDialog.getByText('데스크 편집', { exact: true }).count()) throw new Error('edit dialog did not open in edit mode');
        if (await editDialog.locator('#desk-name').inputValue() !== deskName) throw new Error('edit dialog lost the desk name');
        await editDialog.locator('#desk-name').fill(`${deskName} 수정`);
        await chooseRadio(editDialog, 'desk-mode', 'tablet');
        if (await editDialog.locator('#desk-direction-confirm').count()) throw new Error('direction confirmation shown without a change');
        await editDialog.getByRole('button', { name: '데스크 저장' }).click();
        // 진행 중에는 보드 카드와 설정 목록 행이 같은 이름을 가진다. 방향·화면 방식·가동 문구는 목록 행에 있다.
        const edited = page.getByRole('listitem').filter({ hasText: `${deskName} 수정` }).filter({ has: page.locator('button[class*="locationOpen"]') }).first();
        await edited.waitFor({ timeout: 10000 });
        const editedText = await edited.innerText();
        if (!editedText.includes('태블릿') || !editedText.includes('가동 중')) throw new Error(`edit lost mode or open state: ${editedText}`);
        await openDeskEdit(`${deskName} 수정`);
        const directionDialog = page.getByRole('dialog');
        await chooseRadio(directionDialog, 'desk-action', 'OUT');
        if (!await directionDialog.locator('#desk-direction-confirm').isVisible()) throw new Error('direction change did not ask for confirmation');
        if (await directionDialog.getByRole('button', { name: '데스크 저장' }).isEnabled()) throw new Error('direction change saved without confirmation');
        // The checkbox's own label is the pressable target (a pseudo-element can lie over the box), so the confirmation is pressed through its label like a person would.
        await directionDialog.locator('label[for="desk-direction-confirm"]').click();
        if (!await directionDialog.locator('#desk-direction-confirm').isChecked()) throw new Error('direction confirmation did not check');
        await directionDialog.getByRole('button', { name: '데스크 저장' }).click();
        await page.waitForFunction(() => ![...document.querySelectorAll('[role="dialog"]')].some((element) => element instanceof HTMLElement && element.offsetParent !== null), null, { timeout: 10000 });
        const desks = (await readBootstrap(helpers, baseUrl, extended.ownerCookie)).workspaces[eventId].desks;
        const saved = desks.find((desk) => desk.name === `${deskName} 수정`);
        if (!saved || saved.action !== 'OUT' || saved.mode !== 'tablet' || saved.open !== false) {
          throw new Error(`desk update mismatch: ${JSON.stringify(saved)}`);
        }
        await saveShot(page, 'ops/desk-edit.png');
      } finally {
        await page.close();
        await context.close();
      }
    });
    // The participant map is the published version only; saving a draft used
    // to look done. The screen must separate 초안 저장 from 게시.
    await check('ops/map-draft-publish', async () => {
      const fixture = path.join(CAPTURE_DIR, 'ops-map-fixture.png');
      fs.writeFileSync(fixture, Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKUlEQVR4nO3NMQEAAAjDMMC/52ECvlRA00nqs3m9AwAAAAAAAAAAgMMWx/EDPS4YA2MAAAAASUVORK5CYII=',
        'base64'
      ), { mode: 0o600 });
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      try {
        // 2026-12-08 (X3): the booth map is on the 부스 tab (/booths), opened directly.
        await page.goto(`${baseUrl}/console/events/${eventId}/booths#ops-booth-map`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, { key: 'booths', path: '/console/events/:id/booths', title: menuTitle('booths'), scope: 'event', marker: { css: '#ops-booths' } }, eventId, eventName);
        if (!await page.locator('#ops-booth-map').count()) throw new Error('booth map section missing');
        // 현장 운영 is one board: the map section is on the page, folded.
        // Reopened 2026-11-24: the #ops-booth-map hash already unfolds the map (and the live setup fold), so click the summary only when it is still folded.
        const mapSection = page.locator('[data-workspace-section="ops-booth-map"]');
        if (!await mapSection.locator('input[type="file"]').isVisible()) await mapSection.locator('summary').click();
        // `headingId` labels the section; the file input lives inside it.
        // A sandboxed browser may not share the host's /tmp namespace.
        await page.locator('[data-workspace-section="ops-booth-map"] input[type="file"]').setInputFiles({
          name: 'ops-map-fixture.png', mimeType: 'image/png', buffer: fs.readFileSync(fixture),
        });
        const saveDraft = page.getByRole('button', { name: '초안 저장' });
        await saveDraft.waitFor({ timeout: 15000 });
        await page.getByRole('img', { name: '부스 배치도', exact: true }).evaluate((image) => image.decode());
        await saveDraft.click();
        await page.getByText('초안이 아직 게시되지 않았습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        await page.getByRole('button', { name: '게시', exact: true }).click();
        await confirmAction(page, '지도 게시');
        await page.getByText('초안이 아직 게시되지 않았습니다.', { exact: false }).first().waitFor({ state: 'detached', timeout: 15000 });
        if (!await page.getByText(/게시본 v\d+ · \d+개 위치/).first().isVisible()) throw new Error('published map hint missing after 게시');
        const workspace = (await readBootstrap(helpers, baseUrl, extended.ownerCookie)).workspaces[eventId];
        if (!workspace.boothMap?.published?.version) throw new Error('booth map not published in API state');
        await saveShot(page, 'ops/map-published.png');
      } finally {
        await page.close();
        await context.close();
      }
    });

    // The draw target condition must name the server pool rule (currently
    // inside: an approved participant who has entered and not left), and the
    // quizzes' grading rule must be stated where the result counts appear.
    await check('draws/target-condition-copy', async () => {
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}/console/events/${eventId}/draws`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'draws'), eventId, eventName);
        // Master-detail: choose the program's stage row, then read its stage card.
        await page.getByRole('button', { name: /통합 감사 럭키드로우 프로그램/ }).first().click();
        const program = page.locator('section[aria-label="무대"]');
        await program.getByRole('heading', { name: '통합 감사 럭키드로우 프로그램' }).waitFor({ timeout: 10000 });
        if (!await program.getByText('지금 입장 중인 승인 참가자 전체 대상', { exact: false }).count()) {
          throw new Error('draw target condition does not name the currently-inside requirement');
        }
        await saveShot(page, 'draws/target-condition.png');
      } finally {
        await page.close();
        await context.close();
      }
    });
    await check('programs/draw-link', async () => {
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}/console/events/${eventId}/programs`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'programs'), eventId, eventName);
        // Stage draws run on 추첨·투표; every draw-type row carries a link there. Since 2026-12-09 (작업판) only the opened row is
        // shown, so choose the draw program's row first; its link reads 「무대에서 …」.
        const drawRow = page.getByRole('button', { name: /통합 감사 럭키드로우 프로그램/ }).first();
        if (await drawRow.count()) await drawRow.click();
        const link = page.getByRole('link', { name: /^무대에서 (추첨 실행|투표 진행|룰렛 진행|준비·시작|결과 보기|보기|번호 (확인|배정))$/ }).first();
        if (!await link.count() || !(await link.getAttribute('href')).includes('/draws')) {
          throw new Error('programs list does not link to the draws screen');
        }
        await saveShot(page, 'programs/draw-link.png');
      } finally {
        await page.close();
        await context.close();
      }
    });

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
        await staffPage.getByRole('button', { name: '부스 인증', exact: true }).click();
        await staffPage.locator('#staff-booth').selectOption(extended.boothId);
        const qr = staffPage.getByRole('img', { name: /인증 QR/ });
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
        await openPlayHub(page); // 2026-12-01: 부스 인증은 홈의 참여하기 허브 안에 있다
        await page.getByRole('button', { name: /^스탬프 투어/ }).first().click();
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
          await openPlayHub(page); // 2026-12-01: 부스 인증은 홈의 참여하기 허브 안에 있다
        await page.getByRole('button', { name: /^스탬프 투어/ }).first().click();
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
        // 2026-12-01: 티켓이 없으면 허브의 부스 인증 행은 닫혀 있고(비활성), 안내는 허브 머리에서 말한다.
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

    // A price without the payment feature is silently not charged; the
    // settings screen has to say which side of that contract it is on.
    await check('settings/no-price-field', async () => {
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}/console/events/${eventId}/settings`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'settings'), eventId, eventName);
        // 행사 설정 A5 (owner decision 2026-11-15) removed the dead 참가비 field: neither the price input
        // nor a payment toggle may come back, in the board or in the basics drawer.
        await openSettingsBasics(page);
        if (await page.locator('#set-price').count()) throw new Error('removed price field rendered again');
        if (await page.getByLabel('결제', { exact: true }).count()) throw new Error('payment feature toggle still rendered');
        if (await page.getByText('이 시스템은 결제를 처리하지 않습니다', { exact: false }).count()) throw new Error('price hint rendered without a price field');
        await saveShot(page, 'settings/no-price.png');
      } finally {
        await page.close();
        await context.close();
      }
    });

    // Operator-side information batch: an agency operator must see the
    // approval backlog, the group-assignment scope, the draw prerequisites
    // and the stage-board selection state without combining other screens.
    await check('operator/information-batch', async () => {
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      page.on('pageerror', (error) => failures.push(`pageerror operator batch: ${error.message}`));
      try {
        // Reports: the approval backlog is visible, and creating a report
        // warns that later approvals will not be reflected.
        await page.goto(`${baseUrl}/console/events/${eventId}/reports`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'reports'), eventId, eventName);
        // The analysis tab is gone: the counts sit in the 결과 분석 box beside the reports.
        await page.getByRole('tab', { name: '보고서', exact: true }).click();
        // With saved reports the analysis box is one fold away (「최근 결과 집계 확인」).
        await openReportAnalysis(page);
        const backlog = page.locator('#reports-analysis').getByText('승인 대기', { exact: true });
        await backlog.first().waitFor({ timeout: 10000 });
        const backlogValue = await backlog.first().locator('xpath=..').innerText();
        if (!/2/.test(backlogValue)) throw new Error(`approval backlog card shows no pending count: ${backlogValue}`);
        await page.getByRole('tab', { name: '보고서', exact: true }).click();
        await startReportCreate(page);
        // Copy 2026-12: the inline editor says 「승인 대기 N명 · 현재 집계로 저장하며 이후 승인은 반영되지 않습니다」 (same warning, no dialog).
        const warning = page.getByText(/승인 대기 2명 · 현재 집계로 저장하며 이후 승인은 반영되지 않습니다/);
        await warning.first().waitFor({ timeout: 10000 });
        // Reopened 2026-11-26: the link uses the menu name 참가자 명단.
        const pendingLink = page.getByRole('link', { name: '참가자 명단에서 승인 처리하기' });
        if (!await pendingLink.count() || !(await pendingLink.getAttribute('href')).includes('status=PENDING')) {
          throw new Error('report editor does not link to the pending queue');
        }
        await page.getByRole('button', { name: '취소', exact: true }).first().click();
        await saveShot(page, 'operator/report-approval-backlog.png');

        // Participants: a selection that the filter hides says so, and the
        // group dialog repeats the scope. One selected row stays visible so
        // the group action stays available.
        await page.goto(`${baseUrl}/console/events/${eventId}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'participants'), eventId, eventName);
        await page.getByRole('checkbox', { name: '통합 대기 하나 선택' }).check();
        await page.getByRole('checkbox', { name: '통합 대기 둘 선택' }).check();
        const search = page.getByPlaceholder('이름·소속·연락처', { exact: true });
        await search.fill('통합 대기 둘');
        const selection = page.locator('#roster-selection-count');
        await selection.getByText(/필터 밖 \d+명/, { exact: false }).first().waitFor({ timeout: 10000 });
        const scopeSummary = await selection.innerText();
        if (!/필터 밖 \d+명/.test(scopeSummary) || !scopeSummary.includes('승인·그룹은 현재 필터만, 메시지는 전체 선택')) {
          throw new Error(`hidden selection or task scope missing: ${scopeSummary}`);
        }
        // Reopened 2026-11-20: 필터 밖 선택이 있으면 버튼·링크의 보이는 꼬리말('· 현재 필터 N명', '· 전체 N명')이 접근 가능한 이름에 들어간다(WCAG 2.5.3). 같은 동작을 꼬리말을 허용하는 이름으로 찾는다.
        await page.getByRole('button', { name: /^그룹 변경(?: · .+)?$/ }).click();
        await page.getByText(/화면 밖에서 선택한 \d+명은 이번 지정에 포함되지 않습니다/).first().waitFor({ timeout: 10000 });
        await saveShot(page, 'operator/group-scope.png');
        await page.getByRole('button', { name: '취소', exact: true }).first().click();

        // Draws: one line states every missing prerequisite.
        await page.goto(`${baseUrl}/console/events/${eventId}/draws`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'draws'), eventId, eventName);
        await page.getByText(/실행 전제:/).first().waitFor({ timeout: 10000 });
        await saveShot(page, 'operator/draw-prerequisites.png');

        // Text templates store reusable wording; the campaign attachment determines MMS.
        await page.goto(`${baseUrl}/console/events/${eventId}/messages/templates`, { waitUntil: 'networkidle', timeout: 30000 });
        // The template editor is a drawer opened from the library (W20).
        await page.getByRole('button', { name: '새 템플릿', exact: true }).first().click();
        const channel = page.locator('#template-channel');
        await channel.waitFor({ timeout: 10000 });
        await chooseRadio(page, 'template-channel', 'SMS');
        await page.getByText('사진은 발송할 때 첨부합니다. 내용과 사진에 따라 문자 유형이 자동 결정됩니다.').first().waitFor({ timeout: 10000 });
        await saveShot(page, 'operator/template-mms.png');

        // Stage board (현장 모드 since 2026-11-20): an unapplied selection says so.
        await page.goto(`${baseUrl}/console/events/${eventId}/live`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'live'), eventId, eventName);
        const displayPick = page.locator('#live-display-pick');
        await displayPick.waitFor({ timeout: 10000 });
        const options = await displayPick.locator('option').allTextContents();
        // The applied output is identified by its value, not its label, so try
        // every real option: the notice must appear for at least the choices
        // that are not the currently applied output.
        let announced = false;
        for (const label of options) {
          if (!label || label === '출력 고르기') continue;
          await displayPick.selectOption({ label });
          try {
            await page.getByText('선택한 출력은 아직 적용되지 않았습니다.').first().waitFor({ timeout: 1500 });
            announced = true;
            await saveShot(page, 'operator/display-unapplied.png');
            break;
          } catch (error) {
            // This option is the applied one; try the next.
          }
        }
        if (!announced) throw new Error(`no stage-board selection reported the unapplied state: ${options.join(', ')}`);

        // Ending a stage reminds the operator to freeze the report. 2026-12-14 (AF6): the transition is a button on the overview's
        // 진행 단계 card; its second-step confirmation (not yet pressed here) carries the reminder text.
        await page.goto(`${baseUrl}/console/events/${eventId}`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'overview'), eventId, eventName);
        await startStageTransition(page, '종료');
        await page.getByText(/결과 보고서는 생성 시점 값으로 고정됩니다/).first().waitFor({ timeout: 10000 });
        await page.getByText(/승인 대기 등 필요한 참가자 처리는 종료 전에 마치세요/).first().waitFor({ timeout: 10000 });
        await saveShot(page, 'operator/ended-report-reminder.png');
      } finally {
        await page.close();
        await context.close();
      }
    });

    // Rewards: a prize must name its draw program and link to that program.
    await check('rewards/draw-program-link', async () => {
      const state = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
      const program = (state.workspaces[eventId].drawPrograms || [])[0];
      if (!program) throw new Error('no draw program to draw from');
      await apiCommand(helpers, baseUrl, extended.ownerCookie, eventId, 'draw.program.save', { id: program.id, published: true }, `draw-publish-${fixture.suffix}`);
      await apiCommand(helpers, baseUrl, extended.ownerCookie, eventId, 'draw.program.run', { id: program.id, count: 1 }, `draw-run-${fixture.suffix}`);
      // A company draw leaves the prize without a recipient, which is the
      // case that offers the "지정" link to the draw program.
      const companyProgram = (await apiCommand(helpers, baseUrl, extended.ownerCookie, eventId, 'draw.program.save', {
        name: '통합 감사 업체 추첨', quota: 1, moduleId: program.moduleId,
        eligibility: 'COMPANY', eligibleGroups: [], eligibleCompanies: [],
        overlap: 'NONE', prizeTiers: null, status: 'OPEN', published: true,
      }, `draw-company-save-${fixture.suffix}`)).program;
      await apiCommand(helpers, baseUrl, extended.ownerCookie, eventId, 'draw.program.run', { id: companyProgram.id, count: 1 }, `draw-company-run-${fixture.suffix}`);
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}/console/events/${eventId}/rewards`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'rewards'), eventId, eventName);
        const rows = page.locator('li').filter({ hasText: '통합 감사 럭키드로우 프로그램' });
        await rows.first().waitFor({ timeout: 10000 });
        if (await page.getByText('연결 추첨 확인 필요').count()) throw new Error('a draw prize still hides its program name');
        // Reopened 2026-11-26: the link uses the menu name 추첨·투표.
        const link = page.getByRole('link', { name: /^럭키드로우·투표에서 수령자 지정/ });
        await link.first().waitFor({ timeout: 10000 });
        const href = await link.first().getAttribute('href');
        if (!href || !href.includes('#draw-program-')) throw new Error(`reward link misses the program anchor: ${href}`);
        await saveShot(page, 'operator/rewards-draw-program.png');
      } finally {
        await page.close();
        await context.close();
      }
    });

    // Adding one participant by hand is a working path of its own: no file,
    // no import wizard, and the record lands with a ticket.
    await check('operator/add-participant', async () => {
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      page.on('pageerror', (error) => failures.push(`pageerror operator add participant: ${error.message}`));
      try {
        await page.goto(`${baseUrl}/console/events/${eventId}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'participants'), eventId, eventName);
        await page.getByRole('button', { name: '참가자 추가', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await dialog.waitFor({ timeout: 10000 });
        const name = `통합 감사 수동 ${Date.now()}`;
        const phone = `010${String(Date.now()).slice(-8)}`;
        await dialog.getByLabel('이름', { exact: true }).fill(name);
        await dialog.getByLabel('연락처', { exact: true }).fill(phone);
        await dialog.getByLabel('소속 (선택)').fill('감사 업체 9');
        await chooseRadio(dialog, 'participant-add-type', 'PRE');
        await dialog.getByRole('button', { name: '등록', exact: true }).click();
        await page.getByText(name, { exact: true }).first().waitFor({ timeout: 15000 });
        const after = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
        const created = after.workspaces[eventId].participants.find((person) => person.name === name);
        if (!created) throw new Error('manually added participant is missing from the roster');
        if (created.phone !== phone) throw new Error('manual participant kept a different phone');
        if (created.status !== 'APPROVED') throw new Error(`manual participant status is ${created.status}`);
        if (!created.ticket) throw new Error('manual participant got no ticket');
        await saveShot(page, 'operator/added-participant.png');
      } finally {
        await page.close();
        await context.close();
      }
    });

    // Bulk approval: one action settles a pile of waiting applications.
    await check('operator/bulk-approve', async () => {
      const context = await ownerCtxFor({ width: 1280, height: 900 });
      const page = await context.newPage();
      page.on('pageerror', (error) => failures.push(`pageerror operator bulk approve: ${error.message}`));
      try {
        await page.goto(`${baseUrl}/console/events/${eventId}/participants?status=PENDING`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertConsoleScreen(page, SCREENS.find((screen) => screen.key === 'participants'), eventId, eventName);
        // Count participant records, not the new page-selection header.
        const pendingBoxes = page.getByRole('table', { name: /참가자 목록/ }).locator('tbody').getByRole('checkbox', { name: /선택$/ });
        const count = await pendingBoxes.count();
        if (count < 2) throw new Error(`expected several waiting participants, got ${count}`);
        await pendingBoxes.nth(0).check();
        await pendingBoxes.nth(1).check();
        if (!(await page.locator('#roster-approve-selected').innerText()).includes('신청 승인 2')) throw new Error('bulk action does not show the pending target count');
        await page.locator('#roster-approve-selected').click();
        await confirmAction(page, '2명 승인');
        await page.getByText(/명을 승인했습니다/).first().waitFor({ timeout: 15000 });
        const after = await readBootstrap(helpers, baseUrl, extended.ownerCookie);
        const waiting = after.workspaces[eventId].participants.filter((person) => person.status === 'PENDING');
        if (waiting.length !== count - 2) {
          throw new Error(`bulk approval left ${waiting.length} waiting of ${count}`);
        }
        await saveShot(page, 'operator/bulk-approve.png');
      } finally {
        await page.close();
        await context.close();
      }
    });

    await check('roles/mobile-global-navigation', async () => {
      for (const [role, cookie] of [['MANAGER', fixture.manager.cookie], ['STAFF', fixture.staff.cookie]]) {
        const context = await newContext({ viewport: { width: 360, height: 780 }, reducedMotion: 'reduce' });
        await context.addCookies([{ name: 'etko_session', value: sessionValue(cookie), httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
        const page = await context.newPage();
        try {
          await page.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants`, { waitUntil: 'networkidle' });
          await waitForMarker(page, SCREENS.find((screen) => screen.key === 'participants').marker);
          const trigger = page.locator('.console-global-trigger');
          if (role === 'STAFF') {
            if (await trigger.count()) throw new Error('staff was offered an empty or unauthorized global menu');
          } else {
            await trigger.click();
            const menu = page.locator('#console-global-menu');
            await menu.waitFor({ state: 'visible', timeout: 10000 });
            const links = menu.getByRole('link');
            // The hub rail replaced the horizontal event strip: the phone
            // menu carries the whole permitted map, so it holds more than
            // the org root alone. The root escape stays first, and every
            // other destination must stay inside the accessible event —
            // no cross-event leakage, no unauthorized org destinations.
            if (await links.count() < 2 || await links.first().innerText() !== '전체 행사') {
              throw new Error('manager global menu lost its list escape or event map');
            }
            const eventBase = `/console/events/${encodeURIComponent(eventId)}`;
            // V3.3 V13: the menu's foot holds the current event's public pages (참가자 페이지 · 대형 화면), opened in a new tab.
            // They are not console destinations: they must be new-tab links to this event's slug only and nothing else.
            const publicLinks = menu.locator('.console-rail-foot').getByRole('link');
            for (const link of await publicLinks.all()) {
              const href = await link.getAttribute('href');
              const target = await link.getAttribute('target');
              const ownPage = href === `/event/${encodeURIComponent(fixture.slug)}` && target === '_blank';
              const ownScreen = href === `/screen/${encodeURIComponent(fixture.slug)}` && target === `eventouch-screen-${encodeURIComponent(fixture.slug)}`;
              if (!ownPage && !ownScreen) throw new Error(`manager menu public link is not this event's new-tab page: ${href} (${target})`);
            }
            for (const link of await links.all()) {
              if (await link.evaluate((node) => Boolean(node.closest('.console-rail-foot')))) continue;
              const href = await link.getAttribute('href');
              if (href !== '/console' && !(href && href.startsWith(eventBase))) {
                throw new Error(`manager global destination escapes the permitted scope: ${href}`);
              }
            }
            if (!await menu.getByText('현재 행사', { exact: true }).count()) {
              throw new Error('manager global menu names no current event section');
            }
            // 2026-12-22: the menu's sections fold; the subpages are inside their section.
            await openMenuPage(page, 'messages');
            if (!await menu.getByRole('link', { name: menuTitle('messages'), exact: true }).count()) {
              throw new Error('manager global menu lost the event map subpages');
            }
          }
          await page.screenshot({ path: path.join(CAPTURE_DIR, `phone-global-menu-${role.toLowerCase()}.png`) });
        } finally {
          await page.close();
          await context.close();
        }
      }
    });

    // Phase H — role visibility from the real session only: anonymous
    // bounces to login, an unassigned staffer gets the fail message with no
    // event read, assigned staff reads without mutating, and the manager
    // keeps its assignment workflows. Nothing is invented: the server stays
    // the permission authority (403 contract unchanged).
    await check('roles/visibility', async () => {
      const anonCtx = await newContext({ viewport: { width: 1280, height: 900 } });
      const anonPage = await anonCtx.newPage();
      try {
        await anonPage.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await anonPage.waitForURL(/\/login/, { timeout: 15000 });
      } finally {
        await anonPage.close();
        await anonCtx.close();
      }
      const outsiderCtx = await newContext({ viewport: { width: 1280, height: 900 } });
      await outsiderCtx.addCookies([{
        name: 'etko_session', value: sessionValue(extended.outsiderCookie), httpOnly: true, sameSite: 'Lax', url: baseUrl,
      }]);
      const outsiderPage = await outsiderCtx.newPage();
      try {
        await outsiderPage.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await outsiderPage.getByText('행사를 찾을 수 없거나 접근 권한이 없습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        if (await outsiderPage.getByRole('button', { name: '명단 가져오기', exact: true }).count()) {
          throw new Error('unassigned staff was offered the import action');
        }
      } finally {
        await outsiderPage.close();
        await outsiderCtx.close();
      }
      const staffCtx = await newContext({ viewport: { width: 1280, height: 900 } });
      const staffSession = sessionValue(fixture.staff.cookie);
      await staffCtx.addCookies([{ name: 'etko_session', value: staffSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const staffPage = await staffCtx.newPage();
      try {
        // Assigned staff reads participants but gets no write affordances:
        // the warning shows, the search stays, import and group writes do
        // not exist; write-only bulk-selection controls are absent too.
        await staffPage.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await staffPage.getByText('상태 변경 권한이 없습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        if (!await staffPage.locator('input[placeholder="이름·소속·연락처"]').count()) {
          throw new Error('assigned staff lost participant read access');
        }
        if (await staffPage.getByRole('button', { name: '명단 가져오기', exact: true }).count()) {
          throw new Error('assigned staff was offered the import action');
        }
        if (await staffPage.getByRole('checkbox', { name: '통합 확정 미입장 선택' }).count()) {
          throw new Error('assigned staff was offered write-only bulk selection');
        }
        if (await staffPage.getByRole('button', { name: '그룹 변경' }).count()) {
          throw new Error('assigned staff was offered the group write');
        }
        // Operations console stays read-only: the reason shows and the
        // mutation buttons render disabled, never enabled.
        await staffPage.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/operations#ops-desks`, { waitUntil: 'networkidle', timeout: 30000 });
        await staffPage.getByText('현장 운영을 변경할 운영 권한이 없습니다.', { exact: false }).first().waitFor({ timeout: 15000 });
        const deskAdd = staffPage.getByRole('button', { name: '데스크 추가' });
        if (!await deskAdd.count()) throw new Error('operations desk section missing for staff read');
        if (await deskAdd.isEnabled()) throw new Error('operations mutation button enabled for staff');
        const deskTitle = await deskAdd.getAttribute('title');
        if (!deskTitle || !deskTitle.includes('현장 운영을 변경할 운영 권한이 없습니다')) {
          throw new Error(`desk action lacks the disabled reason (saw ${JSON.stringify(deskTitle)})`);
        }
      } finally {
        await staffPage.close();
        await staffCtx.close();
      }
      const managerCtx = await newContext({ viewport: { width: 1280, height: 900 } });
      const managerSession = sessionValue(fixture.manager.cookie);
      await managerCtx.addCookies([{ name: 'etko_session', value: managerSession, httpOnly: true, sameSite: 'Lax', url: baseUrl }]);
      const managerPage = await managerCtx.newPage();
      try {
        await managerPage.goto(`${baseUrl}/console/events/${encodeURIComponent(eventId)}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await waitForMarker(managerPage, SCREENS.find((screen) => screen.key === 'participants').marker);
        if (!await managerPage.getByRole('button', { name: '명단 가져오기', exact: true }).count()) {
          throw new Error('assigned manager lost the import action');
        }
      } finally {
        await managerPage.close();
        await managerCtx.close();
      }
    });
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (fixture) await fixture.close().catch((error) => failures.push(`fixture cleanup: ${error.message}`));
    fs.writeFileSync(path.join(CAPTURE_DIR, 'verification.json'), JSON.stringify({
      at: new Date().toISOString(), buildId: fs.readFileSync(path.join(__dirname, '../apps/web/.next/BUILD_ID'), 'utf8').trim(),
      viewports: VIEWPORTS, phases, failures, moderate,
    }, null, 2), { mode: 0o600 });
  }

  for (const line of moderate) process.stdout.write(`[console-audit] moderate: ${line}\n`);
  if (failures.length) {
    for (const line of failures) process.stderr.write(`[console-audit] FAIL: ${line}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('[console-audit] console unification outcomes hold across 17 menus\n');
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`[console-audit] failed: ${error && error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { SCREENS, CAPTURE_DIR, extendFixtureSeed };
