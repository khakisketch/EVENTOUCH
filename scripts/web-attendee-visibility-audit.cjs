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
        // 2026-12-23 (owner 그림): the home lists no game; the switched-on events are rows on 프로그램 (only the ones that can be
        // played now: this fixture has no open roulette, team or booth), and the 참여하기 list still says a ticket is needed.
        assert.equal(await page.locator('[data-home-extras]').count(), 0, 'the home lists no game');
        const hubLabels = enabled ? ['럭키드로우', '룰렛 이벤트', '스탬프 투어'] : [];
        const gameLabels = enabled ? ['럭키드로우'] : [];
        await page.goto(`${f.baseUrl}/event/${f.slug}/program`, { waitUntil: 'networkidle' });
        await page.getByRole('heading', { name: '프로그램', exact: true, level: 1 }).waitFor();
        const listed = (await page.getByRole('region', { name: '라이브 이벤트', exact: true }).getByRole('link').allTextContents()).map(text => text.replace(/\s+/g, ' ').trim());
        for (const label of ['럭키드로우', '룰렛 이벤트', '투표/설문', '스탬프 투어']) assert.equal(listed.filter(text => text.startsWith(label)).length, gameLabels.includes(label) ? 1 : 0, `${enabled ? 'on' : 'off'}: ${label} in ${listed.join(' | ')}`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.getByRole('link', { name: '참가자 홈으로 돌아가기', exact: true }).click();
        await page.getByRole('button', { name: '모바일 티켓' }).waitFor();
        if (enabled) {
          await openPlayHub(page);
          const hubRegion = page.getByRole('region', { name: '참여할 수 있는 것' });
          await hubRegion.waitFor();
          const rows = (await hubRegion.getByRole('button').allTextContents()).map(text => text.replace(/\s+/g, ' ').trim());
          for (const label of hubLabels) assert.ok(rows.some(text => text.includes(label) && /티켓 필요/.test(text)), `${label} is locked without a ticket: ${rows.join(' | ')}`);
          assert.equal(rows.join(' | ').includes('투표/설문'), false, 'a ranked vote with no team is not offered');
          await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
        }
        assert.equal(await page.locator('[aria-label*="입장 및 퇴장용 QR"]').count(), 0);
        for (const label of ['모바일 티켓', '공지사항']) await page.getByRole('button', { name: new RegExp(`^${label}`) }).first().waitFor();
        // 2026-12-23 (owner 그림): 네 칸은 모바일 티켓 · 행사 안내 · 공지사항 · 프로그램이고, 행사 안내와 프로그램은 화면으로 가는 링크다.
        assert.equal(await page.getByRole('link', { name: /^행사 안내/ }).count(), 1);
        assert.equal(await page.locator('a[data-home-tile="program"]').count(), 1);
        const ticketBox = await page.getByRole('button', { name: /^모바일 티켓/ }).boundingBox();
        assert.ok(ticketBox && ticketBox.y >= 0 && ticketBox.y + ticketBox.height <= 568 && ticketBox.height >= 44);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        for (const control of await page.locator('nav[aria-label="참가 메뉴"] button, nav[aria-label="참가 메뉴"] a').all()) {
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
