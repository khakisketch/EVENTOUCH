'use strict';

// 끝났는지 모르는 보내기: 발송 업체에 물어볼 때 쓸 번호를 「자세히」 창에 그대로 보여 준다. 보낼 때의 연락처만 가려서 적고,
// 지금 연락처로 바꿔 적거나 남아 있지 않은 번호를 지어내지 않는다. 보기와 복사는 아무것도 보내거나 바꾸지 않는다. 가짜 발송 기록만 쓴다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { openCampaignDetail, closeCampaignDetail, settleAnimations } = require('./ui-journey-helpers.cjs');
const axeSource = require('axe-core').source;
let stage = 'setup';

(async () => {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a new private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-locked-reference');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture(); let browser;
  try {
    const row = (await fixture.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0];
    const workspace = row.payload;
    const people = workspace.participants.slice(0, 2);
    people.forEach((person, index) => { person.name = '동명이인'; person.phone = index ? '01099990002' : '01099990001'; });
    const id = `locked-${crypto.randomUUID()}`, oldId = `legacy-${crypto.randomUUID()}`;
    const incompleteId = `partial-${crypto.randomUUID()}`, closedId = `closed-${crypto.randomUUID()}`;
    const make = (messageId, title, options = {}) => ({
      id: messageId, title, body: '합성 안내', channel: 'SMS', recipientIds: people.map((person) => person.id),
      status: 'SENDING', genericTransport: true, genericAttemptActive: options.active !== false,
      genericSubmissionUnconfirmed: true, deliveryUnconfirmed: true,
      ...(options.legacy ? {} : { providerSubmission: { id: `submission-${crypto.randomUUID()}`, kind: 'HTTP' } }),
      recipientSnapshot: options.snapshot || people.map((person, index) => ({ id: person.id, name: person.name, phone: index ? '01022223333' : '01011114444' })),
      deliveries: people.map((person) => ({ participantId: person.id, name: person.name, status: 'SENDING', at: new Date().toISOString() })),
      at: new Date().toISOString(),
    });
    workspace.messages.unshift(make(closedId, '합성 루프 종료', { active: false }));
    workspace.messages.unshift(make(incompleteId, '합성 불완전 기록', { snapshot: [
      { id: people[0].id, name: people[0].name, phone: '01011114444' },
      { id: people[0].id, name: people[0].name, phone: '01022223333' },
    ] }));
    workspace.messages.unshift(make(oldId, '합성 이전 기록', { legacy: true }));
    workspace.messages.unshift(make(id, '합성 확인 잠김'));
    await fixture.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(workspace)]);
    const before = structuredClone(workspace.messages);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await context.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const page = await context.newPage(); page.setDefaultTimeout(12000);
    let writes = 0;
    page.on('request', request => { if (request.method() === 'POST' && request.url().includes('/commands')) writes += 1; });
    await page.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/messages`, { waitUntil: 'networkidle' });
    const CARD = '업체에 물어볼 때 쓸 번호';
    const numbers = scope => scope.getByRole('textbox', { name: /업체에 물어볼 번호$/ });
    const review = scope => scope.getByRole('button', { name: /결과를 발송 업체에서 확인/ });

    stage = 'locked reference';
    const detail = await openCampaignDetail(page, '합성 확인 잠김');
    // 번호는 접혀 있지 않고 사람마다 바로 보인다.
    await detail.getByText(CARD, { exact: true }).first().waitFor();
    assert.equal(await detail.getByText(CARD, { exact: true }).count(), 2);
    assert.equal(await review(detail).count(), 0, 'the running attempt still cannot be settled by hand');
    const first = detail.locator('[data-sent-person]').filter({ has: page.getByRole('textbox', { name: '동명이인 010-****-4444 업체에 물어볼 번호', exact: true }) });
    const reference = `${id}:${people[0].id}`;
    assert.equal(await numbers(first).inputValue(), reference);
    assert.equal(await first.getByText('보낼 때의 연락처: 010-****-4444', { exact: true }).count(), 1);
    assert.equal((await detail.innerText()).includes('01011114444'), false, 'the full old number is never rendered');
    assert.equal((await detail.innerText()).includes('010-****-0001'), false, 'the current number is never substituted');
    assert.equal(await first.getByText('업체가 받았다는 증거는 아닙니다.', { exact: false }).count(), 1);
    await numbers(first).focus();
    assert.equal(await numbers(first).evaluate(node => node.selectionStart === 0 && node.selectionEnd === node.value.length), true, 'manual keyboard copying selects the entire reference');
    const copy = first.getByRole('button', { name: '동명이인 010-****-4444 번호 복사', exact: true });
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } }));
    await copy.click();
    await first.getByRole('status').filter({ hasText: '직접 골라 복사해 주세요' }).waitFor();
    assert.equal(await numbers(first).inputValue(), reference);
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.__syntheticCopiedReference = value; } } }));
    await copy.click();
    await first.getByRole('status').filter({ hasText: '번호를 복사했습니다.' }).waitFor();
    assert.equal(await page.evaluate(() => window.__syntheticCopiedReference), reference);
    assert.equal(await detail.getByRole('textbox', { name: '동명이인 010-****-3333 업체에 물어볼 번호', exact: true }).inputValue(), `${id}:${people[1].id}`, 'two people with one name stay apart');
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 }); await first.scrollIntoViewIfNeeded(); await settleAnimations(page);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'no horizontal page overflow');
      await page.addScriptTag({ content: axeSource });
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => [v.id, v.nodes.map(n => n.target)])), []);
      await page.screenshot({ path: path.join(out, `locked-reference-${width}.png`) });
    }
    await closeCampaignDetail(page);

    const NONE = '이 보내기의 번호가 남아 있지 않습니다. 서버 관리자에게 물어봐 주세요.';
    for (const [name, title] of [['legacy record', '합성 이전 기록'], ['partial snapshot', '합성 불완전 기록']]) {
      stage = name;
      const old = await openCampaignDetail(page, title);
      await old.getByText(NONE, { exact: true }).first().waitFor();
      assert.equal(await numbers(old).count(), 0, `${name}: no number is made up`);
      assert.doesNotMatch(await old.innerText(), /010-\*{4}-\d{4}/, `${name}: no phone is guessed`);
      await closeCampaignDetail(page);
    }
    stage = 'completed loop';
    const completed = await openCampaignDetail(page, '합성 루프 종료');
    await review(completed).first().waitFor();
    assert.equal(await completed.getByText(CARD, { exact: true }).count(), 0);
    assert.equal(await review(completed).count(), 2, 'once the attempt has ended, the result can be written down by hand');

    stage = 'authorization and unchanged state';
    const otherId = `audit-no-event-${crypto.randomUUID()}`;
    await fixture.helpers.insertAccount(fixture.harness.database, { id: otherId, role: 'MANAGER', name: '합성 접근 제한', email: `${otherId}@example.test`, orgId: fixture.helpers.LEGACY_ORG });
    const otherCookie = await fixture.helpers.sessionCookie(fixture.harness, otherId);
    const unauthorized = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/bootstrap?messageRecipientReview=1`, { cookie: otherCookie });
    assert.ok([403, 404].includes(unauthorized.status), `event scope must deny a different account: ${unauthorized.status}`);
    assert.equal(JSON.stringify(unauthorized.json || {}).includes(reference), false);
    const operator = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/bootstrap?messageRecipientReview=1`, { cookie: fixture.manager.cookie });
    assert.equal(operator.status, 200);
    const projected = operator.json?.state?.workspaces?.[fixture.eventId]?.messages?.find(message => message.id === id);
    assert.deepEqual(projected?.deliveries?.[0]?.providerLookup, { maskedPhone: '010-****-4444', reference });
    assert.doesNotMatch(JSON.stringify(projected.deliveries[0].providerLookup), /01011114444|01099990001/);
    const staff = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/events/${fixture.eventId}/bootstrap?messageRecipientReview=1`, { cookie: fixture.staff.cookie });
    assert.ok([200, 403, 404].includes(staff.status));
    assert.equal(JSON.stringify(staff.json || {}).includes(reference), false, 'staff do not receive the operator lookup');
    assert.equal(JSON.stringify(staff.json || {}).includes('providerLookup'), false);
    const publicRead = await fixture.helpers.requestJson(fixture.harness.baseUrl, `/api/public/events/${fixture.slug}`);
    assert.equal(publicRead.status, 200);
    assert.equal(JSON.stringify(publicRead.json || {}).includes(reference), false);
    assert.equal(JSON.stringify(publicRead.json || {}).includes('providerLookup'), false);
    const after = (await fixture.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    assert.deepEqual(after.messages, before, 'view and copy never change any send state');
    assert.equal(writes, 0, 'view and copy never send an event command');
    const output = { passed: true, maskedHistoricalNumbers: true, noPhoneSubstitution: true, sameNamesDistinguished: true, exactReference: true, noReferenceWithoutHttpProof: true, partialSnapshotNotGuessed: true, clipboardFailureManualSelection: true, clipboardSuccess: true, runningLockPreserved: true, existingManualReviewPreserved: true, unauthorizedAccountDenied: true, commands: 0, viewports: [320, 390, 1280] };
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify(output, null, 2), { mode: 0o600 });
    process.stdout.write('[message-locked-reference] passed\n');
    await context.close();
  } finally { if (browser) await browser.close(); await fixture.close(); }
})().catch(error => { console.error(`Stage ${stage}: ${String(error && error.message || 'Unknown failure').replace(/https?:\/\/[^\s]+/g, '[url redacted]')}`); process.exitCode = 1; });
