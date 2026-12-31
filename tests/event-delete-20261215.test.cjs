'use strict';
// 행사 삭제 (소유자 2026-12-15): 조직 관리자만, 행사 이름을 그대로 입력해야 지운다. 딸린 표는 외래 키 CASCADE로 지워진다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('server deletes only for the organization admin, only with the exact event name, in one transaction', () => {
  const state = read('server/state.js');
  const body = state.slice(state.indexOf('async function deleteEvent('), state.indexOf('return { loadBootstrap'));
  assert.match(body, /database\.transaction\(/u);
  assert.match(body, /requireEventInOrg\(client, id, org\.orgId, \{ lock: true \}\)/u);
  assert.match(body, /if \(org\.role !== 'AGENCY'\) throw rejected\(403/u);
  assert.match(body, /if \(!confirmName \|\| confirmName !== name\) throw rejected\(400, '행사 이름을 정확히 입력하세요', 'confirmName'\)/u);
  assert.match(body, /DELETE FROM events WHERE id = \$1/u);
  assert.ok(body.indexOf("org.role !== 'AGENCY'") < body.indexOf('DELETE FROM events'), 'checks come before the delete');
});

test('the route is a POST with a body and removes file bodies after the commit', () => {
  const api = read('server/api.js');
  assert.match(api, /parts\[3\] === 'delete' && req\.method === 'POST'/u);
  assert.match(api, /state\.deleteEvent\(account, decodedSegment\(parts\[2\]\), body\)[\s\S]{0,200}files\.removeObjects\(result\.storageKeys\)/u);
});

test('every event-owned table cascades with the event', () => {
  const migrations = fs.readdirSync(path.join(__dirname, '../server/migrations')).map((file) => read(`server/migrations/${file}`)).join('\n');
  for (const table of ['event_workspaces', 'tickets', 'checkin_records', 'memberships', 'invitations', 'command_receipts', 'stored_files', 'message_outbox']) {
    assert.match(migrations, new RegExp(`${table}[\\s\\S]*?REFERENCES events\\(id\\) ON DELETE CASCADE`, 'u'), table);
  }
});

test('행사 지우기는 기관 관리자에게만 보이고, 행사 이름을 그대로 적어야 눌린다', () => {
  const settings = read('apps/web/app/console/events/[id]/settings/SettingsWorkspace.tsx');
  const steps = read('apps/web/app/console/events/[id]/settings/BasicsSteps.tsx');
  assert.match(settings, /agency=\{model\.role === "AGENCY"\}/u);
  assert.match(steps, /link=\{agency \? \{ label: "행사 지우기", /u);
  const ask = steps.slice(steps.indexOf('if (at.at === "delete")'));
  assert.match(ask, /danger: true/u);
  assert.match(ask, /const match = at\.typed\.trim\(\) !== "" && at\.typed\.trim\(\) === now\.name\.trim\(\);/u);
  assert.match(ask, /disabled: !match/u, 'the button waits for the typed name');
});
