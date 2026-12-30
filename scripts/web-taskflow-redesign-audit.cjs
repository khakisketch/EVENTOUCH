'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axe = require('axe-core').source;
const { startAuditFixture } = require('./audit-fixture.cjs');
const { extendFixtureSeed } = require('./web-console-audit.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { atStep, closeDone, openSend, pickAnswer, pickPeople, pressSend, pressStep, setPractice, walkSend } = require('./ui-journey-helpers.cjs');
let stage = 'setup';
(async () => {
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'taskflow-redesign');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser, page;
  try {
    const ext = await extendFixtureSeed(f);
    browser = await launchBrowser();
    const owner = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR' });
    await owner.addCookies([{ name:'etko_session', value:decodeURIComponent(ext.ownerCookie.split('=')[1]), url:f.baseUrl }]);
    page = await owner.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let accept = false; page.on('dialog', d => accept ? d.accept() : d.dismiss());
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    const search = page.locator('#roster-search');
    const bar = page.locator('[data-selection-bar]');
    const shot = async name => page.screenshot({path:path.join(out, name)});
    const a11y = async () => {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(250); // Let token color/focus transitions settle before contrast measurement.
      await page.evaluate(axe);
      assert.deepEqual(await page.evaluate(async()=> (await window.axe.run()).violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>({id:v.id,target:v.nodes.map(n=>n.target)}))), []);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 2), 'no document overflow');
    };
    stage = 'overview';
    // 행사 홈은 지금 할 일과 사람 수만 보인다. 숫자를 나눠 보는 곳은 「통계」 한 곳이다.
    await page.goto(base); await page.locator('[data-event-home]').waitFor();
    assert.equal(await page.locator('#console-rail-nav').getByRole('link',{name:'명단 가져오기',exact:true}).count(),0);
    assert.equal(await page.locator('main').getByText('기간 분석',{exact:false}).count(),0);
    await shot('overview-1280.png'); await a11y();
    stage = 'roster direct actions and filter retention';
    await page.goto(base+'/participants');
    await page.getByRole('checkbox',{name:'감사 참가자 1 고르기',exact:true}).check();
    for (const id of ['#roster-group-selected','#roster-send-message','#roster-cancel-selected']) await bar.locator(id).waitFor();
    assert.match(await bar.locator('#roster-group-selected').innerText(),/그룹 바꾸기/);
    assert.match(await bar.locator('#roster-cancel-selected').innerText(),/신청 취소/);
    await search.fill('감사 참가자 1');
    await shot('roster-actions-1280.png'); await a11y();
    stage = 'modal file drop and guarded close';
    await page.getByRole('button',{name:'명단 가져오기',exact:true}).click();
    const modal = page.getByRole('dialog',{name:'명단 가져오기',exact:true});
    await modal.locator('input[type=file]').waitFor({state:'attached'});
    await shot('import-file-1280.png');
    const transfer = await page.evaluateHandle(()=> {
      const dt=new DataTransfer(); dt.items.add(new File(['이름,연락처,소속\n합성 드래그,01000007777,합성 기관'], 'people.csv',{type:'text/csv'})); return dt;
    });
    await modal.locator('[data-import-dropzone]').dispatchEvent('drop',{dataTransfer:transfer});
    await modal.getByRole('region',{name:'가져올 명단 확인'}).waitFor({state:'attached'});
    await shot('import-columns-1280.png');
    await modal.getByRole('status').filter({hasText:/등록할 수 있습니다/}).waitFor();
    await modal.getByRole('button',{name:'닫기',exact:true}).click();
    const quit = page.getByRole('alertdialog').filter({hasText:'가져오기를 그만둘까요?'});
    await quit.getByRole('button',{name:'계속하기',exact:true}).click();
    await quit.waitFor({state:'detached'});
    assert.equal(await modal.isVisible(),true,'canceling dismissal retains the file and mapping');
    await page.setViewportSize({width:390,height:844});
    await shot('import-modal-390.png'); await a11y();
    await page.setViewportSize({width:1280,height:900});
    await shot('import-modal-1280.png'); await a11y();
    accept=true;
    await modal.getByRole('button',{name:'닫기',exact:true}).click();
    await quit.getByRole('button',{name:'그만두기',exact:true}).click();
    await modal.waitFor({state:'hidden'});
    assert.equal(await page.getByRole('button',{name:'명단 가져오기',exact:true}).evaluate(el=>el===document.activeElement),true,'modal dismissal restores the trigger focus');
    assert.equal(await search.inputValue(),'감사 참가자 1');
    assert.equal(await page.getByRole('checkbox',{name:'감사 참가자 1 고르기',exact:true}).isChecked(),true);
    stage = 'import commit response loss and status lookup';
    await page.getByRole('button',{name:'명단 가져오기',exact:true}).click();
    await modal.locator('input[type=file]').setInputFiles({name:'people.csv',mimeType:'text/csv',buffer:Buffer.from('이름,연락처,소속\n합성 반영,01000008888,합성 기관')});
    await modal.getByRole('status').filter({hasText:/등록할 수 있습니다/}).waitFor();
    const imports=[]; let lose=true;
    await page.route('**/api/events/*/commands',async route=>{
      const body=route.request().postDataJSON();
      if(body.command!=='participant.import') return route.continue();
      imports.push(body);
      if(lose) {lose=false; const res=await route.fetch(); assert.ok(res.status()<300); return route.abort('failed');}
      return route.continue();
    });
    await modal.getByRole('button',{name:/^1명 등록$/}).click();
    await modal.getByRole('button',{name:'서버 처리 확인',exact:true}).waitFor();
    await modal.getByRole('button',{name:'서버 처리 확인',exact:true}).click();
    await modal.getByText(/^1명을 반영했습니다\./).waitFor();
    assert.equal(imports.length,1,'status lookup never reimports');
    await modal.getByRole('button',{name:'닫기',exact:true}).click();
    const read = async()=> (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1',[f.eventId])).rows[0].payload;
    assert.equal((await read()).participants.filter(p=>p.name==='합성 반영').length,1);
    stage = 'message step navigation';
    // 「메시지 보내기」는 하나씩 묻는다. 앞으로 돌아가도 답이 남고, 돌아다니는 것만으로는 아무것도 나가지 않는다.
    const sends=[];
    await page.route('**/api/events/*/commands', async route=>{
      const body=route.request().postDataJSON();
      if(!['message.create', 'message.create-reviewed', 'message.create-charset-reviewed'].includes(body.command)) return route.continue();
      assert.equal(body.payload.simulate,true);
      sends.push(body);
      // 처리는 됐지만 답을 두 번 놓친다: 화면이 스스로 한 번 더 보낸 것까지.
      if(sends.length<3) {if(sends.length===1) {const res=await route.fetch();assert.ok(res.status()<300);} return route.abort('failed');}
      return route.continue();
    });
    let listDown=false; // 목록을 읽을 수 있으면 화면이 거기서 스스로 답을 찾는다
    await page.route(/\/api\/events\/[^/]+\/bootstrap(\?.*)?$/, route=>listDown?route.fulfill({status:503,contentType:'application/json',body:'{"error":"합성 읽기 실패"}'}):route.continue());
    const step = page.locator('[data-step-dialog]');
    const back = async key => { await step.getByRole('button',{name:'이전 질문',exact:true}).click(); return atStep(page,key); };
    await page.goto(base+'/messages'); await openSend(page);
    await walkSend(page,{body:'{{이름}}님 안내입니다.'},{until:'who'});
    await pickAnswer(page,'who','pick');
    assert.equal(await (await atStep(page,'people')).getByRole('button',{name:'받을 사람을 고르세요',exact:true}).isDisabled(),true,'nobody chosen: the button says what is missing');
    await shot('message-people-1280.png'); await a11y();
    await pickPeople(page,['감사 참가자 1']); await step.getByRole('button',{name:'1명 고르기',exact:true}).click();
    await atStep(page,'when'); await back('people'); await back('who');
    assert.equal(await (await back('text')).locator('textarea').inputValue(),'[이름]님 안내입니다.','going back keeps the words');
    await step.locator('textarea').fill('');
    assert.equal(await step.getByRole('button',{name:'다음',exact:true}).isDisabled(),true,'an empty message cannot go on');
    await step.locator('textarea').fill('보존할 원문');
    stage = 'narrow layouts';
    for(const width of [390,320]) {
      await page.setViewportSize({width,height:844});
      await shot(`message-text-${width}.png`); await a11y();
    }
    await page.setViewportSize({width:1280,height:900});
    await walkSend(page,{body:'보존할 원문',who:'pick',people:['감사 참가자 1'],when:'date',date:'2099-01-10',time:'10:00'});
    await setPractice(page);
    assert.match(await step.innerText(),/감사 참가자 1[\s\S]*1월 10일/,'the last check names the person and the time');
    await shot('message-check-1280.png'); await a11y();
    assert.equal(sends.length,0,'moving around submits nothing');
    stage = 'simulated message committed response loss';
    listDown=true;
    await pressStep(page,'ok','연습 예약하기');
    await (await atStep(page,'ok')).getByRole('alert').filter({hasText:'보냈는지 확인하지 못했습니다. 「다시 시도」를 누르면 같은 요청만 다시 보내고, 두 번 나가지 않습니다.'}).waitFor();
    for (const line of [/^받는 사람/,/^보낼 때/]) assert.equal(await step.getByRole('button',{name:line}).isDisabled(),true,'the answers are frozen while the outcome is unknown');
    const made = async () => (await read()).messages.filter(m=>m.body==='보존할 원문');
    assert.equal((await made()).length,1);
    await pressSend(page,'다시 시도'); listDown=false; await closeDone(page);
    assert.equal(sends.length,3);
    assert.equal(new Set(sends.map(body=>JSON.stringify(body))).size,1,'always the very same request');
    assert.equal((await made()).length,1); assert.equal((await made())[0].status,'SCHEDULED');
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify({outcome:'passed',buildId:fs.readFileSync(path.join(__dirname,'../apps/web/.next/BUILD_ID'),'utf8').trim(),synthetic:true,overview:true,directActions:true,modalDrop:true,modalGuard:true,filterAndSelectionRetained:true,importCommittedResponseLoss:true,statusOnly:true,messageSteps:true,simulatedReservationCommittedResponseLoss:true,sameRequestRetry:true,oneMessageStored:true,backRetainsDraft:true,validationRevealsStep:true,widths:[1280,390,320],axeSeriousCritical:0},null,2),{mode:0o600});
    console.log('Task flows: overview, direct actions, guarded import/drop/recovery and message steps passed');
  }catch(e){if(page)await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});throw e;}
  finally {if(browser)await browser.close();await f.close();}
})().catch(e=>{console.error('Failed phase:',stage,e);process.exitCode=1;});
