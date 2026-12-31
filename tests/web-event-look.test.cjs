'use strict';

// 이벤트 하나의 「화면 꾸미기」(owner 2026-12-29): 고른 것만 바뀌고, 어떤 배경을 골라도 글자가 읽히며, 휴대폰의 룰렛과 TV가 같은 값을 쓴다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EVENT, loadWebModule } = require('./helpers/web-module.cjs');

const live = loadWebModule('lib/live-style.ts');
const wheels = loadWebModule('lib/wheel-look.ts');
const { contrastRatio } = loadWebModule('lib/attendee-home.ts');
const model = loadWebModule(`${EVENT}/live/look-model.ts`);
const board = loadWebModule(`${EVENT}/live-board/live-board-model.ts`);

const view = (programs, base = {}) => live.parseLiveStyle('demo', { default: base, programs });
const look = (style) => ({ ...live.EMPTY_LIVE_STYLE, ...style });
const photo = (fileId) => ({ fileId, type: 'image/png', size: 1 });

test('고르는 차례: 그 이벤트 → 그 문제가 든 퀴즈 → 행사 전체', () => {
  const seen = view({ q1: { accentColor: '#111111' }, 'quizSet:s1': { bgColor: '#0e4b3a', accentColor: '#222222' } }, { bgColor: '#5a1e7a', title: '행사 이름' });
  const style = live.resolveLiveStyle(seen, { kind: 'quiz', moduleId: 'q1', group: 'quizSet:s1' });
  assert.deepEqual([style.bgColor, style.accentColor, style.title], ['#0e4b3a', '#111111', '행사 이름']);
  assert.equal(live.resolveLiveStyle(seen, { kind: 'quiz', moduleId: 'q2', group: 'quizSet:s2' }).bgColor, '#5a1e7a', '다른 퀴즈는 행사 전체의 색이다');
  assert.equal(live.resolveLiveStyle(seen, { kind: 'quiz', moduleId: 'q2' }).bgColor, '#5a1e7a');
});

test('배경은 하나다: 이벤트에 고른 색은 행사 전체의 사진을, 고른 사진은 다른 배경에 맞춘 글자색을 대신한다', () => {
  const seen = view({ color: { bgColor: '#ffffff' }, photo: { bgImage: photo('mine') }, words: { textColor: '#ffe9a8' } }, { bgImage: photo('all'), textColor: '#17252b' });
  const of = (moduleId) => live.resolveLiveStyle(seen, { kind: 'other', moduleId });
  assert.equal(of('color').bgImage, '');
  assert.deepEqual([of('photo').bgImage, of('photo').textColor], ['/api/public/events/demo/files/mine', '']);
  assert.deepEqual([of('words').bgImage, of('words').textColor], ['/api/public/events/demo/files/all', '#ffe9a8']);
  assert.equal(of(null).textColor, '#17252b', '행사 전체에서 함께 고른 짝은 그대로다');
});

test('아무것도 고르지 않으면 원래 화면 그대로이고, 어두운 배경만 고르면 배경만 바뀐다', () => {
  for (const kind of ['draw', 'quiz', 'other']) assert.deepEqual(live.liveStyleCss(look({}), kind), {}, kind);
  for (const bgColor of ['#1538bc', '#16181c', '#0e4b3a', '#5a1e7a', '#8e351f']) {
    assert.deepEqual(live.liveStyleCss(look({ bgColor }), 'other'), { background: bgColor });
    const draw = live.liveStyleCss(look({ bgColor }), 'draw');
    assert.deepEqual([draw['--draw-bg-edge'], draw['--draw-bg-mid'], draw['--draw-bg-far']], [bgColor, bgColor, bgColor]);
    assert.ok(Object.keys(draw).every((name) => name.startsWith('--draw-bg-') || name.startsWith('--draw-glow')), '무대의 조명만 함께 바뀐다');
    assert.equal(live.lightGround(look({ bgColor })), false);
  }
  assert.equal(live.lightGround(look({})), false);
});

test('어떤 배경을 골라도 글자와 강조색이 읽힌다', () => {
  const channels = [0, 51, 102, 153, 204, 255];
  const hex = (value) => value.toString(16).padStart(2, '0');
  for (const r of channels) for (const g of channels) for (const b of channels) {
    const bgColor = `#${hex(r)}${hex(g)}${hex(b)}`;
    for (const textColor of ['', '#ffffff', '#16181c', '#ffe9a8']) for (const kind of ['draw', 'other']) {
      const style = look({ bgColor, textColor });
      const ink = live.sceneInk(style, kind);
      assert.ok(contrastRatio(ink, bgColor) >= 4.5, `${textColor || '원래 색'} / ${bgColor} → ${ink}`);
      if (textColor && contrastRatio(textColor, bgColor) >= 4.5) assert.equal(ink, textColor, '읽히는 색은 고른 그대로다');
      const css = live.liveStyleCss(style, kind);
      if (ink !== '#ffffff') assert.equal(css[kind === 'draw' ? '--stage-ink' : '--board-ink'], ink);
      if (kind === 'other') assert.ok(contrastRatio(live.sceneAccent(style, kind), bgColor) >= 3, bgColor);
    }
  }
  assert.equal(live.sceneInk(look({ textColor: '#16181c' }), 'other'), '#ffffff', '배경을 고르지 않아도 원래 파란 배경에서 읽히지 않는 글자색은 쓰지 않는다');
  assert.equal(live.lightGround(look({ bgColor: '#ffd6e2' })), true);
  assert.equal(live.lightGround(look({ bgColor: '#ffd6e2', bgImage: '/a.png' })), false, '사진 위에는 어두운 막이 덮인다');
});

test('휴대폰의 룰렛: 고르지 않은 것은 원래 노란 화면 그대로이고, 행사 전체의 TV 색은 따라오지 않는다', () => {
  assert.deepEqual(wheels.wheelScreen(null), { '--ev-ground': 'var(--ref-yellow)', '--ev-ground-ink': 'var(--ref-yellow-ink)', '--wheel-on-ink': '#ffffff', '--wheel-pin': '#16478f' });
  assert.equal(wheels.wheelLook(null, ''), null);
  assert.equal(wheels.wheelLook(view({}, { bgColor: '#5a1e7a', textColor: '#ffffff' }), ''), null);
  assert.equal(wheels.wheelLook(view({ 'roulette:a': { button: '돌리기' } }), ''), null, '다른 룰렛의 것이다');
  const words = wheels.wheelLook(view({ 'roulette:a': { button: '돌리기', title: '점심 한 판', guide: '한 번씩' } }), 'a');
  assert.deepEqual(words, { css: {}, colors: null, title: '점심 한 판', guide: '한 번씩', button: '돌리기' }, '글만 바꾸면 색은 그대로다');
  const dark = wheels.wheelLook(view({ roulette: { bgColor: '#14234B', wheelColors: ['#C2272D', '#FFF4E6'] } }), '');
  assert.deepEqual(dark.css, { '--ev-ground': '#14234b', '--ev-ground-ink': '#ffffff', '--wheel-on-ink': '#17252b', '--wheel-pin': '#c2272d' }, '버튼은 글자색 바탕이라 짙은 화면에서는 흰 버튼이다');
  assert.deepEqual(dark.colors, ['#c2272d', '#fff4e6']);
  assert.deepEqual(wheels.wheelLook(view({ roulette: { textColor: '#ffffff' } }), '').css, {}, '노란 화면에서 읽히지 않는 글자색은 쓰지 않는다');
  const pictured = wheels.wheelLook(view({ roulette: { bgImage: photo('p') } }), '').css;
  assert.deepEqual([pictured['--ev-ground'], pictured['--ev-ground-ink'], pictured['--wheel-on-ink']], ['transparent', '#ffffff', '#17252b']);
  assert.deepEqual(wheels.wheelScreen(dark)['--ev-ground'], '#14234b', '고른 것이 원래 모습을 덮는다');
  assert.equal(wheels.wheelLook(view({ roulette: { wheelColors: ['#ffe9a8', '#fff4e6'] } }), '').css['--wheel-pin'], 'var(--ref-yellow-ink)', '돌림판이 모두 밝으면 화살표의 테두리는 짙은 색이다');
});

test('어떤 바탕과 글자색을 골라도 룰렛의 글과 버튼이 읽힌다', () => {
  const plain = { 'var(--ref-yellow)': wheels.CARD, 'var(--ref-yellow-ink)': '#17252b' };
  const channels = [0, 64, 128, 192, 255], hex = (value) => value.toString(16).padStart(2, '0');
  for (const r of channels) for (const g of channels) for (const b of channels) for (const textColor of ['', '#ffffff', '#16181c', '#ffe9a8', '#8e351f']) {
    const css = wheels.wheelScreen(wheels.wheelLook(view({ roulette: { bgColor: `#${hex(r)}${hex(g)}${hex(b)}`, textColor } }), ''));
    const [ground, ink] = [css['--ev-ground'], css['--ev-ground-ink']].map((value) => plain[value] ?? value);
    assert.ok(contrastRatio(ink, ground) >= 4.5, `${ground} ${ink}`);
    assert.ok(contrastRatio(css['--wheel-on-ink'], ink) >= 4.5, `버튼 ${ink} ${css['--wheel-on-ink']}`);
  }
});

test('사진 배경: 아주 밝은 사진이어도 덮은 막 위에서 흰 글자가 읽힌다', () => {
  const veiled = (percent) => `#${Math.round(255 * (1 - percent / 100)).toString(16).padStart(2, '0').repeat(3)}`;
  const films = (css) => [...css.backgroundImage.matchAll(/rgb\(0 0 0 \/ (\d+)%\)/gu)].map((found) => Number(found[1]));
  const phone = films(wheels.wheelLook(view({ roulette: { bgImage: photo('p') } }), '').css);
  assert.ok(contrastRatio('#ffffff', veiled(phone[0])) >= 4.5 && contrastRatio('#ffffff', veiled(phone.at(-1))) >= 4.5, '휴대폰의 작은 글자(위와 아래)');
  for (const percent of films(live.liveStyleCss(look({ bgImage: '/a.png' }), 'other'))) assert.ok(contrastRatio('#ffffff', veiled(percent)) >= 3, 'TV의 큰 글자');
});

test('돌림판의 칸: 색을 차례로 되풀이하고, 닫히는 자리에서 같은 색이 맞닿지 않는다', () => {
  const four = ['#1', '#2', '#3', '#4'];
  const slices = (colors, count) => Array.from({ length: count }, (_, index) => wheels.sliceColor(colors, index, count));
  assert.deepEqual(slices(['#1', '#2'], 6), ['#1', '#2', '#1', '#2', '#1', '#2']);
  assert.deepEqual(slices(four, 3), ['#1', '#2', '#3']);
  for (const colors of [four, four.slice(0, 3), [...four, '#5'], [...four, '#5', '#6']]) for (let count = 2; count <= 24; count += 1) {
    const drawn = slices(colors, count);
    drawn.forEach((color, index) => assert.notEqual(color, drawn[(index + 1) % count], `색 ${colors.length}개, 칸 ${count}개, ${index}번째`));
  }
});

test('저장할 값과 미리보기: 빈 칸은 원래대로이고, 돌림판 색과 버튼 글은 룰렛에만 보낸다', () => {
  const draft = { ...model.EMPTY_LOOK, title: ' 점심 ', bgColor: '#14234b', bgImage: { fileId: 'f1', name: 'a.png' }, button: '돌리기', wheelColors: ['#c2272d', '#fff4e6'] };
  assert.deepEqual(model.lookPatch(draft, true), { title: '점심', guide: null, textColor: null, bgColor: '#14234b', accentColor: null, cellShape: null, logo: null, bgImage: { fileId: 'f1' }, button: '돌리기', wheelColors: ['#c2272d', '#fff4e6'] });
  assert.deepEqual(Object.keys(model.lookPatch(draft)).filter((key) => key === 'button' || key === 'wheelColors'), []);
  const stored = model.parseStoredLiveStyle({ revision: 4, default: { title: '행사' }, programs: { 'roulette:a': { button: '돌리기', wheelColors: ['#C2272D', '#FFF4E6'], bgColor: 'red' }, broken: null } });
  assert.deepEqual([stored.revision, stored.programs['roulette:a'].wheelColors, stored.programs['roulette:a'].bgColor], [4, ['#c2272d', '#fff4e6'], '']);
  assert.equal(model.sameLook(stored.programs.broken, model.EMPTY_LOOK), true);
  assert.equal(model.sameLook(draft, { ...draft, wheelColors: null }), false);
  const shown = model.previewPayload({ eventName: '행사', eventDate: '2026-12-29', scene: { type: 'roulette', id: 'a', title: '점심 룰렛' }, stored, scope: 'roulette:a', draft });
  assert.deepEqual(shown.workspace.display, { type: 'roulette', moduleId: null, ready: false, programId: '', rouletteId: 'a', name: '점심 룰렛' });
  assert.equal(live.parseLiveStyle('demo', shown.workspace.liveStyle, '/files').programs['roulette:a'].bgImage, '/files/f1');
  assert.deepEqual(shown.workspace.liveStyle.default, { title: '행사' }, '행사 전체의 꾸미기도 실제처럼 함께 읽는다');
});

test('꾸밀 수 있는 이벤트와 이름표는 서버와 같다', () => {
  const { styleTargets } = require('../server/live-style');
  const workspace = {
    modules: [{ id: 'p1', type: 'poll', title: '점심', options: ['밥', '국수'], pollStyle: 'ranking', status: 'OPEN', published: true }, { id: 'a1', type: 'qa', title: '질문' }, { id: 's1', type: 'survey', title: '만족도', questions: ['어땠나요?'] },
      { id: 'd1', type: 'draw', title: '응모 추첨' }, { id: 'd2', type: 'draw', title: '무대 추첨' }, { id: 'q1', type: 'quiz', title: '첫 문제', answer: '하나', order: 1 }, { id: 'q2', type: 'quiz', title: '둘째', quizKind: 'choice', options: ['가', '나'], answers: ['가'], order: 2 }],
    drawPrograms: [{ id: 'g1', name: '경품 추첨', moduleId: 'd2', quota: 1 }, { id: 'g2', name: '모듈 없는 추첨', quota: 1 }], quizSets: [{ id: 'z1', title: '오전 퀴즈', moduleIds: ['q2', 'q1'] }, { id: 'z2', title: '빈 퀴즈', moduleIds: [] }],
    rouletteConfig: { prizes: [{ id: 'x', label: '커피' }], status: 'OPEN' }, roulettes: [{ id: 'w1', name: '점심 룰렛', prizes: [{ id: 'x', label: '우산' }], status: 'DRAFT' }],
    teams: [{ id: 't1', name: '한 팀' }, { id: 't2', name: '두 팀' }], voteConfig: { title: '팀 투표', status: 'OPEN' }, screenScenes: [{ id: 'c1', title: '환영', revision: 1 }],
  };
  const source = board.parseBoardSource({ workspaces: { e1: workspace } }, 'e1');
  const targets = new Map(board.boardCards(source).map((card) => [card.key, board.lookOf(card, source)]));
  assert.equal(targets.get('scene:c1'), null, '직접 꾸민 화면은 고치기가 곧 꾸미기다');
  assert.equal(targets.get('draw:g2'), null, '화면이 없는 추첨');
  const allowed = styleTargets(workspace);
  for (const [key, target] of targets) if (target) assert.ok(allowed.has(target.id), `${key} → ${target.id}`);
  const id = (key) => targets.get(key)?.id;
  assert.deepEqual([id('roulette'), id('roulette:w1'), id('draw:g1'), id('pick:d1'), id('quizSet:z1'), id('teamVote'), id('poll:p1'), id('qa:a1'), id('survey:s1')], ['roulette', 'roulette:w1', 'd2', 'd1', 'quizSet:z1', 'teamVote', 'p1', 'a1', 's1']);
  assert.deepEqual(targets.get('quizSet:z1').scene, { type: 'quiz', id: 'q2', title: '둘째', options: ['가', '나'], typed: false, quiz: { setId: 'z1', title: '오전 퀴즈', total: 2 } }, '첫 문제로 보여 준다');
  assert.deepEqual(targets.get('teamVote').scene.options, ['한 팀', '두 팀']);
  assert.deepEqual([targets.get('poll:p1').scene.ranking, targets.get('roulette').scene.title], [true, '']);
});
