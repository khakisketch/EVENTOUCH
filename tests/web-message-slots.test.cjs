'use strict';

// 문구 속 자리({{이름}})를 화면에서 읽고 적는 규칙. 적는 칸에는 [이름]으로 보이고 저장하는 글은 늘 {{이름}}이다: 고치지 않은 글은 한 글자도 바뀌지 않아야 한다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const { BASIC_TEMPLATES } = require('../apps/web/lib/basic-templates.cjs');
const { messageBytes, messageSubject } = require('../server/messaging-solapi');

const words = loadWebModule(`${EVENT}/messages/shared/slot-words.ts`);
const { ALIMTALK_STARTERS } = loadWebModule(`${EVENT}/messages/shared/message-model.ts`);
/** 칸을 열 때 정한 것으로 보이고, 친 글을 저장하는 글로 바꾼다. */
const field = (body) => { const hugged = words.huggedSlots(body); return { shown: words.shownBody(body, hugged), type: (typed, names) => words.writtenBody(typed, body, names, hugged), put: (name, at) => words.putSlot(body, name, at, hugged) }; };

const REAL = [...BASIC_TEMPLATES, ...ALIMTALK_STARTERS].map((item) => item.body);
const ODD = ['', '[안내] {{이름}}님', '[{{행사명}}] 안내, {{행사명}}에서', '[{{행사명}}][{{행사명}}]', '[장소] {{장소}}', '[티켓 링크] {{티켓링크}}', '{{준비물}} 준비', '{{아주아주긴이름으로만든자리가하나있어요정말}}', '[[이름]] {{이름}}', '{{}} 빈 자리', '줄\n바꿈 [\n이름]'];

test('열기만 하고 고치지 않은 글은 저장해도 그대로다', () => {
  for (const body of [...REAL, ...ODD]) { const at = field(body); assert.equal(at.type(at.shown), body, JSON.stringify(body)); }
});

test('적는 칸에는 자리가 괄호 하나로 보인다', () => {
  assert.equal(field(BASIC_TEMPLATES.find((item) => item.id === 'basic-change').body).shown.split('\n')[0], '[행사명] 변경 안내');
  assert.equal(field('{{이름}}님 {{티켓링크}}').shown, '[이름]님 [티켓 링크]');
  assert.equal(field('[{{행사명}}] 안내, {{행사명}}에서').shown, '[[행사명]] 안내, [행사명]에서', '괄호가 있는 것과 없는 것이 섞이면 가른다');
  assert.equal(field('[장소] {{장소}}').shown, '[장소] {{장소}}', '같은 말이 글로도 적혀 있으면 저장하는 모양 그대로 보인다');
});

test('손으로 적은 [이름]도 자리가 되고, 모르는 말은 글자 그대로 남는다', () => {
  const at = field('안내입니다.');
  assert.equal(at.type('[이름]님, [티켓 링크] [주차장]'), '{{이름}}님, {{티켓링크}} [주차장]');
  assert.equal(at.type('[준비물]', [...words.WRITTEN_SLOTS, '준비물']), '{{준비물}}');
  const change = field('[{{행사명}}] 변경 안내');
  assert.equal(change.type('[행사명] 시간 변경 안내'), '[{{행사명}}] 시간 변경 안내', '글의 괄호는 되살린다');
  assert.equal(change.type('변경 안내'), '변경 안내', '지운 자리는 되살아나지 않는다');
});

test('버튼으로 넣은 자리는 커서가 있던 곳에 들어가고, 커서는 그 바로 뒤로 간다', () => {
  const at = field('안녕하세요. 내일 뵙겠습니다.');
  const put = at.put('이름', [7, 7]);
  assert.equal(put.body, '안녕하세요. {{이름}}내일 뵙겠습니다.');
  assert.equal(words.shownBody(put.body).slice(0, put.caret), '안녕하세요. [이름]');
  assert.equal(at.put('티켓링크', [0, 6]).body, '{{티켓링크}} 내일 뵙겠습니다.', '고른 글은 바꿔 넣는다');
  assert.equal(field('[장소] 안내').put('장소', [7, 7]).body, '[장소] 안내{{장소}}', '같은 말이 글로 적혀 있어도 자리가 된다');
  const change = field('[{{행사명}}] 변경 안내');
  assert.equal(change.put('이름', [5, 5]).body, '[{{행사명}}]{{이름}} 변경 안내', '넣어도 앞의 괄호는 그대로');
});

test('읽을 때는 아는 값을 채우고, 모르는 자리만 표시한다', () => {
  const body = '[{{행사명}}] {{이름}}님 {{준비물}} {{티켓링크}}';
  assert.equal(words.readable(body), '[행사명] [이름]님 [준비물] [티켓 링크]');
  assert.equal(words.readable(body, { 행사명: '데브콘', 이름: '강수아' }), '[데브콘] 강수아님 [준비물] [티켓 링크]');
  const parts = words.slotParts(body, { 행사명: '데브콘', 이름: '강수아' });
  assert.equal(parts.map((part) => part.text).join(''), '[데브콘] 강수아님 [준비물] 티켓 링크');
  assert.deepEqual(parts.filter((part) => part.slot).map((part) => [part.text, part.link]), [['[준비물]', false], ['티켓 링크', true]]);
  assert.equal(words.firstLine('\n  \n{{이름}}님\n둘째', { 이름: '강수아' }), '강수아님');
});

test('미리보기의 제목은 서버가 자르는 것과 똑같고, 제목 없이 나가는 짧은 문자와 알림톡에는 없다', () => {
  const long = '가'.repeat(46), short = '가'.repeat(45);
  assert.deepEqual([messageBytes(long), messageBytes(short)], [92, 90]);
  for (const title of ['입장 안내', ' 하반기 운영 실무 워크숍 참가자를 위한 입장 장소 변경 및 등록 데스크 안내', 'A'.repeat(41), `A${'가'.repeat(20)}`, '전날 안내 (자동) · 12/30']) {
    assert.equal(words.subjectWords('SMS', title, long), messageSubject(title), title);
    assert.equal(words.subjectWords('MMS', title, short), messageSubject(title), '사진 문자에는 늘 제목이 있다');
    assert.equal(words.subjectWords('SMS', title, short), '');
    assert.equal(words.subjectWords('ALIMTALK', title, long), '');
  }
  assert.equal(words.subjectWords('SMS', '입장 안내', `{{이름}}${'가'.repeat(43)}`, { 이름: '강수아' }), '입장 안내', '받는 사람의 이름을 채운 길이로 센다');
  assert.equal(words.subjectWords('SMS', '입장 안내', `{{이름}}${'가'.repeat(42)}`, { 이름: '강수아' }), '');
  assert.equal(words.subjectWords('SMS', '입장 안내', '{{티켓링크}}'), '입장 안내', '티켓 링크는 그것만으로 길다');
});

test('문자에는 직접 채우는 칸을 넣을 수 없다고 적는 자리에서 말한다', () => {
  assert.equal(words.textSlotProblem('{{이름}} {{행사일}} {{시간}} {{장소}} {{티켓링크}}'), '');
  assert.match(words.textSlotProblem('{{준비물}}'), /〈준비물〉 자리는 문자에 넣을 수 없습니다/);
  assert.match(words.textSlotProblem('{{}}'), /이름이 없는 칸/);
});

test('너무 긴 문자는 적는 자리에서 바로 말한다', () => {
  assert.equal(words.textProblem('가'.repeat(1000)), '');
  for (const size of [1001, 2001]) assert.equal(words.textProblem('가'.repeat(size)), '문자는 한글로 1,000자까지 보낼 수 있습니다. 내용을 줄여 주세요.', `${size}자`);
  // 자리에 무엇이 들어올지 모르므로 바이트는 세지 않지만, 적을 수 있는 길이는 넘지 못한다.
  assert.equal(words.textProblem(`{{이름}}님 ${'가'.repeat(1500)}`), '');
  assert.equal(words.textProblem(`{{이름}}님 ${'가'.repeat(2000)}`), words.TOO_LONG);
  assert.match(words.textProblem('{{준비물}}을 챙겨 주세요'), /준비물/, '넣을 수 없는 자리가 먼저다');
});
