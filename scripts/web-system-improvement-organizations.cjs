'use strict';
// Two real tabs share one multi-org session. Every state change is scoped to
// this disposable task-DB schema; only transport loss/503 are simulated.
process.env.EVENTOUCH_SMS_MOCK = '1';
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
const fs = require('node:fs');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { openStudioPanel, messageStep, openRecipientList, openSendReview, settleAnimations } = require('./ui-journey-helpers.cjs');
const captureRoot = process.env.EVENTOUCH_CAPTURE_ROOT || defaultCaptureDir(`system-improvement-20261024/ux-${runStamp()}`);
const runId = process.env.EVENTOUCH_AUDIT_RUN_ID || new Date().toISOString().replace(/[:.]/g, '-');
const OUT = path.join(captureRoot, `organizations-${runId}`);

async function main() {
  prepareCaptureDir(OUT);
  process.env.TMPDIR = ensureRunTmpDir(OUT);
  const f = await startAuditFixture({ loseFirstResponseFor: ['attendee.page.save'] });
  const checks = [], requests = [], errors = [], axe = [], routeFailures = [];
  let browser, finished = false;
  const check = (name, ok, details = null) => { checks.push({ name, ok: Boolean(ok), details }); assert.ok(ok, `${name}: ${JSON.stringify(details)}`); };
  const committedResponse = async (route, stage) => {
    try {
      const actual = await route.fetch();
      if (actual.ok()) return actual;
      const body = await actual.text();
      routeFailures.push({ stage, status: actual.status(), body });
      await route.fulfill({ response: actual, body });
    } catch (error) {
      routeFailures.push({ stage, status: 0, error: error.message });
      await route.abort('failed').catch(() => {});
    }
    return null;
  };
  const api = (cookie, url, options = {}) => f.helpers.requestJson(f.harness.baseUrl, url, { cookie, ...options });
  const me = async (cookie) => (await api(cookie, '/api/auth/me')).json.user;
  const headersFor = (user) => ({ 'x-eventouch-organization-id': user.organizationId, 'x-eventouch-context-version': String(user.contextVersion) });
  const write = async (cookie, url, body) => api(cookie, url, { method: 'POST', headers: headersFor(await me(cookie)), body });
  const cmd = async (cookie, eventId, command, payload) => {
    const response = await write(cookie, `/api/events/${eventId}/commands`, { commandId: crypto.randomUUID(), command, payload });
    assert.ok(response.status < 300, `${command}: ${JSON.stringify(response.json)}`);
    return response.json;
  };
  const ownerId = `audit-owner-${f.suffix}`;
  try {
    // Synthetic A keeps the explicitly assigned legacy fixture organization.
    await f.harness.database.query('UPDATE organizations SET name=$2 WHERE id=$1', [f.helpers.LEGACY_ORG, '검증 조직 A']);
    const ownerCookie = await f.helpers.sessionCookie(f.harness, ownerId);
    const a = await me(ownerCookie);
    const createdB = await write(ownerCookie, '/api/auth/organizations', { name: '검증 조직 B', commandId: crypto.randomUUID() });
    assert.ok(createdB.status < 300, JSON.stringify(createdB.json));
    const bOrg = createdB.json.organization.id;
    // Global account is still AGENCY; B membership is STAFF. This intentionally
    // tests that global role cannot leak into the selected-org UI or writes.
    await f.harness.database.query(`UPDATE organization_memberships SET role='STAFF' WHERE org_id=$1 AND account_id=$2`, [bOrg, ownerId]);
    const bOwnerId = `ux-b-owner-${f.suffix}`;
    await f.helpers.insertAccount(f.harness.database, { orgId: bOrg, id: bOwnerId, role: 'AGENCY', name: 'B 운영 담당자', email: `${bOwnerId}@example.test` });
    const bCookie = await f.helpers.sessionCookie(f.harness, bOwnerId);
    const bEvent = `ux-b-event-${f.suffix}`;
    await f.helpers.insertEvent(f.harness.database, { orgId: bOrg, id: bEvent, slug: bEvent, payload: { id: bEvent, slug: bEvent, name: 'B 현장 행사', stage: 'LIVE', features: ['reward'] }, workspace: f.helpers.emptyWorkspace() });
    const bDesk = (await cmd(bCookie, bEvent, 'desk.save', { name: 'B 입장 데스크', action: 'IN', mode: 'desk', open: true })).desk;
    await f.helpers.insertAssignment(f.harness.database, { id: `ux-b-assignment-${f.suffix}`, accountId: ownerId, eventId: bEvent, type: 'DESK', targetId: bDesk.id });
    const startContext = await me(ownerCookie);
    const proof = await api(ownerCookie, '/api/console/directory');
    check('server read proof identifies the actual selected organization and session revision', proof.headers.get('x-eventouch-organization-id') === startContext.organizationId && proof.headers.get('x-eventouch-context-version') === String(startContext.contextVersion));

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const addCookie = (context, cookie) => context.addCookies([{ name: 'etko_session', value: decodeURIComponent(cookie.slice('etko_session='.length)), domain: '127.0.0.1', path: '/' }]);
    await addCookie(context, ownerCookie);
    const first = await context.newPage(), second = await context.newPage();
    let affiliationsUnavailable = true;
    await first.route('**/api/auth/organizations', async (route) => {
      if (route.request().method() === 'GET' && affiliationsUnavailable) return route.fulfill({ status: 503, json: { error: '합성 소속 조회 장애' } });
      await route.continue();
    });
    for (const page of [first, second]) {
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (request.method() === 'POST' && (/\/commands$/.test(url.pathname) || url.pathname.includes('/organizations'))) {
          requests.push({ page: page === first ? 'A-view' : 'B-view', path: url.pathname, headers: request.headers(), body: request.postDataJSON() });
        }
      });
    }
    const capture = async (page, name) => { await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false }); };
    const inspect = async (page, name) => {
      check(`${name} no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await settleAnimations(page); // a popup still fading in reads as a false contrast failure
      await page.evaluate(require('axe-core').source);
      const violations = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })));
      axe.push({ name, violations });
      check(`${name} no serious/critical axe`, !violations.some((v) => ['serious', 'critical'].includes(v.impact)), violations);
    };
    const reconnect = async (page, name) => {
      // The staff desk's account fold opens over the page; close it before using the notice below it.
      const openFold = page.locator('details[open] > summary[aria-label="계정·조직·키오스크"]');
      if (await openFold.count()) await openFold.click();
      await page.getByRole('button', { name, exact: true }).click();
    };
    const openAccount = async (page) => {
      const panel = page.getByRole('dialog', { name: /운영자 메뉴|계정 및 조직 전환/ });
      if (!await panel.isVisible().catch(() => false)) {
        // The staff desk keeps the account menu inside its "계정·조직·키오스크" fold.
        const summary = page.locator('summary[aria-label="계정·조직·키오스크"]');
        if (await summary.isVisible().catch(() => false)) await summary.click();
        // The console rail also holds 「대형 화면」 (aria-haspopup=dialog, opens the screen drawer); the account menu's
        // own trigger is the one that controls #operator-menu. The staff desk has only its fold's trigger.
        const accountTrigger = page.locator('button[aria-controls="operator-menu"]:visible');
        if (await accountTrigger.count()) await accountTrigger.first().click();
        else await page.locator('button[aria-haspopup="dialog"]:visible').first().click();
      }
      await panel.waitFor();
      return panel;
    };
    const pick = async (page, organizationId) => {
      const panel = await openAccount(page);
      await panel.getByLabel('전환할 조직', { exact: true }).selectOption(organizationId);
      await panel.getByRole('button', { name: '이 조직으로 이동', exact: true }).click();
    };
    const original = `${f.baseUrl}/console/events/${f.eventId}/page`;
    await first.goto(original);
    await openStudioPanel(first, 'exposure');
    await first.locator('#home-intro').fill('조직 A에만 남아야 하는 초안');
    const panel = await openAccount(first);
    await panel.getByText('조직 소속을 불러오지 못했습니다.', { exact: false }).waitFor();
    check('membership lookup 503 is retryable without pretending sign-in is required', await panel.getByRole('button', { name: '소속 다시 확인', exact: true }).isEnabled() && await panel.getByRole('link', { name: '로그인으로', exact: true }).count() === 0);
    await capture(first, 'organization-list-503-1280');
    affiliationsUnavailable = false;
    await panel.getByRole('button', { name: '소속 다시 확인', exact: true }).click();
    await panel.getByLabel('전환할 조직', { exact: true }).selectOption(bOrg);
    let cancelledWarning;
    first.once('dialog', async (dialog) => { cancelledWarning = dialog.message(); await dialog.dismiss(); });
    await panel.getByRole('button', { name: '이 조직으로 이동', exact: true }).click();
    check('dirty explicit switch cancels before any selection request', Boolean(cancelledWarning?.includes('저장하지 않은')) && !requests.some((r) => r.path.endsWith('/select')));
    check('cancelled switch retains A input', (await openStudioPanel(first, 'exposure'), await first.locator('#home-intro').inputValue()) === '조직 A에만 남아야 하는 초안');
    await capture(first, 'account-switch-guard-1280');
    await first.keyboard.press('Escape');

    await second.goto(f.baseUrl + '/console');
    await pick(second, bOrg);
    await second.waitForURL(`**/staff/events/${bEvent}`);
    await second.locator('#staff-desk').waitFor();
    check('same global AGENCY identity uses B effective STAFF role', (await me(ownerCookie)).role === 'STAFF' && (await me(ownerCookie)).organizationId === bOrg);
    await second.setViewportSize({ width: 390, height: 844 });
    await capture(second, 'staff-effective-B-390');
    await inspect(second, 'staff-effective-B-390');
    const staffAccount = await openAccount(second);
    check('B STAFF account menu does not inherit A owner actions', await staffAccount.getByRole('button', { name: '조직 추가', exact: true }).count() === 0);
    await capture(second, 'staff-account-switcher-B-390');
    await second.keyboard.press('Escape');
    await first.getByRole('region', { name: '작업 중인 조직 변경', exact: true }).waitFor();
    check('other-tab selection keeps A draft and locks its writes', (await openStudioPanel(first, 'exposure'), await first.locator('#home-intro').inputValue()) === '조직 A에만 남아야 하는 초안' && await first.locator('#theme-save-draft').isDisabled());
    await capture(first, 'other-tab-A-draft-locked-1280');
    await first.setViewportSize({ width: 390, height: 844 });
    await capture(first, 'other-tab-A-draft-locked-390');
    await inspect(first, 'other-tab-A-draft-locked-390');
    const stale = await api(ownerCookie, `/api/events/${f.eventId}/commands`, { method: 'POST', headers: headersFor(startContext), body: { commandId: crypto.randomUUID(), command: 'notice.save', payload: { title: '보내지 않아야 할 과거 탭', body: '합성 반례' } } });
    check('actual server rejects old-tab A headers instead of writing under B', stale.status === 409 && stale.json.code === 'ORGANIZATION_CONTEXT_CHANGED', stale.json);
    await reconnect(first, '검증 조직 A에 다시 연결');
    await first.getByRole('region', { name: '작업 중인 조직 변경', exact: true }).waitFor({ state: 'hidden' });
    check('explicit A return preserves the original draft', (await openStudioPanel(first, 'exposure'), await first.locator('#home-intro').inputValue()) === '조직 A에만 남아야 하는 초안');
    await first.locator('#theme-save-draft').click();
    await f.gateway.waitForResponseLoss('attendee.page.save');
    await first.locator('#theme-save-draft').waitFor();
    await second.getByRole('region', { name: '작업 중인 조직 변경', exact: true }).waitFor();
    await reconnect(second, '검증 조직 B에 다시 연결');
    await second.getByRole('region', { name: '작업 중인 조직 변경', exact: true }).waitFor({ state: 'hidden' });
    await first.getByRole('region', { name: '작업 중인 조직 변경', exact: true }).waitFor();
    await capture(first, 'uncertain-A-receipt-under-B-390');
    await reconnect(first, '검증 조직 A에 다시 연결');
    await first.getByRole('region', { name: '작업 중인 조직 변경', exact: true }).waitFor({ state: 'hidden' });
    await first.locator('#theme-save-draft').click();
    await first.getByText('초안을 저장했습니다', { exact: false }).first().waitFor();
    const saved = requests.filter((r) => r.body?.command === 'attendee.page.save');
    check('uncertain A receipt replays only after explicit A return with same id and body', saved.length === 2 && JSON.stringify(saved[0].body) === JSON.stringify(saved[1].body) && saved.every((r) => r.headers['x-eventouch-organization-id'] === a.organizationId), saved.map((r) => ({ id: r.body.commandId, org: r.headers['x-eventouch-organization-id'], version: r.headers['x-eventouch-context-version'] })));

    // Lost selection response itself: same expected-version body must replay.
    let lostSelection = false;
    const selectionBodies = [];
    await second.route('**/api/auth/organizations/select', async (route) => {
      selectionBodies.push(route.request().postDataJSON());
      if (!lostSelection) { const actual = await committedResponse(route, 'organization.select'); if (!actual) return; lostSelection = true; await route.fulfill({ status: 502, json: { error: '합성 전환 응답 유실' } }); }
      else await route.continue();
    });
    await reconnect(second, '검증 조직 B에 다시 연결');
    await second.getByRole('button', { name: '같은 전환 요청 다시 확인', exact: true }).waitFor();
    await capture(second, 'selection-response-unknown-390');
    await second.getByRole('button', { name: '같은 전환 요청 다시 확인', exact: true }).click();
    await second.getByRole('region', { name: '작업 중인 조직 변경', exact: true }).waitFor({ state: 'hidden' });
    check('selection lost response retries identical nonce and expected session revision', selectionBodies.length === 2 && JSON.stringify(selectionBodies[0]) === JSON.stringify(selectionBodies[1]), selectionBodies);
    await reconnect(first, '검증 조직 A에 다시 연결');
    await first.getByRole('region', { name: '작업 중인 조직 변경', exact: true }).waitFor({ state: 'hidden' });

    // Create is explicit and idempotent; it never selects or inherits sending.
    let lostCreate = false;
    const createBodies = [];
    await first.route('**/api/auth/organizations', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      createBodies.push(route.request().postDataJSON());
      if (!lostCreate) { const actual = await committedResponse(route, 'organization.create'); if (!actual) return; lostCreate = true; await route.fulfill({ status: 502, json: { error: '합성 등록 응답 유실' } }); }
      else await route.continue();
    });
    const createPanel = await openAccount(first);
    await createPanel.getByRole('button', { name: '조직 추가', exact: true }).click();
    await createPanel.getByLabel('새 조직 이름', { exact: true }).fill('검증 신규 조직 C');
    await createPanel.getByRole('button', { name: '조직 등록', exact: true }).click();
    await createPanel.getByRole('button', { name: '같은 등록 요청 다시 확인', exact: true }).waitFor();
    check('unknown org creation freezes its original name', await createPanel.getByLabel('새 조직 이름', { exact: true }).isDisabled());
    await createPanel.getByRole('button', { name: '같은 등록 요청 다시 확인', exact: true }).click();
    await createPanel.getByText('조직을 추가했습니다.', { exact: false }).waitFor();
    const affiliations = (await api(ownerCookie, '/api/auth/organizations')).json;
    const cOrg = affiliations.organizations.find((o) => o.name === '검증 신규 조직 C');
    check('org create retains same receipt and creates once without switching', createBodies.length === 2 && JSON.stringify(createBodies[0]) === JSON.stringify(createBodies[1]) && affiliations.activeOrganizationId === a.organizationId && affiliations.organizations.filter((o) => o.name === '검증 신규 조직 C').length === 1);
    await createPanel.getByLabel('전환할 조직', { exact: true }).selectOption(cOrg.id);
    await createPanel.getByRole('button', { name: '이 조직으로 이동', exact: true }).click();
    await first.waitForURL('**/console');
    const cEvent = `ux-c-event-${f.suffix}`;
    // V3.3: the 모의 발송으로 기록 option lives in step 2, which opens only once a recipient is picked, so the event needs one approved person.
    const cWorkspace = f.helpers.emptyWorkspace();
    cWorkspace.participants = [{
      id: `ux-c-person-${f.suffix}`, name: '신규 C 참가자', phone: '01010100777', email: '', company: '', group: '일반', status: 'APPROVED', registrationType: 'PRE', inside: false, everIn: false,
      revoked: false, ticket: `ET:${cEvent}:T-ux-c-${f.suffix}`, ticketExpiresAt: '', paymentStatus: 'FREE', answers: {}, consent: null, createdAt: new Date().toISOString(),
    }];
    await f.helpers.insertEvent(f.harness.database, { orgId: cOrg.id, id: cEvent, slug: cEvent, payload: { id: cEvent, slug: cEvent, name: '신규 C 행사', stage: 'LIVE', features: [] }, workspace: cWorkspace });
    // Deliberately contradictory process-global health fixture: the current
    // org display must still use real scoped integrations, never inherit it.
    await first.route('**/api/health', async (route) => {
      const actual = await route.fetch();
      const body = await actual.json();
      await route.fulfill({ response: actual, json: { ...body, messaging: { connected: true, provider: 'fixture-legacy-global-provider' } } });
    });
    await first.goto(`${f.baseUrl}/console/events/${cEvent}/messages`);
    await first.locator('#message-compose-open').click();
    // Reopened 2026-11-24 (시안 A): the sentence (with its three pills) is the always-visible composer marker.
    await first.locator('#campaign-recipients-title').waitFor();
    await openRecipientList(first); // the manual pick list sits in the 「명단에서 직접 선택」 fold
    await first.getByRole('checkbox', { name: /신규 C 참가자/ }).first().check(); await messageStep(first, 2);
    // 2026-12-23 (owner 시안): the practice box is in the send-review popup, which opens once there is a body.
    await first.locator('#campaign-body').fill('신규 조직 합성 안내'); await openSendReview(first);
    const simulation = first.locator('#campaign-simulate');
    check('fresh org starts in locked simulation mode without inherited real send', await simulation.isChecked() && await simulation.isDisabled());
    await capture(first, 'new-org-simulation-only-390');
    await inspect(first, 'new-org-simulation-only-390');
    await first.setViewportSize({ width: 1280, height: 900 });
    await capture(first, 'new-org-simulation-only-1280');
    await first.getByRole('dialog').getByRole('button', { name: '취소', exact: true }).click();
    await first.goto(f.baseUrl + '/console/team');
    await first.getByRole('heading', { name: '구성원', exact: true }).waitFor();
    await first.getByRole('tab', { name: '연동·활동' }).click();
    await first.getByText('미연동 · 새 조직은 모의 기록만 사용합니다', { exact: true }).waitFor();
    check('new-org integration display ignores connected legacy health', await first.getByText('fixture-legacy-global-provider', { exact: false }).count() === 0);
    await capture(first, 'new-org-team-1280');

    // Initial multi-membership session has no selection: no login loop and
    // no automatic fallback even if only one membership later remains.
    const unselected = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await addCookie(unselected, await f.helpers.sessionCookie(f.harness, ownerId));
    const picker = await unselected.newPage();
    picker.on('pageerror', (error) => errors.push(error.message));
    await picker.goto(f.baseUrl + '/login');
    await picker.getByRole('heading', { name: '작업할 조직을 선택하세요', exact: true }).waitFor();
    await capture(picker, 'authenticated-unselected-picker-390');
    await inspect(picker, 'authenticated-unselected-picker-390');
    await picker.getByRole('region', { name: '조직 선택', exact: true }).getByLabel('전환할 조직', { exact: true }).selectOption(a.organizationId);
    await picker.getByRole('button', { name: '이 조직으로 이동', exact: true }).click();
    await picker.getByRole('heading', { name: '행사', exact: true }).waitFor();
    check('unselected identity explicitly reaches chosen effective-role home', new URL(picker.url()).pathname === '/console');
    await unselected.close();

    // Existing global account joins C: never a new password or overwrite.
    const hashBefore = (await f.harness.database.query('SELECT password_hash FROM accounts WHERE id=$1', [f.manager.id])).rows[0].password_hash;
    const invitation = await write(ownerCookie, '/api/auth/invitations', { commandId: crypto.randomUUID(), name: '감사 운영자', email: f.manager.email, role: 'STAFF' });
    assert.ok(invitation.status < 300, JSON.stringify(invitation.json));
    const inviteContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const invitePage = await inviteContext.newPage();
    invitePage.on('pageerror', (error) => errors.push(error.message));
    const invitePath = `/invite/${invitation.json.token}`;
    await invitePage.goto(f.baseUrl + invitePath);
    await invitePage.getByRole('link', { name: '로그인으로', exact: true }).waitFor();
    const brandLink = invitePage.getByRole('link', { name: 'EVENTOUCH', exact: true });
    check('invitation brand remains a named home link, not an accept action', await brandLink.count() === 1 && await brandLink.getAttribute('href') === '/');
    check('existing-account invite offers no signup password form', await invitePage.locator('input[type="password"]').count() === 0);
    await capture(invitePage, 'existing-account-invite-390');
    await invitePage.getByRole('link', { name: '로그인으로', exact: true }).click();
    await invitePage.getByLabel('이메일', { exact: true }).fill(f.manager.email);
    await invitePage.getByLabel('비밀번호', { exact: true }).fill(f.manager.password);
    await invitePage.getByRole('button', { name: '로그인', exact: true }).click();
    await invitePage.waitForURL('**' + invitePath);
    await invitePage.getByRole('button', { name: '초대 수락', exact: true }).click();
    await invitePage.getByRole('heading', { name: '초대를 수락했습니다', exact: true }).waitFor();
    const managerSession = `etko_session=${encodeURIComponent((await inviteContext.cookies()).find((cookie) => cookie.name === 'etko_session').value)}`;
    const hashAfter = (await f.harness.database.query('SELECT password_hash FROM accounts WHERE id=$1', [f.manager.id])).rows[0].password_hash;
    check('joining preserves global password and waits for explicit org selection', hashBefore === hashAfter && new URL(invitePage.url()).pathname === invitePath);
    await capture(invitePage, 'invite-accepted-explicit-org-390');
    await invitePage.getByLabel('전환할 조직', { exact: true }).selectOption(cOrg.id);
    await invitePage.getByRole('button', { name: '이 조직으로 이동', exact: true }).click();
    await invitePage.waitForURL('**/staff');
    await invitePage.getByText('배정된 업무가 없습니다.', { exact: false }).waitFor();
    check('joined C membership uses STAFF empty assignment without permission promise', new URL(invitePage.url()).pathname === '/staff');
    await capture(invitePage, 'joined-staff-empty-390');
    await inspect(invitePage, 'joined-staff-empty-390');

    // A new-account invite can commit while its response is lost. Do not
    // claim success from a malformed 2xx or let a second password replace
    // the one the server may already have recorded.
    const newInviteEmail = `invite-loss-${f.suffix}@example.test`;
    const newInvite = await write(ownerCookie, '/api/auth/invitations', { commandId: crypto.randomUUID(), name: '합성 신규 초대', email: newInviteEmail, role: 'STAFF' });
    assert.ok(newInvite.status < 300);
    const newContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const newPage = await newContext.newPage();
    newPage.on('pageerror', (error) => errors.push(error.message));
    await newPage.goto(`${f.baseUrl}/invite/${newInvite.json.token}`);
    await newPage.getByLabel('비밀번호 (8자 이상)').fill('audit-invite-password-1');
    await newPage.getByLabel('비밀번호 확인').fill('audit-invite-password-1');
    let inviteNavigationWarning = false;
    newPage.once('dialog', async (dialog) => { inviteNavigationWarning = dialog.message().includes('비밀번호'); await dialog.dismiss(); });
    await newPage.getByRole('link', { name: 'EVENTOUCH', exact: true }).click();
    check('new invite input survives cancelled navigation', inviteNavigationWarning && await newPage.getByLabel('비밀번호 (8자 이상)').inputValue() === 'audit-invite-password-1');
    let newInviteCommit = 0;
    await newPage.route('**/api/auth/invitations/*/accept', async (route) => {
      const actual = await route.fetch();
      newInviteCommit = actual.status();
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await newPage.getByRole('button', { name: '초대 수락', exact: true }).click();
    await newPage.getByText('초대 수락 결과를 확인하지 못했습니다.').waitFor();
    check('new invite malformed response follows a real commit without claiming success', newInviteCommit === 201 && await newPage.getByRole('heading', { name: '초대를 수락했습니다' }).count() === 0);
    check('new invite retains and freezes the original password', await newPage.getByLabel('비밀번호 (8자 이상)').inputValue() === 'audit-invite-password-1' && await newPage.getByLabel('비밀번호 (8자 이상)').getAttribute('readonly') !== null);
    for (const width of [320, 390]) {
      await newPage.setViewportSize({ width, height: 844 });
      const heading = newPage.getByRole('heading', { name: /합성 신규 초대님, 초대를 받았습니다/ });
      const intact = await heading.evaluate((element) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const characters = [];
        let node;
        while ((node = walker.nextNode())) {
          for (let offset = 0; offset < node.textContent.length; offset += 1) {
            const range = document.createRange(); range.setStart(node, offset); range.setEnd(node, offset + 1);
            characters.push({ value: node.textContent[offset], row: Math.round(range.getBoundingClientRect().top) });
          }
        }
        const start = characters.map((character) => character.value).join('').indexOf('받았습니다');
        if (start < 0) return false;
        return new Set(characters.slice(start, start + '받았습니다'.length).map((character) => character.row)).size === 1;
      });
      check(`invite heading keeps Korean words intact at ${width}`, intact);
      check(`invite heading has no overflow at ${width}`, await newPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await newPage.mouse.move(0, 0);
    const loginCheck = newPage.getByRole('link', { name: '로그인해 확인 (새 탭)' });
    const retryInvite = newPage.getByRole('button', { name: '같은 정보로 다시 수락' });
    const paperColor = await newPage.evaluate(() => {
      const sample = document.createElement('span'); sample.style.backgroundColor = 'var(--paper)';
      document.body.appendChild(sample); const color = getComputedStyle(sample).backgroundColor; sample.remove(); return color;
    });
    await newPage.waitForFunction((expected) => {
      const retry = Array.from(document.querySelectorAll('button')).find((button) => button.textContent.includes('같은 정보로 다시 수락'));
      return retry && getComputedStyle(retry).backgroundColor === expected;
    }, paperColor);
    const loginColor = await loginCheck.evaluate((element) => getComputedStyle(element).backgroundColor);
    const retryColor = await retryInvite.evaluate((element) => getComputedStyle(element).backgroundColor);
    check('login verification is visually distinct from invitation retry', loginColor !== retryColor && retryColor === paperColor);
    await newPage.screenshot({ path: `${OUT}/invite-new-unconfirmed-390.png`, mask: [newPage.locator('input[type="password"]')] });
    await inspect(newPage, 'invite-new-unconfirmed-390');
    await newPage.unroute('**/api/auth/invitations/*/accept');
    await newPage.getByRole('button', { name: '같은 정보로 다시 수락' }).click();
    await newPage.getByText('초대 수락 결과를 확인하지 못했습니다.').waitFor();
    check('a later consumed-invitation response does not erase the original uncertainty', await newPage.getByLabel('비밀번호 (8자 이상)').inputValue() === 'audit-invite-password-1');
    const newLoginPopup = newPage.waitForEvent('popup');
    await newPage.getByRole('link', { name: '로그인해 확인 (새 탭)' }).click();
    const newLogin = await newLoginPopup;
    await newLogin.getByLabel('이메일', { exact: true }).fill(newInviteEmail);
    await newLogin.getByLabel('비밀번호', { exact: true }).fill('audit-invite-password-1');
    await newLogin.getByRole('button', { name: '로그인', exact: true }).click();
    await newLogin.waitForURL('**/staff');
    check('new invite account logs in with the original password after a lost response', true);
    const newMemberCount = await f.harness.database.query('SELECT count(*)::int AS count FROM accounts WHERE lower(email)=lower($1)', [newInviteEmail]);
    check('new invite retry does not create a duplicate account', newMemberCount.rows[0].count === 1);
    await newContext.close();

    // Existing accounts must retain their password and can verify their new
    // membership in the organization picker after a lost response.
    const existingId = `invite-existing-${f.suffix}`;
    const existingEmail = `${existingId}@example.test`;
    await f.helpers.insertAccount(f.harness.database, { orgId: f.helpers.LEGACY_ORG, id: existingId, role: 'MANAGER', name: '합성 기존 초대', email: existingEmail });
    const existingInvite = await write(ownerCookie, '/api/auth/invitations', { commandId: crypto.randomUUID(), name: '합성 기존 초대', email: existingEmail, role: 'STAFF' });
    assert.ok(existingInvite.status < 300);
    const existingContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await addCookie(existingContext, await f.helpers.sessionCookie(f.harness, existingId));
    const existingPage = await existingContext.newPage();
    existingPage.on('pageerror', (error) => errors.push(error.message));
    await existingPage.goto(`${f.baseUrl}/invite/${existingInvite.json.token}`);
    let existingInviteCommit = 0;
    await existingPage.route('**/api/auth/invitations/*/accept', async (route) => {
      const actual = await route.fetch();
      existingInviteCommit = actual.status();
      await route.fulfill({ status: 502, contentType: 'application/json', body: '{}' });
    });
    await existingPage.getByRole('button', { name: '초대 수락', exact: true }).click();
    await existingPage.getByText('초대 수락 결과를 확인하지 못했습니다.').waitFor();
    check('existing invite lost response follows a real membership commit', existingInviteCommit === 201 && await existingPage.getByRole('heading', { name: '초대를 수락했습니다' }).count() === 0);
    const uncertainMembership = existingPage.getByRole('region', { name: '조직 선택', exact: true });
    await uncertainMembership.getByLabel('전환할 조직', { exact: true }).waitFor();
    check('existing invite membership is visible directly on the invitation', (await uncertainMembership.getByLabel('전환할 조직', { exact: true }).locator('option').evaluateAll((options, id) => options.some((option) => option.value === id), cOrg.id)));
    await existingPage.mouse.move(0, 0);
    // A secondary action keeps the quiet Astryx fill; the point is that it is not the orange primary.
    await existingPage.waitForFunction(() => {
      const retry = Array.from(document.querySelectorAll('button')).find((button) => button.textContent.includes('같은 초대 다시 수락'));
      return retry?.getAttribute('data-product-variant') === 'secondary' && getComputedStyle(retry).backgroundColor !== getComputedStyle(document.documentElement).getPropertyValue('--brand');
    });
    await existingPage.screenshot({ path: `${OUT}/invite-existing-unconfirmed-390.png`, fullPage: true });
    await inspect(existingPage, 'invite-existing-unconfirmed-390');
    await existingPage.unroute('**/api/auth/invitations/*/accept');
    await existingPage.getByRole('button', { name: '같은 초대 다시 수락' }).click();
    await existingPage.getByText('초대 수락 결과를 확인하지 못했습니다.').waitFor();
    check('existing invite remains unconfirmed after a subsequent consumed-invitation response', await uncertainMembership.getByLabel('전환할 조직', { exact: true }).isVisible());
    await uncertainMembership.getByLabel('전환할 조직', { exact: true }).selectOption(cOrg.id);
    await uncertainMembership.getByRole('button', { name: '이 조직으로 이동' }).click();
    await existingPage.waitForURL('**/staff');
    check('existing invite allows an explicit switch to the confirmed membership', true);
    await existingContext.close();

    // Shared accounts are known up front: do not open a reset form and then
    // surprise the owner with a global-effect refusal. The API also fails
    // closed against a stale client or direct request.
    await first.reload();
    // The tab choice rides the URL hash across the reload; this check lives on the member list.
    await first.getByRole('tab', { name: '구성원', exact: true }).click();
    const memberRow = first.getByRole('list', { name: '구성원 목록', exact: true }).locator('li').filter({ hasText: f.manager.email });
    // Account actions live in the member drawer opened from the row.
    await memberRow.getByRole('button').first().click();
    const memberDrawer = first.locator('[role="group"][aria-label="상세 내용"]:visible').first().locator('xpath=ancestor::*[self::aside or @role="dialog" or @role="complementary"][1]');
    const reset = memberDrawer.getByRole('button', { name: '비밀번호 재설정', exact: true });
    check('known shared account offers no enabled password reset', await reset.count() === 0 || await reset.isDisabled());
    check('shared account explains the cross-organization restriction before input', /공유|여러 조직/.test(await memberDrawer.innerText()) && await first.locator('#reset-password').count() === 0);
    const refusedReset = await write(ownerCookie, `/api/auth/accounts/${f.manager.id}/password`, { password: 'SyntheticNeverApplied!2026', commandId: crypto.randomUUID() });
    check('shared account API refuses a global password change', refusedReset.status === 403 && refusedReset.json.code === 'SHARED_ACCOUNT_GLOBAL_EFFECT', refusedReset.json);
    check('shared account password hash remains unchanged', (await f.harness.database.query('SELECT password_hash FROM accounts WHERE id=$1', [f.manager.id])).rows[0].password_hash === hashBefore);
    await capture(first, 'shared-password-reset-restricted-upfront-1280');
    await memberDrawer.getByRole('button', { name: '이 조직 소속 사용 중지', exact: true }).click();
    await first.getByRole('button', { name: /소속.*중지.*확인|사용 중지한다|이 조직 소속만 사용 중지/ }).click();
    await first.getByText(/사용 중지했습니다/, { exact: false }).first().waitFor();
    const membership = (await f.harness.database.query('SELECT active FROM organization_memberships WHERE org_id=$1 AND account_id=$2', [cOrg.id, f.manager.id])).rows[0];
    check('deactivation changes only C membership, not the global account or A membership', membership.active === false && (await f.harness.database.query('SELECT active FROM accounts WHERE id=$1', [f.manager.id])).rows[0].active === true && (await f.harness.database.query('SELECT active FROM organization_memberships WHERE org_id=$1 AND account_id=$2', [a.organizationId, f.manager.id])).rows[0].active === true);
    const joinedPanel = await openAccount(invitePage);
    await joinedPanel.getByRole('button', { name: '소속 다시 확인', exact: true }).click();
    await joinedPanel.getByLabel('전환할 조직', { exact: true }).selectOption(a.organizationId);
    check('remaining single membership is not automatically selected', (await api(managerSession, '/api/auth/organizations')).json.activeOrganizationId === null && new URL(invitePage.url()).pathname === '/staff');
    await capture(invitePage, 'membership-revoked-explicit-selection-390');
    await joinedPanel.getByRole('button', { name: '이 조직으로 이동', exact: true }).click();
    await invitePage.waitForURL('**/console');
    // Synthetic final revocation of the remaining membership proves that an
    // authenticated org-less identity has an honest empty state, not a login loop.
    await f.harness.database.query('UPDATE organization_memberships SET active=false WHERE account_id=$1', [f.manager.id]);
    await invitePage.goto(f.baseUrl + '/login');
    await invitePage.getByRole('heading', { name: '작업할 조직을 선택하세요', exact: true }).waitFor();
    await invitePage.getByText(/활성 조직 소속이 없습니다/, { exact: false }).first().waitFor();
    const none = await api(managerSession, '/api/auth/me');
    check('zero-membership identity remains authenticated with truthful no-membership state', none.status === 403 && none.json.code === 'NO_ORGANIZATION_MEMBERSHIP' && new URL(invitePage.url()).pathname === '/console');
    await capture(invitePage, 'zero-membership-not-login-loop-390');
    await inviteContext.close();
    check('organization workflows have no unexpected page errors', errors.length === 0, errors);
    check('response-loss fixtures only replace committed successes', routeFailures.length === 0, routeFailures);
    finished = true;
  } finally {
    fs.writeFileSync(`${OUT}/route-failures.json`, JSON.stringify(routeFailures, null, 2), { mode: 0o600 });
    if (!finished && browser) {
      for (const [contextIndex, context] of browser.contexts().entries()) {
        for (const [pageIndex, page] of context.pages().entries()) {
          await page.screenshot({ path: `${OUT}/failure-context-${contextIndex}-page-${pageIndex}.png`, fullPage: false }).catch((error) => console.error('Failure capture unavailable:', error.message));
        }
      }
    }
    fs.writeFileSync(`${OUT}/verification.json`, JSON.stringify({ build: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8'), checks, requests, errors, axe, simulation: 'Disposable explicit-org task schema; synthetic role rows/assignment; actual UI/API commands. Committed response losses and no real messaging credentials.' }, null, 2), { mode: 0o600 });
    console.log(`Organization UI evidence: ${OUT}`);
    if (browser) await browser.close();
    await f.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
