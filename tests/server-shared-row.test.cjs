'use strict';
// The event row everyone in the room reads: parsed once per change, and never older than the question.
const { test: nodeTest, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const h = require('./helpers/postgres-api-server.cjs');
const { emptyWorkspace } = require('../server/state');
const { createSharedRows, sharedRowsOf } = require('../server/shared-row');
const { createPublicEvents } = require('../server/public-events');

const test = h.databaseUrl ? nodeTest : (name, fn) => nodeTest(name, { skip: 'isolated PostgreSQL required' }, fn);
const suffix = crypto.randomUUID().replace(/-/g, '');
let api, number = 0;
before(async () => { if (h.databaseUrl) api = await h.startApiHarness(); });
after(async () => { if (api) await api.close(); });

async function event() {
  number += 1;
  const slug = `row-${number}-${suffix}`;
  await h.insertEvent(api.database, { orgId: h.LEGACY_ORG, id: slug, slug, payload: { id: slug, slug, name: '처음 이름', stage: 'LIVE', features: [] }, workspace: emptyWorkspace() });
  return slug;
}
// Straight into the table and without a new revision number, like a repair by hand.
const notice = (slug, n) => api.database.query("UPDATE event_workspaces SET payload = jsonb_set(payload, '{notices}', $2::jsonb) WHERE event_id = $1",
  [slug, JSON.stringify([{ id: 'n', title: String(n), body: '', published: true }])]);
function counted(database) {
  const loads = { count: 0, fail: false };
  return { loads, query: async (sql, values) => {
    if (sql.includes('workspace_payload')) { loads.count += 1; if (loads.fail) { loads.fail = false; throw new Error('연결이 끊겼습니다'); } }
    return database.query(sql, values);
  } };
}

test('a change that was saved before the question is in the answer, also with many asking at once', async () => {
  const slug = await event(), events = createPublicEvents(api.database);
  for (let n = 1; n <= 40; n += 1) {
    await notice(slug, n);
    // Readers that were already under way must not hand their older copy to the ones who ask now.
    const seen = await Promise.all(Array.from({ length: 8 }, () => events.loadPublicEvent(slug)));
    assert.deepEqual([...new Set(seen.map((answer) => answer.workspace.notices[0].title))], [String(n)]);
  }
  await Promise.all([...Array(20).keys()].map(async (n) => {
    if (n % 4 === 0) await notice(slug, 100 + n);
    assert.ok(Number((await events.loadPublicEvent(slug)).workspace.notices[0].title) >= (n % 4 === 0 ? 100 : 40));
  }));
  await api.database.query("UPDATE events SET payload = jsonb_set(payload, '{name}', '\"바꾼 이름\"') WHERE id = $1", [slug]);
  assert.equal((await events.loadPublicEvent(slug)).event.name, '바꾼 이름');
  await api.database.query('UPDATE events SET slug = $2 WHERE id = $1', [slug, `${slug}-moved`]);
  assert.equal(await events.loadPublicEvent(slug), null);
  assert.equal((await events.loadPublicEvent(`${slug}-moved`)).event.name, '바꾼 이름');
});

test('a full room costs one read of the event, and a failed read is not remembered', async () => {
  const slug = await event(), database = counted(api.database), rows = createSharedRows(database);
  database.loads.fail = true;
  await assert.rejects(rows.read(slug));
  database.loads.count = 0;
  const first = await Promise.all(Array.from({ length: 100 }, () => rows.read(slug)));
  assert.ok(database.loads.count <= 2, `${database.loads.count} reads`);
  assert.equal(new Set(first).size <= 2, true);
  database.loads.count = 0;
  await Promise.all(Array.from({ length: 100 }, () => rows.read(slug)));
  assert.equal(database.loads.count, 0);
});

test('nobody writes on the copy that everyone reads', async () => {
  const slug = await event(), at = '2026-12-30T00:00:00.000Z', later = '2099-01-01T00:00:00.000Z', image = `/api/events/${slug}/files/f1`;
  const person = (id) => ({ id, name: `합성 ${id}`, phone: '01012345678', email: '', company: '가온', group: '가온', status: 'APPROVED', inside: true, everIn: true, revoked: false,
    ticket: `ET:${slug}:T-${id.padEnd(43, 'a')}`, ticketExpiresAt: later, paymentStatus: 'FREE', answers: {}, consent: null, createdAt: at });
  const workspace = { ...emptyWorkspace(), participants: [person('p1'), person('p2')],
    notices: [{ id: 'n1', title: '공지', body: '{{이름}}님 어서 오세요', published: true, createdAt: at }, { id: 'n2', title: '나중에', body: '', published: true, publishAt: later, createdAt: at }],
    program: [{ id: 's1', title: '개회', start: '10:00', end: '11:00', published: true }],
    modules: [{ id: 'q1', type: 'quiz', title: '퀴즈', status: 'OPEN', choices: ['가', '나'], answers: ['가'], published: true }, { id: 'v1', type: 'poll', title: '투표', status: 'OPEN', options: ['가', '나'], published: true },
      { id: 'a1', type: 'qna', title: '질문', status: 'OPEN', published: true }, { id: 'd1', type: 'draw', title: '추첨', status: 'CLOSED', published: true, winners: [{ participantId: 'p1', name: '합성 p1', at }] }],
    responses: [{ id: 'r1', moduleId: 'q1', participantId: 'p1', answer: '가', at }, { id: 'r2', moduleId: 'v1', participantId: 'p2', answer: '나', at }],
    questions: [{ id: 'k1', moduleId: 'a1', participantId: 'p2', text: '언제 끝나나요?', status: 'APPROVED', likes: ['p1'], at }],
    photos: [{ id: 'h1', participantId: 'p1', url: image, fileId: 'f1', status: 'APPROVED', at }], posts: [{ id: 'o1', participantId: 'p1', body: '반갑습니다', status: 'APPROVED', at }],
    booths: [{ id: 'b1', name: '부스', stamp: true, published: true }], visits: [{ id: 'i1', boothId: 'b1', participantId: 'p1', at }], luckyNumbers: [{ number: 7, participantId: 'p1' }],
    quizLive: { active: true, phase: 'QUESTION', index: 0, total: 1, moduleId: 'q1', revision: 3 } };
  await api.database.query('UPDATE event_workspaces SET payload = $2::jsonb WHERE event_id = $1', [slug, JSON.stringify(workspace)]);
  const freeze = (value) => { if (value && typeof value === 'object' && !Object.isFrozen(value) && !(value instanceof Date)) { Object.freeze(value); Object.values(value).forEach(freeze); } return value; };
  const events = createPublicEvents(api.database), rows = sharedRowsOf(api.database), row = freeze(await rows.read(slug));
  // A write on a frozen copy throws: an answer that comes out proves that nobody wrote.
  for (const answer of [await events.loadPublicEvent(slug), await events.loadTicket(slug, workspace.participants[0].ticket)]) assert.ok(answer.workspace.notices.length);
  assert.equal(await rows.read(slug), row, 'it was this copy that they read');
});

test('copies do not pile up: an event nobody reads is let go, and only so many are kept', async () => {
  const slugs = [await event(), await event(), await event()];
  const few = createSharedRows(api.database, { maxEvents: 2 });
  for (const slug of slugs) await few.read(slug);
  assert.equal(few.size(), 2);
  const short = createSharedRows(api.database, { idleMs: 30 });
  await short.read(slugs[0]);
  assert.equal(short.size(), 1);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(short.size(), 0);
  assert.equal((await short.read(slugs[0])).slug, slugs[0]);
});
