'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require(path.join(__dirname, '../apps/web/node_modules/typescript'));

const load = (file, context) => {
  const source = fs.readFileSync(path.join(__dirname, '../apps/web/lib', file), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exportsObject = {};
  vm.runInNewContext(js, { exports: exportsObject, ...context });
  return exportsObject;
};
const availability = load('booth-availability.ts', { Date, Number });
const stampBoard = load('stamp-board.ts', { Math, Number });
const plain = (value) => JSON.parse(JSON.stringify(value));
const hoursOf = (booth, now, uncertainty, status) => plain(availability.boothHoursLine(booth, now, uncertainty, status));
const at = (time) => Date.parse(`2026-12-16T${time}:00+09:00`);
const base = { status: 'OPEN', capacity: 0, used: 0 };
const range = { startsAt: '2026-12-16T14:00:00+09:00', endsAt: '2026-12-16T18:00:00+09:00' };

test('a booth without start and end times reads 상시운영', () => {
  for (const times of [{}, { startsAt: null, endsAt: null }, { startsAt: '', endsAt: '' }]) {
    const hours = hoursOf({ ...base, ...times }, at('13:00'));
    assert.deepEqual(hours, { kind: 'always', segments: ['상시운영'], text: '상시운영', note: null, spoken: '운영시간 상시운영' });
  }
});

test('the hours line is the saved start and end in Korean time, with a date only when it is not today', () => {
  assert.equal(hoursOf({ ...base, ...range }, at('15:00')).text, '14:00~18:00');
  // The same instant written in UTC reads the same.
  assert.equal(hoursOf({ ...base, startsAt: '2026-12-16T05:00:00Z', endsAt: '2026-12-16T09:00:00Z' }, at('15:00')).text, '14:00~18:00');
  const other = hoursOf({ ...base, startsAt: '2026-12-17T10:00:00+09:00', endsAt: '2026-12-17T18:00:00+09:00' }, at('13:00'));
  assert.deepEqual(other.segments, ['12/17', '10:00~18:00']);
  assert.equal(other.spoken, '운영시간 12월 17일 10:00부터 18:00까지, 운영 시작 전', 'the spoken date is written out');
  const cross = hoursOf({ ...base, startsAt: '2026-12-16T10:00:00+09:00', endsAt: '2026-12-17T18:00:00+09:00' }, at('13:00'));
  assert.deepEqual(cross.segments, ['12/16 10:00~', '12/17 18:00']);
  assert.equal(cross.spoken, '운영시간 12월 16일 10:00부터 12월 17일 18:00까지');
  assert.equal(hoursOf({ ...base, startsAt: '2026-12-16T14:00:00+09:00' }, at('15:00')).text, '14:00부터');
  assert.equal(hoursOf({ ...base, endsAt: '2026-12-16T18:00:00+09:00' }, at('15:00')).text, '18:00까지');
  assert.equal(hoursOf({ ...base, ...range }, at('15:00')).spoken, '운영시간 14:00부터 18:00까지');
});

test('an unreadable or reversed range reads 시간 확인 필요', () => {
  for (const times of [
    { startsAt: 'bad', endsAt: '' },
    { startsAt: '2026-12-16T18:00:00+09:00', endsAt: '2026-12-16T14:00:00+09:00' },
    { startsAt: '2026-12-16T14:00:00+09:00', endsAt: '2026-12-16T14:00:00+09:00' },
  ]) {
    const hours = hoursOf({ ...base, ...times }, at('15:00'));
    assert.equal(hours.kind, 'invalid');
    assert.equal(hours.text, '시간 확인 필요');
    assert.equal(hours.spoken, '운영시간 확인 필요');
  }
});

test('in progress and time-ended booths carry no note; closed and sold-out ones say why they are 종료', () => {
  const running = { ...base, ...range };
  assert.equal(availability.boothOperatingStatus(running, at('15:00')), '운영 중');
  assert.equal(hoursOf(running, at('15:00')).note, null);
  // Ended because its time passed: the range explains the 종료 badge.
  assert.equal(availability.boothOperatingStatus(running, at('19:00')), '운영 종료');
  assert.deepEqual(hoursOf(running, at('19:00')), { kind: 'range', segments: ['14:00~18:00'], text: '14:00~18:00', note: null, spoken: '운영시간 14:00부터 18:00까지' });
  // Closed by the operator: hours alone (even 상시운영 or a live range) would contradict the badge.
  const closed = { ...base, ...range, status: 'CLOSED' };
  assert.equal(hoursOf(closed, at('15:00')).note, '운영 종료');
  assert.equal(hoursOf(closed, at('15:00')).text, '14:00~18:00');
  assert.equal(hoursOf(closed, at('15:00')).spoken, '운영시간 14:00부터 18:00까지, 운영 종료');
  assert.deepEqual(hoursOf({ ...base, status: 'CLOSED' }, at('15:00')), { kind: 'always', segments: ['상시운영'], text: '상시운영', note: '운영 종료', spoken: '운영시간 상시운영, 운영 종료' });
  // Sold out.
  const soldOut = { ...running, capacity: 1, used: 1 };
  assert.equal(availability.boothOperatingStatus(soldOut, at('15:00')), '수량 소진');
  assert.equal(hoursOf(soldOut, at('15:00')).note, '수량 소진');
});

test('before the start, a paused booth and a never-opened booth read apart although all show 대기중', () => {
  const future = { ...base, ...range };
  const waitingBeforeStart = { ...base, ...range, status: 'WAITING' };
  const paused = { ...base, ...range, status: 'WAITING', used: 3 };
  const neverOpened = { ...base, ...range, status: 'WAITING', used: 0 };
  for (const [booth, now, status, note] of [
    [future, at('13:00'), '운영 예정', '운영 시작 전'],
    [waitingBeforeStart, at('13:00'), '운영 예정', '운영 시작 전'],
    [{ ...waitingBeforeStart, used: 3 }, at('13:00'), '운영 예정', '운영 시작 전'],
    [paused, at('15:00'), '운영 대기', '일시 중단'],
    [neverOpened, at('15:00'), '운영 대기', '운영 준비 중'],
    [{ ...base, status: 'WAITING', used: 0 }, at('15:00'), '운영 대기', '운영 준비 중'],
    [{ ...base, status: 'WAITING', used: 2 }, at('15:00'), '운영 대기', '일시 중단'],
    [{ ...base, ...range, status: 'WAITING', used: 3 }, at('19:00'), '운영 대기', '운영 시간 지남'],
    [{ ...base, endsAt: range.endsAt, status: 'WAITING', used: 0 }, at('19:00'), '운영 대기', '운영 시간 지남'],
  ]) {
    assert.equal(availability.boothOperatingStatus(booth, now), status);
    assert.equal(stampBoard.stampChipFor(status).label, '대기중', 'all stay 대기중');
    assert.equal(hoursOf(booth, now).note, note, `${status} ${note}`);
  }
  assert.equal(hoursOf(paused, at('15:00')).spoken, '운영시간 14:00부터 18:00까지, 일시 중단');
});

test('an unknown clock or a clock inside its uncertainty never claims a pause', () => {
  const waiting = { ...base, ...range, status: 'WAITING', used: 2 };
  assert.equal(hoursOf(waiting, null).note, '시작 전 또는 일시 중단');
  // Server clock 5 minutes before the start with 10 minutes of uncertainty.
  assert.equal(hoursOf(waiting, at('13:55'), 10 * 60000).note, '시작 전 또는 일시 중단');
  assert.equal(hoursOf(waiting, at('14:20'), 10 * 60000).note, '일시 중단');
  assert.equal(hoursOf({ ...waiting, used: 0 }, at('14:20'), 10 * 60000).note, '운영 준비 중');
});

test('the note follows the status the badge shows: a board being re-checked carries none', () => {
  const paused = { ...base, ...range, status: 'WAITING', used: 3 };
  assert.equal(hoursOf(paused, at('15:00')).note, '일시 중단');
  for (const status of ['상태 확인 필요', '운영 시간 확인 필요', '운영 중']) assert.equal(hoursOf(paused, at('15:00'), 0, status).note, null, status);
  assert.equal(hoursOf({ ...base, ...range, status: 'CLOSED' }, at('15:00'), 0, '상태 확인 필요').note, null);
  assert.equal(hoursOf({ ...base, ...range }, at('13:00'), 0, '상태 확인 필요').note, null);
  // The hours themselves still show.
  assert.equal(hoursOf(paused, at('15:00'), 0, '상태 확인 필요').text, '14:00~18:00');
});

test('the hours line follows the saved times: an edited booth reads its new hours', () => {
  const saved = { ...base, ...range };
  assert.equal(hoursOf(saved, at('13:00')).text, '14:00~18:00');
  const edited = { ...saved, startsAt: '2026-12-16T10:00:00+09:00', endsAt: '2026-12-16T12:00:00+09:00' };
  assert.equal(hoursOf(edited, at('13:00')).text, '10:00~12:00');
  assert.equal(hoursOf({ ...edited, startsAt: null, endsAt: null }, at('13:00')).text, '상시운영');
});

test('the stamp board carries the hours on the first slot of a booth only and speaks them once', () => {
  const booths = [
    { id: 'a', name: '부스 a', limit: 2, ticketKind: 'NONE', status: 'OPEN', ...range },
    { id: 'b', name: '부스 b', limit: 1, ticketKind: 'INCREASE', status: 'WAITING' },
    { id: 'g', name: '가챠', limit: 1, ticketKind: 'DECREASE', status: 'OPEN' },
    { id: 'c', name: '횟수 많은 부스', limit: 99, ticketKind: 'NONE', status: 'OPEN', ...range },
  ];
  const now = at('15:00');
  const status = (booth) => availability.boothOperatingStatus(booth, now);
  const slots = plain(stampBoard.buildStampBoard(booths, { a: 1 }, status, (booth) => availability.boothHoursLine(booth, now, 0, status(booth))));
  assert.deepEqual(slots.map((slot) => slot.key), ['a:1', 'a:2', 'b:1', 'c:all']);
  assert.deepEqual(slots.map((slot) => slot.hours?.text ?? null), ['14:00~18:00', null, '상시운영', '14:00~18:00']);
  assert.equal(slots[2].hours.note, '운영 준비 중');
  assert.equal(stampBoard.stampSlotLabel(slots[0]), '부스 a 스탬프 1/2, 획득함, 운영시간 14:00부터 18:00까지');
  assert.equal(stampBoard.stampSlotLabel(slots[1]), '부스 a 스탬프 2/2, 미획득, 진행중');
  assert.equal(stampBoard.stampSlotLabel(slots[2]), '부스 b 스탬프, 미획득, 대기중, 운영시간 상시운영, 운영 준비 중');
  assert.equal(stampBoard.stampSlotLabel(slots[3]), '횟수 많은 부스 스탬프 0/99, 획득 0개, 진행중, 운영시간 14:00부터 18:00까지');
  // Without a hours callback the board is unchanged.
  const bare = plain(stampBoard.buildStampBoard(booths, {}, () => '운영 중'));
  assert.ok(bare.every((slot) => slot.hours === undefined));
});

test('a WAITING refusal says what the board note says: a pause is not "not started"', () => {
  const { stampUnavailableMessage } = stampBoard;
  assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'WAITING', '일시 중단'), '운영이 잠시 중단된 부스입니다.');
  for (const note of ['운영 준비 중', '운영 시작 전']) {
    assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'WAITING', note), '아직 운영 전인 부스입니다.', String(note));
  }
  assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'WAITING', '운영 시간 지남'), '운영 시간이 지난 부스입니다.');
  // When the board cannot tell a pause from not-yet-open, the copy does not pick a side.
  for (const note of ['시작 전 또는 일시 중단', null, undefined]) {
    assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'WAITING', note), '지금은 운영 대기 중인 부스입니다.', String(note));
  }
  assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'NOT_STARTED', '일시 중단'), '아직 운영 전인 부스입니다.');
  assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'CLOSED', '일시 중단'), null);
});

test('a scan refused as WAITING on a board that still shows the booth open says it is paused', () => {
  const { stampUnavailableMessage } = stampBoard;
  // The client still holds the booth as OPEN (the pause has not been polled yet); it has served visits.
  const staleOpen = { ...base, ...range, status: 'OPEN', used: 2 };
  const now = at('15:00');
  const asServerSaid = { ...staleOpen, status: 'WAITING' };
  const note = hoursOf(asServerSaid, now, 0, availability.boothOperatingStatus(asServerSaid, now)).note;
  assert.equal(note, '일시 중단');
  assert.equal(stampUnavailableMessage('BOOTH_UNAVAILABLE', 'WAITING', note), '운영이 잠시 중단된 부스입니다.');
  // Without the server's answer applied, the stale OPEN booth has no note, so the copy would only be neutral.
  assert.equal(hoursOf(staleOpen, now, 0, availability.boothOperatingStatus(staleOpen, now)).note, null);
  // HomeShell applies the WAITING answer before reading the note.
  const home = fs.readFileSync(path.join(__dirname, '../apps/web/app/event/[slug]/home/HomeShell.tsx'), 'utf8');
  assert.match(home, /hoursOf\(details\.reason === "WAITING" \? \{ \.\.\.scannedBooth, status: "WAITING" \} : scannedBooth\)\.note/);
});
