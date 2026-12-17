'use strict';

// 참가자 홈 추가 메뉴 정정 (2026-12-17, 기획안 p107 ⑤~⑭, docs/design-decisions.md AI1~AI4):
// 기능을 켜면 게시된 프로그램이 없어도 줄이 바로 생기고(꺼지면 바로 사라지고), 줄을 열면 종류별 「준비 중」을 말하며,
// 룰렛 이벤트는 럭키드로우 바로 아래 자기 줄이고, 「참여 프로그램 모두 보기」 줄은 없다. 운영자 쪽은 실제 명령(event.features,
// module.save/status)과 콘솔 「운영 기능」 화면으로만 바꾸고, 참가자 쪽은 별도 브라우저 문맥에서 티켓으로 연다. 상태를 직접 쓰지 않는다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { openSettingsFeatures } = require('./ui-journey-helpers.cjs');

let phase = 'setup';
// The extra menus in p107 order (roulette right after the lucky draw), the feature that turns each on, and what its screen says while nothing is open.
const ROWS = [
  { label: '럭키드로우', feature: 'draw' },
  { label: '룰렛 이벤트', feature: 'draw' },
  { label: '투표/설문', feature: 'poll', type: 'poll', none: '아직 열린 투표·설문이 없어요.' },
  { label: '퀴즈(주관식)', feature: 'quiz', type: 'quiz', none: '아직 열린 퀴즈가 없어요.' },
  { label: 'Q&A', feature: 'qa', type: 'qa', none: '아직 열린 Q&A가 없어요.' },
  { label: '만족도 평가', feature: 'survey', type: 'survey', none: '아직 열린 만족도 평가가 없어요.' },
  { label: '스탬프 투어', feature: 'stamp' },
  { label: '포토 이벤트', feature: 'photo', type: 'photo', none: '아직 열린 포토 이벤트가 없어요.' },
  { label: '행사장 정보', feature: 'venue' },
  { label: '행사 게시판', feature: 'board', type: 'board', none: '아직 열린 행사 게시판이 없어요.' },
];
const ALL = ['draw', 'poll', 'quiz', 'qa', 'survey', 'stamp', 'photo', 'board', 'venue'];
const labelsFor = features => ROWS.filter(row => features.includes(row.feature)).map(row => row.label);

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a new private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'home-enable-menus');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser;
  const errors = [];
  const pages = [];
  try {
    const endpoint = `/api/events/${fixture.eventId}`;
    const request = (url, options = {}) => fixture.helpers.requestJson(fixture.harness.baseUrl, url, { cookie: fixture.manager.cookie, ...options });
    const command = async (name, payload) => {
      const response = await request(`${endpoint}/commands`, { method: 'POST', body: { commandId: crypto.randomUUID(), command: name, payload } });
      assert.ok(response.status === 200 || response.status === 201, `${name}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    const features = async () => (await request(`${endpoint}/bootstrap`)).json.state.events.find(event => event.id === fixture.eventId).features;
    const setFeatures = async list => command('event.features', { features: list, expectedFeatures: await features() });
    const readWorkspace = async () => (await fixture.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;

    phase = 'nothing is on and nothing is published';
    await setFeatures([]);
    const workspace = await readWorkspace();
    assert.equal((workspace.modules ?? []).filter(module => module.published !== false && module.status && module.status !== 'DRAFT').length, 0, 'no published program in this event');
    assert.equal((workspace.teams ?? []).length, 0, 'no team to rank');
    const person = workspace.participants[0];
    assert.ok(person && person.ticket, 'the seeded participant holds a ticket');
    const home = `${fixture.baseUrl}/event/${fixture.slug}/home?ticket=${encodeURIComponent(person.ticket)}`;

    browser = await launchBrowser();
    const newPage = async size => {
      const context = await browser.newContext({ viewport: size, locale: 'ko-KR' });
      const page = await context.newPage(); pages.push(page);
      page.on('pageerror', error => errors.push(error.message));
      return { context, page };
    };
    const tiles = page => page.getByRole('navigation', { name: '참가 메뉴' });
    const extras = page => page.locator('[data-home-extras]');
    const rowsOf = async page => (await page.locator('[data-home-extras] a, [data-home-extras] button').evaluateAll(nodes => nodes.map(node => ({
      text: node.textContent.replace(/\s+/g, ' ').trim(), tag: node.tagName, href: node.getAttribute('href'), top: Math.round(node.getBoundingClientRect().top), height: Math.round(node.getBoundingClientRect().height), locked: node.hasAttribute('disabled'),
    })))).map(row => ({ ...row, label: ROWS.map(item => item.label).find(label => row.text.startsWith(label)) ?? row.text }));
    const labelsOf = async page => (await rowsOf(page)).map(row => row.label);
    const noOverflow = async (page, label) => assert.deepEqual(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1
      ? [...document.querySelectorAll('body *')].filter(node => node.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map(node => `${node.tagName}.${String(node.className).slice(0, 40)} ${Math.round(node.getBoundingClientRect().right)}`)
      : []), [], `${label}: no horizontal overflow`);
    const load = async (page, url, label) => { await page.goto(url, { waitUntil: 'networkidle' }); await tiles(page).waitFor(); await noOverflow(page, label); };
    const reload = async (page, label) => { await page.reload({ waitUntil: 'networkidle' }); await tiles(page).waitFor(); await noOverflow(page, label); };

    const { context: phoneContext, page: phone } = await newPage({ width: 390, height: 844 });
    await load(phone, home, 'home with nothing on');
    assert.equal(await extras(phone).count(), 0, 'no feature on: no extra menu card');
    assert.equal(await tiles(phone).locator('[data-home-tile]').count(), 4, 'the four basic tiles stay');
    await phone.screenshot({ path: path.join(out, 'home-none-390.png'), fullPage: true });

    phase = 'each feature turned on adds its row at once, with nothing published';
    const on = [];
    for (const feature of ALL) {
      on.push(feature);
      await setFeatures(on);
      await reload(phone, `${feature} on`);
      assert.deepEqual(await labelsOf(phone), labelsFor(on), `switching ${feature} on adds exactly its row(s), in the plan's order, with no published program`);
    }
    const all = await rowsOf(phone);
    assert.deepEqual(all.map(row => row.label), ROWS.map(row => row.label), 'all ten rows (p107 ⑤~⑭ with the roulette)');
    assert.equal(all.some(row => row.text.startsWith('참여 프로그램 모두 보기')), false, 'no hub row');
    assert.equal(await phone.getByText('참여 프로그램 모두 보기').count(), 0, 'the words are nowhere on the home');
    const lucky = all.find(row => row.label === '럭키드로우'), roulette = all.find(row => row.label === '룰렛 이벤트');
    assert.ok(Math.abs(roulette.top - (lucky.top + lucky.height)) <= 2, `the roulette row sits directly below the lucky draw (${lucky.top}+${lucky.height} vs ${roulette.top})`);
    assert.equal(roulette.tag, 'BUTTON');
    for (const row of ROWS.filter(item => item.type)) assert.match(all.find(item => item.label === row.label).text, /준비 중/, `${row.label} says 준비 중 while nothing is open`);
    // The fixed-copy rows say 준비 중 / 종료 from the same state the screens read (2026-12-17).
    {
      const ws = await readWorkspace();
      const config = ws.rouletteConfig;
      const rouletteWaiting = !config || config.status === 'DRAFT' || (config.status === 'CLOSED' && !(config.prizes ?? []).length);
      const rouletteText = all.find(item => item.label === '룰렛 이벤트').text;
      if (rouletteWaiting) assert.match(rouletteText, /준비 중/, 'the roulette row says 준비 중 with no config, a draft or no prize');
      else if (config.status === 'CLOSED') assert.match(rouletteText, /종료/, 'a closed roulette that ran says 종료');
      else assert.doesNotMatch(rouletteText, /준비 중|종료/, 'an open roulette keeps its usual line');
      const stampText = all.find(item => item.label === '스탬프 투어').text;
      if (!(ws.booths ?? []).length) assert.match(stampText, /준비 중/, 'the stamp row says 준비 중 with no booth');
      else assert.doesNotMatch(stampText, /준비 중/, 'a stamp tour with booths keeps its usual line');
      const placeEntered = Object.values(ws.venue ?? {}).some(value => typeof value === 'string' && value.trim());
      const venueText = all.find(item => item.label === '행사장 정보').text;
      if (!placeEntered) assert.match(venueText, /준비 중/, 'the venue row says 준비 중 with no place entered');
      else assert.doesNotMatch(venueText, /준비 중/, 'an entered place keeps its usual line');
    }
    assert.equal(all.filter(row => row.locked).length, 0, 'a ticket holder has no locked row');
    assert.deepEqual(await extras(phone).locator('a, button').evaluateAll(nodes => nodes.filter(node => node.getBoundingClientRect().height < 44).map(node => node.textContent)), [], 'every row is at least 44px');
    await phone.screenshot({ path: path.join(out, 'home-all-390.png'), fullPage: true });

    phase = 'each feature turned off removes its row at once';
    for (const feature of [...ALL].reverse()) {
      on.splice(on.indexOf(feature), 1);
      await setFeatures(on);
      await reload(phone, `${feature} off`);
      assert.deepEqual(await labelsOf(phone), labelsFor(on), `switching ${feature} off removes exactly its row(s)`);
    }
    assert.equal(await extras(phone).count(), 0);

    phase = 'the console 운영 기능 screen turns a row on and off';
    const managerContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
    await managerContext.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const operator = await managerContext.newPage(); pages.push(operator);
    operator.on('pageerror', error => errors.push(error.message));
    const toggle = async feature => {
      await operator.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/settings`, { waitUntil: 'networkidle' });
      await openSettingsFeatures(operator);
      await operator.locator(`label[for="feature-${feature}"]`).click();
      const [saved] = await Promise.all([
        operator.waitForResponse(response => response.url().endsWith('/commands') && response.request().postDataJSON()?.command === 'event.features'),
        operator.getByRole('button', { name: '운영 기능 저장' }).click(),
      ]);
      assert.equal(saved.status(), 200);
    };
    await toggle('quiz');
    assert.equal((await features()).includes('quiz'), true, 'the console toggle is the stored switch');
    await reload(phone, 'console quiz on');
    assert.deepEqual(await labelsOf(phone), ['퀴즈(주관식)'], 'turning 퀴즈 on in the console shows the row with nothing published');
    await toggle('quiz');
    await reload(phone, 'console quiz off');
    assert.equal(await extras(phone).count(), 0, 'turning it off removes the row');
    await operator.screenshot({ path: path.join(out, 'console-features-1280.png'), fullPage: true });

    phase = 'every row opens a screen that says 준비 중';
    await setFeatures(ALL);
    const venueEmpty = !Object.values(workspace.venue ?? {}).some(value => typeof value === 'string' && value.trim());
    const boothCount = (await readWorkspace()).booths?.length ?? 0;
    for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
      const { context, page } = await newPage(size);
      const at = label => `${label}@${size.width}`;
      const openRow = async label => { await extras(page).locator('a, button').filter({ hasText: new RegExp(`^${label.replace(/[()]/g, '\\$&')}`) }).first().click(); };
      for (const row of ROWS) {
        await load(page, home, at(`home before ${row.label}`));
        await openRow(row.label);
        if (row.type) {
          await page.waitForURL(url => url.pathname === `/event/${fixture.slug}/engage` && url.searchParams.get('type') === row.type);
          await page.getByRole('heading', { name: row.label, exact: true, level: 1 }).waitFor();
          await page.getByText(`${row.label} 준비 중`, { exact: true }).waitFor();
          await page.getByText(row.none, { exact: false }).waitFor();
          await page.getByText('운영자가 열면 여기서 참여할 수 있어요.', { exact: false }).waitFor();
          assert.equal(await page.locator('button[aria-pressed]').count(), 0, at(`${row.label}: no other kind's tabs while this one is empty`));
        } else if (row.label === '룰렛 이벤트') {
          await page.waitForURL(url => url.searchParams.get('view') === 'roulette');
          await page.getByRole('heading', { name: '룰렛 이벤트', exact: true, level: 1 }).waitFor();
          await page.getByText(/준비 중/).first().waitFor();
        } else if (row.label === '럭키드로우') {
          await page.waitForURL(url => url.searchParams.get('view') === 'lucky');
          await page.getByRole('heading', { name: '럭키드로우', exact: true, level: 1 }).waitFor();
        } else if (row.label === '스탬프 투어') {
          await page.waitForURL(url => url.searchParams.get('view') === 'stamp');
          await page.getByRole('heading', { name: '스탬프 투어', exact: true, level: 1 }).waitFor();
          if (!boothCount) await page.getByText('스탬프 투어는 준비 중이에요').waitFor();
        } else if (row.label === '행사장 정보') {
          await page.waitForURL(url => url.pathname === `/event/${fixture.slug}` && url.hash === '#public-venue');
          if (venueEmpty) {
            await page.getByText('행사장 정보 준비 중').waitFor();
            assert.match(page.url(), /[?&]from=home/, 'the row opens the guide page with ?from=home');
            await page.screenshot({ path: path.join(out, `guide-from-home-${size.width}.png`), fullPage: true });
            // A visitor who did not come from the row (a QR code) sees nothing about the empty place.
            await page.goto(`${new URL(page.url()).origin}/event/${fixture.slug}`, { waitUntil: 'networkidle' });
            await page.getByText('행사 소개').first().waitFor();
            assert.equal(await page.getByText('행사장 정보 준비 중').count(), 0, 'no empty-place line for a visitor who did not come from the home row');
            await page.screenshot({ path: path.join(out, `guide-plain-${size.width}.png`), fullPage: true });
          }
          else await page.locator('#public-venue').waitFor();
        }
        await noOverflow(page, at(`${row.label} screen`));
        if (['퀴즈(주관식)', '룰렛 이벤트', '행사장 정보'].includes(row.label)) await page.screenshot({ path: path.join(out, `open-${row.label.replace(/[^\w가-힣]/g, '')}-${size.width}.png`), fullPage: true });
      }
      await load(page, home, at('home end'));
      await page.screenshot({ path: path.join(out, `home-all-${size.width}.png`), fullPage: true });
      await context.close();
    }

    phase = 'publishing makes the screen real, and several photo events are one row each';
    for (const [id, body] of [['enable-quiz', { type: 'quiz', title: '현장 퀴즈', answer: '정답' }], ['enable-photo-a', { type: 'photo', title: '포토월' }], ['enable-photo-b', { type: 'photo', title: '셀카존' }]]) {
      await command('module.save', { id, ...body });
      await command('module.status', { id, status: 'OPEN' });
    }
    await reload(phone, 'published');
    const published = await rowsOf(phone);
    assert.deepEqual(published.map(row => row.label), ['럭키드로우', '룰렛 이벤트', '투표/설문', '퀴즈(주관식)', 'Q&A', '만족도 평가', '스탬프 투어', published[7].label, published[8].label, '행사장 정보', '행사 게시판'], 'two photo events replace the one kind row');
    assert.ok(published[7].text.startsWith('포토월') && published[8].text.startsWith('셀카존'), 'one row per photo event, by its own title');
    assert.ok(published[7].href.includes('/engage?program=') && published[8].href.includes('/engage?program='), 'each opens its own program');
    assert.equal(/준비 중/.test(published.find(row => row.label === '퀴즈(주관식)').text), false, 'a published quiz no longer says 준비 중');
    await phone.screenshot({ path: path.join(out, 'home-published-390.png'), fullPage: true });
    await extras(phone).locator('a', { hasText: /^퀴즈\(주관식\)/ }).click();
    await phone.waitForURL(url => url.searchParams.get('type') === 'quiz');
    await phone.getByRole('heading', { name: '퀴즈(주관식)', exact: true, level: 1 }).waitFor();
    assert.equal(await phone.getByText('퀴즈(주관식) 준비 중').count(), 0, 'with a published quiz the real screen opens');
    await phone.getByText('현장 퀴즈').first().waitFor();
    await phone.screenshot({ path: path.join(out, 'quiz-open-390.png'), fullPage: true });
    await phoneContext.close();

    assert.deepEqual(errors, [], 'no page error');
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', operatorCommands: true, consoleFeatureToggle: true, rows: ROWS.map(row => row.label), viewports: [390, 1280], syntheticDataOnly: true, screenshots: out }, null, 2), { mode: 0o600 });
    console.log('Home enable menus: each feature adds and removes its row at once, 준비 중 screens, roulette under the lucky draw, no hub row, photo events per row passed');
  } catch (error) {
    for (let index = 0; index < pages.length; index += 1) await pages[index].screenshot({ path: path.join(out, `failure-${index}.png`), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch(error => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });
