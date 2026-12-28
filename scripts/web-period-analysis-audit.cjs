'use strict';

// 통계 화면: 실제 API·격리 DB로 기간 고르기, 숫자와 막대의 일치, 새 자료 반영, 출입 기록 내려받기, 권한과 실패 복구를 확인한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');

const FIXED_NOW = new Date('2026-11-18T03:00:00Z'); // 한국 시각 11월 18일 정오
const DAYS = { '2026-11-01': [1, 0], '2026-11-12': [1, 0], '2026-11-16': [1, 1], '2026-11-17': [1, 1], '2026-11-18': [1, 3], '2026-11-19': [1, 0] };
const FAILURE = '통계를 불러오지 못했습니다.';

/** 첫날부터 끝날까지 하루씩 [신청, 입장]. */
function daily(from, to) {
  const out = [];
  for (const at = new Date(`${from}T00:00:00Z`); at.toISOString().slice(0, 10) <= to; at.setUTCDate(at.getUTCDate() + 1)) out.push(DAYS[at.toISOString().slice(0, 10)] ?? [0, 0]);
  return out;
}

/** 위의 숫자 셋 [신청, 입장한 사람, 아직 안 온 사람]과 기간이 바뀔 때까지 기다린 뒤 막대까지 맞춰 본다. */
async function assertStats(page, numbers, span, columns) {
  await page.waitForFunction(([values, words]) => {
    const pick = (name) => Number.parseInt(document.querySelector(`main [data-stat="${name}"] b`)?.textContent ?? '', 10);
    return JSON.stringify([pick('applications'), pick('entered'), pick('missing')]) === JSON.stringify(values) && document.querySelector('main [data-stat-span]')?.textContent === words;
  }, [numbers, span]);
  if (!columns) return;
  const said = await page.locator('main [data-stat-column]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));
  assert.deepEqual(said.map((text) => text.match(/신청 (\d+)명, 입장 (\d+)명/).slice(1).map(Number)), columns);
}
const chip = (page, name) => page.getByRole('group', { name: '기간', exact: true }).getByRole('button', { name, exact: true });
const step = (page) => page.locator('[data-step-dialog]');
async function pickSpan(page, from, to) {
  await chip(page, '직접 선택').click();
  await step(page).getByLabel('시작하는 날', { exact: true }).fill(from);
  await step(page).getByLabel('끝나는 날', { exact: true }).fill(to);
  await step(page).getByRole('button', { name: '보기', exact: true }).click();
}

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'period-analysis'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  let f, browser, lastPage;
  const errors = [], checks = [];
  const flow = async (name, run) => { await run(); checks.push(name); console.log(`PASS: ${name}`); };
  try {
    f = await startAuditFixture();
    const db = f.harness.database;
    const read = async () => (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const write = workspace => db.query('UPDATE event_workspaces SET payload=$2::jsonb, revision=revision+1 WHERE event_id=$1', [f.eventId, JSON.stringify(workspace)]);
    const setEvent = (key, value) => db.query('UPDATE events SET payload=jsonb_set(payload, ARRAY[$2::text], to_jsonb($3::text)), revision=revision+1 WHERE id=$1', [f.eventId, key, value]);
    const seeded = await read();
    assert.equal(seeded.participants.length, 8);
    const dates = ['18T00:05', '17T23:55', '12T12:00', '18T10:00', '16T12:00', '01T12:00', '19T12:00'];
    seeded.participants.forEach((person, index) => {
      Object.assign(person, { status: index === 3 ? 'CANCELLED' : 'APPROVED', cancelled: index === 3 || index === 4, revoked: index === 3,
        everIn: [0, 1, 4].includes(index), inside: [1, 4].includes(index),
        createdAt: index < dates.length ? `2026-11-${dates[index]}:00+09:00` : 'invalid-date' });
    });
    const people = seeded.participants;
    const check = (id, person, day, hour, extra = {}) => ({ id, participantId: person?.id || '', deskId: f.deskId, action: 'IN', at: `2026-11-${day}T${hour}:00:00+09:00`, corrected: false, ...extra });
    seeded.checks = [
      check('stat-in-1', people[0], '18', '09'), check('stat-in-repeat', people[0], '18', '10'),
      check('stat-in-yesterday', people[1], '17', '11'), check('stat-in-next-day', people[1], '18', '11'),
      check('stat-in-corrected', people[2], '12', '11', { corrected: true }),
      check('stat-in-review', people[4], '16', '11'), check('stat-in-cancelled', people[3], '18', '11'),
      check('stat-out', people[0], '18', '12', { action: 'OUT' }), check('stat-no-person', null, '18', '12'),
      check('stat-bad-time', people[0], '18', '13', { at: 'invalid-date' }),
    ];
    await write(seeded);
    await setEvent('date', '2026-11-10');
    const stats = `${f.baseUrl}/console/events/${f.eventId}/analysis`;
    const bootstrap = `**/api/events/${f.eventId}/bootstrap`;
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = lastPage = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(12000);
    // 시계는 내가 옮길 때만 간다. 화면은 조금 전에 읽었으면 잠깐 기다렸다 다시 읽으므로, 자료를 바꿀 때마다 5초씩 흐르게 한다.
    let now = FIXED_NOW.getTime();
    const moveTo = (time) => { now = new Date(time).getTime(); return page.clock.setFixedTime(new Date(now)); };
    const change = async (workspace) => { await moveTo(now + 5000); await write(workspace); };
    await moveTo(FIXED_NOW);
    const WHOLE = [[7, 3, 4], '11월 1일 – 11월 19일', daily('2026-11-01', '2026-11-19')];
    const LAST7 = [[4, 4, 4], '11월 12일 – 11월 18일', daily('2026-11-12', '2026-11-18')];

    await flow('메뉴 「결과 보고서」의 통계 탭으로 들어가면 행사 전체가 보인다', async () => {
      await page.goto(`${f.baseUrl}/console/events/${f.eventId}/reports`);
      await page.getByRole('navigation', { name: '결과 보고서 화면', exact: true }).getByRole('link', { name: '통계', exact: true }).click();
      await page.waitForURL(stats);
      await page.getByRole('heading', { level: 1, name: '통계', exact: true }).waitFor();
      assert.equal(await chip(page, '행사 전체').getAttribute('aria-pressed'), 'true');
      await assertStats(page, ...WHOLE);
      assert.match(await page.locator('[data-stat="entered"]').innerText(), /참가 확정 7명 중 43%/);
      assert.equal(await page.locator('#stat-chart-title').innerText(), '날짜별 신청·입장');
    });
    await flow('기간을 고르면 숫자와 막대가 함께 바뀐다', async () => {
      await chip(page, '오늘').focus();
      await page.keyboard.press('Space');
      // 11월 18일의 시간대: 0시 신청 하나, 9시·11시·12시에 처음 들어온 사람 하나씩.
      const hours = Array.from({ length: 13 }, (_, hour) => [hour === 0 ? 1 : 0, [9, 11, 12].includes(hour) ? 1 : 0]);
      await assertStats(page, [1, 3, 4], '11월 18일 (수)', hours);
      assert.equal(await page.locator('#stat-chart-title').innerText(), '시간대별 신청·입장');
      assert.match(await page.locator('[data-stat="entered"]').innerText(), /어제 1명/);
      assert.match(await page.locator('[data-stat="missing"]').innerText(), /지금 기준/);
      await chip(page, '어제').click();
      await assertStats(page, [1, 1, 4], '11월 17일 (화)');
      await chip(page, '최근 7일').click();
      await assertStats(page, ...LAST7);
      await pickSpan(page, '2026-11-16', '2026-11-18');
      await assertStats(page, [3, 4, 4], '11월 16일 – 11월 18일', daily('2026-11-16', '2026-11-18'));
      assert.equal(await chip(page, '직접 선택').getAttribute('aria-pressed'), 'true');
      await pickSpan(page, '2026-11-19', '2026-11-18');
      await step(page).getByRole('alert').filter({ hasText: '끝나는 날이 시작하는 날보다 빠릅니다.' }).waitFor();
      await step(page).getByRole('button', { name: '닫기', exact: true }).click();
      await assertStats(page, [3, 4, 4], '11월 16일 – 11월 18일');
    });
    await flow('긴 기간은 주별로 묶고 끝나는 날을 빠뜨리지 않는다', async () => {
      await pickSpan(page, '2026-09-01', '2026-11-19');
      await assertStats(page, [6, 4, 4], '9월 1일 – 11월 19일');
      assert.equal(await page.locator('#stat-chart-title').innerText(), '주별 신청·입장');
      const weeks = await page.locator('[data-stat-column]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));
      assert.equal(weeks.length, 12);
      assert.match(weeks.at(-1), /^11월 16일 – 11월 19일 신청 4명, 입장 4명/);
      assert.equal(weeks.reduce((sum, text) => sum + Number(text.match(/신청 (\d+)명/)[1]), 0), 6);
    });
    await flow('막대를 누르면 그날만 시간대별로 보고, 글쇠로도 된다', async () => {
      await chip(page, '최근 7일').click();
      await assertStats(page, ...LAST7);
      await page.locator('[data-stat-column="2026-11-16"]').click();
      await assertStats(page, [1, 1, 4], '11월 16일 (월)');
      await chip(page, '최근 7일').click();
      await page.locator('[data-stat-column="2026-11-18"]').focus();
      await page.keyboard.press('ArrowLeft');
      assert.match(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''), /^11월 17일 \(화\) 신청 1명, 입장 1명, 시간대별로 보기$/);
      await page.keyboard.press('Enter');
      await assertStats(page, [1, 1, 4], '11월 17일 (화)');
      await page.waitForFunction(() => document.activeElement?.id === 'stat-chart-title');
    });
    await flow('출입 기록을 고른 기간대로 내려받는다', async () => {
      await chip(page, '최근 7일').click();
      await page.getByRole('button', { name: '출입 기록 내려받기', exact: true }).click();
      await step(page).locator('[data-choice="IN"]').click();
      // 취소한 사람과 정정한 기록도 이력에는 남는다: 정정 1건을 포함한 입장 8건 가운데 시각을 읽을 수 없는 1건은 기간에 들지 않는다.
      await step(page).getByRole('heading', { name: '기록 8건을 받을까요?', exact: true }).waitFor();
      const [file] = await Promise.all([page.waitForEvent('download'), step(page).getByRole('button', { name: 'CSV로 받기', exact: true }).click()]);
      assert.match(file.suggestedFilename(), /_출입기록_\d{8}\.csv$/);
      const saved = path.join(out, 'checkins.csv');
      await file.saveAs(saved);
      const lines = fs.readFileSync(saved, 'utf8').replace(/^\uFEFF/, '').split('\r\n');
      assert.equal(lines.length, 9);
      assert.match(lines[0], /^시각,구분,결과,/);
      assert.ok(lines.slice(1).every((line) => line.includes(',입장,')));
      await page.getByRole('status').filter({ hasText: '출입 기록 8건을 내려받았습니다.' }).waitFor();
      await page.route('**/checkin-history?**', route => route.abort('failed'));
      await page.getByRole('button', { name: '출입 기록 내려받기', exact: true }).click();
      await step(page).locator('[data-choice="all"]').click();
      await step(page).getByRole('alert').filter({ hasText: '출입 기록을 불러오지 못했습니다' }).waitFor();
      await page.unroute('**/checkin-history?**');
      await step(page).getByRole('button', { name: '다시 불러오기', exact: true }).click();
      await step(page).getByRole('heading', { name: /^기록 9건을 받을까요\?$/ }).waitFor();
      await step(page).getByRole('button', { name: '닫기', exact: true }).click();
    });
    await flow('컴퓨터·휴대폰에서 옆으로 밀리지 않고 누를 자리가 넉넉하다', async () => {
      await chip(page, '행사 전체').click();
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: width > 768 ? 900 : 844 });
        await assertStats(page, ...WHOLE);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, `${width}px 가로 넘침`);
        if (width <= 768) for (const button of await page.getByRole('group', { name: '기간', exact: true }).getByRole('button').all()) assert.ok((await button.boundingBox()).height >= 44);
        await page.screenshot({ path: path.join(out, `stats-${width}.png`), fullPage: true });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    });
    await flow('다른 곳에서 바뀐 자료를 새로고침 없이 따라가고, 고른 기간은 그대로다', async () => {
      const earlier = structuredClone(seeded);
      earlier.participants[7].createdAt = '2026-10-31T12:00:00+09:00';
      await change(earlier);
      await assertStats(page, [7, 3, 4], '10월 31일 – 11월 19일', [[1, 0], ...WHOLE[2]]);
      assert.equal(await chip(page, '행사 전체').getAttribute('aria-pressed'), 'true');
      await chip(page, '어제').click();
      await change(seeded);
      await assertStats(page, [1, 1, 4], '11월 17일 (화)');
      // 자정이 지나면 「어제」는 새 어제다.
      await moveTo('2026-11-19T03:00:00Z');
      await change(seeded);
      await assertStats(page, [1, 3, 4], '11월 18일 (수)');
      await moveTo(FIXED_NOW);
      await change(seeded);
      await assertStats(page, [1, 1, 4], '11월 17일 (화)');
    });
    await flow('끝난 행사는 행사 날까지만 보고 「오지 않은 사람」이라고 말한다', async () => {
      await moveTo('2027-02-10T03:00:00Z');
      await setEvent('stage', 'ENDED');
      await page.reload();
      await assertStats(page, [7, 3, 4], '2026년 11월 1일 – 2026년 11월 19일', WHOLE[2]);
      await page.locator('[data-stat="missing"]').getByText('오지 않은 사람', { exact: true }).waitFor();
      await setEvent('stage', 'LIVE');
      await moveTo(FIXED_NOW);
    });
    await flow('처음 읽지 못하면 다시 불러오고, 보던 중에 끊기면 마지막 숫자를 남긴다', async () => {
      await page.route(bootstrap, route => route.abort('failed'));
      await page.reload();
      await page.getByRole('alert').filter({ hasText: FAILURE }).waitFor();
      await page.unroute(bootstrap);
      await page.getByRole('button', { name: '다시 불러오기', exact: true }).click();
      await assertStats(page, ...WHOLE);
      await pickSpan(page, '2026-11-16', '2026-11-18');
      await page.route(bootstrap, route => route.abort('failed'));
      await change(seeded);
      const stale = page.getByRole('status').filter({ hasText: '최신 내용을 불러오지 못했습니다.' });
      await stale.waitFor();
      await assertStats(page, [3, 4, 4], '11월 16일 – 11월 18일', daily('2026-11-16', '2026-11-18'));
      await page.unroute(bootstrap);
      await page.getByRole('button', { name: '다시 불러오기', exact: true }).click();
      await stale.waitFor({ state: 'detached' });
      await assertStats(page, [3, 4, 4], '11월 16일 – 11월 18일');
    });
    await flow('자료가 상하면 0명이라고 하지 않고, 고쳐지면 스스로 돌아온다', async () => {
      for (const source of ['participants', 'checks']) {
        await change({ ...structuredClone(seeded), [source]: { synthetic: '손상된 원본' } });
        await page.reload();
        await page.getByText('참가자나 출입 기록을 다 읽지 못해 숫자를 보여 줄 수 없습니다.').waitFor();
        assert.equal(await page.locator('[data-stat]').count(), 0);
        await change(seeded);
        await assertStats(page, ...WHOLE);
      }
    });
    await flow('빈 행사는 없다고 말한다', async () => {
      await change({ ...seeded, participants: [], checks: [] });
      await page.getByText('아직 신청도 입장도 없습니다.', { exact: true }).waitFor();
      await assertStats(page, [0, 0, 0], '11월 10일 (화)');
      await chip(page, '최근 7일').click();
      await page.getByText('이 기간에는 신청도 입장도 없습니다.', { exact: true }).waitFor();
      assert.equal(await page.locator('[data-stat-column]').count(), 0);
      await page.screenshot({ path: path.join(out, 'stats-empty.png'), fullPage: true });
      await change(seeded);
      await assertStats(page, ...LAST7);
    });
    await flow('운영자만 보고, 볼 수 없는 행사와 로그인은 제자리로 안내한다', async () => {
      const ownerCookie = await f.helpers.sessionCookie(f.harness, `audit-owner-${f.suffix}`);
      const owner = await browser.newContext({ locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
      await owner.addCookies([{ ...cookieForContext({ ...f, manager: { cookie: ownerCookie } }, 'manager'), url: f.baseUrl }]);
      const ownerPage = await owner.newPage();
      await ownerPage.clock.setFixedTime(FIXED_NOW);
      await ownerPage.goto(stats);
      await assertStats(ownerPage, ...WHOLE);
      await owner.close();
      const staff = await browser.newContext({ locale: 'ko-KR' });
      await staff.addCookies([{ ...cookieForContext(f, 'staff'), url: f.baseUrl }]);
      const staffPage = await staff.newPage();
      await staffPage.goto(stats);
      await staffPage.getByText(/통계는 행사 운영자만 볼 수 있습니다|행사에 대한 접근 권한을 확인하세요|행사를 찾을 수 없습니다/).first().waitFor();
      assert.equal(await staffPage.locator('[data-stat]').count(), 0);
      await staff.close();
      await page.goto(`${f.baseUrl}/console/events/nonexistent-period-audit/analysis`);
      await page.getByRole('alert').filter({ hasText: '행사를 찾을 수 없습니다.' }).waitFor();
      const foreignId = `period-foreign-${f.suffix}`;
      await f.helpers.insertEvent(db, { orgId: f.helpers.LEGACY_ORG, id: foreignId, slug: foreignId,
        payload: { id: foreignId, slug: foreignId, name: '접근 불가 합성 행사', stage: 'LIVE' }, workspace: f.helpers.emptyWorkspace() });
      const forbidden = await context.request.get(`${f.baseUrl}/api/events/${foreignId}/bootstrap`);
      assert.equal(forbidden.status(), 404, '다른 행사의 존재 여부를 노출하지 않는다');
      await page.goto(`${f.baseUrl}/console/events/${foreignId}/analysis`);
      await page.getByRole('alert').filter({ hasText: '행사를 찾을 수 없습니다.' }).waitFor();
      // 서버의 실제 404 권한 경계와 별도로, 403 오류 응답의 화면 처리만 주입 검증한다.
      await page.route(bootstrap, route => route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"FORBIDDEN"}' }));
      await page.goto(stats);
      await page.getByRole('alert').filter({ hasText: '행사에 대한 접근 권한을 확인하세요.' }).waitFor();
      await page.unroute(bootstrap);
      await context.clearCookies();
      await page.goto(stats);
      await page.waitForURL(url => url.pathname === '/login');
      assert.ok(decodeURIComponent(page.url()).includes(`/console/events/${f.eventId}/analysis`), '로그인 후 돌아올 주소를 보존한다');
    });
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ checks, errors }, null, 2), { flag: 'wx', mode: 0o600 });
    console.log(`통계 브라우저 감사 통과: ${checks.length}개 흐름`);
  } catch (error) {
    if (lastPage && !lastPage.isClosed()) {
      try { await lastPage.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }); }
      catch (captureError) { console.error('실패 화면 저장 오류:', captureError.message); }
    }
    throw error;
  } finally {
    try { await browser?.close(); } finally { await f?.close(); }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
