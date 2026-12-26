'use strict';
const { ensureCaptureDir } = require('./capture-dir.cjs');
const { closeRecipientList, openRecipientList, selectedRecipients } = require('./ui-journey-helpers.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

async function main() {
  const f = await startAuditFixture();
  let browser;
  try {
    browser = await launchBrowser();
    const base = `${f.baseUrl}/console/events/${f.eventId}/messages`;
    for (const width of [1440, 390]) {
      const context = await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',timezoneId:'Asia/Seoul'});
      await context.addCookies([{...cookieForContext(f,'manager'),url:f.baseUrl}]);
      const page=await context.newPage();page.setDefaultTimeout(20000);
      const posts=[], errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/api/events/*/commands',async route=>{
        if(route.request().method()==='POST'){
          const data=route.request().postDataJSON();posts.push(data);
          if(!data.command.startsWith('message.create')||data.payload.simulate!==true){await route.abort();throw Error('Only simulated create permitted in this audit');}
        }
        await route.continue();
      });
      const capture=async name=>{await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);if(process.env.EVENTOUCH_CAPTURE_ROOT) await page.screenshot({path:path.join(ensureCaptureDir(process.env.EVENTOUCH_CAPTURE_ROOT),`${name}-${width}.png`),fullPage:true});};
      await page.goto(base);await page.locator('#message-compose-open').click();
      await page.locator('#campaign-body').waitFor();
      assert.equal(await page.locator('.recipientDisclosure').count(),0,'CSS modules do not expose an unscoped class');
      const list=page.locator('#campaign-recipients');assert.equal(await list.count(),0,'the name list opens in its own popup');
      await page.locator('#recipient-preset-approved').click();assert.equal(await selectedRecipients(page), 8);
      await openRecipientList(page);assert.equal(await list.locator('li input:checked').count(),8);await closeRecipientList(page);
      await page.locator('#campaign-body').fill('내일 오전 9시에 입장해 주세요.');
      if(width===390){await page.locator('#campaign-schedule-choice input[value="DATE"]').check();await page.locator('#campaign-scheduled').fill('2027-01-15T09:00');}
      await capture('compose');
      const preview=page.locator('#campaign-submit');assert.equal(await preview.innerText(),'연습 기록 남기기');await preview.click();
      const dialog=page.getByRole('dialog',{name:'8명의 연습 기록을 남길까요?',exact:true});await dialog.waitFor();
      assert.equal(posts.length,0,'opening the review sends nothing');assert.equal(await page.locator('#campaign-final').isEnabled(),true);
      assert.match(await dialog.innerText(),/참가자에게는 가지 않/);await capture('review');
      assert.equal(await page.locator('#campaign-final').innerText(),width===390?'연습 예약하기':'연습 기록 남기기');
      const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/commands')),page.locator('#campaign-final').click()]);assert.equal(r.status(),201);
      await page.waitForURL(u=>u.pathname.endsWith('/messages'));await page.locator('[data-history-row]').first().waitFor();await capture('result');
      assert.equal(posts.length,1);assert.equal(posts[0].payload.ids.length,8);
      const saved=await f.helpers.requestJson(f.harness.baseUrl,`/api/events/${f.eventId}/bootstrap`,{cookie:f.manager.cookie});const messages=saved.json.state.workspaces[f.eventId].messages;assert.ok(messages.some(m=>m.body==='내일 오전 9시에 입장해 주세요.'&&m.simulate===true&&m.status===(width===390?'SCHEDULED':'SIMULATED')));
      assert.deepEqual(errors,[]);console.log(`PASS first-message flow ${width}: selected 8, no request on review, one simulated request, correct stored status, no overflow`);await context.close();
    }
  } finally {try{await browser?.close();}finally{await f.close();}}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
