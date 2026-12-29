'use strict';

// 참가 신청은 한 화면에 하나씩 묻는다(이름 → 연락처 → 인증번호 → 나머지 항목 → 동의).
// 브라우저 점검이 사람처럼 앞에서부터 답하고 넘어가게 하는 공통 걸음이다. 화면의 표시는 form[data-ask]가 지금 묻는 것,
// #field-<항목 id>가 적는 칸, [data-answer]가 고르는 보기, 아래 버튼 하나([data-bottom-action])다.
const FORM = 'form[data-ask]';
const askOf = (page) => page.locator(FORM).getAttribute('data-ask');
const nextButton = (page) => page.locator('[data-bottom-action] button, [data-bottom-action] a').first();

/** 화면이 눌러도 되는 상태가 될 때까지(적은 글자가 사라지지 않게) 기다린다. */
async function readyToApply(page, { timeout = 15000 } = {}) {
  await page.waitForFunction((selector) => {
    const form = document.querySelector(selector);
    return Boolean(form && Object.keys(form).some((key) => key.startsWith('__reactProps')));
  }, FORM, { timeout });
}

const waitForAsk = (page, ask, { timeout = 15000 } = {}) =>
  page.waitForFunction(([selector, wanted]) => document.querySelector(selector)?.getAttribute('data-ask') === wanted, [FORM, ask], { timeout });

const waitToLeave = (page, ask, { timeout = 15000 } = {}) =>
  page.waitForFunction(([selector, before]) => { const now = document.querySelector(selector)?.getAttribute('data-ask'); return Boolean(now) && now !== before; }, [FORM, ask], { timeout });

/** 지금 묻는 항목에 답하고 다음 화면을 기다린다. 답이 없으면 비운 채 넘어간다(꼭 답할 항목이면 화면이 막는다). */
async function answerAsk(page, value) {
  const ask = await askOf(page);
  if (!ask?.startsWith('field:')) throw new Error(`답할 항목이 아니다: ${ask}`);
  const typed = page.locator(`[id="field-${ask.slice('field:'.length)}"]`);
  if (await page.locator('[data-answer]').count()) {
    if (value === undefined) await nextButton(page).click();
    else await page.locator(`[data-answer=${JSON.stringify(String(value))}]`).click();
  } else {
    if (value !== undefined) await typed.fill(String(value));
    await nextButton(page).click();
  }
  await waitToLeave(page, ask);
}

/** 앞에서부터 답해 until 화면까지 간다. answers = { 항목 id: 답 }, code = 문자로 온 번호를 주는 함수. 마지막 화면이면 동의까지 하고 보내지는 않는다. */
async function fillApplication(page, answers, { until = 'send', code, agree = true } = {}) {
  await readyToApply(page);
  for (let guard = 0; guard < 60; guard += 1) {
    const ask = await askOf(page);
    if (ask === until) break;
    if (ask === 'code') {
      if (!code) throw new Error('문자로 온 번호를 주는 함수가 없다.');
      await page.locator('#verify-code').fill(await code());
      await waitToLeave(page, 'code');
    } else await answerAsk(page, answers[ask.slice('field:'.length)]);
  }
  if (until === 'send' && agree && await page.locator('#consent').count()) await page.locator('#consent').check();
}

const sendApplication = (page, name = '신청하기') => page.getByRole('button', { name, exact: true }).click();

module.exports = { FORM, askOf, nextButton, readyToApply, waitForAsk, waitToLeave, answerAsk, fillApplication, sendApplication };
