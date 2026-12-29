'use strict';

// Multi-org messaging display contract: the current org's scoped
// integrations are the display authority. The process-shared /api/health
// messaging state belongs to the legacy org deployment and must never read
// as a new org's connection; health.verification is likewise server-global.

const { test } = require('node:test');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const { loadWebModule, EVENT } = require('./helpers/web-module.cjs');
const { messageFacts } = require('./helpers/message-facts.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

const STATE = read('server/state.js');
const PANELS = read('apps/web/app/console/team/OperationsPanels.tsx');
const MESSAGES = readMessageWorkspaceSource();
const { parseOrgIntegrations } = loadWebModule(`${EVENT}/messages/shared/message-model.ts`);
const { sendMode, emptyAnswers } = loadWebModule(`${EVENT}/messages/send/send-model.ts`);

test('server keeps provider credentials on the legacy org only', () => {
  assert.match(
    STATE,
    /function integrationsForOrg\(orgId\)[\s\S]*?LEGACY_ORG_ID[\s\S]*?activeMessagingState\(env\)/,
    'legacy org reports the configured server provider state'
  );
  assert.match(
    STATE,
    /\{ connected: false, sender: null, orgIsolated: true \}/,
    'new orgs report disconnected with no inheritance'
  );
  const scoped = STATE.match(/integrations: integrationsForOrg\(org\.orgId\)/g) ?? [];
  assert.ok(scoped.length >= 3, `directory, full, and scoped bootstraps carry per-org integrations (found ${scoped.length})`);
});

test('health stays a process-shared liveness signal, not an org truth', () => {
  const health = read('server/fastify/health.ts');
  assert.match(health, /getMessaging: \(\) =>/, 'messaging health is an injected process value');
  assert.match(health, /getVerificationMode: \(\) =>/, 'verification health is an injected process value');
  const server = read('server/server.js');
  assert.match(server, /getMessaging: \(\) => \(\{\s*\n?\s*connected: messagingStatus\(\)\.connected/, 'health wires the legacy deployment status');
});

test('team panel sources messaging display from the current-org directory', () => {
  assert.match(PANELS, /consoleFetch\("\/api\/console\/directory"/, 'directory is the org authority read');
  assert.match(PANELS, /dirData\?\.directory/, 'directory payload is read defensively');
  assert.match(PANELS, /dir\.integrations/, 'integrations come from the directory, not health');
  assert.match(PANELS, /문자·알림톡\(현재 조직\)/, 'messaging row names its org scope');
  assert.match(PANELS, /현재 조직의 연동 상태를 확인할 수 없습니다/, 'directory failure degrades explicitly');
  assert.doesNotMatch(PANELS, /health\.messaging \? `연결됨/, 'legacy health state never renders as the org connection');
  assert.match(PANELS, /참가자 인증번호 발송 \(모든 조직 공통\)/, 'verification row names its global scope');
  assert.match(PANELS, /consoleFetch\("\/api\/bootstrap"/, 'organization-wide audit context read is kept');
  // 2026-12-28 owner: 솔라피 API 키를 화면에서 입력한다 — only for the owner of the service organization.
  assert.match(PANELS, /directory\?\.role === "AGENCY" && !directory\.orgIsolated\s*\? <MessagingConnection/, 'the connection is typed in here');
  assert.doesNotMatch(PANELS, /method: "POST"/, 'panels stay read-only: no org settings writes');
});

test('own-org send queue comes from owner-only diagnostics, never the global health count', () => {
  assert.doesNotMatch(PANELS, /healthData\.outboxPending/, 'removed global health count is never read');
  assert.doesNotMatch(PANELS, /health\.outboxPending/, 'removed global health count is never rendered');
  assert.match(PANELS, /viewerRole === "AGENCY"/, 'diagnostics is attempted for the AGENCY viewer only');
  assert.match(PANELS, /await fetch\("\/api\/diagnostics", \{ cache: "no-store" \}\)/, 'diagnostics uses a fenced plain fetch, never the drift-marking guarded transport');
  assert.doesNotMatch(PANELS, /consoleFetch\("\/api\/diagnostics"/, 'diagnostics denials cannot lock the screen as context drift');
  assert.match(PANELS, /diagData\?\.outboxPending/, 'only the own-org pending count renders');
  assert.match(PANELS, /현재 조직 발송 대기/, 'queue row names its own-org scope');
  assert.match(PANELS, /소유자에게만 제공됩니다/, 'non-owners get an explicit unprovided state, not a global substitute');
  assert.match(PANELS, /확인할 수 없습니다/, 'owner-side denial or failure stays explicitly unknown');
});

test('messages read the scoped org integrations, never health', () => {
  assert.doesNotMatch(MESSAGES, /fetch\([^)]*\/api\/health/iu, 'no health read on this screen');
  assert.match(MESSAGES, /const scopedIntegrations = parseOrgIntegrations\(bootstrap\.integrations\)/, 'only the scoped state says whether sending is connected');
  assert.match(MESSAGES, /consoleFetch\("\/api\/auth\/me"/, 'the role is read again with the event, never cached globally');
  assert.doesNotMatch(MESSAGES, /^let (cached|global|current)Role/m, 'no module-level role cache');
});

test('without a connection nothing goes out now, and a new organization can only leave practice records', () => {
  const mode = (integrations, answers) => { const { practice, forced, auto } = sendMode({ ...emptyAnswers(), ...answers }, messageFacts({ integrations, schedule: { eligibleForAuto: true, workerStarted: true, autoConfigured: true } })); return { practice, forced, auto }; };
  const off = { connected: false, provider: '' }, fresh = { ...off, orgIsolated: true };
  const now = { when: 'now', practice: false }, later = { when: 'date', practice: false };
  assert.deepEqual(mode(off, now), { practice: true, forced: true, auto: false }, 'V3.3 결정 2: no immediate real send without a connection');
  assert.deepEqual(mode(off, later), { practice: false, forced: false, auto: false }, 'a reservation may wait for the connection and a press');
  for (const answers of [now, later]) assert.deepEqual(mode(fresh, answers), { practice: true, forced: true, auto: false }, 'a new organization has nothing to send with');
  assert.deepEqual(mode({ orgIsolated: true }, now), { practice: false, forced: false, auto: false }, 'a connected new organization is like any other');
  assert.deepEqual(mode({}, { when: 'date', practice: null }), { practice: false, forced: false, auto: true });
});

test('parseOrgIntegrations treats unknown shapes as disconnected', () => {
  assert.deepEqual(
    parseOrgIntegrations({ connected: true, sender: '010-1234-5678', provider: 'solapi', alimtalkReady: true }),
    { connected: true, sender: '010-1234-5678', provider: 'solapi', orgIsolated: false }
  );
  assert.deepEqual(
    parseOrgIntegrations({ connected: false, sender: null }),
    { connected: false, sender: '', provider: '', orgIsolated: false }
  );
  assert.deepEqual(
    parseOrgIntegrations({ connected: false, sender: null, orgIsolated: true }),
    { connected: false, sender: '', provider: '', orgIsolated: true }
  );
  assert.deepEqual(parseOrgIntegrations(null), { connected: false, sender: '', provider: '', orgIsolated: false });
  assert.deepEqual(parseOrgIntegrations('solapi'), { connected: false, sender: '', provider: '', orgIsolated: false });
  assert.deepEqual(parseOrgIntegrations([]), { connected: false, sender: '', provider: '', orgIsolated: false });
  // A truthy non-true connected never upgrades the display.
  assert.equal(parseOrgIntegrations({ connected: 'yes' }).connected, false);
});
