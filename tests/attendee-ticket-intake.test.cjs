'use strict';

// Behavior of the tab/URL/storage steps that 참가자 홈 and 참여하기 share
// (lib/attendee-ticket-intake). The real intake, identity and storage modules
// run over a fake window; only the browser boundary (location, history,
// sessionStorage, fetch) is synthetic. ticket/TicketView is a different
// contract and is not covered here.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const WEB = path.join(__dirname, '..', 'apps/web');
const ts = createRequire(path.join(WEB, 'package.json'))('typescript');

function world({ url = '/event/synthetic/home', storageBlocked = false, quotaBlocked = false } = {}) {
  const store = new Map();
  const replaced = [];
  const [pathname, search = ''] = url.split('?');
  const window = {
    location: { pathname, search: search ? `?${search}` : '', hash: '#top' },
    history: { replaceState: (_s, _t, next) => { replaced.push(next); const q = next.split('?')[1] ?? ''; window.location.search = q ? `?${q.split('#')[0]}` : ''; } },
    sessionStorage: {
      getItem: (k) => { if (storageBlocked) throw new Error('blocked'); return store.get(k) ?? null; },
      setItem: (k, v) => { if (storageBlocked || (quotaBlocked && !k.endsWith('.probe'))) throw new Error('blocked'); store.set(k, v); },
      removeItem: (k) => { if (storageBlocked) throw new Error('blocked'); store.delete(k); },
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  const sandbox = { window, URLSearchParams, encodeURIComponent };
  vm.createContext(sandbox);
  const modules = new Map();
  function load(name) {
    if (modules.has(name)) return modules.get(name);
    const exports = {};
    modules.set(name, exports);
    const out = ts.transpileModule(fs.readFileSync(path.join(WEB, `lib/${name}.ts`), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInContext(`(function(exports, require){${out}\n})`, sandbox)(exports, (spec) => load(spec.replace('./', '')));
    return exports;
  }
  return { window, store, replaced, intake: load('attendee-ticket-intake'), identity: load('attendee-ticket-identity'), storage: load('attendee-ticket-storage'), sandbox };
}

test('a ticket in the link is consumed once: kept in this tab, removed from the address, other params kept', () => {
  const w = world({ url: '/event/synthetic/home?ticket=bearer-link&view=guide&session=1&ticket-error=1' });
  w.identity.markTicketRejected('synthetic');
  w.replaced.length = 0;
  w.window.location.search = '?ticket=bearer-link&view=guide&session=1&ticket-error=1';
  const result = w.intake.consumeTicketIntake('synthetic', 'stale-ref');
  assert.deepEqual({ ...result }, { ticket: 'bearer-link', allowSession: false, storageUsable: true });
  assert.equal(w.storage.readStoredTicket('synthetic'), 'bearer-link');
  assert.equal(w.identity.isTicketRejected('synthetic'), false, 'a fresh link clears an earlier rejection');
  assert.deepEqual(w.replaced, ['/event/synthetic/home?view=guide#top']);
  assert.equal(w.window.location.search, '?view=guide');
});

test('without a link the bearer comes from the tab session, then the screen ref, then storage', () => {
  const w = world();
  w.storage.storeTicket('synthetic', 'bearer-stored');
  assert.equal(w.intake.consumeTicketIntake('synthetic', '').ticket, 'bearer-stored');
  assert.equal(w.intake.consumeTicketIntake('synthetic', 'bearer-ref').ticket, 'bearer-ref', 'screen ref outranks storage');
  w.identity.allowSessionForTab('synthetic', 'bearer-session');
  assert.equal(w.intake.consumeTicketIntake('synthetic', 'bearer-ref').ticket, 'bearer-session', 'the tab session outranks the screen ref');
  assert.equal(world().intake.consumeTicketIntake('synthetic', '').ticket, '', 'nothing known sends no bearer');
});

test('a rejected visit sends the sentinel bearer and never replays another stored or session ticket', () => {
  for (const mark of ['query', 'storage']) {
    const w = world({ url: `/event/synthetic/home${mark === 'query' ? '?ticket-error=1' : ''}` });
    w.storage.storeTicket('synthetic', 'bearer-stored');
    w.identity.allowSessionForTab('synthetic', 'bearer-session');
    if (mark === 'storage') w.store.set('eventouch.ticket-rejected.synthetic', '1');
    const result = w.intake.consumeTicketIntake('synthetic', 'bearer-ref');
    assert.equal(result.ticket, w.identity.REJECTED_TICKET_BEARER, mark);
    assert.equal(result.allowSession, false);
  }
});

test('an explicit ?session=1 sends no bearer, asks for the verified session and beats a rejection marker', () => {
  const w = world({ url: '/event/synthetic/home?session=1&ticket-error=1' });
  w.storage.storeTicket('synthetic', 'bearer-stored');
  const result = w.intake.consumeTicketIntake('synthetic', 'bearer-ref');
  assert.deepEqual({ ...result }, { ticket: '', allowSession: true, storageUsable: true });
  assert.deepEqual(w.replaced, [], 'the session query stays until the read is settled');
});

test('blocked storage is reported and never throws; the in-memory ref still wins over nothing', () => {
  const w = world({ storageBlocked: true });
  const result = w.intake.consumeTicketIntake('synthetic', 'bearer-ref');
  assert.deepEqual({ ...result }, { ticket: 'bearer-ref', allowSession: false, storageUsable: false });
});

test('fetchAttendeeTicket: bearer header and same-origin only when there is something to send', async () => {
  const w = world();
  const calls = [];
  w.sandbox.fetch = async (url, init) => { calls.push({ url, init }); return { status: 200, json: async () => ({ ok: true }) }; };
  const signal = new AbortController().signal;
  const fetchTicket = vm.runInContext('(async (intake, ...a) => intake.fetchAttendeeTicket(...a))', w.sandbox);
  const withTicket = await fetchTicket(w.intake, 'a b', { ticket: 'bearer', allowSession: false, storageUsable: false, signal });
  assert.equal(calls[0].url, '/api/public/events/a%20b/ticket');
  assert.equal(calls[0].init.headers.authorization, 'Bearer bearer');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.signal, signal);
  assert.equal(withTicket.res.status, 200);
  assert.deepEqual({ ...withTicket.data }, { ok: true });
  await fetchTicket(w.intake, 'x', { ticket: '', allowSession: true, storageUsable: false, signal });
  assert.equal('headers' in calls[1].init, false, 'a session read sends no authorization header');
  assert.equal(calls[1].init.credentials, 'same-origin');
  await fetchTicket(w.intake, 'x', { ticket: '', allowSession: false, storageUsable: true, signal });
  assert.equal(calls[2].init.credentials, 'same-origin');
  await fetchTicket(w.intake, 'x', { ticket: '', allowSession: false, storageUsable: false, signal });
  assert.equal(calls[3].init.credentials, 'omit', 'no ticket, no session, no storage: no credentials leave the browser');
  assert.equal('headers' in calls[3].init, false);
  w.sandbox.fetch = async () => ({ status: 502, json: async () => { throw new Error('not json'); } });
  const broken = await fetchTicket(w.intake, 'x', { ticket: 'b', allowSession: false, storageUsable: true, signal });
  assert.equal(broken.data, null, 'an unreadable body is null, the status still reaches the caller');
  assert.equal(broken.res.status, 502);
});

test('tabTicket and readTabTicket: this tab\'s own ticket, read without changing what is kept', async () => {
  const w = world();
  assert.equal(w.intake.tabTicket('synthetic'), '');
  w.storage.storeTicket('synthetic', 'bearer');
  assert.equal(w.intake.tabTicket('synthetic'), 'bearer');
  const calls = [];
  w.sandbox.fetch = async (url, init) => { calls.push([url, init.headers.authorization]); return { status: 404, json: async () => ({}) }; };
  const read = vm.runInContext('(async (intake, ...a) => intake.readTabTicket(...a))', w.sandbox);
  const { res } = await read(w.intake, 'synthetic', 'bearer', new AbortController().signal);
  assert.deepEqual([calls, res.status], [[['/api/public/events/synthetic/ticket', 'Bearer bearer']], 404]);
  assert.equal(w.intake.tabTicket('synthetic'), 'bearer', 'a refusal here is not this reader\'s to act on');
  w.identity.markTicketRejected('synthetic');
  assert.equal(w.intake.tabTicket('synthetic'), '', 'a refused ticket is not sent again');
});

test('forgetRefusedTicket drops the stored bearer and marks the visit rejected (a dropped connection must not call it)', () => {
  const w = world();
  w.storage.storeTicket('synthetic', 'bearer');
  w.identity.allowSessionForTab('synthetic', 'bearer');
  w.intake.forgetRefusedTicket('synthetic');
  assert.equal(w.storage.readStoredTicket('synthetic'), '');
  assert.equal(w.identity.isTicketRejected('synthetic'), true);
  assert.equal(w.identity.getAllowedTicketForTab('synthetic'), '');
  assert.match(w.window.location.search, /ticket-error=1/);
});

test('settleVerifiedTicket keeps the verified bearer in storage and drops the tab-session copy', () => {
  const w = world();
  w.identity.markTicketRejected('synthetic');
  w.identity.allowSessionForTab('synthetic', 'old');
  w.intake.settleVerifiedTicket('synthetic', { ticket: 'bearer', resolvedTicket: 'bearer', allowSession: false, storageUsable: true });
  assert.equal(w.storage.readStoredTicket('synthetic'), 'bearer');
  assert.equal(w.identity.isTicketRejected('synthetic'), false);
  assert.equal(w.identity.getAllowedTicketForTab('synthetic'), '');
});

test('settleVerifiedTicket falls back to tab memory when storage refuses the bearer', () => {
  const w = world({ quotaBlocked: true });
  w.intake.settleVerifiedTicket('synthetic', { ticket: 'bearer', resolvedTicket: 'bearer', allowSession: false, storageUsable: true });
  assert.equal(w.storage.readStoredTicket('synthetic'), '');
  assert.equal(w.identity.getAllowedTicketForTab('synthetic'), 'bearer');
});

test('a session read adopts the server-resolved ticket and tidies session and ticket-error from the address', () => {
  const w = world({ url: '/event/synthetic/home?session=1&ticket-error=1&view=guide' });
  w.intake.settleVerifiedTicket('synthetic', { ticket: '', resolvedTicket: 'bearer-from-session', allowSession: true, storageUsable: true });
  assert.deepEqual(w.replaced, ['/event/synthetic/home?view=guide#top']);
  assert.equal(w.storage.readStoredTicket('synthetic'), 'bearer-from-session');
});

test('no ticket sent and none resolved marks the visit rejected so a reload does not pick another session', () => {
  const w = world();
  w.intake.settleVerifiedTicket('synthetic', { ticket: '', resolvedTicket: '', allowSession: false, storageUsable: true });
  assert.equal(w.identity.isTicketRejected('synthetic'), true);
  const kept = world();
  kept.intake.settleVerifiedTicket('synthetic', { ticket: 'bearer', resolvedTicket: '', allowSession: false, storageUsable: true });
  assert.equal(kept.identity.isTicketRejected('synthetic'), false, 'a sent bearer that resolves to nothing is the caller\'s 404 path, not a marker here');
});

test('the shared intake is used by home and engage only; the credentials never reach logs or the DOM', () => {
  const source = fs.readFileSync(path.join(WEB, 'lib/attendee-ticket-intake.ts'), 'utf8');
  assert.doesNotMatch(source, /console\./);
  for (const file of ['app/event/[slug]/home/HomeShell.tsx', 'app/event/[slug]/engage/EngageClient.tsx']) {
    assert.match(fs.readFileSync(path.join(WEB, file), 'utf8'), /consumeTicketIntake\(slug, ticketRef\.current\)/, file);
  }
});
