'use strict';

// 2026-12-17 (기획안 p107): the attendee home has no 「참여 프로그램 모두 보기」 row any more. The 참여하기 list is still a home
// screen (`?view=play`, opened by the 투표/설문 row when polls and teams both exist, by the engage screen's 「다른 참여 보기」, and by the standalone ticket's 「참여하기」), so audits that need the list open it the way
// the page's own history does: push the view and let the page read its location.
async function openPlayHub(page) {
  // The page may still be navigating (a goto or a reload just settled): wait for it, and retry once if the context is replaced.
  for (let attempt = 0; ; attempt += 1) {
    try {
      await page.waitForLoadState('networkidle');
      await page.locator('main, [data-home-extras], nav').first().waitFor();
      await page.evaluate(() => {
        const url = new URL(location.href);
        url.searchParams.set('view', 'play');
        history.pushState({ eventouchAttendeeDetail: true, eventouchFrom: null }, '', `${url.pathname}${url.search}${url.hash}`);
        dispatchEvent(new PopStateEvent('popstate'));
      });
      return;
    } catch (error) {
      if (attempt >= 2 || !/context was destroyed|navigation/i.test(String(error))) throw error;
    }
  }
}

module.exports = { openPlayHub };
