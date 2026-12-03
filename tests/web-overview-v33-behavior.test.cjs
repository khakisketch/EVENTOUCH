'use strict';

// V3.3 U3 (2026-12-02): rendered behaviour of the overview's task rows and schedule. Source regexes pin the wiring elsewhere
// (web-event-overview-priority); this file renders the real components server-side and reads the markup.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const ts = webRequire('typescript');
const React = webRequire('react');
const { renderToStaticMarkup } = webRequire('react-dom/server');
const consoleDir = path.join(__dirname, '../apps/web/app/console');
const eventDir = path.join(consoleDir, 'events/[id]');

const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  cache.set(file, mod.exports);
  const localRequire = (name) => {
    if (name.endsWith('.module.css')) return { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) };
    if (name.endsWith('/ProductLink')) return { __esModule: true, default: ({ href, children, variant, ...props }) => React.createElement('a', { ...props, href, 'data-variant': variant }, children) };
    if (name.endsWith('/ConsoleSection')) {
      return { __esModule: true, default: ({ title, action, children }) => React.createElement('section', null, React.createElement('h2', null, title), action, children) };
    }
    if (name.endsWith('/ConsoleIcons')) return new Proxy({}, { get: (_, key) => () => React.createElement('svg', { 'data-icon': String(key) }) });
    if (name.startsWith('.')) {
      const base = path.resolve(path.dirname(file), name);
      const target = ['.tsx', '.ts'].map((ext) => base + ext).find((candidate) => fs.existsSync(candidate));
      if (target) return load(target);
    }
    return webRequire(name);
  };
  new Function('require', 'module', 'exports', output)(localRequire, mod, mod.exports);
  cache.set(file, mod.exports);
  return mod.exports;
}

const Queue = load(path.join(consoleDir, 'console-ui/ConsoleTaskQueue.tsx')).default;
const Schedule = load(path.join(eventDir, 'OverviewSchedule.tsx')).default;

const task = (key, count = '2명') => ({ key, title: `${key} 업무`, count, hint: `${key} 판단`, action: '열기', href: `/console/events/e1/${key}` });
const renderQueue = (items, extra = {}) => renderToStaticMarkup(React.createElement(Queue, { items, label: '지금 할 일', variant: 'rows', ...extra }));
const rowKeys = (html) => [...html.matchAll(/data-task="([^"]+)"/g)].map((match) => match[1]);

test('rows: icon, name, one judgment line, count and chevron are one link to the same destination', () => {
  const html = renderQueue([task('approval', '2명')]);
  assert.match(html, /<a [^>]*class="row"[^>]*href="\/console\/events\/e1\/approval"|<a [^>]*href="\/console\/events\/e1\/approval"[^>]*class="row"/);
  assert.match(html, /<span class="rowName">approval 업무<\/span><span class="rowNote">approval 판단<\/span>/);
  assert.match(html, /<span class="rowCount"><strong>2<\/strong><span>명<\/span><\/span>/);
  assert.equal((html.match(/data-variant="primary"/g) || []).length, 0, 'the overview rows are never a primary action');
  assert.equal((html.match(/<button/g) || []).length, 0, 'no fold button for one task');
});

test('rows: every count is a number and a unit in one format; a leading word stays in the name only, and no count draws no count', () => {
  assert.match(renderQueue([task('qa', '질문 2개')]), /<span class="rowCount"><span class="sr-only">질문 <\/span><strong>2<\/strong><span>개<\/span><\/span>/);
  assert.match(renderQueue([task('message-attention', '1건')]), /<span class="rowCount"><strong>1<\/strong><span>건<\/span><\/span>/);
  assert.doesNotMatch(renderQueue([task('message-attention', null)]), /rowCount/);
});

test('fold: more than three ordinary tasks show three and fold the rest behind one aria-expanded button', () => {
  const items = [task('approval'), task('waitlist-review'), task('qa'), task('photo'), task('post')];
  const html = renderQueue(items);
  assert.deepEqual(rowKeys(html), ['approval', 'waitlist-review', 'qa']);
  assert.match(html, /<button type="button" class="more" aria-expanded="false" aria-controls="[^"]+">나머지 2개 보기/);
});

test('fold: exactly three ordinary tasks do not fold', () => {
  const html = renderQueue([task('approval'), task('waitlist-review'), task('qa')]);
  assert.deepEqual(rowKeys(html), ['approval', 'waitlist-review', 'qa']);
  assert.doesNotMatch(html, /<button/);
});

test('fold: the never-fold keys stay in place, are not counted, and never hide behind the button', () => {
  const items = [task('cancellation-review'), task('approval'), task('waitlist-review'), task('message-attention'), task('qa'), task('photo'), task('reward-attention')];
  const html = renderQueue(items);
  // 4 ordinary (approval, waitlist, qa, photo): photo folds; the three never-fold rows keep their original positions.
  assert.deepEqual(rowKeys(html), ['cancellation-review', 'approval', 'waitlist-review', 'message-attention', 'qa', 'reward-attention']);
  assert.match(html, /나머지 1개 보기/);
  assert.equal((html.match(/data-attention=""/g) || []).length, 3);
});

test('fold: only never-fold tasks never produce a fold button, however many there are', () => {
  const html = renderQueue([task('cancellation-review'), task('message-attention'), task('reward-attention')]);
  assert.equal(rowKeys(html).length, 3);
  assert.doesNotMatch(html, /<button/);
});

test('partial data: a notice sits beside known rows, replaces the all-clear when nothing is known, and an empty list says so', () => {
  const notice = '일부 업무 자료를 확인할 수 없어 할 일을 모두 판단할 수 없습니다.';
  const withRows = renderQueue([task('approval')], { notice });
  assert.match(withRows, /data-task="approval"/);
  assert.match(withRows, new RegExp(`<p class="liveNotice"><span class="liveMark" aria-hidden="true">!</span>${notice}</p>`));
  const noRows = renderQueue([], { notice, empty: '지금 확인할 항목 없음' });
  assert.doesNotMatch(noRows, /지금 확인할 항목 없음/, 'a read failure never shows the green all-clear');
  assert.match(noRows, /liveNotice/);
  const clear = renderQueue([], { empty: '지금 확인할 항목 없음' });
  assert.match(clear, /<p class="empty" role="status">지금 확인할 항목 없음<\/p>/);
  assert.match(clear, /<div class="liveStatus" role="status"><\/div>/, 'the status slot stays rendered');
});

test('the default (ended-stage) queue is unchanged: the first task is the one primary action', () => {
  const html = renderToStaticMarkup(React.createElement(Queue, { items: [task('reports', null), task('approval')], label: '지금 할 일' }));
  assert.equal((html.match(/data-variant="primary"/g) || []).length, 1);
  assert.doesNotMatch(html, /class="rows"/);
});

const at = (date, clock) => new Date(`${date}T${clock}:00`);
const prog = (id, title, date, start, end, place = '') => ({ id, title, date, start, end, place, published: true });
const renderSchedule = (programs, now, eventDate) => renderToStaticMarkup(React.createElement(Schedule, {
  programs, eventDate, eventStart: '09:00', eventEnd: '17:00', now, title: '오늘의 일정', contentHref: '/console/events/e1/content',
}));

test('schedule today: chip, current band, only what is ahead, 진행 중 and 다음 marks, and the fold button counts every program', () => {
  const programs = [
    prog('a', '개회', '2026-12-02', '09:00', '09:20', '대강당'),
    prog('b', '기술 세션', '2026-12-02', '10:30', '11:30', '그랜드볼룸'),
    prog('c', '사례 발표', '2026-12-02', '10:40', '11:25', 'A실'),
    prog('d', '점심', '2026-12-02', '12:00', '13:00'),
    prog('e', '시상', '2026-12-02', '15:30', '16:00'),
    prog('f', '시간 미정 세션', '2026-12-02', '', ''),
  ];
  const html = renderSchedule(programs, at('2026-12-02', '10:50'), '2026-12-02');
  assert.equal((html.match(/class="chip"/g) || []).length, 1);
  assert.match(html, /<strong>12\.02<\/strong><small>오늘<\/small>/);
  assert.match(html, /role="radiogroup"[^>]*aria-label="일정 날짜"/);
  assert.match(html, /role="radio" aria-checked="true" tabindex="0" class="chip"/);
  assert.match(html, /현재 10:50 · 2개 일정 진행 중/);
  assert.equal((html.match(/data-status="current"/g) || []).length, 2);
  assert.equal((html.match(/class="state">진행 중</g) || []).length, 2);
  assert.equal((html.match(/data-next=""/g) || []).length, 1);
  assert.match(html, /<li class="row" data-status="upcoming" data-next=""[^>]*>[\s\S]*?점심/);
  // collapsed = what is still ahead, at most four; the finished 개회 is folded away, nothing is dropped from the full list
  assert.doesNotMatch(html, /개회/);
  assert.match(html, /6개 일정 모두 보기/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /<button type="button" class="tableButton" aria-pressed="false" aria-controls="[^"]+">/);
});

test('schedule: no current band, no 진행 중 mark and no current row on a day that is not today', () => {
  const programs = [prog('a', '개회', '2026-12-05', '10:00', '11:00', '대강당'), prog('b', '폐회', '2026-12-05', '16:00', '17:00')];
  const html = renderSchedule(programs, at('2026-12-02', '10:30'), '2026-12-05');
  assert.doesNotMatch(html, /class="band"|진행 중|data-status="current"/);
  assert.doesNotMatch(html, /class="caption"|D-3/, 'the selected date chip replaces the duplicate day caption');
  assert.match(html, /<strong>12\.05<\/strong>/);
  assert.match(html, /aria-label="12\.5 일정 2개"/);
  assert.match(html, /data-next=""/);
});

test('schedule: at most four date chips and a note with a link for the other days', () => {
  const dates = ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'];
  const html = renderSchedule(dates.map((date, index) => prog(`p${index}`, `세션${index}`, date, '10:00', '11:00')), at('2026-12-02', '09:00'), '2026-12-02');
  assert.equal((html.match(/class="chip"/g) || []).length, 4);
  assert.match(html, /다른 행사일 2일 더 있음 · <a [^>]*href="\/console\/events\/e1\/content"[^>]*>일정 관리에서 보기<\/a>/);
});

test('schedule: with no programs the empty hint and the add link stay, and there is no 시간표 button', () => {
  const html = renderSchedule([], at('2026-12-02', '09:00'), '2026-12-02');
  assert.match(html, /등록된 프로그램이 없습니다\. <a [^>]*href="\/console\/events\/e1\/content"[^>]*>일정 추가<\/a>/);
  assert.doesNotMatch(html, /tableButton|class="chip"/);
});

test('schedule: a program without a time is a row (시간 미정), never dropped', () => {
  const html = renderSchedule([prog('u', '미정 세션', '2026-12-05', '', '')], at('2026-12-02', '09:00'), '2026-12-05');
  assert.match(html, /<strong>시간 미정<\/strong>/);
  assert.match(html, /미정 세션/);
});

// ---- Interaction (client render in a linkedom document) ----
const { parseHTML } = require('node:module').createRequire(path.join(__dirname, '../package.json'))('linkedom');
const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, Event: window.Event });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = webRequire('react-dom/client');
const { act } = React;

async function mount(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(element); });
  return { container, root, render: (next) => act(async () => { root.render(next); }) };
}
const fire = (node, type, extra = {}) => act(async () => {
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, extra);
  node.dispatchEvent(event);
});
const queueEl = (items, extra = {}) => React.createElement(Queue, { items, label: '지금 할 일', variant: 'rows', ...extra });
const scheduleEl = (programs, now, eventDate) => React.createElement(Schedule, {
  programs, eventDate, eventStart: '09:00', eventEnd: '17:00', now, title: '행사 일정', contentHref: '/console/events/e1/content',
});

test('interaction: the fold button opens and closes the folded tasks and reports aria-expanded', async () => {
  const items = [task('approval'), task('waitlist-review'), task('qa'), task('photo'), task('post')];
  const view = await mount(queueEl(items));
  const keys = () => [...view.container.querySelectorAll('[data-task]')].map((li) => li.getAttribute('data-task'));
  const button = () => view.container.querySelector('button[aria-expanded]');
  assert.deepEqual(keys(), ['approval', 'waitlist-review', 'qa']);
  assert.equal(button().getAttribute('aria-expanded'), 'false');
  await fire(button(), 'click');
  assert.deepEqual(keys(), ['approval', 'waitlist-review', 'qa', 'photo', 'post']);
  assert.equal(button().getAttribute('aria-expanded'), 'true');
  assert.match(button().textContent, /간단히 보기/);
  assert.equal(button().getAttribute('aria-controls'), view.container.querySelector('ul').getAttribute('id'), 'the button controls the list');
  await fire(button(), 'click');
  assert.equal(keys().length, 3);
});

test('interaction: a refresh that handles the folded tasks removes the button and keeps the rest', async () => {
  const view = await mount(queueEl([task('approval'), task('waitlist-review'), task('qa'), task('photo')]));
  assert.ok(view.container.querySelector('button[aria-expanded]'));
  await view.render(queueEl([task('approval'), task('waitlist-review'), task('qa')]));
  assert.equal(view.container.querySelector('button[aria-expanded]'), null);
  assert.equal(view.container.querySelectorAll('[data-task]').length, 3);
});

const programs = [
  prog('a', '둘째 날 개회', '2026-12-03', '10:00', '11:00', '대강당'),
  prog('b', '첫날 개회', '2026-12-02', '10:00', '11:00', '대강당'),
  prog('c', '셋째 날 폐회', '2026-12-04', '16:00', '17:00'),
];

test('interaction: chips are a radio group: click and arrow keys pick one day, only the picked chip is a tab stop', async () => {
  const view = await mount(scheduleEl(programs, at('2026-12-02', '09:00'), '2026-12-02'));
  const radios = () => [...view.container.querySelectorAll('[role="radio"]')];
  const checked = () => radios().map((radio) => radio.getAttribute('aria-checked'));
  const titles = () => [...view.container.querySelectorAll('ol[aria-label] li')].map((li) => li.textContent);
  assert.deepEqual(checked(), ['true', 'false', 'false']);
  assert.deepEqual(radios().map((radio) => radio.getAttribute('tabindex')), ['0', '-1', '-1'], 'roving tabindex');
  assert.match(titles()[0], /첫날 개회/);
  await fire(radios()[0], 'keydown', { key: 'ArrowRight' });
  assert.deepEqual(checked(), ['false', 'true', 'false']);
  assert.match(titles()[0], /둘째 날 개회/);
  await fire(radios()[1], 'keydown', { key: 'End' });
  assert.deepEqual(checked(), ['false', 'false', 'true']);
  await fire(radios()[2], 'keydown', { key: 'ArrowRight' });
  assert.deepEqual(checked(), ['true', 'false', 'false'], 'the arrow wraps');
  await fire(radios()[1], 'click');
  assert.deepEqual(checked(), ['false', 'true', 'false']);
});

test('interaction: the picked day and the 시간표 view survive an auto refresh; a day that disappears falls back to the default', async () => {
  const view = await mount(scheduleEl(programs, at('2026-12-02', '09:00'), '2026-12-02'));
  const radios = () => [...view.container.querySelectorAll('[role="radio"]')];
  const table = () => view.container.querySelector('button[aria-pressed]');
  await fire(radios()[2], 'click');
  await view.render(scheduleEl(programs, at('2026-12-02', '09:05'), '2026-12-02'));
  assert.equal(radios()[2].getAttribute('aria-checked'), 'true', 'the picked day is kept after a refresh');
  await fire(table(), 'click');
  assert.equal(table().getAttribute('aria-pressed'), 'true');
  assert.equal(view.container.querySelectorAll('[role="radio"]').length, 0, 'the time view replaces the chips');
  assert.ok(view.container.querySelector('[data-track]'), 'the 시간표 view draws bars even for days that are not today');
  await view.render(scheduleEl(programs, at('2026-12-02', '09:01'), '2026-12-02'));
  assert.equal(table().getAttribute('aria-pressed'), 'true', 'the 시간표 view is kept after a refresh');
  await fire(table(), 'click');
  await view.render(scheduleEl(programs.filter((program) => program.date !== '2026-12-04'), at('2026-12-02', '09:02'), '2026-12-02'));
  assert.deepEqual([...view.container.querySelectorAll('[role="radio"]')].map((radio) => radio.getAttribute('aria-checked')), ['true', 'false'], 'the removed picked day falls back to today');
});

test('interaction: 시간표 draws bars for a day that is not today, the now line only on today, and the 시간 미정 note', async () => {
  const mixed = [...programs, prog('u', '미정 세션', '2026-12-03', '', '')];
  const view = await mount(scheduleEl(mixed, at('2026-12-02', '10:30'), '2026-12-02'));
  await fire(view.container.querySelector('button[aria-pressed]'), 'click');
  assert.equal(view.container.querySelectorAll('[data-track]').length, 3, 'a bar track per program day');
  assert.equal(view.container.querySelectorAll('li[class*="block"], li.block').length >= 3, true);
  assert.equal(view.container.querySelectorAll('.now').length, 1, 'one now line, on today only');
  assert.match(view.container.textContent, /시간 미정 1개 · 미정 세션/);
});

test('past program days still count: they take chips while there is room and the rest is told as other days', async () => {
  const many = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((date, index) => prog(`d${index}`, `세션${index}`, date, '10:00', '11:00'));
  const view = await mount(scheduleEl(many, at('2026-12-03', '09:00'), '2026-12-03'));
  const chips = [...view.container.querySelectorAll('[role="radio"]')].map((radio) => radio.querySelector('strong').textContent);
  assert.deepEqual(chips, ['12.02', '12.03', '12.04', '12.05'], 'the window starts at today and backs up over the latest finished day only to fill four');
  assert.match(view.container.textContent, /다른 행사일 2일 더 있음/);
  const done = await mount(scheduleEl(many.slice(0, 3), at('2026-12-09', '09:00'), '2026-12-02'));
  assert.equal(done.container.querySelectorAll('[role="radio"]').length, 3, 'an event that is over still shows its days');
});

test('nowItems snapshot: the task keys, their order and their destinations are the pre-V3.3 queue', () => {
  const source = fs.readFileSync(path.join(eventDir, 'EventOverview.tsx'), 'utf8');
  const block = source.slice(source.indexOf('const nowItems: NowItem[] = [];'), source.indexOf('const fieldOperationsLink'));
  const keys = [...block.matchAll(/key: "([a-z-]+)"/g)].map((match) => match[1]);
  assert.deepEqual(keys, ['cancellation-review', 'approval', 'waitlist-review', 'message-attention', 'reports', 'reward-waiting', 'reward-attention']);
  assert.match(block, /for \(const task of overview\.modulesAvailable \? overview\.participation\.tasks : \[\]\)/, 'participation tasks follow the message row and precede reports');
  assert.ok(block.indexOf('message-attention') < block.indexOf('overview.participation.tasks') && block.indexOf('overview.participation.tasks') < block.indexOf('"reports"'));
  const hrefs = [...block.matchAll(/href: (overview\.messageReviewIncomplete \? `[^`]*` : `[^`]*`|`[^`]*`)/g)].map((match) => match[1]);
  assert.deepEqual(hrefs, [
    '`${base}/participants?ticket=review`',
    '`${base}/participants?status=PENDING`',
    '`${base}/participants?status=WAITLIST`',
    'overview.messageReviewIncomplete ? `${base}/messages` : `${base}/messages?attention=1`',
    '`${base}/programs?review=${task.review}&from=overview`',
    '`${base}/reports`',
    '`${base}/rewards`',
    '`${base}/rewards`',
  ]);
  for (const condition of [
    'overview.participantsAvailable && overview.cancellationReview > 0 && !finished',
    'if (showApprovalAlert)',
    '(preparing || live) && overview.waitlistOpportunity',
    'overview.messageAttention > 0 || overview.messageReviewIncomplete',
    'currentStage === "ENDED"',
    'live && overview.rewardWaiting !== null && overview.rewardWaiting > 0',
    'overview.rewardAttention !== null && overview.rewardAttention > 0',
  ]) assert.ok(block.includes(condition), condition);
});
