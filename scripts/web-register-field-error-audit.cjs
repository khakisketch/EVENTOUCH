'use strict';
// Real signup validation and recovery against an isolated synthetic event.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const axe = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { answerAsk, askOf, fillApplication, nextButton, readyToApply, sendApplication, waitForAsk } = require('./audit-apply.cjs');

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'register-field-error');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser, page;
  try {
    const command = async (name, payload) => {
      const result = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
        method: 'POST', cookie: f.manager.cookie, body: { commandId: crypto.randomUUID(), command: name, payload },
      });
      assert.equal(result.status, 200, `fixture ${name}`); return result.json;
    };
    const question = '행사에서 상담받고 싶은 주제와 담당자를 만나기 편한 시간을 알려주세요';
    let customId, emailId;
    for (let index = 0; index < 5; index++) {
      const result = await command('field.save', {
        label: index === 0 ? question : `추가 질문 ${index + 1}`,
        type: index === 1 ? 'email' : 'text', required: index === 0,
      });
      if (index === 0) customId = result.field.id;
      if (index === 1) emailId = result.field.id;
    }
    await command('form.publish', {});
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const duplicate = (await read()).participants[0];
    browser = await launchBrowser();
    async function open(width) {
      const context = await browser.newContext({ viewport: { width, height: width === 320 ? 568 : 844 }, locale: 'ko-KR', reducedMotion: 'reduce' });
      const page = await context.newPage(); page.setDefaultTimeout(12000);
      await page.goto(`${f.baseUrl}/event/${f.slug}/register`, { waitUntil: 'networkidle' });
      await readyToApply(page);
      return { context, page };
    }
    const errors = [];
    const requiredIds = ['name', 'phone', customId];
    // 답이 틀리면 다음으로 가지 않고, 그 칸 옆에서 까닭을 말하고, 칸에 초점을 둔다. 아무것도 보내지 않는다.
    async function refused(page, id, width, pattern) {
      const height = width === 320 ? 568 : 844;
      const field = page.locator(`[id="field-${id}"]`), error = page.locator(`[id="field-${id}-error"]`);
      await nextButton(page).click();
      await error.waitFor();
      assert.equal(await askOf(page), `field:${id}`, 'a wrong answer stays on its own question');
      await page.waitForFunction((want) => document.activeElement?.id === want, `field-${id}`, { timeout: 3000 });
      assert.match(await error.innerText(), pattern);
      assert.equal(await field.getAttribute('aria-invalid'), 'true');
      assert.ok((await field.getAttribute('aria-describedby')).split(' ').includes(`field-${id}-error`));
      const [rect, input, bar] = [await error.boundingBox(), await field.boundingBox(), await page.locator('[data-bottom-action]').boundingBox()];
      assert.ok(rect && rect.y >= 0 && rect.y + rect.height <= height, `error visible at ${width}px`);
      assert.ok(rect.y - (input.y + input.height) >= 6, 'focused input outline does not overlap its error');
      assert.ok(rect.y + rect.height <= bar.y + 1, 'the bottom button never covers the error');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.evaluate(axe);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), []);
    }
    for (const width of [320, 390, 1280]) {
      const current = await open(width); page = current.page;
      const beforeCount = (await read()).participants.length;
      const requests = [];
      page.on('request', request => { if (request.method() === 'POST' && request.url().includes('/signup')) requests.push(request.postDataJSON()); });
      page.on('pageerror', error => errors.push(error.message));
      const progress = page.getByRole('progressbar', { name: '신청 진행' });
      const total = Number(await progress.getAttribute('aria-valuemax'));
      const seen = [];
      const answers = { name: '합성 신청자', phone: '01000001234', [customId]: '보존할 응답' };
      for (let ask = await askOf(page); ask !== 'send'; ask = await askOf(page)) {
        const id = ask.slice('field:'.length); seen.push(id);
        assert.equal(Number(await progress.getAttribute('aria-valuenow')), seen.length, 'the progress line says how far this is');
        assert.equal(await page.locator('form[data-ask] input').count(), 1, 'one question on one screen');
        if (requiredIds.includes(id)) {
          assert.equal(await nextButton(page).innerText(), '다음', 'a required question cannot be skipped');
          await refused(page, id, width, /^적어야 다음으로 갈 수 있습니다\.$/);
          if (id === 'phone') {
            await page.locator('#field-phone').fill('123');
            await refused(page, id, width, /전화번호를 다시 확인해 주세요/);
            if (width !== 1280) await page.screenshot({ path: path.join(out, `invalid-${width}.png`) });
          }
          if (id === customId && width !== 1280) await page.screenshot({ path: path.join(out, `long-question-${width}.png`) });
        } else {
          assert.equal(await nextButton(page).innerText(), '건너뛰기', 'an optional question says it can be skipped');
          if (id === emailId) {
            await page.locator(`[id="field-${id}"]`).fill('invalid-email');
            await refused(page, id, width, /이메일 주소를 다시 확인해 주세요/);
            await page.locator(`[id="field-${id}"]`).fill('');
          }
        }
        await answerAsk(page, answers[id]);
      }
      assert.equal(seen.length + 1, total, 'the last screen is the consent');
      assert.equal(requests.length, 0, 'answering never submits the form');
      if (await page.locator('#consent').count()) {
        await sendApplication(page);
        await page.locator('#consent-error').waitFor();
        assert.equal(requests.length, 0, 'nothing is sent without the consent');
        assert.equal(await page.locator('#consent').getAttribute('aria-invalid'), 'true');
        assert.equal(await page.locator('#consent').isChecked(), false, 'the consent is never given on the attendee\'s behalf');
      }
      // 뒤로 가면 적은 답이 그대로 있다.
      for (let step = seen.length - 1; step >= 0; step -= 1) {
        await page.getByRole('button', { name: '이전 질문', exact: true }).click();
        await waitForAsk(page, `field:${seen[step]}`);
        assert.equal(await page.locator(`[id="field-${seen[step]}"]`).inputValue(), answers[seen[step]] ?? '');
      }
      assert.equal((await read()).participants.length, beforeCount);
      await current.context.close(); page = null;
    }
    // 서버만 아는 잘못(이미 신청한 번호)은 그 질문으로 돌아가 말하고, 나머지 답은 다시 묻지 않는다.
    {
      const current = await open(390); page = current.page;
      const requests = [];
      page.on('request', request => { if (request.method() === 'POST' && request.url().includes('/signup')) requests.push(request.postDataJSON()); });
      page.on('pageerror', error => errors.push(error.message));
      await fillApplication(page, { name: '합성 신청자', phone: duplicate.phone, [customId]: '보존할 응답' });
      const response = page.waitForResponse(res => res.url().includes('/signup') && res.request().method() === 'POST');
      await sendApplication(page);
      assert.equal((await response).status(), 409);
      await waitForAsk(page, 'field:phone');
      await page.waitForFunction(() => document.activeElement?.id === 'field-phone');
      const recovery = page.locator('form[data-ask]').getByRole('status');
      // Reopened 2026-11-24: 중복 안내가 한 번만 나오도록 바뀌었다. 거절 사유('이미 등록된 연락처')는 필드 오류가,
      // 복구 길(내 티켓 열기)은 그 옆의 상태 영역이 맡는다. 두 사실을 각각 확인한다.
      assert.match(await page.locator('#field-phone-error').innerText(), /이미 (등록|신청)/);
      assert.match(await recovery.innerText(), /내 티켓 열기/);
      assert.equal(await recovery.getByRole('link', { name: '내 티켓 열기' }).count(), 1);
      await page.screenshot({ path: path.join(out, 'duplicate-390.png') });
      await page.locator('#field-phone').fill('01098761235');
      assert.equal(await recovery.count(), 0, 'editing the phone clears the duplicate recovery notice');
      await nextButton(page).click();
      await waitForAsk(page, 'send');
      if (await page.locator('#consent').count()) assert.equal(await page.locator('#consent').isChecked(), true, 'the same notice needs no second consent');
      await sendApplication(page);
      await page.getByRole('img', { name: /님의 행사 입장 및 퇴장용 QR/ }).waitFor();
      assert.equal(requests.length, 2);
      assert.notEqual(requests[0].commandId, requests[1].commandId);
      assert.equal(requests[1][customId], '보존할 응답');
      assert.equal((await read()).participants.filter(person => person.phone === '01098761235').length, 1);
      await current.context.close(); page = null;
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ realApi: true, inputPreserved: true, singleSignup: true, duplicateRecovery: true, nothingSentWhileAnswering: true, syntheticData: true }, null, 2), { mode: 0o600 });
    console.log('Register: one question at a time, wrong answers, correction and duplicate recovery passed');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    throw error;
  } finally { await browser?.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
