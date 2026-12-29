'use strict';

// 당첨된 사람의 휴대폰에 뜨는 축하 창과 룰렛의 결과 창(owner 2026-12-29). 누구의 것을 내보내는지는 서버 시험(server-draw-win)이, 실제 휴대폰에서
// 뜨고 닫히는 것은 브라우저 점검(web-hanwool-audit)이 본다. 여기서는 언제 읽고, 무엇을 한 번만 띄우는지를 본다.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadWebModule, readWeb } = require('./helpers/web-module.cjs');

const EVENT = 'app/event/[slug]';
const MIN = 60 * 1000;
const NOW = Date.parse('2026-12-29T14:00:00+09:00');

/** 휴대폰 하나: 저장소를 주고 모듈을 새로 연다(새로 고침 = 같은 저장소로 다시 열기). */
function phone(store) {
  globalThis.window = {
    localStorage: store === null
      ? { getItem() { throw new Error('막힘'); }, setItem() { throw new Error('막힘'); } }
      : { getItem: (key) => (key in store ? store[key] : null), setItem: (key, value) => { store[key] = String(value); } },
  };
  return loadWebModule('lib/attendee-wins.ts');
}
const reward = (id, minutesAgo, extra = {}) => ({ id, participantId: 'me', name: '1등 노트북', status: 'READY', at: 'x', draw: { name: '경품 추첨', place: '1등', prize: '노트북', at: new Date(NOW - minutesAgo * MIN).toISOString() }, ...extra });

test('the ticket is read again only when a named winner changes', () => {
  const { drawMark } = phone({});
  const program = (winners) => [{ id: 'p', winners }];
  const hidden = { name: '', identityHidden: true, luckyNumber: 7 }, cell = { name: '', revealPending: true }, a = { name: '가온', company: '한울' }, b = { name: '나래', company: '한울' };
  for (const nobody of [undefined, null, [], program([]), program([hidden]), program([cell]), [{ id: 'p' }], ['x']]) assert.equal(drawMark(nobody), '', 'nothing to read before a name is out');
  assert.notEqual(drawMark(program([a])), '');
  assert.equal(drawMark(program([a, hidden])), drawMark(program([a])), 'a number that was just called does not make every phone read twice');
  assert.notEqual(drawMark(program([b])), drawMark(program([a])), 'cancelled and drawn again: the same count, another person');
});

test('only a drawn prize that can be collected is celebrated, one at a time, first drawn first', () => {
  const { drawWins, winToShow } = phone({});
  const wins = drawWins([
    reward('late', 1), reward('early', 5), reward('gone', 3, { status: 'CANCELLED' }), reward('handed', 3, { status: 'RECEIVED' }),
    { ...reward('wheel', 2), draw: undefined }, null, { draw: {} },
  ]);
  assert.deepEqual(wins.map((win) => win.id), ['early', 'late'], 'cancelled, already collected and roulette prizes stay out');
  assert.deepEqual({ ...wins[0], at: 0 }, { id: 'early', name: '경품 추첨', place: '1등', prize: '노트북', at: 0 });
  assert.equal(winToShow(wins, []).id, 'early');
  assert.equal(winToShow(wins, ['early']).id, 'late', 'the next one comes when the first is closed');
  assert.equal(winToShow(wins, ['early', 'late']), null);
  assert.deepEqual(drawWins(undefined), []);
});

test('a prize is celebrated once on a phone, and an old one never on a phone that opens the event for the first time', () => {
  const store = {};
  let lib = phone(store);
  const [old, fresh] = lib.drawWins([reward('old', 90), reward('fresh', 2)]);
  assert.equal(lib.seenWins('e'), null, 'a phone that has not opened this event');
  let seen = lib.startSeen('e', [old, fresh], NOW);
  assert.equal(lib.winToShow([old, fresh], seen).id, 'fresh', 'called a moment ago and only now opening the page');
  seen = lib.rememberWin('e', 'fresh');
  assert.equal(lib.winToShow([old, fresh], seen), null);
  lib = phone(store);
  assert.equal(lib.winToShow([old, fresh], lib.seenWins('e')), null, 'a reload does not bring it back');
  assert.equal(lib.seenWins('other'), null, 'another event keeps its own');

  // 추첨 전에 한 번 연 휴대폰은 한참 뒤에 다시 열어도 그사이의 당첨을 축하한다.
  const away = {};
  phone(away).startSeen('e', [], NOW - 300 * MIN);
  lib = phone(away);
  assert.equal(lib.winToShow([old], lib.seenWins('e')).id, 'old');

  // 두 탭: 한쪽에서 닫은 것을 다른 쪽이 지우지 않는다.
  const first = phone(store), second = phone(store);
  first.rememberWin('e', 'one'); second.rememberWin('e', 'two');
  assert.deepEqual(phone(store).seenWins('e').slice(-2), ['one', 'two']);
});

test('a phone that cannot keep anything does not celebrate the same prize at every reload', () => {
  const lib = phone(null);
  const [fresh] = lib.drawWins([reward('fresh', 2)]);
  assert.equal(lib.winToShow([fresh], lib.seenWins('e') ?? lib.startSeen('e', [fresh], NOW)), null, 'already won when the page opened');
  const [next] = lib.drawWins([reward('next', 0)]);
  assert.equal(lib.winToShow([fresh, next], lib.seenWins('e')).id, 'next', 'won while the page is open');
  assert.equal(lib.winToShow([fresh, next], lib.rememberWin('e', 'next')), null);
});

test('the phones make no second poll: one public read feeds the live line and the window', () => {
  const line = readWeb(`${EVENT}/AttendeeSpotlight.tsx`), win = readWeb(`${EVENT}/DrawWin.tsx`);
  assert.equal((line.match(/fetch\(/gu) ?? []).length, 1);
  assert.doesNotMatch(win, /[^A-Za-z]fetch\(|setInterval/u, 'the window reads the ticket through the shared helper, on a signal');
  assert.match(line, /last && !again && last\.ticket === ticket && last\.mark === mark \? last : \{ ticket, mark, now \}/u);
  assert.match(win, /if \(!pulse\?\.ticket \|\| !pulse\.mark\) \{/u, 'no ticket or no named winner: nothing is read');
  assert.match(win, /AFTER_SCREEN_MS = 2000/u, 'the venue screen says the name first');
  // 하던 일이 있는 신청·도착 화면만 빼고 어디서나 뜬다. 티켓 화면에도 뜬다.
  assert.match(line, /const WIN_SCREENS = \[\.\.\.SCREENS, "\/program", "\/ticket"\];/u);
  assert.match(line, /shown=\{rest !== null && WIN_SCREENS\.includes\(rest\)\}/u);
});

test('the window is closed on purpose only, and can always be closed', () => {
  const view = readWeb(`${EVENT}/ui/ResultWindow.tsx`), css = readWeb(`${EVENT}/ui/ResultWindow.module.css`);
  assert.match(view, /축하합니다!/u); assert.match(view, /아쉽지만 다음 기회에/u);
  assert.match(view, /경품 지급 데스크에서 티켓 QR을 보여 주세요\./u);
  assert.match(view, /result\.prize \|\| "당첨되었습니다"/u, 'a draw without prizes says only that it was won');
  assert.match(view, /<dialog ref=\{box\} tabIndex=\{-1\} className=\{styles\.window\}[^>]*onClose=\{onClose\}/u);
  assert.doesNotMatch(view, /<dialog[^>]*onClick/u, 'it opens by itself: a press outside must not throw it away');
  assert.match(view, /box\.current\.showModal\(\); box\.current\.focus\(/u, 'typing or a space bar must not press its button');
  // 뜨는 0.5초 동안만 눌리지 않는다. 애니메이션이 그 상태를 남기면(both·forwards) 끝내 닫히지 않는다.
  const settle = /animation: [^;]*settle ([^;,]*);/u.exec(css);
  assert.ok(settle, 'the window ignores a finger that was already on its way');
  assert.doesNotMatch(settle[1], /both|forwards|infinite/u);
  assert.match(css, /@keyframes settle \{ from, to \{ pointer-events: none; \} \}/u);
  // 움직임을 줄인 휴대폰: 떨어지는 움직임은 허락한 휴대폰에만 있다.
  const moving = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)'));
  assert.match(moving, /animation: fall/u);
  assert.doesNotMatch(css.slice(0, css.indexOf('@media (prefers-reduced-motion: no-preference)')), /animation/u);
  assert.match(css, /\.main \{ min-height: calc\(var\(--s7\) \+ var\(--s2\)\)/u); assert.match(css, /\.plain \{ min-height: var\(--s7\)/u);
});

test('the roulette tells its result after the wheel has stopped, and only for the spin just made', () => {
  const home = readWeb(`${EVENT}/home/HomeShell.tsx`);
  assert.equal((home.match(/setTold\(result\)/gu) ?? []).length, 1, 'said in one place: when the spin ends');
  const finish = home.slice(home.indexOf('function finishSpin('), home.indexOf('async function spin()'));
  assert.match(finish, /setTold\(result\);/u);
  assert.match(home, /<ResultWindow result=\{told\.noReward \? null : \{ from: title, prize: told\.label \}\}/u);
});
