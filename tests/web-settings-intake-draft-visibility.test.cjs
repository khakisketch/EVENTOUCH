'use strict';

// Intake must not overclaim publicity: DRAFT events answer the public 404
// (server authority in server/public-events.js), so a just-published intake
// that reads "접수 중" with no gate sends a first-time operator to share a
// dead link. Settings keeps additive, state-specific notes next to the
// intake status: a closed DRAFT names both remaining steps (publish + stage),
// an open DRAFT names the stage step, and an open ENDED names the closed
// public route plus the archive precondition. Existing publish/close copy,
// stage flow, and server behavior stay untouched.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// V3.3 (2026-12-02): the intake band lives on 참가자 › 참가 접수 (RegistrationWorkspace); settings keeps no intake section.
const SETTINGS = path.join(__dirname, '..', 'apps', 'web', 'app', 'console', 'events', '[id]', 'participants', 'registration', 'RegistrationWorkspace.tsx');

function source() {
  return fs.readFileSync(SETTINGS, 'utf8');
}

test('intake draft gate: closed DRAFT names publish plus stage', () => {
  const text = source();
  assert.match(text, /ready\.stage === "DRAFT" && !ready\.registrationOpen/);
  assert.match(text, /공개 접수: 닫힘/);
  assert.match(text, /접수를 열려면 양식을 게시하고,/);
  // 2026-12-17: 행사 설정의 「진행 단계」 구역이 없어져 단계 전환은 개요의 「진행 단계」 카드(#event-stage)에서 한다.
  assert.match(text, /#event-stage/);
  assert.doesNotMatch(text, /\/settings#settings-stage/);
});

test('intake draft gate: open DRAFT names the stage step only', () => {
  const text = source();
  assert.match(text, /ready\.stage === "DRAFT" && ready\.registrationOpen/);
  assert.match(text, /공개 접수: 닫힘/);
  assert.match(text, /기획 단계에서는 공개 페이지가 열리지 않아 참가 신청을 받을 수 없습니다/);
  assert.match(text, /하면 게시된 양식대로 접수가 열립니다/);
});

test('intake gate: open ENDED names the closed public route', () => {
  const text = source();
  assert.match(text, /ready\.stage === "ENDED" && ready\.registrationOpen/);
  assert.match(text, /공개 접수: 닫힘/);
  assert.match(text, /종료된 행사에서는 신청을 받을 수 없습니다/);
  assert.match(text, /보관하려면 접수를 닫으세요/);
});

test('intake gate: stored line names itself a setting outside READY/LIVE', () => {
  const text = source();
  assert.match(text, /ready\.stage === "READY" \|\| ready\.stage === "LIVE"/);
  // Established READY/LIVE wording stays verbatim for the flows asserting on it.
  // W36: READY·LIVE의 「접수 중/닫힘」은 제목(intakeStatusLabel)이 말하고, 아랫줄은 게시 버전만 남긴다.
  assert.match(text, /\? <>게시된 양식 버전 \{ready\.publishedVersion\}<\/>/);
  assert.match(text, /id="registration-band-title"[^>]*>\{intakeStatusLabel\(ready\)\}/);
  // Reopened 2026-11-24: DRAFT says "접수 대기" instead of a stored setting;
  // ENDED keeps qualifying the numbers as a setting, so a flagged intake never
  // reads as public acceptance.
  assert.match(text, /ready\.stage === "DRAFT"/);
  assert.match(text, /\(설정\) · 게시된 양식 버전 \{ready\.publishedVersion\}/);
});

test('intake gate: ENDED publish is honestly disabled, close stays open', () => {
  const text = source();
  // The shared label table (apps/web/lib/form-publish-label.ts) owns the ENDED lock and its reason; publishing lives on 신청 양식
  // (W11), and 참가 접수 offers 「접수 열기」 only where canOpenIntake says so, which never holds in ENDED.
  assert.match(text, /const intakeOpenable = canOpenIntake\(ready\);/);
  assert.match(text, /\{intakeOpenable \? <ProductButton[^]*?disabled=\{intakeLocked\}/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'apps/web/lib/form-publish-label.ts'), 'utf8'), /if \(current === "ENDED"\) return \{ label: "양식 게시", disabled: true, reason: ENDED_PUBLISH_REASON \}/);
  // form.close keeps its existing gate so the archive precondition (registration shut) stays reachable from ENDED.
  // 2026-11-10: 접수 닫기는 확인 다이얼로그를 거쳐 같은 명령으로 실행한다.
  assert.match(text, /onClick=\{\(\) => setCloseAsk\(true\)\}/);
  assert.match(text, /writes\.run\("form\.close"/);
  assert.match(text, /<ProductButton type="button" variant="secondary" disabled=\{intakeLocked\} title=/);
});

test('intake draft gate: publish/close copy and stage authority are untouched', () => {
  const text = source();
  // Established READY/LIVE wording stays verbatim.
  const label = fs.readFileSync(path.join(__dirname, '..', 'apps/web/lib/form-publish-label.ts'), 'utf8');
  assert.match(label, /양식을 게시하고 접수를 열었습니다/);
  assert.match(text, /formPublishSuccessMessage\(ready\)/);
  assert.match(text, /접수를 닫았습니다/);
  assert.match(text, /현재 \{ready\.registrationOpen \? "접수 중" : "접수 닫힘"\}/);
  // DRAFT names the remaining step instead of claiming a real opening.
  // 2026-11-10: (으)로 조사를 단계로 표현으로 고쳤다.
  assert.match(label, /양식을 게시했습니다\. 진행 단계에서 운영 준비 단계로 전환하면 접수가 열립니다\./);
  // The notes are additive and conditional: they never edit the stage flow.
  assert.match(text, /진행 단계에서 운영 준비 단계로 전환/);
});
