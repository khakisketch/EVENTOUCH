'use strict';

// Isolated fixture only: draft quiz -> operator choice -> stored and public output.
const { ensureCaptureDir } = require('./capture-dir.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

async function main() {
  const f = await startAuditFixture();
  let browser;
  try {
    const commands = `/api/events/${f.eventId}/commands`;
    const request = (url, options) => f.helpers.requestJson(f.harness.baseUrl, url, { cookie: f.manager.cookie, ...options });
    const write = async (command, payload) => {
      const r = await request(commands, { method: 'POST', body: { command, commandId: randomUUID(), payload } });
      assert.ok(r.status < 300, `${command}: ${r.status}`); return r.json;
    };
    const snapshot = async () => (await request(`/api/events/${f.eventId}/bootstrap`, {method:'GET'})).json.state.workspaces[f.eventId];
    await write('event.features', {features:['quiz','poll','screen']});
    const type = process.argv.includes('--poll') ? 'poll' : 'quiz';
    const titles = ['첫 화면 검증', '독립 진행 검증', '전환 확인 검증'];
    const quizzes = [];
    for (const title of titles) quizzes.push((await write('module.save',{type,title,...(type==='quiz'?{answer:'정답'}:{options:['첫째','둘째']})})).module);
    const other = (await write('notice.save',{title:'중간 안내',body:'준비 중입니다.',published:true})).notice;
    browser = await launchBrowser();
    const viewer = await browser.newPage(); await viewer.goto(`${f.baseUrl}/screen/${f.slug}`);
    const context = await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    await context.addCookies([{...cookieForContext(f,'manager'),url:f.baseUrl}]);
    const page = await context.newPage(); const errors=[], bodies=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(r.method()==='POST' && new URL(r.url()).pathname===commands)bodies.push(r.postDataJSON());});
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/programs`);
    for (const [i,quiz] of quizzes.entries()) {
      if(i===1)await page.setViewportSize({width:390,height:844});
      const row=page.locator('li').filter({has:page.getByRole('heading',{name:quiz.title,exact:true})}).first();
      const count=bodies.length; const before=(await snapshot()).display;
      await row.getByRole('button',{name:'시작',exact:true}).click();
      const confirm=row.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
      assert.match(await confirm.innerText(), /현재 송출:/);
      assert.equal(bodies.length,count); assert.equal((await snapshot()).modules.find(m=>m.id===quiz.id).status,'DRAFT');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
      if(process.env.EVENTOUCH_CAPTURE_ROOT && i<2) await page.screenshot({path:path.join(ensureCaptureDir(process.env.EVENTOUCH_CAPTURE_ROOT),`quiz-start-${i===0?1440:390}.png`)});
      if(i===2)await write('display.set',{type:'notice',noticeId:other.id});
      const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===commands),confirm.getByRole('button',{name:i===1?'대형 화면 없이 시작':'대형 화면에 띄우고 시작',exact:true}).click()]);
      assert.equal(response.status(),i===2?409:200);
      await confirm.waitFor({state:'hidden'});
      assert.equal(bodies.length,count+1); assert.equal(bodies.at(-1).command,'module.status');
      const current=await snapshot(); assert.equal(current.modules.find(m=>m.id===quiz.id).status,i===2?'DRAFT':'OPEN');
      if(i===0){assert.equal(current.display.moduleId,quiz.id);await viewer.getByRole('heading',{name:quiz.title,exact:true}).waitFor();}
      if(i===1)assert.deepEqual(current.display,before);
      if(i===2){assert.equal(current.display.noticeId,other.id);await page.getByText(/대형 화면이 변경되어 (퀴즈|투표)를 시작하지 않았습니다/).waitFor();await viewer.getByRole('heading',{name:other.title,exact:true}).waitFor();}
    }
    assert.deepEqual(errors,[]); console.log('PASS: desktop and mobile draft choices, no write on review, single joint start, independent start, stale intent refused without fallback, public viewer verified');
  } finally {try{await browser?.close();}finally{await f.close();}}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
