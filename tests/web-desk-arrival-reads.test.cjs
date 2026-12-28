'use strict';
// 안내판 QR로 도착을 알린 사람의 목록은 어느 행사, 어느 담당으로 읽은 것인지 늘 표시를 달고 있어야 한다.
// 스탭 화면은 그 표시가 지금 화면과 같을 때만 「건넸어요 · 입장」과 명찰 자동 출력을 연다. 서버 답에는 그 표시가 없으므로
// 여기서는 손으로 만든 목록이 아니라 서버가 실제로 만드는 답을 넣어 본다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { loadWebModule } = require('./helpers/web-module.cjs');
const { deskArrivalView, recordArrival } = require('../server/arrivals');

const webRequire = createRequire(path.join(__dirname, '../apps/web/package.json'));
const React = webRequire('react');
const { parseHTML } = webRequire('linkedom');

const desk = { id: 'd1', name: '정문', action: 'IN', open: true, nametag: true };
function serverAnswer() {
  const workspace = { participants: [{ id: 'p1', name: '강수아', company: '다온', status: 'APPROVED', inside: false }], checks: [], arrivals: [], desks: [desk] };
  recordArrival(workspace, { participantId: 'p1', deskId: 'd1', source: 'SELF', now: new Date().toISOString() });
  return { eventName: '행사', stage: 'LIVE', canApprove: true, canReadmit: true, ...deskArrivalView(workspace, desk) };
}

test('읽어 온 목록에는 어느 행사, 어느 담당으로 읽었는지가 붙는다', async () => {
  const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
  const keep = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  const asked = [];
  const nothing = () => null;
  const { useDeskArrivals } = loadWebModule('app/staff/DeskArrivals.tsx', {
    react: React, 'react/jsx-runtime': webRequire('react/jsx-runtime'),
    '../ui/ProductButton': { __esModule: true, default: nothing }, '../ui/NameTagPrint': { __esModule: true, default: nothing },
    './desk-arrivals.module.css': { __esModule: true, default: {} },
    '../../lib/operator-context': { abandonOperatorAttempt() {}, operatorFetch: async (url) => { asked.push(url); return { ok: true, status: 200, json: async () => serverAnswer() }; } },
    '../../lib/live-changes': { useLiveReload() {} }, '../../lib/operator-receipts': { forgetOperatorReceipt() {} },
    '../../lib/command-id': { randomCommandId: () => 'cmd' }, './desk-shortcuts': { useDeskShortcuts() {} },
  });
  const seen = { current: null };
  const Probe = ({ assignment }) => { seen.current = useDeskArrivals('event-1', 'd1', assignment, true); return null; };
  const root = webRequire('react-dom/client').createRoot(document.body.appendChild(document.createElement('div')));
  const settle = () => React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  try {
    await React.act(async () => { root.render(React.createElement(Probe, { assignment: 'a1' })); }); await settle();
    assert.equal(seen.current.view.arrivals[0].name, '강수아');
    assert.deepEqual([seen.current.view.eventId, seen.current.view.assignmentId], ['event-1', 'a1']);
    await React.act(async () => { root.render(React.createElement(Probe, { assignment: 'a2' })); }); await settle();
    assert.equal(seen.current.view.assignmentId, 'a2', '담당이 바뀌면 바뀐 담당으로 다시 읽은 목록이다');
    assert.match(asked.at(-1), /assignmentId=a2$/);
  } finally {
    await React.act(async () => { root.unmount(); });
    Object.assign(globalThis, keep);
  }
});

test('입장 단추를 여는 조건은 그 표시를 지금 화면과 견준다', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../apps/web/app/staff/StaffEventWork.tsx'), 'utf8');
  assert.match(screen, /arrivals\.view\.eventId === targetEventId && \(arrivals\.view\.assignmentId \?\? ""\) === arrivalAssignment/);
});
