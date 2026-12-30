'use strict';

// 템플릿 설정의 규칙을 실제 모듈로 돌려 본다: 줄에 보일 말, 창에서 할 일 하나, 저장할 명령, 삭제하기 전의 말, 자동 안내, 응답 확인.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { React, mountWeb } = require('./helpers/mount-web.cjs');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');

const model = loadWebModule(`${EVENT}/messages/templates/template-model.ts`);
const auto = loadWebModule(`${EVENT}/messages/templates/auto-model.ts`);
const plain = (value) => JSON.parse(JSON.stringify(value));

const review = (status, more = {}) => ({ status, reason: '', requestedAt: '2026-12-20T01:00:00.000Z', decidedAt: '', ...more });
const kakao = (id, more = {}) => ({ id, name: id, channel: 'ALIMTALK', body: '{{이름}}님 안내입니다', category: '004001', version: 3, ...more });
const facts = (templates, event = {}) => model.templateFactsOf({ stage: 'live', name: '데브콘', date: '2026-12-29', ...event }, { templates });
const own = (templates) => facts(templates).templates.filter((template) => !template.id.startsWith('basic-'));

const APPROVED = kakao('approved', { solapiTemplateId: 'KA-1', review: review('APPROVED', { decidedAt: '2026-12-21T01:00:00.000Z' }) });
const CHANGE = kakao('change', { name: '고친 것', replaces: 'approved', review: review('INSPECTING') });
const REFUSED = kakao('refused', { review: review('REJECTED', { reason: '광고 문구가 있습니다.' }) });
const NEW = kakao('new');
const OUTSIDE = kakao('outside', { solapiTemplateId: 'KA-9' });
const SMS = { id: 'sms', name: '주차 안내', channel: 'SMS', body: '\n첫 줄 {{티켓링크}}\n둘째 줄', description: '공사 때만', version: 1 };
const OFF = { id: 'off', name: '작년 안내', channel: 'SMS', body: '지난 안내', archived: true, version: 4 };

test('만든 차례대로 놓고, 켜고 꺼도 자리가 바뀌지 않는다. 고친 문구는 바뀔 문구 바로 앞이고 삭제한 것은 없다', () => {
  const templates = own([OFF, APPROVED, SMS, CHANGE, { id: 'gone', name: '지운 것', channel: 'SMS', body: 'x', deleted: true, archived: true }]);
  const ids = (list, find) => plain(model.templateRows(list, find).map((row) => row.template.id));
  assert.deepEqual(ids(templates), ['off', 'change', 'approved', 'sms']);
  assert.deepEqual(ids(own([{ ...OFF, archived: false }, { ...APPROVED, archived: true }, SMS, CHANGE])), ['off', 'change', 'approved', 'sms']);
  assert.deepEqual(ids(own([{ ...CHANGE, replaces: 'gone' }, SMS])), ['change', 'sms'], '원래 문구가 없어져도 고친 문구는 남는다');
  assert.deepEqual(ids(templates, ' 공사 '), ['sms'], '메모로도 찾는다');
  assert.deepEqual(ids(templates, '티켓 링크'), ['sms'], '화면에 보이는 말로 찾는다');
});

test('줄은 켜고 끄는 상태와 메모를 보이고, 아직 보낼 수 없는 알림톡만 까닭을 보인다', () => {
  const row = (template) => { const found = model.templateRows(own([APPROVED, template])).find((item) => item.template.id === template.id); return [found.on, found.state?.label ?? '', found.hint]; };
  assert.deepEqual(row(SMS), [true, '', '공사 때만']);
  assert.deepEqual(row(OFF), [false, '', '지난 안내'], '메모가 없으면 첫 줄');
  assert.deepEqual([row(APPROVED).slice(0, 2), row(OUTSIDE).slice(0, 2)], [[true, ''], [true, '']]);
  assert.deepEqual(row(CHANGE), [true, '승인 받는 중', '〈approved〉의 고친 문구']);
  assert.deepEqual([row(REFUSED)[1], row(NEW)[1], row({ ...NEW, archived: true })[1]], ['승인 거절됨', '승인 요청 전', '']);
});

test('창에서 지금 할 일은 하나다: 보내기, 승인 확인, 승인 요청', () => {
  const now = (template) => { const templates = own([APPROVED, template]); return model.templateNow(templates.find((item) => item.id === template.id), templates); };
  assert.deepEqual([APPROVED, OUTSIDE, SMS, CHANGE, REFUSED, NEW, OFF].map((template) => now(template).main), ['send', 'send', 'send', 'check', 'edit', 'ask', null], '거절당한 문구는 고치기가 먼저다');
  assert.match(now(CHANGE).sub, /에 요청해 카카오가 확인하는 중입니다\. 승인되면 〈approved〉 문구가 이 문구로 바뀝니다\.$/);
  assert.deepEqual([now(REFUSED).sub, now(REFUSED).reason], ['카카오가 승인하지 않았습니다. 고친 뒤 다시 요청해 주세요.', '광고 문구가 있습니다.']);
  assert.match(now(NEW).sub, /승인을 요청해 주세요\. 승인되면 보낼 수 있습니다/);
  const moved = { ...APPROVED, id: 'moved', solapiTemplateId: null, review: { status: 'CHANNEL_CHANGED', reason: null } };
  assert.deepEqual([now(moved).main, now(moved).sub], ['ask', '카카오 채널이 바뀌어 승인을 다시 받아야 합니다. 승인되면 보낼 수 있습니다.'], '다른 채널에서 받은 승인은 다시 받는다');
  assert.match(now(OFF).sub, /켜면 고치거나 보낼 수 있습니다/);
});

test('바뀐 것이 없으면 저장하지 않고, 승인된 문구를 바꾸면 고친 문구를 따로 저장한다', () => {
  const [approved, sms, outside] = own([APPROVED, SMS, OUTSIDE]);
  const words = model.wordsOf(approved);
  assert.deepEqual(plain(model.saveCalls(approved, words)), []);
  const [renamed] = model.saveCalls(approved, { ...words, name: ' 새 이름 ' });
  assert.deepEqual([renamed.payload.id, renamed.payload.expectedVersion, renamed.payload.name, renamed.payload.solapiTemplateId], ['approved', 3, '새 이름', 'KA-1'], '이름은 카카오가 읽지 않는다');
  for (const patch of [{ body: '바꾼 문구' }, { category: '004002' }, { buttons: [{ name: '내 티켓', target: 'TICKET' }] }]) {
    const [call] = model.saveCalls(approved, { ...words, ...patch });
    assert.equal(call.command, 'template.save');
    assert.deepEqual([call.payload.replaces, call.payload.id, call.payload.expectedVersion, call.payload.solapiTemplateId], ['approved', undefined, undefined, '']);
  }
  const [text] = model.saveCalls(sms, { ...model.wordsOf(sms), body: '바꾼 문구' });
  assert.deepEqual([text.payload.id, 'category' in text.payload, 'buttons' in text.payload], ['sms', false, false]);
  const [other] = model.saveCalls(outside, { ...model.wordsOf(outside), body: '그쪽에서 바꾼 문구', buttons: [{ name: 'x', target: 'HOME' }] });
  assert.deepEqual([other.payload.id, other.payload.solapiTemplateId, plain(other.payload.buttons)], ['outside', 'KA-9', []], '밖에서 승인받은 문구의 버튼은 그쪽에 있다');
  const [made] = model.saveCalls(null, { ...model.newWords('ALIMTALK'), name: '새 것', body: '문구' });
  assert.deepEqual([made.payload.id, made.payload.replaces, made.payload.category], [undefined, undefined, '004001']);
});

test('켜기·끄기, 승인 요청, 삭제는 본 판을 함께 보낸다', () => {
  const [approved] = own([APPROVED]);
  assert.deepEqual(plain(model.switchCall(approved, false)), { command: 'template.archive', payload: { id: 'approved', archived: true, expectedVersion: 3 } });
  assert.deepEqual(plain(model.askCall(approved)), { command: 'template.review-request', payload: { id: 'approved', expectedVersion: 3 } });
  assert.deepEqual(plain(model.removeCall(approved)), { command: 'template.delete', payload: { id: 'approved', expectedVersion: 3 } });
});

test('목록의 줄마다 「삭제」가 있다: 먼저 묻고, 바꿀 수 없는 곳에는 없다', async () => {
  const page = (event = {}, account = { role: 'AGENCY', userId: 'u1', memberships: [] }) => mountWeb(`${EVENT}/messages/templates/TemplatesHome.tsx`, { eventId: 'e1' }, {
    '../../live-board/use-board-data': { useBoardData: () => ({ state: { kind: 'ready', model: account, event: { stage: 'LIVE', name: '데브콘', date: '2027-01-01', ...event }, workspace: { participants: [], messages: [], templates: [SMS, OFF, NEW] }, boot: {} }, reload() {}, stale: false }) },
    'next/navigation': { useRouter: () => ({ push() {} }), usePathname: () => '/console/events/e1/messages/templates' },
    '../../../../console-ui/ConsolePage': { __esModule: true, default: ({ headerActions, children }) => React.createElement('main', null, headerActions, children) },
  });
  const names = (app) => [...app.box.querySelectorAll('li[data-template-id]')].map((row) => [row.querySelector('b').textContent, [...row.querySelectorAll('button')].some((button) => button.textContent === '삭제')]);
  const app = await page(), asks = () => app.box.querySelector('[data-step-dialog] h2')?.textContent;
  try {
    const rows = names(app);
    for (const name of ['주차 안내', '작년 안내', 'new', '전날 안내']) assert.deepEqual(rows.find(([title]) => title === name), [name, true], '켠 것도 끈 것도, 승인을 기다리는 알림톡도, 기본 안내도 지울 수 있다');
    assert.ok(rows.every(([, removable]) => removable));
    await app.press('주차 안내 삭제');
    assert.equal(asks(), '〈주차 안내〉 템플릿을 삭제할까요?', '누른다고 바로 지워지지 않는다');
    assert.equal(app.button('이전 질문'), undefined, '목록에서 왔으니 돌아갈 창이 없다');
    await app.press('그대로 두기');
    assert.equal(asks(), undefined);
    await app.press(app.box.querySelector('li[data-template-id="sms"] button'));
    await app.press('템플릿 삭제');
    await app.press('이전 질문');
    assert.equal(asks(), '주차 안내', '문구를 보던 창에서 왔으면 그 창으로 돌아간다');
  } finally { await app.close(); }
  for (const [event, account] of [[{ stage: 'ARCHIVED' }], [{}, { role: 'MANAGER', userId: 'u2', memberships: [{ accountId: 'u2', eventId: 'e1', write: [] }] }]]) {
    const shut = await page(event, account);
    try { assert.ok(names(shut).length > 0 && names(shut).every(([, removable]) => !removable), JSON.stringify(event)); } finally { await shut.close(); }
  }
});

test('삭제하기 전에 남는 것을 말한다', () => {
  const templates = own([APPROVED, CHANGE, SMS]);
  const notes = (id) => model.removeNotes(templates, templates.find((template) => template.id === id));
  assert.deepEqual(plain(notes('sms')), []);
  assert.deepEqual(plain(notes('approved')), ['승인을 기다리는 고친 문구는 따로 남습니다.', '이 행사의 목록에서만 사라집니다. 카카오 승인은 그대로라 다른 행사에서는 계속 쓸 수 있습니다.']);
  assert.deepEqual(plain(notes('change')), ['고친 문구만 삭제합니다. 지금 쓰는 〈approved〉 문구는 그대로 남습니다.', '카카오에 보낸 승인 요청은 취소되지 않습니다.']);
});

test('카카오의 답은 한 줄로 말하고, 기다리던 문구의 결과만 알린다', () => {
  const [approved, change, refused] = own([APPROVED, CHANGE, REFUSED]);
  assert.equal(model.reviewAnswer(change, true).text, '카카오에 승인을 요청했습니다. 결과가 나오면 저절로 표시됩니다.');
  assert.deepEqual([model.reviewAnswer(approved, false).ok, model.reviewAnswer(refused, false).ok, model.reviewAnswer(null, true).ok], [true, false, false]);
  assert.match(model.reviewAnswer(refused, false).text, /광고 문구가 있습니다\.$/);
  const first = model.settledReviews([], [approved, change, refused]);
  assert.deepEqual(plain(first), { waiting: ['change'], good: '', bad: '' }, '처음 열 때는 알릴 것이 없다');
  const done = own([{ ...CHANGE, solapiTemplateId: 'KA-2', review: review('APPROVED') }]);
  assert.match(model.settledReviews(first.waiting, done).good, /〈고친 것〉 문구가 승인됐습니다/);
  assert.match(model.settledReviews(['refused'], [refused]).bad, /^〈refused〉/);
});

test('보낼 수 없는 문구는 저장하기 전에 말한다', () => {
  assert.equal(model.bodyProblem('SMS', '{{이름}}님 {{행사명}} {{티켓링크}}'), '');
  assert.match(model.bodyProblem('SMS', '{{준비물}}'), /문자에 넣을 수 없습니다/);
  assert.equal(model.bodyProblem('ALIMTALK', '{{준비물}}'), '');
  assert.match(model.bodyProblem('ALIMTALK', '{{준비 물}}'), /띄어쓰기 없이/);
  assert.match(model.bodyProblem('ALIMTALK', Array.from({ length: 11 }, (_, i) => `{{칸${i}}}`).join('')), /10개까지/);
  // 카카오에는 {{이름}}이 #{이름}으로 간다: 한 자 짧다.
  assert.equal(model.bodyProblem('ALIMTALK', `{{이름}}${'가'.repeat(995)}`), '');
  assert.match(model.bodyProblem('ALIMTALK', `{{이름}}${'가'.repeat(996)}`), /1,000자까지.*1,001자/);
  assert.equal(model.slotName(' 준비 물!'), '준비물');
  assert.equal(model.addressProblem('https://example.com/a'), '');
  for (const bad of ['http://example.com', 'https://localhost', 'https://a.b/{{x}}', 'example.com', 'https://id:pw@example.com']) assert.notEqual(model.addressProblem(bad), '', bad);
});

test('자동 안내: 언제 보내는지, 바뀐 것만 저장, 켜기 전에 하는 말', () => {
  const people = [{ id: 'a', name: '가', status: 'APPROVED' }, { id: 'b', name: '나', status: 'PENDING' }];
  const messages = [{ status: 'SCHEDULED', title: '전날 안내' }, { status: 'SCHEDULED', title: '전날 안내', autoNotice: { kind: 'reminder' } }, { status: 'SENT', title: '전날 안내' }];
  const read = auto.autoFactsOf({ name: '데브콘', date: '2027-01-01' }, { participants: people, messages, autoNotify: { rules: { reminder: { enabled: true, body: '내일 만나요', days: 1, time: '18:00', issue: '' } } } });
  assert.deepEqual([read.people, read.booked, read.rules.confirmed.enabled, read.rules.reminder.body], [1, 1, false, '내일 만나요']);
  assert.equal(auto.whenText('reminder', read.rules.reminder, '2027-01-01'), '행사 하루 전 오후 6:00 (12월\u00a031일)', '해가 바뀌어도 달력 날짜다');
  assert.equal(auto.whenText('confirmed', read.rules.confirmed, '2027-01-01'), '참가가 확정되면 바로');
  assert.deepEqual(plain(auto.autoCalls('reminder', read.rules.reminder, { days: 1 })), []);
  assert.deepEqual(plain(auto.autoCalls('reminder', read.rules.reminder, { days: 3 })), [{ command: 'autoNotify.save', payload: { rule: 'reminder', enabled: true, body: '내일 만나요', days: 3, time: '18:00' } }]);
  assert.equal('days' in auto.autoCalls('confirmed', read.rules.confirmed, { enabled: true })[0].payload, false, '참가 확정 안내에는 날이 없다');
  const moment = Date.parse('2026-12-31T18:00:00+09:00'), before = moment - 1000;
  const words = auto.turnOnWords('reminder', { ...read, rules: { ...read.rules, reminder: { ...read.rules.reminder, enabled: false, issue: 'SMS_CHARSET_UNSUPPORTED' } } }, true, before);
  assert.match(words.sub, /참가 확정자 모두에게 문자를 보냅니다\. 지금은 1명입니다/);
  assert.equal(words.notes.length, 3);
  assert.match(auto.turnOnWords('confirmed', read, false).notes.join(), /켜 두어도 나가지 않습니다/);
  // 서버는 지난 때로 거슬러 보내지 않는다: 보낸다고 말하지 않고, 켜 둔 채 때를 놓친 것은 줄에 남긴다.
  assert.match(auto.turnOnWords('reminder', read, true, moment + 60000).sub, /이미 지나서 켜 두어도 나가지 않습니다: 행사 하루 전 오후 6:00 \(12월\u00a031일\)/);
  assert.match(auto.turnOnWords('confirmed', read, true, moment + 60000).sub, /확정되는 사람에게 바로/);
  const late = moment + 31 * 60000;
  assert.equal(auto.missedWord('reminder', read, moment + 60000), '', '서버가 아직 만들고 있을 수 있다');
  assert.equal(auto.missedWord('reminder', read, late), '정한 때가 지나 보내지 않았습니다.');
  assert.equal(auto.missedWord('reminder', { ...read, sent: [moment] }, late), '', '이미 나갔다');
  assert.equal(auto.missedWord('reminder', { ...read, event: { ...read.event, date: '' } }, late), '');
  assert.equal(auto.missedWord('confirmed', read, late), '');
});

test('서버가 저절로 끈 자동 안내는 까닭과 함께 남아 보이고, 켠 적이 없으면 자리를 차지하지 않는다', async () => {
  const page = (rules) => mountWeb(`${EVENT}/messages/templates/TemplatesHome.tsx`, { eventId: 'e1' }, {
    '../../live-board/use-board-data': { useBoardData: () => ({ state: { kind: 'ready', model: { role: 'SUPER', userId: 'u1', memberships: [] }, event: { stage: 'LIVE', name: '데브콘', date: '2027-01-01' }, workspace: { participants: [], messages: [], templates: [], autoNotify: { rules } }, boot: {} }, reload() {}, stale: false }) },
    'next/navigation': { useRouter: () => ({ push() {} }), usePathname: () => '/console/events/e1/messages/templates' },
    '../../../../console-ui/ConsolePage': { __esModule: true, default: ({ headerActions, children }) => React.createElement('main', null, headerActions, children) },
  });
  const rule = { enabled: false, body: '내일 만나요', days: 1, time: '18:00' };
  // 서버가 끌 때 적어 두는 모양(server/auto-notify.js).
  for (const [rules, shown] of [[{ reminder: { ...rule, issue: { reason: 'SMS_CHARSET_UNSUPPORTED', at: '2026-12-30T01:00:00.000Z' } } }, true], [{ reminder: { ...rule, enabled: true } }, true], [{ reminder: rule }, false], [{}, false]]) {
    const app = await page(rules);
    try {
      const line = app.box.querySelector('[data-auto-notify="reminder"]');
      assert.equal(Boolean(line), shown, JSON.stringify(rules));
      if (rules.reminder?.issue) assert.match(line.textContent, /문자로 보낼 수 없는 글자가 있어 저절로 꺼졌습니다/);
    } finally { await app.close(); }
  }
});

test('템플릿과 자동 안내의 미리보기도 날짜를 요일까지 한글로 보인다', () => {
  assert.equal(model.sampleValues({ body: '행사일: {{행사일}}' }, { name: '데브콘', date: '2027-01-07' }).행사일, '2027년 1월 7일(목)');
});

test('켜기·끄기·삭제·승인 요청의 응답은 이 요청의 것일 때만 끝난 일이다', () => {
  const { confirmsTemplateCommand: confirms } = loadWebModule('lib/operator-context.ts');
  const answer = (template) => ({ template: { id: 't', version: 4, ...template } });
  assert.equal(confirms('template.archive', { id: 't', archived: true, expectedVersion: 3 }, answer({ archived: true })), true);
  assert.equal(confirms('template.archive', { id: 't', archived: true, expectedVersion: 3 }, answer({ archived: false })), false);
  assert.equal(confirms('template.archive', { id: 't', archived: true, expectedVersion: 2 }, answer({ archived: true })), false);
  assert.equal(confirms('template.delete', { id: 't', expectedVersion: 3 }, answer({ deleted: true })), true);
  assert.equal(confirms('template.delete', { id: 't', expectedVersion: 3 }, answer({})), false);
  assert.equal(confirms('template.delete', { id: 'other', expectedVersion: 3 }, answer({ deleted: true })), false);
  assert.equal(confirms('template.review-request', { id: 't', expectedVersion: 3 }, answer({ review: { status: 'INSPECTING' } })), true);
  assert.equal(confirms('template.review-check', { id: 't' }, answer({})), false);
  assert.equal(confirms('template.review-check', { id: 't' }, null), false);
});
