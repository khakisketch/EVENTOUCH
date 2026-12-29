'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { source: axeSource } = require('axe-core');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { atStep, closeStep, pickMenu, pressStep } = require('./ui-journey-helpers.cjs');

// 인증 방식은 부스마다 정한다(부스 창의 「인증 방식」). 다녀간 사람이 있는 부스는 바꿀 수 없고, 남이 바꾼 값은 덮어쓰지 않는다.
async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'booth-mode-review'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const write = async workspace => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
  const command = (command, payload, id = randomUUID()) => f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
    method: 'POST', cookie: f.manager.cookie, body: { commandId: id, command, payload },
  });
  const boothOf = async (name) => (await read()).booths.find((booth) => booth.name === name);
  const saves = async () => (await read()).audit.filter((entry) => entry.type === 'booth.save');
  try {
    assert.equal((await command('event.features', { features: ['stamp'] })).status, 200);
    const fresh = await read(); fresh.stampMode = 'STAFF'; fresh.booths = []; await write(fresh);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const overflows = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    const inspect = async () => {
      await page.addScriptTag({ content: axeSource });
      return page.evaluate(async () => (await window.axe.run(document)).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id));
    };
    const row = (id) => page.locator(`[data-booth-row="${id}"]`);
    const line = async (name) => (await atStep(page, 'all')).getByRole('button', { name });
    const openMode = async (id) => { await pickMenu(row(id), '고치기'); await (await line(/^인증 방식/)).click(); return atStep(page, 'mode'); };
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/booths`);

    // 새 부스는 행사 기본값을 짐작하지 않고 방식을 묻는다.
    await page.locator('[data-booth-add]').click();
    await (await atStep(page, 'name')).getByLabel('부스 이름').fill('합성 체험 부스');
    await pressStep(page, 'name', '다음');
    const asked = await atStep(page, 'mode');
    assert.equal(await asked.locator('[aria-pressed="true"]').count(), 0, 'no method is preselected for a new booth');
    await asked.locator('[data-choice="SELF"]').click();
    assert.match(await (await line(/^인증 방식/)).innerText(), /참가자가 QR 스캔/);
    await pressStep(page, 'all', '추가하기');
    await page.getByText('「합성 체험 부스」를 추가했습니다.').waitFor();
    const { id } = await boothOf('합성 체험 부스');
    assert.equal((await boothOf('합성 체험 부스')).authMode, 'SELF');
    assert.match(await row(id).innerText(), /참가자가 QR 스캔/);

    // 방문 기록이 손상돼도 숫자를 지어내지 않고, 손상된 원본을 지우지 않는다.
    const damaged = await read(); damaged.visits = { preserved: '합성 손상 기록' }; await write(damaged);
    await page.reload();
    await pickMenu(row(id), '방문 기록');
    await (await atStep(page, 'visits')).getByText(/방문 기록을 읽지 못했습니다/).waitFor();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await overflows(), false);
      await page.screenshot({ path: path.join(out, `unknown-${width}.png`) });
      assert.deepEqual(await inspect(), []);
    }
    await closeStep(page);
    const repaired = await read(); assert.deepEqual(repaired.visits, { preserved: '합성 손상 기록' }); repaired.visits = []; await write(repaired);
    await page.reload();

    // 키보드로 바꾼다. 그사이 다른 사람이 고친 이름은 덮어쓰지 않는다.
    await row(id).locator('[data-row-menu]').focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: '고치기', exact: true }).press('Enter');
    await (await line(/^인증 방식/)).focus();
    await page.keyboard.press('Enter');
    const modes = await atStep(page, 'mode');
    assert.equal(await modes.locator('[data-choice="SELF"]').getAttribute('aria-pressed'), 'true', 'the present method is marked');
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await overflows(), false);
      await page.screenshot({ path: path.join(out, `mode-${width}.png`) });
      assert.deepEqual(await inspect(), []);
    }
    const elsewhere = await boothOf('합성 체험 부스');
    assert.equal((await command('booth.save', { id, name: '합성 체험 부스 2관', zone: '로비', status: elsewhere.status, capacity: 0, limit: 1 })).status, 200);
    await modes.locator('[data-choice="STAFF"]').press('Enter');
    assert.match(await (await line(/^인증 방식/)).innerText(), /스탭이 확인/);
    const kept = await boothOf('합성 체험 부스 2관');
    assert.deepEqual([kept?.authMode, kept?.zone], ['STAFF', '로비'], 'a change made elsewhere survives');
    await closeStep(page);
    await row(id).getByText('스탭이 확인').waitFor();

    // 창을 연 사이에 첫 방문이 생기면 서버가 막고, 다시 열면 그 줄이 잠겨 있다.
    let window = await openMode(id);
    const race = await read(); race.booths[0].used = 1; race.visits.push({ id: 'new-visit', boothId: id, participantId: race.participants[0].id, name: race.participants[0].name, at: new Date().toISOString(), mode: 'STAFF' }); await write(race);
    await window.locator('[data-choice="SELF"]').click();
    await window.getByText('인증 기록이 있는 부스는 인증 방식을 바꿀 수 없습니다.').waitFor();
    assert.equal((await boothOf('합성 체험 부스 2관')).authMode, 'STAFF');
    await page.screenshot({ path: path.join(out, 'visit-race-1280.png') });
    await closeStep(page);
    await page.reload();
    await pickMenu(row(id), '고치기');
    assert.equal(await (await line(/^인증 방식/)).isDisabled(), true);
    await (await atStep(page, 'all')).getByText('이미 다녀간 사람이 있어 인증 방식과 이용권은 바꿀 수 없습니다.').waitFor();
    await closeStep(page);
    const cleared = await read(); cleared.visits = []; cleared.booths[0].used = 0; await write(cleared);
    await page.reload();

    // 저장된 뒤 응답만 끊기면 같은 요청을 다시 보내 한 번만 처리한다.
    const attempts = [];
    await page.route('**/api/events/*/commands', async route => {
      const body = route.request().postDataJSON();
      if (body?.command !== 'booth.save') return route.continue();
      attempts.push(body);
      if (attempts.length === 1) { await route.fetch(); return route.abort('failed'); }
      return route.continue();
    });
    window = await openMode(id);
    await window.locator('[data-choice="SELF"]').click();
    assert.match(await (await line(/^인증 방식/)).innerText(), /참가자가 QR 스캔/);
    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts[1], attempts[0], 'retry uses the same request');
    assert.equal((await saves()).filter(entry => entry.id === attempts[0].commandId).length, 1);
    await page.unroute('**/api/events/*/commands');

    // 끝내 닿지 않으면 바뀌었다고 말하지 않는다. 다시 누르면 이어진다.
    await (await line(/^인증 방식/)).click();
    await page.route('**/api/events/*/commands', (route) => route.request().postDataJSON()?.command === 'booth.save' ? route.abort('failed') : route.continue());
    window = await atStep(page, 'mode');
    await window.locator('[data-choice="STAFF"]').click();
    await window.getByText(/응답을 확인하지 못했습니다/).waitFor();
    assert.equal((await boothOf('합성 체험 부스 2관')).authMode, 'SELF');
    await page.unroute('**/api/events/*/commands');
    await window.locator('[data-choice="STAFF"]').click();
    assert.match(await (await line(/^인증 방식/)).innerText(), /스탭이 확인/);
    assert.equal((await boothOf('합성 체험 부스 2관')).authMode, 'STAFF');
    await closeStep(page);

    // 현장 운영 권한만 있는 계정은 방문 기록만 본다.
    const restrictedId = `onsite-only-${randomUUID()}`;
    await f.helpers.insertAccount(f.harness.database, { id: restrictedId, role: 'MANAGER', name: '현장 담당', email: `${restrictedId}@example.test`, orgId: f.helpers.LEGACY_ORG });
    await f.helpers.insertMembership(f.harness.database, restrictedId, f.eventId, ['onsite']);
    const restrictedCookie = (await f.helpers.sessionCookie(f.harness, restrictedId)).split('=');
    const limited = await browser.newContext({ viewport: { width: 390, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    await limited.addCookies([{ name: restrictedCookie[0], value: restrictedCookie.slice(1).join('='), url: f.baseUrl }]);
    const restricted = await limited.newPage();
    await restricted.goto(`${f.baseUrl}/console/events/${f.eventId}/booths`);
    await restricted.getByRole('button', { name: '합성 체험 부스 2관 방문 기록' }).waitFor();
    assert.equal(await restricted.locator('[data-booth-add], [data-row-menu]').count(), 0, 'onsite-only manager cannot change a booth');
    assert.equal(await restricted.getByRole('switch', { name: '부스 사용' }).isDisabled(), true);
    await limited.close();
    assert.deepEqual(errors, []);
    console.log('Per-booth method: asked, kept beside other edits, locked after a visit, exact retry, honest loss and permission boundary passed');
    await context.close();
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
