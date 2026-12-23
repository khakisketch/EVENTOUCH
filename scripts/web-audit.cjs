'use strict';
const { openPlayHub } = require('./attendee-play-hub.cjs');

// Accessibility + overflow + attendee-home geometry audit for the new
// Next.js app (apps/web) against an isolated fixture.
//
// The retired vanilla audits are gone. This boots a real API harness on an
// isolated PostgreSQL schema, seeds a realistic event (manager + staff,
// approved participants, an open desk, notices), and drives the running
// Next build (WEB_BASE, default 8777) through the same-origin test gateway
// — a real reverse proxy, never a mocked API. Explicit fixture route ids
// replace the old hard-coded demo-slug dependency; demo accounts are not used.
//
// Preserved attendee-home outcomes: the ticket is initially visible and the
// six entries are reachable on short phones, every label and icon stays inside
// its touch surface, every tile clears 44px, the event
// banner stays a separate visible region above the entry grid (the floating
// ticket card may ride over the banner's lower edge, per the approved
// tile/poster compositions), keyboard Enter
// opens the first destination, each destination has browser navigation
// state, and browser back restores the menu, and details open independently.
//
// Serious and critical axe violations fail the run. Horizontal overflow at
// any viewport fails the run. Moderate axe findings are reported for triage.

const path = require('node:path');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const fs = require('node:fs');
const axeSource = require('axe-core').source;
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, assertAuditRoute } = require('./audit-fixture.cjs');

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];
const BLOCKING = new Set(['serious', 'critical']);

async function axeViolations(page) {
  // Browser-protocol instrumentation (see accessibility-audit.cjs): the
  // production nonce CSP stays enabled for hydration; axe is injected
  // through CDP evaluation, never as an inline script that would need the
  // policy weakened.
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const results = await window.axe.run(document, {
      resultTypes: ['violations'],
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.length,
    }));
  });
}

async function overflow(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
}

// The owner's picture of 2026-12-23 is the phone home's four tiles: 모바일 티켓 · 행사 안내 · 공지사항 · 프로그램, in two columns.
// The timetable and place live on 행사 안내, the events on 프로그램 (checked in web-home-extra-menus-audit). Check rendered geometry and navigation against the running API without
// authorizing any participant or submitting any commands.
async function attendeeHomeNavigation(page, label, failures, navigate = true) {
  const names = [
    /참가자 개인 QR|모바일 티켓/,
    /^행사 안내/,
    /공지사항/,
    /^프로그램/,
  ];
  // The four tiles only: the screens opened from them also carry the bottom tabs with the same words.
  const tiles = page.getByRole('navigation', { name: '참가 메뉴', exact: true });
  const menu = names.map((name) => tiles.getByRole('button', { name })
    .or(tiles.getByRole('link', { name })));
  const boxes = [];
  for (const button of menu) {
    await button.waitFor({ state: 'visible', timeout: 10000 });
    boxes.push(await button.boundingBox());
    const geometry = await button.evaluate((element) => {
      const tile = element.getBoundingClientRect();
      const nodes = [...element.querySelectorAll('span, svg')]
        .map(child => ({ child, rect: child.getBoundingClientRect() }))
        .filter(({ rect }) => rect.width && rect.height);
      const children = nodes.map(({ rect }) => rect);
      const clipped = children.some((rect) => {
        return rect.left < tile.left - 1 || rect.right > tile.right + 1
          || rect.top < tile.top - 1 || rect.bottom > tile.bottom + 1;
      });
      // The tile is a button with nested wrapper spans, so an element that contains another is
      // not an overlap; only unrelated items that share area count.
      const overlap = nodes.some((first, index) => nodes.slice(index + 1).some((second) =>
        !first.child.contains(second.child) && !second.child.contains(first.child)
        && Math.min(first.rect.right, second.rect.right) - Math.max(first.rect.left, second.rect.left) > 1
        && Math.min(first.rect.bottom, second.rect.bottom) - Math.max(first.rect.top, second.rect.top) > 1));
      return { clipped, overlap };
    });
    if (geometry.clipped || geometry.overlap) failures.push(`${label}: a tile label, ticket hint or icon is clipped or overlaps another item`);
  }
  const near = (a, b) => Math.abs(a - b) <= 2;
  if (boxes.some((box) => !box)
    || boxes.some((box) => box.width < 44 || box.height < 44)
    || !near(boxes[0].width, boxes[1].width) || !near(boxes[2].width, boxes[3].width) || !near(boxes[0].width, boxes[2].width)
    || !near(boxes[0].x, boxes[2].x) || !near(boxes[1].x, boxes[3].x)
    || !near(boxes[0].y, boxes[1].y) || !near(boxes[2].y, boxes[3].y)
    || boxes[1].x <= boxes[0].x
    || boxes[2].y <= boxes[0].y) {
    failures.push(`${label}: expected the four home tiles as two same-width tiles per row (모바일 티켓 · 행사 안내 / 공지사항 · 프로그램)`);
  }
  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    scrollHeight: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
  }));
  const banner = await page.getByRole('region', { name: /참가자 홈$/ }).boundingBox();
  // The floating ticket card may ride over the banner's lower edge, but the
  // entry grid below it must clear the banner so both stay visible regions.
  const entriesTop = boxes.every(Boolean) ? Math.min(...boxes.map((box) => box.y)) : null;
  if (!banner || entriesTop === null || banner.y + banner.height > entriesTop + 1) {
    failures.push(`${label}: event banner and the entry grid below it must remain separate, visible regions`);
  }
  // Additional task links may extend the page vertically. Keep the ticket in
  // the first viewport and all entries inside the horizontal viewport; the
  // navigation loop below still reaches every legacy task and checks Back.
  if (!boxes[0] || boxes[0].y < 0 || boxes[0].y + boxes[0].height > viewport.height + 1
    || boxes.some((box) => box && (box.x < 0 || box.x + box.width > viewport.width + 1))) {
    failures.push(`${label}: ticket must be visible initially and entries must not overflow horizontally`);
  }
  if (!navigate) return;
  const homeURL = page.url();
  for (let index = 0; index < menu.length; index += 1) {
    if (index === 0) {
      await menu[index].focus();
      await page.keyboard.press('Enter');
    } else {
      await menu[index].click();
    }
    // 공지사항 with published notices opens them as stories in place; close that viewer and go on.
    if (index === 2 && page.url() === homeURL && await page.getByRole('dialog').count()) {
      await page.keyboard.press('Escape');
      await menu[index].waitFor({ state: 'visible', timeout: 10000 });
      continue;
    }
    for (const button of menu) {
      if (await button.isVisible()) {
        failures.push(`${label}: home menu remains above destination ${index + 1}`);
        break;
      }
    }
    if (page.url() === homeURL) {
      failures.push(`${label}: destination ${index + 1} is missing browser navigation state`);
      break;
    }
    const box = await overflow(page);
    if (box.scrollWidth > box.innerWidth + 1) {
      failures.push(`${label}: destination ${index + 1} has horizontal overflow`);
    }
    await page.goBack({ waitUntil: 'networkidle' });
    await menu[index].waitFor({ state: 'visible', timeout: 10000 });
    if (page.url() !== homeURL) {
      failures.push(`${label}: browser back did not restore the participant menu`);
      break;
    }
  }
  // 2026-12-17 (기획안 p107): the extra menus have no 참여 프로그램 모두 보기 row; the 참여하기 list is still a screen (deep link) whose rows are the games the operator switched on.
  if (await page.getByRole('button', { name: /^참여 프로그램 모두 보기/ }).count()) {
    failures.push(`${label}: the 참여 프로그램 모두 보기 row is back on the home`);
    return;
  }
  await openPlayHub(page);
  for (const row of [/럭키드로우/, /룰렛 이벤트/, /스탬프 투어/]) {
    if (!await page.getByRole('region', { name: '참여할 수 있는 것' }).getByRole('button', { name: row }).first().isVisible()) failures.push(`${label}: the 참여하기 hub lost the ${row} row`);
  }
  await page.goBack({ waitUntil: 'networkidle' });
  await menu[0].waitFor({ state: 'visible', timeout: 10000 });
}

async function login(page, baseUrl, email, password) {
  await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await Promise.all([
    page.waitForURL(/\/staff(\/|$|\?)|\/console/, { timeout: 15000 }),
    page.click('button[type=submit]'),
  ]);
}

async function attendeeTicket(baseUrl, eventId, fixture) {
  const cookie = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: fixture.manager.email, password: fixture.manager.password }),
  }).then((res) => (res.headers.getSetCookie() || []).map((value) => value.split(';')[0]).join('; ')).catch(() => '');
  const res = await fetch(`${baseUrl}/api/bootstrap`, { headers: { cookie } }).catch(() => null);
  if (!res || !res.ok) return '';
  const body = await res.json().catch(() => null);
  const people = body?.state?.workspaces?.[eventId]?.participants;
  if (!Array.isArray(people)) return '';
  const person = people.find((item) => item && item.status === 'APPROVED' && typeof item.ticket === 'string');
  return person ? person.ticket : '';
}

async function main() {
  const captureDir = process.env.EVENTOUCH_CAPTURE_ROOT
    ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'web')
    : defaultCaptureDir(`web-audit-${runStamp()}`);
  // Fail before starting the fixture: a refused existing/unsafe evidence path
  // must not strand its API, Next process or temporary schema.
  prepareCaptureDir(captureDir);
  process.env.TMPDIR = ensureRunTmpDir(captureDir);
  let fixture;
  try {
    fixture = await startAuditFixture();
  } catch (error) {
    process.stderr.write(`[web-audit] ${error && error.message}\n`);
    process.exitCode = 2;
    return;
  }
  const baseUrl = fixture.baseUrl;
  const slug = fixture.slug;
  const eventId = fixture.eventId;
  let browser;
  const failures = [];
  const moderate = [];
  try {
    // Keep the six-entry contract on an all-enabled synthetic event; the
    // disabled visibility audit exercises the separate disabled case.
    const eventRow = (await fixture.harness.database.query('SELECT payload FROM events WHERE id=$1', [eventId])).rows[0];
    await fixture.harness.database.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [eventId, JSON.stringify({ ...eventRow.payload, features: [...new Set([...(eventRow.payload.features || []), 'draw', 'poll', 'stamp'])] })]);
    // Inside the protected block: if the browser executable is unavailable,
    // the owned fixture (Next + gateway + harness) still unwinds below.
    browser = await launchBrowser();
    // Public screens, every viewport.
    const publicPaths = [
      ['home', '/'],
      ['event', `/event/${slug}`],
      ['attendee-home', `/event/${slug}/home`],
      ['register', `/event/${slug}/register`],
      ['screen', `/screen/${slug}`],
    ];
    for (const viewport of VIEWPORTS) {
      const page = await browser.newPage({ viewport });
      for (const [name, path] of publicPaths) {
        const label = `${name}@${viewport.width}`;
        try {
          await page.goto(`${baseUrl}${path}`, { waitUntil: 'networkidle', timeout: 30000 });
          await page.waitForTimeout(1200);
          // An error boundary, not-found page, or login redirect must fail
          // the run here, never count as an audited screen.
          await assertAuditRoute(page, { name, path });
          for (const violation of await axeViolations(page)) {
            if (BLOCKING.has(violation.impact)) failures.push(`${label}: ${violation.id} (${violation.impact}, ${violation.nodes} nodes)`);
            else moderate.push(`${label}: ${violation.id} (${violation.impact})`);
          }
          const box = await overflow(page);
          if (box.scrollWidth > box.innerWidth + 1) {
            failures.push(`${label}: horizontal overflow ${box.scrollWidth}px > ${box.innerWidth}px`);
          }
          if (name === 'attendee-home') {
            await attendeeHomeNavigation(page, label, failures);
          }
        } catch (error) {
          failures.push(`${label}: ${error.message.split('\n')[0]}`);
        }
      }
      await page.close();
    }

    // The client keeps the participant home at its initial simple shape: a QR
    // is not handed to every participant, so the landing is the activity
    // entries and the ticket opens from the first one when it exists.
    {
      const ticket = await attendeeTicket(baseUrl, eventId, fixture);
      for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 664 }, { width: 1280, height: 800 }]) {
        const page = await browser.newPage({ viewport });
        const label = `attendee-home-entries@${viewport.width}x${viewport.height}`;
        try {
          const query = ticket ? `?ticket=${encodeURIComponent(ticket)}` : "";
          await page.goto(`${baseUrl}/event/${slug}/home${query}`, { waitUntil: 'networkidle', timeout: 30000 });
          const entries = await page.locator('nav[aria-label="참가 메뉴"] [data-home-tile]').count();
          if (entries !== 4) failures.push(`${label}: expected the four home tiles (모바일 티켓 · 행사 안내 · 공지사항 · 프로그램), got ${entries}`);
          // The ticket stays one tap away: the first entry, on screen.
          const ticketEntry = await page.getByRole('button', { name: /모바일 티켓/ }).first().boundingBox();
          if (!ticketEntry || ticketEntry.y < 0 || ticketEntry.y + ticketEntry.height > viewport.height) {
            failures.push(`${label}: the ticket entry must be reachable in the first viewport`);
          }
          // The landing does not assume a QR: none is printed on the home.
          if (await page.locator('[aria-label*="입장 및 퇴장용 QR"]').count()) {
            failures.push(`${label}: the home stays the simple entry list`);
          }
          const overflowBox = await overflow(page);
          if (overflowBox.scrollWidth > overflowBox.innerWidth + 1) failures.push(`${label}: horizontal overflow`);
          await page.screenshot({ path: path.join(captureDir, `home-entries-${viewport.width}.png`), fullPage: false });
        } catch (error) {
          failures.push(`${label}: ${error.message.split('\n')[0]}`);
        } finally {
          await page.close();
        }
      }
    }

    // Browser toolbars reduce usable phone height. The home must fit that
    // viewport too; this is deliberately not a no-scroll rule for long details.
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 360, height: 600 },
      { width: 375, height: 600 },
      { width: 390, height: 664 },
      { width: 412, height: 700 },
      { width: 414, height: 700 },
      { width: 430, height: 740 },
      { width: 768, height: 800 },
      { width: 1280, height: 800 },
    ]) {
      const page = await browser.newPage({ viewport });
      const label = `attendee-home@${viewport.width}x${viewport.height}`;
      try {
        await page.goto(`${baseUrl}/event/${slug}/home`, { waitUntil: 'networkidle', timeout: 30000 });
        await assertAuditRoute(page, { name: 'attendee-home', path: `/event/${slug}/home` });
        await attendeeHomeNavigation(page, label, failures, viewport.width === 320 || viewport.width === 412);
        const box = await overflow(page);
        if (box.scrollWidth > box.innerWidth + 1) failures.push(`${label}: horizontal overflow`);
      } catch (error) {
        failures.push(`${label}: ${error.message.split('\n')[0]}`);
      } finally {
        await page.close();
      }
    }

    // Unknown slug reads as not-found, never a crash or a leak.
    {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      try {
        await page.goto(`${baseUrl}/event/unknown-slug-000000`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(800);
        for (const violation of await axeViolations(page)) {
          if (BLOCKING.has(violation.impact)) failures.push(`unknown-slug: ${violation.id} (${violation.impact})`);
          else moderate.push(`unknown-slug: ${violation.id} (${violation.impact})`);
        }
      } catch (error) {
        failures.push(`unknown-slug: ${error.message.split('\n')[0]}`);
      }
      await page.close();
    }

    // Staff console (desktop viewport is the desk case).
    {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      try {
        await login(page, baseUrl, fixture.staff.email, fixture.staff.password);
        await page.goto(`${baseUrl}/staff/events/${eventId}`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(1500);
        await assertAuditRoute(page, { name: 'staff', path: `/staff/events/${eventId}` });
        for (const violation of await axeViolations(page)) {
          if (BLOCKING.has(violation.impact)) failures.push(`staff-console: ${violation.id} (${violation.impact})`);
          else moderate.push(`staff-console: ${violation.id} (${violation.impact})`);
        }
        const box = await overflow(page);
        if (box.scrollWidth > box.innerWidth + 1) failures.push('staff-console: horizontal overflow');
      } catch (error) {
        failures.push(`staff-console: ${error.message.split('\n')[0]}`);
      }
      await page.close();
    }

    // Operator console home (read paths only).
    {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      try {
        await login(page, baseUrl, fixture.manager.email, fixture.manager.password);
        await page.goto(`${baseUrl}/console/events/${eventId}/participants`, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(1500);
        await assertAuditRoute(page, { name: 'console-participants', path: `/console/events/${eventId}/participants` });
        for (const violation of await axeViolations(page)) {
          if (BLOCKING.has(violation.impact)) failures.push(`console-home: ${violation.id} (${violation.impact})`);
          else moderate.push(`console-home: ${violation.id} (${violation.impact})`);
        }
        const box = await overflow(page);
        if (box.scrollWidth > box.innerWidth + 1) failures.push('console-home: horizontal overflow');
      } catch (error) {
        failures.push(`console-home: ${error.message.split('\n')[0]}`);
      }
      await page.close();
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (fixture) await fixture.close().catch(() => {});
  }

  for (const line of moderate) process.stdout.write(`[web-audit] moderate: ${line}\n`);
  if (failures.length) {
    for (const line of failures) process.stderr.write(`[web-audit] FAIL: ${line}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('[web-audit] no serious or critical violations, no overflow\n');
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`[web-audit] failed: ${error && error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = {};
