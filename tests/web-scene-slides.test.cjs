'use strict';

// 2026-12-22 owner: 전광판 장면을 PPT처럼. 요소 모델은 보고서 슬라이드와 공용이고, 서버와 화면은 같은 변환을 쓴다.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const web = path.join(root, 'apps/web');
const read = (file) => fs.readFileSync(path.join(web, file), 'utf8');
const sceneLib = require('../apps/web/lib/scene-elements.cjs');
const model = require('../apps/web/lib/report-slide-model.cjs');
const { storedScene, normalizeSceneElements } = require('../server/screen-scenes');
const { parseScene } = require('../apps/web/lib/screen-scenes.ts');

const ctx = {
  event: { id: 'e1' },
  fail: (status, message, field) => Object.assign(new Error(message), { status, field }),
  resolveFile: async ({ fileId }) => ({ fileId, name: 'a.jpg', type: 'image/jpeg', size: 10 }),
};

test('every start frame lays out elements the server accepts, inside the slide', async () => {
  for (const id of sceneLib.START_FRAMES) {
    const frame = sceneLib.startFrame(id);
    assert.ok(frame.elements.length > 0, `${id} has elements`);
    for (const item of frame.elements) {
      assert.ok(item.x >= 0 && item.y >= 0 && item.x + item.w <= 100.01 && item.y + item.h <= 100.01, `${id}/${item.id} is on the slide`);
    }
    // the empty photo frame of 이미지 전체 has no picture yet; everything else validates as saved
    const checked = await normalizeSceneElements(ctx, frame.elements.map((item) => (item.kind === 'image' ? { ...item, imageRef: null } : item)));
    assert.equal(checked.length, frame.elements.length, `${id} passes the server rules`);
  }
  assert.deepEqual(sceneLib.blankScene().elements, []);
  assert.equal(sceneLib.startFrame('welcome').elements.some((item) => item.live === 'qr'), true, '환영 인사 starts with the QR');
  assert.equal(sceneLib.startFrame('break').elements.some((item) => item.live === 'clock'), true, '일정·휴식 starts with the clock');
});

test('the screen and the server turn a fixed-slot scene into the same elements', () => {
  const raw = { id: 's', template: 'break', title: '잠시 쉬어 갑니다', body: '10분 뒤에 시작', background: '#7c2d12', image: { fileId: 'f1', name: 'x.png' }, show: { qr: true, clock: true, logo: false, venue: true }, revision: 2 };
  assert.deepEqual(parseScene(raw).elements, storedScene(raw).elements);
  assert.equal(parseScene(raw).free, false);
});

test('the element operations are shared with the report editor; scenes add live elements', () => {
  const slide = { id: 's', kind: 'scene', background: '#1b2a4a', elements: [] };
  const added = model.addElement(slide, 'live', { live: 'qr', x: 80, y: 60, w: 14, h: 25 }, 40);
  assert.ok(added.id);
  assert.equal(added.slide.elements[0].live, 'qr');
  assert.equal(model.addElement(slide, 'video').id, '', 'unknown kinds are not added');
  assert.equal(model.addElement(added.slide, 'text', {}, 1).id, '', 'the scene limit applies');
  assert.match(model.elementLabel(added.slide.elements[0]), /참가자 QR/);
  // arrow keys move 1%, and the box stays on the slide
  const moved = model.moveElement(added.slide, added.id, 50, 0);
  assert.equal(moved.elements[0].x + moved.elements[0].w <= 100, true);
});

test('every shape in the picker is one the server takes, drawn the same on the slide and in the saved file', async () => {
  const shapes = require('../apps/web/lib/slide-shapes.cjs');
  const canvas = { width: 1280, height: 720 };
  assert.ok(shapes.SHAPE_CHOICES.length >= 10);
  for (const choice of shapes.SHAPE_CHOICES) {
    assert.ok(choice.name, `${choice.key} has a name to read out`);
    const init = shapes.shapeBox(choice.key, canvas);
    const slide = model.addElement({ id: 's', kind: 'scene', elements: [] }, 'shape', init, 40).slide;
    const [saved] = await normalizeSceneElements(ctx, slide.elements);
    assert.equal(saved.shape, choice.shape);
    assert.equal(model.elementLabel(saved), `도형: ${shapes.SHAPE_NAMES[choice.shape]}`);
  }
  // 원과 별은 처음부터 납작하지 않다.
  const star = shapes.shapeBox('star', canvas);
  assert.ok(Math.abs((star.w * 12.8) / (star.h * 7.2) - 1) < 0.1);
  await assert.rejects(normalizeSceneElements(ctx, [{ id: 'a', kind: 'shape', shape: 'spiral', x: 0, y: 0, w: 10, h: 10, z: 0 }]), /도형 모양/);
  // 서버 이미지에는 적어 둔 파일만 들어간다: 빠지면 서버가 켜지지 않는다.
  assert.match(fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8'), /COPY apps\/web\/lib\/slide-shapes\.cjs/);
  for (const file of ['app/console/events/[id]/reports/ReportSlide.tsx', 'lib/report-html-export.ts']) assert.match(read(file), /SHAPE_PATHS\[element\.shape \?\? "rect"\]/);
});

test('2026-12-29 owner: text follows its box by itself, a picture is shrunk instead of refused, a missing logo is uploaded here', () => {
  const editor = read('app/console/events/[id]/scenes/SceneSlideEditor.tsx');
  const deck = read('app/console/events/[id]/scenes/SceneDeck.tsx');
  for (const file of ['scenes/SceneSlideEditor.tsx', 'reports/ReportSlideEditor.tsx']) {
    const source = read(`app/console/events/[id]/${file}`);
    assert.match(source, /useTextFit\(canvasRef/, `${file} measures its text`);
    assert.match(source, /fit\.sized\(/, `${file} never drags a box smaller than its text`);
    assert.match(source, /usePictureDrop\(editing/, `${file} takes a dropped or pasted picture`);
  }
  assert.match(editor, /uploadPicture\(eventId, file, \{ webp: true, sharp: true \}\)/, 'and it stays sharp on a TV');
  assert.doesNotMatch(editor, /500KB보다 작아야/, 'a big picture is not sent back to the operator');
  assert.match(deck, /send\("live\.style\.save", \{ scope: "default", style: \{ logo: \{ fileId \} \} \}\)/, 'one logo for every TV screen');
  // 숫자 칸은 적는 동안 끼어들지 않는다.
  const fields = read('app/console/events/[id]/reports/SlideElementFields.tsx');
  assert.doesNotMatch(fields, /<input type="number"/);
  assert.match(fields, /<NumberField/);
  // 대형 화면은 글을 자르지 않는다.
  assert.match(read('app/console/events/[id]/reports/report-slide.module.css'), /\.slide\[data-plain="1"\] \.el, \.slide\[data-plain="1"\] \.elText \{ overflow: visible; \}/);
});

test('scene editor: labelled tools, keyboard moves 1% and Shift 10%, history, alt text and tokens only', () => {
  const editor = read('app/console/events/[id]/scenes/SceneSlideEditor.tsx');
  for (const label of ['글상자 넣기', '사진 넣기', '도형 넣기', '참가자 QR 넣기', '현재 시간 넣기', '장소 이름 넣기', '행사 로고 넣기', '배경색 고르기', '되돌리기', '다시 실행']) {
    assert.ok(editor.includes(`aria-label="${label}"`) || editor.includes(label), `${label} is a labelled tool`);
  }
  assert.match(editor, /arrowDelta\(event, 1, 10\)/, 'arrow keys move 1%, Shift 10%');
  assert.match(editor, /createHistory/);
  assert.match(editor, /role="toolbar" aria-label="장면 도구"/);
  assert.match(editor, /aria-live="polite"/);
  assert.doesNotMatch(editor, /dangerouslySetInnerHTML/);
  const fields = read('app/console/events/[id]/reports/SlideElementFields.tsx');
  assert.match(fields, /사진 설명/, 'a photo has a description for people who cannot see it');
  const css = read('app/screen/[slug]/scene-stage.module.css') + read('app/console/events/[id]/scenes/scene-studio.module.css');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'colours come from tokens');
  assert.match(css, /word-break: keep-all/);
  const editorCss = read('app/console/events/[id]/reports/report-slide-editor.module.css');
  assert.match(editorCss, /\.swatch \{[^}]*width: 44px;[^}]*height: 44px/);
  assert.match(read('app/console/events/[id]/reports/report-slide.module.css'), /\.el\[data-edit="1"\]:focus-visible/);
});

test('the report editor keeps its behaviour on the shared parts', () => {
  const report = read('app/console/events/[id]/reports/ReportSlideEditor.tsx');
  assert.match(report, /<SlideElementFields/);
  assert.match(report, /beginElementDrag/);
  assert.match(report, /Shift 5%/, 'the report keeps its own 5% Shift step');
  const board = read('app/screen/[slug]/DisplayBoard.tsx');
  assert.match(board, /<SceneBoard/);
});
