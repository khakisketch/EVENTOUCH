'use strict';

// TV 화면(/display/[token]) 앞에서 누르기(소유자 2026-12-30): 경품은 스페이스만 눌러도 돌아가고 멈추고, 룰렛은 그 화면에서 돌린다.
// 서버가 정한 일(seen)만 돌려보내고, 두 번 눌림·끊김·잘못 이어 누르기에도 한 번만 된다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadWebModule } = require('./helpers/web-module.cjs');

const { createPresser, isPressKey, parsePress } = loadWebModule('lib/screen-press.ts');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'apps/web', file), 'utf8').replace(/\r\n/gu, '\n');

const SPIN = { do: 'spin', seen: 'spin:p:0' }, STOP = { do: 'stop', seen: 'stop:p:t1' }, NEXT = { do: 'spin', seen: 'spin:p:1' };
const CELL = { do: 'cell', seen: 'cell:o:0' }, WHEEL = { do: 'wheel', seen: 'wheel:r:0' }, TURNED = { do: 'wheel', seen: 'wheel:r:1' };

/** 시계와 답을 손으로 움직이는 TV 한 대. */
function tv() {
  let at = 0, ids = 0, view = null;
  const timers = [], sent = [];
  const settle = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };
  const own = createPresser({
    send: (body) => new Promise((resolve) => { sent.push({ ...body, answer: async (value) => { resolve(value); await settle(); } }); }),
    show: (next) => { view = next; },
    newId: () => `tvpress-${ids += 1}`,
    now: () => at,
    later: (run, ms) => { const timer = { at: at + ms, run }; timers.push(timer); return () => { const index = timers.indexOf(timer); if (index >= 0) timers.splice(index, 1); }; },
  });
  return {
    own, sent, view: () => view,
    async pass(ms) {
      const until = at + ms;
      for (;;) {
        const next = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers.splice(timers.indexOf(next), 1);
        at = Math.max(at, next.at);
        next.run();
        await settle();
      }
      at = until;
    },
  };
}
const OK = { ok: true, code: '' };

test('경품 추첨: 누르면 돌고 다시 누르면 멈춘다. 보고 있던 것만 돌려보낸다', async () => {
  const screen = tv();
  assert.equal(screen.own.armed(), false, '아직 아무것도 받지 않았다');
  screen.own.offered(SPIN);
  assert.equal(screen.own.armed(), true);
  assert.deepEqual(screen.view(), { offer: 'spin', pending: '', held: false, notice: '' });
  screen.own.press();
  assert.equal(screen.view().pending, 'spin', '답이 오기 전에 이미 도는 모습이다');
  assert.deepEqual([screen.sent[0].commandId, screen.sent[0].seen], ['tvpress-1', 'spin:p:0']);
  await screen.sent[0].answer(OK);
  screen.own.offered(STOP);
  assert.deepEqual(screen.view(), { offer: 'stop', pending: '', held: false, notice: '' });
  await screen.pass(3000);
  screen.own.press();
  assert.deepEqual([screen.sent.length, screen.sent[1].commandId, screen.sent[1].seen], [2, 'tvpress-2', 'stop:p:t1']);
});

test('두 번 눌림: 돌자마자 멈추지 않고, 가는 중에 또 눌러도 하나만 간다', async () => {
  const screen = tv();
  screen.own.offered(SPIN);
  screen.own.press();
  await screen.pass(120);
  screen.own.press();
  await screen.sent[0].answer(OK);
  screen.own.offered(STOP);
  await screen.pass(300);
  screen.own.press();
  assert.equal(screen.sent.length, 1, '손이 두 번 닿은 것은 멈추기가 아니다');
  await screen.pass(500);
  screen.own.press();
  assert.equal(screen.sent.length, 2);
  screen.own.press();
  await screen.pass(1000);
  screen.own.press();
  assert.equal(screen.sent.length, 2, '멈추기가 가는 중이다');
});

test('돌리기의 답이 늦을 때 멈추려고 누른 것은 잊지 않는다', async () => {
  const screen = tv();
  screen.own.offered(SPIN);
  screen.own.press();
  await screen.pass(1500);
  screen.own.press();
  assert.equal(screen.sent.length, 1);
  screen.own.offered(STOP);
  assert.deepEqual([screen.sent.length, screen.sent[1].seen, screen.view().pending], [2, 'stop:p:t1', 'stop']);
});

test('나온 당첨자를 지나치지 않는다: 멈춘 뒤 잠깐은 새로 돌지 않는다', async () => {
  const screen = tv();
  screen.own.offered(STOP);
  screen.own.press();
  screen.own.offered(NEXT);
  assert.deepEqual([screen.view().offer, screen.view().held], ['spin', true]);
  await screen.pass(4900);
  screen.own.press();
  assert.equal(screen.sent.length, 1);
  await screen.pass(100);
  assert.equal(screen.view().held, false, '버튼이 다시 눌린다');
  screen.own.press();
  assert.deepEqual([screen.sent.length, screen.sent[1].seen], [2, 'spin:p:1']);
});

test('번호를 한 칸씩: 누를 때마다 한 칸이고, 마지막 칸 뒤에 잠깐 쉰다', async () => {
  const screen = tv();
  screen.own.offered(CELL);
  screen.own.press();
  screen.own.offered({ do: 'cell', seen: 'cell:o:1' });
  assert.equal(screen.view().held, false);
  await screen.pass(900);
  screen.own.press();
  assert.deepEqual(screen.sent.map((item) => item.seen), ['cell:o:0', 'cell:o:1']);
  screen.own.offered(NEXT);
  assert.equal(screen.view().held, true);
  await screen.pass(2500);
  assert.equal(screen.view().held, false);
});

test('룰렛: 도는 동안과 멈춘 직후에는 다시 돌지 않는다', async () => {
  const screen = tv();
  screen.own.offered(WHEEL);
  assert.equal(screen.view().held, false, '돌린 적이 없다');
  screen.own.press();
  assert.equal(screen.view().pending, 'wheel');
  screen.own.offered(TURNED, 5200);
  assert.deepEqual(screen.view(), { offer: 'wheel', pending: '', held: true, notice: '' });
  await screen.pass(7600);
  screen.own.press();
  assert.equal(screen.sent.length, 1);
  await screen.pass(100);
  assert.equal(screen.view().held, false);
  screen.own.press();
  assert.equal(screen.sent[1].seen, 'wheel:r:1');
});

test('끊기면 같은 번호로 다시 보내고, 끝내 안 되면 다시 누르라고 적는다', async () => {
  const screen = tv();
  screen.own.offered(WHEEL);
  screen.own.press();
  await screen.sent[0].answer(null);
  await screen.pass(400);
  await screen.sent[1].answer(null);
  await screen.pass(1200);
  assert.deepEqual(screen.sent.map((item) => item.commandId), ['tvpress-1', 'tvpress-1', 'tvpress-1'], '서버는 같은 번호를 한 번만 한다');
  assert.equal(screen.view().pending, 'wheel');
  await screen.sent[2].answer(null);
  assert.deepEqual(screen.view(), { offer: 'wheel', pending: '', held: false, notice: '연결을 확인한 뒤 다시 눌러 주세요' });
  await screen.pass(4000);
  assert.equal(screen.view().notice, '');
  screen.own.press();
  assert.equal(screen.sent[3].commandId, 'tvpress-2');
});

test('다시 보내는 사이에 화면이 바뀌었으면 더 보내지 않는다', async () => {
  const screen = tv();
  screen.own.offered(SPIN);
  screen.own.press();
  await screen.sent[0].answer(null);
  screen.own.offered(STOP);
  await screen.pass(5000);
  assert.equal(screen.sent.length, 1);
  assert.deepEqual(screen.view(), { offer: 'stop', pending: '', held: false, notice: '' });
});

test('했다는 답만 오고 화면이 바뀌지 않으면 기다림을 푼다', async () => {
  const screen = tv();
  screen.own.offered(SPIN);
  screen.own.press();
  await screen.sent[0].answer(OK);
  await screen.pass(5900);
  assert.equal(screen.view().pending, 'spin');
  await screen.pass(200);
  assert.equal(screen.view().pending, '');
});

test('할 수 없을 때는 까닭을 쉬운 말로 잠깐 적고, 이미 달라진 것은 조용히 지나간다', async () => {
  const says = async (offer, answer) => {
    const screen = tv();
    screen.own.offered(offer);
    screen.own.press();
    if (answer) await screen.sent[0].answer(answer);
    assert.equal(screen.view().pending, '');
    return screen.view().notice;
  };
  assert.equal(await says({ do: '', why: 'ENTRY' }), '응모를 마감한 뒤 돌릴 수 있습니다');
  assert.equal(await says({ do: '', why: 'DONE' }), '모두 뽑았습니다');
  assert.equal(await says({ do: '', why: 'CLOSED' }), '끝난 추첨입니다');
  assert.equal(await says({ do: '', why: 'REVEAL' }), '앞 당첨자를 다 보인 뒤 돌릴 수 있습니다');
  assert.equal(await says(SPIN, { ok: false, code: 'DRAW_POOL_EMPTY' }), '지금 뽑을 수 있는 사람이 모자랍니다');
  assert.equal(await says(SPIN, { ok: false, code: 'DRAW_SPIN_BUSY' }), '다른 화면의 추첨이 끝난 뒤 돌릴 수 있습니다');
  assert.equal(await says(SPIN, { ok: false, code: 'SCREEN_PRESS_STALE' }), '');
  assert.equal(await says(SPIN, { ok: false, code: 'OTHER' }), '지금은 할 수 없습니다');

  // 도는 사이에 사람이 모자라게 돼 뽑지 않고 멈췄다. 화면이 답보다 먼저 바뀌어도 까닭은 남는다.
  const screen = tv();
  screen.own.offered(STOP);
  screen.own.press();
  screen.own.offered(SPIN);
  await screen.sent[0].answer({ ok: true, code: 'DRAW_POOL_EMPTY' });
  assert.equal(screen.view().notice, '지금 뽑을 수 있는 사람이 모자랍니다');
});

test('누를 것이 없는 장면에서는 키를 건드리지 않고, 닫힌 화면은 아무것도 하지 않는다', async () => {
  const screen = tv();
  screen.own.offered(SPIN);
  screen.own.offered(null);
  assert.equal(screen.own.armed(), false);
  screen.own.press();
  assert.equal(screen.sent.length, 0);
  screen.own.offered(SPIN);
  const before = screen.view();
  screen.own.close();
  screen.own.press();
  await screen.pass(10000);
  assert.deepEqual([screen.sent.length, screen.view()], [0, before]);
});

test('봉투의 press: 아는 모양만 받는다', () => {
  assert.deepEqual(parsePress({ do: 'stop', seen: 'stop:p:t1', target: { programId: 'p' } }), STOP);
  assert.deepEqual(parsePress({ do: '', why: 'DONE' }), { do: '', why: 'DONE' });
  assert.deepEqual(parsePress({ do: '' }), { do: '', why: '' });
  for (const value of [undefined, null, 'spin', {}, { do: 'erase', seen: 'x' }, { do: 'spin' }, { do: 'spin', seen: '' }]) assert.equal(parsePress(value), null);
});

test('키: 스페이스·엔터·발표용 리모컨. 한글 입력 상태의 스페이스도 받고, 단축키는 받지 않는다', () => {
  const key = (name, more = {}) => ({ key: name, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more });
  for (const name of [' ', 'Enter', 'PageDown', 'ArrowRight']) assert.equal(isPressKey(key(name)), true, name);
  assert.equal(isPressKey(key('Process', { code: 'Space' })), true);
  for (const name of ['f', 'Escape', 'Tab', 'PageUp', 'ArrowLeft']) assert.equal(isPressKey(key(name)), false, name);
  for (const more of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey']) assert.equal(isPressKey(key(' ', { [more]: true })), false, more);
});

test('실제 TV 주소만 누를 수 있다: 콘솔의 미리보기와 행사 대형 화면에는 이어지지 않는다', () => {
  const display = read('app/display/[token]/ScreenDisplay.tsx');
  assert.equal((display.match(/useScreenPress\(/gu) ?? []).length, 1);
  assert.match(display.slice(display.indexOf('export default function')), /useScreenPress\(token, view\)/u);
  const files = (dir) => fs.readdirSync(path.join(__dirname, '..', 'apps/web', dir), { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile() && /\.tsx?$/u.test(entry.name)).map((entry) => path.join(entry.parentPath, entry.name));
  const users = files('app').filter((file) => /useScreenPress|\/press`/u.test(fs.readFileSync(file, 'utf8'))).map((file) => path.basename(file)).sort();
  assert.deepEqual(users, ['ScreenDisplay.tsx', 'use-screen-press.ts']);
  const hook = read('app/display/[token]/use-screen-press.ts');
  assert.match(hook, /credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store"/u);
  assert.doesNotMatch(hook, /localStorage|sessionStorage|document\.cookie|consoleFetch|\/api\/events/u);
});
