'use strict';

// 데스크 접속 주소와 한 명씩 처리 (현장 장비 기획서 H02·H03, HT01·HT03·HT04; docs/design-decisions.md HD1~HD6).
// 실제 빌드·API·브라우저로 본다: 로그인 화면을 거쳐 데스크 주소로 들어오고, 키보드 입력(스캐너처럼 한 번에 + Enter)으로
// A를 처리한 뒤 B를 찍으면 안내와 함께 거절되고, 명찰 인쇄(가짜 인쇄 창) 뒤 「다음 참가자」를 눌러야 B가 처리된다.
// 퇴장은 명찰 없이 끝나고, 두 데스크는 각자 한 명씩 잡고 있고, 읽다 만 바코드는 단계를 넘기지 않는다.
// 접속 주소 복사와 접속 QR 대화상자(운영자 전용 띠)도 본다. 실제 프린터·스캐너는 쓰지 않는다(scripts/device-checklist.md).
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, FIXTURE_PASSWORD } = require('./audit-fixture.cjs');

const REFUSED = '지금 참가자 처리가 끝나지 않아 방금 찍은 티켓은 처리하지 않았습니다. 「다음 참가자」를 누른 뒤 다시 찍어 주세요.';
const BANNER = '운영자 전용 · 로그인 필요 · 참가자 티켓 아님';

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'desk-hold'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const checks = [];
  const pass = (name) => { checks.push(name); console.log(`ok ${checks.length} ${name}`); };
  const errors = [];
  const pages = [];
  try {
    const command = async (name, payload) => {
      const response = await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/commands`, {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: f.manager.cookie, origin: f.harness.baseUrl },
        body: JSON.stringify({ commandId: `hold-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, command: name, payload }),
      });
      const json = await response.json();
      assert.ok(response.status < 300, `${name}: ${response.status} ${JSON.stringify(json)}`);
      return json;
    };
    const workspace = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const checksOf = async (person) => (await workspace()).checks.filter((check) => check.participantId === person.id && check.corrected !== true);
    const people = (await workspace()).participants.filter((person) => person.status === 'APPROVED');
    assert.ok(people.length >= 6, 'the fixture has enough approved people');
    const [a, b, c, d, e, g, h, i] = people;
    const deskA = f.deskId;
    const deskB = (await command('desk.save', { name: '감사 입장 데스크 B', action: 'IN', mode: 'desk', open: true })).desk.id;
    const deskOut = (await command('desk.save', { name: '감사 퇴장 데스크', action: 'OUT', mode: 'desk', open: true })).desk.id;
    const addressOf = (desk, as) => `${f.baseUrl}/console/events/${f.eventId}/operations?desk=${encodeURIComponent(desk)}&as=${as}`;

    browser = await launchBrowser();
    const open = async ({ width = 1280, height = 800, cookie = null } = {}) => {
      const context = await browser.newContext({ viewport: { width, height }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
      // 인쇄 창은 열리지 않는다: 호출만 기록하고 곧바로 닫힌 것처럼 afterprint를 보낸다(다른 감사와 같은 방식).
      await context.addInitScript(() => {
        window.__printed = 0;
        window.print = () => { window.__printed += 1; window.dispatchEvent(new Event('afterprint')); };
      });
      if (cookie) await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(cookie.slice('etko_session='.length)), httpOnly: true, sameSite: 'Lax', url: f.baseUrl }]);
      const page = await context.newPage();
      pages.push(page);
      page.setDefaultTimeout(15000);
      page.on('pageerror', (error) => errors.push(error.message));
      return page;
    };
    const noOverflow = async (page, label) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `horizontal overflow: ${label}`);
    const smallTargets = (page, scope) => page.evaluate((selector) => [...document.querySelectorAll(`${selector} button, ${selector} a[href]`)]
      .filter((node) => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
      .map((node) => ({ text: node.textContent.trim().slice(0, 20), h: Math.round(node.getBoundingClientRect().height), w: Math.round(node.getBoundingClientRect().width) }))
      .filter((box) => box.h < 44 && box.w < 44 ? true : box.h < 44), scope);
    const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });
    // 스캐너처럼: 포커스된 칸 없이 한 번에 입력하고 Enter로 끝낸다.
    const scan = async (page, code) => {
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
      await page.keyboard.type(code);
      await page.keyboard.press('Enter');
    };
    const result = (page) => page.getByRole('region', { name: '스캔 결과', exact: true });
    const buttonNames = (page) => result(page).getByRole('button').evaluateAll((nodes) => nodes.map((node) => node.textContent.trim()));
    const waitForResult = async (page, person, kicker = '입장 처리됨') => {
      await result(page).getByText(kicker, { exact: true }).waitFor();
      await result(page).getByText(person.name, { exact: true }).first().waitFor();
    };
    const printed = (page) => page.evaluate(() => window.__printed);
    // 스캔을 받을 준비가 된 데스크 화면: 「입장 받는 중」·「퇴장 받는 중」 문구는 준비됐을 때만 나온다.
    const ready = (page) => page.getByText(/^(입장|퇴장) 받는 중$/).first().waitFor();

    // 1) 실제 주소로 로그인한다: 로그인 화면을 거쳐 ?desk=&as= 가 그대로 돌아온다.
    const laptop = await open();
    await laptop.goto(addressOf(deskA, 'IN'), { waitUntil: 'networkidle' });
    await laptop.waitForURL(/\/login/);
    await laptop.locator('#login-email').fill(f.manager.email);
    await laptop.locator('#login-password').fill(FIXTURE_PASSWORD);
    await laptop.getByRole('button', { name: '로그인', exact: true }).click();
    await laptop.waitForURL(/\/console\/events\/[^/]+\/operations\?.*desk=/);
    const back = new URL(laptop.url());
    assert.equal(back.searchParams.get('desk'), deskA);
    assert.equal(back.searchParams.get('as'), 'IN');
    await ready(laptop);
    pass('the desk address goes through the login screen and returns to the same desk and direction');

    // 2) A를 처리하면 결과가 남는다: 주 동작은 「명찰 인쇄」, 보조는 「인쇄 없이 다음」, 「다음 참가자」는 아직 없다.
    await scan(laptop, a.ticket);
    await waitForResult(laptop, a);
    await laptop.waitForTimeout(2500); // 예전 자동 넘김(1.5초·5초)보다 길게 기다려도 그대로다.
    await waitForResult(laptop, a);
    const printStep = await buttonNames(laptop);
    assert.ok(printStep.includes('명찰 인쇄') && printStep.includes('인쇄 없이 다음'), `print step buttons: ${printStep}`);
    assert.ok(!printStep.includes('다음 참가자'), 'no 다음 참가자 before the name tag is dealt with');
    assert.equal((await checksOf(a)).length, 1, 'the entry is already committed (IO-D02)');
    await noOverflow(laptop, 'print step 1280');
    assert.deepEqual(await smallTargets(laptop, '[aria-label="스캔 결과"]'), [], 'result buttons are at least 44px tall');
    await shot(laptop, '01-print-step-1280');
    pass('IN with a name tag holds at 명찰 인쇄 / 인쇄 없이 다음 and the entry is already committed');

    // 3) 보류 중 B를 찍으면 줄 세우지 않고 안내와 함께 거절한다.
    await scan(laptop, b.ticket);
    await laptop.getByText(REFUSED, { exact: true }).waitFor();
    await laptop.waitForTimeout(400);
    assert.equal((await checksOf(b)).length, 0, 'the second ticket was not processed');
    await waitForResult(laptop, a);
    await noOverflow(laptop, 'refused 1280');
    await shot(laptop, '02-refused-notice-1280');
    pass('a ticket scanned during the hold is refused with the notice and nothing is queued');

    // 4) 읽다 만 바코드(티켓 모양이 아닌 긴 입력)의 Enter는 포커스된 버튼을 누르지 못한다.
    const printAttempts = await printed(laptop);
    await laptop.evaluate(() => [...document.querySelectorAll('[aria-label="스캔 결과"] button')].find((node) => node.textContent.trim() === '명찰 인쇄')?.focus());
    await laptop.keyboard.type('978020137962');
    await laptop.keyboard.press('Enter');
    await laptop.waitForTimeout(500);
    await waitForResult(laptop, a);
    assert.equal(await laptop.getByRole('region', { name: '명찰 미리보기' }).count(), 0, 'the misread Enter did not press 명찰 인쇄');
    assert.equal(await printed(laptop), printAttempts);
    assert.deepEqual((await buttonNames(laptop)).includes('다음 참가자'), false);
    pass('a non-ticket burst never presses the focused button or advances the hold');

    // 4b) 스캐너 접미사(Enter 두 번)와 1~3자 오독: 거절된 스캔 바로 뒤의 Enter가 포커스된 버튼을 누르거나 안내를 지우지 못한다(리뷰 6).
    const focusPrimary = () => laptop.evaluate(() => [...document.querySelectorAll('[aria-label="스캔 결과"] button')].find((node) => node.textContent.trim() === '명찰 인쇄')?.focus());
    await focusPrimary();
    await laptop.keyboard.type(b.ticket);
    await laptop.keyboard.press('Enter');
    await laptop.keyboard.press('Enter'); // CR+LF 접미사처럼 곧바로 한 번 더
    await laptop.keyboard.press('Tab');
    await laptop.waitForTimeout(500);
    assert.equal(await laptop.getByRole('region', { name: '명찰 미리보기' }).count(), 0, 'the scanner suffix did not press 명찰 인쇄');
    assert.equal(await printed(laptop), printAttempts);
    await laptop.getByText(REFUSED, { exact: true }).waitFor();
    assert.equal((await checksOf(b)).length, 0);
    await focusPrimary();
    await laptop.keyboard.type('77'); // 스캐너 속도로 들어온 1~3자 오독
    await laptop.keyboard.press('Enter');
    await laptop.waitForTimeout(400);
    assert.equal(await laptop.getByRole('region', { name: '명찰 미리보기' }).count(), 0, 'a fast two-character misread did not press 명찰 인쇄');
    pass('a scanner suffix and a fast short misread never press the focused button or clear the refusal');

    // 4c) 같은 거절이 되풀이되면 안내가 새로 읽히고(요소가 다시 만들어진다) 소리 경로가 다시 탄다.
    await laptop.evaluate(() => { window.__refusalNode = [...document.querySelectorAll('[role="alert"]')].find((node) => node.textContent.includes('처리하지 않았습니다')); });
    assert.equal(await laptop.evaluate(() => Boolean(window.__refusalNode)), true);
    await scan(laptop, b.ticket);
    await laptop.waitForFunction(() => { const node = [...document.querySelectorAll('[role="alert"]')].find((item) => item.textContent.includes('처리하지 않았습니다')); return node && node !== window.__refusalNode; });
    pass('a repeated refusal is announced again as a fresh alert');

    // 4d) 이름으로 찾기·코드 입력·카메라·도착 카드는 「다음 참가자」 전까지 열리지 않는다(리뷰 1·2). 명단 행으로 B를 입장시킬 수도 없다.
    const nameSearch = laptop.getByRole('button', { name: /^이름으로 찾기/ });
    assert.equal(await nameSearch.isDisabled(), true, '이름으로 찾기 is off during the hold');
    const camera = laptop.getByRole('button', { name: '카메라 켜기', exact: true });
    if (await camera.count()) {
      assert.equal(await camera.first().isDisabled(), true, '카메라 켜기 is off during the hold');
      assert.notEqual(await camera.first().evaluate((node) => node.className.includes('primary')), true, 'no second orange primary');
    }
    const codeEntry = laptop.getByRole('button', { name: '코드 직접 입력', exact: true });
    assert.equal(await codeEntry.isDisabled(), true, '코드 직접 입력 is off during the hold');
    assert.equal(await laptop.locator('#staff-ticket').count(), 0, 'no code field is open for a scanner burst to land in');
    assert.equal((await checksOf(b)).length, 0);
    pass('name search, code entry and the camera are off during the hold; no second entry starts');

    // 5) 명찰 인쇄 → 인쇄 창(가짜) → 닫기 → 「다음 참가자」가 주 동작이 된다. 종이가 나왔다고 말하지 않고 확인을 맡긴다.
    await result(laptop).getByRole('button', { name: '명찰 인쇄', exact: true }).click();
    const preview = laptop.getByRole('region', { name: '명찰 미리보기' });
    await preview.waitFor();
    await preview.getByRole('button', { name: '인쇄하기', exact: true }).click();
    await laptop.waitForFunction(() => window.__printed >= 1);
    await preview.getByRole('button', { name: '닫기', exact: true }).click();
    await preview.waitFor({ state: 'detached' });
    const doneNames = await buttonNames(laptop);
    assert.ok(doneNames.includes('다음 참가자') && !doneNames.includes('인쇄 없이 다음'), `done step buttons: ${doneNames}`);
    await result(laptop).getByText('명찰이 나왔는지 확인하고 전달한 뒤 「다음 참가자」를 누르세요.', { exact: true }).waitFor();
    assert.equal(await laptop.evaluate(() => document.activeElement?.textContent?.trim()), '다음 참가자', 'focus returns to the primary after the print dialog closes');
    assert.equal((await checksOf(a)).length, 1, 'printing created no second entry');
    await noOverflow(laptop, 'done step 1280');
    await shot(laptop, '03-done-step-1280');
    pass('after a print attempt the primary is 다음 참가자 with the paper-check wording; the entry stays single');

    // 6) 「다음 참가자」 뒤에는 B가 처리된다.
    await result(laptop).getByRole('button', { name: '다음 참가자', exact: true }).click();
    await result(laptop).waitFor({ state: 'detached' });
    await scan(laptop, b.ticket);
    await waitForResult(laptop, b);
    assert.equal((await checksOf(b)).length, 1);
    assert.equal(await laptop.getByText(REFUSED, { exact: true }).count(), 0, 'the refusal notice is gone once the next person is scanned');
    // 인쇄 없이 넘어가기: 명찰이 필요 없는 사람도 있다. 처리 기록은 그대로 남는다.
    // 키보드로: Tab 다음 120ms 뒤 Enter. 스캔 직후가 아니면 사람의 빠른 Tab·Enter는 막히지 않는다(리뷰 P1-2).
    await laptop.waitForTimeout(600);
    await laptop.evaluate(() => [...document.querySelectorAll('[aria-label="스캔 결과"] button')].find((node) => node.textContent.trim() === '명찰 인쇄')?.focus());
    await laptop.keyboard.press('Tab');
    await laptop.waitForTimeout(120);
    assert.equal(await laptop.evaluate(() => document.activeElement?.textContent?.trim()), '인쇄 없이 다음', 'Tab moved to the secondary button');
    await laptop.keyboard.press('Enter');
    await result(laptop).waitFor({ state: 'detached' });
    assert.equal((await checksOf(b)).length, 1);
    pass('다음 참가자 accepts the next ticket; 인쇄 없이 다음 moves on without touching the record');

    // 7) 재입장과 명찰 없는 데스크는 처음부터 「다음 참가자」 하나다. (퇴장 뒤 같은 사람을 다시 입장시킨다)
    // 8) 퇴장 데스크: 명찰 문구 없이 「다음 참가자」만.
    const exit = await open({ cookie: f.manager.cookie });
    await exit.goto(addressOf(deskOut, 'OUT'), { waitUntil: 'networkidle' });
    await exit.waitForURL(/\/operations\?/);
    await ready(exit);
    await scan(exit, a.ticket);
    await waitForResult(exit, a, '퇴장 처리됨');
    await exit.waitForTimeout(2000);
    const exitButtons = await buttonNames(exit);
    assert.deepEqual(exitButtons.filter((name) => ['다음 참가자', '명찰 인쇄', '인쇄 없이 다음'].includes(name)), ['다음 참가자'], `exit buttons: ${exitButtons}`);
    assert.equal(await result(exit).getByText(/명찰/).count(), 0, 'the exit result has no name tag wording');
    await noOverflow(exit, 'exit 1280');
    await shot(exit, '04-out-complete-1280');
    await scan(exit, c.ticket);
    await exit.getByText(REFUSED, { exact: true }).waitFor();
    assert.equal((await checksOf(c)).length, 0);
    await result(exit).getByRole('button', { name: '다음 참가자', exact: true }).click();
    await result(exit).waitFor({ state: 'detached' });
    pass('OUT completes with only 다음 참가자 and no name tag wording');

    // 9) 병행: 두 입장 데스크(두 노트북)가 각자 한 명을 잡고 있다. 한쪽의 거절·다음 참가자는 다른 쪽에 영향이 없다.
    const second = await open({ cookie: f.manager.cookie });
    await second.goto(addressOf(deskB, 'IN'), { waitUntil: 'networkidle' });
    await ready(second);
    await scan(laptop, d.ticket);
    await waitForResult(laptop, d);
    await scan(second, e.ticket);
    await waitForResult(second, e);
    await scan(laptop, g.ticket);
    await laptop.getByText(REFUSED, { exact: true }).waitFor();
    assert.equal((await checksOf(g)).length, 0);
    await waitForResult(second, e);
    assert.equal(await second.getByText(REFUSED, { exact: true }).count(), 0, 'the refusal belongs to the desk that was scanned');
    await second.getByRole('button', { name: '인쇄 없이 다음', exact: true }).click();
    await second.getByRole('button', { name: '인쇄 없이 다음', exact: true }).waitFor({ state: 'detached' });
    await waitForResult(laptop, d);
    assert.equal((await checksOf(d)).length, 1);
    assert.equal((await checksOf(e)).length, 1);
    pass('two desks in parallel each hold their own participant');

    // 10) 접속 주소: 「출입구 설정」 줄의 ⋯ › 「다른 기기에서 열기」 창 하나에 주소와 QR이 함께 있다.
    // 보류 중이던 결과는 새로 불러오면 사라진다(출입은 이미 확정).
    const gateMenu = async (page) => {
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/operations?setup=1`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '감사 입장 데스크 B 더 보기', exact: true }).click();
      await page.getByRole('menuitem', { name: '고치기', exact: true }).waitFor();
      return page.getByRole('menuitem', { name: '다른 기기에서 열기', exact: true });
    };
    const openAccess = async (page) => {
      await (await gateMenu(page)).click();
      const access = page.getByRole('dialog').filter({ hasText: '다른 기기에서 이 출입구 열기' });
      await access.getByText(BANNER, { exact: true }).waitFor();
      assert.equal(await access.locator('svg title').filter({ hasText: '감사 입장 데스크 B 운영자 접속 QR' }).count(), 1, 'the QR says it is for operators');
      return access;
    };
    const access = await openAccess(laptop);
    const shown = addressOf(deskB, 'IN').replace(f.baseUrl, new URL(f.baseUrl).origin);
    await access.getByText(shown, { exact: true }).waitFor();
    assert.doesNotMatch(shown, /\/staff|enterHref|ticket/);
    await access.getByRole('button', { name: '주소 복사', exact: true }).click();
    await access.getByRole('button', { name: '복사했습니다', exact: true }).waitFor();
    assert.equal(await laptop.evaluate(() => navigator.clipboard.readText()), shown);
    await noOverflow(laptop, 'access qr 1280');
    assert.deepEqual(await smallTargets(laptop, '[role="dialog"]'), [], 'dialog buttons are at least 44px tall');
    await shot(laptop, '05-access-link-qr-1280');
    await access.getByRole('button', { name: '확인', exact: true }).click();
    await access.waitFor({ state: 'detached' });
    pass('the gate row offers its address with copy and an operator-only QR');

    // 중지된 데스크에는 주소를 보이지 않는다.
    await command('desk.set-open', { id: deskB, open: false });
    assert.equal(await (await gateMenu(laptop)).count(), 0, 'a stopped desk shows no address');
    await command('desk.set-open', { id: deskB, open: true });
    pass('a stopped desk shows no access address');

    // 11) 없는 데스크 주소: 안내를 보이고 다른 데스크를 고르지 않는다.
    const lost = await open({ cookie: f.manager.cookie });
    await lost.goto(addressOf('desk-that-was-deleted', 'IN'), { waitUntil: 'networkidle' });
    await lost.getByText('주소의 출입구를 찾을 수 없습니다. 출입구를 선택하세요.', { exact: true }).waitFor();
    assert.equal(await lost.locator('#staff-desk').inputValue().catch(() => ''), '', 'no other desk was chosen for the person');
    await shot(lost, '06-missing-desk-1280');
    pass('an address naming a missing desk says so and picks no other desk');

    // 11b) 자동 출력: 명찰 자동 인쇄가 켜져 있으면 출력이 지나간 뒤 포커스가 「다음 참가자」로 오고, 같은 말이 두 번 나오지 않는다(리뷰 5·nit).
    const autoPage = await open({ cookie: f.manager.cookie });
    await autoPage.addInitScript(() => { try { window.localStorage.setItem('eventouch.nametag-auto', 'on'); } catch { /* 선택은 메모리에도 남는다 */ } });
    await autoPage.goto(addressOf(deskB, 'IN'), { waitUntil: 'networkidle' });
    await ready(autoPage);
    await scan(autoPage, h.ticket);
    await waitForResult(autoPage, h);
    await autoPage.waitForFunction(() => window.__printed >= 1);
    await result(autoPage).getByRole('button', { name: '다음 참가자', exact: true }).waitFor();
    await autoPage.waitForFunction(() => document.activeElement?.textContent?.trim() === '다음 참가자');
    assert.equal(await result(autoPage).getByText(/명찰이 나왔는지|종이 명찰이 나왔는지/).count(), 1, 'one paper-check line, not two');
    await shot(autoPage, '13-auto-print-done-1280');
    await result(autoPage).getByRole('button', { name: '다음 참가자', exact: true }).click();
    pass('with automatic printing the primary takes focus once the print went out, and the paper-check line is not doubled');
    // 11b-2) 재입장은 자동 인쇄를 건너뛴다: 퇴장한 사람(a)을 이 탭(뽑은 기억 없음)에서 다시 입장시키면 인쇄 창을 열지 않는다.
    // 처음 입장 때 받은 명찰이 있다. 잃어버린 경우에만 보조 「명찰 인쇄」로 직접 뽑는다.
    const printedBefore = await printed(autoPage);
    await scan(autoPage, a.ticket);
    await waitForResult(autoPage, a, '재입장 처리됨');
    await autoPage.waitForTimeout(1500);
    assert.equal(await printed(autoPage), printedBefore, 'a re-entry does not open the print dialog by itself');
    assert.equal(await result(autoPage).getByText(/명찰 인쇄를 준비|인쇄 창에 출력을 보냈습니다/).count(), 0, 'no automatic print status for a re-entry');
    const reentryButtons = await buttonNames(autoPage);
    assert.ok(reentryButtons.includes('다음 참가자'), `re-entry buttons: ${reentryButtons}`);
    assert.ok(!reentryButtons.includes('인쇄 없이 다음'), 're-entry is not held at the print step');
    await shot(autoPage, '13b-auto-print-reentry-skipped-1280');
    await result(autoPage).getByRole('button', { name: '다음 참가자', exact: true }).click();
    pass('with automatic printing on, a re-entry does not print and goes straight to 다음 참가자');

    // 11c) 스태프 계정(DESK-03·06): 배정된 데스크는 같은 주소로 열고(방향 전환 없음), 배정 밖 데스크는 찾을 수 없다. 배정을 회수하면 다음 스캔은 서버가 거절한다.
    // 쿠키를 넣지 않고 실제 로그인 화면으로 들어온다(DESK-04): 스태프도 /staff로 돌려지지 않고 이 주소의 데스크로 온다(리뷰 P1-1).
    const staffPage = await open();
    await staffPage.goto(addressOf(deskA, 'IN'), { waitUntil: 'networkidle' });
    await staffPage.waitForURL(/\/login/);
    await staffPage.locator('#login-email').fill(f.staff.email);
    await staffPage.locator('#login-password').fill(FIXTURE_PASSWORD);
    await staffPage.getByRole('button', { name: '로그인', exact: true }).click();
    await staffPage.waitForURL(/\/console\/events\/[^/]+\/operations\?.*desk=/);
    assert.equal(new URL(staffPage.url()).searchParams.get('desk'), deskA);
    assert.equal(new URL(staffPage.url()).searchParams.get('as'), 'IN');
    await ready(staffPage);
    assert.equal(await staffPage.getByText('프로그램', { exact: true }).count(), 0, 'no 프로그램 tab for a staff account');
    assert.equal(await staffPage.getByText('경품 지급', { exact: true }).count(), 0, 'no 경품 지급 tab for a staff account');
    assert.equal(await staffPage.getByRole('group', { name: '찍으면 처리할 일' }).count(), 0, 'a staff account cannot switch the desk direction');
    await scan(staffPage, i.ticket);
    await waitForResult(staffPage, i);
    assert.equal((await checksOf(i)).length, 1, 'the assigned staff account admitted through the desk address');
    await shot(staffPage, '14-staff-desk-url-1280');
    // 배정 밖 데스크 주소: 찾을 수 없다는 안내만 나오고 그 데스크로 입장을 받지 않는다.
    const otherStaff = await open({ cookie: f.staff.cookie });
    await otherStaff.goto(addressOf(deskOut, 'OUT'), { waitUntil: 'networkidle' });
    await otherStaff.getByText('주소의 출입구를 찾을 수 없습니다. 출입구를 선택하세요.', { exact: true }).waitFor();
    assert.equal(await otherStaff.getByText('퇴장 받는 중', { exact: true }).count(), 0, 'an unassigned desk is not opened for the staff account');
    // 근무 중 배정 회수: 같은 화면에서 다음 스캔은 서버가 거절하고 기록은 늘지 않는다.
    const assignmentId = (await f.harness.database.query('SELECT id FROM staff_assignments WHERE account_id=$1 AND event_id=$2 AND active', [f.staff.id, f.eventId])).rows[0].id;
    await command('staff.unassign', { id: assignmentId });
    await staffPage.getByRole('button', { name: '인쇄 없이 다음', exact: true }).click();
    await scan(staffPage, c.ticket);
    await staffPage.waitForTimeout(2500);
    assert.equal((await checksOf(c)).length, 0, 'the revoked staff account admitted nobody');
    assert.equal(await staffPage.getByText('입장 처리됨', { exact: true }).count(), 0);
    pass('an assigned staff account runs the desk address (no direction switch); a revoked or unassigned one cannot');

    // 12) 휴대폰 폭(390): 같은 단계가 한 열로 읽히고 넘치지 않는다.
    const phone = await open({ width: 390, height: 844, cookie: f.manager.cookie });
    await phone.goto(addressOf(deskB, 'IN'), { waitUntil: 'networkidle' });
    await ready(phone);
    const people2 = (await workspace()).participants.filter((person) => person.status === 'APPROVED' && !person.everIn);
    assert.ok(people2.length >= 2, 'two more people for the phone width');
    await scan(phone, people2[0].ticket);
    await waitForResult(phone, people2[0]);
    await noOverflow(phone, 'print step 390');
    assert.deepEqual(await smallTargets(phone, '[aria-label="스캔 결과"]'), [], 'result buttons are at least 44px tall at 390');
    await shot(phone, '07-print-step-390');
    await scan(phone, people2[1].ticket);
    await phone.getByText(REFUSED, { exact: true }).waitFor();
    await noOverflow(phone, 'refused 390');
    // 거절 안내는 결과 칸 안에 있어 스테이지를 밀지 않는다: 「인쇄 없이 다음」이 화면 안에 그대로 있다(리뷰 8).
    assert.equal(await result(phone).getByText(REFUSED, { exact: true }).count(), 1, 'the refusal sits inside the result panel');
    const skip = await result(phone).getByRole('button', { name: '인쇄 없이 다음', exact: true }).boundingBox();
    assert.ok(skip && skip.y >= 0 && skip.y + skip.height <= 844, `인쇄 없이 다음 stays reachable at 390: ${JSON.stringify(skip)}`);
    await shot(phone, '08-refused-notice-390');
    await result(phone).getByRole('button', { name: '명찰 인쇄', exact: true }).click();
    const phonePreview = phone.getByRole('region', { name: '명찰 미리보기' });
    await phonePreview.getByRole('button', { name: '인쇄하기', exact: true }).click();
    await phone.waitForFunction(() => window.__printed >= 1);
    await phonePreview.getByRole('button', { name: '닫기', exact: true }).click();
    await result(phone).getByText('명찰이 나왔는지 확인하고 전달한 뒤 「다음 참가자」를 누르세요.', { exact: true }).waitFor();
    await noOverflow(phone, 'done step 390');
    assert.equal(await phone.locator('[aria-label="스캔 결과 상세"]').evaluate((node) => node.scrollTop), 0, 'the name is back in view after the preview closes');
    await shot(phone, '09-done-step-390');
    await result(phone).getByRole('button', { name: '다음 참가자', exact: true }).click();
    // 작은 휴대폰(360x640): 아래에 붙은 버튼 줄이 이름을 가리지 않는다. 거절 안내가 뜬 뒤에도, 명찰 미리보기를 닫은 뒤에도 그렇다.
    await phone.setViewportSize({ width: 360, height: 640 });
    const nameAndButtons = async (label, page = phone) => {
      const seen = await result(page).evaluate((region) => {
        const name = [...region.querySelectorAll('p[aria-hidden="true"]')].find((node) => node.getClientRects().length).getBoundingClientRect();
        const onTop = [name.top + 2, name.bottom - 2].every((y) => { const hit = document.elementFromPoint(name.left + name.width / 2, y); return hit?.tagName === 'P' && region.contains(hit); });
        const buttons = [...region.querySelectorAll('button')].filter((node) => /^(명찰 인쇄|인쇄 없이 다음|다음 참가자)$/.test(node.textContent.trim())).map((node) => node.getBoundingClientRect());
        return { onTop, name: [name.top, name.bottom].map(Math.round), buttons: buttons.map((box) => [box.top, box.bottom].map(Math.round)) };
      });
      assert.ok(seen.onTop, `the name is readable ${label}: ${JSON.stringify(seen)}`);
      assert.ok(seen.buttons.length && seen.buttons.every(([top, bottom]) => top >= 0 && bottom <= 640), `the buttons are on screen ${label}: ${JSON.stringify(seen)}`);
    };
    await scan(phone, people2[1].ticket);
    await waitForResult(phone, people2[1]);
    await nameAndButtons('after the scan');
    await scan(phone, people2[0].ticket);
    await phone.getByText(REFUSED, { exact: true }).waitFor();
    await nameAndButtons('with the refusal');
    await result(phone).getByRole('button', { name: '명찰 인쇄', exact: true }).click();
    await phonePreview.getByRole('button', { name: '닫기', exact: true }).click();
    await phonePreview.waitFor({ state: 'detached' });
    await phone.waitForFunction(() => document.activeElement?.textContent?.trim() === '명찰 인쇄');
    await nameAndButtons('after closing the name tag preview');
    await shot(phone, '09b-small-phone-360');
    await result(phone).getByRole('button', { name: '인쇄 없이 다음', exact: true }).click();
    await phone.setViewportSize({ width: 390, height: 844 });
    const phoneExit = await open({ width: 390, height: 844, cookie: f.manager.cookie });
    await phoneExit.goto(addressOf(deskOut, 'OUT'), { waitUntil: 'networkidle' });
    await ready(phoneExit);
    await scan(phoneExit, people2[0].ticket);
    await waitForResult(phoneExit, people2[0], '퇴장 처리됨');
    await noOverflow(phoneExit, 'out 390');
    await shot(phoneExit, '10-out-complete-390');
    // 받을 경품이 남은 사람: 창을 닫으면 목록이 버튼 줄에 붙어 커진다. 작은 휴대폰에서도 이름과 「다음 참가자」가 함께 보인다.
    await result(phoneExit).getByRole('button', { name: '다음 참가자', exact: true }).click();
    await command('reward.create', { participantId: people2[1].id, name: '합성 경품', method: 'ONSITE' });
    await phoneExit.setViewportSize({ width: 360, height: 640 });
    await scan(phoneExit, people2[1].ticket);
    const prizes = phoneExit.getByRole('dialog', { name: `${people2[1].name}님이 받을 경품이 있습니다` });
    await prizes.getByRole('button', { name: '닫기', exact: true }).click();
    await prizes.waitFor({ state: 'detached' });
    await result(phoneExit).getByRole('region', { name: '경품 확인 및 수령', exact: true }).waitFor();
    await nameAndButtons('after closing the prize window', phoneExit);
    await shot(phoneExit, '10b-prizes-left-360');
    await openAccess(phone);
    await noOverflow(phone, 'access qr 390');
    assert.deepEqual(await smallTargets(phone, '[role="dialog"]'), [], 'dialog buttons are at least 44px tall at 390');
    await shot(phone, '11-access-qr-390');
    pass('the hold and the access dialog fit a 390px phone width');

    assert.deepEqual(errors, [], 'no page errors');
    console.log(`Desk hold audit: ${checks.length} checks passed`);
  } catch (error) {
    // 실패한 순간의 화면을 남긴다(증거는 캡처 폴더에만).
    for (const [index, page] of pages.entries()) await page.screenshot({ path: path.join(out, `fail-${index}.png`) }).catch(() => {});
    throw error;
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
