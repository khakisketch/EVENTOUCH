'use strict';

// Real attendance for draw fixtures: the listed participants are checked in
// through an entry desk scan (check.scan), so a draw pool is built from the
// same state a venue produces instead of injecting inside/everIn into the
// stored workspace. Uses its own gate manager and desk staff for the event.
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const h = require('./postgres-api-server.cjs');

async function admitPeople(api, eventId, people) {
  const key = crypto.randomUUID().replace(/-/g, '');
  const gate = `gate-manager-${key}`;
  const staff = `gate-staff-${key}`;
  await h.insertAccount(api.database, { id: gate, orgId: h.LEGACY_ORG, role: 'MANAGER', name: '입장 매니저', email: `${gate}@example.test` });
  await h.insertAccount(api.database, { id: staff, orgId: h.LEGACY_ORG, role: 'STAFF', name: '입장 스태프', email: `${staff}@example.test` });
  await h.insertMembership(api.database, gate, eventId, ['all']);
  const gateCookie = await h.sessionCookie(api, gate);
  const staffCookie = await h.sessionCookie(api, staff);
  const call = (cookie, command, payload, assignmentId) => h.requestJson(api.baseUrl, `/api/events/${eventId}/commands`, {
    method: 'POST', cookie, body: { commandId: crypto.randomUUID(), command, ...(assignmentId ? { assignmentId } : {}), payload },
  });
  const desk = await call(gateCookie, 'desk.save', { name: '입장 데스크', action: 'IN', mode: 'desk', open: true });
  assert.equal(desk.status, 201, JSON.stringify(desk.json));
  const assignmentId = `assignment-${key}`;
  await h.insertAssignment(api.database, { id: assignmentId, accountId: staff, eventId, type: 'DESK', targetId: desk.json.desk.id });
  for (const person of people) {
    const scanned = await call(staffCookie, 'check.scan', { deskId: desk.json.desk.id, ticket: person.ticket }, assignmentId);
    assert.equal(scanned.status, 200, JSON.stringify(scanned.json));
  }
}

module.exports = { admitPeople };
