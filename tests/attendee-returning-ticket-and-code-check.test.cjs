'use strict';

// UX flow improvements 4 and 5 (attendee): a returning browser leads with 내 티켓 열기, and the
// phone verification on the application keeps one primary action and checks a full code by itself.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRegisterSource } = require('./helpers/register-sources.cjs');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const web = path.resolve(__dirname, '../apps/web');
const ts = require(require.resolve('typescript', { paths: [web] }));
const read = (file) => fs.readFileSync(path.join(web, file), 'utf8');

function storageArea(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

function loadIdentity({ session = storageArea(), local = storageArea() } = {}) {
  const compile = (file) => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const storage = { exports: {} };
  const window = { sessionStorage: session, localStorage: local, location: { search: '', pathname: '/', hash: '' }, history: { replaceState() {} } };
  vm.runInNewContext(compile('lib/attendee-ticket-storage.ts'), { exports: storage.exports, window });
  const identity = {};
  vm.runInNewContext(compile('lib/attendee-ticket-identity.ts'), {
    exports: identity,
    window,
    URLSearchParams,
    require: (id) => { if (id === './attendee-ticket-storage') return storage.exports; throw new Error(`unexpected ${id}`); },
  });
  return { identity, session, local };
}

test('a browser that applied before leads with 내 티켓 열기 in a new tab, per event', () => {
  const { identity, local } = loadIdentity();
  assert.equal(identity.hasTicketInThisTab('alpha'), false, 'nothing known yet');
  identity.rememberApplied('alpha');
  assert.equal(identity.hasTicketInThisTab('alpha'), true, 'a fresh tab with the device flag');
  assert.equal(identity.hasTicketInThisTab('beta'), false, 'another event does not inherit it');
  assert.deepEqual([...local.map.entries()], [['eventouch.applied.alpha', '1']], 'only a flag is kept: no ticket, contact or name');
});

test('the device flag stops leading once the ticket is rejected or cannot be opened', () => {
  const { identity, local } = loadIdentity();
  identity.rememberApplied('alpha');
  identity.markTicketRejected('alpha');
  assert.equal(identity.hasTicketInThisTab('alpha'), false);
  assert.equal(local.map.size, 0, 'the next visit leads with the application again');

  identity.rememberApplied('alpha');
  identity.forgetApplied('alpha');
  assert.equal(identity.hasTicketInThisTab('alpha'), false);
});

test('blocked storage never throws and never invents a ticket', () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const { identity } = loadIdentity({ session: blocked, local: blocked });
  assert.doesNotThrow(() => { identity.rememberApplied('alpha'); identity.forgetApplied('alpha'); });
  assert.equal(identity.hasTicketInThisTab('alpha'), false);
});

test('the tab ticket still leads without the device flag', () => {
  const { identity } = loadIdentity({ session: storageArea({ 'eventouch.ticket.alpha': 'bearer' }) });
  assert.equal(identity.hasTicketInThisTab('alpha'), true);
});

test('signup and the ticket screen set the flag; a ticket that opens nothing clears it', () => {
  const register = readRegisterSource();
  assert.match(register, /rememberApplied\(slug\);/u);
  const view = read('app/event/[slug]/ticket/TicketView.tsx');
  assert.match(view, /storeTicket\(slug, resolvedTicket\);\s*rememberApplied\(slug\);/u);
  assert.match(view, /forgetApplied\(slug\);\s*setState\(\{ kind: "missing" \}\)/u);
  for (const file of ['app/event/[slug]/ticket/TicketView.tsx', 'app/event/[slug]/home/HomeShell.tsx', 'app/event/[slug]/engage/EngageClient.tsx']) {
    assert.doesNotMatch(read(file), /localStorage/u, `${file} keeps device storage inside the identity helper`);
  }
});

test('verification: the bottom bar leads (인증번호 받기 then 인증 확인), the panel keeps only quiet actions, six digits check themselves', () => {
  const source = readRegisterSource();
  // Six digits are sent once and move on by themselves; failure keeps the digits.
  assert.match(source, /if \(digits\.length === 6 && await app\.confirmCode\(digits\)\) goNext\(\);/u);
  assert.match(source, /async function confirmCode\(enteredCode: string\): Promise<boolean> \{\s*if \(verifying \|\| verificationBusyRef\.current\) return false;/u);
  const confirm = source.slice(source.indexOf('async function confirmCode'), source.indexOf('async function onSubmit'));
  assert.doesNotMatch(confirm, /setCode\(/u, 'a failed check never clears the digits');
});
