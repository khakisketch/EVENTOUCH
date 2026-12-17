'use strict';

// Browser audit of the console timetable block: a conflict has a way out, a lost
// response becomes a "확인 필요" receipt (not a failure) that survives a tab switch
// with the same commandId, the idempotency identity follows the whole payload
// (expected included), unsaved work is guarded, and the attendee page is a 404
// while 프로그램 is switched off.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

const OUT = process.env.TIMETABLE_AUDIT_OUT || path.join(process.cwd(), '.timetable-audit');

async function main() {
  require('node:fs').mkdirSync(OUT, { recursive: true });
  const f = await startAuditFixture({ loseFirstResponseFor: 'timetable.save' });
  const browser = await launchBrowser();
  const checks = [];
  const check = (name, ok) => { checks.push([name, Boolean(ok)]); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); };
  try {
    const { helpers, harness, eventId, slug, manager, gateway } = f;
    const png = (label) => require('../tests/helpers/floorplan-image.cjs').floorplanPng(320 + label, 200);
    const saves = () => gateway.commands.filter((item) => item.command === 'timetable.save');
    const upload = async (bytes) => {
      const r = await fetch(`${harness.baseUrl}/api/events/${eventId}/files?name=other.png&commandId=${crypto.randomUUID()}`, { method: 'POST', headers: { cookie: manager.cookie, 'content-type': 'image/png' }, body: bytes });
      return (await r.json()).file.fileId;
    };
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const page = await ctx.newPage();
    process.on('unhandledRejection', () => {});
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const url = `${f.baseUrl}/console/events/${eventId}/content#content-program`;
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.locator('#content-timetable-file').waitFor();

    // 1. A save whose response is lost after commit: a receipt to check, never a plain failure.
    await page.setInputFiles('#content-timetable-file', { name: 'first.png', mimeType: 'image/png', buffer: png(0) });
    await page.fill('#content-timetable-alt', '첫 시간표');
    await page.getByRole('button', { name: '타임테이블 저장' }).click();
    await gateway.waitForResponseLoss('timetable.save');
    await page.getByRole('heading', { name: '콘텐츠 저장 확인 필요' }).waitFor().catch(async (error) => { await page.screenshot({ path: path.join(OUT, 'debug-unconfirmed.png'), fullPage: true }); throw error; });
    check('a lost response shows the confirm-needed panel', await page.getByRole('heading', { name: '콘텐츠 저장 확인 필요' }).isVisible());
    check('the block says the result is unknown, not failed', await page.getByText('저장 결과를 확인하지 못했습니다. 이미 저장됐을 수 있으니').isVisible());
    check('the block is locked until the receipt is resolved', await page.locator('#content-timetable-file').isDisabled() && await page.locator('#content-timetable-alt').isDisabled()
      && await page.getByRole('button', { name: '타임테이블 저장' }).isDisabled());
    await page.screenshot({ path: path.join(OUT, 'console-unconfirmed-1440.png'), fullPage: true });
    // 2. The block disappears and returns; the retry keeps the same identity.
    await page.locator('#content-tab-venue').click();
    await page.locator('#content-tab-program').click();
    await page.getByRole('button', { name: '같은 요청 다시 시도' }).click();
    await page.getByText('콘텐츠 변경이 반영된 것을 확인했습니다').waitFor();
    const first = saves();
    check('the retry after a tab switch reuses the same commandId', first.length === 2 && first[0].commandId === first[1].commandId && first[1].status === 200);
    check('the resolved receipt unlocks the block on the saved value', !(await page.locator('#content-timetable-file').isDisabled()) && (await page.locator('#content-timetable-alt').inputValue()) === '첫 시간표');

    // 3. Another operator changes it; this operator's stale save conflicts and can load the latest.
    await page.fill('#content-timetable-alt', '내가 고친 설명');
    const otherFile = await upload(png(7));
    const theirs = await helpers.requestJson(harness.baseUrl, `/api/events/${eventId}/commands`, {
      cookie: manager.cookie, method: 'POST',
      body: { commandId: crypto.randomUUID(), command: 'timetable.save', payload: { timetable: { image: { fileId: otherFile }, alt: '다른 운영자의 시간표' }, expected: { fileId: (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload.timetable.image.fileId, alt: '첫 시간표' } } },
    });
    assert.equal(theirs.status, 200, JSON.stringify(theirs.json));
    await page.getByRole('button', { name: '타임테이블 저장' }).click({ timeout: 5000 }).catch(async (error) => { await page.screenshot({ path: path.join(OUT, 'debug-conflict-save.png'), fullPage: true }); console.log('alt now', await page.locator('#content-timetable-alt').inputValue()); throw error; });
    await page.getByText('다른 운영자가 타임테이블을 변경했습니다').waitFor().catch(async (error) => { await page.screenshot({ path: path.join(OUT, 'debug-conflict-notice.png'), fullPage: true }); console.log(JSON.stringify(saves())); throw error; });
    const staleId = saves().at(-1).commandId;
    await page.getByRole('button', { name: '타임테이블 저장' }).click();
    await page.getByText('다른 운영자가 타임테이블을 변경했습니다').waitFor();
    check('retrying a conflict keeps answering 409 (so a way out is needed)', saves().at(-1).status === 409 && saves().at(-2).status === 409);
    await page.screenshot({ path: path.join(OUT, 'console-conflict-1440.png'), fullPage: true });
    await page.getByRole('button', { name: '최신 타임테이블 불러오기' }).click();
    await page.waitForFunction(() => document.querySelector('#content-timetable-alt')?.value === '다른 운영자의 시간표');
    check('loading the latest refreshes the description and the base', (await page.locator('#content-timetable-alt').inputValue()) === '다른 운영자의 시간표');
    await page.fill('#content-timetable-alt', '합의한 설명');
    await page.getByRole('button', { name: '타임테이블 저장' }).click();
    await page.getByText('타임테이블을 저장했습니다.').waitFor();
    const afterReload = saves().at(-1);
    check('after loading the latest the save succeeds with a new payload fingerprint', afterReload.status === 200 && afterReload.commandId !== staleId);

    // 4. Unsaved work is guarded.
    await page.setInputFiles('#content-timetable-file', { name: 'unsaved.png', mimeType: 'image/png', buffer: png(3) });
    const guarded = await page.evaluate(() => new Promise((resolve) => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      resolve(event.defaultPrevented);
    }));
    check('a chosen unsaved file registers the leave guard', guarded);

    // 5. 프로그램 switched off: no page at all.
    const row = (await harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0];
    row.payload.pageExperience = { ...(row.payload.pageExperience || {}), published: { ...((row.payload.pageExperience || {}).published || {}), showPrograms: false } };
    await harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [eventId, JSON.stringify(row.payload)]);
    const hidden = await page.request.get(`${f.baseUrl}/event/${slug}/program`);
    check('the attendee program page is a 404 while 프로그램 is off', hidden.status() === 404);
    row.payload.pageExperience.published.showPrograms = true;
    await harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [eventId, JSON.stringify(row.payload)]);
    check('and a 200 again when it is on', (await page.request.get(`${f.baseUrl}/event/${slug}/program`)).status() === 200);
    check('no page errors', errors.length === 0);
  } finally {
    await browser.close();
    await f.close();
  }
  const failed = checks.filter(([, ok]) => !ok);
  if (failed.length) { console.error('FAILED:', failed.map(([n]) => n)); process.exit(1); }
}

main().catch((error) => { console.error(error); process.exit(1); });
