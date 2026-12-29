'use strict';

// 양식 설정·신청 받기와 참가자가 하나씩 답하는 신청 화면의 순수 모델.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const form = loadWebModule(`${EVENT}/form/form-model.ts`);
const apply = loadWebModule('app/event/[slug]/register/apply-model.ts');
const { consentTemplate, LEGACY_DEFAULT_CONSENT_TEXT } = loadWebModule('lib/consent-template.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));

const FIELDS = [
  { id: 'name', label: '이름', type: 'text', required: true }, { id: 'phone', label: '연락처', type: 'text', required: true },
  { id: 'meal', label: '식사', type: 'select', required: false, options: ['한식', '양식'], showAtDesk: true },
];
const intake = (event = {}, workspace = {}) => form.intakeOf(
  { id: 'e1', name: '행사', slug: 'conf', stage: 'READY', date: '2026-12-29', start: '09:00', end: '18:00', capacity: 2, ...event },
  { fields: FIELDS, publishedFields: FIELDS, formVersion: 4, publishedVersion: 4, consentVersion: 2, consentText: '동의 안내', registrationOpen: true, participantContact: '02-1234-5678', ...workspace },
);

test('신청을 받는 중인지, 고친 항목이 신청 화면에 아직 없는지 읽는다', () => {
  const now = intake();
  assert.deepEqual([now.taking, now.open, now.behind], [true, true, false]);
  assert.equal(intake({ stage: 'ENDED' }).taking, false, '끝난 행사는 열어 둔 채여도 받지 않는다');
  assert.equal(intake({ stage: 'ENDED' }).open, true);
  assert.equal(intake({}, { fields: [...FIELDS, { id: 'field-1', label: '직함', type: 'text' }], formVersion: 5 }).behind, true);
  assert.equal(intake({ stage: 'DRAFT' }, { registrationOpen: false, publishedFields: null }).behind, false, '받지 않을 때는 밀린 것이 없다');
});

test('질문을 저장·이동·삭제할 때 본 양식 번호와 순서를 함께 보내고, 이미 받은 답은 지킨다', () => {
  const now = intake();
  assert.deepEqual(plain(form.questionCall(now, { ...now.questions[2], label: ' 식사 ', options: [' 한식 ', '', '양식'] })).payload,
    { id: 'meal', label: '식사', type: 'select', required: false, options: ['한식', '양식'], showAtDesk: true, expectedFormVersion: 4, protectExistingAnswers: true });
  assert.equal(form.questionCall(now, { ...now.questions[0], required: false }).payload.required, true, '이름과 연락처는 늘 받는다');
  assert.deepEqual(plain(form.moveCalls(now, 'meal', -1))[0].payload, { id: 'meal', delta: -1, expectedOrder: ['name', 'meal', 'phone'], expectedFormVersion: 4 });
  assert.deepEqual(plain(form.moveCalls(now, 'meal', 1)), [], '맨 끝에서 더 내려가지 않는다');
  assert.deepEqual(plain(form.moveCalls(now, 'gone', 1)), []);
  assert.deepEqual(plain(form.removeCalls(now, 'meal'))[0].payload, { id: 'meal', expectedOrder: ['name', 'phone'], expectedFormVersion: 4 });
  assert.deepEqual(plain(form.removeCalls(now, 'gone')), []);
});

test('보기는 두 개부터, 같은 말은 한 번만', () => {
  assert.match(form.optionsProblem(['한식', ' ']), /두 개 이상/);
  assert.match(form.optionsProblem(['한식', ' 한식']), /같은 보기/);
  assert.equal(form.optionsProblem(['한식', '양식']), '');
  assert.equal(form.questionNote(intake().questions[2]), '하나 고르기 · 보기 2개 · 입장 화면에 보임');
  assert.equal(form.questionNote(intake().questions[0]), '짧은 답변 · 늘 받는 항목');
});

test('신청 열기: 바뀐 답만 저장하고, 기획이면 준비로 넘긴 뒤, 본 양식과 동의 안내 그대로 연다', () => {
  const draft = intake({ stage: 'DRAFT' }, { registrationOpen: false });
  const rule = form.ruleOf(draft);
  assert.deepEqual(form.openCalls(draft, rule).map((call) => call.command), ['event.stage', 'form.publish']);
  const calls = plain(form.openCalls(draft, { ...rule, capacity: 50, contact: ' 운영  사무국 ', consent: '새 동의 안내' }));
  assert.deepEqual(calls.map((call) => call.command), ['event.basics.save', 'contact.save', 'event.stage', 'form.publish']);
  assert.equal(calls[0].payload.capacity, 50);
  assert.equal(calls[0].payload.expectedBasics.capacity, 2);
  assert.equal(calls[1].payload.participantContact, '운영 사무국');
  assert.deepEqual(calls[3].payload, { consentText: '새 동의 안내', expectedFormVersion: 4, expectedConsentVersion: 2, expectedConsentText: '동의 안내' });
  assert.deepEqual(plain(form.openCalls(intake(), form.ruleOf(intake()))), [], '이미 같은 답으로 받고 있으면 아무것도 보내지 않는다');
  assert.equal('consentText' in form.publishCall(draft, '  ').payload, false, '빈 동의 안내로 덮어쓰지 않는다');
});

test('창을 열어 둔 사이 다른 곳에서 바뀐 받는 방식을 되돌리지 않는다: 바뀐 값에 내가 고친 답만 얹어 다시 확인받는다', () => {
  const before = form.ruleOf(intake());
  const mine = { ...before, capacity: 80 };
  assert.equal(form.movedRule(before, mine, before), null, '그대로면 바로 연다');
  assert.deepEqual(plain(form.movedRule(before, mine, { ...before, verificationRequired: true })), { ...plain(before), capacity: 80, verificationRequired: true });
  assert.equal(form.movedRule(before, mine, { ...before, capacity: 60 }), null, '내가 고친 답은 지킨다');
  assert.equal(form.movedRule(before, before, { ...before, consent: '새 글' }).consent, '새 글');
});

test('정원: 비우면 묻지 않고, 이미 신청한 사람보다 적거나 너무 큰 수는 막는다', () => {
  assert.equal(form.countProblem('', 5), '');
  assert.equal(form.countProblem('5', 5), '');
  assert.match(form.countProblem('4', 5), /이미 5명이 신청했습니다/);
  assert.match(form.countProblem('99999999', 0), /너무 큰 수/);
  assert.equal(form.capacityWords(0), '제한 없음');
  assert.equal(form.capacityWords(1200), '1,200명까지');
});

test('정원이 차면 대기로 받는지, 더 받지 않는지 말한다', () => {
  const people = (status) => [{ id: 'a', status }, { id: 'b', status: 'APPROVED' }, { id: 'c', status: 'CANCELLED' }, { id: 'd', status: 'APPROVED', cancelled: true }];
  const full = intake({}, { participants: people('PENDING') });
  assert.deepEqual(plain(full.people), { active: 2, pending: 1, waitlist: 0 });
  assert.equal(form.takingWords(full), '정원이 차서 더 받지 않습니다 · 신청 2명 / 정원 2명');
  assert.equal(form.takingWords(intake({}, { approvalRequired: true, participants: people('PENDING') })), '정원이 차서 대기로 받고 있습니다 · 신청 2명 / 정원 2명');
  assert.equal(form.takingWords(intake({ capacity: 0 }, { participants: people('PENDING') })), '신청을 받고 있습니다 · 신청 2명');
  assert.match(form.closedForGood('ENDED'), /끝난 행사/);
  assert.equal(form.closedForGood('READY'), '');
});

test('문의처가 없거나 동의 안내가 옛 한 줄 문구면 알리고, 기본 문구는 법률 검토 전 초안이라고 알 수 있다', () => {
  assert.deepEqual(plain(form.intakeWarnings(intake())), []);
  assert.match(form.intakeWarnings(intake({}, { participantContact: '' })).join(), /문의처가 없습니다/);
  assert.deepEqual(plain(form.intakeWarnings(intake({}, { participantContact: '' }), { contact: '02-1', consent: '동의' })), [], '지금 적은 답으로 다시 본다');
  assert.match(form.intakeWarnings(intake({}, { consentText: LEGACY_DEFAULT_CONSENT_TEXT })).join(), /한 줄짜리 옛 문구/);
  assert.equal(form.isDraftConsent(consentTemplate('행사', '02-1234-5678')), true);
  assert.equal(form.isDraftConsent('보유 기간은 행사가 끝날 때까지입니다.'), false);
  assert.equal(form.consentWords(intake(), consentTemplate('행사', '02-1234-5678')), '기본 문구');
  assert.equal(form.consentWords(intake(), ' '), '없음');
});

test('신청 링크는 참가자에게 알리는 주소로 만든다', () => {
  assert.equal(form.registerUrl('https://events.example.com/app', 'conf 1'), 'https://events.example.com/app/event/conf%201/register');
  assert.equal(form.registerUrl('https://events.example.com', ''), '');
});

/* 참가자의 신청 화면 */
const field = (over) => ({ id: 'x', label: '질문', type: 'text', required: false, options: [], ...over });

test('한 화면에 하나씩: 연락처 바로 다음에 인증번호, 맨 끝에 신청하기', () => {
  const fields = [field({ id: 'name' }), field({ id: 'phone' }), field({ id: 'company' })];
  assert.deepEqual(plain(apply.asksOf(fields, true)).map((ask) => ask.id), ['field:name', 'field:phone', 'code', 'field:company', 'send']);
  assert.deepEqual(plain(apply.asksOf(fields, false)).map((ask) => ask.id), ['field:name', 'field:phone', 'field:company', 'send']);
});

test('답을 확인하는 말: 필수, 전화번호, 이메일, 보기', () => {
  assert.match(apply.answerProblem(field({ required: true }), ' '), /적어야/);
  assert.equal(apply.answerProblem(field({}), ''), '', '선택 질문은 비워도 된다');
  assert.match(apply.answerProblem(field({ id: 'phone', required: true }), '010-12'), /전화번호/);
  assert.equal(apply.answerProblem(field({ id: 'phone', required: true }), '010-0100-0001'), '');
  assert.match(apply.answerProblem(field({ type: 'email' }), 'a@b'), /이메일/);
  assert.equal(apply.answerProblem(field({ type: 'select', options: ['한식'] }), '한식'), '');
  assert.match(apply.answerProblem(field({ type: 'select', options: ['한식'] }), '양식'), /골라/, '그사이 없어진 보기는 다시 고르게 한다');
  assert.match(apply.answerProblem(field({ type: 'checkbox', required: true }), false), /「네」/);
  assert.equal(apply.answerProblem(field({ type: 'checkbox' }), false), '');
});

test('아직 답하지 않은 첫 질문으로 간다: 인증이 풀리면 연락처로, 다 됐으면 신청하기로', () => {
  const asks = apply.asksOf([field({ id: 'name', required: true }), field({ id: 'phone', required: true }), field({ id: 'memo' })], true);
  const answers = { name: '강수아', phone: '01001000001' };
  assert.equal(apply.firstOpenAsk(asks, {}, false), 'field:name');
  assert.equal(apply.firstOpenAsk(asks, answers, false), 'field:phone');
  assert.equal(apply.firstOpenAsk(asks, answers, true), 'send');
  assert.equal(apply.firstOpenAsk(asks, answers, true, new Set(['memo'])), 'field:memo', '다시 보여 줄 항목은 선택 질문이라도 멈춘다');
});

test('양식이 바뀌면 맞는 답만 옮기고, 새로 생긴 항목과 답을 쓸 수 없게 된 항목은 다시 보여 준다', () => {
  const before = [field({ id: 'name', required: true }), field({ id: 'meal', type: 'select', options: ['한식', '양식'] }), field({ id: 'bus', type: 'select', options: ['탄다'] }), field({ id: 'memo' }), field({ id: 'extra' })];
  const after = [field({ id: 'name', required: true }), field({ id: 'meal', type: 'select', options: ['양식', '채식'] }), field({ id: 'bus', type: 'select', options: ['안 탄다'] }), field({ id: 'memo', type: 'email' }), field({ id: 'room' })];
  const { answers, again } = apply.carryAnswers(before, after, { name: '강수아', meal: '한식', memo: '메모', extra: '지운 항목의 답' });
  assert.deepEqual(plain(answers), { name: '강수아' }, '지운 항목의 답과 쓸 수 없는 답은 남지 않는다');
  assert.deepEqual([...again], ['meal', 'memo', 'room'], '답하지 않고 넘어간 항목(bus)은 보기가 바뀌어도 다시 묻지 않는다');
  assert.equal(apply.firstOpenAsk(apply.asksOf(after, false), answers, false, again), 'field:meal', '안 해도 되는 항목이라도 지워진 답은 말없이 넘기지 않는다');
  const same = apply.carryAnswers(before, before, { name: '강수아', meal: '한식', bus: '' });
  assert.deepEqual([plain(same.answers), same.again.size], [{ name: '강수아', meal: '한식', bus: '' }, 0]);
});

test('묻는 말은 이미 문장이면 그대로, 이름이면 문장으로 만든다', () => {
  assert.equal(apply.askWords(field({ label: '이름' })), '이름을 적어 주세요');
  assert.equal(apply.askWords(field({ label: '식사', type: 'select' })), '식사를 골라 주세요');
  assert.equal(apply.askWords(field({ label: '주차하시나요?' })), '주차하시나요?');
  assert.equal(apply.askWords(field({ label: '주의 사항 확인', type: 'checkbox' })), '주의 사항 확인');
  assert.equal(apply.applyAsWords({ name: ' 강수아 ', phone: '01001000001' }), '강수아 · 010-0100-0001로 신청합니다.');
  assert.equal(apply.applyAsWords({ name: '강수아' }), '');
});

test('신청하면 어떻게 되는지 미리 말한다', () => {
  const say = (waitlist, approvalRequired, paymentPending) => apply.outcomeWords({ waitlist, approvalRequired, paymentPending });
  assert.match(say(true, true, false), /대기 명단으로 접수/);
  assert.match(say(false, true, false), /운영자가 승인하면/);
  assert.match(say(false, true, true), /승인과 참가비 확인이 모두/);
  assert.match(say(false, false, true), /참가비 확인이 끝나면/);
  assert.match(say(false, false, false), /바로 발급/);
});
