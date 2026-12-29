'use strict';

// 잇달아 두 번 누른 것의 둘째 누름은 방금 열린 창이나 바뀐 질문을 보고 누른 것이 아니다(ConsoleDialog). 창을 도로 닫지도, 처음 보는 버튼을 누르지도 않는다.
// 마우스가 몇 번째 누름인지는 브라우저가 세어 준다(event.detail). 진짜 브라우저의 두 번 누르기는 web:message-recovery:audit이 본다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { React, mountWeb } = require('./helpers/mount-web.cjs');

const open = async () => {
  const pressed = [];
  const windowOf = (shows, more = []) => ({ title: '질문', titleId: 'step-title', presentation: 'steps', shows, onClose: () => pressed.push('닫힘'), children: [React.createElement('button', { key: '다음', type: 'button', onClick: () => pressed.push(shows) }, '다음'), ...more.map((name) => React.createElement('button', { key: name, type: 'button', onClick: () => pressed.push(name) }, name))] });
  const app = await mountWeb('app/console/console-ui/ConsoleDialog.tsx', windowOf('첫 질문'));
  return { ...app, pressed, ask: (shows, more) => app.draw(windowOf(shows, more)) };
};

test('창을 연 누름의 둘째는 창을 닫지도, 창 안의 버튼을 누르지도 않는다', async () => {
  const app = await open();
  try {
    await app.press('.dialog-backdrop', { nth: 2 });
    await app.press('다음', { nth: 2 });
    assert.deepEqual(app.pressed, []);
    await app.press('.dialog-backdrop');
    assert.deepEqual(app.pressed, ['닫힘'], '따로 누른 것은 곧바로 듣는다');
  } finally { await app.close(); }
});

test('질문을 바꾼 누름의 둘째는 새 질문의 버튼을 누르지 않는다. 자판으로 누른 것과 조금 뒤에 누른 것은 듣는다', async () => {
  const app = await open();
  try {
    await app.press('다음');
    await app.ask('둘째 질문');
    await app.press('다음', { nth: 2 });
    assert.deepEqual(app.pressed, ['첫 질문']);
    await app.press('다음', { nth: 0 });
    assert.deepEqual(app.pressed, ['첫 질문', '둘째 질문'], '자판');
    await app.settle(520);
    await app.press('다음', { nth: 2 });
    assert.equal(app.pressed.length, 3, '질문이 보인 지 조금 지났다');
  } finally { await app.close(); }
});

test('버튼이 사라진 자리로 온 다른 버튼은 둘째 누름을 듣지 않는다', async () => {
  for (const second of [{ nth: 2 }, { finger: true }]) {
    const app = await open();
    try {
      await app.ask('첫 질문', ['1명 빼기']); await app.settle(520);
      await app.press('1명 빼기', { finger: second.finger });
      await app.ask('첫 질문');
      await app.press('다음', second);
      assert.deepEqual(app.pressed, ['1명 빼기']);
      await app.settle(520);
      await app.press('다음', second);
      assert.deepEqual(app.pressed, ['1명 빼기', '첫 질문'], '조금 뒤에 누른 것은 듣는다');
    } finally { await app.close(); }
  }
});

test('빠르게 눌러도 두 번 누르기가 아닌 것은 모두 듣는다: 같은 버튼을 거듭 누르기, 다른 자리의 줄을 이어서 고르기', async () => {
  const app = await open();
  try {
    await app.ask('첫 질문', ['하나 더', '강수아', '이도윤']); await app.settle(520);
    for (const nth of [1, 2, 3]) await app.press('하나 더', { nth });
    for (const finger of [true, true]) await app.press('하나 더', { finger });
    assert.equal(app.pressed.length, 5);
    await app.settle(380);
    await app.press('강수아', { finger: true, at: [40, 200] });
    await app.press('이도윤', { finger: true, at: [40, 256] });
    assert.deepEqual(app.pressed.slice(5), ['강수아', '이도윤']);
  } finally { await app.close(); }
});

test('손가락은 몇 번째인지 세어 주지 않으므로, 질문이 바뀐 직후의 두드림만 버린다', async () => {
  const app = await open();
  try {
    await app.press('다음', { finger: true });
    assert.deepEqual(app.pressed, []);
    await app.settle(380);
    await app.press('다음', { finger: true });
    assert.deepEqual(app.pressed, ['첫 질문']);
  } finally { await app.close(); }
});
