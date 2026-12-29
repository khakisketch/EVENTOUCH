'use strict';
// 「문자·알림톡」의 모양: 목록·메시지 창·보내기의 모든 질문·템플릿 설정을 네 너비에서 본다. 옆으로 넘치지 않고, 마지막 버튼이 늘 화면 안에 있고,
// 휴대폰에서 누를 것은 손가락 크기이며, 한글이 낱말 가운데에서 끊기지 않고, 접근성 점검(moderate 이상)에 걸리는 것이 없다.
// 처음 여는 행사, 불러오지 못한 화면, 찾는 것이 없을 때, 아주 긴 이름도 본다. 만드는 것은 연습 기록뿐이다.
for (const key of ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_SENDER', 'SOLAPI_KAKAO_PFID']) delete process.env[key];
process.env.EVENTOUCH_SMS_MOCK = '1';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { prepareCaptureDir, defaultCaptureDir, runStamp, ensureRunTmpDir } = require('./capture-dir.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, closeCampaignDetail, openCampaignDetail, openSend, openTemplatesPage, pickAnswer, pressStep, settleAnimations, walkSend } = require('./ui-journey-helpers.cjs');
const axe = require('axe-core').source;
const OUT = path.join(process.env.EVENTOUCH_CAPTURE_ROOT || defaultCaptureDir(`message-workbench-${runStamp()}`), 'message-workbench');
const WIDTHS = [1440, 1280, 390, 320];

/** 지금 화면(창이 떠 있으면 그 창)의 넘침, 끊긴 한글, 작은 버튼, 가려진 마지막 버튼. */
const measure = () => {
  const top = [...document.querySelectorAll('[aria-modal="true"]')].at(-1), root = top ?? document.querySelector('main');
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const box = (el) => el.getBoundingClientRect(), least = innerWidth > 768 ? 24 : 43.5;
  const broken = [], range = document.createRange(), walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!shown(node.parentElement) || node.parentElement.closest('textarea, .sr-only, [data-long]')) continue;
    let last = null;
    for (let at = 0; at < node.data.length; at += 1) {
      range.setStart(node, at); range.setEnd(node, at + 1);
      const rect = range.getClientRects()[0];
      if (!rect || !rect.width) { last = null; continue; }
      // 한 낱말이 줄보다 길면 끊을 수밖에 없다: 스무 글자가 넘는 낱말은 보지 않는다.
      if (last && rect.top > last.top + rect.height / 2 && /[가-힣]/.test(node.data[at]) && /[가-힣]/.test(node.data[at - 1])) {
        const word = (/[^\s]*$/.exec(node.data.slice(0, at))[0] + /^[^\s]*/.exec(node.data.slice(at))[0]);
        if (word.length <= 20) broken.push(word);
      }
      last = rect;
    }
  }
  const small = [...root.querySelectorAll('button, a[href], [role="switch"]')].filter((el) => shown(el) && !el.closest('p, li > small') && (box(el).height < least || box(el).width < least))
    .map((el) => `${(el.getAttribute('aria-label') || el.innerText).slice(0, 20)} ${Math.round(box(el).width)}×${Math.round(box(el).height)}`);
  const wide = [...root.querySelectorAll('*')].filter((el) => shown(el) && !el.closest('.sr-only') && box(el).width > 0 && (box(el).right > innerWidth + 1 || box(el).left < -1)).length;
  const foot = top ? [...top.querySelectorAll('button')].filter(shown).at(-1) : null;
  return { page: document.documentElement.scrollWidth - innerWidth, wide, broken, small, footBelow: foot ? Math.round(box(foot).bottom - innerHeight) : 0 };
};

async function main() {
  prepareCaptureDir(OUT);
  process.env.TMPDIR = ensureRunTmpDir(OUT);
  const checks = [], errors = [];
  let f, browser, page;
  try {
    f = await startAuditFixture();
    const { database } = f.harness, base = `${f.baseUrl}/console/events/${f.eventId}/messages`;
    const command = async (name, payload) => {
      const r = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, { cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command: name, payload } });
      assert.ok(r.status >= 200 && r.status < 300, `${name}: ${JSON.stringify(r.json)}`); return r.json;
    };
    const people = (await database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.participants;
    const ids = people.slice(0, 2).map((person) => person.id);
    const kakao = (await command('template.save', { name: '준비물 안내', channel: 'ALIMTALK', body: '{{이름}}님, {{행사명}}에 오실 때 {{준비물}}을 챙겨 주세요.', solapiTemplateId: 'KAFIXTURE_ONLY' })).template;
    for (let index = 1; index <= 11; index += 1) await command('message.create', { ids, title: `입장 안내 ${index}`, channel: 'SMS', body: '행사 안내입니다. 연습 기록이며 전달되지 않습니다.', simulate: true });
    await command('message.create', { ids, title: '하반기 운영 실무 워크숍 참가자를 위한 입장 장소 변경 및 등록 데스크 운영 시간 사전 안내', channel: 'SMS', body: '긴 제목을 보는 연습 기록입니다.', simulate: true });
    const reserved = (await command('message.create', { ids, title: '당일 입장 안내', channel: 'SMS', body: '예약 검수용 안내', simulate: true, scheduled: new Date(Date.now() + 3_600_000).toISOString() })).message;
    await database.query("UPDATE events SET payload=jsonb_set(payload,'{name}',to_jsonb($2::text)) WHERE id=$1", [f.eventId, '전국 행사 운영 담당자와 현장 스태프가 함께하는 하반기 운영 실무 워크숍']);

    browser = await launchBrowser();
    const context = await browser.newContext({ reducedMotion: 'reduce', timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage(); page.setDefaultTimeout(15000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    const look = async (name) => {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width > 700 ? 900 : 844 });
        await settleAnimations(page);
        const seen = await page.evaluate(measure);
        const ok = seen.page <= 0 && !seen.wide && !seen.broken.length && !seen.small.length && seen.footBelow <= 1;
        if (!ok || width === 320 || width === 1280) await page.screenshot({ path: path.join(OUT, `${name}-${width}.png`) });
        assert.ok(ok, `${name}@${width}: ${JSON.stringify(seen)}`);
        checks.push(`${name}@${width}`);
        if (width !== 1280 && width !== 390) continue; // 색과 이름표는 너비마다 달라지지 않는다: 컴퓨터와 휴대폰에서 한 번씩 본다.
        await page.evaluate(axe);
        const found = await page.evaluate(async () => (await window.axe.run()).violations.filter((v) => ['moderate', 'serious', 'critical'].includes(v.impact)).map((v) => ({ id: v.id, at: v.nodes.map((n) => n.target).slice(0, 3) })));
        assert.deepEqual(found, [], `${name}@${width}: axe`);
      }
      await page.setViewportSize({ width: 1280, height: 900 });
    };
    const win = page.locator('[data-step-dialog]').last();
    const quit = async () => {
      await win.getByRole('button', { name: '닫기', exact: true }).first().click();
      const ask = page.locator('[data-step-dialog][data-small="quit"]');
      if (await ask.count()) await ask.getByRole('button', { name: '그만 쓰기', exact: true }).click();
      await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    };

    await page.goto(base, { waitUntil: 'networkidle' });
    await page.locator('[data-sent-history]').waitFor();
    await look('list');
    await page.locator('#message-history-search').fill('없는 안내 999');
    assert.equal(await page.locator('[data-history-row]').count(), 0); await look('nothing-found');
    await page.locator('#message-history-search').fill('');
    assert.ok(await page.locator('[data-history-row]').count() > 1, 'clearing the search brings the list back');
    await openCampaignDetail(page, reserved.id); await look('reservation');
    await openCampaignDetail(page, '하반기 운영 실무 워크숍'); await look('long-title');
    await win.locator('[data-sent-people]').click(); await look('people-of-a-message'); await closeCampaignDetail(page);

    // 문자: 모든 질문
    await openSend(page); await look('way');
    await pickAnswer(page, 'way', 'MMS'); await atStep(page, 'photo'); await look('photo');
    await win.getByRole('button', { name: '이전 질문', exact: true }).click();
    await pickAnswer(page, 'way', 'SMS'); await atStep(page, 'what'); await look('what');
    await pickAnswer(page, 'what', 'own'); await atStep(page, 'text'); await look('text');
    await walkSend(page, { body: '{{이름}}님, 행사장 입구에서 {{티켓링크}}를 보여 주세요.' }, { until: 'who' }); await look('who');
    await pickAnswer(page, 'who', 'pick'); await atStep(page, 'people'); await look('people');
    await win.locator('[data-person] button').first().click(); await pressStep(page, 'people', '1명 고르기');
    await atStep(page, 'when'); await look('when');
    await pickAnswer(page, 'when', 'date'); await atStep(page, 'date'); await look('date');
    await pressStep(page, 'date', '다음'); await atStep(page, 'ok'); await look('last-check'); await quit();
    // 알림톡: 문자에 없는 질문
    await openSend(page); await pickAnswer(page, 'way', 'ALIMTALK'); await atStep(page, 'what'); await look('approved-words');
    await pickAnswer(page, 'what', kakao.id); await atStep(page, 'field:준비물'); await look('field');
    await walkSend(page, { fields: { 준비물: '노트북과 충전기' } }, { until: 'fallback' }); await look('fallback');
    await pickAnswer(page, 'fallback', 'yes'); await atStep(page, 'ok'); await look('last-check-alimtalk'); await quit();

    await openTemplatesPage(page); await look('templates');
    await page.locator(`[data-template-id="${kakao.id}"] button`).first().click(); await atStep(page, 'view'); await look('template');
    await quit();

    // 불러오지 못했을 때
    const api = `**/api/events/${f.eventId}/bootstrap?*`;
    await page.route(api, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"검수용 연결 실패"}' }));
    await page.goto(base);
    const again = page.getByRole('button', { name: '다시 불러오기', exact: true }).first();
    await again.waitFor(); await look('could-not-load');
    await page.unroute(api); await again.click(); await page.locator('[data-history-row]').first().waitFor();

    // 처음 여는 행사
    const empty = `${f.eventId}-empty`;
    await f.helpers.insertEvent(database, { orgId: f.helpers.LEGACY_ORG, id: empty, slug: empty, payload: { id: empty, slug: empty, name: '첫 안내 검수 행사', stage: 'LIVE' }, workspace: f.helpers.emptyWorkspace() });
    await f.helpers.insertMembership(database, f.manager.id, empty, ['all']);
    await page.goto(`${f.baseUrl}/console/events/${empty}/messages`, { waitUntil: 'networkidle' });
    await page.getByText('아직 보낸 메시지가 없습니다', { exact: true }).waitFor(); await look('first-use');
    assert.equal(await page.locator('[data-send-open]').isVisible(), true, 'the way to begin is always there');

    assert.equal(f.gateway.commands.length, 0, 'looking around sends nothing');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ outcome: 'passed', checks, disclosures: ['isolated synthetic API/PostgreSQL fixture', 'practice records only'] }, null, 2), { mode: 0o600 });
    console.log(`Message screens: ${checks.length} looks across ${WIDTHS.join(', ')}px passed`);
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close(); if (f) await f.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
