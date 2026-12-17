'use strict';
const { openPlayHub } = require('./attendee-play-hub.cjs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a new private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'visibility');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  try {
    const db = f.harness.database;
    const original = (await db.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload;
    browser = await launchBrowser();
    for (const enabled of [false, true]) {
      const features = enabled ? ['draw', 'poll', 'stamp', 'venue'] : ['venue'];
      await db.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [f.eventId, JSON.stringify({ ...original, features })]);
      const page = await browser.newPage({ viewport: { width: 320, height: 568 } });
      await page.goto(`${f.baseUrl}/event/${f.slug}/home`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '모바일 티켓' }).waitFor();
      await page.screenshot({ path: path.join(out, `${enabled ? 'enabled' : 'disabled'}-320.png`) });
        // 2026-12-16 (기획안 p107): the home is the four tiles and, under them, one row per feature the operator switched on.
        // 2026-12-17: switching a feature on is enough, so this fixture (no team, no published program) shows 럭키드로우, 룰렛 이벤트,
        // 투표/설문 and 스탬프 투어 (each says 준비 중 or opens its own screen); there is no 참여 프로그램 모두 보기 row.
        const rows = () => page.locator('[data-home-extras] a, [data-home-extras] button');
        const rowTexts = async () => (await rows().allTextContents()).map(text => text.replace(/\s+/g, ' ').trim());
        const gameLabels = enabled ? ['럭키드로우', '룰렛 이벤트', '투표/설문', '스탬프 투어'] : [];
        const listed = await rowTexts();
        for (const label of ['럭키드로우', '룰렛 이벤트', '투표/설문', '스탬프 투어']) assert.equal(listed.filter(text => text.startsWith(label)).length, gameLabels.includes(label) ? 1 : 0, `${enabled ? 'on' : 'off'}: ${label}`);
        assert.equal(listed.some(text => text.startsWith('참여 프로그램 모두 보기')), false, 'the home has no hub row (2026-12-17)');
        if (enabled) {
          // Without a ticket the rows that take part are locked and say so; the 참여하기 list (opened by its deep link) explains the ticket.
          for (const label of gameLabels) assert.ok(listed.some(text => text.startsWith(label) && /티켓 필요/.test(text)), `${label} is locked without a ticket`);
          await openPlayHub(page);
          const hub = (await page.getByRole('region', { name: '참여할 수 있는 것' }).locator('button, a').allTextContents()).join(' | ');
          for (const label of ['럭키드로우', '룰렛 이벤트', '스탬프 투어']) assert.ok(hub.includes(label), `the hub lists ${label}`);
          assert.equal(hub.includes('투표/설문'), false, 'a ranked vote with no team is not offered');
          await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
        }
        assert.equal(await page.locator('[aria-label*="입장 및 퇴장용 QR"]').count(), 0);
        for (const label of ['모바일 티켓', '신청 정보', '공지사항']) await page.getByRole('button', { name: new RegExp(`^${label}`) }).first().waitFor();
        assert.equal(await page.locator('a[data-home-tile="program"]').count(), 1);
        const ticketBox = await page.getByRole('button', { name: /^모바일 티켓/ }).boundingBox();
        assert.ok(ticketBox && ticketBox.y >= 0 && ticketBox.y + ticketBox.height <= 568 && ticketBox.height >= 44);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        for (const control of await page.locator('nav[aria-label="참가 메뉴"] button, nav[aria-label="참가 메뉴"] a, [data-home-extras] button, [data-home-extras] a').all()) {
          const box = await control.boundingBox();
          assert.ok(box && box.width >= 44 && box.height >= 44);
        }
        if (!enabled) for (const view of ['lucky', 'roulette', 'vote', 'stamp']) {
          await page.goto(`${f.baseUrl}/event/${f.slug}/home?view=${view}`, { waitUntil: 'networkidle' });
          await page.getByText('현재 이 행사에서 제공하지 않습니다.', { exact: false }).waitFor();
          await page.getByRole('button', { name: '참가자 홈' }).click();
          await page.getByRole('button', { name: '모바일 티켓' }).waitFor();
          assert.equal(await page.getByRole('button', { name: '모바일 티켓' }).evaluate(el => el === document.activeElement), true);
        }
      await page.close();
    }
    console.log('[attendee-visibility] synthetic visibility checks passed');
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch(error => { console.error('[attendee-visibility] failed:', String(error.message).split('\n').slice(0, 8).join(' | ')); process.exitCode = 1; });
