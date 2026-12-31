'use strict';

// 「메시지 보내기」 팝업(owner 2026-12-30, 시안 1안)의 규칙을 실제 모듈로 돌려 본다: 묻는 차례, 미리 골라 두는 답, 보내기 전에 막는 까닭, 서버에 보낼 내용.
// 눌러 보는 확인은 브라우저 점검이, 서버와 맞물리는 확인은 web-message-send-server가 맡는다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, readWeb, EVENT } = require('./helpers/web-module.cjs');
const { NOW, VERSION, PEOPLE, person, kakao, messageFacts } = require('./helpers/message-facts.cjs');

const send = loadWebModule(`${EVENT}/messages/send/send-model.ts`);
const messages = loadWebModule(`${EVENT}/messages/shared/message-model.ts`);
const plain = (value) => JSON.parse(JSON.stringify(value));

const GUIDE = kakao('guide', '{{이름}}님, {{행사명}} 안내\n일시 {{행사일}} {{시간}}\n장소 {{장소}}\n프로그램 {{프로그램이름}}');
const facts = messageFacts({ templates: [GUIDE] });
const template = (id, from = facts) => from.templates.find((item) => item.id === id);
/** 그 문구를 고른 답. */
const take = (way, id, more = {}, from = facts, keep = false) => ({ ...send.takeTemplate({ ...send.emptyAnswers(), way, ...(keep ? more : {}) }, id ? template(id, from) : null, from, NOW, keep), ...more });
const OWN = { body: '{{이름}}님, 주차장이 바뀌었습니다.' };
const stop = (answers, from = facts) => send.sendStop(answers, from, send.sendPeople(answers, from.participants), NOW);
const payload = (answers, from = facts) => plain(send.sendPayload(answers, from, send.sendPeople(answers, from.participants)));

test('앞의 답에 따라 필요한 것만 하나씩 묻는다', () => {
  const asks = (answers, from = facts) => send.sendSteps(answers, from).join(' ');
  assert.equal(asks(take('SMS', 'basic-reminder')), 'way what who when ok');
  assert.equal(asks(take('MMS', '')), 'way photo what text who when ok');
  assert.equal(asks(take('SMS', '', { photo: { id: 'f1', name: '지도.jpg' } })), 'way what text who when ok', '글을 쓰다가 붙인 사진은 따로 묻지 않는다');
  assert.equal(asks(take('SMS', 'basic-change')), 'way what text who when ok', '「변경 전:」을 비워 둔 문구는 내용을 묻는다');
  assert.equal(asks(take('SMS', 'basic-winner')), 'way what who people when ok');
  assert.equal(asks({ ...take('SMS', 'basic-entry'), when: 'date' }), 'way what who when date ok');
  // 시간·장소는 행사 설정에 적은 대로 들어가므로 묻지 않는다. 설정에 없으면 묻는다.
  assert.equal(asks(take('ALIMTALK', 'guide')), 'way what field:프로그램이름 who when fallback ok');
  const bare = messageFacts({ templates: [GUIDE], venue: null });
  assert.equal(asks(take('ALIMTALK', 'guide', {}, bare), bare), 'way what field:장소 field:프로그램이름 who when fallback ok');
});

test('문구를 고르면 받을 사람과 보낼 때도 맞춰 둔다. 이미 지난 때는 고르지 않고, 명단에서 넘어온 사람은 바꾸지 않는다', () => {
  const picked = (id, from) => { const { who, when } = take('SMS', id, {}, from); return `${who} ${when}`; };
  assert.equal(picked('basic-reminder'), 'approved event');
  assert.equal(send.reservedAt(take('SMS', 'basic-reminder'), facts.eventDate), '2027-01-06T18:00');
  assert.equal(picked('basic-entry'), 'not-entered now');
  assert.equal(picked('basic-winner'), 'pick now');
  assert.equal(picked('basic-thanks'), 'approved event');
  assert.equal(picked('basic-reminder', messageFacts({ event: { date: '2026-12-30' } })), 'approved now', '하루 전이 이미 지났다');
  assert.equal(picked('basic-reminder', messageFacts({ event: { date: '' } })), 'approved now', '행사 날짜가 없으면 지어내지 않는다');
  const handed = take('SMS', 'basic-reminder', { who: 'pick', ids: ['p3'] }, facts, true);
  assert.deepEqual([handed.who, plain(handed.ids)], ['pick', ['p3']]);
  assert.equal(take('SMS', 'basic-reminder').templateId, '', '바꾼 적 없는 기본 문구는 서버에 템플릿으로 저장돼 있지 않다');
  assert.equal(take('ALIMTALK', 'guide').templateId, 'guide');
});

test('다른 문구를 눌렀다가 돌아와도 적던 글이 남는다', () => {
  const pick = (answers, id) => send.takeTemplate(answers, id ? template(id) : null, facts, NOW);
  const typed = { ...pick({ ...send.emptyAnswers(), way: 'SMS' }, ''), body: '직접 쓴 안내입니다.' };
  const other = pick(typed, 'basic-reminder');
  assert.equal(other.body, template('basic-reminder').body, '고른 문구가 그대로 나온다');
  assert.deepEqual([pick(other, '').body, pick(other, '').write], ['직접 쓴 안내입니다.', true]);
  const filled = { ...pick(other, 'basic-change'), body: '- 변경 후: 10시' };
  assert.equal(pick(pick(filled, 'basic-entry'), 'basic-change').body, '- 변경 후: 10시');
  assert.deepEqual(plain(other.drafts), { own: { body: '직접 쓴 안내입니다.' } }, '고치지 않은 문구는 담아 두지 않는다: 템플릿이 바뀌면 새 문구가 나온다');
  assert.deepEqual(plain(send.keepDrafts({ ...take('ALIMTALK', 'guide'), body: '다른 글' }, facts.templates)), {}, '승인된 알림톡 문구는 고칠 수 없다');
});

// owner 2026-12-30: 「문자로 발송하기에 사진도 첨부할 수 있도록」. 「문자」를 골라 글을 쓰는 창에서 붙인다.
test('「문자」에 붙인 사진은 사진 문자로 나가고, 다른 글에는 따라가지 않으며, 돌아오면 그대로 붙어 있다', () => {
  const map = { id: 'f1', name: '지도.jpg' }, pick = (answers, id) => send.takeTemplate(answers, id ? template(id) : null, facts, NOW);
  const own = { ...pick({ ...send.emptyAnswers(), way: 'SMS' }, ''), ...OWN, photo: map };
  assert.deepEqual([send.sendChannel(own), send.sendChannel({ ...own, photo: null })], ['MMS', 'SMS']);
  assert.match(send.lengthWords(own, facts), /사진 문자$/);
  const other = pick(own, 'basic-reminder');
  assert.deepEqual([other.photo, send.sendChannel(other)], [null, 'SMS'], '고르기만 한 문구에 앞의 사진이 딸려 나가 요금이 더 들지 않는다');
  assert.deepEqual([pick(other, '').photo, pick(other, '').body], [map, OWN.body]);
  // 문구는 그대로 두고 사진만 붙였다: 사진은 남고, 글은 늘 지금 템플릿의 글이다.
  const pinned = pick({ ...other, photo: map }, 'basic-entry');
  assert.deepEqual(plain(pinned.drafts['basic-reminder']), { photo: map });
  assert.deepEqual([pick(pinned, 'basic-reminder').photo, pick(pinned, 'basic-reminder').body], [map, template('basic-reminder').body]);
  // 뺀 사진은 돌아와도 없다.
  assert.equal(pick(pick({ ...pick(pinned, 'basic-reminder'), photo: null }, ''), 'basic-reminder').photo, null);
  // 「사진 문자」는 사진을 먼저 고른 것이라 내용을 바꿔도 그대로다.
  assert.deepEqual(pick({ ...send.emptyAnswers(), way: 'MMS', photo: map }, 'basic-entry').photo, map);
});

test('「사진 문자」를 눌러 보고 「문자」로 돌아오면 글은 남고 사진은 어느 글에도 붙어 있지 않다: 모르는 사이에 사진 문자 요금이 나가지 않는다', () => {
  const map = { id: 'f1', name: '지도.jpg' }, pick = (answers, id) => send.takeTemplate(answers, id ? template(id) : null, facts, NOW);
  const way = (answers, to, handed = false) => send.takeWay(answers, to, facts.templates, handed);
  // 직접 쓴 글과 고르기만 한 문구에 하나씩 붙여 두었다.
  const own = { ...pick({ ...pick({ ...send.emptyAnswers(), way: 'SMS' }, 'basic-reminder'), photo: map }, ''), ...OWN, photo: map };
  const pictured = way(own, 'MMS');
  assert.deepEqual([pictured.photo, plain(pictured.drafts)], [map, { own: { body: OWN.body } }], '붙인 사진은 「사진 문자」의 질문으로 옮겨 간다');
  for (const round of [way(pictured, 'SMS'), way(way(pictured, 'ALIMTALK'), 'SMS')]) {
    assert.equal(round.photo, null);
    assert.deepEqual([pick(round, '').body, pick(round, '').photo, send.sendChannel(pick(round, ''))], [OWN.body, null, 'SMS']);
    assert.deepEqual([pick(round, 'basic-reminder').photo, send.sendChannel(pick(round, 'basic-reminder'))], [null, 'SMS']);
  }
  // 알림톡만 눌러 보고 돌아왔으면 붙인 그대로다.
  assert.deepEqual(pick(way(way(own, 'ALIMTALK'), 'SMS'), '').photo, map);
  // 받을 사람과 때는 다시 묻는다. 명단에서 넘어온 사람은 그대로다.
  assert.deepEqual([way({ ...own, ids: ['p1'] }, 'MMS', true).who, way({ ...own, ids: ['p1'] }, 'MMS', true).ids, way(own, 'MMS').who], ['pick', ['p1'], '']);
});

test('고를 수 있는 문구: 켜 둔 것만, 알림톡은 알림톡끼리, 승인을 기다리는 것은 까닭과 함께', () => {
  const from = messageFacts({ templates: [GUIDE, kakao('new', '새 문구', { solapiTemplateId: '', review: { status: 'INSPECTING' } }), kakao('change', '고친 안내', { solapiTemplateId: '', replaces: 'guide', review: { status: 'INSPECTING' } }),
    { id: 'mine', name: '주차 안내', channel: 'SMS', body: '주차장이 바뀌었습니다.', description: '' }, { id: 'basic-thanks', name: '감사 인사', channel: 'SMS', body: '고맙습니다', archived: true, version: 2 }] });
  assert.deepEqual(plain(send.choicesFor('ALIMTALK', from.templates).map((item) => [item.id, send.waitingWords(item) !== ''])), [['guide', false], ['new', true]], '고친 문구는 승인될 때까지 원래 문구만 보인다');
  assert.deepEqual(plain(send.choicesFor('MMS', from.templates).map((item) => item.id)), ['mine', 'basic-reminder', 'basic-entry', 'basic-change', 'basic-winner']);
  assert.equal(send.templateHint(template('basic-reminder', from)), '참가 확정 전원에게 · 행사 하루 전');
  assert.equal(send.templateHint(template('basic-entry', from)), '아직 입장 안 한 사람에게 · 지금');
  assert.equal(send.templateHint(template('mine', from)), '주차장이 바뀌었습니다.');
});

test('받는 사람: 취소한 사람은 어디에도 없고, 입장했는지 모르는 사람은 「아직 입장 안 한 사람」으로 세지 않는다', () => {
  const people = [...PEOPLE, person('p6', '확인중', { attendanceReview: true }), person('p7', '모름', { inside: undefined }), person('p8', '표 취소', { ticketReview: 'cancelled' })];
  const { participants } = messageFacts({ people });
  const ids = (list) => plain(list.map((one) => one.id));
  assert.deepEqual(ids(send.audience(participants, 'approved')), ['p1', 'p2', 'p6', 'p7']);
  assert.deepEqual(ids(send.audience(participants, 'not-entered')), ['p1']);
  assert.deepEqual(ids(send.sendPeople({ who: 'pick', ids: ['p5', 'p4', 'p3', 'gone', 'p8'] }, participants)), ['p3', 'p5'], '고른 뒤에 취소했거나 지운 사람도 빠진다');
  assert.deepEqual(ids(send.sendPeople({ who: '', ids: ['p1'] }, participants)), [], '고르지 않았으면 아무도 아니다');
  assert.equal(send.whoText({ who: 'approved' }, participants.slice(0, 2)), '참가 확정 전원 2명');
  assert.equal(send.whoText({ who: 'pick' }, participants.slice(0, 3)), '강수아 외 2명');
});

test('발송 연결이 없으면 지금 보내기는 연습만 되고, 예약은 눌러야 나간다', () => {
  const mode = (answers, integrations = {}, schedule = {}) => { const { practice, forced, auto } = send.sendMode({ ...send.emptyAnswers(), ...answers }, messageFacts({ integrations, schedule })); return [practice, forced, auto]; };
  assert.deepEqual(mode({ when: 'now' }), [false, false, false]);
  assert.deepEqual(mode({ when: 'now', practice: true }), [true, false, false]);
  assert.deepEqual(mode({ when: 'event' }), [false, false, true]);
  assert.deepEqual(mode({ when: 'event', practice: true }), [true, false, false], '연습 예약은 저절로 나가지 않는다');
  // 연결을 모르는 것도 연결되지 않은 것이다.
  for (const connected of [false, undefined, null, 'true', 1]) {
    assert.deepEqual(mode({ when: 'now', practice: false }, { connected }), [true, true, false], String(connected));
    assert.deepEqual(mode({ when: 'date', practice: false }, { connected }), [false, false, false], String(connected));
    assert.deepEqual(mode({ when: 'date' }, { connected }), [true, false, false], '고르지 않았으면 연습');
  }
  assert.deepEqual(mode({ when: 'date', practice: false }, { connected: false, orgIsolated: true }), [true, true, false], '새로 만든 조직은 연결하기 전까지 늘 연습');
});

test('저절로 나간다는 것은 서버가 정말 할 수 있을 때만이다', () => {
  const answers = take('SMS', 'basic-reminder');
  const warns = (integrations, schedule, more = {}) => { const from = messageFacts({ integrations, schedule }); return send.sendWarns({ ...answers, practice: false, ...more }, from, send.sendPeople(answers, from.participants)).join(' '); };
  const auto = (integrations, schedule) => payload({ ...answers, practice: false }, messageFacts({ integrations, schedule })).scheduleMode;
  assert.deepEqual([auto(), warns()], ['AUTO', '']);
  for (const schedule of [{ autoConfigured: false }, { eligibleForAuto: false }, { workerStarted: false }, null]) {
    assert.equal(auto({}, schedule), 'MANUAL', JSON.stringify(schedule));
    assert.equal(warns({}, schedule), '저절로 나가지 않습니다. 정한 시각이 지나면 「지금 보내기」를 눌러 주세요.');
  }
  assert.equal(auto({ connected: false }), 'MANUAL');
  assert.match(warns({ connected: false }), /그 전에 발송 연결도 해 두어야 합니다\.$/);
  assert.equal(warns({}, { autoConfigured: false }, { practice: true }), '', '연습에는 나간다는 말도 안 나간다는 말도 하지 않는다');
});

test('보낼 수 없는 까닭 하나를, 고치러 갈 질문과 함께 말한다', () => {
  const own = take('SMS', '', OWN);
  const at = (answers, from) => { const found = stop(answers, from); return found && (found.step ?? (found.drop ? `빼기 ${found.drop.join()}` : found.reload ? '다시 읽기' : '')); };
  assert.equal(stop(own), null);
  assert.equal(at({ ...own, who: 'pick', ids: ['p4'] }), 'who');
  assert.equal(at({ ...own, who: 'not-entered' }, messageFacts({ people: [PEOPLE[1]] })), 'who');
  assert.equal(at(own, messageFacts({ people: Array.from({ length: 5001 }, (_, index) => person(`n${index}`, `사람${index}`)) })), 'who', '한 번에 5,000명까지');
  assert.equal(at({ ...own, body: ' \n ' }), 'text');
  assert.equal(at({ ...own, body: '가'.repeat(2001) }), 'text');
  assert.equal(at({ ...own, body: '{{없는말}} 안내' }), 'text');
  assert.equal(at({ ...own, way: 'MMS' }), 'photo');
  assert.equal(at({ ...own, when: 'date', date: '2026-12-30', time: '11:59' }), 'when', '한국 시각으로 이미 지났다');
  assert.equal(at({ ...own, when: 'date', date: '2026-12-30', time: '12:01' }), null);
  assert.equal(at({ ...own, when: 'date', date: '' }), 'when');
  assert.equal(at({ ...own, templateId: 'gone' }), 'what', '그사이 삭제한 문구');
  assert.equal(at(own, messageFacts({ versions: {} })), '다시 읽기', '누구인지 확인할 값이 없으면 보내지 않는다');

  const guide = take('ALIMTALK', 'guide', { fields: { 프로그램이름: '기조연설' }, fallback: false });
  assert.equal(stop(guide), null);
  assert.equal(at({ ...guide, fields: {} }), 'field:프로그램이름');
  assert.equal(at({ ...guide, body: '바뀐 문구' }), 'what', '알림톡은 승인받은 글자 그대로만');
  for (const more of [{ archived: true }, { solapiTemplateId: '' }]) assert.equal(at(guide, messageFacts({ templates: [{ ...GUIDE, ...more }] })), 'what', JSON.stringify(more));
});

test('쓸 수 없는 티켓은 실제로 보낼 때만 막고, 그 사람만 빼고 보낼 수 있다', () => {
  const people = [PEOPLE[0], person('p9', '표없음', { ticketReview: 'revoked' })];
  const link = take('SMS', 'basic-reminder', { when: 'now' });
  const from = messageFacts({ people, templates: [kakao('qr', '입장 QR', { buttons: [{ name: '입장 QR코드', target: 'TICKET' }] }), kakao('web', '안내', { buttons: [{ name: '행사 안내', target: 'GUIDE' }] })] });
  assert.deepEqual(plain(stop(link, from).drop), ['p9']);
  assert.match(stop(link, from).text, /티켓을 쓸 수 없는 사람이 1명/);
  assert.equal(stop({ ...link, practice: true }, from), null);
  assert.deepEqual(plain(stop(take('ALIMTALK', 'qr', { fallback: false }, from), from).drop), ['p9'], '티켓을 여는 알림톡 버튼도 같다');
  assert.equal(stop(take('ALIMTALK', 'web', { fallback: false }, from), from), null);
});

test('통신사가 받지 않는 글자는 문자로 나갈 때만 막는다', () => {
  const at = (answers, from = facts) => { const found = stop(answers, from); return found && (found.step ?? found.drop.join()); };
  const own = take('SMS', '', { body: '안내입니다 🎉' });
  assert.equal(at(own), 'text');
  assert.equal(at({ ...own, body: send.dropLetters(own.body) }), null);
  assert.equal(send.dropLetters('가\n나🎉\t다\u200d'), '가\n나다', '줄 바꿈은 남긴다');
  assert.equal(at({ ...own, practice: true }), null);
  assert.equal(at(own, messageFacts({ integrations: { provider: 'http' } })), null, '서버도 솔라피 연결에서만 본다');
  const odd = messageFacts({ people: [PEOPLE[0], person('p9', '🎉손님')], templates: [GUIDE] });
  assert.equal(at(take('SMS', '', OWN), odd), 'p9');
  const guide = (fallback, from = facts) => at(take('ALIMTALK', 'guide', { fields: { 프로그램이름: '기조연설 🎤' }, fallback }, from), from);
  assert.deepEqual([guide(true), guide(false)], ['field:프로그램이름', null], '대신 보낼 문자가 없는 알림톡은 카카오 글자 그대로 나간다');
  assert.equal(at(take('SMS', 'basic-entry'), messageFacts({ event: { name: '데브콘 🎉' } })), 'text');
});

test('막지는 않지만 누르기 전에 알아야 할 것을 말한다', () => {
  const warns = (answers, from = facts) => plain(send.sendWarns(answers, from, send.sendPeople(answers, from.participants)));
  assert.deepEqual(warns(take('SMS', 'basic-entry')), []);
  assert.match(warns(take('SMS', '', { ...OWN, who: 'pick', ids: ['p1', 'p3', 'p5'] }))[0], /아직 승인하지 않은 사람 2명이 들어 있습니다/);
  const reminder = messageFacts({ autoNotify: { rules: { reminder: { enabled: true, body: 'x', days: 1, time: '18:00' } } } });
  assert.match(warns(take('SMS', 'basic-reminder', {}, reminder), reminder).join(), /같은 문자가 두 번 갈 수 있습니다/);
  const later = { when: 'date', date: '2027-01-05', time: '10:00' }, some = messageFacts({ lucky: ['p1'] });
  assert.match(warns(take('SMS', 'basic-winner', { ids: ['p1', 'p2'], ...later }, some), some).join(), /럭키번호가 없는 사람이 1명 있습니다/);
  assert.deepEqual(warns(take('SMS', 'basic-winner', { ids: ['p1'], ...later }, some), some), [], '모두 번호가 있으면 말하지 않는다');
});

test('서버에 보내는 것은 마지막에 본 답 그대로다', () => {
  const now = payload(take('SMS', 'basic-entry'));
  assert.deepEqual(now, { ids: ['p1'], expectedRecipientVersions: [VERSION], title: now.title, channel: 'SMS', body: template('basic-entry').body, simulate: false }, '지금 보내기에는 예약도 템플릿도 붙지 않는다');
  const day = payload(take('SMS', 'basic-reminder'));
  assert.deepEqual([day.ids, Date.parse(day.scheduled), day.scheduleMode, day.scheduleAnchor], [['p1', 'p2'], Date.parse('2027-01-06T18:00:00+09:00'), 'AUTO', { kind: 'EVENT_DATE', days: 1, time: '18:00' }]);
  const date = payload({ ...take('SMS', 'basic-entry'), when: 'date', date: '2027-01-05', time: '09:30', anchor: null });
  assert.deepEqual([Date.parse(date.scheduled), 'scheduleAnchor' in date], [Date.parse('2027-01-05T09:30:00+09:00'), false], '직접 정한 때는 행사 날짜를 따라가지 않는다');
  assert.deepEqual(payload({ ...take('SMS', 'basic-entry'), when: 'date', date: '2027-01-04', time: '10:00', anchor: 3 }).scheduleAnchor, { kind: 'EVENT_DATE', days: 3, time: '10:00' }, '「행사 3일 전」 버튼으로 정한 때는 따라간다');
  const photo = payload(take('MMS', '', { ...OWN, photo: { id: 'f1', name: '지도.jpg' } }));
  assert.deepEqual([photo.channel, photo.imageFileId], ['MMS', 'f1']);
  const pinned = payload(take('SMS', '', { ...OWN, photo: { id: 'f1', name: '지도.jpg' } }));
  assert.deepEqual([pinned.channel, pinned.imageFileId], ['MMS', 'f1'], '「문자」에 사진을 붙여도 같은 요청이다');
  assert.equal('imageFileId' in payload(take('SMS', '', OWN)), false);
  const guide = payload(take('ALIMTALK', 'guide', { fields: { 프로그램이름: ' 기조연설 ' }, fallback: false }));
  assert.deepEqual([guide.templateId, guide.smsFallback, guide.campaignVariables], ['guide', false, { 시간: '09:00 ~ 18:00', 장소: '코엑스 그랜드볼룸', 프로그램이름: '기조연설' }]);
  assert.equal(payload({ ...take('SMS', '', OWN), practice: true }).simulate, true);
});

test('기록 이름은 저절로 붙는다: 문구 이름이나, 인사말이 아닌 첫 문장', () => {
  assert.equal(send.sendTitle(take('SMS', 'basic-reminder'), facts), '전날 안내', '긴 문자는 이름이 제목으로도 나가므로 보내는 날짜를 덧붙이지 않는다');
  assert.equal(send.plainTitle('전날 안내 · 1/6'), '전날 안내', '예전 메시지에 붙은 날짜는 뗀다');
  assert.equal(send.ownLabel('안녕하세요. {{이름}}님, 주차장이 바뀌었습니다.\n다른 줄', '데브콘'), '주차장이 바뀌었습니다');
  assert.equal(send.ownLabel('{{행사명}} 입장 시작', '데브콘'), '데브콘 입장 시작');
  assert.equal(send.ownLabel('아주 길고 긴 안내 문장은 낱말 사이에서 끊어야 읽을 수 있습니다', ''), '아주 길고 긴 안내 문장은 낱말…');
  assert.equal(send.sendTitle(take('SMS', '', { body: '🎉 축하합니다 🎉' }), facts), '축하합니다', '문자로 보낼 수 없는 그림 글자도 뺀다');
  assert.equal(send.sendTitle(take('SMS', '', { body: '{{이름}}' }), facts), '안내 메시지');
});

test('행사 날짜에 맞춘 때는 한국 달력으로 센다', () => {
  const at = (date, days, time = '18:00') => messages.eventRelativeSchedule(date, { days, time });
  assert.deepEqual([at('2026-12-12', 1), at('2026-12-31', -1, '10:00'), at('2026-03-01', 3), at('', 1), at('2026-12-12', 1, '25:00')], ['2026-12-11T18:00', '2027-01-01T10:00', '2026-02-26T18:00', '', '']);
  assert.deepEqual([3, 1, 0, -1, -2].map(send.dayWords), ['행사 3일 전', '행사 하루 전', '행사 당일', '행사 다음 날', '행사 2일 뒤']);
  assert.equal(send.isPast('2026-12-30T12:00', NOW), true);
  assert.equal(send.isPast('읽을 수 없음', NOW), true, '읽을 수 없는 때로는 예약하지 않는다');
});

test('글의 길이: 90byte까지 단문이고, 티켓 링크는 늘 장문이다', () => {
  const length = (body, way = 'SMS') => send.lengthWords({ ...send.emptyAnswers(), way, body }, facts);
  assert.equal(length('가'.repeat(45)), '45자 · 단문');
  assert.equal(length('가'.repeat(46)), '46자 · 장문');
  assert.match(length('{{이름}}님 {{티켓링크}}'), /^약 .*장문$/);
  assert.match(length('가', 'MMS'), /사진 문자$/);
  // 이름이 길면 그 사람에게만 장문으로 나간다(2026-12-30): 요금이 다르므로 몇 명인지 말한다.
  const mixed = messageFacts({ people: [person('p1', '강수아'), person('p2', '알렉산드라이바노바'), person('p3', '크리스토퍼존슨', { status: 'PENDING' })] });
  const near = { ...send.emptyAnswers(), way: 'SMS', body: `{{이름}}님 ${'가'.repeat(39)}` };
  assert.equal(send.lengthWords(near, mixed), '약 44자 · 단문, 이름이 긴 1명은 장문', '아직 고르지 않았으면 확정한 참가자 전체를 본다');
  assert.equal(send.lengthWords({ ...near, who: 'pick', ids: ['p1'] }, mixed), '약 44자 · 단문');
});

test('주소로 온 시작을 읽는다', () => {
  const from = (search) => plain(send.sendStartFrom(search));
  assert.equal(from(''), null);
  assert.equal(from('?attention=1'), null);
  assert.deepEqual(from('?send=1'), { kind: 'new' });
  assert.deepEqual(from('?send=1&to=p1,%20p2,p1,'), { kind: 'people', ids: ['p1', 'p2'] });
  assert.deepEqual(from('?send=1&to=%20,'), { kind: 'new' });
  assert.deepEqual(from('?template=t1'), { kind: 'template', id: 't1' });
  assert.deepEqual([from('?copy=m1'), from('?edit=m1')], [{ kind: 'copy', id: 'm1' }, { kind: 'copy', id: 'm1' }], '옛 고치기 주소는 내용만 가져온다');
});

const stored = (more) => messages.parseCampaign({ id: 'm1', title: '주차 안내 · 12/30', channel: 'SMS', body: OWN.body, status: 'SENT', scheduled: '', simulate: false, smsFallback: true, recipientIds: ['p1', 'p4'], ...more });

test('「이 내용으로 새로 보내기」는 내용만 가져온다: 받는 사람과 때는 다시 묻는다', () => {
  const copy = (campaign, from = facts) => { const { answers, step, note } = send.copyStart(campaign, from); return { ...plain(answers), step, note }; };
  const text = copy(stored({ scheduled: '2026-12-29T00:00:00.000Z', scheduleMode: 'AUTO' }));
  assert.deepEqual([text.step, text.body, text.label, text.who, text.ids, text.when, text.practice], ['who', OWN.body, '주차 안내', '', [], '', null]);
  assert.equal(text.note, '', '달라진 것이 없으면 말하지 않는다');
  const old = copy(stored({ channel: 'MMS' })), kept = copy(stored({ channel: 'MMS', image: { fileId: 'f1', name: '지도.jpg' } }));
  assert.deepEqual([old.step, old.way, old.photo, old.note], ['who', 'SMS', null, '예전 사진이 남아 있지 않아 글만 보냅니다.']);
  assert.deepEqual([kept.step, kept.way, kept.photo, kept.note], ['who', 'MMS', { id: 'f1', name: '지도.jpg' }, '']);
  const guide = stored({ channel: 'ALIMTALK', templateId: 'guide', body: '옛 문구 {{프로그램이름}}', campaignVariables: { 프로그램이름: '기조연설' } });
  assert.deepEqual([copy(guide).step, copy(guide).body, copy(guide).note], ['who', GUIDE.body, '승인받은 문구가 그사이 바뀌어 지금 문구로 보냅니다.'], '알림톡은 지금 승인된 문구로 다시 읽는다');
  assert.equal(copy({ ...guide, body: GUIDE.body }).note, '');
  assert.deepEqual([copy(guide, messageFacts()).step, copy(guide, messageFacts()).body, copy(guide, messageFacts()).note], ['what', '', '앞서 보낸 문구는 지금 쓸 수 없어 다시 고릅니다.'], '쓸 수 없게 된 문구는 다시 고른다');
  assert.equal(copy(stored({ simulate: true })).practice, true, '연습은 연습으로 이어진다');
});

test('본문에 붙은 한 사람의 티켓 주소는 새로 보낼 때 받는 사람마다 자기 티켓이 된다', () => {
  const again = (body, more) => { const { answers, note } = send.copyStart(stored({ body, ...more }), facts); return [answers.body, note]; };
  const mine = 'https://event.example.test:8443/event/dev-con/ticket?ticket=ET%3Aevent-1%3AT-aB_9-z', told = '받는 사람마다 자기 티켓이 열리도록 티켓 주소를 바꿨습니다.';
  assert.deepEqual(again(`{{이름}}님, 티켓입니다.\n${mine}\n입구에서 보여 주세요.`), ['{{이름}}님, 티켓입니다.\n{{티켓링크}}\n입구에서 보여 주세요.', told]);
  for (const one of [mine.replace('/ticket?', '/home?'), `${mine}&registered=1`, mine.replace('?ticket=', '?lang=ko&ticket='), mine.replaceAll('%3A', ':')]) assert.deepEqual(again(`${one}를 눌러 주세요`), ['{{티켓링크}}를 눌러 주세요', told], one);
  for (const other of ['https://event.example.test/event/dev-con/home', 'https://example.com/ticket?ticket=1', 'https://example.com/event/a?page=2', '{{티켓링크}}']) assert.deepEqual(again(other), [other, ''], other);
  assert.deepEqual(again(mine, { channel: 'MMS' }), ['{{티켓링크}}', `예전 사진이 남아 있지 않아 글만 보냅니다. ${told}`]);
  assert.equal(send.editAnswers(stored({ status: 'SCHEDULED', scheduled: '2027-01-05T00:00:00.000Z', body: mine }), facts).body, '{{티켓링크}}', '예약을 고치며 받는 사람을 늘려도 같다');
});

test('예약 고치기는 예약한 그대로 되살리고, 바꾼 것이 있을 때만 다시 예약한다', () => {
  for (const answers of [take('SMS', 'basic-reminder'), { ...take('ALIMTALK', 'guide', { fields: { 프로그램이름: '기조연설' }, fallback: true }), when: 'date', date: '2027-01-05', time: '09:30' }, { ...take('MMS', '', { ...OWN, photo: { id: 'f1', name: '지도.jpg' }, who: 'pick', ids: ['p1', 'p3'] }), when: 'date', date: '2027-01-05', time: '10:00', practice: true }]) {
    const sent = payload(answers);
    const { ids, imageFileId, ...rest } = sent;
    const saved = messages.parseCampaign({ id: 'm1', status: 'SCHEDULED', recipientIds: ids, ...(imageFileId ? { image: { fileId: imageFileId, name: '지도.jpg' } } : {}), ...rest });
    const back = send.editAnswers(saved, facts);
    const key = (value) => send.answersKey(value, facts, send.sendPeople(value, facts.participants));
    assert.deepEqual({ ...payload(back), title: '' }, { ...sent, title: '' });
    assert.equal(key(back), key(answers), '고친 것이 없다');
    assert.notEqual(key({ ...back, body: `${back.body}.` }), key(back));
    assert.notEqual(key({ ...back, who: 'pick', ids: ['p1'] }), key(back));
    assert.notEqual(key({ ...back, when: 'date', date: '2027-01-02', anchor: null }), key(back));
  }
});

test('보내는 문은 하나이고, 확인 창의 버튼으로만 연다', () => {
  const steps = readWeb(`${EVENT}/messages/send/SendSteps.tsx`);
  assert.equal(steps.match(/"message\.create-charset-reviewed"/g).length, 1);
  assert.equal(steps.match(/onPress: press\b/g).length, 1, '마지막 확인의 버튼 하나');
  assert.equal(steps.match(/void send\(\)/g).length, 2, '그 버튼, 그리고 새로 읽기 전에 누른 것을 이어서');
  assert.match(steps, /confirmsCharsetReviewedMessageCreate\(id, asked\.payload, data\)/, '이 요청의 답일 때만 보낸 것으로 친다');
  assert.match(steps, /reservationReloadSafe !== true\) \{\s*setError\("앞의 예약이 이미 나갔을 수 있어 새로 보내지 않았습니다/, '예약 고치기는 앞의 것이 나가지 않았다고 서버가 말할 때만 새로 예약한다');
  assert.match(steps, /const asked = frozen \?\? \{ payload: sendPayload\(answers, facts, people\), people \};/, '결과를 모르면 처음 보낸 내용 그대로 다시 보낸다');
  for (const file of ['MessagingWorkspace.tsx', 'list/SentDetail.tsx', 'list/SentHistory.tsx', 'shared/use-campaign-work.ts', 'templates/TemplateSteps.tsx']) assert.doesNotMatch(readWeb(`${EVENT}/messages/${file}`).replace(/const CREATE_COMMANDS = .*/, ''), /"message\.create/, file);
});
