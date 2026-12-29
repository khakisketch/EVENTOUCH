'use strict';

// 두 사람이 같은 행사를 함께 고칠 때: 한 사람이 창을 열어 둔 사이 다른 사람이 바꾼 것을 말없이 옛것으로 되돌리지 않는다.
// 서로 다른 답을 바꿨으면 둘 다 남고, 같은 답을 다르게 바꿨으면 바뀐 값을 알리고 한 번 더 눌러야 저장한다. 실제 API와 합성 행사만 쓴다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const axe = require('axe-core').source;
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { atStep, closeStep, noticeRow, openLine, openNotices, openPart, pickMenu, pickPlaces, pressStep, settleAnimations, waitForStep } = require('./ui-journey-helpers.cjs');

const BOOT = /\/api\/events\/[^/]+\/bootstrap(\?.*)?$/;
let phase = 'setup';

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'publication-context');
  prepareCaptureDir(out); process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture(); let browser, page;
  const checks = [], errors = [], writes = [];
  /** 화면이 다시 읽는 것을 붙들어 둔다. */
  let hold = false;
  try {
    const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    const readEvent = async () => (await f.harness.database.query('SELECT payload FROM events WHERE id=$1', [f.eventId])).rows[0].payload;
    const command = async (name, payload) => {
      const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
        method: 'POST', cookie: f.manager.cookie, body: { commandId: crypto.randomUUID(), command: name, payload },
      });
      assert.ok(response.status >= 200 && response.status < 300, `${name}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    const noticeOf = async id => (await read()).notices.find(item => item.id === id);
    const notice = (await command('notice.save', { title: '합성 공지', body: '합성 입장 안내', published: true })).notice;
    const program = (await command('program.save', { title: '합성 일정', date: '2027-01-16', start: '10:00', end: '11:00', place: '1층 로비', published: true })).program;
    await command('venue.save', { name: '합성 장소', address: '합성로 1', contact: '02-0000-0000' });
    const poll = (await command('module.save', { type: 'poll', title: '점심은 무엇으로 할까요?', options: ['한식', '양식'] })).module;
    const quizOf = (title, options) => ({ title, quizKind: 'choice', options, answer: options[0] });
    await command('quiz.bulk.save', { setTitle: '합성 퀴즈', questions: [quizOf('첫 문제', ['가', '나']), quizOf('둘째 문제', ['다', '라']), quizOf('셋째 문제', ['마', '바'])] });
    const quizSet = async () => { const state = await read(); const set = state.quizSets.find(item => item.title === '합성 퀴즈'); return { set, modules: set.moduleIds.map(id => state.modules.find(item => item.id === id)) }; };

    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', locale: 'ko-KR' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage(); page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/commands')) writes.push(request.postDataJSON()); });
    /** 열어 둔 화면이 마지막으로 읽은 행사 버전. 메뉴가 따로 읽는 문자 요약은 셈에 넣지 않는다. */
    let shownVersion = '';
    page.on('response', response => { if (BOOT.test(response.url()) && !response.url().includes('messageAttentionSummary') && response.ok()) response.json().then(body => { shownVersion = body.state?.refreshVersion ?? shownVersion; }).catch(() => {}); });
    const check = (name, result, detail) => { assert.ok(result, detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`); checks.push(name); };
    const look = async name => {
      await settleAnimations(page);
      await page.screenshot({ path: path.join(out, `${name}.png`) });
      await page.evaluate(axe);
      const findings = await page.evaluate(async () => (await window.axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })));
      check(`${name}: nothing hard to read or press`, findings.length === 0, findings);
      check(`${name}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    };
    /** 다른 사람이 바꾸고, 열어 둔 화면이 그것을 읽을 때까지 기다린다. */
    const elsewhere = async (name, payload) => {
      const result = await command(name, payload);
      const { rows: [now] } = await f.harness.database.query('SELECT e.revision AS event, w.revision AS workspace FROM events e JOIN event_workspaces w ON w.event_id = e.id WHERE e.id=$1', [f.eventId]);
      const wanted = `${now.event}.${now.workspace}`;
      for (let left = 300; shownVersion !== wanted && left > 0; left -= 1) await page.waitForTimeout(50);
      assert.equal(shownVersion, wanted, `the open page has read ${name}`);
      await page.waitForTimeout(150);
      return result;
    };
    const told = (step, value) => step.getByRole('alert').getByText(value ? `그사이 다른 곳에서 「${value}」` : '그사이 다른 곳에서', { exact: false }).waitFor();
    const event = `${f.baseUrl}/console/events/${f.eventId}`;

    phase = 'a notice edited by two people';
    await page.goto(`${event}/content`, { waitUntil: 'networkidle' });
    await openNotices(page);
    await pickMenu(noticeRow(page, '합성 공지'), '고치기');
    const title = (await openLine(page, 'edit', '제목', 'edit-title')).getByLabel('공지 제목', { exact: true });
    await title.fill('무대 입장 공지');
    await elsewhere('notice.save', { id: notice.id, title: '합성 공지', body: '다른 사람이 고친 안내', published: true, expectedVersion: notice.version });
    await pressStep(page, 'edit-title', '바꾸기');
    await atStep(page, 'edit');
    let now = await noticeOf(notice.id);
    check('my title and their words are both kept', now.title === '무대 입장 공지' && now.body === '다른 사람이 고친 안내', now);
    await openLine(page, 'edit', '제목', 'edit-title');
    await title.fill('내가 고친 제목');
    await elsewhere('notice.save', { id: notice.id, title: '다른 사람의 제목', body: now.body, published: true, expectedVersion: now.version });
    let count = writes.length;
    await pressStep(page, 'edit-title', '바꾸기');
    await told(await atStep(page, 'edit-title'), '다른 사람의 제목');
    check('the same answer is never overwritten in silence', writes.length === count && (await noticeOf(notice.id)).title === '다른 사람의 제목' && await title.inputValue() === '내가 고친 제목');
    await look('notice-moved-1280');
    await page.setViewportSize({ width: 390, height: 844 }); await look('notice-moved-390'); await page.setViewportSize({ width: 1280, height: 900 });
    await pressStep(page, 'edit-title', '바꾸기');
    await atStep(page, 'edit');
    check('pressing once more saves mine', (await noticeOf(notice.id)).title === '내가 고친 제목');

    phase = 'the change lands between reading and saving';
    await openLine(page, 'edit', '제목', 'edit-title');
    await title.fill('늦게 누른 제목');
    hold = true;
    const holdRoute = async route => { while (hold) await new Promise(resolve => setTimeout(resolve, 50)); return route.continue().catch(() => {}); };
    await page.route(BOOT, holdRoute);
    now = await noticeOf(notice.id);
    await command('notice.save', { id: notice.id, title: now.title, body: '누르기 직전에 고친 안내', published: true, expectedVersion: now.version });
    await pressStep(page, 'edit-title', '바꾸기');
    await (await atStep(page, 'edit-title')).getByRole('alert').getByText('그사이 다른 곳에서 바뀌었습니다. 한 번 더 눌러 주세요.', { exact: false }).waitFor();
    hold = false; await page.unroute(BOOT, holdRoute);
    await pressStep(page, 'edit-title', '바꾸기');
    await atStep(page, 'edit');
    now = await noticeOf(notice.id);
    check('the server refuses the old version and the second press keeps both', now.title === '늦게 누른 제목' && now.body === '누르기 직전에 고친 안내', now);
    await openLine(page, 'edit', '제목', 'edit-title');
    await elsewhere('notice.delete', { id: notice.id });
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    check('a notice deleted elsewhere closes the window instead of coming back', !(await noticeOf(notice.id)));

    phase = 'notices hidden while one is being put up';
    const late = (await elsewhere('notice.save', { title: '숨긴 사이 올린 공지', body: '합성 본문', published: false })).notice;
    await noticeRow(page, late.title).getByRole('button', { name: `${late.title} 화면에 띄우기`, exact: true }).click();
    const press = await pickPlaces(page, []);
    const draft = await command('attendee.page.save', { intro: '합성 행사 안내', accent: '#E76D26', showAnnouncements: false, showSchedule: true, showVenue: true, showPrograms: true });
    await elsewhere('attendee.page.publish', { expectedDraftVersion: draft.draftVersion });
    await press.click();
    const shown = await atStep(page, 'on');
    check('the window never claims that hidden notices are on phones', !/참가자 휴대폰에 나오는 중/.test(await shown.innerText()), await shown.innerText());
    await look('notice-hidden-1280');
    await pressStep(page, 'on', '확인');
    await noticeRow(page, late.title).getByText('참가자 휴대폰에서 공지사항을 숨겨 두었습니다', { exact: false }).waitFor();

    phase = 'a schedule entry edited by two people';
    await openPart(page, 'schedule');
    await (await atStep(page, 'schedule')).getByRole('button').filter({ hasText: '합성 일정' }).click();
    const entry = `item-${program.id}`;
    const programNow = async () => (await read()).program.find(item => item.id === program.id);
    const put = async patch => { const { id, version, title: name, date, start, end, place, description = '' } = await programNow(); return elsewhere('program.save', { id, title: name, date, start, end, place, description, published: true, expectedVersion: version, ...patch }); };
    await openLine(page, entry, '장소', 'edit-place');
    await (await atStep(page, 'edit-place')).getByLabel('장소', { exact: true }).fill('3층 그랜드홀');
    await put({ start: '13:00', end: '14:00' });
    await pressStep(page, 'edit-place', '바꾸기');
    await atStep(page, entry);
    let live = await programNow();
    check('my place and their time are both kept', live.place === '3층 그랜드홀' && live.start === '13:00' && live.end === '14:00', live);
    await openLine(page, entry, '이름', 'edit-title');
    await (await atStep(page, 'edit-title')).getByLabel('일정 이름', { exact: true }).fill('내 일정 이름');
    await put({ title: '다른 일정 이름' });
    count = writes.length;
    await pressStep(page, 'edit-title', '바꾸기');
    await told(await atStep(page, 'edit-title'), '다른 일정 이름');
    check('the same schedule answer asks once more', writes.length === count && (await programNow()).title === '다른 일정 이름');
    await pressStep(page, 'edit-title', '바꾸기');
    await atStep(page, entry);
    live = await programNow();
    check('and then saves mine', live.title === '내 일정 이름' && live.start === '13:00', live);
    await closeStep(page);

    phase = 'the venue edited by two people';
    await openPart(page, 'venue');
    await openLine(page, 'venue', '문의', 'venue-contact');
    await (await atStep(page, 'venue-contact')).getByLabel('문의', { exact: true }).fill('02-1111-2222');
    let venue = (await read()).venue;
    await elsewhere('venue.save', { name: '합성 장소', address: '합성로 99', contact: '02-0000-0000', expectedVersion: venue.version });
    await pressStep(page, 'venue-contact', '바꾸기');
    await atStep(page, 'venue');
    venue = (await read()).venue;
    check('my phone number and their address are both kept', venue.contact === '02-1111-2222' && venue.address === '합성로 99', venue);
    await openLine(page, 'venue', '주소', 'venue-address');
    await (await atStep(page, 'venue-address')).getByLabel('주소', { exact: true }).fill('합성로 7');
    await elsewhere('venue.save', { name: venue.name, address: '합성로 8', contact: venue.contact, expectedVersion: venue.version });
    await pressStep(page, 'venue-address', '바꾸기');
    await told(await atStep(page, 'venue-address'), '합성로 8');
    await pressStep(page, 'venue-address', '바꾸기');
    await atStep(page, 'venue');
    check('the same venue answer asks once more and then saves mine', (await read()).venue.address === '합성로 7');
    await closeStep(page);

    phase = 'name and date edited by two people';
    await openPart(page, 'basics');
    await openLine(page, 'basics', '행사 이름', 'basics-name');
    await (await atStep(page, 'basics-name')).getByLabel('행사 이름', { exact: true }).fill('함께 고친 행사');
    const { name, slug, date, start, end, capacity } = await readEvent();
    await elsewhere('event.update', { name, slug, date, start, end: '18:30', capacity: capacity + 50 });
    await pressStep(page, 'basics-name', '바꾸기');
    await atStep(page, 'basics');
    let basics = await readEvent();
    check('my name keeps the capacity and the closing time someone else just set', basics.name === '함께 고친 행사' && basics.capacity === capacity + 50 && basics.end === '18:30' && basics.date === date, basics);
    await openLine(page, 'basics', '날짜', 'basics-date');
    await (await atStep(page, 'basics-date')).getByLabel('행사 날짜', { exact: true }).fill('2027-01-20');
    await elsewhere('event.update', { name: basics.name, slug, date: '2027-01-18', start: basics.start, end: basics.end, capacity: basics.capacity });
    count = writes.length;
    await pressStep(page, 'basics-date', '바꾸기');
    await told(await atStep(page, 'basics-date'), '2027년 1월 18일 (월)');
    check('a date moved elsewhere is not moved again in silence', writes.length === count && (await readEvent()).date === '2027-01-18');
    await look('basics-moved-1280');
    await pressStep(page, 'basics-date', '바꾸기');
    if (await waitForStep(page, ['moved', 'basics']) === 'moved') await pressStep(page, 'moved', '확인');
    await atStep(page, 'basics');
    check('and moves when pressed once more', (await readEvent()).date === '2027-01-20');
    await closeStep(page);

    phase = 'an event edited by two people';
    await page.goto(`${event}/live-board`, { waitUntil: 'networkidle' });
    const card = text => page.locator('[data-board-card]').filter({ hasText: text });
    await pickMenu(card('점심은 무엇으로 할까요?'), '고치기');
    const ask = await openLine(page, 'edit', '질문', 'ask:0');
    await ask.locator('input, textarea').first().fill('점심 메뉴를 골라 주세요');
    const pollNow = async () => (await read()).modules.find(item => item.id === poll.id);
    await elsewhere('module.save', { id: poll.id, type: 'poll', title: poll.title, options: ['한식', '중식', '분식'] });
    await ask.getByRole('button', { name: '바꾸기', exact: true }).click();
    await atStep(page, 'edit');
    check('my question keeps the answers someone else just changed', (await pollNow()).title === '점심 메뉴를 골라 주세요' && (await pollNow()).options.length === 3, await pollNow());
    await closeStep(page);

    const editQuiz = async patch => {
      const { set, modules } = await quizSet();
      const kept = modules.map(module => ({ id: module.id, keep: true }));
      return elsewhere('quiz.edit.save', { id: set.id, title: set.title, expected: { title: set.title, modules: modules.map(module => ({ id: module.id, contentVersion: module.contentVersion ?? 0 })) }, questions: patch(kept, modules) });
    };
    const titles = async () => (await quizSet()).modules.map(module => module.title);
    await pickMenu(card('합성 퀴즈'), '고치기');
    await (await openLine(page, 'edit', '1번 문제', 'q1:0')).getByLabel('문제', { exact: true }).fill('첫 문제 고침');
    await editQuiz(kept => [kept[0], { id: kept[1].id, ...quizOf('둘째 문제 고침', ['다', '라']) }, kept[2], quizOf('넷째 문제', ['사', '아'])]);
    await pressStep(page, 'q1:0', '다음'); await pressStep(page, 'q2:0', '다음');
    await (await atStep(page, 'q3:0')).locator('[data-choice="0"]').click();
    await atStep(page, 'edit');
    check('one question of mine leaves their edit and their new question alone', JSON.stringify(await titles()) === JSON.stringify(['첫 문제 고침', '둘째 문제 고침', '셋째 문제', '넷째 문제']), await titles());
    await pressStep(page, 'edit', '문제 지우기');
    await (await atStep(page, 'drop')).getByRole('button', { name: /2번 둘째 문제 고침/ }).click();
    await editQuiz(kept => kept.slice(1));
    await (await atStep(page, 'drop')).getByRole('button', { name: '1개 지우기', exact: true }).click();
    const sure = await atStep(page, 'drop-ask');
    check('the picked question stays picked when the list above it changes', /「둘째 문제 고침」/.test(await sure.innerText()), await sure.innerText());
    await look('quiz-drop-1280');
    await sure.getByRole('button', { name: '지우기', exact: true }).click();
    await atStep(page, 'edit');
    check('only that question is deleted', JSON.stringify(await titles()) === JSON.stringify(['셋째 문제', '넷째 문제']), await titles());

    assert.deepEqual(errors, []);
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ ok: true, build: fs.readFileSync('apps/web/.next/BUILD_ID', 'utf8').trim(), checks, writes: writes.length, synthetic: true }, null, 2), { mode: 0o600 });
    console.log('Two operators:', checks.length, 'checks passed');
  } catch (error) {
    console.error('PHASE', phase);
    if (page) await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    throw error;
  } finally { hold = false; await browser?.close(); await f.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
