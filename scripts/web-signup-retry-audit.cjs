'use strict';

// Synthetic end-to-end signup/retry and staff/report journey. The first
// request reaches the real isolated API/PG before a response is lost. All
// response injections are disclosed; no supplier or user data is contacted.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const http = require('node:http');
const path = require('node:path');
const axe = require('axe-core').source;
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { confirmInitialStaffDesk, typeTicket } = require('./audit-staff-direction.cjs');
const { answerAsk, fillApplication, sendApplication, waitForAsk } = require('./audit-apply.cjs');

const OUT = process.env.EVENTOUCH_CAPTURE_ROOT
  ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'signup-retry')
  : defaultCaptureDir(`signup-retry-${runStamp()}`);

async function main() {
  prepareCaptureDir(OUT);
  process.env.TMPDIR = ensureRunTmpDir(OUT);
  const fixture = await startAuditFixture();
  const checks = [];
  const errors = [];
  const check = (name, ok) => { checks.push({ name, ok: Boolean(ok) }); assert.ok(ok, name); };
  let browser;
  let completed = false;
  const workspace = async () => (await fixture.harness.database.query(
    'SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId],
  )).rows[0].payload;
  try {
    browser = await launchBrowser();
    const scenarios = [
      { name: 'committed-502', width: 390, phone: '01098761231', first: '502', next: '429' },
      { name: 'committed-network-loss', width: 320, phone: '01098761232', first: 'abort', next: '409' },
      { name: 'committed-missing-ticket', width: 1280, phone: '01098761233', first: 'empty' },
      { name: 'not-sent-network-loss', width: 390, phone: '01098761234', first: 'not-sent' },
      { name: 'initial-rate-limit', width: 390, phone: '01098761237', first: 'throttle' },
    ];
    let journeyPerson;
    for (const scenario of scenarios) {
      const context = await browser.newContext({ viewport: { width: scenario.width, height: scenario.width === 1280 ? 900 : 844 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      const attempts = [];
      await page.route('**/api/events/*/signup', async route => {
        attempts.push(route.request().postDataJSON());
        if (attempts.length === 1) {
          if (scenario.first === 'not-sent') return route.abort('failed');
          if (scenario.first === 'throttle') return route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"fixture rate limit"}' });
          const actual = await route.fetch();
          check(`${scenario.name}: original committed`, actual.status() === 201);
          if (scenario.first === 'abort') return route.abort('failed');
          if (scenario.first === 'empty') return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
          return route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"fixture response lost"}' });
        }
        if (attempts.length === 2 && scenario.next) {
          return route.fulfill({ status: Number(scenario.next), contentType: 'application/json', body: '{"error":"fixture retry error"}' });
        }
        return route.continue();
      });
      await page.goto(`${fixture.baseUrl}/event/${fixture.slug}/register`);
      await fillApplication(page, { name: '재확인 검증 참가자', phone: scenario.phone });
      await sendApplication(page);
      // 결과를 모르는 동안에는 화면 전체가 그 말과 「다시 확인」 하나로 바뀐다: 답을 고칠 칸이 없으니 같은 신청만 다시 보낸다.
      const notice = page.locator('form[data-ask="retry"]');
      await notice.waitFor();
      const heading = notice.getByRole('heading', { name: '신청 결과를 확인하지 못했습니다', exact: true });
      const retry = page.getByRole('button', { name: '신청 결과 다시 확인', exact: true });
      await retry.waitFor({ state: 'visible' });
      check(`${scenario.name}: answers cannot be changed while the result is unknown`, await notice.locator('input').count() === 0 && await notice.getByRole('button').count() === 1);
      check(`${scenario.name}: focus reaches explanation`, await heading.evaluate(el => el === document.activeElement));
      check(`${scenario.name}: warning explains possible commit and reload`, (await notice.innerText()).includes('이미 신청되었을 수 있습니다') && (await notice.innerText()).includes('새로고침하거나 닫지 마세요'));
      await page.keyboard.press('Tab');
      check(`${scenario.name}: support link is keyboard reachable`, await page.getByRole('link', { name: '행사 안내 (새 탭)', exact: true }).evaluate(el => el === document.activeElement));
      await page.keyboard.press('Tab');
      check(`${scenario.name}: retry is next in keyboard order`, await retry.evaluate(el => el === document.activeElement));
      check(`${scenario.name}: no personal data or request id persisted`, await page.evaluate(({ phone, id }) =>
        ![localStorage, sessionStorage].some(storage => Object.entries(storage).some(([key, value]) => `${key}${value}`.includes(phone) || `${key}${value}`.includes(id))),
      { phone: scenario.phone, id: attempts[0].commandId }));
      if (scenario.name === 'committed-502') {
        const dialogPromise = page.waitForEvent('dialog', { timeout: 5000 });
        const reload = page.reload({ timeout: 5000 }).catch(() => null);
        const dialog = await dialogPromise;
        check('uncertain signup asks before browser reload', dialog.type() === 'beforeunload');
        await dialog.dismiss();
        await reload;
        check('cancelled reload keeps the original attempt', await notice.isVisible() && await heading.isVisible());
      }
      const geometry = await page.evaluate(() => {
        const notice = document.querySelector('form[data-ask="retry"] h2').getBoundingClientRect();
        const button = document.querySelector('[data-bottom-action] button').getBoundingClientRect();
        return { noticeTop: notice.top, noticeBottom: notice.bottom, buttonTop: button.top, buttonBottom: button.bottom, height: innerHeight, width: innerWidth, documentWidth: document.documentElement.scrollWidth, buttonHeight: button.height };
      });
      check(`${scenario.name}: the explanation and its one button are both on screen`, geometry.noticeTop >= 0 && geometry.buttonBottom <= geometry.height + 1 && geometry.buttonHeight >= 44 && geometry.documentWidth <= geometry.width + 1);
      await page.screenshot({ path: path.join(OUT, `${scenario.name}-uncertain-viewport.png`), fullPage: false });
      await page.screenshot({ path: path.join(OUT, `${scenario.name}-uncertain-full.png`), fullPage: true });
      if (scenario.next) {
        await retry.click();
        await page.waitForFunction(() => document.querySelector('[data-bottom-action] button')?.disabled === false);
        check(`${scenario.name}: later ${scenario.next} does not discard request`, await notice.isVisible() && await retry.isVisible());
      }
      const responsePromise = page.waitForResponse(response => response.url().includes('/signup') && response.request().method() === 'POST');
      await retry.click();
      const response = await responsePromise;
      check(`${scenario.name}: every retry sends the original body`, attempts.every(body => JSON.stringify(body) === JSON.stringify(attempts[0])));
      check(`${scenario.name}: real receipt or first commit returns`, response.status() === (['not-sent', 'throttle'].includes(scenario.first) ? 201 : 200));
      await page.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).waitFor();
      await page.waitForURL(url => url.pathname.endsWith('/ticket') && !url.searchParams.has('ticket'));
      check(`${scenario.name}: ticket opens without bearer in address`, !new URL(page.url()).searchParams.has('ticket'));
      const people = (await workspace()).participants.filter(person => person.phone === scenario.phone);
      check(`${scenario.name}: exactly one participant`, people.length === 1);
      if (scenario.name === 'committed-502') journeyPerson = people[0];
      await page.screenshot({ path: path.join(OUT, `${scenario.name}-ticket.png`), fullPage: true });
      await context.close();
    }

    // Two submit events in one turn must not make two outbound requests.
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      let requests = 0;
      page.on('request', request => { if (request.method() === 'POST' && request.url().includes('/signup')) requests += 1; });
      await page.goto(`${fixture.baseUrl}/event/${fixture.slug}/register`);
      await fillApplication(page, { name: '중복 클릭 검증', phone: '01098761238' });
      await page.evaluate(() => {
        const form = document.querySelector('form[data-ask="send"]');
        form.requestSubmit();
        form.requestSubmit();
      });
      await page.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).waitFor();
      check('same-turn double submit sends one request', requests === 1);
      check('same-turn double submit creates one person', (await workspace()).participants.filter(person => person.phone === '01098761238').length === 1);
      await context.close();
    }

    // The real verification/grant and signup endpoints are exercised through
    // a loopback-only fake SMS supplier. The product normally blocks mock SMS
    // on this screen; the fixture explicitly exposes simulated Solapi state.
    {
      let code = '';
      const supplier = http.createServer((req, res) => {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          try {
            const message = JSON.parse(body).messages[0];
            code = String(message.text).match(/인증번호 (\d{6})/)?.[1] || '';
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ groupInfo: { groupId: 'fixture-local' }, failedMessageList: [] }));
          } catch {
            res.writeHead(400);
            res.end();
          }
        });
      });
      await new Promise(resolve => supplier.listen(0, '127.0.0.1', resolve));
      let verifiedFixture;
      try {
        verifiedFixture = await startAuditFixture({ fixtureSolapiHost: `http://127.0.0.1:${supplier.address().port}` });
        await verifiedFixture.harness.database.query(
          "UPDATE event_workspaces SET payload=jsonb_set(payload,'{verificationRequired}','true'::jsonb) WHERE event_id=$1",
          [verifiedFixture.eventId],
        );
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const page = await context.newPage();
        const attempts = [];
        await page.route('**/api/events/*/signup', async route => {
          attempts.push(route.request().postDataJSON());
          if (attempts.length !== 1) return route.continue();
          const actual = await route.fetch();
          check('verified signup commits before response loss', actual.status() === 201);
          return route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"fixture response lost"}' });
        });
        await page.goto(`${verifiedFixture.baseUrl}/event/${verifiedFixture.slug}/register`);
        const nextLabel = () => page.locator('[data-bottom-action] button').innerText();
        await fillApplication(page, { name: '인증 재확인 참가자' }, { until: 'field:phone' });
        check('phone input precedes its verification action', await nextLabel() === '인증번호 받기' && await page.evaluate(() => {
          const phone = document.querySelector('#field-phone');
          const request = document.querySelector('[data-bottom-action] button');
          return Boolean(phone && request && (phone.compareDocumentPosition(request) & Node.DOCUMENT_POSITION_FOLLOWING));
        }));
        // 인증 전에는 보내는 화면까지 갈 길이 없다: 번호를 비우거나 짧게 적으면 문자도 보내지 않고 그 칸에서 까닭을 말한다.
        let codeRequests = 0;
        page.on('request', request => { if (request.url().includes('/verification/request')) codeRequests += 1; });
        await page.getByRole('button', { name: '인증번호 받기', exact: true }).click();
        await page.locator('#field-phone-error').waitFor();
        check('an empty number asks for no code and returns focus to the phone field', codeRequests === 0 && await page.locator('#field-phone').evaluate(el => el === document.activeElement));
        await page.locator('#field-phone').fill('01098761239');
        check('editing the phone clears its stale error', await page.locator('#field-phone-error').count() === 0);
        check('nothing is submitted before the number is verified', attempts.length === 0 && await page.getByRole('button', { name: '신청하기', exact: true }).count() === 0);
        // 문자를 보내는 동안에는 번호를 바꿀 수 없다. 보낸 번호와 적힌 번호가 어긋날 틈이 없다.
        let releaseRequest;
        let requestArrived;
        const requestSeen = new Promise(resolve => { requestArrived = resolve; });
        const requestGate = new Promise(resolve => { releaseRequest = resolve; });
        await page.route('**/api/public/events/*/verification/request', async route => {
          const actual = await route.fetch();
          requestArrived();
          await requestGate;
          await route.fulfill({ response: actual });
        });
        await page.getByRole('button', { name: '인증번호 받기', exact: true }).click();
        await requestSeen;
        check('the number is held while its code is being sent', await page.locator('#field-phone').evaluate(el => el.readOnly) && await page.getByRole('button', { name: '이전 질문', exact: true }).isDisabled());
        releaseRequest();
        await waitForAsk(page, 'code');
        await page.unroute('**/api/public/events/*/verification/request');
        check('local fake supplier received a code', /^\d{6}$/.test(code));
        // 번호를 바꾸면 앞 번호로 받은 것은 모두 버리고 새로 인증한다.
        await page.getByRole('button', { name: '이전 질문', exact: true }).click();
        await waitForAsk(page, 'field:phone');
        await page.locator('#field-phone').fill('01098761240');
        check('a changed number needs its own code', await nextLabel() === '인증번호 받기');
        await page.getByRole('button', { name: '인증번호 받기', exact: true }).click();
        await waitForAsk(page, 'code');
        // 2026-12-01: 여섯 자리를 입력하면 바로 확인한다. 확인하는 동안에도 적은 번호를 바꾸거나 돌아갈 수 없다.
        let releaseConfirm;
        let confirmArrived;
        const confirmSeen = new Promise(resolve => { confirmArrived = resolve; });
        const confirmGate = new Promise(resolve => { releaseConfirm = resolve; });
        await page.route('**/api/public/events/*/verification/confirm', async route => {
          const actual = await route.fetch();
          confirmArrived();
          await confirmGate;
          await route.fulfill({ response: actual });
        });
        await page.locator('#verify-code').fill(code);
        await confirmSeen;
        check('the code is held while it is being checked', await page.locator('#verify-code').evaluate(el => el.readOnly) && await page.getByRole('button', { name: '이전 질문', exact: true }).isDisabled());
        releaseConfirm();
        await waitForAsk(page, 'field:company');
        await page.unroute('**/api/public/events/*/verification/confirm');
        check('optional affiliation can be skipped and says so', await nextLabel() === '건너뛰기' && await page.locator('#field-company-hint').innerText() === '적지 않고 넘어가도 됩니다.');
        // 인증을 마친 뒤 번호를 바꾸면 그 인증은 새 번호의 것이 아니다.
        await page.getByRole('button', { name: '이전 질문', exact: true }).click();
        await waitForAsk(page, 'field:phone');
        check('a verified number is not asked for again', await nextLabel() === '다음');
        await page.locator('#field-phone').fill('01098761241');
        check('a proof is never carried over to another number', await nextLabel() === '인증번호 받기');
        await page.getByRole('button', { name: '인증번호 받기', exact: true }).click();
        await waitForAsk(page, 'code');
        await page.locator('#verify-code').fill(code);
        await waitForAsk(page, 'field:company');
        await answerAsk(page);
        if (await page.locator('#consent').count()) await page.locator('#consent').check();
        await sendApplication(page);
        await waitForAsk(page, 'retry');
        const responsePromise = page.waitForResponse(response => response.url().includes('/signup') && response.request().method() === 'POST');
        await page.getByRole('button', { name: '신청 결과 다시 확인', exact: true }).click();
        check('used verification grant permits receipt replay', (await responsePromise).status() === 200);
        check('verified retry sends the identical grant and body', attempts.length === 2 && JSON.stringify(attempts[0]) === JSON.stringify(attempts[1]));
        await page.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).waitFor();
        const verified = (await verifiedFixture.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [verifiedFixture.eventId])).rows[0].payload;
        check('verified retry creates one participant', verified.participants.filter(person => person.phone === '01098761241').length === 1);
        await context.close();
      } finally {
        if (verifiedFixture) await verifiedFixture.close();
        await new Promise(resolve => supplier.close(resolve));
      }
    }

    // randomUUID is unavailable in some contexts; a cryptographic fallback is
    // required because the id can replay the newly issued ticket.
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await context.addInitScript(() => Object.defineProperty(window.crypto, 'randomUUID', { value: undefined }));
      const page = await context.newPage();
      let commandId = '';
      page.on('request', request => {
        if (request.method() === 'POST' && request.url().includes('/signup')) commandId = request.postDataJSON().commandId;
      });
      await page.goto(`${fixture.baseUrl}/event/${fixture.slug}/register`);
      await fillApplication(page, { name: '보안 식별자 검증', phone: '01098761236' });
      await sendApplication(page);
      await page.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).waitFor();
      check('fallback request id uses 128 cryptographic bits', /^web-[0-9a-f]{32}$/.test(commandId));
      await context.close();
    }

    // An unambiguous validation rejection is editable and gets a fresh ID;
    // unlike ambiguous failures it must not trap the participant in retry.
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const attempts = [];
      page.on('request', request => {
        if (request.method() === 'POST' && request.url().includes('/signup')) attempts.push(request.postDataJSON());
      });
      await page.goto(`${fixture.baseUrl}/event/${fixture.slug}/register`);
      // 서버까지 보낼 것도 없이 틀린 번호는 그 칸에서 막는다.
      await fillApplication(page, { name: '입력 수정 참가자' }, { until: 'field:phone' });
      await page.locator('#field-phone').fill('123');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('#field-phone-error').waitFor();
      check('an invalid phone is refused before anything is sent', attempts.length === 0);
      check('validation error is associated with the phone input', await page.locator('#field-phone').getAttribute('aria-invalid') === 'true' &&
        (await page.locator('#field-phone').getAttribute('aria-describedby')).split(' ').includes('field-phone-error'));
      const guarded = () => page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
      check('unsaved input receives reload protection', await guarded());
      await page.locator('#field-phone').fill('');
      await page.getByRole('button', { name: '이전 질문', exact: true }).click();
      await waitForAsk(page, 'field:name');
      await page.locator('#field-name').fill('');
      await page.waitForTimeout(50);
      check('clearing every answer removes the reload guard', !(await guarded()));
      // 진짜 서버가 거절한 답(이미 등록된 번호)은 그 질문으로 돌아가 고치고, 고친 신청은 새 신청으로 보낸다.
      await fillApplication(page, { name: '입력 수정 참가자', phone: '01098761236' });
      const validationResponse = page.waitForResponse(response => response.url().includes('/signup') && response.request().method() === 'POST');
      await sendApplication(page);
      check('a duplicate phone is rejected by the real API', (await validationResponse).status() === 409);
      await waitForAsk(page, 'field:phone');
      check('validation rejection leaves phone editable', await page.locator('#field-phone').isEditable() && await page.locator('#field-phone-error').isVisible());
      check('validation rejection is not described as unknown', await page.getByText('신청 결과를 확인하지 못했습니다').count() === 0);
      await answerAsk(page, '01098761235');
      check('only the refused answer is asked again', await page.locator('form[data-ask="send"]').count() === 1);
      await sendApplication(page);
      await page.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).waitFor();
      check('corrected validation error uses a new id', attempts.length === 2 && attempts[0].commandId !== attempts[1].commandId);
      check('corrected validation creates one person', (await workspace()).participants.filter(person => person.phone === '01098761235').length === 1);
      await context.close();
    }

    // The recovered participant's actual ticket is usable by assigned staff,
    // and the resulting real check-in is included in a later report snapshot.
    {
      const staff = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await staff.addCookies([{ name: 'etko_session', value: decodeURIComponent(fixture.staff.cookie.slice('etko_session='.length)), url: fixture.baseUrl }]);
      const page = await staff.newPage();
      await page.goto(`${fixture.baseUrl}/staff/events/${fixture.eventId}`);
      await page.locator('#staff-desk').waitFor();
      if (await page.locator('#staff-desk').inputValue() !== fixture.deskId) await page.locator('#staff-desk').selectOption(fixture.deskId);
      await confirmInitialStaffDesk(page);
      await typeTicket(page, journeyPerson.ticket);
      await page.getByRole('button', { name: '입장 처리', exact: true }).click();
      // HD1: 데스크 한 명씩 처리에서 입장은 「다음 참가자」(명찰 데스크는 「인쇄 없이 다음」)를 누를 때까지 결과로 남는다.
      await page.getByRole('button', { name: /^(다음 참가자|인쇄 없이 다음)$/ }).first().waitFor();
      const after = await workspace();
      check('recovered ticket completes assigned staff check-in', after.participants.find(person => person.id === journeyPerson.id)?.inside === true);
      check('check-in is recorded once', after.checks.filter(item => item.participantId === journeyPerson.id && item.action === 'IN').length === 1);
      await page.screenshot({ path: path.join(OUT, 'staff-checkin.png'), fullPage: true });
      await staff.close();
      const report = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, {
        method: 'POST', cookie: fixture.manager.cookie,
        body: { commandId: crypto.randomUUID(), command: 'report.create', payload: { title: '신청부터 입장까지 검수', sections: ['overview', 'attendance'], color: '#F05A24' } },
      });
      check('manager can create a report after the check-in', report.status >= 200 && report.status < 300);
      check('report snapshot includes the real check-in', report.json.report.snapshot.metrics.checked === 1 && report.json.report.snapshot.metrics.inside === 1);
      const operator = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await operator.addCookies([{ name: 'etko_session', value: decodeURIComponent(fixture.manager.cookie.slice('etko_session='.length)), url: fixture.baseUrl }]);
      const reportPage = await operator.newPage();
      await reportPage.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/reports`);
      await reportPage.locator('#report-detail').waitFor({ timeout: 15000 });
      check('created report is visible to the manager', await reportPage.locator('#report-title').inputValue() === '신청부터 입장까지 검수');
      check('manager can open the report snapshot', await reportPage.locator('#report-detail [data-slide-frame], #report-detail [data-slide]').first().isVisible());
      await reportPage.screenshot({ path: path.join(OUT, 'operator-report.png'), fullPage: true });
      await operator.close();
    }
    check('no unexpected browser runtime errors', errors.length === 0);
    completed = true;
    console.log(`[signup-retry] ${checks.length} checks passed`);
  } finally {
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({
      completed, checks, errors,
      disclosures: ['isolated synthetic events and PostgreSQL', 'Chromium with injected response faults', 'verified flow uses a loopback fake SMS supplier and simulated Solapi state', 'manual ticket input, not a physical scanner', 'report created through real API', 'no external SMS or customer acceptance'],
    }, null, 2), { mode: 0o600 });
    if (browser) await browser.close();
    await fixture.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
