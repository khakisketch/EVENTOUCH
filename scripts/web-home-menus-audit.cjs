'use strict';

// Synthetic operator -> real API -> PostgreSQL -> independent attendee UI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
let phase = 'setup';
async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a new private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'home-menus');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture({ loseFirstResponseFor: ['attendee.page.save'] });
  let browser;
  const errors = [];
  const pages = [];
  try {
    const { database } = fixture.harness;
    const event = (await database.query('SELECT payload FROM events WHERE id=$1', [fixture.eventId])).rows[0].payload;
    event.features = ['draw', 'poll', 'stamp', 'qa', 'venue'];
    await database.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [fixture.eventId, JSON.stringify(event)]);
    const readWorkspace = async () => (await database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [fixture.eventId])).rows[0].payload;
    const workspace = await readWorkspace();
    // One published notice, so the 공지사항 tile has something to show (and to lose when its menu switch is off).
    workspace.notices = [{ id: 'audit-notice', title: '감사 공지', body: '공지 본문', published: true, at: '2026-10-01T00:00:00.000Z' }];
    workspace.teams = [{ id: 'audit-team-a', name: '가팀', order: 1 }, { id: 'audit-team-b', name: '나팀', order: 2 }];
    workspace.modules = [
      { id: 'public-questions', type: 'qa', title: '무대 질문', status: 'OPEN', published: true },
      { id: 'public-audience', type: 'qa', title: '관객 질문', status: 'OPEN', published: true },
      { id: 'private-questions', type: 'qa', title: '미게시 질문', status: 'DRAFT', published: false },
      { id: 'disabled-survey', type: 'survey', title: '꺼진 설문', status: 'OPEN', published: true },
    ];
    const fields = { intro: '행사 소개', accent: '#E76D26', showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: true, homeStyle: { backgroundColor: '#B9DEF0', heroTitle: '보존할 행사 디자인' } };
    workspace.pageExperience = { draft: { ...fields }, published: { ...fields }, draftVersion: 1, publishedVersion: 1, publishedAt: '2026-10-01T00:00:00.000Z' };
    await database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(workspace)]);
    browser = await launchBrowser();
    const manager = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await manager.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const editor = await manager.newPage(); pages.push(editor);
    const stale = await manager.newPage(); pages.push(stale);
    const attendee = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); pages.push(attendee);
    for (const page of pages) page.on('pageerror', error => errors.push(error.message));
    await editor.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/page`, { waitUntil: 'networkidle' });
    await editor.getByRole('button', { name: '초안 저장', exact: true }).waitFor();
    await stale.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/page`, { waitUntil: 'networkidle' });
    await stale.getByRole('button', { name: /^홈 메뉴/ }).click();
    await stale.getByRole('checkbox', { name: '스탬프 투어', exact: true }).uncheck();
    await attendee.goto(`${fixture.baseUrl}/event/${fixture.slug}/home`, { waitUntil: 'networkidle' });
    const attendeeMenu = attendee.getByRole('navigation', { name: '참가 메뉴' });
    const noticeTile = root => root.locator('[data-home-tile="notice"]');
    await noticeTile(attendeeMenu).waitFor();
    assert.match(await noticeTile(attendeeMenu).innerText(), /새 공지 1|1개/, 'the published notice shows on the tile');
    await attendee.screenshot({ path: path.join(out, 'before-attendee-390.png'), fullPage: true });
    await editor.screenshot({ path: path.join(out, 'before-editor-1280.png'), fullPage: true });

    phase = 'editor changes and preview';
    await editor.getByRole('button', { name: /^홈 메뉴/ }).click();
    const config = editor.locator('fieldset').filter({ has: editor.getByText('메뉴 표시와 순서', { exact: true }) });
    await config.getByRole('checkbox', { name: '공지사항', exact: true }).uncheck();
    await config.getByRole('button', { name: '투표/설문 위로 이동' }).click();
    await config.getByRole('checkbox', { name: '무대 질문', exact: true }).check();
    await config.getByRole('checkbox', { name: '관객 질문', exact: true }).check();
    await config.getByRole('button', { name: '관객 질문 위로 이동' }).click();
    assert.equal(await config.getByRole('checkbox', { name: /미게시 질문/ }).isDisabled(), true);
    assert.equal(await config.getByRole('checkbox', { name: /꺼진 설문/ }).isDisabled(), true);
    const programRows = await config.getByRole('heading', { name: '개별 참여 프로그램', exact: true }).locator('..').locator('ol > li').allTextContents();
    assert.match(programRows[0], /관객 질문/); assert.match(programRows[1], /무대 질문/);
    await editor.getByRole('radiogroup', { name: '미리보기 대상', exact: true }).getByRole('radio', { name: '첫 방문', exact: true }).click();
    const preview = editor.getByRole('region', { name: /홈 디자인 미리보기/ });
    // 2026-12-16: 공지사항 is one of the four basic tiles and stays; its menu switch decides whether the notices are shown (the stories).
    assert.equal(await noticeTile(preview).count(), 1);
    assert.match(await noticeTile(preview).innerText(), /아직 없어요/, 'a hidden notice menu shows no notice on the tile');
    assert.equal(await preview.getByRole('button', { name: /모바일 티켓/ }).count(), 1);
    assert.equal(await preview.getByRole('button', { name: /^신청 정보/ }).count(), 1, 'the application tile is one of the four basic menus');
    // The 첫 방문 preview is the no-ticket home: usable rows, the ticket actions, then the locked rows (the same layout the attendee gets).
    assert.equal(await preview.locator('[data-home-no-ticket]').count(), 1, 'the first-visit preview shows the no-ticket layout');
    assert.ok((await preview.locator('[data-home-extras-locked] button[disabled]').count()) >= 1, 'with locked rows');
    // Picked programs sit in the locked list of that layout, in the picked order.
    const previewLinks = await preview.locator('[data-home-extras-locked] button').allTextContents();
    assert.ok(previewLinks.findIndex(item => item.includes('관객 질문')) >= 0 && previewLinks.findIndex(item => item.includes('관객 질문')) < previewLinks.findIndex(item => item.includes('무대 질문')));
    // 2026-12-01: the inline 저장 전 변경 내용 확인 fold is gone; the visible-name order is checked in the 게시 검토 dialog below.
    await editor.screenshot({ path: path.join(out, 'after-editor-1280.png'), fullPage: true });
    await editor.getByRole('radio', { name: '지금 참가자 화면', exact: true }).click();
    assert.equal(await noticeTile(preview).count(), 1);
    // The published design keeps the operator's earlier order (럭키드로우 before 투표/설문); the draft has moved 투표/설문 up.
    const publishedRows = await preview.locator('[data-home-extras-locked] button').allTextContents();
    assert.ok(publishedRows.findIndex(item => item.includes('럭키드로우')) >= 0 && publishedRows.findIndex(item => item.includes('럭키드로우')) < publishedRows.findIndex(item => item.includes('투표/설문')), 'published preview remains unchanged');
    await editor.getByRole('radio', { name: '수정한 화면', exact: true }).click();
    assert.match(await noticeTile(attendeeMenu).innerText(), /새 공지 1|1개/, 'unsaved edits are private');

    phase = 'commit response loss and retry';
    const save = editor.getByRole('button', { name: '초안 저장', exact: true });
    await save.click();
    await fixture.gateway.waitForResponseLoss('attendee.page.save');
    await editor.getByRole('alert').filter({ hasText: /응답|연결|저장/ }).waitFor();
    const reply = editor.waitForResponse(response => {
      try { return response.request().method() === 'POST' && response.request().postDataJSON().command === 'attendee.page.save'; } catch { return false; }
    });
    await save.click();
    assert.equal((await reply).status(), 200);
    await editor.waitForLoadState('networkidle');
    const saves = fixture.gateway.commands.filter(call => call.command === 'attendee.page.save');
    assert.equal(saves.length, 2); assert.equal(saves[0].commandId, saves[1].commandId);
    const saved = await readWorkspace();
    assert.equal(saved.pageExperience.draftVersion, 2);
    assert.deepEqual(saved.pageExperience.draft.homeMenus.programs, ['public-audience', 'public-questions']);
    assert.equal(saved.pageExperience.draft.homeStyle.heroTitle, '보존할 행사 디자인');
    const staleResponse = stale.waitForResponse(response => {
      try { return response.request().method() === 'POST' && response.request().postDataJSON().command === 'attendee.page.save'; } catch { return false; }
    });
    await stale.getByRole('button', { name: '초안 저장', exact: true }).click();
    assert.equal((await staleResponse).status(), 409, 'stale menu draft is not saved over the newer draft');
    await stale.getByRole('button', { name: '최신 초안 확인', exact: true }).click();
    await stale.getByRole('button', { name: '내 변경을 최신 초안에 적용', exact: true }).click();
    const merge = stale.getByRole('group', { name: '실행 확인', exact: true });
    assert.match(await merge.innerText(), /둘 다 바꾼 항목.*홈 메뉴/s);
    await merge.getByRole('button', { name: '내 변경 유지하기', exact: true }).click();
    assert.equal(await stale.getByRole('checkbox', { name: '스탬프 투어', exact: true }).isChecked(), false, 'local menu edits survive conflict review');
    assert.equal((await readWorkspace()).pageExperience.draftVersion, 2, 'conflict review does not save');
    await attendee.reload({ waitUntil: 'networkidle' });
    assert.match(await noticeTile(attendeeMenu).innerText(), /새 공지 1|1개/, 'saved draft remains private');

    phase = 'publish and attendee navigation';
    await editor.getByRole('button', { name: '변경 사항 검토', exact: true }).click();
    assert.ok((await editor.getByRole('dialog', { name: '참가자 페이지 게시 검토', exact: true }).getByText(/관객 질문 → 무대 질문/).count()) > 0, 'change review uses visible names in order');
    const publish = editor.waitForResponse(response => {
      try { return response.request().method() === 'POST' && response.request().postDataJSON().command === 'attendee.page.publish-reviewed'; } catch { return false; }
    });
    await editor.getByRole('dialog', { name: '참가자 페이지 게시 검토', exact: true }).getByRole('button', { name: '게시하기', exact: true }).click();
    assert.equal((await publish).status(), 200);
    await attendee.reload({ waitUntil: 'networkidle' });
    await attendee.getByRole('button', { name: /모바일 티켓/ }).waitFor();
    assert.match(await noticeTile(attendeeMenu).innerText(), /아직 없어요/, 'the published menu setting hides the notices');
    // 2026-12-16: the hub keeps the operator's order (투표/설문 before 룰렛) and the home's extra menus are one card under the four tiles.
    const more = attendee.locator('[data-home-extras]');
    await more.getByRole('button', { name: /^참여 프로그램 모두 보기/ }).click();
    const hubText = await attendee.getByRole('region', { name: '참여할 수 있는 것' }).locator('button, a').allTextContents();
    assert.ok(hubText.findIndex(item => item.includes('투표/설문')) >= 0 && hubText.findIndex(item => item.includes('투표/설문')) < hubText.findIndex(item => item.includes('룰렛 이벤트')));
    await attendee.getByRole('button', { name: '참가자 홈으로 돌아가기', exact: true }).click();
    await more.waitFor();
    const links = await more.locator('button, a').allTextContents();
    assert.ok(links.findIndex(item => item.includes('관객 질문')) >= 0 && links.findIndex(item => item.includes('관객 질문')) < links.findIndex(item => item.includes('무대 질문')));
    assert.equal(await more.getByText('미게시 질문').count(), 0);
    assert.equal(await more.getByText('꺼진 설문').count(), 0);
    await attendee.screenshot({ path: path.join(out, 'after-attendee-390.png'), fullPage: true });
    for (const width of [320, 390]) {
      await editor.setViewportSize({ width, height: 844 });
      await editor.screenshot({ path: path.join(out, `editor-${width}.png`), fullPage: true });
      assert.equal(await editor.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `editor overflow at ${width}`);
      const undersized = await config.locator('button:visible').evaluateAll(buttons => buttons.filter(button => {
        const r = button.getBoundingClientRect(); return r.width < 44 || r.height < 44;
      }).map(button => button.getAttribute('aria-label')));
      assert.deepEqual(undersized, [], `move actions support touch at ${width}`);
      await attendee.setViewportSize({ width, height: 844 });
      assert.equal(await attendee.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `home overflow at ${width}`);
    }
    await editor.setViewportSize({ width: 1280, height: 900 });
    for (const [page, name] of [[editor, 'editor'], [attendee, 'attendee']]) {
      await page.evaluate(axeSource);
      const issues = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.filter(item => ['serious', 'critical'].includes(item.impact)).map(item => ({ id: item.id, targets: item.nodes.map(node => node.target) })));
      assert.deepEqual(issues, [], `${name}: serious/critical accessibility`);
    }
    const person = (await readWorkspace()).participants[0];
    await attendee.goto(`${fixture.baseUrl}/event/${fixture.slug}/home?ticket=${encodeURIComponent(person.ticket)}`, { waitUntil: 'networkidle' });
    await attendee.getByRole('link', { name: /관객 질문/ }).click();
    await attendee.getByRole('heading', { name: '관객 질문', exact: true }).waitFor();
    assert.equal(new URL(attendee.url()).searchParams.get('program'), 'public-audience');
    // 2026-12-08 (Y7): a picked program is the whole screen (no foldout); focus is on the visible title.
    await attendee.waitForFunction(() => document.activeElement?.id === 'engage-screen-title');
    assert.equal(await attendee.locator('[class*="focusedList"] details').count(), 0);
    assert.deepEqual(errors, []);
    const published = await readWorkspace();
    assert.equal(published.pageExperience.published.homeStyle.heroTitle, '보존할 행사 디자인');
    assert.deepEqual(published.pageExperience.published.homeMenus.programs, ['public-audience', 'public-questions']);
    phase = 'publication and feature guard';
    published.modules.find(item => item.id === 'public-audience').published = false;
    await database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(published)]);
    await attendee.goto(`${fixture.baseUrl}/event/${fixture.slug}/home?ticket=${encodeURIComponent(person.ticket)}`, { waitUntil: 'networkidle' });
    assert.equal(await attendee.getByRole('link', { name: /관객 질문/ }).count(), 0, 'unpublished selected program is removed');
    assert.equal(await attendee.getByRole('link', { name: /무대 질문/ }).count(), 1);
    event.features = event.features.filter(feature => feature !== 'qa');
    await database.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [fixture.eventId, JSON.stringify(event)]);
    await attendee.reload({ waitUntil: 'networkidle' });
    assert.equal(await attendee.getByRole('link', { name: /무대 질문/ }).count(), 0, 'disabled program feature is removed');
    const publicBody = await (await attendee.request.get(`${fixture.baseUrl}/api/public/events/${fixture.slug}`)).text();
    assert.equal(publicBody.includes('private-questions'), false);
    assert.equal(publicBody.includes('public-audience'), false);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', realApi: true, lostSaveResponseIdempotent: true, previewAndPublishedMatch: true, hiddenAndDisabledExcluded: true, selectedProgramFocus: true, syntheticDataOnly: true, screenshots: out }, null, 2), { mode: 0o600 });
    console.log('Home menus: draft, publish, loss recovery, program navigation, mobile and accessibility passed');
  } catch (error) {
    for (let index = 0; index < pages.length; index += 1) await pages[index].screenshot({ path: path.join(out, `failure-${index}.png`), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch(error => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });
