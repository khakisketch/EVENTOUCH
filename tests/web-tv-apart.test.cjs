'use strict';

// TV마다 따로(소유자 2026-12-30: "tv 여러대여야 해 그래야 추가를 원하는 만큼 할 수 잇지"). 한 PC에서 창을 여러 개 열어도 창 하나가 TV 한 대다.
// /tv가 기억하는 값(tv-store)과 창끼리 묻고 답하는 일(tv-windows)을 진짜 파일로 돌린다. 브라우저에서의 모습은 scripts/web-live-sync-audit.cjs가 본다.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule } = require('./helpers/web-module.cjs');

const A = 'a'.repeat(24);
const B = 'b'.repeat(24);
const storage = (seed = {}) => { const map = new Map(Object.entries(seed)); return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: (key) => map.delete(key) }; };
/** 브라우저 하나에 창 여러 개: 기기 저장소는 함께 쓰고 창 저장소는 따로다. */
function browser(device = {}) {
  const localStorage = storage(device);
  const store = loadWebModule('app/tv/tv-store.ts');
  return () => {
    const sessionStorage = storage();
    const inside = (name) => (...args) => { globalThis.window = { localStorage, sessionStorage }; return store[name](...args); };
    return { open: () => { const { own, last } = inside('readTv')(); return store.openTv(own, last); }, waiting: inside('saveWaiting'), shown: inside('saveShown'), forget: inside('forgetTv') };
  };
}

test('기억하는 값은 모양이 맞을 때만 쓴다', () => {
  const { parseTv } = loadWebModule('app/tv/tv-store.ts');
  const wait = { token: A, code: '123456', until: 5 };
  assert.deepEqual(parseTv(JSON.stringify(wait)), wait);
  assert.deepEqual(parseTv(JSON.stringify({ token: A, code: '12' })), { token: A });
  for (const bad of [null, '', '{', '[]', JSON.stringify({ token: 'short' }), JSON.stringify({ token: '../../etc/passwd/////////' })]) assert.equal(parseTv(bad), null, String(bad));
  assert.deepEqual(parseTv(JSON.stringify({ ...wait, before: B })), { ...wait, before: B });
  for (const odd of ['short', A, 7]) assert.equal(parseTv(JSON.stringify({ ...wait, before: odd })).before, undefined, String(odd));
});

test('기다리는 번호는 창마다 따로다: 새 창은 다른 창의 번호를 이어받지 않는다', () => {
  const pc = browser();
  const [one, two] = [pc(), pc()];
  assert.deepEqual(one.open(), { waiting: null, before: '' });
  one.waiting({ token: A, code: '111111', until: 5 });
  assert.deepEqual(two.open(), { waiting: null, before: '' }, 'one number, one TV');
  assert.deepEqual(one.open(), { waiting: { token: A, code: '111111', until: 5 }, before: '' }, 'the same window keeps its number through a reload');
});

test('/tv를 열면 언제나 번호부터이고, 전에 나오던 화면은 돌아갈 곳으로만 남는다', () => {
  const pc = browser();
  const one = pc();
  one.shown(A);
  assert.deepEqual(one.open(), { waiting: null, before: A });
  assert.deepEqual(pc().open(), { waiting: null, before: A }, 'a TV that was switched off opens a new window');
  one.waiting({ token: B, code: '222222', until: 5, before: A });
  assert.deepEqual(one.open(), { waiting: { token: B, code: '222222', until: 5 }, before: A });
});

test('화면이 지워진 창은 그 화면만 잊는다: 다른 창이 연결한 화면은 그대로다', () => {
  const pc = browser();
  const [one, two] = [pc(), pc()];
  one.shown(A);
  two.shown(B);
  assert.equal(one.open().before, A, 'each window knows its own screen');
  one.forget(A);
  assert.equal(two.open().before, B);
  assert.equal(pc().open().before, B);
  two.forget(B);
  assert.equal(pc().open().before, '');
});

test('예전에 기기에 적어 둔 번호는 다른 창의 것일 수 있어, 그 전에 나오던 화면만 쓴다', () => {
  const old = (value) => browser({ 'eventouch:tv': JSON.stringify(value) })().open();
  assert.deepEqual(old({ token: A }), { waiting: null, before: A });
  assert.deepEqual(old({ token: B, code: '333333', until: 5, before: A }), { waiting: null, before: A });
  assert.deepEqual(old({ token: B, code: '333333', until: 5 }), { waiting: null, before: '' });
});

test('이미 다른 창이 맡은 화면인지 창끼리 묻고 답한다: 보이는 창이 임자고, 번호를 기다리는 창끼리는 먼저 연 쪽이 임자다', async (t) => {
  globalThis.window = { setTimeout, clearTimeout };
  const { heldElsewhere, holdTv } = loadWebModule('app/tv/tv-windows.ts');
  const windows = [holdTv((token) => token === A, true, 900), holdTv((token) => token === B, false, 100)];
  t.after(() => windows.forEach((close) => close()));
  assert.deepEqual(await Promise.all([heldElsewhere(A, 500), heldElsewhere(B, 500), heldElsewhere(B, 100), heldElsewhere(B, 50), heldElsewhere('c'.repeat(24), 500)]), [true, true, false, false, false]);
  windows.shift()();
  assert.equal(await heldElsewhere(A, 500), false, 'a closed window holds nothing');
});

test('창끼리 말할 길이 없거나 막힌 브라우저에서도 번호는 나온다', async () => {
  const real = globalThis.BroadcastChannel;
  try {
    for (const channel of [undefined, class { constructor() { throw new Error('blocked'); } }]) {
      globalThis.BroadcastChannel = channel;
      const { heldElsewhere, holdTv } = loadWebModule('app/tv/tv-windows.ts');
      assert.equal(await heldElsewhere(A, 5), false);
      holdTv(() => true)();
    }
  } finally { globalThis.BroadcastChannel = real; }
});
