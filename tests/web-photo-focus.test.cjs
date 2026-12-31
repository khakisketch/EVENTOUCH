'use strict';

// 사진 칸 안에서 사진을 움직인다(owner 2026-12-30: 「캔바나 미리캔바스처럼 고정된 프레임에 사진을 움직일 수 있게」).
// 앞쪽은 계산만, 뒤쪽은 진짜 부품을 작은 화면에 그려 놓고 끌고 키우고 취소해 본다. 눈으로 보는 확인은 브라우저 점검이 맡는다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, readWeb, EVENT } = require('./helpers/web-module.cjs');
const { React, mountWeb } = require('./helpers/mount-web.cjs');
const model = require('../apps/web/lib/report-slide-model.cjs');
const { PHOTO_ZOOM_MAX } = require('../apps/web/lib/report-slides.cjs');

const focus = loadWebModule('lib/photo-focus.ts');
const near = (a, b, words) => assert.ok(Math.abs(a - b) < 0.6, `${words ?? ''} ${a} ≈ ${b}`);

/** 세로로 긴 사진이 가로 칸에 들어 있다: 위아래가 잘린다. */
const CELL = { width: 400, height: 300 }, TALL = { width: 800, height: 1600 };

test('아래가 잘린 사진을 위로 끌면 아랫부분이 보이고, 칸에 빈 곳은 생기지 않는다', () => {
  const middle = focus.photoBox(CELL, TALL, focus.CENTERED);
  assert.deepEqual([middle.left, middle.top, middle.width, middle.height], [0, -250, 400, 800], '자리를 정하지 않으면 지금까지처럼 가운데다');
  const down = focus.dragPhoto(CELL, TALL, focus.CENTERED, 0, -250);
  assert.deepEqual(down, { x: 50, y: 100, zoom: 1 }, '맨 아래가 보인다');
  assert.deepEqual(focus.dragPhoto(CELL, TALL, focus.CENTERED, 0, -9999), down, '더 끌어도 칸이 비지 않는다');
  assert.deepEqual(focus.dragPhoto(CELL, TALL, focus.CENTERED, 9999, 0), focus.CENTERED, '움직일 길이가 없는 쪽으로는 움직이지 않는다');
});

test('키우고 줄여도 칸 가운데에 보이던 것이 그대로 가운데에 있다', () => {
  const spot = (at) => { const box = focus.photoBox(CELL, TALL, at); return [(200 - box.left) / box.width, (150 - box.top) / box.height]; };
  const start = focus.dragPhoto(CELL, TALL, focus.CENTERED, 0, -100), big = focus.zoomPhoto(CELL, TALL, start, 2);
  assert.equal(big.zoom, 2);
  spot(start).forEach((at, index) => assert.ok(Math.abs(at - spot(big)[index]) < 0.002));
  assert.equal(focus.zoomPhoto(CELL, TALL, big, 0.2).zoom, 1, '칸을 채우는 크기보다 작아지지 않는다');
  assert.equal(focus.zoomPhoto(CELL, TALL, big, 99).zoom, PHOTO_ZOOM_MAX);
});

test('모서리를 끌면 맞은편 모서리는 제자리에 있고 비율은 그대로다', () => {
  const start = { x: 50, y: 50, zoom: 2 }, before = focus.photoBox(CELL, TALL, start);
  for (const [handle, dx, dy] of [['se', 80, 160], ['nw', -80, -160], ['ne', 80, -160], ['sw', -80, 160]]) {
    const after = focus.photoBox(CELL, TALL, focus.pullPhotoCorner(CELL, TALL, start, handle, dx, dy));
    near(after.width, before.width + 80, handle); near(after.width / after.height, before.width / before.height, handle);
    near(handle.endsWith('w') ? after.left + after.width : after.left, handle.endsWith('w') ? before.left + before.width : before.left, `${handle} 가로`);
    near(handle.startsWith('n') ? after.top + after.height : after.top, handle.startsWith('n') ? before.top + before.height : before.top, `${handle} 세로`);
  }
});

test('어떤 칸과 사진이든, 아무렇게나 끌고 키워도 사진은 늘 칸을 채우고 적힌 값은 서버가 받는 값이다', () => {
  let seed = 7;
  const any = (low, high) => { seed = (seed * 48271) % 2147483647; return low + (seed / 2147483647) * (high - low); };
  for (let round = 0; round < 400; round += 1) {
    const cell = { width: any(20, 1280), height: any(20, 960) }, photo = { width: any(50, 6000), height: any(50, 6000) };
    let at = focus.CENTERED;
    for (let step = 0; step < 6; step += 1) {
      const pick = any(0, 3);
      at = pick < 1 ? focus.dragPhoto(cell, photo, at, any(-900, 900), any(-900, 900)) : pick < 2 ? focus.zoomPhoto(cell, photo, at, any(-1, 6)) : focus.pullPhotoCorner(cell, photo, at, ['nw', 'ne', 'sw', 'se'][Math.floor(any(0, 4))], any(-500, 500), any(-500, 500));
      const box = focus.photoBox(cell, photo, at);
      assert.ok(box.left <= 0.01 && box.top <= 0.01 && box.left + box.width >= cell.width - 0.01 && box.top + box.height >= cell.height - 0.01, JSON.stringify({ cell, photo, at, box }));
      for (const [value, low, high] of [[at.x, 0, 100], [at.y, 0, 100], [at.zoom, 1, PHOTO_ZOOM_MAX]]) assert.ok(value >= low && value <= high && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, String(value));
    }
  }
});

test('화면·PDF·저장한 파일이 쓰는 CSS는 계산한 자리와 같은 곳에 사진을 놓는다', () => {
  assert.deepEqual({ ...focus.photoFocusStyle({ fit: 'cover' }) }, {}, '정하지 않은 사진은 아무것도 달라지지 않는다');
  assert.deepEqual({ ...focus.photoFocusStyle({ fit: 'contain', focus: { x: 0, y: 0, zoom: 2 } }) }, {}, '「사진 전체 보이기」에는 자리가 없다');
  const at = { x: 30, y: 80, zoom: 1.5 }, css = focus.photoFocusStyle({ fit: 'cover', focus: at });
  assert.deepEqual({ ...css }, { objectPosition: '30% 80%', transform: 'scale(1.5)', transformOrigin: '30% 80%' });
  // object-fit: cover로 놓인 사진을 같은 점을 중심으로 키운 자리.
  const drawn = (whole, cell, spot) => { const from = (whole * cell) / 100, start = ((cell - spot) * whole) / 100; return from + (start - from) * at.zoom; };
  const cover = focus.photoBox(CELL, TALL, { ...at, zoom: 1 }), box = focus.photoBox(CELL, TALL, at);
  near(drawn(at.x, CELL.width, cover.width), box.left); near(drawn(at.y, CELL.height, cover.height), box.top);
  assert.match(readWeb('lib/report-html-export.ts'), /photoFocusStyle\(element\)/, '저장한 파일도 같은 계산을 쓴다');
  assert.match(readWeb(`${EVENT}/reports/ReportSlide.tsx`), /style=\{photoFocusStyle\(element\)\}/);
  assert.match(readWeb(`${EVENT}/reports/report-slide.module.css`), /\.photo \{[^}]*overflow: hidden/, '키운 사진은 칸 밖으로 나오지 않는다');
});

// ───────── 두 편집기가 같이 쓰는 부품 ─────────

const PHOTO = { id: 'el-1', kind: 'image', x: 25, y: 25, w: 25, h: 25, z: 0, fit: 'cover', imageRef: { fileId: 'f1', name: '단체 사진.jpg' } };
const NOTE = { id: 'el-2', kind: 'text', x: 0, y: 0, w: 10, h: 10, z: 1, text: '글' };

/** 편집기 대신: 슬라이드 하나와 되돌리기, 그리고 진짜 막대와 덮는 층. 화면 1px = 슬라이드 1px. */
async function desk(element = PHOTO, more = {}) {
  const seen = { slide: { id: 's1', kind: 'blank', elements: [element, NOTE] }, history: { current: model.createHistory() }, ended: [], replaced: [] };
  const props = { selected: 'el-1', url: '/files/f1', editing: true, ...more };
  const parts = {};
  const Stand = ({ selected, url, editing }) => {
    const [, draw] = React.useState(0);
    const chosen = seen.slide.elements.find((item) => item.id === selected) ?? null;
    const move = parts.usePhotoMove({
      selected: chosen, url, editing, canvas: { width: 1280, height: 720 }, history: seen.history, read: () => seen.slide,
      write: (next, key) => { seen.history.current = model.commit(seen.history.current, seen.slide, key); seen.slide = next; draw((n) => n + 1); },
      onEnd: (item, kept) => { seen.ended.push([item.id, kept]); },
    });
    const h = React.createElement;
    seen.move = move;
    return h('div', null, move.cell && url ? h(parts.PhotoMover, { move, url, canvas: { width: 1280, height: 720 } }) : null, editing ? h(parts.PhotoBar, { move, element: chosen, url, onReplace: (id) => seen.replaced.push(id) }) : null);
  };
  // mountWeb은 모듈의 default를 그린다: 진짜 부품을 받아 세워 놓기만 하는 화면을 대신 준다.
  const app = await mountWeb(`${EVENT}/reports/PhotoMover.tsx`, props, {}, '/console', (module) => { Object.assign(parts, module); return Stand; });
  const { window } = globalThis;
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720 });
  const fire = (node, type, data = {}) => app.act(() => { node.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { button: 0, ...data })); });
  return {
    ...app, seen, fire,
    draw: (next) => app.draw({ ...props, ...next }),
    photo: () => seen.slide.elements[0],
    steps: () => seen.history.current.past.length,
    /** 사진 파일의 크기를 읽었다. */
    loaded: (width = 800, height = 1600) => { const img = app.box.querySelector('[data-moving-photo] img'); Object.assign(img, { naturalWidth: width, naturalHeight: height }); return fire(img, 'load'); },
    drag: async (node, path) => {
      await fire(node, 'pointerdown', { clientX: 0, clientY: 0 });
      for (const [clientX, clientY] of path) await app.act(() => { window.dispatchEvent(Object.assign(new window.Event('pointermove'), { clientX, clientY })); });
      await app.act(() => { window.dispatchEvent(new window.Event('pointerup')); });
    },
    key: (key, more = {}) => fire(app.box.querySelector('[data-photo-mover]'), 'keydown', { key, ...more }),
  };
}

test('사진을 고르면 막대가 뜨고, 「사진 움직이기」로 끌어 놓으면 칸은 그대로이고 보이는 곳만 바뀐다', async () => {
  const app = await desk();
  try {
    assert.match(app.says(), /사진 움직이기.*사진 바꾸기/);
    await app.press('사진 바꾸기');
    assert.deepEqual(app.seen.replaced, ['el-1']);
    await app.press('사진 움직이기'); await app.loaded();
    assert.match(app.says(), /크기.*취소.*완료/);
    // 칸은 320×180, 사진은 320×640: 위로 100 끈다. 3px이 안 되는 떨림은 끈 것이 아니다.
    await app.drag(app.box.querySelector('[data-moving-photo]'), [[1, 1]]);
    assert.equal(app.photo().focus, undefined);
    await app.drag(app.box.querySelector('[data-moving-photo]'), [[0, -40], [0, -100]]);
    assert.deepEqual(app.photo().focus, { x: 50, y: 71.74, zoom: 1 });
    assert.deepEqual([app.photo().x, app.photo().y, app.photo().w, app.photo().h], [25, 25, 25, 25]);
    await app.press('완료');
    assert.deepEqual([app.seen.ended, app.box.querySelector('[data-photo-mover]')], [[['el-1', true]], null]);
    assert.match(app.says(), /사진 움직이기/, '다시 움직일 수 있다');
  } finally { await app.close(); }
});

test('얼마나 오래 움직이든 되돌리기는 한 걸음이고, 「취소」는 처음 자리로 돌아가며 되돌리기에도 남지 않는다', async () => {
  const app = await desk(), clock = Date.now;
  try {
    await app.press('사진 움직이기'); await app.loaded();
    await app.drag(app.box.querySelector('[data-moving-photo]'), [[0, -50]]);
    Date.now = () => clock() + 60_000; // 1분 쉬었다가 이어서
    await app.press('사진 크게'); await app.key('ArrowUp');
    assert.equal(app.steps(), 1);
    assert.equal(app.photo().focus.zoom, 1.1);
    await app.press('완료');
    const kept = app.photo().focus;
    await app.press('사진 움직이기'); await app.loaded();
    await app.key('ArrowDown', { shiftKey: true }); await app.key('+');
    assert.notDeepEqual(app.photo().focus, kept);
    assert.equal(app.steps(), 2, '다시 움직인 것은 다른 걸음이다');
    await app.key('Escape');
    assert.deepEqual([app.photo().focus, app.steps(), app.seen.ended.at(-1)], [kept, 1, ['el-1', false]]);
    const undone = model.undo(app.seen.history.current, app.seen.slide);
    assert.equal(undone.value.elements[0].focus, undefined, '한 번 되돌리면 움직이기 전이다');
  } finally { Date.now = clock; await app.close(); }
});

test('「사진 전체 보이기」인 사진도 움직일 수 있고, 취소하면 다시 전체가 보인다', async () => {
  const app = await desk({ ...PHOTO, fit: 'contain' });
  try {
    await app.press('사진 움직이기');
    assert.equal(app.photo().fit, 'cover', '칸을 채워야 움직일 곳이 생긴다');
    await app.press('취소');
    assert.deepEqual([app.photo().fit, app.photo().focus, app.steps()], ['contain', undefined, 0]);
  } finally { await app.close(); }
});

test('움직이는 동안 사진 밖을 누르거나, 다른 것을 고르거나, 저장하면 옮긴 자리에서 끝난다', async () => {
  const app = await desk();
  try {
    await app.press('사진 움직이기'); await app.loaded();
    await app.key('ArrowUp', { shiftKey: true });
    const moved = app.photo().focus;
    await app.fire(app.box.querySelector('[data-photo-mover]'), 'pointerdown');
    assert.deepEqual([app.seen.ended, app.photo().focus], [[['el-1', true]], moved]);
    await app.press('사진 움직이기'); await app.loaded();
    await app.draw({ selected: 'el-2' });
    assert.deepEqual([app.seen.move.cell, app.box.querySelector('[data-photo-bar]')], [null, null], '글상자를 고르면 막대도 없다');
    await app.draw({ selected: 'el-1' });
    assert.equal(app.box.querySelector('[data-photo-mover]'), null, '돌아와도 저절로 다시 움직이지 않는다');
    await app.press('사진 움직이기'); await app.loaded(); await app.key('ArrowUp');
    const later = app.photo().focus;
    await app.draw({ editing: false });
    assert.deepEqual([app.seen.move.cell, app.photo().focus], [null, later]);
  } finally { await app.close(); }
});

test('아직 다 받지 못한 사진은 바꿀 수만 있고, 빈 칸과 기본 로고에는 막대가 없다', async () => {
  const app = await desk(PHOTO, { url: undefined });
  try { assert.deepEqual([app.button('사진 움직이기'), Boolean(app.button('사진 바꾸기'))], [undefined, true]); } finally { await app.close(); }
  for (const element of [{ ...PHOTO, imageRef: null }, { ...PHOTO, imageRef: undefined, asset: 'mai-white' }]) {
    const other = await desk(element);
    try { assert.equal(other.box.querySelector('[data-photo-bar]'), null); } finally { await other.close(); }
  }
});

test('움직이는 사진 위에 떨어뜨린 파일은 그 사진을 바꾸고, 다른 곳에서는 지금까지처럼 그 자리의 칸을 찾는다', () => {
  const { photoCellAt } = loadWebModule(`${EVENT}/reports/slide-interaction.ts`, { react: {} });
  const slide = { id: 's1', kind: 'blank', elements: [PHOTO, { ...PHOTO, id: 'el-3' }, NOTE] };
  const on = (selector, elId) => ({ closest: (asked) => (asked === selector ? { dataset: { elId } } : null) });
  const layer = on('[data-photo-mover]'), cell = (id) => on('[data-edit]', id);
  assert.deepEqual([photoCellAt(layer, slide, PHOTO), photoCellAt(layer, slide, null), photoCellAt(null, slide, PHOTO)], ['el-1', null, null]);
  assert.deepEqual([photoCellAt(cell('el-3'), slide, PHOTO), photoCellAt(cell('el-3'), slide), photoCellAt(cell('el-2'), slide)], ['el-3', 'el-3', null]);
});

test('사진을 바꾸거나 빼면 앞 사진의 자리는 지워진다', () => {
  const { putPhotos } = require('../apps/web/lib/report-site-photos.cjs');
  const at = { x: 10, y: 90, zoom: 2 };
  // 손으로 놓은 칸: 빠진 사진의 자리에 새 사진이 들어온다.
  const slide = { id: 's1', kind: 'stage', elements: [{ ...PHOTO, imageRef: null, focus: at }] };
  const put = putPhotos(slide, [{ fileId: 'f2', name: 'b.jpg' }]).slide.elements[0];
  assert.deepEqual([put.imageRef.fileId, put.focus], ['f2', undefined]);
  for (const file of ['reports/ReportSlideEditor.tsx', 'scenes/SceneSlideEditor.tsx']) assert.match(readWeb(`${EVENT}/${file}`), /imageRef: ref,(?: asset: undefined,)? focus: undefined \}/, file);
  assert.match(readWeb(`${EVENT}/reports/SlideElementFields.tsx`), /imageRef: null, focus: undefined/);
});
