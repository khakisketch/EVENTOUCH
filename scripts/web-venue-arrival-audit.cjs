'use strict';

// Venue arrival end to end on an isolated fixture: a participant phone arrives from a desk
// poster, the desk laptop prints and hands over, two laptops never print twice, an on-site
// signup reaches the same list, a staff phone's scan enters at once, a card handled elsewhere is
// guarded, review cases hold, a desk without name tags is confirmed on a staff phone, and the
// poster prints on whatever paper is chosen. Print is intercepted: no real device is used.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { fillApplication, sendApplication } = require('./audit-apply.cjs');
const { confirmInitialStaffDesk, typeTicket } = require('./audit-staff-direction.cjs');
const { atStep, pickMenu, pressStep } = require('./ui-journey-helpers.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');

const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js', { paths: [path.join(__dirname, '..'), path.join(__dirname, '..', 'apps', 'web')] }), 'utf8');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'venue-arrival');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const checks = [];
  const pass = (name) => { checks.push(name); console.log(`ok ${checks.length} ${name}`); };
  try {
    const command = async (name, payload) => {
      const response = await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/commands`, {
        method: 'POST', headers: { 'content-type': 'application/json', cookie: f.manager.cookie, origin: f.harness.baseUrl },
        body: JSON.stringify({ commandId: `venue-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, command: name, payload }),
      });
      const json = await response.json();
      assert.ok(response.status < 300, `${name}: ${response.status} ${JSON.stringify(json)}`);
      return json;
    };
    const workspace = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const people = (await workspace()).participants;
    browser = await launchBrowser();
    const errors = [];
    const context = async ({ who, width, height }) => {
      const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', locale: 'ko-KR' });
      if (who) await ctx.addCookies([{ ...cookieForContext(f, who), url: f.baseUrl }]);
      // 2026-11-29: 자동 인쇄는 직원이 이 컴퓨터에서 직접 켠 뒤에만 동작한다(저장값 on). 노트북 데스크는 그 선택을 마친 상태로 둔다.
      await ctx.addInitScript((operator) => {
        if (operator) { try { window.localStorage.setItem('eventouch.nametag-auto', 'on'); } catch { /* the choice still applies in memory */ } }
        window.__printed = [];
        window.print = () => { window.__printed.push(document.querySelector('[data-nametag-output]')?.innerText || 'page'); window.dispatchEvent(new Event('afterprint')); };
      }, Boolean(who) && width >= 1000);
      const page = await ctx.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      return page;
    };
    const text = (page) => page.locator('main').innerText();
    const noOverflow = async (page) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'horizontal overflow');
    const accessible = async (page) => {
      await page.addScriptTag({ content: axeSource });
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)), []);
    };
    const deskUrl = `${f.baseUrl}/staff/events/${f.eventId}?desk=${f.deskId}&as=IN`;
    const poster = `${f.baseUrl}/event/${f.slug}/arrive?desk=${f.deskId}`;
    // Turning a screen to 퇴장 moves it to an exit of its own and leaves the shared entrance alone, so the phone reads that exit's poster.
    const posterOf = (page) => `${f.baseUrl}/event/${f.slug}/arrive?desk=${new URL(page.url()).searchParams.get('desk')}`;
    const printed = (page) => page.evaluate(() => window.__printed);
    const waitFor = async (probe, label, timeout = 12000) => {
      const end = Date.now() + timeout;
      while (Date.now() < end) { if (await probe()) return; await new Promise((resolve) => setTimeout(resolve, 200)); }
      assert.fail(`timed out: ${label}`);
    };
    const typed = async (phone, person, button = '입장 접수') => {
      await phone.locator('#arrive-name').fill(person.name);
      await phone.locator('#arrive-phone').fill(person.phone);
      await phone.getByRole('button', { name: button, exact: true }).click();
    };

    const laptop = await context({ who: 'manager', width: 1440, height: 900 });
    await laptop.goto(deskUrl, { waitUntil: 'networkidle' });
    await laptop.getByRole('complementary', { name: '출입구 현황' }).waitFor();
    await waitFor(async () => (await text(laptop)).includes('아직 도착한 사람이 없습니다'), 'empty list');
    pass('desk laptop opens with an empty waiting list');

    const phone = await context({ width: 390, height: 844 });
    await phone.goto(poster, { waitUntil: 'networkidle' });
    await phone.locator('#arrive-title').waitFor();
    await noOverflow(phone); await accessible(phone);
    await phone.screenshot({ path: path.join(out, 'phone-1-identify.png') });
    await typed(phone, { name: '아무개', phone: '01099990000' });
    await phone.getByRole('alert').filter({ hasText: '데스크에 말씀해 주세요' }).waitFor();
    pass('a stranger gets one neutral refusal');
    await typed(phone, people[0]);
    await phone.getByText('접수됐습니다').waitFor();
    assert.equal(await phone.locator('svg title').filter({ hasText: '입장 QR' }).count(), 0, 'name and phone show no ticket QR');
    await noOverflow(phone); await accessible(phone);
    await phone.screenshot({ path: path.join(out, 'phone-2-arrived.png') });
    pass('name and phone arrive without exposing a ticket');

    await waitFor(async () => (await printed(laptop)).length === 1, 'auto print');
    assert.ok((await printed(laptop))[0].includes(people[0].name));
    await waitFor(async () => (await laptop.getByRole('list', { name: '도착한 참가자' }).innerText()).includes('프린터로 보냄'), 'printed state');
    await laptop.screenshot({ path: path.join(out, 'laptop-1-waiting.png') });
    await accessible(laptop);
    pass('the tag prints by itself and the row says so');

    await laptop.getByRole('button', { name: '건넸어요 · 입장' }).click();
    await laptop.getByText('입장 완료').waitFor();
    await waitFor(async () => (await workspace()).participants.find((p) => p.id === people[0].id).inside === true, 'entry');
    await waitFor(async () => /1\s*\/ 8명 입장 중/.test((await text(laptop)).replace(/\n/g, ' ')), 'count');
    pass('handing over is the entry');

    const second = await context({ who: 'manager', width: 1440, height: 900 });
    await second.goto(deskUrl, { waitUntil: 'networkidle' });
    await phone.goto(poster, { waitUntil: 'networkidle' });
    await typed(phone, people[1]);
    await phone.getByText('접수됐습니다').waitFor();
    await waitFor(async () => (await printed(laptop)).length + (await printed(second)).length >= 2, 'one of the laptops prints');
    await new Promise((resolve) => setTimeout(resolve, 7000));
    assert.equal((await printed(laptop)).length + (await printed(second)).length, 2, 'two laptops print one tag once');
    await second.context().close();
    pass('two laptops on one desk never print the same tag twice');

    const newcomer = await context({ width: 390, height: 844 });
    await newcomer.goto(poster, { waitUntil: 'networkidle' });
    await newcomer.getByRole('link', { name: '신청하지 않았다면 현장 신청하기' }).click();
    await fillApplication(newcomer, { name: '현장 방문객', phone: '01055550001' });
    await sendApplication(newcomer);
    await newcomer.getByText('접수됐습니다').waitFor();
    await newcomer.getByRole('img', { name: '입장 QR' }).waitFor();
    await noOverflow(newcomer);
    await newcomer.screenshot({ path: path.join(out, 'phone-3-signup-pass.png') });
    await waitFor(async () => (await laptop.getByRole('list', { name: '도착한 참가자' }).innerText()).includes('현장 방문객'), 'signup listed');
    pass('an on-site signup arrives and its phone shows the pass QR');

    // Only the tag of the person on the card prints: someone further down the list waits until they are chosen.
    assert.equal((await printed(laptop)).some((tag) => tag.includes('현장 방문객')), false, 'a tag never prints before its person is served');
    await laptop.getByRole('list', { name: '도착한 참가자' }).getByRole('button', { name: /현장 방문객/ }).click();
    await waitFor(async () => (await printed(laptop)).some((tag) => tag.includes('현장 방문객')), 'signup printed');
    const before = (await printed(laptop)).length;
    const walkIn = (await workspace()).participants.find((p) => p.name === '현장 방문객');
    await laptop.evaluate(() => document.activeElement && document.activeElement.blur());
    await laptop.keyboard.type(walkIn.ticket, { delay: 3 });
    await laptop.keyboard.press('Enter');
    await laptop.getByText('입장 처리됨').first().waitFor();
    await new Promise((resolve) => setTimeout(resolve, 2500));
    assert.equal((await printed(laptop)).length, before, 'scanning the pass does not print the tag again');
    await newcomer.reload({ waitUntil: 'networkidle' });
    await newcomer.getByText('이미 입장하셨어요').waitFor();
    pass('scanning the pass hands over without a second print; the phone then reads inside');
    await laptop.getByRole('button', { name: '다음 참가자' }).first().click().catch(() => {});

    const staff = await context({ who: 'staff', width: 390, height: 844 });
    await staff.goto(deskUrl, { waitUntil: 'networkidle' });
    await confirmInitialStaffDesk(staff);
    await typeTicket(staff, people[2].ticket);
    await staff.getByRole('dialog').getByRole('button', { name: '입장 처리', exact: true }).click();
    await staff.getByText('입장 처리됨').first().waitFor();
    await noOverflow(staff);
    await staff.screenshot({ path: path.join(out, 'staff-1-scan.png') });
    assert.equal((await workspace()).participants.find((p) => p.id === people[2].id).inside, true, 'a staff phone scan is the entry');
    await new Promise((resolve) => setTimeout(resolve, 2500));
    assert.equal((await printed(laptop)).some((tag) => tag.includes(people[2].name)), false, 'the desk prints no tag nobody asked for');
    assert.ok(!(await laptop.getByRole('list', { name: '도착한 참가자' }).innerText()).includes(people[2].name), 'a person already inside does not wait at the desk');
    pass('a staff phone scan enters at once and leaves the desk list alone');

    // Another device hands the waiting person over: this screen lets them go by itself.
    const handOverElsewhere = async (person) => {
      const waiting = (await workspace()).arrivals.find((item) => item.participantId === person.id && !item.handedAt && !item.cancelledAt);
      await command('arrival.handover', { deskId: f.deskId, arrivalId: waiting.id });
    };
    const card = laptop.getByRole('region', { name: '지금 처리할 참가자' });
    await card.getByRole('heading', { name: people[1].name }).waitFor();
    await handOverElsewhere(people[1]);
    await card.waitFor({ state: 'detached' });
    await waitFor(async () => (await text(laptop)).includes('아직 도착한 사람이 없습니다'), 'the list empties');
    pass('a person handled on another device leaves this screen');

    await command('participant.status', { id: people[3].id, status: 'PENDING' });
    await phone.goto(poster, { waitUntil: 'networkidle' });
    await typed(phone, people[3]);
    await phone.getByText('확인이 필요합니다').waitFor();
    await phone.screenshot({ path: path.join(out, 'phone-4-review.png') });
    const row = laptop.getByRole('list', { name: '도착한 참가자' }).getByRole('button', { name: new RegExp(people[3].name) });
    await row.waitFor();
    assert.ok((await row.innerText()).includes('승인 대기'));
    await row.click();
    await laptop.screenshot({ path: path.join(out, 'laptop-2-review.png') });
    const printsBefore = (await printed(laptop)).length;
    await laptop.getByRole('button', { name: '승인하고 입장' }).click();
    await waitFor(async () => (await workspace()).participants.find((p) => p.id === people[3].id).inside === true, 'approved entry');
    assert.equal((await printed(laptop)).length, printsBefore, 'nothing printed for a person under review');
    pass('a pending person waits for approval, then approval and entry are one button');

    // The console menu opens straight onto the receiving screen (owner decision 2026-11-25).
    const ops = await context({ who: 'manager', width: 1440, height: 900 });
    await ops.goto(`${f.baseUrl}/console/events/${f.eventId}/operations`, { waitUntil: 'networkidle' });
    const modes = ops.getByRole('group', { name: '찍으면 처리할 일' });
    await modes.getByRole('button', { name: '입장', pressed: true }).waitFor();
    // 단축키 힌트(F2)가 버튼 이름 뒤에 붙는다.
    for (const name of [/^이름으로 찾기(F2)?$/, '코드 직접 입력', '입장·퇴장 더 보기']) await ops.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).waitFor();
    assert.equal(await ops.getByRole('button', { name: '카메라 켜기' }).count(), 0, 'a laptop offers no camera');
    assert.equal(await ops.getByRole('heading', { name: '출입구 설정' }).count(), 0, 'entrance setup is a separate view');
    await noOverflow(ops); await accessible(ops);
    await ops.screenshot({ path: path.join(out, 'console-1-waiting.png') });
    await phone.goto(poster, { waitUntil: 'networkidle' });
    await typed(phone, people[5]);
    await phone.getByText('접수됐습니다').waitFor();
    const consoleCard = ops.getByRole('region', { name: '지금 처리할 참가자' });
    await ops.getByRole('list', { name: '도착한 참가자' }).getByRole('button', { name: new RegExp(people[5].name) }).click();
    await consoleCard.getByRole('heading', { name: people[5].name }).waitFor();
    await ops.screenshot({ path: path.join(out, 'console-2-arrival.png') });
    await accessible(ops);
    await consoleCard.getByRole('button', { name: '건넸어요 · 입장' }).click();
    await waitFor(async () => (await workspace()).participants.find((p) => p.id === people[5].id).inside === true, 'console entry');
    pass('the menu opens the receiving screen, without a camera, and a handover there is the entry');

    // The console asks before it admits a person who came up by themselves; the staff screen above stays fast on purpose.
    for (const person of [people[6], people[7]]) {
      await phone.goto(poster, { waitUntil: 'networkidle' });
      await typed(phone, person);
      await phone.getByText('접수됐습니다').waitFor();
    }
    await consoleCard.getByRole('heading', { name: people[6].name }).waitFor();
    await waitFor(async () => (await ops.getByRole('list', { name: '도착한 참가자' }).innerText()).includes(people[7].name), 'the next person waits');
    await handOverElsewhere(people[6]);
    await consoleCard.getByText('앞 사람은 처리되어 다음 사람으로 바뀌었습니다.', { exact: false }).waitFor();
    await consoleCard.getByRole('heading', { name: people[7].name }).waitFor();
    assert.equal(await consoleCard.getByRole('button', { name: '건넸어요 · 입장' }).count(), 0, 'a card that changed by itself offers no entry button');
    await ops.keyboard.press('Enter');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.equal((await workspace()).participants.find((p) => p.id === people[7].id).inside, false, 'Enter does not admit the person who appeared by itself');
    await ops.screenshot({ path: path.join(out, 'console-2-switched.png') });
    await accessible(ops);
    await consoleCard.getByRole('button', { name: '이 분이 맞습니다', exact: true }).click();
    await consoleCard.getByRole('button', { name: '건넸어요 · 입장' }).click();
    await waitFor(async () => (await workspace()).participants.find((p) => p.id === people[7].id).inside === true, 'entry after the check');
    pass('in the console a card handled elsewhere changes, and the new person is confirmed before entry');

    await modes.getByRole('button', { name: '퇴장' }).click();
    await ops.waitForLoadState('networkidle');
    await modes.getByRole('button', { name: '퇴장', pressed: true }).waitFor();
    await ops.getByText('퇴장 받는 중').waitFor();
    assert.notEqual(posterOf(ops), poster, 'the exit is a gate of its own');
    await phone.goto(posterOf(ops), { waitUntil: 'networkidle' });
    await typed(phone, people[5], '퇴장');
    await phone.getByText('퇴장했습니다').waitFor();
    await ops.getByRole('status').filter({ hasText: '퇴장 완료' }).filter({ hasText: people[5].name }).waitFor();
    await ops.screenshot({ path: path.join(out, 'console-3-exit.png') });
    await accessible(ops);
    await modes.getByRole('button', { name: '입장' }).click();
    await ops.waitForLoadState('networkidle');
    await modes.getByRole('button', { name: '입장', pressed: true }).waitFor();
    pass('the console screen turns to exit and sees a phone leaving');

    await ops.getByRole('button', { name: '이름으로 찾기' }).click();
    await ops.getByRole('dialog', { name: '명단에서 찾기' }).waitFor();
    await ops.keyboard.press('Escape');
    await ops.getByRole('button', { name: '코드 직접 입력', exact: true }).click();
    await ops.getByRole('dialog', { name: '티켓 코드 입력' }).waitFor();
    await ops.keyboard.press('Escape');
    const header = ops.locator('main');
    await pickMenu(header, '받기 설정');
    await ops.getByRole('dialog', { name: '받기 설정' }).waitFor();
    await ops.screenshot({ path: path.join(out, 'console-4-settings.png') });
    await accessible(ops);
    await ops.keyboard.press('Escape');
    await pickMenu(header, '출입구 설정');
    await ops.getByRole('heading', { name: '출입구 설정', level: 1 }).waitFor();
    await ops.locator('main').getByRole('link', { name: '입장·퇴장' }).click();
    await modes.waitFor();
    pass('name search, the typed code, this device\'s settings and the entrance setup are one step away');

    const consolePhone = await context({ who: 'manager', width: 390, height: 844 });
    await consolePhone.goto(`${f.baseUrl}/console/events/${f.eventId}/operations`, { waitUntil: 'networkidle' });
    await consolePhone.getByRole('button', { name: '카메라 켜기' }).waitFor();
    await noOverflow(consolePhone); await accessible(consolePhone);
    await consolePhone.screenshot({ path: path.join(out, 'console-5-phone.png') });
    await consolePhone.context().close();
    pass('on a phone the same screen keeps the camera');

    await laptop.getByRole('group', { name: '찍으면 처리할 일' }).getByRole('button', { name: '퇴장' }).click();
    await laptop.waitForLoadState('networkidle');
    await laptop.getByRole('group', { name: '찍으면 처리할 일' }).getByRole('button', { name: '퇴장', pressed: true }).waitFor();
    await phone.goto(posterOf(laptop), { waitUntil: 'networkidle' });
    await phone.getByRole('heading', { name: '퇴장하실 분을 확인할게요' }).waitFor();
    await typed(phone, people[0], '퇴장');
    await phone.getByText('퇴장했습니다').waitFor();
    await waitFor(async () => (await workspace()).participants.find((p) => p.id === people[0].id).inside === false, 'exit');
    await phone.screenshot({ path: path.join(out, 'phone-6-exit.png') });
    await laptop.screenshot({ path: path.join(out, 'laptop-3-exit-mode.png') });
    await laptop.getByRole('group', { name: '찍으면 처리할 일' }).getByRole('button', { name: '입장' }).click();
    await laptop.waitForLoadState('networkidle');
    await laptop.getByRole('group', { name: '찍으면 처리할 일' }).getByRole('button', { name: '입장', pressed: true }).waitFor();
    pass('one switch takes the desk screen to the exit and back');

    await pickMenu(header, '안내판 인쇄');
    await ops.getByRole('dialog').getByRole('button', { name: '인쇄하기' }).waitFor();
    await ops.screenshot({ path: path.join(out, 'ops-1-poster.png') });
    await ops.emulateMedia({ media: 'print' });
    for (const [name, width, height] of [['a4', 794, 1123], ['a5', 559, 794]]) {
      await ops.setViewportSize({ width, height });
      const sheet = await ops.evaluate(() => {
        const node = [...document.body.children].find((child) => child.tagName === 'ARTICLE');
        const others = [...document.body.children].filter((child) => child !== node && getComputedStyle(child).display !== 'none');
        return { others: others.length, height: node.getBoundingClientRect().height, scroll: node.scrollHeight, width: node.scrollWidth };
      });
      assert.equal(sheet.others, 0, `${name}: only the poster prints`);
      assert.ok(sheet.height <= height && sheet.scroll <= height && sheet.width <= width, `${name}: the poster fits one page ${JSON.stringify(sheet)}`);
      await ops.screenshot({ path: path.join(out, `poster-print-${name}.png`) });
    }
    pass('the poster is the only printed content and fits A4 and A5');

    const side = (await command('desk.save', { name: '명찰 없는 문', action: 'IN', mode: 'desk', open: true, nametag: false })).desk;
    await phone.goto(`${f.baseUrl}/event/${f.slug}/arrive?desk=${side.id}`, { waitUntil: 'networkidle' });
    await typed(phone, people[4]);
    await phone.getByText('접수됐습니다').waitFor();
    await phone.getByText('명찰 없는 문에서 입장 확인을 받으세요').waitFor();
    assert.equal((await workspace()).participants.find((p) => p.id === people[4].id).inside, false, 'a phone never admits');
    await phone.screenshot({ path: path.join(out, 'phone-5-no-nametag.png') });
    const gatePhone = await context({ who: 'manager', width: 390, height: 844 });
    await gatePhone.goto(`${f.baseUrl}/staff/events/${f.eventId}?desk=${side.id}&as=IN`, { waitUntil: 'networkidle' });
    const sideCard = gatePhone.getByRole('region', { name: '지금 처리할 참가자' });
    await sideCard.getByRole('heading', { name: people[4].name }).waitFor();
    await noOverflow(gatePhone); await accessible(gatePhone);
    assert.equal(await gatePhone.locator('[data-product-action][data-product-variant="primary"]:visible').count(), 1, 'one primary while a person waits');
    await gatePhone.screenshot({ path: path.join(out, 'gate-phone-1-card.png') });
    await gatePhone.getByRole('button', { name: '기다리는 사람 1명' }).click();
    await gatePhone.getByRole('dialog').getByRole('button', { name: new RegExp(people[4].name) }).waitFor();
    await gatePhone.screenshot({ path: path.join(out, 'gate-phone-2-list.png') });
    await gatePhone.getByRole('dialog').getByRole('button', { name: new RegExp(people[4].name) }).click();
    await sideCard.getByRole('button', { name: '입장 처리', exact: true }).click();
    await waitFor(async () => (await workspace()).participants.find((p) => p.id === people[4].id).inside === true, 'entry from the phone');
    await noOverflow(gatePhone);
    assert.equal((await printed(gatePhone)).length, 0, 'a desk without name tags prints nothing');
    pass('a desk without name tags is confirmed by staff on a phone');

    // Before the event: one next step. (The fixture row is moved back directly; the product never does.)
    await f.harness.database.query(`UPDATE events SET payload = jsonb_set(payload, '{stage}', '"READY"') WHERE id = $1`, [f.eventId]);
    const before_ = await context({ who: 'manager', width: 1440, height: 900 });
    await before_.goto(`${f.baseUrl}/console/events/${f.eventId}/operations`, { waitUntil: 'networkidle' });
    await before_.getByRole('heading', { name: '아직 행사 시작 전입니다' }).waitFor();
    await noOverflow(before_); await accessible(before_);
    await before_.screenshot({ path: path.join(out, 'console-6-before.png') });
    await before_.getByRole('button', { name: '행사 시작', exact: true }).click();
    await (await atStep(before_, 'live')).getByText('준비 단계로 되돌릴 수 없습니다.', { exact: false }).waitFor();
    await pressStep(before_, 'live', '행사 시작');
    await before_.getByRole('group', { name: '찍으면 처리할 일' }).waitFor();
    assert.equal((await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload.stage, 'LIVE');
    pass('before the event the screen starts it after one confirmation');

    assert.deepEqual(errors, []);
    console.log(`Venue arrival: ${checks.length} checks passed; evidence ${out}`);
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
