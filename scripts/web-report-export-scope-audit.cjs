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
const { PAGE_NUMBER, bullet, deckFile, line, run, words } = require('../tests/helpers/deck-file.cjs');
const { floorplanPng } = require('../tests/helpers/floorplan-image.cjs');
const { atStep, closeStep, pickMenu, pressStep, printedDeckText, reportBar, settleLayout } = require('./ui-journey-helpers.cjs');

const DECK = { name:'합성 결과.pptx', mimeType:'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
/** 「슬라이드 추가」 → 「가지고 있는 PPT·그림」 → 쪽을 보여 주는 창까지. */
async function pickDeck(page, buffer) {
  await page.getByRole('button',{name:'슬라이드 추가',exact:true}).first().click();
  const ask = await atStep(page,'add');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), ask.locator('[data-choice="files"]').click()]);
  await chooser.setFiles({...DECK,buffer});
  return atStep(page,'pages',60000);
}
async function placeDeck(page, where) {
  await pressStep(page,'pages','다음');
  await (await atStep(page,'where')).locator(`[data-choice="${where}"]`).click();
  await page.locator('[data-step-dialog]').waitFor({state:'detached',timeout:60000});
}

const railOf = (page) => page.getByRole('navigation',{name:'슬라이드 목록'}).getByRole('listitem');
const stageOf = (page) => page.locator('section[aria-label*="쪽 "]');
const workspaceOf = async (f) => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1',[f.eventId])).rows[0].payload;

// 표지의 로고 칸은 낮다. 그래도 회색 칸에 적힌 글은 잘리지 않고, 「사진 올리기」는 늘 보인다.
async function wordsStayInTheirCells(page) {
  const size = page.viewportSize();
  await railOf(page).first().getByRole('button').first().click();
  for (const width of [1440,1280,1024]) {
    await page.setViewportSize({width,height:900}); await settleLayout(page);
    const cells = await stageOf(page).locator('[data-press]').evaluateAll((all) => all.map((cell) => {
      const box = cell.getBoundingClientRect(), shown = [...cell.children].map((line) => [line.textContent, line.getBoundingClientRect()]).filter(([,at]) => at.height>0);
      return { says:shown.map(([text]) => text).filter(Boolean), cut:shown.filter(([,at]) => at.top<box.top-1 || at.bottom>box.bottom+1).map(([text]) => text || 'icon') };
    }));
    assert.ok(cells.length>0 && cells.every((cell) => cell.cut.length===0 && cell.says.includes('사진 올리기')),`the words of an empty photo box at ${width}: ${JSON.stringify(cells)}`);
  }
  await page.setViewportSize(size); await settleLayout(page);
}

// 2026-12-30 owner: 회색 사진 칸은 누르면 바로 파일을 고르고 사진은 누른 그 칸에 들어간다. Del은 고른 것을, 고른 것이 없으면 지금 쪽을 지운다.
async function pressToFillAndDelete(page, f) {
  const slides = railOf(page), cells = stageOf(page).locator('[data-kind="image"][data-edit]');
  const open = (name) => slides.filter({hasText:name}).first().getByRole('button').first().click();
  const choose = async (press) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'),press()]);
    await chooser.setFiles({name:'synthetic.png',mimeType:'image/png',buffer:floorplanPng()});
  };
  const known = (await workspaceOf(f)).evidencePhotos?.length ?? 0;
  // 첫 그림이 늦게 와도, 그사이 다른 칸에 올린 그림 때문에 버려지지 않는다.
  let release; const late = new Promise((resolve) => { release = resolve; }); let held = false;
  const files = /\/files\/[^?]+$/;
  await page.route(files, async (route) => { if (route.request().method()==='GET' && !held) { held = true; await late; } await route.continue(); });
  await open('메인 무대');
  await choose(() => cells.nth(1).click());
  await cells.nth(1).getByText('이미지를 불러오는 중').waitFor();
  await choose(() => page.getByRole('button',{name:'사진',exact:true}).click());
  await cells.nth(0).locator('img').waitFor();
  release();
  await cells.nth(1).locator('img').waitFor();
  await page.unroute(files);
  assert.deepEqual(await cells.evaluateAll((all) => all.map((cell) => cell.textContent.includes('사진 올리기'))),[false,false,true,true,false],'the pressed box, then the first empty one');
  // 그 구역의 현장 사진으로 남는다. 구역이 없는 쪽의 그림은 현장 사진이 아니다.
  await open('키 비주얼');
  await choose(() => cells.nth(0).click());
  await cells.nth(0).locator('img').waitFor();
  assert.deepEqual((await workspaceOf(f)).evidencePhotos.slice(known).map((photo) => photo.section),['STAGE','STAGE']);

  await open('메인 무대');
  const texts = stageOf(page).locator('[data-kind="text"]'), many = await texts.count();
  await texts.nth(1).click();
  await page.getByRole('complementary').getByRole('button',{name:'맨 앞',exact:true}).focus();
  await page.keyboard.press('Delete');
  await texts.nth(many-1).waitFor({state:'detached'});
  await page.keyboard.press('Control+z');
  await texts.nth(many-1).waitFor();
  await texts.nth(1).click();
  await page.getByRole('textbox',{name:'내용'}).press('Delete');
  assert.equal(await texts.count(),many,'inside the words, Delete belongs to the words');

  const pages = await slides.count();
  await open('키 비주얼');
  await page.keyboard.press('Delete');
  await (await atStep(page,'confirm')).getByRole('heading',{name:/^3쪽 키 비주얼 슬라이드를 지울까요\?$/}).waitFor();
  await page.keyboard.press('Delete');
  await pressStep(page,'confirm','지우기');
  await slides.nth(pages-1).waitFor({state:'detached'});
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-current')==='true');
  await page.keyboard.press('Control+z');
  await slides.nth(pages-1).waitFor();
  assert.equal(await slides.count(),pages);
  await slides.first().getByRole('button').first().click();
}

// 2026-12-30 owner: 칸은 그대로 두고 칸 안의 사진만 끌고 키워 보일 곳을 고른다. 움직이는 중의 되돌리기는 그 움직임 하나만 되돌린다.
async function movePhotoInItsCell(page) {
  await railOf(page).filter({hasText:'메인 무대'}).first().getByRole('button').first().click();
  const cells = stageOf(page).locator('[data-kind="image"][data-edit]'), cell = cells.nth(1), mover = page.locator('[data-photo-mover]'), bar = page.locator('[data-photo-bar]');
  const look = () => cell.locator('img').evaluate((img) => ({ src:img.src, at:img.style.objectPosition, big:img.style.transform }));
  const frame = () => cell.evaluate((node) => [node.style.left,node.style.top,node.style.width,node.style.height].join(' '));
  const drag = async (dx,dy) => { const box = await page.locator('[data-moving-cell]').boundingBox(), x = box.x+box.width/2, y = box.y+box.height/2; await page.mouse.move(x,y); await page.mouse.down(); await page.mouse.move(x+dx,y+dy,{steps:4}); await page.mouse.up(); };
  const enlarge = async () => { await page.locator('[data-moving-photo]').waitFor(); for (let i=0;i<4;i+=1) await bar.getByRole('button',{name:'사진 크게',exact:true}).click(); };
  const before = await look(), place = await frame();
  assert.deepEqual([before.at,before.big],['',''],'a new photo shows its middle');
  await cell.click();
  await bar.getByRole('button',{name:'사진 움직이기',exact:true}).click();
  await enlarge(); await drag(0,-30);
  const moved = await look();
  assert.equal(moved.big,'scale(1.4)'); assert.ok(Number(moved.at.split(' ')[1].slice(0,-1))>50,'dragging up shows the lower part');
  await page.keyboard.press('Control+z');
  await mover.waitFor({state:'detached'});
  assert.deepEqual(await look(),before,'undo while moving puts this photo back and nothing else');
  await cell.dblclick(); await enlarge(); await drag(0,-30);
  await bar.getByRole('button',{name:'완료',exact:true}).click();
  assert.deepEqual([await look(),await frame()],[moved,place],'the cell stays where it was');
  await page.waitForFunction((node) => node.contains(document.activeElement),await cell.elementHandle());
  await page.keyboard.press('Control+z');
  assert.deepEqual(await look(),before,'one move is one undo step');
  await page.keyboard.press('Control+Shift+z');
  assert.deepEqual(await look(),moved);
  // 움직이는 사진 위에 떨어뜨린 파일은 그 사진을 바꾼다. 빈 칸으로 새지 않고, 새 사진은 가운데부터 보인다.
  await cell.dblclick(); await mover.waitFor();
  const file = await page.evaluateHandle((data) => { const bag = new DataTransfer(); bag.items.add(new File([Uint8Array.from(atob(data),(letter) => letter.charCodeAt(0))],'dropped.png',{type:'image/png'})); return bag; },floorplanPng().toString('base64'));
  await mover.dispatchEvent('drop',{dataTransfer:file});
  await mover.waitFor({state:'detached'});
  await page.waitForFunction(([node,src]) => { const img = node.querySelector('img'); return Boolean(img) && img.src!==src; },[await cell.elementHandle(),before.src]);
  const dropped = await look();
  assert.deepEqual([dropped.at,dropped.big],['','']);
  assert.deepEqual(await cells.evaluateAll((all) => all.map((item) => item.textContent.includes('사진 올리기'))),[false,false,true,true,false],'the empty cells stay empty');
  await railOf(page).first().getByRole('button').first().click();
}

// 2026-12-30 owner: 가지고 있는 PPT를 보고서에 올려 글을 고친다. 합성 PPT 하나를 올리고, 고치고, 저장하고, PDF로 뽑는 데까지 해 본다.
async function uploadedDeckKeepsItsWords(page, f, reportId, axe) {
  const slides = railOf(page);
  const before = await slides.count();
  const pages = await pickDeck(page, deckFile([
    { shapes: words(2,[60,40,600,50],line(run('합성 결과 요약',28,true)),{title:true}) + words(3,[60,120,500,40],line(run('신청 482명',20),run(' · 입장 431명',20)))
      + words(4,[700,200,160,40],line(run('돌린 글',20)),{turn:90}) + words(5,[840,490,80,30],line(PAGE_NUMBER)) + words(6,[60,200,500,40],bullet(run('\t탭으로 벌린 줄',20))) },
    { shapes: words(2,[60,40,600,50],line(run('숨긴 쪽',28)),{title:true}), hidden:true },
    { shapes: words(2,[60,40,600,50],line(run('빼는 쪽',28)),{title:true}) },
  ],{ master:words(9,[60,490,80,30],line(PAGE_NUMBER)) }));
  assert.equal(await pages.getByRole('checkbox').count(),2,'a page hidden in PowerPoint is not offered');
  await pages.getByRole('checkbox',{name:/^2쪽/}).uncheck();
  await pages.getByRole('heading',{name:'이 1쪽을 보고서에 넣을까요?'}).waitFor();
  assert.deepEqual(await axe(),[]);
  await placeDeck(page,'after');
  assert.equal(await slides.count(),before+1);
  assert.equal(await slides.nth(1).getByRole('button').first().getAttribute('aria-current'),'true','the added page is the one on the table');
  assert.match(await slides.nth(1).innerText(),/합성 결과 요약\s*$/,'called by its own title');

  // 떼어 낸 글은 바탕 그림에서 빠져 있다. 남아 있으면 고친 글 밑에 옛 글이 비친다.
  const ink = await page.locator('[data-mode="edit"] img').first().evaluate((image) => {
    const pen = Object.assign(document.createElement('canvas'),{width:960,height:540}).getContext('2d');
    pen.drawImage(image,0,0,960,540);
    const dark = (...area) => pen.getImageData(...area).data.filter((value,at)=>at%4===0&&value<160).length;
    return { words:dark(50,30,620,140), number:dark(830,480,100,50), turned:dark(730,130,100,180) };
  });
  assert.deepEqual([ink.words,ink.number],[0,0]); assert.ok(ink.turned>50,'and what cannot be a text box is still there');

  // 두 조각으로 나뉘어 있던 한 줄이 글상자 하나다. 바로 고친다.
  await page.getByRole('button',{name:/^글상자: 신청 482명 · 입장 431명$/}).click();
  await page.getByRole('textbox',{name:'내용'}).fill('신청 482명 · 입장 445명');
  await page.getByRole('button',{name:'수정 저장',exact:true}).click();
  await reportBar(page).getByText('저장됨',{exact:true}).waitFor();
  const saved = (await workspaceOf(f)).reports.find((item)=>item.id===reportId).slides[1];
  const [picture,...texts] = saved.elements;
  assert.deepEqual(texts.map((item)=>item.text),['{{page}}','합성 결과 요약','신청 482명 · 입장 445명','{{page}}','•','탭으로 벌린 줄'],'the turned words stay in the picture, and a number from the slide master is a number too');
  const { rows:[file] } = await f.harness.database.query('SELECT content_type, width_px, height_px FROM stored_files WHERE id=$1 AND event_id=$2',[picture.imageRef.fileId,f.eventId]);
  assert.match(file.content_type,/^image\//); assert.ok(Math.abs(file.width_px/file.height_px-16/9)<0.01,'the page itself is stored as one picture');
  const printed = await printedDeckText(page);
  assert.match(printed,/2\s*합성 결과 요약\s*신청 482명 · 입장 445명\s*2/,'the PDF has the new words, and the number of the place the page now has');
  assert.doesNotMatch(printed,/431명|빼는 쪽|숨긴 쪽/);

  // 올린 쪽은 어디를 눌러도 바탕 그림이 골라진다. Del은 그 그림이 아니라 쪽을 지울지 묻고, 그림만 지우는 길도 준다.
  const elements = stageOf(page).locator('[data-el-id]'), all = await elements.count();
  const sheet = stageOf(page).locator('[data-mode="edit"]'), {width,height} = await sheet.boundingBox();
  await sheet.click({position:{x:width*0.5,y:height*0.7}});
  await page.keyboard.press('Delete');
  await pressStep(page,'confirm','바탕 그림만 지우기');
  await elements.nth(all-1).waitFor({state:'detached'});
  assert.equal(await slides.count(),before+1);
  await page.keyboard.press('Control+z');
  await elements.nth(all-1).waitFor();

  // 통째로 바꾸고 저장한 뒤에도 되돌리면 슬라이드와 문서 비율이 함께 돌아오고, 다시 실행하면 함께 간다.
  await pickDeck(page, deckFile([{shapes:words(2,[60,40,500,50],line(run('옛 비율',28)),{title:true})}],{width:720}));
  await placeDeck(page,'swap');
  assert.equal(await slides.count(),1);
  await page.getByRole('radio',{name:'표준형 4:3',checked:true}).waitFor();
  await page.getByRole('button',{name:'수정 저장',exact:true}).click();
  await reportBar(page).getByText('저장됨',{exact:true}).waitFor();
  for (const [step,shape,count] of [['되돌리기','가로형 16:9',before+1],['다시 실행','표준형 4:3',1],['되돌리기','가로형 16:9',before+1]]) {
    await page.getByRole('button',{name:step,exact:true}).click();
    await page.getByRole('radio',{name:shape,checked:true}).waitFor();
    assert.equal(await slides.count(),count);
  }
}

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
    await wordsStayInTheirCells(page);
    await pressToFillAndDelete(page,f);
    await movePhotoInItsCell(page);
    await uploadedDeckKeepsItsWords(page,f,report.id,()=>page.evaluate(async()=>(await window.axe.run('[data-step-dialog]',{exclude:[['[data-slide-frame]']]})).violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id)));
    assert.deepEqual(errors,[]);
    console.log('Report export scope audit passed');
  } finally {if(browser)await browser.close();await f.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1});
