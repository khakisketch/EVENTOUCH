'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { readMessageWorkspaceSource } = require('./helpers/message-sources.cjs');
const { eventCloseHref, readCloseReturn, closeHandoffHref, closePrerequisite, readCloseSnapshot, linearCloseProgress } = require('../apps/web/app/console/console-event-close.ts');
const read = (p) => fs.readFileSync(`apps/web/app/console/${p}`, 'utf8');

test('close return is canonical, event-bound, query-allowlisted and non-external', () => {
  for (const id of [null, 'report-123']) {
    const href = eventCloseHref('event-a', id);
    assert.equal(readCloseReturn(href, 'event-a'), href);
    assert.equal(readCloseReturn(href, 'event-b'), null);
  }
  for (const bad of ['https://evil.test', '//evil.test', 'javascript:alert(1)', '/console/events/event-a/reports?x=1#event-close', '/console/events/event-a/reports?closeReport=a&closeReport=b#event-close', '/console/events/event-a/reports?closeReport=#event-close', '/console/events/event-a/reports#report-1', '/console/events/event-a/reports?closeReport=a%0Ab#event-close', '/console/events/event-a/reports\\#event-close']) assert.equal(readCloseReturn(bad, 'event-a'), null, bad);
});

test('handoffs preserve filters and anchors, reject other events and unsafe destinations', () => {
  const href = closeHandoffHref('/console/events/e/participants?status=PENDING&query=Lee', 'e', 'r');
  const parsed = new URL(href, 'https://eventouch.invalid');
  assert.equal(parsed.searchParams.get('status'), 'PENDING');
  assert.equal(parsed.searchParams.get('query'), 'Lee');
  assert.equal(parsed.searchParams.get('closeReturn'), eventCloseHref('e', 'r'));
  assert.equal(new URL(closeHandoffHref('/console/events/e/settings#settings-stage', 'e'), 'https://eventouch.invalid').hash, '#settings-stage');
  assert.match(closeHandoffHref('/console/events/e/reports?closeFlow=1#event-close', 'e'), /closeFlow=1/);
  const registration = closeHandoffHref('/console/events/e/participants/registration?closeStep=intake', 'e', 'r');
  assert.equal(new URL(registration, 'https://eventouch.invalid').pathname, '/console/events/e/participants/registration');
  assert.equal(new URL(registration, 'https://eventouch.invalid').searchParams.get('closeStep'), 'intake');
  for (const bad of ['https://evil.test', '/console/events/other/settings', '/console/events/e/operations', '//evil.test/settings', '/console/events/e/participants/registration/extra']) assert.throws(() => closeHandoffHref(bad, 'e'));
});

test('close progression protects approvals, disabled open modules and archive lock', () => {
  const ready = { stage: 'LIVE', pending: 0, registrationOpen: false, openModules: [], features: ['poll'] };
  assert.equal(closePrerequisite({ ...ready, pending: 1 }), 'pending');
  assert.equal(closePrerequisite({ ...ready, openModules: [{ name: 'p', type: 'poll' }], features: [] }), 'features');
  assert.equal(closePrerequisite({ ...ready, openModules: [{ name: 'p', type: 'poll' }] }), 'programs');
  assert.equal(closePrerequisite({ ...ready, registrationOpen: true }), 'intake');
  assert.equal(closePrerequisite(ready), 'stage');
  assert.equal(closePrerequisite({ ...ready, stage: 'ENDED', pending: 1 }), 'report');
  assert.equal(closePrerequisite({ ...ready, stage: 'ARCHIVED', pending: 1 }), 'archived');
});

test('one hub owns the complete checklist; detail is a handoff outside print', () => {
  const reports = read('events/[id]/reports/ReportsWorkspace.tsx');
  const flow = read('events/[id]/reports/EventCloseFlow.tsx');
  assert.equal((reports.match(/<EventCloseFlow /g) || []).length, 1);
  assert.match(flow, /<details/);
  // 2026-12-25 (UF30): the checklist holds the link to every step, so it starts open instead of folded.
  assert.match(flow, /<details className=\{styles\.closeDetails\} open>/);
  assert.match(flow, /다음 할 일/);
  assert.match(reports, /state\.reports\.find\(\(report\) => report\.id === closeReportId\)/);
  assert.doesNotMatch(reports, /setCloseReportId\(state\.reports\[0\]/);
  assert.match(flow, /보고서의 집계는 만든 시점으로 고정됩니다/);
  assert.match(flow, /보관 후에는 메시지 작성·발송도 잠깁니다/);
  assert.match(flow, /발송 완료를 자동으로 판단하지 않습니다/);
  assert.doesNotMatch(flow, /fetch\(|report\.publish|event\.stage|message\.create/);
  assert.match(reports, /data-report-close-return/);
  assert.match(reports, /participantChangesLocked=\{\["ENDED", "ARCHIVED"\]\.includes\(state\.stage\)\}/);
  assert.match(reports, /종료 이후에는 참가자 승인 상태를 변경할 수 없습니다/);
  assert.ok(reports.indexOf('archiveCheck') > reports.indexOf('</article>'));
});

test('shared return handles six destinations (참가 접수 닫기 now lives on 참가 접수) and keeps draft guards', () => {
  const page = read('console-ui/ConsolePage.tsx');
  const back = read('console-ui/EventCloseReturn.tsx');
  // v1.2 (2026-12-17): the menu rows are thin addresses of the same screens, so the hub list names them too and closePageFor maps them back to the linear close's old screen names.
  assert.match(page, /\["settings", "participants", "participantOnsite", "participantRegistration", "programs", "programsDraw", "programsPoll", "programsQuiz", "programsQa", "programsSurvey", "programsPhoto", "programsBoard", "draws", "drawsVote", "drawsRoulette", "drawsLucky", "messages", "messageTemplates", "messageScheduled", "messageCompose"\]/, 'the compose route keeps the close hub during a handoff');
  assert.match(page, /pageId=\{closePageFor\(pageId\)\}/, 'the intake screen is the registration step of the linear close');
  assert.match(page, /if \(pageId === "participantRegistration"\) return "registration";/);
  assert.match(page, /if \(pageId === "drawsVote" \|\| pageId === "drawsRoulette" \|\| pageId === "drawsLucky"\) return "draws";/);
  assert.match(page, /pageId\.startsWith\("programs"\)\) return "programs";/);
  assert.match(page, /<Suspense fallback=\{null\}/);
  assert.match(back, /readCloseReturn/);
  assert.match(back, /prefetch=\{false\} data-close-back/);
  assert.match(back, /onNavigate=\{\(\) => window\.dispatchEvent\(new Event\("eventouch:shell-reload"\)\)\}/, 'a committed task return refreshes shell stage and queue badges too');
  assert.doesNotMatch(back, /router\.back|history\.back|location\.href\s*=/);
  assert.match(read('events/[id]/settings/SettingsWorkspace.tsx'), /useConsoleDraftGuard/);
});

test('linear close skips fulfilled steps and never forces an optional map return', () => {
  const snapshot = { stage: 'LIVE', pending: 0, registrationOpen: true, openModules: [{ name: 'p', type: 'poll' }], features: ['poll'], reports: [], participantsAvailable: true, modulesAvailable: true, registrationAvailable: true, archiveAvailable: true };
  const progress = (page, patch = {}, intent = null, hash = '') => linearCloseProgress('e', page, { ...snapshot, ...patch }, null, intent, hash);
  assert.match(progress('participants').next.href, /\/programs\?/);
  assert.match(progress('participants', { openModules: [] }).next.href, /closeStep=intake/);
  assert.match(progress('participants', { openModules: [], registrationOpen: false }).next.href, /closeStep=end/);
  assert.match(progress('programs', { registrationOpen: false }).next.href, /closeStep=end/);
  // V3.3 (2026-12-02): step 3 (참가 접수 닫기) is 참가자 › 참가 접수; the stage step stays on 행사 설정.
  const intakeOpen = progress('registration', { openModules: [] }, 'intake');
  assert.equal(intakeOpen.position, 3);
  assert.equal(intakeOpen.complete, false, 'open intake is not a finished step');
  const intakeDone = progress('registration', { openModules: [], registrationOpen: false }, 'intake');
  assert.equal(intakeDone.position, 3);
  assert.equal(intakeDone.complete, true);
  assert.match(intakeDone.next.href, /\?closeStep=end&closeReturn=[^#]*#event-stage$/, 'closing intake leads on to the stage step on the 개요');
  assert.ok(!intakeDone.next.localStage, 'the stage control is on another screen now');
  const intakeEnded = progress('registration', { stage: 'ENDED', openModules: [], registrationOpen: false }, 'intake');
  assert.equal(intakeEnded.position, 3);
  assert.match(intakeEnded.next.href, /\/reports\?closeFlow=1/, 'an ended event goes on to the report');
  // The settings screen no longer lands on step 3, even for a stale closeStep=intake or #settings-intake link.
  assert.equal(progress('settings', { openModules: [], registrationOpen: false }, 'intake', '#settings-intake').position, 4);
  const ended = progress('settings', { stage: 'ENDED', openModules: [], registrationOpen: false }, 'intake', '#settings-stage');
  assert.equal(ended.position, 4);
  assert.match(ended.next.href, /\/reports\?closeFlow=1/);
  // Position 4 is the stage step itself. Until the server says ENDED, the
  // same-screen stage control stays the next step; the report link would let
  // an operator skip the transition the strip is asking for.
  const notEnded = progress('settings', { stage: 'LIVE', openModules: [], registrationOpen: false }, 'end', '#settings-stage');
  assert.equal(notEnded.position, 4);
  assert.equal(notEnded.complete, false);
  assert.match(notEnded.next.href, /\?closeStep=end&closeReturn=[^#]*#event-stage$/, 'the stage step is the 개요 card (2026-12-14)');
  assert.doesNotMatch(notEnded.next.href, /\/reports/);
  const archive = progress('settings', { stage: 'ARCHIVED', openModules: [], registrationOpen: false }, 'archive', '#settings-stage');
  assert.equal(archive.position, 7);
  assert.equal(archive.next, null);
});

test('linear next warns about unfinished prerequisites without adding a new business gate', () => {
  const snapshot = { stage: 'LIVE', pending: 2, registrationOpen: true, openModules: [{ name: 'p', type: 'poll' }], features: ['poll'], reports: [], participantsAvailable: true, modulesAvailable: true, registrationAvailable: true, archiveAvailable: true };
  const program = linearCloseProgress('e', 'programs', snapshot, null, null, '');
  assert.match(program.warnings.join(' '), /승인 대기 2명/);
  assert.match(program.next.href, /closeStep=intake/);
  const message = linearCloseProgress('e', 'messages', snapshot, null, null, '');
  assert.match(message.next.href, /closeStep=archive/);
  // W14 compose route: the writing screen is step 6 with the list, so the
  // notice and the archive stay on one path during a close handoff.
  const compose = linearCloseProgress('e', 'messageCompose', { ...snapshot, stage: 'ENDED', registrationOpen: false, openModules: [] }, null, null, '');
  assert.equal(compose.position, 6);
  assert.equal(compose.label, '결과 안내');
  assert.ok(message.warnings.some(w => w.includes('보고서를 고르지 않음')));
  // 2026-12-25: no locked version is needed any more. The report chosen for the close clears the warning, a draft included,
  // and an ended event with a chosen report goes on to the notice instead of asking for a report again.
  const withReport = { ...snapshot, stage: 'ENDED', registrationOpen: false, openModules: [], reports: [{ id: 'r1', status: 'DRAFT' }] };
  assert.ok(!linearCloseProgress('e', 'messages', withReport, 'r1', null, '').warnings.some(w => w.includes('보고서')));
  assert.match(linearCloseProgress('e', 'registration', withReport, 'r1', 'intake', '').next.href, /\/messages/);
  // Labels are words, never stage codes.
  for (const page of ['participants', 'programs', 'registration', 'settings', 'messages']) {
    const shown = linearCloseProgress('e', page, { ...snapshot, openModules: [], registrationOpen: false }, null, null, '');
    assert.doesNotMatch(`${shown.label} ${shown.detail} ${shown.next?.label ?? ''}`, /[A-Z]{4,}/, page);
  }
  assert.ok(message.warnings.some(w => w.includes('행사 종료 미확인')));
  const scheduled = linearCloseProgress('e', 'messages', snapshot, null, null, '', 'SCHEDULED');
  assert.match(scheduled.detail, /자동 발송되지 않습니다/);
});

test('linear snapshots come from the page bootstrap, with no polling or success inference', () => {
  const snapshot = readCloseSnapshot({ stage: 'live', features: ['poll'] }, { participants: [{ status: 'PENDING' }, { status: 'CANCELLED' }], modules: [{ title: 'p', type: 'poll', status: 'OPEN' }], reports: [{ id: 'r', status: 'DRAFT' }], registrationOpen: true, reportSourceAvailability: { participants: true }, archivePreconditions: { version: 1, participantsAvailable: true, registrationAvailable: true, modulesAvailable: true, registrationOpen: true, openModules: 1 } });
  assert.equal(snapshot.stage, 'LIVE');
  assert.equal(snapshot.pending, 1);
  assert.equal(snapshot.openModules.length, 1);
  assert.equal(snapshot.reports[0].status, 'DRAFT');
  for (const [dir, file] of [['participants','ParticipantList'],['programs','ProgramsWorkspace'],['settings','SettingsWorkspace'],['messages','MessagingWorkspace'],['draws','DrawsWorkspace']]) {
    const source = dir === 'messages' ? readMessageWorkspaceSource() : read(`events/[id]/${dir}/${file}.tsx`);
    assert.match(source, /closeSnapshot: readCloseSnapshot\(event, workspace\)/);
    if (dir === 'messages') {
      // Reopened 2026-12-06 (owner: W14 별도 작성 화면, 마감 여정): list and compose both wire the bootstrap snapshot;
      // the hub itself stays hidden without a handoff (?closeReturn=), so the standalone compose screen is unchanged.
      assert.match(source, /closeSnapshot=\{state\.closeSnapshot\}/);
      assert.doesNotMatch(source, /closeSnapshot=\{mode === "compose" \? undefined/);
    } else {
      assert.match(source, /closeSnapshot=\{state\.closeSnapshot\}/);
    }
  }
  const registration = read('events/[id]/participants/registration/RegistrationWorkspace.tsx');
  assert.match(registration, /closeSnapshot: readCloseSnapshot\(event, workspace\)/);
  assert.match(registration, /closeSnapshot=\{ready\.closeSnapshot\}/);
  const back = read('console-ui/EventCloseReturn.tsx');
  assert.match(back, /data-close-linear-next/);
  assert.doesNotMatch(back, /fetch\(|setInterval\(/);
});

test('linear close never treats missing or inconsistent source proof as a completed step', () => {
  const event = { stage: 'LIVE', features: ['poll'] };
  const valid = { participants: [], modules: [], registrationOpen: false, reports: [],
    reportSourceAvailability: { participants: true },
    archivePreconditions: { version: 1, participantsAvailable: true, registrationAvailable: true, modulesAvailable: true, registrationOpen: false, openModules: 0 } };
  for (const workspace of [
    { ...valid, archivePreconditions: undefined },
    { ...valid, modules: [{ id: 'q', status: 'open' }] },
    { ...valid, registrationOpen: null },
  ]) {
    const snapshot = readCloseSnapshot(event, workspace);
    assert.equal(snapshot.archiveAvailable, false);
    const progress = linearCloseProgress('e', 'programs', snapshot, null, null, '');
    assert.equal(progress.next, null);
    assert.ok(progress.warnings.some(warning => /확인할 수 없음/.test(warning)));
  }
  const unknown = readCloseSnapshot(event, { ...valid, participants: undefined });
  const progress = linearCloseProgress('e', 'participants', unknown, null, null, '');
  assert.equal(progress.complete, false); assert.equal(progress.next, null);
  assert.match(progress.detail, /참가자 정보를 확인할 수 없어/);
  const lower = readCloseSnapshot(event, { ...valid, modules: [{ id: 'q', status: 'open' }],
    archivePreconditions: { ...valid.archivePreconditions, openModules: 1 } });
  assert.equal(lower.modulesAvailable, true); assert.equal(lower.openModules.length, 1);
});

test('inline close archive reuses the exact stage confirmation, permissions and safe receipt path', () => {
  const message = readMessageWorkspaceSource();
  const settings = read('events/[id]/settings/SettingsWorkspace.tsx');
  const confirmation = read('console-ui/StageTransitionConfirmation.tsx');
  assert.match(message, /state\.canManage && state\.canArchive && state\.stage === "ENDED" && state\.closeSnapshot\.archiveAvailable && !state\.closeSnapshot\.registrationOpen && state\.closeSnapshot\.openModules\.length === 0/);
  assert.match(message, /canArchive = canWriteEvent\(\{ role, userId: myId, memberships, eventId \}, "event\.stage"\)/);
  assert.match(message, /postCommand\("event\.stage", \{ stage: "ARCHIVED" \}, id\)/);
  assert.match(message, /archiveCommandRef\.current \?\? commandId\(\)/);
  assert.match(message, /event\.id !== eventId \|\| text\(event\.stage\)\.toUpperCase\(\) !== "ARCHIVED"/);
  assert.match(message, /confirmLeaveForArchive\(\)/);
  assert.match(message, /useConsoleDraftGuard\(archiveUnresolved/);
  assert.match(message, /UNCONFIRMED_WRITE_CLOSE_MESSAGE/);
  assert.match(message, /stage: text\(event\.stage\)\.toUpperCase\(\)/, 'the parsed stage is the upper-cased event stage');
  assert.match(message, /ready\.stage === "ARCHIVED" && archiveCommandRef\.current/);
  assert.match(message, /서버 재조회에서 보관된 행사임을 확인했습니다/);
  assert.match(message, /<StageTransitionConfirmation label="보관"/);
  assert.match(read('events/[id]/StageTransition.tsx'), /<StageTransitionConfirmation/);
  assert.match(confirmation, /<ConsoleDialog title=\{`「\$\{label\}」 단계로 전환할까요\?`\} alert/);
  assert.match(confirmation, /같은 요청 다시 시도/);
  assert.match(confirmation, /취소/);
  assert.match(confirmation, /event\.repeat && \(event\.key === "Enter" \|\| event\.key === " "\)/, 'held activation keys cannot confirm the newly opened irreversible transition');
});
