'use strict';

// 행사 준비 한 바퀴: 기획 → 준비(참가자에게 공개) → 신청 열기 → 행사 시작 전 확인. 격리된 API·PostgreSQL에서 실제 명령으로 진행한다.
// 지키는 것: 묻는 창은 스스로 저장하지 않는다 · 공개해도 신청은 열리지 않는다 · 신청을 열면 받는 방식과 신청서가 함께 올라간다 ·
// 응답을 잃어도 같은 요청을 한 번만 처리하고 「저장되지 않습니다」라고 단정하지 않는다 · 적다 만 이름은 저장되지 않는다 · 천 명짜리 명단에서도 숫자가 잘리지 않는다.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { atStep, closeStep, openSettingsBasics, pickMenu, settleLayout, topWindow } = require('./ui-journey-helpers.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

const OUT = path.join(process.env.EVENTOUCH_CAPTURE_ROOT || defaultCaptureDir(`round-preparation-${runStamp()}`), 'after');
const OPERATOR_CAP = 12;
const KEYBOARD_CAP = 40;
const NAME = '모집 준비 흐름 검증 행사';

async function main() {
  prepareCaptureDir(OUT);
  process.env.TMPDIR = ensureRunTmpDir(OUT);
  const checks = [], renders = [], journeys = [], errors = [], states = [];
  const check = (name, ok, detail = null) => {
    checks.push({ name, ok: Boolean(ok), detail });
    assert.ok(ok, `${name}: ${JSON.stringify(detail)}`);
  };
  let f, browser, failure;
  try {
    f = await startAuditFixture();
    browser = await launchBrowser();
    const bootstrap = async () => (await f.helpers.requestJson(f.harness.baseUrl, '/api/bootstrap', { cookie: f.manager.cookie })).json.state;
    const grant = (id, scopes) => f.harness.database.query('UPDATE memberships SET write_permissions=$3::jsonb WHERE account_id=$1 AND event_id=$2', [f.manager.id, id, JSON.stringify(scopes)]);
    for (const width of [1280, 390]) {
      const id = `${f.eventId}-preparation-${width}`;
      const base = `/console/events/${id}`;
      const slug = `preparation-${width}-${f.suffix.slice(0, 12)}`;
      await f.helpers.insertEvent(f.harness.database, { orgId: f.helpers.LEGACY_ORG, id, slug,
        payload: { id, slug, name: NAME, stage: 'DRAFT', date: '2027-01-16', start: '09:00', end: '17:00', capacity: 100, features: [] },
        workspace: f.helpers.emptyWorkspace(),
      });
      await f.helpers.insertMembership(f.harness.database, f.manager.id, id, ['all']);
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
      await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(f.manager.cookie.slice('etko_session='.length)), domain: '127.0.0.1', path: '/' }]);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', e => errors.push(e.message));
      const writes = [];
      page.on('request', r => { if (r.method() === 'POST' && new URL(r.url()).pathname === `/api/events/${id}/commands`) writes.push(JSON.parse(r.postData())); });
      const snapshot = async label => {
        const s = await bootstrap();
        const event = s.events.find(e => e.id === id), workspace = s.workspaces[id];
        const pub = await f.helpers.requestJson(f.harness.baseUrl, `/api/public/events/${slug}`);
        const state = { width, label, stage: event.stage, registrationOpen: workspace.registrationOpen, capacity: event.capacity,
          formVersion: workspace.formVersion, publishedVersion: Number(workspace.publishedVersion) || 0, homeDesignPublished: Boolean(workspace.pageExperience?.publishedAt),
          publicStatus: pub.status, desks: workspace.desks.length };
        states.push(state); return state;
      };
      const capture = async label => {
        await settleLayout(page);
        await page.screenshot({ path: `${OUT}/${width}-${label}.png`, fullPage: true });
        await page.screenshot({ path: `${OUT}/${width}-${label}-viewport.png`, fullPage: false });
        const measure = await page.evaluate(() => {
          const top = [...document.querySelectorAll('[aria-modal="true"]')].at(-1);
          const box = top?.getBoundingClientRect();
          return { overflow: document.documentElement.scrollWidth - innerWidth, window: box ? { left: Math.round(box.left), right: Math.round(box.right), top: Math.round(box.top), bottom: Math.round(box.bottom) } : null, wide: innerWidth, tall: innerHeight };
        });
        renders.push({ width, label, ...measure });
        check(`${width} ${label} no overflow`, measure.overflow <= 0, measure);
        check(`${width} ${label} window stays inside the screen`, !measure.window || (measure.window.left >= 0 && measure.window.top >= 0 && measure.window.right <= measure.wide && measure.window.bottom <= measure.tall), measure);
      };
      const phase = async (name, fn) => {
        const task = { width, name, operations: 0 };
        await fn(async step => { task.operations += 1; await step(); });
        journeys.push(task);
        check(`${width} ${name} stays within ${OPERATOR_CAP} presses`, task.operations <= OPERATOR_CAP, task);
      };
      const home = page.locator('[data-event-home]');
      const now = page.locator('#event-stage [aria-current="step"]');
      const form = page.locator('[data-form-home]');
      const linkRow = page.locator('[data-row="link"]');
      const press = async (key, name) => (await atStep(page, key)).getByRole('button', { name, exact: true }).click();
      const choose = async (key, choice) => (await atStep(page, key)).locator(`[data-choice="${choice}"]`).click();

      await page.goto(f.baseUrl + base); await home.waitFor();
      let s = await snapshot('draft-home');
      check(`${width} a draft event is hidden from participants`, s.stage === 'DRAFT' && s.publicStatus === 404 && !s.registrationOpen && !s.homeDesignPublished, s);
      check(`${width} home names the stage and offers only the next one`, /기획/.test(await now.innerText()) && await page.locator('[data-stage-next]').count() === 1 && await page.locator('[data-stage-next="READY"]').count() === 1);
      check(`${width} home counts applications, confirmed, waiting and missing`, (await home.getByRole('list', { name: '참가자', exact: true }).getByRole('link').allInnerTexts()).map(row => row.replace(/\s+/g, '')).join() === '신청0명,참가확정0명,승인대기0명,미입장0명');
      check(`${width} the first thing to do is opening applications`, await page.locator('[data-task]').first().getAttribute('data-task') === 'people');
      await capture('01-draft-home');

      await phase('기획 → 준비', async act => {
        await act(() => page.locator('[data-stage-next="READY"]').click());
        const ask = await atStep(page, 'ready');
        check(`${width} the question says what participants will see and that applications stay closed`, /기획 단계로 되돌릴 수 없습니다/.test(await ask.innerText()) && /참가자 페이지에서 행사 안내와 공지사항이 보입니다/.test(await ask.innerText()) && /「양식 설정」에서 열 때까지/.test(await ask.innerText()));
        await capture('02-ready-question');
        check(`${width} asking has not written anything`, (await snapshot('ready-question')).stage === 'DRAFT' && writes.length === 0);
        await act(() => ask.getByRole('button', { name: '취소', exact: true }).click());
        await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
        check(`${width} answering no writes nothing`, (await snapshot('ready-refused')).stage === 'DRAFT' && writes.length === 0);
        await act(() => page.locator('[data-stage-next="READY"]').click());
        await act(() => press('ready', '준비로 넘어가기'));
        await page.getByText('준비 단계로 넘어갔습니다. 참가자가 행사 페이지를 볼 수 있습니다.', { exact: true }).waitFor();
        s = await snapshot('ready');
        check(`${width} participants can open the page, applications stay closed`, s.stage === 'READY' && s.publicStatus === 200 && !s.registrationOpen && !s.homeDesignPublished, s);
        await page.waitForFunction(() => /준비/.test(document.querySelector('#event-stage [aria-current="step"]')?.textContent ?? ''));
        check(`${width} home moved on to the next stage`, await page.locator('[data-stage-next="LIVE"]').count() === 1 && await page.locator('[data-stage-next="READY"]').count() === 0);
        await capture('03-ready-home');
      });

      const anon = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const publicPage = await anon.newPage();
      publicPage.on('pageerror', e => errors.push(e.message));
      await publicPage.goto(`${f.baseUrl}/event/${slug}/home`);
      await publicPage.getByRole('button', { name: '모바일 티켓' }).waitFor();
      // 2026-12-23 (owner 그림): 네 칸(모바일 티켓 · 행사 안내 · 공지사항 · 프로그램)이 기능과 무관하게 항상 있다. 티켓·공지는 버튼, 행사 안내·프로그램은 화면으로 가는 링크다.
      const menu = publicPage.getByRole('navigation', { name: '참가 메뉴' });
      check(`${width} the participant's home shows the four tiles`,
        (await menu.locator('[data-home-tile]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-home-tile')))).join() === 'qr,guide,notice,program'
        && await menu.getByRole('button').count() === 2 && await menu.getByRole('link', { name: /^행사 안내/ }).isVisible() && await menu.getByRole('button', { name: /^공지사항/ }).isVisible());
      check(`${width} nothing that is not there yet is offered, and no ticket QR`, await menu.getByRole('button', { name: /럭키드로우|룰렛|투표|부스/ }).count() === 0 && await publicPage.locator('[aria-label*="입장 및 퇴장용 QR"]').count() === 0);
      await publicPage.screenshot({ path: `${OUT}/${width}-public-ready-home.png`, fullPage: true });

      await phase('신청 열기', async act => {
        await act(() => page.locator('[data-task="people"]').getByRole('link').click());
        await form.waitFor();
        check(`${width} the task leads to 양식 설정`, new URL(page.url()).pathname === `${base}/form`);
        const before = await snapshot('before-open');
        await act(() => page.locator('[data-intake="open"]').click());
        let step = await atStep(page, 'count');
        await act(() => step.getByLabel('정원', { exact: true }).fill('120'));
        await capture('04-how-many');
        await act(() => step.getByRole('button', { name: '다음', exact: true }).click());
        step = await atStep(page, 'approve');
        await act(() => step.getByRole('button', { name: /^제가 확인하고 확정/ }).click());
        step = await atStep(page, 'review');
        const said = await step.innerText();
        check(`${width} the last question lists every answer before anything is saved`, /120명까지/.test(said) && /확인하고 확정/.test(said) && /이름, 연락처/.test(said.replace(/\s+/g, ' ')) && writes.length === 1, said);
        check(`${width} it warns that nobody can be asked and that the consent text is a draft`, /문의처가 없습니다/.test(said) && /법률 검토를 받기 전의 초안/.test(said));
        await capture('05-open-question');
        await act(() => step.getByRole('button', { name: '신청 받기', exact: true }).click());
        const link = await atStep(page, 'link');
        check(`${width} the link and QR come right after`, (await link.innerText()).includes(`/event/${slug}/register`) && await link.getByRole('img', { name: /참가 신청 QR/ }).count() >= 1);
        s = await snapshot('open');
        check(`${width} opening saved the answers and put the form up together`, s.registrationOpen && s.capacity === 120 && s.publishedVersion > before.publishedVersion && s.publishedVersion === s.formVersion && !s.homeDesignPublished, s);
        await capture('06-link');
        await act(() => link.getByRole('button', { name: '확인', exact: true }).click());
        await linkRow.getByText('신청을 받고 있습니다 · 신청 0명 / 정원 120명', { exact: true }).waitFor();
      });
      await publicPage.goto(`${f.baseUrl}/event/${slug}/register`);
      await publicPage.locator('form[data-ask]').waitFor();
      await publicPage.screenshot({ path: `${OUT}/${width}-public-application.png`, fullPage: true });
      await anon.close();

      await phase('행사 시작 전 확인', async act => {
        await page.goto(f.baseUrl + base); await home.waitFor();
        check(`${width} home has nothing left to do about applications`, await page.locator('[data-task="people"]').count() === 0);
        const quiet = writes.length;
        await act(() => page.locator('[data-stage-next="LIVE"]').click());
        let step = await atStep(page, 'live');
        const said = await step.innerText();
        // 입장을 받을 출입구가 없어도 막지 않는다: 시작할 때 함께 만든다고 미리 말한다(owner 2026-12-28: 시작하려고 다른 화면에 다녀오지 않는다).
        check(`${width} starting says the day, that nobody is confirmed and that a gate will be made`, /행사일은 1월 16일.*오늘이 아닙니다/.test(said) && /아직 참가 확정된 사람이 없습니다/.test(said) && /입장을 받을 출입구 「입장」을 함께 만듭니다/.test(said), said);
        check(`${width} it does not talk about assigning staff or an unpublished design`, !/배정|미게시|꾸미기/.test(said));
        await capture('07-start-question');
        await act(() => step.getByRole('button', { name: '취소', exact: true }).click());
        await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
        s = await snapshot('start-refused');
        check(`${width} looking at it writes nothing`, s.stage === 'READY' && s.desks === 0 && writes.length === quiet, s);
        // 출입구를 만들 권한이 없으면 시작 명령도 거절된다: 누르기 전에 말한다.
        await grant(id, ['settings']);
        await page.reload(); await home.waitFor();
        await act(() => page.locator('[data-stage-next="LIVE"]').click());
        step = await atStep(page, 'live');
        check(`${width} an account that cannot make a gate is told so before pressing`, /입장을 받을 출입구가 없습니다/.test(await step.innerText()) && await step.getByRole('button', { name: '행사 시작', exact: true }).isDisabled());
        await closeStep(page);
        await grant(id, ['all']);
      });

      // 적다 만 이름: 닫을 때 한 번 묻고, 그만두면 저장하지 않고 눌렀던 버튼으로 돌아온다.
      await page.goto(`${f.baseUrl}${base}/settings`);
      let ask = await openSettingsBasics(page, 'name');
      const quiet = writes.length;
      await ask.getByLabel('행사 이름', { exact: true }).fill('저장 전 행사 이름');
      await page.keyboard.press('Escape');
      const quit = page.locator('[data-step-dialog][data-small="quit"]');
      await quit.getByRole('heading', { name: '그만 고칠까요?', exact: true }).waitFor();
      await capture('08-unsaved-name');
      await quit.getByRole('button', { name: '계속 고치기', exact: true }).click();
      ask = await atStep(page, 'basics-name');
      check(`${width} staying keeps the unsaved name`, await ask.getByLabel('행사 이름', { exact: true }).inputValue() === '저장 전 행사 이름');
      await page.keyboard.press('Escape');
      await quit.getByRole('button', { name: '그만 고치기', exact: true }).click();
      await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
      check(`${width} leaving returns to the button that opened it`, await page.locator('[data-row="basics"]').getByRole('button', { name: /고치기/ }).evaluate(e => e === document.activeElement));
      check(`${width} an unsaved name is not saved`, writes.length === quiet && (await bootstrap()).events.find(e => e.id === id).name === NAME);
      // 다른 줄 하나를 고쳐도 그것만 저장된다.
      ask = await openSettingsBasics(page, 'time');
      await ask.getByLabel('끝나는 시간', { exact: true }).fill('18:00');
      await ask.getByRole('button', { name: '바꾸기', exact: true }).click();
      await (await atStep(page, 'basics')).getByText(/오후 6:00|18:00/).first().waitFor();
      const saved = (await bootstrap()).events.find(e => e.id === id);
      check(`${width} changing the time saves only the time`, saved.end === '18:00' && saved.name === NAME && saved.date === '2027-01-16' && saved.capacity === 120 && writes.length === quiet + 1, saved);
      await closeStep(page);
      if (width === 1280) {
        await page.evaluate(() => document.activeElement?.blur());
        const back = page.locator('#console-rail-nav [data-menu-section="home"]');
        let stops = 0;
        while (stops < KEYBOARD_CAP && !await back.evaluate(e => e === document.activeElement)) { await page.keyboard.press('Tab'); stops += 1; }
        check(`${width} 행사 홈 can be reached with the keyboard`, await back.evaluate(e => e === document.activeElement), { stops });
      }

      // 신청을 닫았다가 다시 열 때 응답을 잃는다. 자동으로 한 번 더 보내고도 모르면 모른다고 말하고, 다시 눌러도 두 번 올리지 않는다.
      await page.goto(`${f.baseUrl}${base}/form`); await form.waitFor();
      await pickMenu(linkRow, '신청 그만 받기');
      check(`${width} closing asks and says what stays`, /이미 신청한 사람과 티켓은 그대로 있습니다/.test(await (await atStep(page, 'stop')).innerText()) && (await snapshot('stop-question')).registrationOpen);
      await press('stop', '그만 받기');
      await page.locator('[data-intake="open"]').waitFor();
      check(`${width} applications are closed`, !(await snapshot('closed')).registrationOpen);
      const previous = (await snapshot('before-loss')).publishedVersion;
      const attempts = [];
      await page.route(`**/api/events/${id}/commands`, async route => {
        const body = route.request().postDataJSON();
        if (body.command !== 'form.publish') return route.continue();
        attempts.push(body);
        const response = await route.fetch();
        if (attempts.length <= 2) return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'audit: committed response lost' }) });
        return route.fulfill({ response });
      });
      await page.locator('[data-intake="open"]').click();
      await press('count', '다음');
      await (await atStep(page, 'approve')).getByRole('button', { name: /^제가 확인하고 확정/ }).click();
      await press('review', '신청 받기');
      let review = await atStep(page, 'review');
      await review.getByRole('alert').filter({ hasText: '응답을 확인하지 못했습니다' }).waitFor();
      check(`${width} the same request was sent again by itself, once`, attempts.length === 2 && JSON.stringify(attempts[0]) === JSON.stringify(attempts[1]));
      await capture('09-lost-answer');
      // 이미 열렸을 수 있다: 닫으려 하면 「아직 신청을 받지 않습니다」라고 하지 않는다.
      await review.getByRole('button', { name: '닫기', exact: true }).click();
      check(`${width} closing now does not claim that nothing happened`, /확인하지 않고 닫을까요\?/.test(await quit.innerText()) && /이미 저장됐을 수 있습니다/.test(await quit.innerText()) && !/아직 신청을 받지 않습니다/.test(await quit.innerText()));
      await capture('10-lost-answer-leaving');
      await quit.getByRole('button', { name: '계속 확인하기', exact: true }).click();
      review = await atStep(page, 'review');
      await review.getByRole('button', { name: '신청 받기', exact: true }).click();
      await atStep(page, 'link');
      s = await snapshot('recovered');
      check(`${width} pressing again finds it open and does not put the form up twice`, s.registrationOpen && s.publishedVersion === previous && new Set(attempts.map(a => a.commandId)).size === 1, { attempts: attempts.length, s });
      await closeStep(page);
      await page.unroute(`**/api/events/${id}/commands`);
      check(`${width} nothing is left to be confirmed on the page`, await page.getByRole('region', { name: '처리 결과 확인', exact: true }).count() === 0);
      await capture('11-form-open-again');
      await page.addScriptTag({ content: axeSource });
      const violations = await page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map(n => n.target.join(' ')) })));
      check(`${width} 양식 설정 axe serious critical zero`, violations.length === 0, violations);

      const eventRow = await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [id]);
      const workspaceRow = await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [id]);
      check(`${width} the stored event is ready, open and has no gate`, eventRow.rows[0].payload.stage === 'READY' && workspaceRow.rows[0].payload.registrationOpen === true && !workspaceRow.rows[0].payload.pageExperience?.publishedAt && workspaceRow.rows[0].payload.desks.length === 0);
      check(`${width} only the expected commands were sent`, writes.filter(w => w.command === 'event.stage').length === 1 && writes.filter(w => w.command === 'form.close').length === 1 && writes.every(w => ['event.stage', 'event.basics.save', 'form.publish', 'form.close'].includes(w.command)), writes.map(w => w.command));

      if (width === 390) {
        // 실제 천 명: 대기 명단·승인 대기가 섞인 명단과 정원 없음, 그리고 아주 큰 정원.
        const boundaryId = `${id}-boundary`;
        await f.helpers.insertEvent(f.harness.database, { orgId: f.helpers.LEGACY_ORG, id: boundaryId, slug: `boundary-${f.suffix.slice(0, 12)}`,
          payload: { id: boundaryId, slug: `boundary-${f.suffix.slice(0, 12)}`, name: '긴 행사 이름과 대기 명단 정원 표시 경계 검증', stage: 'READY', date: '2027-01-16', start: '09:00', end: '17:00', capacity: 0, features: [] }, workspace: f.helpers.emptyWorkspace() });
        await f.helpers.insertMembership(f.harness.database, f.manager.id, boundaryId, ['all']);
        const setup = async (command, payload) => {
          const r = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${boundaryId}/commands`, { method: 'POST', cookie: f.manager.cookie, body: { commandId: randomUUID(), command, payload } });
          assert.ok(r.status >= 200 && r.status < 300, `${command}: ${r.status} ${JSON.stringify(r.json)}`); return r.json;
        };
        const people = (await setup('participant.import', { rows: Array.from({ length: 1000 }, (_, i) => ({ name: `준비 참가자 ${i + 1}`, phone: `0107${String(i + 1).padStart(7, '0')}`, company: '경계 검증' })) })).participants;
        await setup('participant.status', { ids: people.slice(0, 20).map(p => p.id), status: 'WAITLIST' });
        await setup('participant.status', { ids: people.slice(20, 353).map(p => p.id), status: 'PENDING' });
        await setup('form.publish', { expectedFormVersion: (await bootstrap()).workspaces[boundaryId].formVersion });
        const boundary = `${f.baseUrl}/console/events/${boundaryId}`;
        await page.goto(boundary); await home.waitFor();
        check('people waiting and people to approve are both kept without a limit', /333명/.test(await page.locator('[data-task="pending"]').innerText()) && /20명/.test(await page.locator('[data-task="waiting"]').innerText()) && /정원 제한이 없어/.test(await page.locator('[data-task="waiting"]').innerText()));
        await capture('12-thousand-people');
        const event = (await bootstrap()).events.find(e => e.id === boundaryId);
        await setup('event.update', { name: event.name, slug: event.slug, date: event.date, start: event.start, end: event.end, clientId: event.clientId || '', capacity: 1234567890 });
        for (const size of [320, 390, 768, 1024, 1280]) {
          await page.setViewportSize({ width: size, height: 900 });
          await page.goto(boundary); await home.waitFor();
          await settleLayout(page);
          const numbers = await home.locator('ul[aria-label="참가자"] a b, section[aria-labelledby="home-entry"] b').evaluateAll(nodes => nodes.map(e => {
            const range = document.createRange(); range.selectNodeContents(e);
            return { value: e.textContent, lines: range.getClientRects().length, right: Math.round(range.getBoundingClientRect().right), room: Math.round(e.closest('a, section').getBoundingClientRect().right) };
          }));
          check(`${size} four-digit counts stay on one line inside their box`, numbers.some(n => n.value === '1,000') && numbers.every(n => n.lines === 1 && n.right <= n.room), numbers);
          check(`${size} home fits the screen`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          await page.goto(`${boundary}/form`); await form.waitFor();
          await settleLayout(page);
          check(`${size} a very large limit is shown whole`, (await linkRow.innerText()).includes('신청 1,000명 / 정원 1,234,567,890명') && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await linkRow.innerText());
          if ([320, 1280].includes(size)) await page.screenshot({ path: `${OUT}/boundary-counts-${size}.png`, fullPage: true });
        }
      }
      await context.close();
    }
    check('no browser runtime errors', errors.length === 0, errors);
  } catch (e) {
    failure = String(e.stack || e);
    throw e;
  } finally {
    fs.writeFileSync(`${OUT}/verification.json`, JSON.stringify({ ok: !failure, build: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(),
      environment: 'isolated API + random PostgreSQL schema; real commands; anonymous public context; no deployed data',
      caps: { operator: OPERATOR_CAP, keyboard: KEYBOARD_CAP }, measurement: 'Each press or fill is one operation. No task time or comprehension claims.',
      checks, journeys, renders, states, errors, failure: failure || null }, null, 2), { mode: 0o600 });
    if (browser) await browser.close();
    if (f) await f.close();
  }
  console.log(`Preparation audit: ${checks.length} checks, ${journeys.length} phases; ${OUT}/verification.json`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
