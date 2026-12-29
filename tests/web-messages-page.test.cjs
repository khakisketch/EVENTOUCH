'use strict';

// 「보낸 내역」 화면을 진짜 파일로 그려 놓고 본다: 누가 보낼 수 있는지, 주소로 부른 창이 한 번만 열리는지, 다시 읽지 못해도 읽어 둔 것이 남는지.
// 서버의 답은 bootstrap 모양 그대로 주고(message-facts), 요청은 하나도 나가지 않는다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { React, mountWeb } = require('./helpers/mount-web.cjs');
const { EVENT } = require('./helpers/web-module.cjs');
const { NOW, person, messageReads } = require('./helpers/message-facts.cjs');

const HOUR = 3_600_000, at = (ms) => new Date(NOW + ms).toISOString();
const stored = (id, title, more) => ({ id, title, channel: 'SMS', body: '안내입니다.', recipientIds: ['p1'], simulate: false, scheduled: '', scheduleMode: 'MANUAL', at: at(-HOUR), deliveries: [], ...more });
const MESSAGES = [stored('soon', '전날 안내', { status: 'SCHEDULED', scheduled: at(HOUR), scheduleMode: 'AUTO' }), stored('late', '당일 안내', { status: 'SCHEDULED', scheduled: at(-HOUR) }), stored('sent', '주차 안내', { status: 'SENT' })];
const MANAGER = { user: { id: 'u2', role: 'MANAGER' } };
const member = (write) => [{ accountId: 'u2', eventId: 'e1', ...(write ? { write } : {}) }];

async function open(event = {}, address = '') {
  const given = { event: { messages: MESSAGES, ...event }, status: 200 }, posts = [], moved = [];
  const consoleFetch = async (url, init) => {
    if (init?.method === 'POST') { posts.push(url); throw new Error('이 시험은 아무것도 보내지 않는다'); }
    const { meData, bootstrapData } = messageReads(given.event);
    return { ok: given.status === 200, status: given.status, json: async () => JSON.parse(JSON.stringify(url.includes('/bootstrap') ? bootstrapData : meData)) };
  };
  let ask;
  const app = await mountWeb(`${EVENT}/messages/MessagingWorkspace.tsx`, { eventId: 'e1' }, {
    'next/navigation': { useRouter: () => ({ push: (to) => moved.push(to) }), useSearchParams: () => new URLSearchParams(window.location.search), usePathname: () => window.location.pathname },
    '../../../../../lib/console-api': { consoleFetch, subscribeConsoleFreshness: (run) => { ask = run; return () => {}; } },
    '../../../../../../lib/console-api': { consoleFetch }, './console-api': { consoleFetch },
    '../../../../../lib/live-changes': { useLiveReload: () => {} },
    '../../../console-ui/ConsolePage': { __esModule: true, default: ({ headerActions, children }) => React.createElement('main', null, headerActions, children) },
    '../../event-files': { eventFileUrl: (_event, id) => `/files/${id}`, uploadEventFile: async () => { throw new Error('올리지 않는다'); } },
    '../../../../../../lib/operator-receipts': { manageOperatorReceipt: () => () => {}, forgetOperatorReceipt() {}, waitForOperatorReceiptIdle: async () => {} },
    '../../../../../../lib/use-event-receipts': { useEventReceipts: () => [] },
    '../../../../console-draft-guard': { useConsoleDraftGuard: () => {}, UNCONFIRMED_WRITE_CLOSE_MESSAGE: '' }, '../console-draft-guard': { useConsoleDraftGuard: () => {} },
  }, `/console/events/e1/messages${address}`);
  await app.settle();
  const line = (id) => app.press(app.box.querySelector(`#campaign-${id}`));
  return { ...app, given, posts, moved, line, reread: async () => { await app.act(() => ask()); await app.settle(); }, /** 떠 있는 창이 묻고 있는 것. 없으면 빈 글. */ shown: () => app.box.querySelector('[data-step-dialog]')?.getAttribute('data-step') ?? '', canSend: () => app.box.querySelector('[data-send-open]') !== null, can: () => WRITES.filter((word) => app.button(word)) };
}
const WRITES = ['지금 보내기', '예약 취소', '이 내용으로 새로 보내기', '다시 보내기', '보내기 취소'];

test('보낼 수 있는 계정에는 「메시지 보내기」가 있고, 줄을 누르면 지금 보내거나 취소할 수 있다', async () => {
  for (const event of [{}, { ...MANAGER, memberships: member() }, { ...MANAGER, memberships: member(['messages']) }]) {
    const app = await open(event);
    try {
      assert.equal(app.canSend(), true, JSON.stringify(event));
      await app.line('late');
      assert.deepEqual(app.can(), ['지금 보내기', '예약 취소']);
    } finally { await app.close(); }
  }
});

test('보관한 행사나 볼 수만 있는 계정에서는 읽기만 된다: 버튼이 없고, 주소로 불러도 보내기 창이 열리지 않는다', async () => {
  for (const [event, says] of [[{ event: { stage: 'ARCHIVED' } }, /보관한 행사라 볼 수만 있습니다/], [{ ...MANAGER, memberships: member([]) }, /이 계정은 볼 수만 있습니다\. 메시지를 보내려면/], [{ ...MANAGER, memberships: member(['participants']) }, /이 계정은 볼 수만 있습니다/]]) {
    for (const address of ['?send=1', '?copy=sent', '?edit=soon', '?to=p1']) {
      const app = await open(event, address);
      try {
        assert.match(app.says(), says);
        assert.deepEqual([app.canSend(), app.shown()], [false, ''], address);
        assert.equal(window.location.search, '', '주소에는 남지 않는다');
        for (const id of ['soon', 'late', 'sent']) {
          await app.line(id);
          assert.notEqual(app.shown(), '', '내용은 볼 수 있다');
          assert.deepEqual(app.can(), [], id);
          await app.press('닫기');
        }
      } finally { await app.close(); }
    }
  }
});

test('이 행사를 맡지 않은 계정에는 목록도 보이지 않는다', async () => {
  const app = await open({ ...MANAGER, memberships: [] });
  try {
    assert.match(app.says(), /운영 권한이 없습니다/);
    assert.equal(app.box.querySelectorAll('[data-history-row]').length, 0);
  } finally { await app.close(); }
});

test('주소로 부른 보내기는 한 번만 열리고 주소에서 지워진다. 보낼 수 없는 사람이면 까닭을 말한다', async () => {
  const app = await open({ people: [person('p1', '강수아'), person('p4', '오지후', { status: 'CANCELLED' })] }, '?send=1&to=p1');
  try {
    assert.equal(app.shown(), 'way');
    assert.equal(window.location.search, '');
    assert.equal(window.history.state?.__NA, true, '그사이 누른 메뉴가 사라지지 않는다');
    await app.press('닫기'); await app.reread();
    assert.equal(app.shown(), '', '다시 읽어도 또 열리지 않는다');
  } finally { await app.close(); }
  const some = await open({ people: [person('p1', '강수아'), person('p4', '오지후', { status: 'CANCELLED' })] }, '?send=1&to=p1,p4,gone');
  try {
    assert.equal(some.shown(), 'way');
    assert.match(some.says(), /명단에서 고른 강수아.*에게 보냅니다\. 신청을 취소했거나 명단에 없는 2명은 뺐습니다\./, '몇 명이 빠졌는지 말한다');
  } finally { await some.close(); }
  const none = await open({ people: [person('p4', '오지후', { status: 'CANCELLED' })] }, '?send=1&to=p4');
  try {
    assert.equal(none.shown(), '');
    assert.match(none.says(), /고른 사람에게는 보낼 수 없습니다/);
  } finally { await none.close(); }
});

test('「확인할 메시지만」에서 「모두 보기」를 누르면 전부 보이고 주소에도 남지 않는다', async () => {
  const app = await open({}, '?attention=1');
  const lines = () => [...app.box.querySelectorAll('[data-history-row]')].map((row) => row.id);
  try {
    assert.deepEqual(lines(), ['campaign-late']);
    await app.press('모두 보기');
    assert.deepEqual([lines().length, window.location.search, window.history.state?.__NA], [3, '', true]);
  } finally { await app.close(); }
});

test('다시 읽지 못하면 읽어 둔 목록을 남기고 옛 내용이라고 알리며, 처음부터 읽지 못했으면 다시 불러올 수 있다', async () => {
  const app = await open();
  try {
    app.given.status = 503; await app.reread();
    assert.equal(app.box.querySelectorAll('[data-history-row]').length, 3);
    assert.match(app.says(), /최신 내용을 불러오지 못했습니다/);
    app.given.status = 200; await app.press('다시 불러오기'); await app.settle();
    assert.doesNotMatch(app.says(), /최신 내용을 불러오지 못했습니다/);
  } finally { await app.close(); }
});

test('보내던 중에 행사를 보관하거나 권한이 없어지면, 열려 있던 창에서도 보낼 수 없다', async () => {
  const app = await open({ templates: [{ id: 'mine', name: '주차 안내', channel: 'SMS', body: '주차장이 바뀌었습니다.' }] }, '?send=1&template=mine');
  try {
    await app.press('[data-choice="approved"]'); await app.press('[data-choice="now"]');
    assert.equal(app.button('보내기').disabled, false);
    app.given.event = { ...app.given.event, event: { stage: 'ARCHIVED' } };
    await app.reread();
    assert.equal(app.button('보내기').disabled, true);
    assert.match(app.says(), /이 행사에서는 보낼 수 없습니다/);
    assert.deepEqual(app.posts, []);
  } finally { await app.close(); }
});
