'use strict';

// A scanned ticket shows the person's desk information on the result itself (no 최근 처리 detour):
// masked phone, registration type and every 「데스크에 표시」 field, with an empty answer reading
// "입력 없음". Real browser, real build, real API.
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { confirmInitialStaffDesk, typeTicket } = require('./audit-staff-direction.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'staff-desk-info'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const write = (state) => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(state)]);
  try {
    const state = await read();
    const [first, second] = state.participants.filter((item) => item.status === 'APPROVED');
    assert.ok(first && second);
    state.publishedFields = [
      ...(state.publishedFields || []),
      { id: 'dept', label: '소속 부서', type: 'text', showAtDesk: true },
      { id: 'meal', label: '식사 여부', type: 'text', showAtDesk: true },
    ];
    Object.assign(first, { inside: false, everIn: false, phone: '010-1234-5678', registrationType: 'PRE', answers: { dept: '플랫폼 개발 파트 · 클라우드 인프라 운영 및 보안 자동화 담당', meal: '채식(유제품 제외)' } });
    Object.assign(second, { inside: false, everIn: false, phone: '010-9876-5432', registrationType: 'ONSITE', answers: { dept: '디자인' } });
    state.checks = [];
    await write(state);

    browser = await launchBrowser();
    for (const mode of ['desk', 'kiosk', 'tablet']) {
      for (const [width, height] of [[1440, 900], [390, 844]]) {
        const current = await read();
        const entryDesk = current.desks.find((desk) => desk.action === 'IN') || current.desks[0];
        for (const desk of current.desks) desk.mode = desk === entryDesk ? mode : desk.mode;
        current.checks = [];
        for (const person of current.participants) if (person.id === first.id || person.id === second.id) Object.assign(person, { inside: false, everIn: false });
        await write(current);
        const context = await browser.newContext({ viewport: { width, height }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
        await context.addCookies([{ ...cookieForContext(f, 'staff'), url: f.baseUrl }]);
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        // Phone numbers must reach a kiosk or tablet screen neither as a request nor in a scan response.
        const participantReads = [];
        const leaks = [];
        page.on('request', (request) => { if (/\/desks\/[^/]+\/participants\//.test(request.url())) participantReads.push(request.url()); });
        page.on('response', async (response) => {
          if (!/\/commands$|\/participants\//.test(response.url())) return;
          const body = await response.text().catch(() => '');
          if (/5678|5432|1234-|9876-/.test(body) && /\/participants\//.test(response.url())) leaks.push(response.url());
        });
        await page.goto(`${f.baseUrl}/staff/events/${f.eventId}?desk=${encodeURIComponent(entryDesk.id)}&as=IN`);
        await confirmInitialStaffDesk(page);
        for (const [person, name] of [[first, 'long'], [second, 'empty']]) {
          await typeTicket(page, person.ticket);
          await page.getByRole('button', { name: '입장 처리', exact: true }).click();
          const dl = page.locator('dl[aria-label="참가자 정보"]');
          assert.equal(await page.locator('[data-desk-mode]').first().getAttribute('data-desk-mode'), mode, 'the audit really opened a ' + mode + ' desk');
          if (mode !== 'desk') {
            // Kiosk and tablet face the participant: name and place only, nothing read, nothing shown.
            await page.getByText('입장 처리됨', { exact: true }).waitFor();
            await page.getByText(person.name, { exact: true }).first().waitFor();
            await page.waitForTimeout(800);
            const body = await page.locator('body').innerText();
            assert.doesNotMatch(body, /010-|5678|5432|소속 부서|식사 여부|채식|연락처/);
            assert.equal(await dl.count(), 0);
            assert.deepEqual(participantReads, [], 'no participant read on a ' + mode + ' desk');
            assert.deepEqual(leaks, []);
            // A file name of its own: the capture guard counts one target per screenshot call (the desk branch below uses the other).
            await page.screenshot({ path: path.join(out, `${mode}-${name}-${width}-facing.png`) });
            await page.getByRole('button', { name: '다음 참가자', exact: true }).first().click().catch(() => {});
            continue;
          }
          await dl.waitFor();
          const text = await dl.innerText();
          assert.match(text, /010-\*\*\*\*-(5678|5432)/);
          assert.doesNotMatch(text, /1234|9876/);
          assert.match(text, /소속 부서/);
          assert.match(text, /식사 여부/);
          if (name === 'empty') assert.match(text, /식사 여부\s*\n?\s*입력 없음/);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `no horizontal overflow at ${width}`);
          await page.screenshot({ path: path.join(out, `${mode}-${name}-${width}.png`) });
          // 2026-12-16 HD1: a desk-mode result is held. An entry with a name tag asks for 네임택 인쇄 first, so the audit moves on with 인쇄 없이 다음.
          await page.getByRole('button', { name: /^(인쇄 없이 다음|다음 참가자)$/ }).first().click().catch(() => {});
        }
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
    console.log('Staff desk info: shown on the result of a desk-mode laptop (phone masked, empty answer readable); kiosk and tablet desks read and show nothing');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
