'use strict';

// 라이브 화면(owner 2026-12-30: "2번으로 하자"): 「이벤트 진행」의 버튼으로 여는 새 창에서 모든 TV에 지금 나오는 것을 본다.
// 그 창에서 TV를 더하고 지우고, 만들어 둔 것을 띄우고 내린다(owner 2026-12-31). 어떤 화면을 보이고 무엇이라고 적는지,
// 화면마다 무엇을 누를 수 있는지, 창 크기에 맞춰 몇 칸으로 놓는지.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const events = path.join(__dirname, '../apps/web/app/console/events/[id]');
const read = (file) => fs.readFileSync(path.join(events, file), 'utf8').replace(/\r\n/g, '\n');
const { EVENT, loadWebModule } = require('./helpers/web-module.cjs');
const { WALL_GAP, WALL_WORDS, lowerHere, pressWords, putWords, wallCards, wallLayout, wallPresses, wallTvs } = loadWebModule(`${EVENT}/tvs/tv-wall-model.ts`);
const { parseScreensView } = loadWebModule(`${EVENT}/programs/screens-model.ts`);

const tv = (id, name, content, state = 'connected', extra = {}) => ({ id, name, content, revision: 1, generation: 1, presence: { state, connected: state === 'connected', lastSeenAt: null, lastTransport: null }, ...extra });
const view = (screens, main = {}, names = {}, stage = 'LIVE') => parseScreensView({ screens, main: { connected: false, lastSeenAt: null, display: { type: 'idle' }, ...main }, names, event: { name: '행사', slug: 's', stage } });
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
  // 행사가 끝나면 TV에는 띄워 둔 것 대신 끝났다는 안내가 나온다.
  for (const stage of ['ENDED', 'ARCHIVED']) assert.deepEqual(said(view([tv('a', '무대 TV', { kind: 'timetable' }), tv('b', '로비 TV', { kind: 'welcome' }, 'lost')], {}, {}, stage)), ['무대 TV · 행사가 종료되었습니다', '로비 TV · 연결 끊김']);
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

/** 화면 하나에서 누를 수 있는 것: 「보이는 버튼 / ⋯ 안의 것들」. */
const presses = (item, ended = false) => { const { shown, more } = wallPresses(item, ended); return [shown, more].map((side) => side.map((one) => pressWords(one, item)).join('·')).join(' / '); };
const seen = '2026-12-30T00:00:00.000Z', poll = { kind: 'program', display: { type: 'poll', moduleId: 'm1' } }, notice = { kind: 'program', display: { type: 'notice', noticeId: 'n1' } };

test('화면마다 지금 할 일 하나는 버튼으로, 나머지는 ⋯ 안에 둔다', () => {
  const one = (content, state) => wallTvs(view([tv('a', '무대 TV', content, state)]))[0];
  assert.equal(presses(one({ kind: 'welcome' })), '화면에 띄우기 / TV 고치기·TV 지우기');
  assert.equal(presses(one(poll)), '계속 진행 / 다른 것 띄우기·내리기·TV 고치기·TV 지우기');
  assert.equal(presses(one({ kind: 'quiz' })), '계속 진행 / 다른 것 띄우기·내리기·TV 고치기·TV 지우기', '진행 중인 퀴즈');
  for (const content of [notice, { kind: 'program', display: { type: 'photo' } }, { kind: 'checkins', deskId: 'all' }]) assert.equal(presses(one(content)), '내리기 / 다른 것 띄우기·TV 고치기·TV 지우기', JSON.stringify(content));
  // 꺼진 TV: 다른 TV로 바꾸는 것이 먼저다. 미리 띄워 두거나 내리는 것도 할 수 있다.
  assert.equal(presses(one(poll, 'lost')), '다른 TV로 바꾸기 / 다른 것 띄우기·내리기·TV 고치기·TV 지우기');
  assert.equal(presses(one({ kind: 'welcome' }, 'never')), 'TV 연결하기 / 화면에 띄우기·TV 고치기·TV 지우기');
  // 끝난 행사에는 새로 띄울 수 없고, 치우는 것만 남는다.
  assert.equal(presses(one(poll), true), 'TV 지우기 / ');
  // 행사 대형 화면은 연결하고 지우는 TV가 아니다.
  const main = (extra) => wallTvs(view([], { connected: true, lastSeenAt: seen, ...extra }))[0];
  assert.equal(presses(main({})), '화면에 띄우기 / ');
  assert.equal(presses(main({ display: { type: 'poll', moduleId: 'm1' } })), '계속 진행 / 다른 것 띄우기·내리기');
  assert.equal(presses(main({ connected: false, display: { type: 'poll', moduleId: 'm1' } })), '내리기·다른 것 띄우기 / ', '닫힌 대형 화면에 남은 것은 내린다. 나머지가 하나뿐이면 ⋯에 숨기지 않는다');
  assert.equal(presses(main({}), true), ' / ');
});

test('방금 연결한 TV는 켜질 때까지 끊겼다고 하지 않는다', () => {
  const all = view([tv('a', '무대 TV', { kind: 'welcome' }, 'never'), tv('b', '로비 TV', { kind: 'welcome' }, 'never'), tv('c', '입구 TV', { kind: 'welcome' })]);
  const [a, b, c] = wallTvs(all, ['a', 'c']);
  assert.deepEqual([a.state, a.now, a.why, a.on], ['soon', '연결하는 중', 'TV에서 여는 중입니다', false]);
  assert.deepEqual([b.state, b.now], ['never', '연결 끊김']);
  assert.equal(c.state, 'on', '이미 켜졌으면 나오는 것을 말한다');
  assert.equal(presses(a), '화면에 띄우기 / TV 고치기·TV 지우기');
});

test('띄우기 전에 지금 나오는 것이 어떻게 되는지 말한다', () => {
  const names = { notices: [{ id: 'n1', title: '점심 식사 안내' }], modules: [{ id: 'm1', title: '점심 투표' }] };
  const one = (content, state, main) => wallTvs(view([tv('a', '무대 TV', content, state)], main, names)).at(-1);
  assert.equal(putWords(one({ kind: 'welcome' })), '');
  assert.equal(putWords(one(poll)), '지금 나오는 「점심 투표」를 내리고 띄웁니다.');
  assert.equal(putWords(one(notice), true), '지금 나오는 공지와 차례로 나옵니다.');
  assert.equal(putWords(one(poll, 'lost')), '지금 나오는 「점심 투표」를 내리고 띄웁니다. TV가 꺼져 있습니다. 다시 켜지면 바로 나옵니다.');
  assert.equal(putWords(one({ kind: 'welcome' }, 'never')), '아직 TV를 연결하지 않았습니다. 연결하면 바로 나옵니다.');
  assert.equal(putWords(one({ kind: 'follow' }, 'connected', { display: poll.display })), '이 TV에만 띄웁니다. 행사 대형 화면은 그대로입니다.');
});

test('공지사항·사진·입장·퇴장 고객은 TV 목록만으로 내린다', () => {
  const names = { notices: [{ id: 'n1', title: '점심 식사 안내' }] };
  const lower = (content, extra, main) => { const all = view([tv('a', '로비 TV', content, 'connected', extra)], main, names); return lowerHere(wallTvs(all).at(-1), all.screens[0]); };
  const base = (content) => [{ command: 'screen.content.set', payload: { targets: ['a'], expected: {}, content } }];
  assert.deepEqual(lower(notice, { baseContent: { kind: 'timetable' } }), { steps: base({ kind: 'base' }), sub: '로비 TV에는 일정표가 다시 나옵니다. 참가자 휴대폰의 공지사항에는 그대로 남습니다.' });
  assert.deepEqual(lower({ kind: 'checkins', deskId: 'all' }, { baseContent: { kind: 'checkins', deskId: 'all' }, usualContent: { kind: 'welcome' } }), { steps: base({ kind: 'base', of: 'checkins' }), sub: '로비 TV에는 환영 화면이 다시 나옵니다.' });
  // 행사 대형 화면을 따라 나오는 TV의 것은 행사 대형 화면에서 내린다: 함께 내려간다고 말한다.
  assert.deepEqual(lower({ kind: 'follow' }, {}, { display: notice.display }), { steps: [{ command: 'display.set', payload: { type: 'idle' } }], sub: '행사 대형 화면과 같은 것이 나오는 TV입니다. 행사 대형 화면에서도 내려갑니다.' });
  const main = view([], { connected: true, lastSeenAt: seen, display: notice.display }, names);
  assert.deepEqual(lowerHere(wallTvs(main)[0], undefined).steps, [{ command: 'display.set', payload: { type: 'idle' } }]);
});

test('「무엇을 띄울까요?」에는 TV에 띄울 수 있는 것만 놓는다', () => {
  const card = (key, extra = {}) => ({ key, kind: 'poll', state: 'ready', tv: true, ...extra });
  const cards = [card('a'), card('b', { state: 'done' }), card('c', { tv: false }), card('d', { kind: 'roulette' }), card('e', { kind: 'roulette', state: 'done' })];
  assert.deepEqual(wallCards(cards).map((item) => item.key), ['a', 'b', 'd'], '끝난 투표는 결과를 띄우고, 끝난 룰렛은 띄우면 다시 열리므로 뺀다');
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

test('메뉴 없이 뜨는 창이고, 바꿀 수 있는 사람에게만 버튼이 보이고, 띄우고 내리는 일은 콘솔과 같은 창을 쓴다', () => {
  const wall = read('tvs/TvWall.tsx');
  assert.match(wall, /const canEdit = view\?\.canEdit === true && stage !== "ARCHIVED"/u, '권한은 서버가 목록과 함께 알려 준다');
  assert.match(wall, /const canAdd = canEdit && !ended;/u, '끝난 행사에는 TV를 새로 연결할 수 없다');
  assert.match(wall, /\{canEdit \? <Presses /u);
  assert.match(wall, /variant=\{wall\.length \? "secondary" : "primary"\}[^\n]*data-wall-add/u, '주황 버튼은 TV가 한 대도 없을 때의 「TV 추가」뿐이다');
  assert.ok(wall.indexOf('<WallFlow') > wall.indexOf('</main>'), '창은 어두운 바탕 밖에 그린다');
  for (const notice of ['<OrganizationContextNotice', '<OperatorReceiptRecovery', '<DialogsHeldContext.Provider value={organization.changed}>']) assert.ok(wall.includes(notice), `메뉴 틀 밖이라 스스로 둔다: ${notice}`);
  const flow = read('tvs/WallFlow.tsx');
  for (const piece of ['<ConnectTv', '<TvEdit', '<EventFlow', '<PutStep', '<EntryScreenFlow']) assert.ok(flow.includes(piece), `${piece}: 콘솔과 같은 조각`);
  assert.doesNotMatch(flow, /fetch\(|\/commands/u, '서버에는 콘솔과 같은 길로만 보낸다');
  assert.match(flow, /window\.open\(`\/console\/events\/\$\{encodeURIComponent\(eventId\)\}\/rewards`, "_blank"/u, '경품 지급은 새 탭: 켜 둔 창이 다른 화면으로 바뀌지 않는다');
  assert.match(wall, /useScreenWakeLock\(true\)/u, '켜 두는 동안 화면이 저절로 꺼지지 않는다');
  assert.match(wall, /tv\.on \? <ScreenFrame/u, '끊긴 TV의 화면은 읽지 않는다');
  assert.match(wall, /role="status"/u);
  assert.match(wall, /SESSION_EXPIRED_EVENT, toLogin/u, '메뉴 틀 밖이라 로그인이 끝난 신호를 스스로 듣는다');
  const link = read('tvs/OpenTvWall.tsx');
  assert.match(link, /window\.open\(href, name, "popup,/u);
  assert.match(link, /target=\{name\}/u);
  assert.match(link, /\(새 창\)/u);
  assert.match(read('live-board/LiveBoardWorkspace.tsx'), /wallTvs\(tvs\.view\)\.length > 0 \|\| \(canManage && stage !== "ENDED" && cards\.length > 0\)/u, 'TV가 없어도 더할 수 있는 사람에게는 보이고, 만든 이벤트도 없는 첫 화면에는 두지 않는다');
  assert.match(fs.readFileSync(path.join(__dirname, '../apps/web/app/console/ConsoleShell.tsx'), 'utf8'), /TV_WALL_PATH\.test\(pathname\)\) return <>\{children\}<\/>/u);
});
