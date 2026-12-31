'use strict';
// V3.3 U7 (결정 V34): 게시와 지정 송출은 분리한다. 공지·일정·장소·참가자 페이지·배너를 저장하거나 게시해도
// 운영자가 대형 화면에 지정해 둔 투표·퀴즈·추첨 화면은 바뀌지 않는다. 송출을 바꾸는 서버 길은 `display.set`,
// 공지 삭제의 idle, 그리고 운영자가 실행 시 `showOnScreen === true`를 명시한 두 곳(퀴즈 정답 공개, 추첨 실행)뿐이다.
// 이 시험은 그 경계를 서버에서 고정한다. 후속(이번 범위 밖): display.set의 서버 기대값 비교.
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const h = require('./helpers/postgres-api-server.cjs');
const { admitPeople } = require('./helpers/admit-people.cjs');
const test = h.databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);

const suffix = crypto.randomUUID().replace(/-/g, '');
let api, manager, number = 0;

function person(eventId, name) {
  return {
    id: `person-${crypto.randomUUID()}`, name, phone: `010${crypto.randomInt(10000000, 99999999)}`, email: '', company: '합성', group: '일반',
    status: 'APPROVED', inside: false, everIn: false, revoked: false,
    ticket: `ET:${eventId}:T-${crypto.randomBytes(32).toString('base64url')}`,
    ticketExpiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
    registrationType: 'PRE', paymentStatus: 'FREE', answers: {}, consent: null, createdAt: new Date().toISOString(),
  };
}

before(async () => {
  if (!h.databaseUrl) return;
  api = await h.startApiHarness();
  await h.insertAccount(api.database, { id: `manager-${suffix}`, orgId: h.LEGACY_ORG, role: 'MANAGER', name: '합성 매니저', email: `manager-${suffix}@example.test` });
  manager = await h.sessionCookie(api, `manager-${suffix}`);
});
after(async () => { if (api) await api.close(); });

// One fresh LIVE event per test so a test never sees another's pages, programs or screen.
async function fixture() {
  number += 1;
  const eventId = `display-sep-${number}-${suffix}`;
  const people = [person(eventId, '추첨 대상 1'), person(eventId, '추첨 대상 2'), person(eventId, '추첨 대상 3')];
  const workspace = { ...require('../server/state').emptyWorkspace(), participants: people };
  await h.insertEvent(api.database, {
    orgId: h.LEGACY_ORG, id: eventId, slug: eventId,
    payload: { id: eventId, slug: eventId, name: '합성 행사', date: '2027-01-16', stage: 'LIVE', features: ['venue', 'screen', 'poll', 'quiz', 'draw'] },
    workspace,
  });
  // Draw pools need people who are really inside: check them in through a desk scan.
  await admitPeople(api, eventId, people);
  await h.insertMembership(api.database, `manager-${suffix}`, eventId, ['page', 'programs', 'settings']);
  const run = (command, payload, id = crypto.randomUUID()) => h.requestJson(api.baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST', cookie: manager, body: { commandId: id, command, payload },
  });
  const ok = async (command, payload, id) => {
    const result = await run(command, payload, id);
    assert.ok(result.status >= 200 && result.status < 300, `${command}: ${result.status} ${JSON.stringify(result.json)}`);
    return result.json;
  };
  const display = async () => (await api.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [eventId])).rows[0].payload.display;
  return { eventId, run, ok, display };
}

async function openModule(f, type, title, extra = {}) {
  const saved = await f.ok('module.save', { type, title, ...extra });
  await f.ok('module.status', { id: saved.module.id, status: 'OPEN' });
  return saved.module;
}

// A draw module with one published result, ready to be put on the screen.
async function drawWithResult(f, title) {
  const module = await openModule(f, 'draw', title);
  const drawn = await f.ok('draw.run', { id: module.id, count: 1 });
  await f.ok('draw.publish', { id: module.id, expectedDrawId: drawn.draw.id });
  return module;
}

const designations = {
  poll: async (f) => {
    const module = await openModule(f, 'poll', '지정 투표', { options: '찬성\n반대' });
    await f.ok('display.set', { type: 'poll', moduleId: module.id });
  },
  quiz: async (f) => {
    const module = await openModule(f, 'quiz', '지정 퀴즈', { answer: '정답' });
    await f.ok('display.set', { type: 'quiz', moduleId: module.id });
  },
  draw: async (f) => {
    const module = await drawWithResult(f, '지정 추첨');
    await f.ok('display.set', { type: 'draw', moduleId: module.id });
  },
};

for (const [kind, designate] of Object.entries(designations)) {
  test(`saving and publishing page content leaves a designated ${kind} on the screen`, async () => {
    const f = await fixture();
    await designate(f);
    const before = await f.display();
    assert.equal(before.type, kind, 'the designation is on the screen');
    const unchanged = async (step) => assert.deepEqual(await f.display(), before, `${step} must not touch the designated screen`);
    const destinations = { slug: f.eventId, public: true };

    // 공지: save (published and draft), reviewed publish, legacy publish, unpublish.
    const live = (await f.ok('notice.save', { title: '공지', body: '본문', published: true })).notice;
    await unchanged('notice.save (published)');
    const draft = (await f.ok('notice.save', { id: live.id, title: '공지 수정', body: '변경', mode: 'draft', expectedVersion: live.version })).notice;
    await unchanged('notice.save (draft)');
    const reviewed = await f.ok('notice.publish-reviewed', { id: live.id, published: true, expectedVersion: draft.version, expectedDestinations: { ...destinations, home: true, screen: 'available' } });
    await unchanged('notice.publish-reviewed');
    await f.ok('notice.publish', { id: live.id, published: false, expectedVersion: reviewed.notice.version });
    await unchanged('notice.publish (unpublish)');

    // 일정과 장소 안내.
    const program = (await f.ok('program.save', { title: '일정', date: '2027-01-16', start: '10:00', end: '11:00', mode: 'draft' })).program;
    await unchanged('program.save');
    await f.ok('program.publish-reviewed', { id: program.id, published: true, expectedVersion: program.version, expectedDestinations: destinations });
    await unchanged('program.publish-reviewed');
    const venue = (await f.ok('venue.save', { name: '장소', mode: 'draft', expectedVersion: 0 })).venue;
    await unchanged('venue.save');
    await f.ok('venue.publish-reviewed', { expectedVersion: venue.version, expectedDestinations: destinations });
    await unchanged('venue.publish-reviewed');

    // 참가자 페이지 디자인·배너와 행사 소개.
    const page = await f.ok('attendee.page.save', { intro: '합성 안내', accent: '#E76D26', showAnnouncements: true, showSchedule: true, showPrograms: true, showVenue: true });
    await unchanged('attendee.page.save');
    await f.ok('attendee.page.publish-reviewed', { expectedDraftVersion: page.draftVersion, expectedDestinations: destinations });
    await unchanged('attendee.page.publish-reviewed');
    await f.ok('branding.save', { tagline: '새 행사 소개' });
    await unchanged('branding.save');
  });
}

// The showOnScreen-less operator paths, each with every kind of designation on the screen.
for (const kind of Object.keys(designations)) {
  test(`revealing a quiz, publishing a draw result and running a draw program without showOnScreen leave a designated ${kind} alone`, async () => {
    const f = await fixture();
    await designations[kind](f);
    const before = await f.display();
    const unchanged = async (step) => assert.deepEqual(await f.display(), before, `${step} without showOnScreen`);
    const quiz = await openModule(f, 'quiz', '다른 퀴즈', { answer: '정답' });
    const revealed = await f.ok('module.reveal', { id: quiz.id });
    assert.equal(revealed.display, undefined, 'a reveal without showOnScreen carries no display');
    await unchanged('module.reveal');
    const draw = await openModule(f, 'draw', '다른 추첨');
    const drawn = await f.ok('draw.run', { id: draw.id, count: 1 });
    await unchanged('draw.run');
    await f.ok('draw.publish', { id: draw.id, expectedDrawId: drawn.draw.id });
    await unchanged('draw.publish');
    const module = await openModule(f, 'draw', '프로그램 추첨');
    const saved = await f.ok('draw.program.save', {
      name: '개인 추첨', quota: 2, moduleId: module.id, status: 'OPEN', eligibility: 'PERSON', overlap: 'PROGRAM', requireLuckyNumber: false,
      prizeTiers: [{ name: '1등', count: 1 }, { name: '2등', count: 1 }],
    });
    await f.ok('draw.program.run', { id: saved.program.id, count: 1 });
    await unchanged('draw.program.run');
    // The explicit choice is the one path that may change the screen.
    const shown = await f.ok('draw.program.run', { id: saved.program.id, count: 1, showOnScreen: true });
    assert.equal(shown.display.type, 'draw');
    assert.deepEqual([(await f.display()).type, (await f.display()).moduleId], ['draw', module.id]);
  });
}

test('a quiz reveal that explicitly asks for the screen still puts the answer on it', async () => {
  const f = await fixture();
  await designations.poll(f);
  const quiz = await openModule(f, 'quiz', '정답 공개 퀴즈', { answer: '정답' });
  const revealed = await f.ok('module.reveal', { id: quiz.id, showOnScreen: true });
  assert.deepEqual([revealed.display.type, revealed.display.moduleId], ['quiz', quiz.id]);
  assert.deepEqual([(await f.display()).type, (await f.display()).moduleId], ['quiz', quiz.id]);
});

test('publishing other notices does not replace a notice on the screen, and unpublishing that notice takes it off the screen', async () => {
  const f = await fixture();
  const pinned = (await f.ok('notice.save', { title: '고정 공지', body: '본문', published: true })).notice;
  await f.ok('display.set', { type: 'notice', noticeId: pinned.id });
  const before = await f.display();
  await f.ok('notice.save', { title: '다른 공지', body: '본문', published: true });
  assert.deepEqual(await f.display(), before, 'another notice is published');
  // Owner 2026-12-28 (띄운 자리에서 내린다): a notice participants can no longer read leaves the screen too. Keeping the pointer
  // made the console say it was still shown, and showing the notice again later would have put it back on the wall by itself.
  await f.ok('notice.publish', { id: pinned.id, published: false, expectedVersion: pinned.version });
  assert.equal((await f.display()).type, 'idle');
  await f.ok('notice.publish', { id: pinned.id, published: true, expectedVersion: pinned.version + 1 });
  assert.equal((await f.display()).type, 'idle', 'publishing it again does not put it back on the screen');
});
