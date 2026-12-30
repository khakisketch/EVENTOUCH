'use strict';
// 콘솔의 「홈 메뉴」에서 숨기고 순서를 바꾼 것이, 게시하기 전에는 새지 않고 게시하면 참가자 휴대폰에 그대로 나오는지 본다.
// 홈은 네 칸이고(2026-12-23) 이벤트는 프로그램 화면에 모인다: 공지사항은 홈의 칸에서, 이벤트의 표시와 순서는 프로그램 화면에서 확인한다.
// 끊긴 저장·게시와 겹친 초안은 web:theme:audit가 본다. 모두 합성 자료다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const axeSource = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { atStep, settleLayout } = require('./ui-journey-helpers.cjs');
let phase = 'setup';

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a new private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'home-menus');
  prepareCaptureDir(out);
  process.env.TMPDIR = ensureRunTmpDir(out);
  const fixture = await startAuditFixture();
  let browser;
  const errors = [], pages = [];
  try {
    const { database } = fixture.harness;
    const read = async (table, key) => (await database.query(`SELECT payload FROM ${table} WHERE ${key}=$1`, [fixture.eventId])).rows[0].payload;
    const event = await read('events', 'id'), workspace = await read('event_workspaces', 'event_id');
    event.features = ['poll', 'qa'];
    await database.query('UPDATE events SET payload=$2::jsonb WHERE id=$1', [fixture.eventId, JSON.stringify(event)]);
    workspace.notices = [{ id: 'audit-notice', title: '감사 공지', body: '공지 본문', published: true, at: '2026-10-01T00:00:00.000Z' }];
    workspace.modules = [
      { id: 'public-poll', type: 'poll', title: '점심 투표', options: ['한식', '양식'], status: 'OPEN', published: true },
      { id: 'public-questions', type: 'qa', title: '무대 질문', status: 'OPEN', published: true },
      { id: 'private-questions', type: 'qa', title: '미게시 질문', status: 'DRAFT', published: false },
      { id: 'disabled-survey', type: 'survey', title: '꺼진 설문', status: 'OPEN', published: true },
    ];
    const fields = { intro: '행사 소개', accent: '#E76D26', showAnnouncements: true, showSchedule: true, showVenue: true, showPrograms: true, homeStyle: { backgroundColor: '#B9DEF0', heroTitle: '보존할 행사 디자인' } };
    workspace.pageExperience = { draft: { ...fields }, published: { ...fields }, draftVersion: 1, publishedVersion: 1, publishedAt: '2026-10-01T00:00:00.000Z' };
    await database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [fixture.eventId, JSON.stringify(workspace)]);

    browser = await launchBrowser();
    const manager = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await manager.addCookies([{ ...cookieForContext(fixture, 'manager'), url: fixture.baseUrl }]);
    const editor = await manager.newPage(), attendee = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    pages.push(editor, attendee);
    for (const page of pages) page.on('pageerror', (error) => errors.push(error.message));
    const tile = (root, key) => root.locator(`[data-home-tile="${key}"]`);
    /** 참가자가 보는 것: 홈의 공지 칸과 프로그램 화면의 줄. */
    const onPhone = async () => {
      await attendee.goto(`${fixture.baseUrl}/event/${fixture.slug}/home`, { waitUntil: 'networkidle' });
      assert.deepEqual(await attendee.locator('[data-home-tile]').evaluateAll((all) => all.map((item) => item.dataset.homeTile)), ['qr', 'guide', 'notice', 'program'], 'the home is always the four tiles');
      const notice = (await tile(attendee, 'notice').innerText()).replace(/\s+/g, ' ');
      await tile(attendee, 'program').click();
      await attendee.waitForURL('**/program');
      const list = attendee.getByRole('list', { name: '프로그램', exact: true });
      const rows = await list.count() ? (await list.getByRole('listitem').allInnerTexts()).map((row) => row.split('\n')[0].trim()) : [];
      return { notice, rows };
    };
    const first = await onPhone();
    assert.match(first.notice, /새 소식 1/);
    assert.deepEqual(first.rows, ['점심 투표', '무대 질문'], 'only what is published and switched on, in the usual order');

    phase = 'the operator hides and reorders';
    await editor.goto(`${fixture.baseUrl}/console/events/${fixture.eventId}/page`, { waitUntil: 'networkidle' });
    await editor.getByRole('button', { name: /^홈 메뉴/ }).click();
    const menus = editor.getByRole('group', { name: '메뉴 표시와 순서', exact: true });
    const shown = (name) => menus.getByRole('checkbox', { name: new RegExp(`^${name}`) });
    await shown('공지사항').uncheck();
    for (let step = 0; step < 2; step += 1) await menus.getByRole('button', { name: 'Q&A 위로 이동', exact: true }).click();
    const preview = editor.getByRole('region', { name: /홈 디자인 미리보기/ });
    assert.match(await tile(preview, 'notice').innerText(), /아직 없어요/, 'the preview already shows no notice');
    await editor.getByRole('radio', { name: '지금 참가자 화면', exact: true }).click();
    assert.doesNotMatch(await tile(preview, 'notice').innerText(), /아직 없어요/, 'what attendees see now is unchanged');
    await editor.getByRole('radio', { name: '수정한 화면', exact: true }).click();

    phase = 'a saved draft stays private';
    const save = editor.getByRole('button', { name: '초안 저장', exact: true });
    const saveDraft = async () => {
      const version = (await read('event_workspaces', 'event_id')).pageExperience.draftVersion;
      await save.click();
      for (let wait = 0; wait < 100 && (await read('event_workspaces', 'event_id')).pageExperience.draftVersion === version; wait += 1) await editor.waitForTimeout(50);
      assert.equal((await read('event_workspaces', 'event_id')).pageExperience.draftVersion, version + 1);
    };
    await saveDraft();
    assert.deepEqual(await onPhone(), first);

    phase = 'published menus reach the phone';
    const publish = async () => {
      await editor.getByRole('button', { name: '변경 사항 검토', exact: true }).click();
      const review = await atStep(editor, 'publish'), words = await review.innerText();
      await review.getByRole('button', { name: '게시하기', exact: true }).click();
      await editor.locator('[data-step-dialog]').waitFor({ state: 'detached' });
      return words;
    };
    assert.match(await publish(), /홈 메뉴/, 'the review names what changes');
    const second = await onPhone();
    assert.match(second.notice, /아직 없어요/, 'a hidden notice menu shows no notice');
    assert.deepEqual(second.rows, ['무대 질문', '점심 투표'], 'the order the operator chose');
    await attendee.screenshot({ path: path.join(out, 'program-reordered-390.png') });
    await shown('투표/설문').uncheck();
    await shown('공지사항').check();
    await saveDraft();
    await publish();
    const third = await onPhone();
    assert.match(third.notice, /새 소식 1|1개/, 'shown again');
    assert.deepEqual(third.rows, ['무대 질문'], 'a hidden kind of event is not listed');
    const design = (await read('event_workspaces', 'event_id')).pageExperience.published.homeStyle;
    assert.equal(design.heroTitle, '보존할 행사 디자인', 'the rest of the design is untouched');
    const publicBody = await (await attendee.request.get(`${fixture.baseUrl}/api/public/events/${fixture.slug}`)).text();
    assert.equal(publicBody.includes('private-questions'), false, 'an unpublished program never leaves the server');

    phase = 'small screens and accessibility';
    for (const width of [320, 390]) {
      await editor.setViewportSize({ width, height: 844 }); await attendee.setViewportSize({ width, height: 844 });
      await settleLayout(editor);
      await editor.screenshot({ path: path.join(out, `editor-${width}.png`), fullPage: true });
      for (const [page, name] of [[editor, 'editor'], [attendee, 'program']]) assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${name} overflow at ${width}`);
      assert.deepEqual(await menus.locator('button:visible').evaluateAll((all) => all.filter((button) => { const box = button.getBoundingClientRect(); return box.width < 44 || box.height < 44; }).map((button) => button.getAttribute('aria-label'))), [], `move buttons can be pressed at ${width}`);
    }
    await editor.setViewportSize({ width: 1280, height: 900 }); await settleLayout(editor);
    for (const [page, name] of [[editor, 'editor'], [attendee, 'program']]) {
      await page.evaluate(axeSource);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations
        .filter((item) => ['serious', 'critical'].includes(item.impact)).map((item) => ({ id: item.id, targets: item.nodes.map((node) => node.target) }))), [], `${name}: accessibility`);
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ outcome: 'passed', realApi: true, draftStaysPrivate: true, publishedOrderOnPhone: true, hiddenAndUnpublishedExcluded: true, syntheticDataOnly: true }, null, 2), { mode: 0o600 });
    console.log('Home menus: hidden and reordered menus stay private as a draft and reach the phone once published');
  } catch (error) {
    for (let index = 0; index < pages.length; index += 1) await pages[index].screenshot({ path: path.join(out, `failure-${index}.png`), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    await fixture.close();
  }
}
main().catch((error) => { console.error(`Failed phase: ${phase}`, error); process.exitCode = 1; });
