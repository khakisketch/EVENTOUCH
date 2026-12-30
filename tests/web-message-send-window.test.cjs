'use strict';

// 「메시지 보내기」 창을 진짜 파일로 그려 놓고 눌러 본다: 마지막 확인을 보기 전에는 나가지 않고, 예약을 고치다가 잃는 것이 없고, 적던 글이 말없이 사라지지 않는다.
// 서버 쪽은 진짜 처리(message-world)이고 발송 업체는 대역이라 실제로 나가는 것은 없다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mountWeb } = require('./helpers/mount-web.cjs');
const { EVENT } = require('./helpers/web-module.cjs');
const { person, take, world } = require('./helpers/message-world.cjs');

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => JSON.parse(JSON.stringify(body)) });
const later = () => { let done; const promise = new Promise((resolve) => { done = resolve; }); return { promise, done }; };

/** 창 하나. hold(command) = 그 요청을 잡아 둔다. read = 마지막 확인에서 새로 읽는 일. */
async function open(start, { place = world(), read = async () => true, locked = () => '', hold = async () => {}, upload = async () => ({ fileId: 'f1', name: '지도.jpg' }) } = {}) {
  const asked = [], went = [], given = { place, read, locked };
  const consoleFetch = async (_url, init) => {
    const { commandId, command, payload } = JSON.parse(init.body);
    asked.push({ command, payload });
    await hold(command);
    try { const { status, body } = await place.run(command, payload, commandId); return reply(status ?? 200, body); }
    catch (error) { if (!error.status) throw error; return reply(error.status, { error: error.message, field: error.field }); }
  };
  const go = (name) => (...args) => { went.push([name, ...args]); };
  const props = () => {
    const facts = given.place.facts();
    return {
      eventId: 'e1', facts, campaigns: facts.campaigns, start, clock: () => Date.now(), locked: (mine) => given.locked(mine),
      onClose: go('close'), onBack: start.kind === 'edit' ? go('back') : undefined, onSent: go('sent'), onRefresh: () => given.read(), onConnect: go('connect'), onTemplates: go('templates'), onRoster: go('roster'),
    };
  };
  let ids = 0;
  const window = await mountWeb(`${EVENT}/messages/send/SendSteps.tsx`, props(), {
    './console-api': { consoleFetch }, './command-id': { randomCommandId: () => `press-${++ids}` }, '../../../../../../lib/command-id': { randomCommandId: () => `file-${++ids}` },
    '../../event-files': { eventFileUrl: (_event, id) => `/files/${id}`, uploadEventFile: upload }, '../../../../../../lib/image-fit': { fitImage: async (file) => ({ file }) },
    '../../../../../../lib/operator-receipts': { manageOperatorReceipt: () => () => {} }, '../shared/use-campaign-work': { settleReceipt: async () => {} },
    '../console-draft-guard': { useConsoleDraftGuard: () => {} },
  });
  return { ...window, asked, went, given, commands: () => asked.map((one) => one.command.replace('-charset-reviewed', '')), redraw: () => window.draw(props()), pick: (choice, how) => window.press(`[data-choice="${choice}"]`, how) };
}
const CREATE = 'message.create', CANCEL = 'message.cancel';
/** 럭키번호를 넣어 보낸 적이 있는 행사. */
const withOld = (place) => { place.workspace.messages.push({ id: 'old', title: '당첨 안내', channel: 'SMS', body: '{{이름}}님의 번호는 {{럭키번호}}입니다.', recipientIds: ['p1'], status: 'SENT', scheduled: '', simulate: false, at: '2026-12-01T00:00:00.000Z', deliveries: [] }); return place; };
/** 예약 하나가 있는 행사. */
async function booked(way, id, more, setup) {
  const place = world(setup);
  const made = await place.press(take(way, id, more));
  assert.equal(made.status, 201);
  return { place, id: made.id };
}

test('「다음」이나 「바꾸기」를 잇달아 두 번 눌러도, 둘째 누름이 처음 보는 마지막 확인의 「보내기」를 누르지 않는다', async () => {
  const app = await open({ kind: 'template', id: 'basic-entry' });
  try {
    await app.pick('not-entered'); await app.pick('now');
    assert.equal(app.asks(), '2명에게 지금 보낼까요?');
    await app.press(app.box.querySelector('[data-message-look] button'));
    assert.equal(app.asks(), '내용을 고쳐 주세요');
    await app.press('바꾸기'); await app.press('보내기', { nth: 2 });
    assert.deepEqual([app.asks(), app.commands()], ['2명에게 지금 보낼까요?', []]);
    await app.press(app.box.querySelector('[data-message-look] button'));
    await app.settle(400);
    await app.press('바꾸기', { finger: true }); await app.press('보내기', { finger: true });
    assert.deepEqual(app.commands(), [], '손가락으로 두드려도 같다');
    await app.press('보내기'); await app.settle();
    assert.deepEqual([app.commands(), app.asks()], [[CREATE], '보내고 있습니다'], '보고 한 번 누르면 나간다');
  } finally { await app.close(); }
});

test('새로 읽기 전에 눌렀으면 읽은 뒤에 보내고, 그사이 받는 사람이 늘었으면 보내지 않고 다시 묻는다', async () => {
  let turn = later();
  const app = await open({ kind: 'template', id: 'mine' }, { read: () => turn.promise });
  try {
    await app.pick('approved'); await app.pick('now');
    await app.press('보내기');
    assert.deepEqual(app.commands(), [], '아직 읽는 중이다');
    app.given.place.workspace.participants.push(person('p3', '황다은'));
    await app.redraw(); turn.done(true); await app.settle();
    assert.deepEqual([app.commands(), app.asks()], [[], '3명에게 지금 보낼까요?']);
    assert.match(app.says(), /그사이 받는 사람이나 내용이 바뀌어 보내지 않았습니다/);
    await app.press('보내기'); await app.settle();
    assert.deepEqual([app.asked.map((one) => one.payload.ids.length), app.asks()], [[3], '보내고 있습니다']);
  } finally { await app.close(); }
  turn = later();
  const same = await open({ kind: 'template', id: 'mine' }, { read: () => turn.promise });
  try {
    await same.pick('approved'); await same.pick('now');
    await same.press('보내기');
    await same.redraw(); turn.done(true); await same.settle();
    assert.deepEqual(same.commands(), [CREATE], '달라진 것이 없으면 한 번 누른 것으로 나간다');
  } finally { await same.close(); }
});

test('발송 연결이 끊긴 동안 실제 예약을 「지금」으로 바꿔 연습 기록만 남길 수 없다', async () => {
  const { place, id } = await booked('SMS', 'basic-reminder');
  const off = { ...place, facts: () => { const facts = place.facts(); return { ...facts, integrations: { ...facts.integrations, connected: false } }; } };
  const app = await open({ kind: 'edit', id, step: 'when' }, { place: off });
  try {
    const now = app.box.querySelector('[data-choice="now"]');
    assert.equal(now.disabled, true);
    assert.match(now.textContent, /발송 연결이 없어 지금은 보낼 수 없습니다/);
  } finally { await app.close(); }
  // 「지금」을 고른 뒤에 끊겼다.
  const cut = await open({ kind: 'edit', id, step: 'when' }, { place });
  try {
    await cut.pick('now');
    cut.given.place = off;
    await cut.redraw();
    assert.equal(cut.button('연습 기록 남기기').disabled, true);
    assert.match(cut.says(), /지금은 보낼 수 없습니다\. 예약은 그대로 있습니다/);
    assert.deepEqual([cut.commands(), place.workspace.messages.map((one) => one.status)], [[], ['SCHEDULED']]);
  } finally { await cut.close(); }
});

test('카카오 채널이 없으면 첫 질문에서 알리고 연결하러 갈 수 있다', async () => {
  const place = world({ integrations: { alimtalkReady: false } });
  const app = await open({ kind: 'new' }, { place });
  try {
    const kakao = app.box.querySelector('[data-choice="ALIMTALK"]');
    assert.deepEqual([kakao.disabled, app.box.querySelector('[data-choice="SMS"]').disabled], [true, false]);
    assert.match(kakao.textContent, /카카오 채널을 연결해야 보낼 수 있습니다/);
    await app.press('카카오 채널 연결하기');
    assert.deepEqual(app.went, [['connect']]);
  } finally { await app.close(); }
  // 템플릿에서 바로 온 알림톡도 다 답한 뒤가 아니라 첫 질문에서 안다.
  const from = await open({ kind: 'template', id: 'guide' }, { place });
  try { assert.match(from.says(), /카카오 채널이 연결되지 않아 알림톡을 보낼 수 없습니다/); } finally { await from.close(); }
});

test('보내지 못했으면 그 자리에서 이유를 말하고 「자세히 보기」로 잇는다', async () => {
  const place = world();
  const { run } = place;
  // 받아 간 뒤에 모두 거절된 것처럼 답한다.
  place.run = async (...args) => {
    const { status, body } = await run(...args);
    const message = { ...body.message, status: 'FAILED', providerKind: 'solapi', acceptedCount: 0, deliveries: body.message.deliveries.map((one) => ({ ...one, status: 'FAILED', error: '없는 번호입니다' })) };
    return { status, body: { ...body, message } };
  };
  const app = await open({ kind: 'template', id: 'basic-entry' }, { place });
  try {
    await app.pick('approved'); await app.pick('now');
    await app.settle(400); await app.press('보내기'); await app.settle();
    assert.equal(app.asks(), '보내지 못했습니다');
    assert.match(app.says(), /없는 번호입니다\./);
    await app.press('자세히 보기');
    assert.deepEqual(app.went.at(-1), ['close', { id: place.workspace.messages[0].id, look: true }]);
  } finally { await app.close(); }
});

test('예약을 바꾸는 도중에 화면을 떠나도 새 예약까지 끝낸다', async () => {
  const { place, id } = await booked('SMS', 'basic-reminder');
  const turn = later();
  const app = await open({ kind: 'edit', id, step: 'who' }, { place, hold: async (command) => { if (command === CANCEL) await turn.promise; } });
  try {
    await app.pick('pick');
    await app.press(app.box.querySelector('[data-person="p2"] button'));
    await app.press('1명 고르기');
    await app.press('예약 바꾸기');
    await app.leave();
    turn.done();
    await new Promise((done) => setTimeout(done, 200));
    assert.deepEqual([app.commands(), place.workspace.messages.map((one) => [one.status, one.recipientIds.length])], [[CANCEL, CREATE], [['SCHEDULED', 1], ['CANCELLED', 2]]]);
  } finally { await app.close(); }
});

test('앞서 보낸 요청을 먼저 확인해야 하면, 다 답한 뒤가 아니라 첫 질문에서 말한다', async () => {
  const app = await open({ kind: 'new' }, { locked: () => '앞서 보낸 요청이 처리됐는지 먼저 확인해 주세요.' });
  try {
    assert.match(app.says(), /무엇으로 보낼까요\?.*앞서 보낸 요청이 처리됐는지 먼저 확인해 주세요/);
    await app.press('닫기');
    assert.deepEqual(app.went.map(([name]) => name), ['close'], '적은 것이 없으니 묻지 않고 닫힌다');
  } finally { await app.close(); }
});

test('적은 글이 있으면 다른 화면으로 가기 전에도 묻고, 그만두면 그 화면으로 간다', async () => {
  const app = await open({ kind: 'new' }, { place: world({ people: [] }) });
  try {
    await app.pick('SMS'); await app.pick('own');
    await app.press('이름'); await app.press('다음');
    await app.press('참가자 명단 열기');
    assert.deepEqual([app.asks(), app.went], ['그만 쓸까요?', []]);
    await app.press('계속 쓰기');
    assert.equal(app.asks(), '누구에게 보낼까요?');
    await app.press('참가자 명단 열기'); await app.press('그만 쓰기');
    assert.deepEqual(app.went.map(([name]) => name), ['roster']);
  } finally { await app.close(); }
  const plain = await open({ kind: 'new' }, { place: world({ people: [] }) });
  try {
    await plain.pick('SMS'); await plain.pick('basic-entry');
    await plain.press('참가자 명단 열기');
    assert.deepEqual(plain.went.map(([name]) => name), ['roster'], '고르기만 했으면 바로 간다');
  } finally { await plain.close(); }
});

test('그사이 알림톡 문구가 바뀌면 같은 문구를 다시 눌러 지금 문구로 보낸다', async () => {
  const place = world();
  const app = await open({ kind: 'template', id: 'qr' }, { place });
  try {
    await app.pick('approved'); await app.pick('now'); await app.pick('no');
    place.workspace.templates.find((one) => one.id === 'qr').body = '{{이름}}님의 바뀐 입장 QR';
    await app.redraw();
    assert.match(app.says(), /그사이 문구가 바뀌었습니다/);
    await app.press('다른 문구 고르기'); await app.pick('qr');
    assert.equal(app.asks(), '2명에게 지금 보낼까요?');
    await app.press('보내기'); await app.settle();
    assert.equal(app.asked[0].payload.body, '{{이름}}님의 바뀐 입장 QR');
  } finally { await app.close(); }
});

test('예약한 뒤에 승인받은 문구가 바뀌었으면, 때만 고쳐도 마지막 확인에서 말한다', async () => {
  const { place, id } = await booked('ALIMTALK', 'qr', { fallback: false, when: 'event' });
  place.workspace.templates.find((one) => one.id === 'qr').body = '{{이름}}님의 바뀐 입장 QR';
  const app = await open({ kind: 'edit', id, step: 'fallback' }, { place });
  try {
    await app.pick('yes');
    assert.equal(app.asks(), '예약을 이렇게 바꿀까요?');
    assert.match(app.says(), /예약한 뒤에 승인받은 문구가 바뀌었습니다\. 지금 문구로 나갑니다/);
    assert.match(app.says(), /강수아님의 바뀐 입장 QR/);
  } finally { await app.close(); }
});

test('버튼으로 자리를 넣으면 커서가 곧바로 그 뒤에 있다: 이어서 친 글자가 엉뚱한 곳에 들어가지 않는다', async () => {
  const app = await open({ kind: 'new' });
  try {
    await app.pick('SMS'); await app.pick('own');
    window.requestAnimationFrame = () => 0; // 다음 그림이 늦어져도
    const field = app.box.querySelector('textarea'), spots = [];
    field.setSelectionRange = (...spot) => spots.push(spot);
    await app.press('이름');
    assert.deepEqual([field.value, document.activeElement === field, spots.at(-1)], ['[이름]', true, [4, 4]]);
  } finally { await app.close(); }
});

test('사진을 올리는 동안에는 다음 질문으로 넘어가지 않는다', async () => {
  let turn = later();
  const app = await open({ kind: 'new' }, { upload: async (_event, file) => { await turn.promise; return { fileId: 'f1', name: file.name }; } });
  try {
    await app.pick('MMS');
    const chosen = () => app.box.querySelector('img')?.getAttribute('alt') ?? '';
    await app.choose('지도.jpg');
    assert.match(app.says(), /사진을 올리는 중/);
    assert.equal(app.button('다음').disabled, true);
    turn.done(); await app.settle();
    assert.equal(chosen(), '고른 사진: 지도.jpg');
    turn = later();
    await app.choose('약도.jpg');
    assert.deepEqual([chosen(), app.button('다음').disabled], ['고른 사진: 지도.jpg', true], '앞의 사진이 있어도, 바꾸는 중에는 앞의 것으로 넘어가지 않는다');
    turn.done(); await app.settle();
    assert.equal(chosen(), '고른 사진: 약도.jpg');
    await app.press('다음');
    assert.equal(app.asks(), '어떤 내용을 보낼까요?');
  } finally { await app.close(); }
});

// owner 2026-12-30: 「문자로 발송하기에 사진도 첨부할 수 있도록」.
test('「문자」를 골라 글을 쓰는 창에서 사진을 붙이고 빼고, 마지막 확인에서 다시 고친다', async () => {
  let turn = later();
  const app = await open({ kind: 'new' }, { upload: async (_event, file) => { await turn.promise; return { fileId: 'f1', name: file.name }; } });
  const pinned = () => app.box.querySelector('[data-attach] img')?.getAttribute('alt') ?? '';
  const first = () => app.box.querySelector('[data-attach] button');
  /** 초점이 있는 버튼. 노드를 그대로 견주면 실패했을 때 화면 전체를 글로 펼친다. */
  const held = () => { const on = document.activeElement; return on === document.body ? '없음' : on.getAttribute('aria-label') ?? on.textContent; };
  try {
    assert.match(app.box.querySelector('[data-choice="SMS"]').textContent, /사진도 붙일 수 있습니다/);
    await app.pick('SMS'); await app.pick('own'); await app.type(app.box.querySelector('textarea'), '주차장이 바뀌었습니다.');
    assert.match(app.says(), /단문.*사진 붙이기1장까지\. 붙이면 요금이 더 듭니다/);
    first().focus(); await app.choose('지도.jpg');
    assert.match(app.says(), /사진을 올리는 중/);
    assert.deepEqual([app.button('다음').disabled, app.box.querySelector('textarea').disabled], [true, false], '올리는 동안에도 글은 쓸 수 있고, 다음으로는 넘어가지 않는다');
    turn.done(); await app.settle();
    assert.equal(pinned(), '붙인 사진: 지도.jpg');
    assert.match(app.says(), /사진 문자.*사진 1장사진 문자로 나갑니다바꾸기빼기/);
    assert.equal(held(), '사진 바꾸기', '누른 버튼이 사라져도 초점을 잃지 않는다');
    app.button('사진 빼기').focus(); await app.press('사진 빼기');
    assert.equal(pinned(), ''); assert.match(held(), /^사진 붙이기/);
    assert.match(app.says(), /단문/);
    app.box.querySelector('textarea').focus(); await app.choose('지도.jpg'); await app.settle();
    assert.equal(held(), '보낼 내용', '글을 쓰고 있었으면 커서를 빼앗지 않는다');
    await app.press('다음'); await app.pick('approved'); await app.pick('now');
    assert.match(app.says(), /지금 보낼까요\?사진 문자 · 보내는 번호/);
    assert.equal(app.box.querySelector('[data-message-look] img')?.getAttribute('src'), '/files/f1');
    // 마지막 확인의 「고치기」에서도 글과 사진을 한 창에서 고친다.
    await app.press('고치기');
    assert.deepEqual([app.asks(), pinned(), Boolean(app.button('내용 바꾸기'))], ['내용을 고쳐 주세요', '붙인 사진: 지도.jpg', true], '사진의 「바꾸기」와 헷갈리지 않게 갈라 적는다');
    await app.settle(400); await app.press('내용 바꾸기'); await app.settle(400);
    await app.press('보내기'); await app.settle();
    assert.deepEqual([app.asked.at(-1).payload.channel, app.asked.at(-1).payload.imageFileId, app.asks()], ['MMS', 'f1', '보내고 있습니다']);
  } finally { await app.close(); }
});

test('「사진 문자」에서 사진을 빼면 문자가 되어, 뒤로 가도 사진을 묻지 않는다', async () => {
  const app = await open({ kind: 'new' });
  try {
    await app.pick('MMS'); await app.choose('지도.jpg'); await app.settle(); await app.press('다음'); await app.pick('own');
    assert.equal(app.box.querySelector('[data-attach]').getAttribute('data-attach'), 'on', '먼저 고른 사진도 글을 쓰는 창에 보인다');
    await app.press('사진 빼기');
    await app.press('이전 질문'); assert.equal(app.asks(), '어떤 내용을 보낼까요?');
    await app.press('이전 질문'); assert.equal(app.asks(), '무엇으로 보낼까요?');
    assert.deepEqual(['SMS', 'MMS'].map((way) => app.box.querySelector(`[data-choice="${way}"]`).getAttribute('aria-pressed')), ['true', 'false']);
    // 글에 붙인 사진은 「사진 문자」로 바꿔도 다시 고르지 않고, 「사진 문자」에서 「문자」로 바꾸면 따라가지 않는다.
    await app.pick('SMS'); await app.pick('own'); await app.choose('지도.jpg'); await app.settle();
    await app.press('이전 질문'); await app.press('이전 질문'); await app.pick('MMS');
    assert.deepEqual([app.box.querySelector('img')?.getAttribute('alt'), app.button('다음').disabled], ['고른 사진: 지도.jpg', false]);
    await app.press('이전 질문'); await app.pick('SMS'); await app.pick('basic-change');
    assert.equal(app.box.querySelector('[data-attach]').getAttribute('data-attach'), 'off');
  } finally { await app.close(); }
});

test('빈칸이 있는 문구에 붙인 사진은 「바꿀 것을 누르세요」에서도 바꾸고 뺄 수 있다', async () => {
  const place = world();
  place.workspace.templates.push({ id: 'where', name: '장소 안내', channel: 'SMS', body: '{{이름}}님, {{장소}}로 와 주세요.', version: 1, archived: false });
  const app = await open({ kind: 'template', id: 'where' }, { place });
  const lines = () => [...app.box.querySelectorAll('small')].map((one) => one.textContent);
  try {
    await app.type(app.box.querySelector('input'), '3층 로비'); await app.press('다음'); await app.pick('approved'); await app.pick('now'); await app.press('고치기');
    assert.equal(app.asks(), '바꿀 것을 누르세요');
    assert.equal(lines().includes('사진'), false, '붙이지 않은 사진은 줄이 없다');
    await app.press([...app.box.querySelectorAll('button')].find((one) => one.textContent.startsWith('내용')));
    await app.choose('지도.jpg'); await app.settle(400); await app.press('내용 바꾸기'); await app.settle(400);
    assert.match(app.says(), /사진 문자 · 보내는 번호/);
    await app.press('고치기'); assert.equal(lines().includes('사진'), true);
    await app.press([...app.box.querySelectorAll('button')].find((one) => one.textContent.startsWith('사진')));
    await app.settle(400); await app.press('사진 빼기'); await app.settle(400);
    assert.match(app.says(), /지금 보낼까요\?문자 · 보내는 번호/);
    assert.equal(app.box.querySelector('[data-message-look] img'), null);
  } finally { await app.close(); }
});

test('이름으로 고를 때 같은 이름을 알아볼 수 있게 연락처를 보이되, 가운데는 가린다', async () => {
  const app = await open({ kind: 'template', id: 'mine' }, { place: world({ people: [person('p1', '강수아', { phone: '010-1234-5678', company: '한빛' }), person('p2', '강수아', { phone: '010-9876-4321' })] }) });
  try {
    await app.pick('pick');
    assert.match(app.says(), /강수아한빛 · 010-\*\*\*\*-5678.*강수아010-\*\*\*\*-4321/);
    assert.doesNotMatch(app.box.innerHTML, /1234|9876/);
  } finally { await app.close(); }
});

test('보낼 수 없는 사람을 빼는 버튼은 빼기만 한다: 몇 명에게 가는지 다시 보고 눌러야 나간다', async () => {
  const app = await open({ kind: 'copy', id: 'old' }, { place: withOld(world({ lucky: ['p1'] })) });
  try {
    await app.pick('approved'); await app.pick('now');
    assert.equal(app.asks(), '2명에게 지금 보낼까요?');
    assert.equal(app.button('보내기').disabled, true);
    await app.press('1명 빼기');
    assert.deepEqual([app.asks(), app.commands()], ['1명에게 지금 보낼까요?', []]);
    await app.press('보내기'); await app.settle();
    assert.deepEqual(app.asked.map((one) => one.payload.ids), [['p1']]);
  } finally { await app.close(); }
});

test('「1명 빼기」를 잇달아 두 번 눌러도 그 자리로 온 「보내기」가 눌리지 않는다', async () => {
  const app = await open({ kind: 'copy', id: 'old' }, { place: withOld(world({ lucky: ['p1'] })) });
  try {
    await app.pick('approved'); await app.pick('now'); await app.settle(550);
    await app.press('1명 빼기'); await app.press('보내기', { nth: 2 }); await app.settle(550);
    assert.deepEqual([app.asks(), app.commands()], ['1명에게 지금 보낼까요?', []]);
  } finally { await app.close(); }
});

test('긴 문자에는 제목이 함께 나가므로 마지막 확인에도 보인다', async () => {
  const app = await open({ kind: 'template', id: 'basic-entry' });
  try {
    await app.pick('approved'); await app.pick('now');
    assert.match(app.box.querySelector('[data-message-look]').textContent, /제목 입장 안내/);
  } finally { await app.close(); }
});
