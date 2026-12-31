'use strict';

// 「메시지 보내기」가 만든 내용을 서버의 진짜 처리(server/commands/content-results.js)에 넣어 본다: 화면이 보낼 수 있다고 한 것은 서버도 받고, 화면이 막은 것은 서버도 막는다.
// 데이터베이스와 발송 업체는 대역이라 실제로 나가는 것은 없다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const { inDays, person, take, world } = require('./helpers/message-world.cjs');

const send = loadWebModule(`${EVENT}/messages/send/send-model.ts`);
const sent = loadWebModule(`${EVENT}/messages/shared/sent-model.ts`);
const { subjectWords } = loadWebModule(`${EVENT}/messages/shared/slot-words.ts`);
const { confirmsCharsetReviewedMessageCreate } = loadWebModule('lib/operator-context.ts');
const { messageBytes, messageSubject, renderText } = require('../server/messaging-solapi');
const { buildMessageDispatch } = require('../server/commands/content-results');

const OWN = { body: '{{이름}}님, 주차장이 바뀌었습니다.' };

test('화면이 보낼 수 있다고 한 것은 서버가 받고, 화면은 그 답을 이 요청의 결과로 알아본다', async () => {
  const cases = {
    '전날 안내 예약': [take('SMS', 'basic-reminder'), 'SCHEDULED'],
    '지금 보내기': [take('SMS', 'basic-entry'), 'SENDING'],
    '저장해 둔 문구': [take('SMS', 'mine'), 'SENDING'],
    '직접 쓰기': [take('SMS', '', OWN), 'SENDING'],
    '사진 문자': [take('MMS', '', { ...OWN, photo: { id: 'f1', name: '지도.jpg' } }), 'SENDING'],
    '문자에 붙인 사진': [take('SMS', '', { ...OWN, photo: { id: 'f1', name: '지도.jpg' } }), 'SENDING'],
    '저장해 둔 문구에 붙인 사진': [take('SMS', 'mine', { photo: { id: 'f1', name: '지도.jpg' } }), 'SENDING'],
    '전날 안내 예약에 붙인 사진': [take('SMS', 'basic-reminder', { photo: { id: 'f1', name: '지도.jpg' } }), 'SCHEDULED'],
    '알림톡': [take('ALIMTALK', 'guide', { fields: { 준비물: '노트북' }, fallback: true }), 'SENDING'],
    '알림톡 예약': [take('ALIMTALK', 'qr', { fallback: false, when: 'date', date: inDays(3), time: '09:30' }), 'SCHEDULED'],
    '연습': [take('SMS', 'basic-entry', { practice: true }), 'SIMULATED'],
    '연습 예약': [take('SMS', 'basic-reminder', { practice: true }), 'SCHEDULED'],
  };
  for (const [name, [make, status]] of Object.entries(cases)) {
    const { stop, status: code, campaign, id, payload, body, field } = await world().press(make);
    assert.equal(stop, null, name);
    assert.deepEqual([code, campaign?.status], [201, status], `${name} ${field ?? ''}`);
    assert.equal(confirmsCharsetReviewedMessageCreate(id, payload, body), true, name);
    assert.equal(sent.sentAnswer(campaign).ok, true, name);
  }
});

test('발송 연결이 없을 때 화면이 허락하는 것도 서버가 받는다: 연습 기록과, 눌러야 나가는 예약', async () => {
  const off = { integrations: { connected: false, provider: '' } };
  const now = await world(off).press(take('SMS', 'basic-entry', { practice: false }));
  assert.deepEqual([now.stop, now.campaign.status], [null, 'SIMULATED'], '고집해도 연습이다');
  const later = await world(off).press(take('SMS', 'basic-reminder', { practice: false }));
  assert.deepEqual([later.stop, later.campaign.status, later.campaign.scheduleMode, later.campaign.simulate], [null, 'SCHEDULED', 'MANUAL', false]);
});

test('카카오 채널이 연결되지 않았으면 알림톡은 기록도 남기지 않고 막고, 문자와 연습은 그대로 된다', async () => {
  const off = { integrations: { alimtalkReady: false } };
  for (const later of [{}, { when: 'date', date: inDays(3), time: '09:30' }]) {
    const place = world(off);
    const { stop, status, field } = await place.press(take('ALIMTALK', 'guide', { fields: { 준비물: '노트북' }, fallback: true, ...later }));
    assert.deepEqual([stop.connect, status, field, place.workspace.messages.length], [true, 409, 'channel', 0]);
    assert.match(stop.text, /카카오 채널이 연결되지 않아/);
  }
  const practice = await world(off).press(take('ALIMTALK', 'guide', { fields: { 준비물: '노트북' }, fallback: true, practice: true }));
  assert.deepEqual([practice.stop, practice.campaign.status], [null, 'SIMULATED']);
  const letter = await world(off).press(take('SMS', 'basic-entry'));
  assert.deepEqual([letter.stop, letter.campaign.status], [null, 'SENDING']);
  // 예약한 뒤에 채널이 끊겼으면 눌러도 나가지 않고 예약으로 남는다.
  const place = world();
  const booked = await place.press(take('ALIMTALK', 'guide', { fields: { 준비물: '노트북' }, fallback: true, when: 'date', date: inDays(3), time: '09:30' }));
  place.workspace.messages[0].scheduled = new Date(Date.now() - 60_000).toISOString();
  await assert.rejects(place.run('message.retry-charset-reviewed', { id: booked.id }, 'late', { alimtalkReady: false }), (error) => error.code === 'ALIMTALK_NOT_CONNECTED' && error.status === 409);
  assert.deepEqual([place.workspace.messages[0].status, place.workspace.messages[0].attempts], ['SCHEDULED', 0]);
});

test('화면이 막은 것은 서버도 막는다', async () => {
  const revoked = [person('p1', '강수아'), person('p2', '임도윤', { revoked: true })];
  const cases = {
    '받는 사람 없음': [{}, take('SMS', '', { ...OWN, who: 'pick', ids: [] })],
    '빈 글': [{}, take('SMS', '', { body: ' ' })],
    '긴 글': [{}, take('SMS', '', { body: '가'.repeat(2001) })],
    '문자에 직접 채우는 칸': [{}, take('SMS', '', { body: '{{준비물}} 안내' })],
    '알림톡의 빈칸': [{}, take('ALIMTALK', 'guide', { fallback: true })],
    '알림톡 글자를 바꿈': [{}, take('ALIMTALK', 'qr', { fallback: true, body: '바꾼 글' })],
    '사진 없는 사진 문자': [{}, take('MMS', '', OWN)],
    '지난 때': [{}, take('SMS', '', { ...OWN, when: 'date', date: inDays(-1), time: '09:00' })],
    '쓸 수 없는 티켓 링크': [{ people: revoked }, take('SMS', 'basic-entry')],
    '쓸 수 없는 티켓 버튼': [{ people: revoked }, take('ALIMTALK', 'qr', { fallback: false })],
    '문자로 못 보내는 글자': [{}, take('SMS', '', { body: '안내 🎉' })],
    '문자로 못 보내는 이름': [{ people: [person('p1', '강🎉수아')] }, take('SMS', '', OWN)],
    '대신 보낼 문자의 글자': [{}, take('ALIMTALK', 'guide', { fields: { 준비물: '🎤' }, fallback: true })],
    '럭키번호가 없는 사람': [{ lucky: ['p1'] }, take('SMS', 'basic-winner', { ids: ['p1', 'p2'] })],
  };
  for (const [name, [setup, make]] of Object.entries(cases)) {
    const { stop, status } = await world(setup).press(make);
    assert.notEqual(stop, null, name);
    assert.ok(status === 400 || status === 409, `${name}: 서버는 ${status}`);
  }
});

test('쓸 수 없는 티켓은 그 사람만 빼면 나가고, 대신 보낼 문자가 없는 알림톡은 그림 글자가 있어도 나간다', async () => {
  const revoked = world({ people: [person('p1', '강수아'), person('p2', '임도윤', { revoked: true })] });
  const first = await revoked.press(take('SMS', 'basic-entry'));
  const rest = await revoked.press(take('SMS', 'basic-entry', { who: 'pick', ids: first.payload.ids.filter((id) => !first.stop.drop.includes(id)) }));
  assert.deepEqual([rest.stop, rest.status, rest.payload.ids], [null, 201, ['p1']]);
  const letters = await world().press(take('ALIMTALK', 'guide', { fields: { 준비물: '🎤' }, fallback: false }));
  assert.deepEqual([letters.stop, letters.status], [null, 201]);
});

test('럭키번호가 없는 사람은 누르기 전에 세어 말하고, 그 사람만 빼면 나간다. 예약은 막지 않는다', async () => {
  const some = world({ lucky: ['p1'] });
  const first = await some.press(take('SMS', 'basic-winner', { ids: ['p1', 'p2'] }));
  assert.match(first.stop.text, /럭키번호가 없는 사람이 1명 있습니다/);
  const rest = await some.press(take('SMS', 'basic-winner', { ids: first.payload.ids.filter((id) => !first.stop.drop.includes(id)) }));
  assert.deepEqual([rest.stop, rest.status, rest.payload.ids], [null, 201, ['p1']]);
  const later = await world().press(take('SMS', 'basic-winner', { ids: ['p1', 'p2'], when: 'date', date: inDays(3), time: '10:00' }));
  assert.deepEqual([later.stop, later.status], [null, 201], '보낼 때까지 번호를 나눠 줄 수 있다');
});

test('확인하는 사이 받는 사람이 바뀌면 서버가 멈추고, 화면이 알아보는 칸으로 알려 준다', async () => {
  const place = world();
  const { status, field } = await place.press((now) => { place.workspace.participants[1].phone = '01099998888'; return take('SMS', '', OWN)(now); });
  assert.deepEqual([status, field], [409, 'expectedRecipientVersions']);
  assert.equal((await place.press(take('SMS', '', OWN))).status, 201, '다시 읽고 누르면 나간다');
});

test('예약을 고치면 앞의 예약은 나가지 않고, 새 예약이 고친 그대로 남는다', async () => {
  for (const make of [take('SMS', 'basic-reminder'), take('ALIMTALK', 'guide', { fields: { 준비물: '노트북' }, fallback: true, when: 'date', date: inDays(3), time: '09:30' }), take('MMS', '', { ...OWN, photo: { id: 'f1', name: '지도.jpg' }, who: 'pick', ids: ['p2'], when: 'date', date: inDays(4), time: '10:00', anchor: 6 })]) {
    const place = world();
    const booked = await place.press(make);
    assert.equal(booked.status, 201);
    const now = place.facts();
    const back = send.editAnswers(now.campaigns[0], now);
    const key = (answers) => send.answersKey(answers, now, send.sendPeople(answers, now.participants));
    assert.equal(key(back), key(booked.answers), '저장된 예약에서 처음 답이 그대로 되살아난다');
    const { body } = await place.run('message.cancel', { id: booked.id });
    assert.deepEqual([body.message.status, body.message.reservationReloadSafe], ['CANCELLED', true], '아직 나가지 않은 것이 확실할 때만 새로 예약한다');
    const again = await place.press(() => ({ ...back, when: 'date', date: inDays(5), time: '11:00', anchor: null }));
    assert.deepEqual([again.stop, again.status, Date.parse(again.campaign.scheduled)], [null, 201, Date.parse(`${inDays(5)}T11:00:00+09:00`)]);
    assert.deepEqual(place.workspace.messages.map((one) => one.status), ['SCHEDULED', 'CANCELLED']);
    assert.equal(again.campaign.body, booked.campaign.body);
  }
});

test('행사 날짜에 맞춘 예약은 규칙을 함께 남긴다', async () => {
  const { campaign } = await world().press(take('SMS', 'basic-reminder'));
  assert.deepEqual(campaign.scheduleAnchor, { days: 1, time: '18:00' });
  assert.equal(Date.parse(campaign.scheduled), Date.parse(`${inDays(9)}T18:00:00+09:00`));
  assert.equal(campaign.scheduleMode, 'AUTO');
});

test('「행사 3일 전」을 누른 뒤에 행사 날짜가 바뀌어도, 바뀐 날짜에서 센 때로 예약된다', async () => {
  const { stop, status, campaign } = await world().press(take('SMS', '', { ...OWN, when: 'date', date: inDays(6), time: '10:00', anchor: 3 }));
  assert.deepEqual([stop, status, Date.parse(campaign.scheduled)], [null, 201, Date.parse(`${inDays(7)}T10:00:00+09:00`)], '행사 열흘 뒤, 그 사흘 전');
});

test('문자도 알림톡도 행사 날짜를 요일까지 한글로 적고, 미리보기의 글은 서버가 보내는 글과 같다', async () => {
  const place = world({ event: { date: '2027-01-07' } });
  for (const [way, body] of [['SMS', '{{이름}}님, {{행사명}}\n일시: {{행사일}}'], ['MMS', '일시: {{행사일}}'], ['ALIMTALK', '']]) {
    const make = way === 'ALIMTALK' ? take(way, 'guide', { fields: { 준비물: '노트북' }, fallback: true }) : take(way, '', { body, ...(way === 'MMS' ? { photo: { id: 'f1', name: '지도.jpg' } } : {}) });
    const { answers, id } = await place.press(make);
    const message = place.workspace.messages.find((item) => item.id === id);
    const [first] = buildMessageDispatch(place.row, place.workspace, message).recipients;
    const goes = renderText(message.body, first.variables);
    assert.match(goes, /2027년 1월 7일\(목\)/, way);
    assert.equal(renderText(answers.body, send.lookValues(answers, place.facts(), first.name)), goes, way);
  }
});

test('미리보기의 제목은 서버가 업체에 넘기는 제목과 같고, 긴 문자와 사진 문자에만 있다', async () => {
  const place = world();
  for (const make of [take('SMS', 'basic-reminder'), take('SMS', 'mine'), take('SMS', '', { body: '{{이름}}님, 지하 주차장이 공사로 닫혀 건너편 공영 주차장을 써 주셔야 합니다. 주차권은 안내대에서 드립니다. 감사합니다.' }), take('MMS', '', { ...OWN, photo: { id: 'f1', name: '지도.jpg' } }), take('ALIMTALK', 'guide', { fields: { 준비물: '노트북' }, fallback: true })]) {
    const { campaign, answers } = await place.press(make);
    const now = place.facts();
    const filled = send.lookValues(answers, now, '강수아');
    const shown = subjectWords(answers.way, send.sendTitle(answers, now), answers.body, filled);
    const long = campaign.channel === 'MMS' || (campaign.channel === 'SMS' && messageBytes(answers.body.replace('{{티켓링크}}', `https://event.example.test/${'x'.repeat(60)}`).replace('{{이름}}', '강수아').replace('{{행사명}}', now.eventName).replace('{{행사일}}', filled.행사일)) > 90);
    assert.equal(shown, long ? messageSubject(campaign.title) : '', campaign.title);
    assert.doesNotMatch(campaign.title, /\d+\/\d+$/, '받는 사람에게 보이는 제목에 보내는 날짜를 덧붙이지 않는다');
  }
});
