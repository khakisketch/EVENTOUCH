'use strict';
const { atStep, chooseRadio, openMessagePanel, openProgram, openRecipientList, pressStep, settleAnimations, settleConsoleLanding, settleLayout, waitForStep } = require('./ui-journey-helpers.cjs');
const { openPerson } = require('./roster-filter-helpers.cjs');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { startAuditFixture } = require('./audit-fixture.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { extendFixtureSeed } = require('./web-console-audit.cjs');
const { prepareCaptureDir, defaultCaptureDir, runStamp } = require('./capture-dir.cjs');
const out = process.env.EVENTOUCH_CAPTURE_ROOT ? path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'ui') : defaultCaptureDir(`ui-${runStamp()}`);
const axeSource = require('axe-core').source;
const checks = [];
const check = (name, condition, detail) => { assert.ok(condition, detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`); checks.push(name); };
(async () => {
  prepareCaptureDir(out);
  const f = await startAuditFixture(); let browser;
  try {
    const seed = await extendFixtureSeed(f);
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1440, height: 1024 }, locale: 'ko-KR' });
    await context.addCookies([{ name: 'etko_session', value: decodeURIComponent(seed.ownerCookie.slice('etko_session='.length)), url: f.baseUrl }]);
    const page = await context.newPage(); const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const base = `${f.baseUrl}/console/events/${f.eventId}`;
    const a11y = async (p, name) => {
      // Colour contrast is sampled mid-transition (saved toasts, dialogs) unless the page has settled first.
      await settleLayout(p);
      await p.evaluate(axeSource);
      const findings = await p.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa'] } })).violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`));
      check(`${name}: no blocking accessibility findings ${JSON.stringify(findings)}`, findings.length === 0);
    };
    // 새 행사는 한 화면에 하나만 묻는다: 첫 화면에는 이름 칸 하나와 「다음」뿐이고, 어느 크기에서도 바로 닿는다.
    // AF1: the first /console visit of a tab opens the sole LIVE event's overview; pass that landing once, later visits show the list.
    await settleConsoleLanding(page, f.baseUrl);
    const openNewEvent = async () => {
      await page.goto(`${f.baseUrl}/console`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '새 행사 만들기', exact: true }).click();
      const step = await atStep(page, 'name');
      await settleAnimations(page); // measure after the open animation settles (it scales the box mid-flight)
      return step;
    };
    for (const size of [{ width: 1280, height: 900 }, { width: 1280, height: 600 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
      const name = `${size.width}x${size.height}`;
      await page.setViewportSize(size);
      const step = await openNewEvent();
      check(`a new event starts with one question at ${name}`, await step.locator('input:visible, select:visible, textarea:visible').count() === 1 && await step.getByLabel('행사 이름', { exact: true }).evaluate((el) => el === document.activeElement));
      check(`its field and button are directly reachable at ${name}`, await step.locator('input:visible, button[type="submit"]').evaluateAll((elements) => elements.length === 2 && elements.every((el) => {
        const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return b.y >= 0 && b.bottom <= innerHeight && b.height >= 43.5 && (hit === el || el.contains(hit));
      })));
      await a11y(page, `new event ${name}`);
      await page.screenshot({ path: path.join(out, `event-create-${name}.png`) });
      await page.keyboard.press('Escape');
      await step.waitFor({ state: 'detached' });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const create = await openNewEvent();
    await create.getByLabel('행사 이름', { exact: true }).fill('이름과 날짜만 적은 합성 행사');
    await page.keyboard.press('Enter');
    await (await atStep(page, 'date')).getByLabel('행사 날짜', { exact: true }).fill('2027-04-12');
    await pressStep(page, 'date', '다음');
    await (await atStep(page, 'time')).locator('[data-choice="full"]').click();
    if (await waitForStep(page, ['client', 'review']) === 'client') await pressStep(page, 'client', '고객사 없이 만들기');
    await pressStep(page, 'review', '행사 만들기');
    await (await atStep(page, 'ask', 20000)).locator('[data-choice="later"]').click();
    await page.waitForURL(/\/console\/events\/[^/?#]+$/);
    const minimalId = new URL(page.url()).pathname.split('/').pop();
    const saved = (await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [minimalId])).rows[0]?.payload;
    check('name, date and hours are enough to make the real event', saved?.name === '이름과 날짜만 적은 합성 행사' && saved.date === '2027-04-12' && saved.start === '09:00' && saved.end === '18:00' && saved.capacity === 0 && saved.stage === 'DRAFT' && Boolean(saved.slug));
    const { registrationOpen } = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [minimalId])).rows[0].payload;
    check('「나중에」 leaves applications closed', registrationOpen !== true);

    // ---- 참가자 상세: 가운데 창, 초점, 명찰 인쇄 ----
    await page.setViewportSize({ width: 1440, height: 1024 });
    await page.goto(`${base}/participants`, { waitUntil: 'networkidle' });
    const trigger = page.locator('button[data-roster-detail]').first();
    const rowName = (await trigger.locator('strong').innerText()).trim();
    const panel = await openPerson(page, rowName);
    await settleAnimations(page);
    check('the detail is a modal window', await panel.evaluate((el) => el.closest('[aria-modal="true"]') !== null));
    check('the page behind does not scroll', await page.evaluate(() => document.body.style.overflow === 'hidden'));
    const box = await panel.boundingBox();
    check('it opens in the middle', Boolean(box) && Math.abs(box.x + box.width / 2 - 720) < 2 && Math.abs(box.y + box.height / 2 - 512) < 2, box);
    await a11y(page, 'desktop detail');
    await page.screenshot({ path: path.join(out, 'roster-desktop.png') });
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    await page.waitForFunction((el) => el === document.activeElement, await trigger.elementHandle());
    check('Escape returns to the row it came from', true);
    await page.setViewportSize({ width: 390, height: 844 });
    const card = page.locator('button[data-roster-detail]').first();
    await card.waitFor();
    await openPerson(page, rowName);
    await settleAnimations(page);
    const edges = () => panel.evaluate((el) => {
      const stops = [...el.querySelectorAll('button, a[href], input, select, textarea, [tabindex="0"]')].filter((node) => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length);
      return { first: document.activeElement === stops[0], last: document.activeElement === stops.at(-1), size: stops.length };
    });
    const closeDetail = panel.locator('[data-dialog-close]');
    await closeDetail.focus();
    check('the ✕ is the first stop of the phone detail', (await edges()).first, await edges());
    await page.keyboard.press('Shift+Tab');
    check('going back from it wraps to the last stop', (await edges()).last, await edges());
    await page.keyboard.press('Tab');
    check('and forward to the first again', (await edges()).first, await edges());
    const printButton = panel.getByRole('button', { name: '명찰 인쇄', exact: true });
    await printButton.focus();
    await page.keyboard.press('Enter');
    const printDialog = page.getByRole('dialog', { name: `${rowName}님 명찰 인쇄`, exact: true });
    const paper = printDialog.getByLabel('용지 규격', { exact: true });
    await paper.waitFor();
    await settleAnimations(page);
    let paperFocused = await paper.evaluate((el) => el === document.activeElement);
    for (let turn = 0; turn < 6 && !paperFocused; turn += 1) { await page.keyboard.press('Tab'); paperFocused = await paper.evaluate((el) => el === document.activeElement); }
    check('the paper choice is reachable with Tab in the print window', paperFocused);
    await a11y(page, 'phone print window');
    await page.keyboard.press('Escape');
    await printDialog.waitFor({ state: 'detached' });
    check('closing the print window returns to its button', await printButton.evaluate((el) => el === document.activeElement));
    await a11y(page, 'phone detail');
    await page.screenshot({ path: path.join(out, 'roster-phone.png') });
    await closeDetail.click();
    await panel.waitFor({ state: 'detached' });

    // ---- 고객사 추가: 잘못 적은 것은 서버에 보내지 않는다 ----
    await page.setViewportSize({ width: 1440, height: 1024 });
    await page.goto(`${f.baseUrl}/console/clients`, { waitUntil: 'networkidle' });
    let writes = 0; page.on('request', (req) => { if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/clients') writes += 1; });
    await page.getByRole('button', { name: '고객사 추가', exact: true }).first().click();
    const first = await atStep(page, 'name');
    check('a customer without a name cannot go on', await first.getByRole('button', { name: '다음', exact: true }).isDisabled());
    await page.locator('#client-name').fill('공통 폼 검증 고객사');
    await pressStep(page, 'name', '다음');
    await pressStep(page, 'contact', '나중에 적기');
    await page.locator('#client-email').fill('invalid-email');
    await pressStep(page, 'email', '고객사 추가');
    await (await atStep(page, 'email')).getByRole('alert').getByText('이메일 주소를 다시 확인해 주세요.', { exact: true }).waitFor();
    check('a wrong email is said in place and not sent', writes === 0);
    await a11y(page, 'wrong email');
    await pressStep(page, 'email', '이메일 없이 추가');
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    await page.getByText('공통 폼 검증 고객사', { exact: true }).first().waitFor();
    check('one customer is written', writes === 1 && (await f.harness.database.query("SELECT count(*)::int AS n FROM clients WHERE payload->>'name'='공통 폼 검증 고객사'")).rows[0].n === 1);
    const pub = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
    const guest = await pub.newPage(); guest.on('pageerror', error => errors.push(error.message));
    await guest.goto(`${f.baseUrl}/login`, { waitUntil: 'networkidle' });
    await guest.locator('#login-password').fill('local-only-password');
    const show = guest.getByRole('button', { name: '비밀번호 보기', exact: true }); await show.click();
    check('password visibility keeps the typed value', await guest.locator('#login-password').getAttribute('type') === 'text' && await guest.locator('#login-password').inputValue() === 'local-only-password');
    await show.click();
    check('password returns to masked mode', await guest.locator('#login-password').getAttribute('type') === 'password');
    const workspace = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const person = workspace.participants.find(p => p.status === 'APPROVED');
    await guest.goto(`${f.baseUrl}/event/${f.slug}/engage?ticket=${encodeURIComponent(person.ticket)}`, { waitUntil: 'networkidle' });
    // 2026-12-23: the list has one row per event and an event opens on its own screen, where nothing folds; the answers
    // being typed must survive going back to the list and opening it again.
    let disclosure = await openProgram(guest, '통합 감사 만족도');
    let rating = disclosure.locator('input[type="radio"][value="5"]').first(); await rating.check();
    let comment = disclosure.locator('textarea').first(); await comment.fill('접어도 보존할 응답');
    await guest.getByRole('link', { name: '라이브 이벤트 목록으로 돌아가기', exact: true }).click();
    await guest.locator('[data-engage-row]').first().waitFor();
    disclosure = await openProgram(guest, '통합 감사 만족도');
    rating = disclosure.locator('input[type="radio"][value="5"]').first();
    comment = disclosure.locator('textarea').first();
    check('leaving the event and opening it again preserves answers', await rating.isChecked() && await comment.inputValue() === '접어도 보존할 응답');
    for (const width of [320, 390]) {
      await guest.setViewportSize({ width, height: 844 });
      const labels = disclosure.locator('fieldset').first().locator('label');
      const boxes = await labels.evaluateAll(nodes => nodes.slice(0, 5).map(el => { const r = el.getBoundingClientRect(); return { y: r.y, width: r.width, height: r.height }; }));
      check(`rating remains a single row of touch targets at ${width}`, boxes.length === 5 && boxes.every(b => b.width >= 44 && b.height >= 44 && Math.abs(b.y - boxes[0].y) < 1));
      check(`no participation overflow at ${width}`, await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await a11y(guest, 'phone participation');
    await guest.screenshot({ path: path.join(out, 'engage-phone.png') });
    // Small saved choices are native radio groups; multi-select and actions
    // keep their original meaning. Changing a draft never dispatches it.
    const choices = await context.newPage(); choices.on('pageerror', error => errors.push(error.message));
    let choiceWrites = 0;
    choices.on('request', request => { if (request.method()==='POST' && /\/api\/events\/[^/]+\/commands$/.test(new URL(request.url()).pathname)) choiceWrites++; });
    await choices.goto(`${base}/messages/compose`,{waitUntil:'networkidle'});
    // Reopened 2026-11-24 (시안 A): the recipient list is folded in the 받는 사람 panel and the channel choice lives in the 보내는 방법 panel.
    await openRecipientList(choices);
    await choices.locator('ul[aria-label="참가자 선택"] input[type="checkbox"]').first().check();
    await openMessagePanel(choices, 'how');
    const channels = choices.locator('#campaign-channel');
    check('three delivery choices (문자·사진 문자·알림톡) are visible single choices', await channels.getByRole('radio').count()===3 && await channels.locator('input:checked').count()===1);
    await choices.locator('#campaign-body').fill('채널을 바꿔도 보존할 문구');
    await channels.locator('input[value="SMS"]').focus(); await choices.keyboard.press('ArrowRight');
    // Card order is 문자 → 사진 문자 → 알림톡, so one ArrowRight from 문자 lands on 사진 문자.
    await choices.waitForFunction(()=>document.querySelector('#campaign-channel input[value="MMS"]')?.checked);
    check('radio arrow chooses one message channel', await channels.locator('input:checked').count()===1);
    await channels.focus();
    check('field error focus reaches the checked native radio', await channels.locator('input:checked').evaluate(el=>el===document.activeElement));
    await chooseRadio(choices,'campaign-channel','ALIMTALK');
    check('channel changes preserve message text', await choices.locator('#campaign-body').inputValue()==='채널을 바꿔도 보존할 문구');
    await chooseRadio(choices,'campaign-channel','SMS');
    // 2026-12-23: the three methods are one joined bar; the hint is the choice's tooltip and the length line says 단문·장문.
    check('SMS card discloses the long-message switch', (await channels.locator('label').first().getAttribute('title')).includes('장문') && (await choices.locator('#campaign-body-length').innerText()).includes('단문'));
    await a11y(choices,'message channel choices');
    await choices.screenshot({path:path.join(out,'channel-choices-desktop.png'),fullPage:true});
    await choices.setViewportSize({width:390,height:844});
    const targets = await channels.locator('label').evaluateAll(nodes=>nodes.map(el=>{const b=el.getBoundingClientRect();return{width:b.width,height:b.height}}));
    check('channel labels keep 44px touch targets', targets.every(b=>b.width>=44&&b.height>=44));
    check('message choices have no phone overflow', await choices.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await a11y(choices,'phone message choices');
    await choices.screenshot({path:path.join(out,'channel-choices-phone.png'),fullPage:true});
    // 「새 템플릿」은 쓰던 글 위에 열린다: 템플릿 설정과 같은 창이고, 닫으면 고른 사람과 글이 그대로 남는다.
    await choices.getByRole('button',{name:'새 템플릿',exact:true}).click();
    await (await atStep(choices,'way')).locator('[data-choice="ALIMTALK"]').click();
    await (await atStep(choices,'start')).locator('[data-choice="given"]').click();
    await (await atStep(choices,'id')).getByLabel('승인받은 템플릿 ID',{exact:true}).waitFor();
    check('the template window asks for the ID only when it is already approved', true);
    await a11y(choices,'template window over a draft');
    await choices.keyboard.press('Escape');
    await choices.locator('[data-step-dialog]').waitFor({state:'detached'}); // nothing typed yet, so it closes without asking
    check('leaving it keeps the message as it was', await choices.locator('#campaign-body').inputValue()==='채널을 바꿔도 보존할 문구' && await channels.locator('input:checked').inputValue()==='SMS');
    check('choosing channels never executes a write', choiceWrites===0);
    await choices.close();
    // 출입구를 만들다 그만두면 아무것도 저장되지 않는다. 고른 방향은 마지막 확인에 그대로 보인다.
    const ops = await context.newPage(); ops.on('pageerror',error=>errors.push(error.message));
    let gateWrites = 0;
    ops.on('request', request => { if (request.method()==='POST' && /\/commands$/.test(new URL(request.url()).pathname)) gateWrites++; });
    await ops.goto(`${base}/operations?setup=1`,{waitUntil:'networkidle'});
    await ops.locator('[data-gate-add]').click();
    await (await atStep(ops,'name')).getByRole('textbox').fill('그만둘 퇴장문');
    await pressStep(ops,'name','다음');
    await (await atStep(ops,'action')).locator('[data-choice="OUT"]').click();
    const gate = await atStep(ops,'all');
    check('the last look at a new gate shows its name and direction', /그만둘 퇴장문/.test(await gate.innerText()) && /퇴장/.test(await gate.innerText()));
    await a11y(ops,'new gate');
    await ops.keyboard.press('Escape');
    await ops.locator('[data-step-dialog]').last().getByRole('button',{name:'그만 만들기',exact:true}).click();
    await ops.locator('[data-step-dialog]').waitFor({state:'detached'});
    check('leaving a half-made gate writes nothing', gateWrites===0 && await ops.getByText('그만둘 퇴장문').count()===0);
    // The settings that do fold on the old number page (럭키번호 범위 설정) start open (2026-12-22, owner). The indicator is one chevron that turns over between open and closed (globals.css).
    await ops.goto(`${base}/draws#draws-lucky`,{waitUntil:'networkidle'});
    const foldSummary=ops.locator('#draws-lucky-range-setup > summary[data-disclosure-indicator]');
    await foldSummary.waitFor();
    const chevron = () => foldSummary.evaluate(el=>{const style=getComputedStyle(el,'::after');return{open:el.parentElement.open,drawn:parseFloat(style.borderRightWidth)>0&&parseFloat(style.width)>0,transform:style.transform};});
    const initialState = await chevron();
    check('operational settings advertise their open state', initialState.open && initialState.drawn);
    await foldSummary.focus(); await ops.keyboard.press('Enter');
    const closedState = await chevron();
    check('operational settings close with the keyboard and show their state', !closedState.open && closedState.drawn && closedState.transform !== initialState.transform);
    await ops.close();
    const draw = await context.newPage(); draw.on('pageerror',error=>errors.push(error.message));
    // Draws is master-detail now: deep-link the program so its detail card is the selected one,
    // and "결과 공개 허용" is a switch inside that card.
    const drawProgramId = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1',[f.eventId])).rows[0].payload.drawPrograms.find(p=>p.name==='통합 감사 럭키드로우 프로그램').id;
    await draw.goto(`${base}/draws#draw-program-${encodeURIComponent(drawProgramId)}`,{waitUntil:'networkidle'});
    const unpublished = draw.locator('section[id^="draw-program-"]').filter({hasText:'통합 감사 럭키드로우 프로그램'});
    const publishEmpty = unpublished.getByRole('switch',{name:'결과 공개 허용',exact:true});
    check('an open unpublished draw without winners offers a recovery action', await publishEmpty.isVisible() && await unpublished.getByRole('button',{name:'화면 없이 1명 바로 뽑기',exact:true}).isDisabled());
    await publishEmpty.focus(); await draw.keyboard.press('Space');
    let review = draw.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
    check('publishing future results explains the effect before confirmation', await review.getByText(/지금 추첨이 실행되지는 않습니다/).isVisible());
    await review.getByRole('button',{name:'취소',exact:true}).focus(); await draw.keyboard.press('Enter');
    await draw.waitForFunction(el=>document.activeElement===el,await publishEmpty.elementHandle());
    check('cancelling an inline confirmation returns keyboard focus to its action', await publishEmpty.evaluate(el=>document.activeElement===el));
    let drawState = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1',[f.eventId])).rows[0].payload.drawPrograms.find(p=>p.name==='통합 감사 럭키드로우 프로그램');
    check('cancelling publication does not change or run the draw', drawState.published===false && drawState.winners.length===0);
    await publishEmpty.click(); review=draw.locator('[role="alertdialog"], [role="group"][aria-label="실행 확인"]');
    await review.getByRole('button',{name:'공개 허용',exact:true}).click();
    await draw.getByText('럭키드로우 결과를 공개했습니다.',{exact:true}).waitFor();
    drawState = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1',[f.eventId])).rows[0].payload.drawPrograms.find(p=>p.name==='통합 감사 럭키드로우 프로그램');
    check('confirming publication persists without drawing anyone', drawState.published===true && drawState.winners.length===0);
    // The success notice can render before the subsequent bootstrap refresh
    // clears the busy gate. Wait for this program's real button to unlock;
    // the database assertion above still proves publication and no draw.
    await draw.waitForFunction(() => [...document.querySelectorAll('section[id^="draw-program-"]')].some(row =>
      row.textContent.includes('통합 감사 럭키드로우 프로그램') && [...row.querySelectorAll('button')].some(button =>
        button.textContent.trim() === '화면 없이 1명 바로 뽑기' && !button.disabled)));
    check('confirming publication enables ordinary drawing', await unpublished.getByRole('button',{name:'화면 없이 1명 바로 뽑기',exact:true}).isEnabled());
    const moduleUpdate = await f.helpers.requestJson(f.harness.baseUrl,`/api/events/${f.eventId}/commands`,{method:'POST',cookie:f.manager.cookie,body:{commandId:require('node:crypto').randomUUID(),command:'module.status',payload:{id:drawState.moduleId,status:'DRAFT'}}});
    assert.equal(moduleUpdate.status,200,'fixture module can be made private');
    await draw.reload({waitUntil:'networkidle'});
    // 2026-12-22 (owner): the stage run happens on 라이브 이벤트 현황; this screen links there and keeps the ordinary draw.
    check('private stage only blocks stage execution, not ordinary drawing', await unpublished.getByRole('button',{name:'화면 없이 1명 바로 뽑기',exact:true}).isEnabled() && await unpublished.getByRole('link',{name:'라이브 이벤트 현황에서 실행',exact:true}).count()===1);
    check('stage-only blocker is labeled for the stage action', await unpublished.getByText(/무대 터치 실행 전제:.*무대 프로그램 공개 필요/).isVisible() && await unpublished.locator('[id^="run-blockers-"]').count()===0);
    // Program settings open in a dialog from the detail card's 설정 수정 action.
    await unpublished.getByRole('button',{name:'설정 수정',exact:true}).click();
    await chooseRadio(draw,'draws-program-eligibility','COMPANY'); await chooseRadio(draw,'draws-program-overlap','PROGRAM');
    check('draw unit and overlap retain their exact draft values', await draw.locator('#draws-program-eligibility input:checked').inputValue()==='COMPANY' && await draw.locator('#draws-program-overlap input:checked').inputValue()==='PROGRAM');
    await a11y(draw,'draw saved choices'); await draw.close();
    const list = await context.newPage(); list.on('pageerror',error=>errors.push(error.message));
    for (const width of [390,320]) {
      await list.setViewportSize({width,height:844});
      await list.goto(`${base}/programs`,{waitUntil:'networkidle'});
      const createButton=list.getByRole('link',{name:'이벤트 만들기',exact:true});
      const refreshButton=list.getByRole('button',{name:'새로고침',exact:true});
      const pair=await Promise.all([createButton.boundingBox(),refreshButton.boundingBox()]);
      check(`program actions share a touch-sized row at ${width}`, pair.every(b=>b && b.height>=44) && Math.abs(pair[0].y-pair[1].y)<1);
      // The search and status filter only exist once a list is long (more than 8 items) or filtered,
      // so the fixture's short list has no toolbar to measure; web-programs-composition pins it.
      check(`program list does not overflow at ${width}`, await list.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await list.setViewportSize({width:390,height:844});
    await list.goto(`${base}/participants`,{waitUntil:'networkidle'});
    await list.getByRole('button',{name:'참가자 추가',exact:true}).click();
    const manual=list.getByRole('dialog',{name:'참가자 추가'});
    await manual.evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>undefined)))); // measure after the open animation settles
    const fieldGeometry=await Promise.all([manual.locator('#participant-add-name').boundingBox(),manual.locator('label[for="participant-add-phone"]').boundingBox()]);
    check('manual registration leaves room between a focused field and the next label', fieldGeometry.every(Boolean) && fieldGeometry[1].y-(fieldGeometry[0].y+fieldGeometry[0].height)>=8);
    // A short label like "등록" must still be a comfortable touch target on a phone.
    const action=await manual.locator('button[form="participant-add-form"]').boundingBox();
    check('manual registration action is usable across the phone dialog', Boolean(action) && action.width>=88 && action.height>=44);
    check('manual registration mode has one selected native choice', await manual.locator('#participant-add-type input:checked').count()===1);
    await chooseRadio(manual,'participant-add-type','PRE');
    await manual.locator('#participant-add-name').fill('응답 유실 수동 참가자');
    await manual.locator('#participant-add-phone').fill('01078654321');
    const createAttempts=[];
    await list.route('**/api/events/*/commands',async route=>{
      const body=route.request().postDataJSON();
      if(route.request().method()!=='POST'||body?.command!=='participant.create') return route.continue();
      createAttempts.push(body);
      if(createAttempts.length===2) return route.fulfill({status:429,contentType:'application/json',body:'{"error":"fixture retry limited"}'});
      if(createAttempts.length===3) return route.fulfill({status:200,contentType:'application/json',body:'{}'});
      if(createAttempts.length>3) return route.continue();
      const actual=await route.fetch(); assert.ok(actual.ok(),'manual create really commits before the response is lost');
      return route.fulfill({status:502,contentType:'application/json',body:'{"error":"fixture response lost"}'});
    });
    await manual.getByRole('button',{name:'등록',exact:true}).click();
    await manual.getByRole('alert').filter({hasText:'같은 내용으로 다시 시도'}).waitFor();
    check('uncertain manual registration locks all inputs and offers the same retry', await manual.locator('#participant-add-name').isDisabled() && await manual.locator('#participant-add-type input').first().isDisabled() && await manual.getByRole('button',{name:'다시 확인하기',exact:true}).isEnabled());
    await list.keyboard.press('Escape');
    await list.setViewportSize({width:1280,height:900});
    const leavePrompt=list.waitForEvent('dialog');
    const leaveClick=list.locator('[data-menu-section="home"]:visible').first().click();
    const leaveDialog=await leavePrompt;
    check('leaving warns that an uncertain registration cannot be rechecked elsewhere', leaveDialog.message().includes('등록 결과가 아직 확인되지 않았습니다'));
    await leaveDialog.dismiss(); await leaveClick;
    check('cancelling that warning keeps the original workspace', new URL(list.url()).pathname.endsWith('/participants'));
    await list.getByRole('button',{name:'참가자 추가',exact:true}).click();
    check('reopening an uncertain registration keeps its original values and warning', await manual.locator('#participant-add-name').inputValue()==='응답 유실 수동 참가자' && await manual.locator('#participant-add-type input:checked').inputValue()==='PRE' && await manual.getByRole('alert').isVisible());
    const limited=list.waitForResponse(response=>response.url().includes('/commands') && response.status()===429);
    await manual.getByRole('button',{name:'다시 확인하기',exact:true}).click();
    await limited;
    await manual.getByRole('button',{name:'다시 확인하기',exact:true}).waitFor();
    await list.waitForFunction(()=>!document.querySelector('button[form="participant-add-form"]')?.disabled);
    check('a rejected retry cannot unlock an earlier unconfirmed registration', await manual.locator('#participant-add-name').isDisabled() && await manual.getByRole('alert').filter({hasText:'같은 내용으로 다시 시도'}).isVisible());
    const emptyReply=list.waitForResponse(response=>response.url().includes('/commands') && response.status()===200);
    await manual.getByRole('button',{name:'다시 확인하기',exact:true}).click();
    await emptyReply;
    await list.waitForFunction(()=>!document.querySelector('button[form="participant-add-form"]')?.disabled);
    check('an incomplete success response also keeps the registration locked', await manual.locator('#participant-add-name').isDisabled() && await manual.getByRole('alert').filter({hasText:'같은 내용으로 다시 시도'}).isVisible());
    await manual.getByRole('button',{name:'다시 확인하기',exact:true}).click();
    await manual.waitFor({state:'detached'});
    check('manual registration always retries the exact command', createAttempts.length===4 && createAttempts.every(attempt=>JSON.stringify(attempt)===JSON.stringify(createAttempts[0])));
    const savedPeople=(await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1',[f.eventId])).rows[0].payload.participants.filter(p=>p.phone==='01078654321');
    check('lost response and retry leave one participant with the selected mode', savedPeople.length===1 && savedPeople[0].registrationType==='PRE');
    await list.unroute('**/api/events/*/commands');
    await list.close();
    check('no application runtime errors', errors.length === 0);
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ result: 'passed', checks, build: fs.readFileSync(path.join(__dirname, '../apps/web/.next/BUILD_ID'), 'utf8').trim() }, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ result: 'passed', checks: checks.length, out }));
  } finally { await browser?.close(); await f.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
