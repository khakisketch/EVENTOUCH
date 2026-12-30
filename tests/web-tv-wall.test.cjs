'use strict';

// 라이브 화면(owner 2026-12-30: "2번으로 하자"): 「이벤트 진행」의 버튼으로 여는 새 창에서 모든 TV에 지금 나오는 것을 본다.
// 어떤 화면을 보이고 무엇이라고 적는지, 창 크기에 맞춰 몇 칸으로 놓는지, 그리고 보기만 하는 창이라는 것.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const events = path.join(__dirname, '../apps/web/app/console/events/[id]');
const read = (file) => fs.readFileSync(path.join(events, file), 'utf8').replace(/\r\n/g, '\n');
const { EVENT, loadWebModule } = require('./helpers/web-module.cjs');
const { WALL_GAP, WALL_WORDS, wallLayout, wallTvs } = loadWebModule(`${EVENT}/tvs/tv-wall-model.ts`);
const { parseScreensView } = loadWebModule(`${EVENT}/programs/screens-model.ts`);

const tv = (id, name, content, state = 'connected', extra = {}) => ({ id, name, content, revision: 1, generation: 1, presence: { state, connected: state === 'connected', lastSeenAt: null, lastTransport: null }, ...extra });
const view = (screens, main = {}, names = {}) => parseScreensView({ screens, main: { connected: false, lastSeenAt: null, display: { type: 'idle' }, ...main }, names, event: { name: '행사', slug: 's' } });
const said = (value) => wallTvs(value).map((item) => `${item.name} · ${item.now}`);

test('TV마다 지금 나오는 것을 만든 사람이 적은 이름으로 말하고, 꺼진 TV는 연결 끊김이라고 말한다', () => {
  const names = { notices: [{ id: 'n1', title: '점심 식사 안내' }], drawPrograms: [{ id: 'd1', name: '커피 추첨', moduleId: 'm1' }] };
  const all = view([
    tv('a', '무대 TV', { kind: 'program', display: { type: 'draw', programId: 'd1', moduleId: 'm1' } }), tv('b', '로비 TV', { kind: 'program', display: { type: 'notice', noticeId: 'n1' } }),
    tv('c', '입구 TV', { kind: 'attendance' }), tv('d', '강의실 TV', { kind: 'timetable' }, 'lost'), tv('e', '식당 TV', { kind: 'welcome' }, 'never'),
    tv('f', '치운 TV', { kind: 'welcome' }, 'revoked', { revokedAt: '2026-12-30T00:00:00.000Z' }),
  ], {}, names);
  assert.deepEqual(said(all), ['무대 TV · 커피 추첨', '로비 TV · 점심 식사 안내', '입구 TV · 입장 현황', '강의실 TV · 연결 끊김', '식당 TV · 연결 끊김'], '주소를 끊어 둔 TV는 쓰지 않는 것이라 빠진다');
  assert.deepEqual(wallTvs(all).filter((item) => !item.on).map((item) => item.why), ['TV가 꺼졌거나 인터넷이 끊겼습니다', '아직 TV를 연결하지 않았습니다']);
});

test('행사 대형 화면은 열려 있을 때, 또는 띄워 둔 것이 있는데 닫혔을 때만 나온다', () => {
  const names = { notices: [{ id: 'n1', title: '점심 식사 안내' }] }, notice = { type: 'notice', noticeId: 'n1' }, seen = '2026-12-30T00:00:00.000Z';
  assert.deepEqual(said(view([])), []);
  assert.deepEqual(said(view([], { connected: true, lastSeenAt: seen, display: notice }, names)), ['행사 대형 화면 · 점심 식사 안내']);
  assert.deepEqual(said(view([], { connected: true, lastSeenAt: seen, display: { ...notice, hidden: true } }, names)), ['행사 대형 화면 · 가려 둔 화면']);
  assert.deepEqual(said(view([], { connected: true, lastSeenAt: seen })), ['행사 대형 화면 · 기본 화면']);
  assert.deepEqual(said(view([], { lastSeenAt: seen, display: notice }, names)), ['행사 대형 화면 · 연결 끊김']);
  assert.deepEqual(said(view([], { lastSeenAt: seen })), [], '한 번 열어 보고 닫은 화면을 끊겼다고 하지 않는다');
  assert.deepEqual(said(view([], { display: notice }, names)), [], '아무도 연 적이 없는 화면도 마찬가지다');
  assert.deepEqual(said(view([tv('a', '복도 TV', { kind: 'follow' })], { display: notice }, names)), ['복도 TV · 점심 식사 안내'], '따라 나오는 TV에는 대형 화면에 띄운 것의 이름을 적는다');
});

test('모든 화면이 한 창에 들어가는 가장 큰 크기로 놓고, 너무 작아지면 아래로 넘겨 본다', () => {
  for (const [width, height] of [[1376, 800], [1856, 980], [656, 780], [960, 520], [358, 760], [780, 320]]) {
    let last = Infinity;
    for (let count = 1; count <= 16; count += 1) {
      const { columns, tile, scrolls } = wallLayout(count, width, height), rows = Math.ceil(count / columns), where = `${count}대 ${width}×${height}`;
      assert.ok(columns * tile + (columns - 1) * WALL_GAP <= width, `${where}: 옆으로 넘치지 않는다`);
      assert.ok(tile > 0 && columns <= count, where);
      if (scrolls) assert.ok(tile >= Math.min(300, width) - 1, `${where}: 넘겨 볼 때는 알아볼 수 있는 크기다`);
      else { assert.ok(rows * ((tile * 9) / 16 + WALL_WORDS) + (rows - 1) * WALL_GAP <= height, `${where}: 한 창에 들어간다`); assert.ok(tile <= last, `${where}: TV가 늘면 작아진다`); last = tile; }
    }
  }
  assert.equal(wallLayout(4, 1376, 800).columns, 2);
  assert.equal(wallLayout(2, 1376, 800).columns, 2);
  assert.equal(wallLayout(2, 656, 780).columns, 1, '콘솔 옆에 반만 열면 위아래로 놓는 쪽이 더 크다');
  assert.deepEqual(wallLayout(4, 358, 760), { columns: 1, tile: 358, scrolls: true }, '휴대폰에서는 한 줄에 하나씩');
  assert.equal(wallLayout(1, 358, 760).scrolls, false);
  for (const [width, height] of [[1376, 800], [0, 0]]) assert.ok(Object.values(wallLayout(0, width, height)).every((value) => Number.isFinite(Number(value))), 'TV가 없거나 아직 재기 전에도 숫자다');
});

test('보기만 하는 창이다: 명령을 보내지 않고, 메뉴 없이 뜨고, 다시 누르면 같은 창이 앞으로 온다', () => {
  const wall = read('tvs/TvWall.tsx');
  assert.doesNotMatch(wall, /useStepRunner|useRunCommand|\/commands|<button|ProductButton|onClick/u);
  assert.match(wall, /useScreenWakeLock\(true\)/u, '켜 두는 동안 화면이 저절로 꺼지지 않는다');
  assert.match(wall, /tv\.on \? <ScreenFrame/u, '끊긴 TV의 화면은 읽지 않는다');
  assert.match(wall, /role="status"/u);
  assert.match(wall, /SESSION_EXPIRED_EVENT, toLogin/u, '메뉴 틀 밖이라 로그인이 끝난 신호를 스스로 듣는다');
  const link = read('tvs/OpenTvWall.tsx');
  assert.match(link, /window\.open\(href, name, "popup,/u);
  assert.match(link, /target=\{name\}/u);
  assert.match(link, /\(새 창\)/u);
  assert.match(read('live-board/LiveBoardWorkspace.tsx'), /const wall = hasTvs \? <OpenTvWall/u, 'TV가 하나도 없으면 버튼을 두지 않는다');
  assert.match(fs.readFileSync(path.join(__dirname, '../apps/web/app/console/ConsoleShell.tsx'), 'utf8'), /TV_WALL_PATH\.test\(pathname\)\) return <>\{children\}<\/>/u);
});
