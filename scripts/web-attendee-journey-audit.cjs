'use strict';
const { openPlayHub } = require('./attendee-play-hub.cjs');
const { openProgram, pickPhoto } = require('./ui-journey-helpers.cjs');
// Real isolated API/Next fixture; never print credentials, bearer or personal data.
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { startStalledResponseProxy } = require('./stalled-response-fixture.cjs');

function safeErrorSummary(error) {
  const line = String(error && error.message || 'Unknown failure').split('\n')[0];
  // Playwright can embed the attempted URL in navigation failures. Remove
  // the entire query, including encoded parameters and arbitrary bearer text.
  return line.replace(/\?[^\s"'<>]*/g, '?[redacted]')
    .replace(/\bticket\s*=\s*[^\s&"'<>]*/gi, 'ticket=[redacted]');
}

async function checkTicketRecovery(browser, fixture, pending, out) {
  const { baseUrl, slug } = fixture;
  const apiPath = `/api/public/events/${slug}/ticket`;
  const proxy = await startStalledResponseProxy(baseUrl, apiPath);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(11000);
  const ticketUrl = `${proxy.origin}/event/${slug}/ticket`;
  const headers = () => page.waitForResponse(response => response.url() === proxy.origin + apiPath && response.status() === 200);
  const retry = page.getByRole('button', { name: '다시 시도', exact: true });
  const recheck = page.getByRole('button', { name: '상태 다시 확인', exact: true });
  const receipt = page.getByText('승인 대기', { exact: true });
  const qr = page.locator('[aria-label*="입장 및 퇴장용 QR"]');
  const statusChange = async status => {
    const result = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/commands`, {
      cookie: fixture.manager.cookie, method: 'POST',
      body: { commandId: crypto.randomUUID(), command: 'participant.status', payload: { ids: [pending.id], status } },
    });
    assert.equal(result.status, 200);
  };
  try {
    await context.addInitScript(({ slug, ticket }) => sessionStorage.setItem(`eventouch.ticket.${slug}`, ticket), { slug, ticket: pending.ticket });
    proxy.setStalled(true);
    await Promise.all([headers(), page.goto(ticketUrl, { waitUntil: 'domcontentloaded' })]);
    await retry.waitFor();
    await proxy.waitForClosed(0);
    proxy.setStalled(false);
    await retry.click();
    await receipt.waitFor();

    proxy.setStalled(true);
    await Promise.all([headers(), recheck.click()]);
    assert.ok(await receipt.isVisible(), 'pending receipt stays visible while checking');
    await page.getByRole('alert').filter({ hasText: '최신 상태를 확인하지 못했습니다' }).waitFor();
    await proxy.waitForClosed(1);
    assert.ok(await receipt.isVisible());
    assert.equal(await qr.count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: path.join(out, 'ticket-pending-timeout-390.png') });

    await statusChange('APPROVED');
    proxy.setStalled(false);
    await recheck.click();
    await qr.waitFor();
    proxy.setStalled(true);
    await Promise.all([headers(), recheck.click()]);
    await page.getByRole('alert').filter({ hasText: /입장 가능 여부는 확정되지 않았습니다/ }).waitFor();
    await proxy.waitForClosed(2);
    assert.ok(await qr.isVisible(), 'a transport failure is not ticket revocation');
    assert.ok(await recheck.isEnabled());

    await statusChange('CANCELLED');
    proxy.setStalled(false);
    await recheck.click();
    await page.getByRole('heading', { name: '티켓을 사용할 수 없습니다', exact: true }).waitFor();
    assert.equal(await qr.count(), 0);
    assert.equal(await page.evaluate(slug => sessionStorage.getItem(`eventouch.ticket.${slug}`), slug), null);
    console.log('[attendee-journey] initial and manual ticket reads recover from stalled HTTP bodies; server revocation clears the QR');
  } finally {
    await context.close();
    await proxy.close();
  }
}

// 2026-12-08 (Y7): 참여하기 허브는 실제 프로그램을 제목으로 나열한다. 허브를 열고 그 프로그램의 작업 화면으로 들어간다(뒤로 = 허브).
async function openEngageFromHub(page, program = /공개 투표/) {
  await openPlayHub(page);
  await page.getByRole('link', { name: program }).click();
}

// 2026-12-08 (Y7 review M1): without a ticket the hub lists the programs as locked rows, because the real screen needs a
// ticket; the engage screen itself is then reached by its address.
async function assertHubLockedThenOpenEngage(page, f, search = '') {
  await openPlayHub(page);
  await page.getByText('공개 투표', { exact: true }).first().waitFor();
  assert.equal(await page.getByRole('link', { name: /공개 투표/ }).count(), 0, 'a program row is not a link without a ticket');
  assert.ok(await page.getByText('티켓 필요').count() >= 1, 'a locked row says why');
  await page.goto(`${f.baseUrl}/event/${f.slug}/engage${search}`, { waitUntil: 'networkidle' });
}

// 2026-12-08 (Y7 review): ordinary-user flows behind the independent review's findings (M3 long title, L2 empty
// landmarks, L4 photo name after a tab change, L7 notices, L8 standalone ticket title, a cancelled ticket when the
// intake is closed).
async function checkReviewFixes(browser, f, db, w, approved, used, out) {
  const withTicket = async (person, viewport) => {
    const context = await browser.newContext({ viewport });
    await context.addInitScript(({ slug, ticket }) => sessionStorage.setItem(`eventouch.ticket.${slug}`, ticket), { slug: f.slug, ticket: person.ticket });
    return { context, page: await context.newPage() };
  };
  const noEmptyLandmarks = (page) => page.evaluate(() => [...document.querySelectorAll('nav')].filter((node) => !node.textContent.trim()).length);
  // M3: a long program title wraps whole, the back arrow keeps its place, nothing scrolls sideways.
  {
    const { context, page } = await withTicket(approved, { width: 320, height: 568 });
    await page.goto(`${f.baseUrl}/event/${f.slug}/engage?program=long-title-poll&from=play`, { waitUntil: 'networkidle' });
    const title = page.getByRole('heading', { level: 1 });
    await title.waitFor();
    const m = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      const arrow = document.querySelector('header a[aria-label$="돌아가기"]');
      const a = arrow.getBoundingClientRect();
      const t = h1.getBoundingClientRect();
      const style = getComputedStyle(h1);
      return { fits: h1.scrollWidth <= h1.clientWidth, ellipsis: style.textOverflow, nowrap: style.whiteSpace, lines: t.height / parseFloat(style.lineHeight), arrowX: a.x, arrowW: a.width, arrowRight: a.right, titleX: t.x, overflowX: document.documentElement.scrollWidth > innerWidth };
    });
    assert.equal(m.fits, true);
    assert.notEqual(m.ellipsis, 'ellipsis');
    assert.notEqual(m.nowrap, 'nowrap');
    assert.ok(m.lines > 1.5, `a long title wraps (${m.lines} lines)`);
    assert.ok(m.arrowX >= 0 && Math.round(m.arrowW) >= 48 && m.arrowRight <= m.titleX, 'the back arrow keeps its own column');
    assert.equal(m.overflowX, false);
    assert.match(await title.innerText(), /끝까지 읽혀야 하는 제목 확인용 프로그램 이름 표식$/);
    await page.screenshot({ path: path.join(out, 'engage-long-title-320.png') });
    await context.close();
  }
  // A program that is unpublished while its screen is open is said so, the pick is kept, and it returns when published
  // again. Nothing is sent: the screen only reads.
  {
    const { context, page } = await withTicket(approved, { width: 390, height: 844 });
    const writes = [];
    page.on('request', (request) => { if (request.method() === 'POST') writes.push(request.url()); });
    const setPublished = async (published) => {
      w.modules.find((module) => module.id === 'long-title-poll').published = published;
      await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]);
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    };
    await page.goto(`${f.baseUrl}/event/${f.slug}/engage?program=long-title-poll&from=play`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { level: 1, name: /아주 긴 제목의 투표/ }).waitFor();
    await setPublished(false);
    await page.getByText('선택한 프로그램은 현재 표시할 수 없습니다.').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('program'), 'long-title-poll', 'the pick is kept');
    assert.equal(await page.getByRole('heading', { level: 1, name: '라이브 이벤트', exact: true }).count(), 1, 'the header falls back to the list title');
    await setPublished(true);
    await page.getByRole('heading', { level: 1, name: /아주 긴 제목의 투표/ }).waitFor();
    assert.equal(await page.getByText('선택한 프로그램은 현재 표시할 수 없습니다.').count(), 0);
    assert.deepEqual(writes, [], 'reading a publication change sends nothing');
    await context.close();
  }
  // 2026-12-29 (owner 「상단 부분이 너무 복잡해」): every screen opens with one 60px line, ← and its name. The event's own name, however long,
  // is read whole on the home, on 행사 안내 and on the ticket, and nowhere stretches a screen sideways.
  {
    const eventRow = (await db.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0];
    const originalName = eventRow.payload.name;
    const longName = '아주 길고 긴 행사 이름이라 한 줄에 다 들어가지 않는 감사 검증 행사 전체 이름 표식';
    eventRow.payload.name = longName;
    await db.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [f.eventId, JSON.stringify(eventRow.payload)]);
    // The home says the title the operator published, so the long one is published there too.
    const design = structuredClone(w.pageExperience);
    await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify({ ...w, pageExperience: { ...design, published: { ...design.published, homeStyle: { ...design.published?.homeStyle, heroTitle: longName } } } })]);
    for (const width of [320, 390, 520, 1024]) {
      const { context, page } = await withTicket(approved, { width, height: 800 });
      for (const [route, title] of [['home?view=notice', '공지사항'], ['engage', '라이브 이벤트'], ['program', '프로그램'], ['', '행사 안내'], ['ticket', '모바일 티켓']]) {
        await page.goto(`${f.baseUrl}/event/${f.slug}/${route}`, { waitUntil: 'networkidle' });
        await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
        const m = await page.locator('[data-attendee-top-bar]').evaluate((bar) => {
          const box = bar.getBoundingClientRect(); const arrow = bar.querySelector('a, button').getBoundingClientRect();
          return { top: box.top, height: box.height, children: bar.children.length, arrow: [Math.round(arrow.width), Math.round(arrow.height)], overflowX: document.documentElement.scrollWidth > innerWidth };
        });
        assert.deepEqual([m.top, m.height, m.children, m.arrow, m.overflowX], [0, 60, 2, [48, 48], false], `${route || 'guide'}@${width}: one line, ← and the title`);
      }
      for (const route of ['home', '', 'ticket']) {
        await page.goto(`${f.baseUrl}/event/${f.slug}/${route}`, { waitUntil: 'networkidle' });
        const name = page.locator('main').getByText(longName, { exact: true }).first();
        await name.waitFor();
        const m = await name.evaluate((node) => ({ fits: node.scrollHeight <= node.clientHeight + 1 && node.scrollWidth <= node.clientWidth + 1, ellipsis: getComputedStyle(node).textOverflow, overflowX: document.documentElement.scrollWidth > innerWidth }));
        assert.deepEqual(m, { fits: true, ellipsis: 'clip', overflowX: false }, `${route || 'guide'}@${width}: the event name is read whole`);
      }
      await context.close();
    }
    eventRow.payload.name = originalName;
    await db.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [f.eventId, JSON.stringify(eventRow.payload)]);
    await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]);
  }
  // L2/L7: notices are h2 under the screen's h1 and keep the way to the guide; no empty landmark on home or guide.
  {
    const { context, page } = await withTicket(approved, { width: 390, height: 844 });
    await page.goto(`${f.baseUrl}/event/${f.slug}/home?view=notice`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { level: 2, name: w.notices[0].title }).waitFor();
    assert.equal(await page.locator('main h3, [role="main"] h3').count(), 0);
    // 2026-12-16: 공지사항 화면에는 안내 링크가 없고 돌아가기 화살표만 있다. 행사 안내 링크는 홈 맨 아래에 있다(아래에서 확인).
    await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).waitFor();
    assert.equal(await noEmptyLandmarks(page), 0);
    await page.goto(`${f.baseUrl}/event/${f.slug}/home`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '모바일 티켓' }).waitFor();
    await page.getByRole('link', { name: /^행사 안내/ }).waitFor();
    assert.equal(await noEmptyLandmarks(page), 0);
    await page.goto(`${f.baseUrl}/event/${f.slug}`, { waitUntil: 'networkidle' });
    assert.equal(await noEmptyLandmarks(page), 0);
    // L8: the standalone ticket is the mobile ticket, with the shared back arrow.
    await page.goto(`${f.baseUrl}/event/${f.slug}/ticket`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { level: 1, name: '모바일 티켓' }).waitFor();
    await page.getByRole('link', { name: '참가자 홈으로 돌아가기', exact: true }).waitFor();
    assert.equal(await page.getByText('← 참가자 홈으로').count(), 0);
    await context.close();
  }
  // L4: a chosen photo does not outlive its window when the kind tab changes.
  {
    w.modules.push({ id: 'photo-tab-check', type: 'photo', title: '사진 공유 확인', status: 'OPEN', published: true });
    await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]);
    const eventRow = (await db.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0];
    eventRow.payload.features = [...new Set([...(eventRow.payload.features || []), 'photo'])];
    await db.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [f.eventId, JSON.stringify(eventRow.payload)]);
    const { context, page } = await withTicket(approved, { width: 390, height: 844 });
    await page.goto(`${f.baseUrl}/event/${f.slug}/engage`, { waitUntil: 'networkidle' });
    const tab = (name) => page.locator('button[aria-pressed]').filter({ hasText: name });
    // 2026-12-29: 올리기는 사진 화면의 ⋯에 있고, 고른 사진은 창에서 한 번 묻는다. 창을 닫으면 고른 것이 남지 않아 나갈 때 묻지 않는다.
    const chosen = { name: 'tab-check.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64') };
    await tab('사진 공유').click();
    await openProgram(page, '사진 공유 확인');
    const ask = await pickPhoto(page, '사진 공유 확인', chosen);
    await ask.getByAltText('고른 사진').waitFor();
    await ask.getByRole('button', { name: '올리기', exact: true }).click();
    await ask.getByRole('alert').filter({ hasText: '사진 설명을 입력하세요' }).waitFor();
    await ask.getByRole('button', { name: '닫기', exact: true }).click();
    await ask.waitFor({ state: 'hidden' });
    await page.getByRole('link', { name: '라이브 이벤트 목록으로 돌아가기', exact: true }).click();
    await tab('투표').click();
    await tab('사진 공유').click();
    await openProgram(page, '사진 공유 확인');
    assert.equal(await page.getByRole('dialog').count(), 0, 'the closed picture does not come back');
    // 2026-12-29 (owner): one photo to a screen, turned sideways, with dots from the second photo on. The dots never move, whatever the
    // caption's length; photos approved meanwhile do not take away the one being looked at; more are drawn on the way, with nothing to press.
    const photoOf = (n) => ({ id: `turn-${n}`, status: 'APPROVED', name: `사진 참가자 ${n}`, caption: n % 3 === 0 ? '' : '설명 '.repeat(n % 3 === 1 ? 2 : 60).trim(), at: '2026-12-29T03:00:00.000Z', image: { fileId: `turn-file-${n}`, type: 'image/png', size: 10 } });
    const show = async (photos) => { w.photos = photos; await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); };
    const onScreen = () => page.evaluate(() => {
      const list = document.querySelector('ul[aria-label="사진 공유 확인"]'); const dots = document.querySelector('[data-photo-dots]'); const at = Math.round(list.scrollLeft / list.clientWidth);
      return { name: list.children[at].querySelector('p').textContent, dots: dots?.getAttribute('data-photo-dots') ?? null, dotY: dots ? Math.round(dots.getBoundingClientRect().bottom) : 0, drawn: list.children.length, seen: [...(dots?.querySelectorAll('i') ?? [])].filter((dot) => dot.dataset.size !== 'out').length, menuY: Math.round(document.querySelector('[data-home-tabs]').getBoundingClientRect().top), overflowX: document.documentElement.scrollWidth > innerWidth };
    });
    const until = async (name, dots) => { await page.waitForFunction(([who, place]) => { const list = document.querySelector('ul[aria-label="사진 공유 확인"]'); const at = list && list.scrollLeft / list.clientWidth; return list && Number.isInteger(at) && list.children[at]?.querySelector('p').textContent === who && (document.querySelector('[data-photo-dots]')?.getAttribute('data-photo-dots') ?? null) === place; }, [name, dots]); return onScreen(); };
    const turnTo = (n) => page.locator('ul[aria-label="사진 공유 확인"]').evaluate((list, index) => list.scrollTo({ left: index * list.clientWidth, behavior: 'instant' }), n);
    const savedPhotos = w.photos;
    const many = Array.from({ length: 30 }, (_, n) => photoOf(n + 1));
    await show([many[0]]);
    assert.equal((await until('사진 참가자 1', null)).dots, null, 'one photo has no dots');
    await show(many);
    const first = await until('사진 참가자 1', '1/30');
    assert.deepEqual([first.drawn, first.seen, first.overflowX], [20, 5, false]);
    assert.ok(first.dotY < first.menuY, `the dots are on the first screen: ${JSON.stringify(first)}`);
    for (const n of [1, 2, 8]) { await turnTo(n); const now = await until(`사진 참가자 ${n + 1}`, `${n + 1}/30`); assert.equal(now.dotY, first.dotY, 'the dots stay where they are'); }
    const newer = Array.from({ length: 25 }, (_, n) => photoOf(100 + n));
    await show([...newer, ...many]);
    const kept = await until('사진 참가자 9', '34/55');
    assert.ok(kept.drawn >= 40, 'enough is drawn to go on');
    await show([...newer, ...many.filter((photo) => photo.id !== 'turn-9')]);
    await until('사진 참가자 10', '34/54'); // the one looked at was taken down: the next one stands in its place
    await page.locator('ul[aria-label="사진 공유 확인"] li:nth-child(34) button').focus();
    await page.keyboard.press('ArrowRight');
    await until('사진 참가자 11', '35/54');
    assert.match(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), /^54장 가운데 35번째 사진/u);
    w.photos = savedPhotos;
    await context.close();
    w.modules = w.modules.filter((module) => module.id !== 'photo-tab-check');
    await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]);
  }
  // A cancelled ticket offers "다시 신청하기" only while the intake takes applications; a closed intake says why.
  {
    const cancelled = w.participants.find((person) => !used.includes(person) && person.ticket);
    assert.ok(cancelled, 'fixture has a spare participant with a ticket');
    const wasOpen = w.registrationOpen;
    cancelled.status = 'CANCELLED';
    // A cancelled ticket's bearer is refused by the server; its state is shown to the verified session of that attendee.
    const session = crypto.randomBytes(32).toString('base64url');
    const digest = crypto.createHash('sha256').update(session).digest('hex');
    const grants = [{ eventId: f.eventId, participantId: cancelled.id, phone: cancelled.phone, grantedAt: new Date().toISOString() }];
    await db.query('INSERT INTO attendee_sessions (token_hash, grants, expires_at) VALUES ($1,$2::jsonb,$3)', [digest, JSON.stringify(grants), new Date(Date.now() + 86400000).toISOString()]);
    for (const open of [true, false]) {
      w.registrationOpen = open;
      await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]);
      {
        const suffix = 'ticket';
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
        await context.addCookies([{ name: 'etko_attendee', value: session, url: f.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
        const page = await context.newPage();
        await page.goto(`${f.baseUrl}/event/${f.slug}/ticket?session=1`, { waitUntil: 'networkidle' });
        await page.getByText('신청이 취소된 상태입니다', { exact: false }).waitFor().catch(async (error) => { throw new Error(`${suffix}: ${(await page.locator('body').innerText()).slice(0, 300)} // ${error.message}`); });
        if (open) await page.getByRole('link', { name: '다시 신청하기' }).waitFor();
        else {
          assert.equal(await page.getByRole('link', { name: '다시 신청하기' }).count(), 0, `${suffix}: no re-apply link while the intake is closed`);
          await page.getByText(/신청 접수|접수 기간|마감/).first().waitFor();
        }
        await context.close();
      }
    }
    w.registrationOpen = wasOpen;
    cancelled.status = 'APPROVED';
    await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]);
  }
}

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a new private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'attendee');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  try {
    const db = f.harness.database;
    const row = (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0];
    const w = row.payload;
    assert.ok(w.participants.length >= 3);
    const [approved, pending, waitlist] = w.participants;
    for (const [person, status] of [[approved, 'APPROVED'], [pending, 'PENDING'], [waitlist, 'WAITLIST']]) {
      person.status = status; person.paymentStatus = 'FREE';
      person.answers = { published: '합성 공개 답변', hidden: '비공개 답변 표식' };
    }
    const raceParticipant = w.participants[3];
    raceParticipant.status = 'APPROVED'; raceParticipant.paymentStatus = 'FREE';
    w.publishedFields = [{ id: 'published', label: '식사 선택', type: 'text' }];
    w.notices[0].published = true;
    w.program = [{ id: 'schedule-1', title: '게시된 일정 표식', date: '2027-01-16', start: '09:00', end: '10:00', published: true }];
    w.venue = { name: '게시된 장소 표식', description: '게시된 행사장 안내 표식\n두 번째 안내 줄' };
    w.modules = [
      { id: 'published-poll', type: 'poll', title: '공개 투표', status: 'OPEN', published: true, options: ['예', '아니요'] },
      { id: 'draft-poll', type: 'poll', title: '초안 표식', status: 'DRAFT', published: false },
      { id: 'disabled-quiz', type: 'quiz', title: '꺼진 기능 표식', status: 'OPEN', published: true },
    ];
    // Y7 review M2/M3: an ended program listed first must still come after the open ones; a very long title must wrap.
    w.modules.unshift({ id: 'closed-poll', type: 'poll', title: '마감된 투표 표식', status: 'CLOSED', published: true, options: ['예', '아니요'] });
    w.modules.push({ id: 'long-title-poll', type: 'poll', title: '아주 긴 제목의 투표입니다 끝까지 읽혀야 하는 제목 확인용 프로그램 이름 표식', status: 'OPEN', published: true, options: ['예', '아니요'] });
    for (const delivery of ['aborted', 'uncancellable']) for (const kind of ['failure', 'success']) for (const step of ['one', 'two', 'three']) {
      w.modules.push({ id: `race-${delivery}-${kind}-${step}`, type: 'poll', title: `지연 ${delivery} ${kind} ${step}`, status: 'OPEN', published: true, options: ['예', '아니요'] });
    }
    await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]);
    browser = await launchBrowser();
    // Existing ticket-link entry with denied storage and no session: a real
    // submit must survive the in-place post-commit reload without a second
    // command, and the bearer must be consumed from the address bar.
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 664 } });
      await context.addInitScript(() => {
        Storage.prototype.setItem = function () { throw new DOMException('denied', 'SecurityError'); };
        Storage.prototype.getItem = function () { throw new DOMException('denied', 'SecurityError'); };
      });
      const page = await context.newPage();
      let submits = 0;
      page.on('request', request => {
        if (request.method() !== 'POST' || !request.url().endsWith('/commands')) return;
        try { if (request.postDataJSON().command === 'response.submit') submits += 1; } catch { /* unrelated request */ }
      });
      await page.goto(`${f.baseUrl}/event/${f.slug}/engage?ticket=${encodeURIComponent(approved.ticket)}`, { waitUntil: 'networkidle' });
      // 2026-12-23: /engage 목록은 이벤트마다 한 줄이다(제목은 그 화면을 열면 h1).
      await page.locator('[data-engage-row="published-poll"]').waitFor();
      assert.equal(new URL(page.url()).searchParams.has('ticket'), false);
      const poll = await openProgram(page, '공개 투표');
      await poll.getByRole('radio', { name: /^예/ }).check();
      await poll.getByRole('button', { name: '투표 제출' }).click();
      await poll.getByText('제출을 마쳤습니다.', { exact: false }).waitFor();
      assert.equal(await page.getByRole('heading', { name: '티켓이 확인되지 않습니다', exact: true }).count(), 0);
      assert.equal(submits, 1);
      const current = (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
      assert.equal(current.responses.filter(item => item.moduleId === 'published-poll' && item.participantId === approved.id).length, 1);
      await context.close();
    }
    // Refresh A may correctly abort when refresh B supersedes it. Observe
    // that settlement before triggering B, then separately force a genuinely
    // uncancellable old response to exercise the stale success/failure guards.
    for (const delivery of ['aborted', 'uncancellable']) for (const kind of ['failure', 'success']) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const title = step => `지연 ${delivery} ${kind} ${step}`;
      const moduleId = step => `race-${delivery}-${kind}-${step}`;
      let releaseOld;
      const oldGate = new Promise(resolve => { releaseOld = resolve; });
      try {
        await page.goto(`${f.baseUrl}/event/${f.slug}/engage?ticket=${encodeURIComponent(approved.ticket)}`, { waitUntil: 'networkidle' });
        await page.locator(`[data-engage-row="${moduleId('one')}"]`).waitFor();
        if (delivery === 'uncancellable') {
          // Model an adapter that ignores cancellation for exactly the next
          // ticket read. Its real HTTP response must reach the old effect.
          await page.evaluate(() => {
            const nativeFetch = window.fetch;
            let nextTicket = true;
            window.fetch = (input, init) => {
              if (nextTicket && typeof input === 'string' && new URL(input, location.href).pathname.endsWith('/ticket')) {
                nextTicket = false;
                const { signal, ...uncancellable } = init || {};
                return nativeFetch.call(window, input, uncancellable);
              }
              return nativeFetch.call(window, input, init);
            };
          });
        }
        let oldStarted, finishRoute;
        const started = new Promise(resolve => { oldStarted = resolve; });
        const routeFinished = new Promise(resolve => { finishRoute = resolve; });
        let intercepted = 0, oldRequest, oldSettlement;
        await page.route('**/api/public/events/*/ticket', async route => {
          intercepted += 1;
          if (intercepted !== 1) return route.continue();
          oldRequest = route.request();
          const response = await route.fetch();
          // A cancelled fetch emits requestfailed, not response. Both waits
          // are request-specific and armed before the superseding submit.
          oldSettlement = delivery === 'aborted'
            ? page.waitForEvent('requestfailed', { predicate: request => request === oldRequest }).then(request => ({ error: request.failure()?.errorText }))
            : page.waitForResponse(response => response.request() === oldRequest).then(async response => ({ status: response.status(), finished: await response.finished() }));
          oldSettlement.catch(() => {});
          oldStarted();
          try {
            await oldGate;
            if (kind === 'failure') await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
            else await route.fulfill({ response });
          } finally { finishRoute(); }
        });
        const form = step => page.locator('main').filter({ has: page.locator('h1#engage-screen-title').getByText(title(step), { exact: true }) }).locator(':is(section,[role=region])[aria-labelledby="engage-screen-title"]');
        await openProgram(page, title('one'));
        await form('one').getByRole('radio', { name: /^예/ }).check();
        await form('one').getByRole('button', { name: '투표 제출' }).click();
        await started;
        await openProgram(page, title('two'));
        await form('two').getByRole('radio', { name: /^예/ }).check();
        await page.evaluate(ticket => { const url = new URL(location.href); url.searchParams.set('ticket', ticket); history.replaceState(null, '', url); }, raceParticipant.ticket);
        const newResponse = page.waitForResponse(response => response.request() !== oldRequest && response.url().endsWith('/ticket') && response.status() === 200);
        await form('two').getByRole('button', { name: '투표 제출' }).click();
        await newResponse;
        assert.equal(new URL(page.url()).searchParams.has('ticket'), false);
        releaseOld();
        const oldResult = await oldSettlement;
        await routeFinished;
        if (delivery === 'aborted') assert.match(oldResult.error, /ERR_ABORTED/, 'the superseded read actually aborted');
        else {
          assert.equal(oldResult.status, kind === 'failure' ? 404 : 200, 'the uncancellable stale response actually arrived');
          assert.equal(oldResult.finished, null, 'the stale body finished, not merely its headers');
        }
        await page.waitForLoadState('networkidle');
        assert.equal(await page.evaluate(({ slug, ticket }) => sessionStorage.getItem(`eventouch.ticket.${slug}`) === ticket, { slug: f.slug, ticket: raceParticipant.ticket }), true);
        await openProgram(page, title('three'));
        await form('three').getByRole('radio', { name: /^예/ }).check();
        await form('three').getByRole('button', { name: '투표 제출' }).click();
        await form('three').getByText('제출을 마쳤습니다.', { exact: false }).waitFor();
        const current = (await db.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
        for (const step of ['one', 'two', 'three']) {
          const saved = current.responses.filter(item => item.moduleId === moduleId(step));
          assert.equal(saved.length, 1, 'each real submit commits exactly once');
          assert.equal(saved[0].participantId, step === 'three' ? raceParticipant.id : approved.id);
        }
        console.log(`[attendee-journey] ${delivery} stale ${kind} preserves the new bearer and exactly-once submissions`);
      } finally {
        releaseOld();
        await context.close();
      }
    }
    // A new event in the same browser tab must not inherit the previous
    // event's memory bearer when both storage and session are unavailable.
    // The cloned synthetic fixture deliberately accepts the same token server
    // side, so an accidental cross-event carry would make this assertion fail.
    {
      const eventRow = (await db.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload;
      const nextId = `${f.eventId}-next`;
      await f.helpers.insertEvent(db, { id: nextId, slug: nextId, orgId: f.helpers.LEGACY_ORG, payload: { ...eventRow, id: nextId, slug: nextId }, workspace: w });
      const context = await browser.newContext();
      await context.addInitScript(() => {
        Storage.prototype.setItem = function () { throw new DOMException('denied', 'SecurityError'); };
        Storage.prototype.getItem = function () { throw new DOMException('denied', 'SecurityError'); };
      });
      const page = await context.newPage();
      await page.goto(`${f.baseUrl}/event/${f.slug}/engage?ticket=${encodeURIComponent(approved.ticket)}`, { waitUntil: 'networkidle' });
      // Reopened 2026-11-20: the poll this participant already answered sits in the folded "완료한 참여" list, so it is in the page but not visible.
      await page.locator('[data-engage-row="published-poll"]').waitFor({ state: 'attached' });
      await page.goto(`${f.baseUrl}/event/${nextId}/engage`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '티켓이 확인되지 않습니다', exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.has('ticket'), false);
      await context.close();
    }
    // Separate valid A/B credentials: delay A's real read across navigation
    // and assert B's ticket request and displayed identity belong only to B.
    // page.goto may remount: the React-key test separately checks that the
    // actual page functions enforce a remount even if routing reuses a page.
    {
      const eventRow = (await db.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload;
      const nextId = `${f.eventId}-other`;
      const bTicket = crypto.randomBytes(32).toString('base64url');
      const otherWorkspace = JSON.parse(JSON.stringify(w));
      otherWorkspace.participants[0].ticket = bTicket;
      otherWorkspace.participants[0].name = '두번째 합성 참가자';
      otherWorkspace.participants[0].answers = { published: '두번째 행사 답변' };
      await f.helpers.insertEvent(db, { id: nextId, slug: nextId, orgId: f.helpers.LEGACY_ORG, payload: { ...eventRow, id: nextId, slug: nextId, name: '두번째 합성 행사' }, workspace: otherWorkspace });
      for (const [suffix, heading] of [['home?view=application', '신청 정보'], ['ticket', '모바일 티켓'], ['engage', null]]) {
        const context = await browser.newContext();
        await context.addInitScript(({ slugA, ticketA, slugB, ticketB }) => {
          sessionStorage.setItem(`eventouch.ticket.${slugA}`, ticketA);
          sessionStorage.setItem(`eventouch.ticket.${slugB}`, ticketB);
        }, { slugA: f.slug, ticketA: approved.ticket, slugB: nextId, ticketB: bTicket });
        const page = await context.newPage();
        let releaseA;
        const gate = new Promise(resolve => { releaseA = resolve; });
        let startA;
        const pendingA = new Promise(resolve => { startA = resolve; });
        let correctB = false;
        let wrongB = false;
        await page.route('**/api/public/events/*/ticket', async route => {
          const request = route.request();
          if (request.url().includes(`/events/${nextId}/ticket`)) {
            const auth = request.headers().authorization || '';
            correctB ||= auth === `Bearer ${bTicket}`;
            wrongB ||= auth === `Bearer ${approved.ticket}`;
            return route.continue();
          }
          const response = await route.fetch();
          startA();
          await gate;
          try { await route.fulfill({ response }); } catch { /* navigation can abort A */ }
        });
        await page.goto(`${f.baseUrl}/event/${f.slug}/${suffix}`, { waitUntil: 'domcontentloaded' });
        await pendingA;
        await page.goto(`${f.baseUrl}/event/${nextId}/${suffix}`, { waitUntil: 'domcontentloaded' });
        await (suffix === 'engage' ? page.locator('[data-engage-row="published-poll"]') : page.getByRole('heading', { name: heading })).first().waitFor({ state: 'attached' });
        releaseA();
        await page.waitForLoadState('networkidle');
        assert.equal(correctB, true);
        assert.equal(wrongB, false);
        assert.equal(await page.getByText(approved.name, { exact: true }).count(), 0);
        if (suffix !== 'engage') await page.getByText('두번째 합성 참가자', { exact: true }).first().waitFor();
        assert.equal(await page.evaluate(({ slugA, ticketA, slugB, ticketB }) => sessionStorage.getItem(`eventouch.ticket.${slugA}`) === ticketA && sessionStorage.getItem(`eventouch.ticket.${slugB}`) === ticketB, { slugA: f.slug, ticketA: approved.ticket, slugB: nextId, ticketB: bTicket }), true);
        await context.close();
      }
    }
    for (const width of [320, 390]) {
      const page = await browser.newPage({ viewport: { width, height: width === 320 ? 568 : 664 } });
      const home = `${f.baseUrl}/event/${f.slug}/home`;
      await page.goto(home, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '모바일 티켓' }).waitFor();
      assert.equal(await page.locator('[aria-label*="입장 및 퇴장용 QR"]').count(), 0);
      const box = await page.getByRole('button', { name: '모바일 티켓' }).boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= page.viewportSize().height && box.height >= 44);
      await page.screenshot({ path: path.join(out, `home-${width}.png`), fullPage: false });
      await page.getByRole('button', { name: '모바일 티켓' }).click();
      await page.getByRole('heading', { name: '티켓이 확인되지 않습니다', exact: true }).waitFor();
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
      await page.getByRole('button', { name: '모바일 티켓' }).focus();
      await page.keyboard.press('Enter');
      await page.getByRole('heading', { name: '티켓이 확인되지 않습니다', exact: true }).waitFor();
      await page.goBack();
      await page.getByRole('link', { name: /행사 안내/ }).click();
      await page.locator('main.public-event-page h1').waitFor();
      await page.goBack();
      await assertHubLockedThenOpenEngage(page, f);
      await page.getByRole('heading', { name: '티켓이 확인되지 않습니다', exact: true }).waitFor();
      // L5: the same arrow as every detail screen is the way back, and no second link repeats it.
      assert.equal(await page.getByRole('link', { name: /참가자 홈으로/ }).count(), 1);
      await page.getByRole('link', { name: '참가자 홈으로 돌아가기' }).click();
      await page.getByRole('button', { name: '모바일 티켓' }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.close();
    }
    for (const [person, state] of [[approved, '참가 확정'], [pending, '승인 대기'], [waitlist, '대기 명단']]) {
      assert.ok(person.ticket);
      const context = await browser.newContext({ viewport: { width: 390, height: 664 } });
      await context.addInitScript(({ slug, ticket }) => sessionStorage.setItem(`eventouch.ticket.${slug}`, ticket), { slug: f.slug, ticket: person.ticket });
      const page = await context.newPage();
      await page.goto(`${f.baseUrl}/event/${f.slug}/home?view=application`, { waitUntil: 'networkidle' });
      // 2026-12-08 (Y7): ?view=application is the same mobile ticket with its folded 내 신청 정보 opened.
      await page.locator('details[open] > summary', { hasText: '내 신청 정보' }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'home-screen-title', 'the opened screen is read from its title');
      await page.getByText(state, { exact: true }).waitFor();
      await page.getByText('합성 공개 답변', { exact: true }).waitFor();
      assert.equal(await page.getByText('비공개 답변 표식').count(), 0);
      assert.equal(await page.getByText(w.participants.find(item => item.id !== person.id).name, { exact: true }).count(), 0);
      assert.equal(await page.locator('[aria-label*="입장 및 퇴장용 QR"]').count(), state === '참가 확정' ? 1 : 0);
      assert.equal(await page.evaluate((token) => document.body.innerText.includes(token) || location.href.includes(token), person.ticket), false);
      if (state === '참가 확정') {
        await page.screenshot({ path: path.join(out, 'application-390.png'), fullPage: true, mask: [page.locator('dd')] });
        await page.setViewportSize({ width: 320, height: 568 });
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: path.join(out, 'application-320.png'), mask: [page.locator('dd')] });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      }
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
      await page.getByRole('button', { name: '모바일 티켓' }).click();
      if (state === '참가 확정') await page.locator('[aria-label*="입장 및 퇴장용 QR"]').waitFor();
      else assert.equal(await page.locator('[aria-label*="입장 및 퇴장용 QR"]').count(), 0);
      if (state === '참가 확정') {
        // L1/M2 (2026-12-16 AG6): 티켓 화면에는 더 이상 「참여하기」 버튼이 없다. 허브는 홈의 추가 메뉴 마지막 줄
        // 허브는 딥링크(?view=play)로 열고(2026-12-17: 홈에 그 줄은 없다), 그 허브의 뒤로가기는 연 자리인 홈으로 돌아간다. 열린 프로그램이 마감된 것보다 먼저 온다.
        await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
        await openPlayHub(page);
        await page.getByRole('link', { name: /공개 투표/ }).waitFor();
        const rows = await page.locator('ul[aria-label="참여할 수 있는 것"] li').allInnerTexts();
        const openAt = rows.findIndex((row) => row.includes('공개 투표'));
        const endedAt = rows.findIndex((row) => row.includes('마감된 투표 표식'));
        assert.ok(openAt >= 0 && endedAt > openAt, `open programs first: ${JSON.stringify(rows)}`);
        assert.match(rows[endedAt], /종료/);
        // The hub was opened from the home, so its arrow names the home (not the mobile ticket) and lands there.
        assert.equal(await page.getByRole('button', { name: '모바일 티켓으로 돌아가기', exact: true }).count(), 0);
        await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
        await page.getByRole('button', { name: '모바일 티켓' }).waitFor();
        await openEngageFromHub(page);
        // M4/L6: the picked program is one folded-open card under the header title; focus is on the visible title and the
        // page did not scroll to a hidden one.
        await page.getByRole('heading', { level: 1, name: '공개 투표' }).waitFor();
        await page.waitForFunction(() => document.activeElement?.id === 'engage-screen-title');
        const picked = await page.evaluate(() => ({
          focused: document.activeElement?.id,
          scrollY: window.scrollY,
          foldouts: document.querySelectorAll('[class*="focusedList"] details, [class*="focusedList"] summary').length,
          h1s: [...document.querySelectorAll('h1')].map((node) => node.textContent),
        }));
        assert.equal(picked.focused, 'engage-screen-title');
        assert.equal(picked.scrollY, 0);
        assert.equal(picked.foldouts, 0);
        assert.deepEqual(picked.h1s, ['공개 투표']);
        // Reopened 2026-11-20: a poll this participant answered sits in the folded "완료한 참여" list (in the page, not visible).
        await page.getByRole('heading', { name: '공개 투표', includeHidden: true }).waitFor({ state: 'attached' });
        assert.equal(await page.getByText('초안 표식').count(), 0);
        assert.equal(await page.getByText('꺼진 기능 표식').count(), 0);
        await page.screenshot({ path: path.join(out, 'engage-320.png'), fullPage: true });
        // 2026-12-23: 한 이벤트 화면의 뒤로 가기는 목록으로, 목록의 뒤로 가기가 참여하기로 간다.
        await page.getByRole('link', { name: '라이브 이벤트 목록으로 돌아가기', exact: true }).click();
        await page.getByRole('link', { name: '참여하기로 돌아가기', exact: true }).click();
        await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
        await page.getByRole('button', { name: '모바일 티켓' }).waitFor();
      }
      await context.close();
    }
    // Storage refusal: the consumed legacy link remains in component memory
    // while switching home details; it is not copied into another URL/store.
    {
      const context = await browser.newContext();
      await context.addInitScript(() => {
        Storage.prototype.setItem = function () { throw new DOMException('denied', 'SecurityError'); };
        Storage.prototype.getItem = function () { throw new DOMException('denied', 'SecurityError'); };
      });
      const page = await context.newPage();
      await page.goto(`${f.baseUrl}/event/${f.slug}/home?ticket=${encodeURIComponent(approved.ticket)}`, { waitUntil: 'networkidle' });
      assert.equal(new URL(page.url()).searchParams.has('ticket'), false);
      await page.getByRole('button', { name: '모바일 티켓' }).click();
      await page.locator('summary', { hasText: '내 신청 정보' }).waitFor();
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
      await page.getByRole('button', { name: '모바일 티켓' }).click();
      await page.locator('[aria-label*="입장 및 퇴장용 QR"]').waitFor();
      await context.close();
    }
    // Synthetic pre-verified session: when tab storage is unavailable the
    // attendee explicitly selects the browser session before it is used on
    // other screens. This is not a test of SMS delivery.
    {
      const session = crypto.randomBytes(32).toString('base64url');
      const digest = crypto.createHash('sha256').update(session).digest('hex');
      const grants = [{ eventId: f.eventId, participantId: approved.id, phone: approved.phone, grantedAt: new Date().toISOString() }];
      await db.query('INSERT INTO attendee_sessions (token_hash, grants, expires_at) VALUES ($1,$2::jsonb,$3)', [digest, JSON.stringify(grants), new Date(Date.now() + 86400000).toISOString()]);
      const context = await browser.newContext();
      await context.addCookies([{ name: 'etko_attendee', value: session, url: f.baseUrl, httpOnly: true, sameSite: 'Lax' }]);
      await context.addInitScript(() => {
        Storage.prototype.setItem = function () { throw new DOMException('denied', 'SecurityError'); };
        Storage.prototype.getItem = function () { throw new DOMException('denied', 'SecurityError'); };
      });
      const page = await context.newPage();
      await page.goto(`${f.baseUrl}/event/${f.slug}/ticket`, { waitUntil: 'networkidle' });
      await page.getByRole('link', { name: '이 브라우저에서 인증된 티켓 확인' }).click();
      await page.locator('[aria-label*="입장 및 퇴장용 QR"]').waitFor();
      await page.getByRole('link', { name: '참가자 홈으로 돌아가기' }).click();
      await page.getByRole('button', { name: '모바일 티켓' }).click();
      await page.locator('summary', { hasText: '내 신청 정보' }).click();
      await page.getByText('합성 공개 답변', { exact: true }).waitFor();
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
      await openEngageFromHub(page);
      await page.getByRole('heading', { name: '공개 투표', includeHidden: true }).waitFor({ state: 'attached' });
      // Full reload cannot safely bind the shared cookie to the chosen
      // participant when storage is unavailable; ask again instead.
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '티켓이 확인되지 않습니다', exact: true }).waitFor();
      await context.close();
    }
    // Draft visibility must not override the published settings. The
    // schedule/program section toggles govern public event information; they
    // do not publish or unpublish the separately controlled engage modules.
    {
      w.pageExperience = w.pageExperience || {};
      w.pageExperience.published = { ...(w.pageExperience.published || {}), showAnnouncements: false, showSchedule: false, showVenue: false, showPrograms: false };
      w.pageExperience.draft = { ...(w.pageExperience.draft || {}), showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: true };
      w.pageExperience.published.homeStyle = { heroTitle: '게시된 제목' };
      w.pageExperience.draft.homeStyle = { heroTitle: '초안 제목' };
      await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]);
      const page = await browser.newPage();
      await page.goto(`${f.baseUrl}/event/${f.slug}/home?view=notice`, { waitUntil: 'networkidle' });
      await page.getByText('현재 이 행사에서 제공하지 않습니다.', { exact: false }).waitFor();
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
      await page.getByRole('heading', { name: '게시된 제목' }).waitFor();
      assert.equal(await page.getByText('초안 제목').count(), 0);
      await openPlayHub(page);
      // Without a ticket the published program is listed, locked (the real screen needs a ticket).
      await page.getByText('공개 투표', { exact: true }).first().waitFor();
      assert.equal(await page.getByRole('link', { name: /공개 투표/ }).count(), 0);
      await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
      // The home's own tile: the bottom menu of the screen just left (its 「행사 안내」 too) goes away a moment later.
      await page.getByRole('navigation', { name: '참가 메뉴' }).getByRole('link', { name: /^행사 안내/ }).click();
      assert.equal(await page.getByText('감사 안내', { exact: true }).count(), 0);
      assert.equal(await page.getByText('게시된 일정 표식', { exact: true }).count(), 0);
      assert.equal(await page.getByText('게시된 장소 표식', { exact: true }).count(), 0);
      assert.equal(await page.getByText('게시된 행사장 안내 표식', { exact: false }).count(), 0);
      await page.close();
      w.pageExperience.published.showAnnouncements = true;
      w.pageExperience.published.showSchedule = true;
      w.pageExperience.published.showVenue = true;
      w.pageExperience.published.showPrograms = true;
      w.pageExperience.draft.showAnnouncements = false;
      await db.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(w)]);
      const publishedPage = await browser.newPage();
      await publishedPage.goto(`${f.baseUrl}/event/${f.slug}/home?view=notice`, { waitUntil: 'networkidle' });
      await publishedPage.getByText('감사 안내', { exact: true }).waitFor();
      await publishedPage.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
      await publishedPage.getByRole('navigation', { name: '참가 메뉴' }).getByRole('link', { name: /^행사 안내/ }).click();
      await publishedPage.getByText('게시된 일정 표식', { exact: true }).waitFor();
      await publishedPage.getByText('게시된 장소 표식', { exact: true }).first().waitFor();
      // 행사장 안내는 접힌 「오시는 곳」(#public-venue) 안에 있다. 접혀 있으면 펼쳐서 본다.
      const venueFold = publishedPage.locator('#public-venue');
      if (await venueFold.count() && !await venueFold.evaluate((element) => element.open)) await venueFold.locator(':scope > summary').click();
      const venueDescription = publishedPage.getByText('게시된 행사장 안내 표식', { exact: false });
      await venueDescription.waitFor();
      assert.equal(await venueDescription.evaluate((el) => getComputedStyle(el).whiteSpace), 'pre-wrap');
      assert.match(await venueDescription.textContent(), /표식\n두 번째 안내 줄/);
      await publishedPage.close();
    }
    {
      const context = await browser.newContext();
      await context.addInitScript(({ slug }) => sessionStorage.setItem(`eventouch.ticket.${slug}`, 'invalid-ticket'), { slug: f.slug });
      const page = await context.newPage();
      await page.goto(`${f.baseUrl}/event/${f.slug}/home?view=application`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '티켓을 확인할 수 없습니다' }).waitFor();
      assert.equal(await page.locator('[aria-label*="입장 및 퇴장용 QR"]').count(), 0);
      assert.equal(await page.getByText('합성 공개 답변').count(), 0);
      await context.close();
    }
    {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.route('**/api/public/events/*/ticket', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
      await page.goto(`${f.baseUrl}/event/${f.slug}/home`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '행사를 불러올 수 없습니다' }).waitFor();
      await page.getByRole('button', { name: '다시 시도' }).waitFor();
      await page.unrouteAll();
      await page.getByRole('button', { name: '다시 시도' }).click();
      await page.getByRole('button', { name: '모바일 티켓' }).waitFor();
      await context.close();
    }
    const page = await browser.newPage({ viewport: { width: 320, height: 568 } });
    await page.goto(`${f.baseUrl}/event/${f.slug}/home?view=stamp`, { waitUntil: 'networkidle' });
    await page.getByText('현재 이 행사에서 제공하지 않습니다.', { exact: false }).waitFor();
    await page.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
    await assertHubLockedThenOpenEngage(page, f, '?from=play');
    await page.getByRole('heading', { name: '티켓이 확인되지 않습니다', exact: true }).waitFor();
    // W75 (L5): a screen reached from the hub goes back to the hub.
    const hubBack = page.getByRole('link', { name: '참여하기로 돌아가기', exact: true });
    assert.match(await hubBack.getAttribute('href'), /\/home\?view=play$/);
    assert.equal(await page.getByRole('link', { name: /참가자 홈으로/ }).count(), 0);
    await page.close();
    await checkReviewFixes(browser, f, db, w, approved, [approved, pending, waitlist, raceParticipant], out);
    await checkTicketRecovery(browser, f, pending, out);
    console.log('[attendee-journey] synthetic journey checks passed');
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
}
if (require.main === module) {
  main().catch((error) => {
    const location = String(error?.stack || '').split('\n').find(line => /web-attendee-journey-audit\.cjs:\d+:\d+/.test(line));
    console.error('[attendee-journey] failed:', safeErrorSummary(error), location?.trim() || ''); process.exitCode = 1;
  });
}
module.exports = { safeErrorSummary };
