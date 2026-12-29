'use strict';
// axe reads the screen, not the slide pictures: a slide is the report document in the owner's template colours (기획안 p87~104).
// Synthetic source data only. The real API creates the frozen report;
// browser download and print verify what each output actually contains.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { floorplanPng } = require('../tests/helpers/floorplan-image.cjs');
const { atStep, closeStep, pickMenu, printedDeckText, reportBar, settleLayout } = require('./ui-journey-helpers.cjs');
async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'report-export-scope');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser;
  try {
    const api = `${f.harness.baseUrl}/api/events/${f.eventId}`;
    const command = async (name, payload, bearer) => {
      const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
        method:'POST', ...(bearer ? { bearer } : { cookie:f.manager.cookie }), body:{commandId:crypto.randomUUID(),command:name,payload},
      });
      assert.ok(response.status === 200 || response.status === 201, `${name} must succeed`);
      return response.json;
    };
    const upload = await fetch(`${api}/files?name=synthetic.png&commandId=${crypto.randomUUID()}`, {method:'POST',headers:{cookie:f.manager.cookie,'content-type':'image/png'},body:floorplanPng()});
    assert.equal(upload.status,201); const {file}=await upload.json();
    const workspace=(await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1',[f.eventId])).rows[0].payload;
    const person=workspace.participants.find((item)=>item.status==='APPROVED'&&!item.revoked);
    await command('event.features',{features:['photo']});
    const caption='합성 비표시 사진 설명';
    const {photo}=await command('photo.submit',{image:file,caption},person.ticket);
    await command('photo.moderate',{id:photo.id,status:'APPROVED'});
    const {report}=await command('report.create',{title:'합성 요약 보고서',sections:['overview']});
    assert.equal(report.snapshot.photos[0].caption,caption);
    browser=await launchBrowser(); const ctx=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true,reducedMotion:'reduce'});
    await ctx.addCookies([{...cookieForContext(f,'manager'),url:f.baseUrl}]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',(error)=>errors.push(error.message));
    await ctx.addInitScript(()=>{window.print=()=>{window.__printed=true;};});
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/reports#report-${report.id}`,{waitUntil:'networkidle'});
    await page.locator('#report-detail').waitFor();
    assert.equal(await page.locator('#report-title').inputValue(),'합성 요약 보고서');
    assert.equal(await page.locator('#report-detail').getByText(caption).count(),0,'attendee photo is absent from the viewed report');
    // 원본 데이터는 ⋯ 안의 「보고서 설정」에 있다.
    await pickMenu(reportBar(page),'보고서 설정');
    const settings=await atStep(page,'settings');
    const [download]=await Promise.all([page.waitForEvent('download'),settings.getByRole('button',{name:'원본 데이터 저장',exact:true}).click()]);
    await closeStep(page);
    const raw=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
    assert.equal(raw.snapshot.photos[0].caption,caption,'original data file retains the unshown photo metadata');
    assert.equal((await printedDeckText(page)).includes(caption),false,'print omits the unshown photo');
    const deck=await ctx.newPage();
    await deck.goto(`${f.baseUrl}/console/events/${f.eventId}/reports/${report.id}/slides`,{waitUntil:'networkidle'});
    await deck.locator('[data-slide]').first().waitFor();
    const pdf = await deck.pdf({ path:path.join(out,'deck.pdf'), preferCSSPageSize:true, printBackground:true });
    assert.ok(pdf.length > 1000 && pdf.subarray(0,4).toString() === '%PDF', 'browser produced a PDF from the print view');
    await deck.close();
    for(const width of [320,390,1280]){
      await page.setViewportSize({width,height:900});
      await settleLayout(page);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`overflow at ${width}`);
      await page.evaluate(axeSource);
      assert.deepEqual(await page.evaluate(async()=>(await window.axe.run({ exclude: [['[data-slide-frame]']] })).violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id)),[]);
      if(width!==320) await page.screenshot({path:path.join(out,`scope-${width}.png`),fullPage:true});
    }
    assert.deepEqual(errors,[]);
    console.log('Report export scope audit passed');
  } finally {if(browser)await browser.close();await f.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1});
