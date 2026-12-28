'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('../apps/web/node_modules/typescript');

const read = (file) => fs.readFileSync(path.join(__dirname, '../apps/web/app/staff', file), 'utf8').replace(/\r\n/g, '\n');
const work = read('StaffEventWork.tsx');
const js = (source, module) => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module } }).outputText;
const rules = {};
vm.runInNewContext(js(read('scan-resend.ts'), ts.ModuleKind.CommonJS), { exports: rules });
const submitSource = work.slice(work.indexOf('async function submitTicket'), work.indexOf('async function onScan'));

function desk(answer) {
  const clock = { now: 1000 }, calls = [], results = [], abandoned = [], forgotten = [], timeouts = [];
  const sandbox = {
    ...rules, Date: { now: () => clock.now }, result: { kind: 'idle' },
    assignment: { id: 'a' }, activeScope: { eventId: 'e' }, activeTask: 'desk', deskId: 'd', boothId: '',
    selectedDesk: { name: '본관', action: 'IN' }, selectedBooth: null, deskParticipants: [], deskMode: 'desk',
    scanBusyRef: { current: false }, pendingScanRef: { current: null }, pendingScanIdRef: { current: new Map() },
    receiptRefreshRef: { current: false }, rewardRequestRef: { current: null },
    scanFocusAtSubmitRef: {}, scanEditAtSubmitRef: {}, scanEditRevisionRef: { current: 0 },
    ready: true, submitting: false, writeLocked: false, document: { activeElement: null }, AbortController,
    window: { setTimeout: (work, wait) => { timeouts.push(wait); return timeouts.length; }, clearTimeout: () => {} },
    randomCommandId: () => `command-${calls.length + 1}`, ADMISSION_HOLD_CODES: [], alreadyInDetails: () => ({}), alreadyOutDetails: () => ({}),
    setResult: (next) => { sandbox.result = next; results.push(next); }, addDeviceCheck: () => [], load: async () => true,
    rewardEnabled: false, directory: {}, autoPrintRef: { current: false }, printedParticipantsRef: { current: new Set() },
    abandonOperatorAttempt: (id) => abandoned.push(id), forgetOperatorReceipt: (id) => forgotten.push(id),
    operatorFetch: async (url, options) => { const body = JSON.parse(options.body); calls.push(body); return answer(calls.length, body); },
  };
  for (const name of ['setSubmitting', 'setTicketCopyNotice', 'clearRewardPanel', 'setLastScannedTicket', 'setLastScan', 'setTicket', 'setManualQuery',
    'setPrintJob', 'setScannerNotice', 'setHanded', 'setDeviceChecks', 'setSessionExpired']) sandbox[name] = () => {};
  vm.createContext(sandbox);
  vm.runInContext(js(submitSource), sandbox);
  return { sandbox, clock, calls, results, abandoned, forgotten, timeouts, last: () => results.at(-1) };
}
const refuse = (status, code) => ({ ok: false, status, json: async () => ({ error: '거절', code }) });
const admit = (body) => ({ ok: true, status: 200, json: async () => ({ id: 'p', name: '참가자', action: 'IN', checkId: body.commandId }) });
const lost = () => { throw new TypeError('Failed to fetch'); };

test('the waits grow, then stop at two minutes', () => {
  assert.deepEqual([1, 2, 3, 9].map((sends) => rules.scanResendDelay(sends, 0)), [1200, 2400, 4800, 4800]);
  assert.equal(rules.scanResendDelay(30, rules.SCAN_RESEND_LIMIT_MS - 4800), 4800);
  assert.equal(rules.scanResendDelay(30, rules.SCAN_RESEND_LIMIT_MS - 4799), null);
  assert.equal(rules.scanResendDelay(1, -1), null, 'a clock moved back never extends the window');
  assert.deepEqual([1, 2, 3, 9].map(rules.scanAnswerMs), [6000, 9000, 12000, 12000]);
  assert.deepEqual([500, 502, 503, 504, 408, 425, 429].map(rules.resendableStatus), Array(7).fill(true));
  assert.deepEqual([400, 401, 403, 404, 409, 422].map(rules.resendableStatus), Array(6).fill(false));
});

test('a lost scan goes out again with the very same request and finishes once', async () => {
  const run = desk((count, body) => (count === 1 ? lost() : count === 2 ? refuse(503) : admit(body)));
  await run.sandbox.submitTicket('T-1');
  assert.equal(run.last().resendIn, 1200); assert.equal(run.last().resent, false);
  run.clock.now += 1200; run.sandbox.resendScan(); await new Promise(setImmediate);
  assert.equal(run.last().resendIn, 2400); assert.equal(run.last().resent, true, 'the failure sound is not repeated');
  run.clock.now += 2400; run.sandbox.resendScan(); await new Promise(setImmediate);
  assert.equal(run.last().kind, 'ok');
  assert.equal(run.calls.length, 3);
  assert.deepEqual(run.calls[1], run.calls[0]); assert.deepEqual(run.calls[2], run.calls[0]);
  assert.equal(run.sandbox.pendingScanRef.current, null);
  run.sandbox.resendScan(); await new Promise(setImmediate);
  assert.equal(run.calls.length, 3, 'nothing is left to send');
});

test('someone admitted at another laptop meanwhile ends as already entered, not as unknown', async () => {
  for (const [code, field] of [['ALREADY_CHECKED_IN', 'alreadyIn'], ['ALREADY_CHECKED_OUT', 'alreadyOut']]) {
    const run = desk((count) => (count === 1 ? lost() : refuse(409, code)));
    await run.sandbox.submitTicket('T-1');
    run.sandbox.resendScan(); await new Promise(setImmediate);
    assert.equal(run.last()[field], true); assert.equal(run.last().uncertain, false);
    assert.equal(run.sandbox.pendingScanRef.current, null, 'the desk is free for the next person');
    assert.deepEqual(run.abandoned, ['command-1']); assert.deepEqual(run.forgotten, ['command-1']);
  }
});

test('an ordinary refusal after a lost answer stops the automatic sends and keeps the request', async () => {
  for (const status of [401, 403, 409]) {
    const run = desk((count) => (count === 1 ? lost() : refuse(status)));
    await run.sandbox.submitTicket('T-1');
    run.sandbox.resendScan(); await new Promise(setImmediate);
    assert.equal(run.last().uncertain, true); assert.equal(run.last().resendIn, null);
    assert.ok(run.sandbox.pendingScanRef.current);
  }
});

test('a laptop that slept past the limit asks the operator instead of admitting someone late', async () => {
  const run = desk((count, body) => (count === 1 ? lost() : admit(body)));
  await run.sandbox.submitTicket('T-1');
  run.clock.now += 3600000; run.sandbox.resendScan(); await new Promise(setImmediate);
  assert.equal(run.calls.length, 1); assert.equal(run.last().resendIn, null); assert.equal(run.last().uncertain, true);
  await run.sandbox.submitTicket('T-1', true);
  assert.deepEqual(run.calls[1], run.calls[0], 'the operator can still confirm the same request');
});

test('the screen sends only while nothing else holds it, and at once when the device is back online', () => {
  assert.match(work, /<ScanResend key=\{`resend-\$\{resultSeq\}`\} wait=\{scanResendWait\} paused=\{writeLocked \|\| submitting \|\| scanStatusChecking\}/);
  const component = work.slice(work.indexOf('function ScanResend('), work.indexOf('// `embedded` is the console'));
  assert.match(component, /if \(paused\) return;/); assert.match(component, /addEventListener\("online", send\)/); assert.match(component, /removeEventListener\("online", send\)/);
});
