'use strict';
// 답을 못 들었을 때: 서버가 처리했는데 화면이 모르는 동안, 무엇을 눌러도 같은 요청만 다시 가고 두 번 나가지 않는다.
// 보내기 · 두 번 누르기 · 새로고침 · 「지금 보내기」 · 사진 올리기를 본다. 만드는 것은 모두 연습 기록이고 발송 업체를 부르지 않는다.
for (const key of Object.keys(process.env)) {
  if (/^(?:SOLAPI_|MESSAGING_|ADMIN_)/.test(key) || /^EVENTOUCH_(?:MESSAGE_|PUBLIC_URL|DEV_)/.test(key)) delete process.env[key];
}
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { atStep, closeDone, openCampaignDetail, openSend, pickAnswer, pressSend, pressStep, walkSend } = require('./ui-journey-helpers.cjs');
const CREATE = 'message.create-charset-reviewed', RUN = 'message.retry-charset-reviewed';
const UNSURE = '보냈는지 확인하지 못했습니다. 「다시 시도」를 누르면 같은 요청만 다시 보내고, 두 번 나가지 않습니다.';
let phase = 'setup';

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-recovery');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser, page;
  try {
    const { database } = fixture.harness;
    const workspace = async () => (await database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    const written = async (body) => (await workspace()).messages.filter((item) => item.body === body);
    const files = async (name) => (await database.query('SELECT id FROM stored_files WHERE event_id=$1 AND original_name=$2', [fixture.eventId, name])).rowCount;
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    page = await context.newPage(); page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());

    // 명령마다 정한 차례대로 답한다. lost = 처리하고 답을 끊는다, cut = 닿기 전에 끊는다, 숫자 = 그 거절, 함수 = 처리하고 다른 답을 준다.
    const plans = new Map(), heard = new Map();
    const plan = (command, steps) => { plans.set(command, [...steps]); heard.set(command, []); };
    const same = (command, times) => { const all = heard.get(command); assert.equal(all.length, times, `${command} 요청 수`); assert.equal(new Set(all).size, 1, '늘 글자까지 같은 요청이다'); };
    await page.route('**/api/events/*/commands', async (route) => {
      const body = route.request().postDataJSON();
      if (![CREATE, RUN].includes(body.command)) return route.continue();
      if (body.command === CREATE) assert.equal(body.payload.simulate, true, 'never request a real delivery');
      heard.get(body.command)?.push(JSON.stringify(body));
      const step = plans.get(body.command)?.shift();
      if (step === 'cut') return route.abort('failed');
      if (typeof step === 'number') return route.fulfill({ status: step, contentType: 'application/json', body: '{"error":"접근 권한 확인"}' });
      if (step === undefined) return route.continue();
      const response = await route.fetch();
      assert.ok(response.ok(), 'the server really did it');
      return step === 'lost' ? route.abort('failed') : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(step(body)) });
    });
    // 목록을 읽을 수 있으면 화면이 거기서 스스로 답을 찾는다. listDown이면 목록도 읽지 못한다.
    let listDown = false;
    await page.route(/\/api\/events\/[^/]+\/bootstrap(\?.*)?$/, (route) => listDown ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"합성 읽기 실패"}' }) : route.continue());
    const base = `${fixture.baseUrl}/console/events/${fixture.eventId}/messages`;
    const last = page.locator('[data-step-dialog][data-step="ok"]');
    const press = async (button, status) => { const answered = page.waitForResponse((item) => item.status() === status && item.url().includes('/commands')); await button.click(); await answered; await button.and(page.locator(':enabled')).waitFor(); };

    phase = 'an answer that never comes, while the list can be read';
    await page.goto(base, { waitUntil: 'networkidle' });
    const half = (body) => ({ message: { id: body.commandId } });
    for (const [body, steps] of [['답을 못 들은 안내', ['lost', 'cut']], ['반쪽 답을 들은 안내', [half, half]]]) {
      await openSend(page); await walkSend(page, { body });
      plan(CREATE, steps);
      await pressStep(page, 'ok', '연습 기록 남기기');
      await (await atStep(page, 'done')).getByRole('heading', { name: '연습 기록을 남겼습니다', exact: true }).waitFor();
      same(CREATE, 2);
      assert.equal((await written(body)).length, 1, 'the popup finds it in the list by itself');
      await closeDone(page);
    }

    phase = 'a double click on the question before the last check';
    await page.locator('[data-send-open]').dblclick();
    await atStep(page, 'way'); // 창을 연 누름의 둘째가 창을 도로 닫지 않는다
    await walkSend(page, { body: '두 번 누른 안내' });
    plan(CREATE, []);
    await last.getByRole('button', { name: '고치기', exact: true }).click();
    await (await atStep(page, 'text')).getByRole('button', { name: '바꾸기', exact: true }).dblclick();
    await last.getByRole('button', { name: '연습 기록 남기기', exact: true }).and(page.locator(':enabled')).waitFor();
    assert.deepEqual([heard.get(CREATE).length, (await written('두 번 누른 안내')).length], [0, 0], 'the second half of a double click never sends what was not seen');
    await pressSend(page, '연습 기록 남기기'); await closeDone(page);
    assert.equal((await written('두 번 누른 안내')).length, 1);

    phase = 'an answer that never comes, while nothing can be read';
    await openSend(page); await walkSend(page, { body: '아무 답도 못 들은 안내' });
    plan(CREATE, ['lost', 'cut', 403, 429, 'cut']); listDown = true; // 429 뒤에는 화면이 스스로 한 번 더 보낸다
    await pressStep(page, 'ok', '연습 기록 남기기');
    await last.getByRole('alert').filter({ hasText: UNSURE }).waitFor();
    assert.equal((await written('아무 답도 못 들은 안내')).length, 1, 'it was recorded');
    const again = last.getByRole('button', { name: '다시 시도', exact: true });
    for (const status of [403, 429]) {
      await press(again, status);
      await last.getByRole('alert').filter({ hasText: UNSURE }).waitFor();
      for (const line of [/^받는 사람/, /^보낼 때/]) assert.equal(await last.getByRole('button', { name: line }).isDisabled(), true, `${status}: a later refusal says nothing about the first request, so nothing can be changed`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(out, 'unanswered-390.png') });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.evaluate(axeSource);
    assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)), []);
    await pressSend(page, '다시 시도'); listDown = false; await closeDone(page);
    same(CREATE, heard.get(CREATE).length);
    assert.equal((await written('아무 답도 못 들은 안내')).length, 1);
    await page.setViewportSize({ width: 1280, height: 900 });

    phase = 'the page is reloaded before the answer is known';
    await openSend(page); await walkSend(page, { body: '새로고침한 안내' });
    plan(CREATE, ['lost', 'cut']); listDown = true;
    await pressStep(page, 'ok', '연습 기록 남기기');
    await last.getByRole('alert').filter({ hasText: UNSURE }).waitFor();
    const kept = await page.evaluate(() => sessionStorage.getItem('eventouch.receipts.operator') || '');
    assert.ok(kept.includes(CREATE) && !kept.includes('새로고침한 안내'), 'only the request number is kept, never the words or the people');
    listDown = false;
    await page.reload({ waitUntil: 'networkidle' });
    const [recorded] = await written('새로고침한 안내');
    await page.locator(`#campaign-${recorded.id}`).waitFor();
    await page.getByRole('region', { name: '처리 결과 확인' }).waitFor({ state: 'detached' });
    assert.equal(heard.get(CREATE).length, 2, 'the list proves it: nothing is sent again to find out');
    await (await openSend(page)).getByRole('button', { name: '닫기', exact: true }).click();

    phase = '「지금 보내기」 on a reservation whose time has come';
    const seeded = await workspace();
    seeded.messages.unshift({ id: 'audit-due', title: '합성 지난 예약', channel: 'SMS', body: '지난 예약 안내', recipientIds: [seeded.participants[0].id], status: 'SCHEDULED', scheduled: '2020-01-01T00:00:00Z', scheduleMode: 'MANUAL', at: '2020-01-01T00:00:00Z', simulate: true, attempts: 0, deliveries: [] });
    await database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(seeded)]);
    await page.reload({ waitUntil: 'networkidle' });
    const detail = await openCampaignDetail(page, 'audit-due');
    plan(RUN, ['lost', 'cut', 403]); listDown = true;
    const runIt = async (name) => { await detail.getByRole('button', { name, exact: true }).click(); await page.getByRole('alertdialog').getByRole('button', { name: '지금 보내기', exact: true }).click(); };
    await runIt('지금 보내기');
    const retry = detail.getByRole('button', { name: '같은 요청 다시 시도', exact: true });
    await retry.waitFor();
    await detail.getByText(/처리됐는지 확인하지 못했습니다\. 「같은 요청 다시 시도」를 눌러 주세요\. 두 번 처리되지 않습니다\.$/).waitFor();
    await page.screenshot({ path: path.join(out, 'unanswered-now-1280.png') });
    const refused = page.waitForResponse((item) => item.status() === 403 && item.url().includes('/commands'));
    await runIt('같은 요청 다시 시도'); await refused; await retry.waitFor();
    await runIt('같은 요청 다시 시도'); listDown = false;
    await detail.getByRole('status').filter({ hasText: '연습 기록을 남겼습니다' }).waitFor();
    same(RUN, heard.get(RUN).length);
    const [due] = await written('지난 예약 안내');
    assert.deepEqual([due.status, due.attempts], ['SIMULATED', 1], 'it ran exactly once');
    await detail.getByRole('button', { name: '닫기', exact: true }).click();

    phase = 'a photo whose upload answer is lost or wrong';
    const jpeg = Buffer.alloc(1024);
    Buffer.from('ffd8ffc0000b080001000a01011100ffd9', 'hex').copy(jpeg);
    const uploads = new Map();
    await page.route('**/api/events/*/files?*', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const url = new URL(route.request().url()), name = url.searchParams.get('name'), ids = uploads.get(name) ?? [];
      uploads.set(name, [...ids, url.searchParams.get('commandId')]);
      if (ids.length) return name === 'off.jpg' && ids.length === 1 ? route.abort('failed') : route.continue();
      assert.ok((await route.fetch()).ok(), 'the file is stored');
      return name === 'wrong.jpg' ? route.fulfill({ status: 200, contentType: 'application/json', body: '{"file":{"fileId":"unrelated","name":"other.jpg","size":1}}' }) : route.abort('failed');
    });
    await openSend(page); await pickAnswer(page, 'way', 'MMS');
    const photo = await atStep(page, 'photo');
    // 컴퓨터에 있는 파일을 고른다: 같은 파일인지는 이름·크기·고친 때로 알아본다.
    const folder = path.join(out, 'files'); fs.mkdirSync(folder, { mode: 0o700 });
    for (const name of ['lost.jpg', 'wrong.jpg', 'off.jpg']) fs.writeFileSync(path.join(folder, name), jpeg, { mode: 0o600 });
    const choose = (name) => photo.locator('input[type="file"]').setInputFiles(path.join(folder, name));
    for (const name of ['lost.jpg', 'wrong.jpg']) {
      await choose(name);
      await photo.getByRole('img', { name: `고른 사진: ${name}`, exact: true }).waitFor();
      assert.deepEqual([uploads.get(name).length, new Set(uploads.get(name)).size, await files(name)], [2, 1, 1], `${name}: asked again by itself with the same number, stored once`);
    }
    await choose('off.jpg');
    await photo.getByRole('alert').filter({ hasText: '사진을 올리지 못했습니다. 연결을 확인하고 다시 골라 주세요.' }).waitFor();
    assert.equal(await photo.getByRole('img', { name: '고른 사진: wrong.jpg', exact: true }).count(), 1, 'the photo chosen before stays');
    await page.screenshot({ path: path.join(out, 'photo-not-uploaded-1280.png') });
    await choose('off.jpg');
    await photo.getByRole('img', { name: '고른 사진: off.jpg', exact: true }).waitFor();
    assert.deepEqual([new Set(uploads.get('off.jpg')).size, await files('off.jpg')], [1, 1], 'choosing the same photo again finishes the first upload');

    assert.equal((await workspace()).messages.filter((item) => item.simulate !== true).length, seeded.messages.filter((item) => item.simulate !== true).length, 'nothing real was ever recorded');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', syntheticOnly: true, realDelivery: false, sameRequestAfter403And429: true, reloadSettlesItself: true, runsOnce: true, photosStoredOnce: true }, null, 2), { mode: 0o600 });
    console.log('Messages: a lost answer never sends, runs or stores anything twice');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch((error) => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });
