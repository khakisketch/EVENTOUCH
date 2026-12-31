'use strict';
// 「메시지 보내기」 창은 키보드만으로 끝까지 쓸 수 있다: 질문이 바뀔 때마다 초점이 그 질문에 가고, 창 밖으로 나가지 않으며,
// 적던 것은 한 번 묻고, 닫으면 눌렀던 버튼이나 방금 남긴 줄로 돌아온다. 마지막 확인에 닿는 것만으로는 아무것도 보내지 않는다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { atStep } = require('./ui-journey-helpers.cjs');

const BODY = '합성 안내입니다.';

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private capture root');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'message-focus'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser, page;
  try {
    browser = await launchBrowser();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    await ctx.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await ctx.newPage(); page.setDefaultTimeout(15000);
    const sent = [];
    page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/commands')) sent.push(request.postDataJSON()); });
    const active = () => page.evaluate(() => {
      const el = document.activeElement;
      return { tag: el?.tagName ?? '', id: el?.id ?? '', words: (el?.innerText || el?.getAttribute('aria-label') || '').trim(), inside: Boolean(document.querySelector('[data-step-dialog]')?.contains(el)) };
    });
    /** Tab으로 그 버튼까지 가서 누른다. 가는 동안 초점이 창 밖으로 나가면 실패다. */
    const press = async (words, key = 'Enter') => {
      for (let step = 0; step < 40; step += 1) {
        const now = await active();
        assert.equal(now.inside, true, `「${words}」로 가는 동안 초점이 창 밖으로 나갔다: ${JSON.stringify(now)}`);
        if (now.tag === 'BUTTON' && now.words.startsWith(words)) { await page.keyboard.press(key); return; }
        await page.keyboard.press('Tab');
      }
      throw new Error(`키보드로 「${words}」에 닿지 못했다`);
    };
    /** 새 질문이 뜨면 초점은 적을 칸이나 질문에 있다. */
    const asked = async (key, tag) => { await atStep(page, key); await page.waitForFunction((want) => document.activeElement?.tagName === want, tag); assert.equal((await active()).inside, true); };

    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/messages`, { waitUntil: 'networkidle' });
    const opener = page.locator('[data-send-open]');
    // 아무것도 고르지 않았으면 묻지 않고 닫히고, 눌렀던 버튼으로 돌아온다.
    await opener.focus(); await page.keyboard.press('Enter'); await asked('way', 'H2');
    await page.keyboard.press('Escape'); await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    assert.equal(await opener.evaluate((element) => element === document.activeElement), true, 'closing an untouched window returns to the button that opened it');

    await page.keyboard.press('Enter'); await asked('way', 'H2'); await press('문자');
    await asked('what', 'H2'); await press('직접 쓰기');
    await asked('text', 'TEXTAREA');
    const next = page.locator('[data-step-dialog]').getByRole('button', { name: '다음', exact: true });
    assert.equal(await next.isDisabled(), true, 'an empty message cannot go on');
    await page.keyboard.type(BODY); await press('다음', 'Space');
    await asked('who', 'H2'); await press('참가 확정 전원');
    await asked('when', 'H2');
    // 앞 질문으로 돌아가도 적은 것이 남고, 바로 이어 적을 수 있다.
    await press('이전 질문'); await asked('who', 'H2'); await press('이전 질문'); await asked('text', 'TEXTAREA');
    assert.equal(await page.locator('[data-step-dialog] textarea').inputValue(), BODY);
    await press('다음'); await asked('who', 'H2'); await press('참가 확정 전원'); await asked('when', 'H2'); await press('지금');
    await asked('ok', 'H2');
    // 적은 것이 있으면 Escape가 한 번 묻고, 다시 누르면 하던 일로 돌아온다.
    await page.keyboard.press('Escape'); await page.getByRole('heading', { name: '그만 쓸까요?', exact: true }).waitFor(); assert.equal((await active()).inside, true);
    await page.keyboard.press('Escape'); await page.getByRole('heading', { name: /연습을 할까요\?$/ }).waitFor(); assert.equal((await active()).inside, true);
    // 하나만 고치고 오면 마지막 확인으로 돌아온다.
    await press('고치기'); await asked('text', 'TEXTAREA'); await page.keyboard.press('End'); await page.keyboard.type(' 끝.'); await press('바꾸기'); await asked('ok', 'H2');
    assert.match(await page.locator('[data-message-look]').innerText(), /합성 안내입니다\. 끝\./);
    assert.equal(sent.length, 0, 'reaching the last check sends nothing');
    for (let step = 0; step < 24; step += 1) { await page.keyboard.press('Tab'); assert.equal((await active()).inside, true, 'the focus stays in the window'); }
    await page.screenshot({ path: path.join(out, 'last-check-1280.png') });
    await press('연습 기록 남기기'); await asked('done', 'H2');
    assert.equal(sent.length, 1); assert.equal(sent[0].payload.simulate, true); assert.equal(sent[0].payload.body, `${BODY} 끝.`);
    await press('확인'); await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    await page.waitForFunction((id) => document.activeElement?.id === `campaign-${id}`, sent[0].commandId);
    // 그 줄에서 Enter로 창을 열고 Escape로 닫으면 같은 줄에 남는다.
    await page.keyboard.press('Enter'); await atStep(page, `sent-${sent[0].commandId}`); assert.equal((await active()).inside, true);
    await page.keyboard.press('Escape'); await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    await page.waitForFunction((id) => document.activeElement?.id === `campaign-${id}`, sent[0].commandId);
    await page.screenshot({ path: path.join(out, 'list-1280.png') });
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ synthetic: true, keyboardOnly: true, focusStaysInside: true, focusReturns: true, answersKept: true, requests: sent.length }, null, 2), { mode: 0o600 });
    console.log('PASS: the send window works by keyboard alone, keeps focus and answers, and sends only on the last button');
  } catch (error) { if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {}); throw error; }
  finally { await browser?.close(); await f.close(); }
}
main().catch((error) => { console.error(String(error?.stack || error).replace(/https?:\/\/[^\s]+/g, '[url redacted]')); process.exitCode = 1; });
