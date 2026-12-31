'use strict';

// HT21: display.set은 독립 스크린 도입 뒤에도 바이트 단위로 같게 동작한다.
// 규칙 검증을 resolveDisplayTarget으로 뽑은 리팩터의 안전망이다.
// - 고정 기록(tests/fixtures/display-set-compat.json)은 리팩터 전(7171baa6)의 결과다.
// - git에 그 커밋이 있으면 예전 구현을 직접 불러 같은 입력으로 돌려 고정 기록과 같은지도 확인한다.
// - 고정 기록을 다시 만들 때만: DISPLAY_COMPAT_WRITE=1 (예전 구현으로 만든다. 평소엔 쓰지 않는다)

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');
const Module = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const FIXTURE = path.join(__dirname, 'fixtures', 'display-set-compat.json');
const BASE_COMMIT = '7171baa6';
const NOW = '2026-12-20T09:00:00.000Z';

function loadOld() {
  let source;
  try {
    source = childProcess.execFileSync('git', ['show', `${BASE_COMMIT}:server/commands/engagement.js`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
  const file = path.join(ROOT, 'server', 'commands', 'engagement.js');
  const loaded = new Module(file, module);
  loaded.filename = file;
  loaded.paths = Module._nodeModulePaths(path.dirname(file));
  loaded._compile(source, file);
  return loaded.exports;
}

function fail(status, message, field, code) {
  return Object.assign(new Error(message), { status, field, code });
}
const clean = (value, max) => String(value ?? '').trim().slice(0, max);

const modules = [
  { id: 'poll1', type: 'poll', published: true, status: 'OPEN' },
  { id: 'pollDraft', type: 'poll', published: false, status: 'DRAFT' },
  { id: 'quizOpen', type: 'quiz', published: true, status: 'OPEN', revealed: false },
  { id: 'quizClosed', type: 'quiz', published: true, status: 'CLOSED', revealed: false },
  { id: 'quizRevealed', type: 'quiz', published: true, status: 'CLOSED', revealed: true },
  { id: 'qa1', type: 'qa', published: true, status: 'OPEN' },
  // Closed since 2026-12-25: an open Q&A may go up before its first approval (see the waiting-scene test below).
  { id: 'qa2', type: 'qa', published: true, status: 'CLOSED' },
  { id: 'draw1', type: 'draw', published: true, status: 'OPEN', drawHistory: [{ id: 'h1', published: true }, { id: 'h2', published: false }] },
  { id: 'draw2', type: 'draw', published: true, status: 'OPEN', drawHistory: [] },
  { id: 'drawDraft', type: 'draw', published: true, status: 'DRAFT', drawHistory: [{ id: 'h3', published: true }] },
];

function baseWorkspace(display) {
  return {
    display,
    modules: structuredClone(modules),
    notices: [{ id: 'n1', published: true }, { id: 'n2', published: false }],
    photos: [{ id: 'p1', status: 'APPROVED' }],
    questions: [{ id: 'q1', approved: true, moduleId: 'qa1' }],
    drawPrograms: [
      { id: 'dp1', moduleId: 'draw1', status: 'OPEN', quota: 2, winners: [{ id: 'w1' }] },
      { id: 'dp2', moduleId: 'draw1', status: 'OPEN', quota: 1, winners: [{ id: 'w2' }] },
      { id: 'dp3', moduleId: 'draw1', status: 'CLOSED', quota: 3, winners: [] },
      { id: 'dp4', moduleId: 'draw2', status: 'OPEN', quota: 3, winners: [] },
    ],
  };
}

const ALL = ['screen', 'notice', 'poll', 'quiz', 'qa', 'draw', 'photo'];
const DISPLAYS = {
  none: undefined,
  idle: { type: 'idle', moduleId: null, noticeId: null, at: '2026-12-20T08:00:00.000Z' },
  hidden: { type: 'poll', moduleId: 'poll1', noticeId: null, at: '2026-12-20T08:00:00.000Z', hidden: true },
  notice: { type: 'notice', moduleId: null, noticeId: 'n1', at: '2026-12-20T08:00:00.000Z' },
  drawReady: { type: 'draw', moduleId: 'draw1', noticeId: null, ready: true, programId: 'dp1', at: '2026-12-20T08:00:00.000Z', hidden: true },
  drawResult: { type: 'draw', moduleId: 'draw1', noticeId: null, drawId: 'h1', at: '2026-12-20T08:00:00.000Z' },
};

const INPUTS = [
  { type: 'idle' }, { type: ' IDLE ' }, { type: 'bogus' }, {}, { type: 'idle', hidden: true }, { type: 'idle', hidden: false },
  { type: 'notice', noticeId: 'n1' }, { type: 'notice', noticeId: 'n2' }, { type: 'notice', noticeId: 'nope' }, { type: 'notice' },
  { type: 'poll', moduleId: 'poll1' }, { type: 'poll', moduleId: 'pollDraft' }, { type: 'poll', moduleId: 'qa1' }, { type: 'poll', moduleId: 'zzz' }, { type: 'poll' },
  { type: 'quiz', moduleId: 'quizOpen' }, { type: 'quiz', moduleId: 'quizClosed' }, { type: 'quiz', moduleId: 'quizRevealed' },
  { type: 'qa', moduleId: 'qa1' }, { type: 'qa', moduleId: 'qa2' },
  { type: 'draw', moduleId: 'draw1' }, { type: 'draw', moduleId: 'draw2' }, { type: 'draw', moduleId: 'drawDraft' },
  { type: 'draw', moduleId: 'draw1', drawId: 'h1' }, { type: 'draw', moduleId: 'draw1', drawId: 'h2' }, { type: 'draw', moduleId: 'draw1', drawId: ' h1' },
  { type: 'draw', moduleId: 'draw1', drawId: 5 }, { type: 'draw', moduleId: 'drawDraft', drawId: 'h3' },
  { type: 'draw', moduleId: 'draw1', ready: true, programId: 'dp1' }, { type: 'draw', moduleId: 'draw1', ready: true, programId: 'dp2' },
  { type: 'draw', moduleId: 'draw1', ready: true, programId: 'dp3' }, { type: 'draw', moduleId: 'draw1', ready: true, programId: 'dp4' },
  { type: 'draw', moduleId: 'draw1', ready: true }, { type: 'draw', moduleId: 'draw1', ready: false, programId: 'dp1' },
  { type: 'draw', moduleId: 'draw1', ready: true, programId: 'dp1', drawId: 'h1' },
  { type: 'poll', moduleId: 'poll1', ready: true }, { type: 'poll', moduleId: 'poll1', programId: 'dp1' },
  { type: 'photo' },
  { hidden: true, expectedDisplay: { type: 'poll', moduleId: 'poll1', noticeId: '', drawId: '', at: '2026-12-20T08:00:00.000Z', hidden: true } },
  { hidden: false, expectedDisplay: { type: 'poll', moduleId: 'poll1', noticeId: '', drawId: '', at: '2026-12-20T08:00:00.000Z', hidden: true } },
  { hidden: true, expectedDisplay: { type: 'idle' } }, { hidden: true }, { hidden: 'yes', expectedDisplay: {} },
  { type: 'poll', moduleId: 'poll1', expectedDisplay: { type: 'idle', moduleId: '', noticeId: '', drawId: '', at: '2026-12-20T08:00:00.000Z', hidden: false } },
  { type: 'poll', moduleId: 'poll1', expectedDisplay: { type: 'poll', moduleId: 'poll1', noticeId: '', drawId: '', at: '2026-12-20T08:00:00.000Z', hidden: true } },
  { type: 'poll', moduleId: 'poll1', expectedDisplay: [] },
];

function scenarios() {
  const list = [];
  for (const [displayName, display] of Object.entries(DISPLAYS)) {
    for (const features of [ALL, ['screen'], ['screen', 'poll', 'qa'], []]) {
      for (const input of INPUTS) list.push({ displayName, features, input, display });
    }
  }
  return list;
}

async function run(engagement, scenario) {
  const workspace = baseWorkspace(structuredClone(scenario.display));
  const ctx = { command: 'display.set', input: structuredClone(scenario.input), event: { id: 'e1', stage: 'LIVE', features: scenario.features }, workspace, now: NOW, clean, fail };
  try {
    const result = await engagement.apply(ctx);
    return { ok: JSON.stringify(result), display: JSON.stringify(workspace.display === undefined ? null : workspace.display) };
  } catch (error) {
    return { error: [error.status, error.message, error.field || null, error.code || null], display: JSON.stringify(workspace.display === undefined ? null : workspace.display) };
  }
}

async function runAll(engagement) {
  const out = {};
  const all = scenarios();
  for (let index = 0; index < all.length; index += 1) {
    const scenario = all[index];
    const key = `${scenario.displayName}|${scenario.features.join(',')}|${JSON.stringify(scenario.input)}`;
    out[`${String(index).padStart(4, '0')} ${key}`] = await run(engagement, scenario);
  }
  return out;
}

// 2026-12-29: 행사 설정에서 기능 목록이 없어져 이 거절 문장만 바뀌었다. 상태·필드·코드·저장 모양은 고정 기록과 그대로 비교한다.
const reworded = (entry, words) => (entry.error ? { ...entry, error: entry.error.map((value) => (typeof value === 'string' ? words(value) : value)) } : entry);
const today = (value) => (value === '행사 설정에서 이 기능을 먼저 켜세요' ? '이 행사에서는 쓰지 않는 기능입니다' : value);
// 고정 기록은 그 뒤 추첨을 럭키드로우로 부르게 된 문구까지 담고 있다. 예전 구현과 견줄 때만 그 말을 맞춘다.
const recorded = (value) => value.replace(/추첨(?= (?:결과|프로그램))/u, '럭키드로우');

test('HT21: display.set behaves exactly like before the screens refactor (results, errors, stored keys and key order)', async () => {
  const current = await runAll(require('../server/commands/engagement'));
  const old = loadOld();
  if (process.env.DISPLAY_COMPAT_WRITE === '1') {
    assert.ok(old, `git ${BASE_COMMIT} is required to write the fixture`);
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, `${JSON.stringify(await runAll(old), null, 1)}\n`);
  }
  const frozen = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  assert.deepEqual(Object.keys(current), Object.keys(frozen), 'same scenario set');
  const successes = Object.values(frozen).filter((item) => item.ok).length;
  const failures = Object.values(frozen).filter((item) => item.error).length;
  assert.ok(successes > 100 && failures > 300, `the scenario matrix covers both outcomes (${successes} ok / ${failures} refused)`);
  for (const key of Object.keys(frozen)) assert.deepEqual(current[key], reworded(frozen[key], today), key);
  if (old) {
    const before = await runAll(old);
    for (const key of Object.keys(frozen)) assert.deepEqual(reworded(before[key], recorded), frozen[key], `old implementation: ${key}`);
  }
});

test('2026-12-25: an open Q&A and an entry draw go up while they wait; a stage draw, a draft and a closed Q&A without an answer do not', () => {
  const { resolveDisplayTarget } = require('../server/commands/engagement');
  const workspace = baseWorkspace(undefined);
  workspace.modules.push(
    { id: 'qaWait', type: 'qa', published: true, status: 'OPEN' },
    { id: 'entryOpen', type: 'draw', published: true, status: 'OPEN', entryMode: 'ENTRY', drawHistory: [] },
    { id: 'entryClosed', type: 'draw', published: true, status: 'CLOSED', entryMode: 'ENTRY', drawHistory: [] },
    { id: 'plainOpen', type: 'draw', published: true, status: 'OPEN', drawHistory: [{ id: 'h9', published: false }] },
    { id: 'plainClosed', type: 'draw', published: true, status: 'CLOSED', drawHistory: [] },
  );
  const ctx = { input: {}, event: { features: ALL }, workspace, now: NOW, clean, fail };
  const target = (type, moduleId) => resolveDisplayTarget(ctx, { type, moduleId });
  for (const [type, moduleId] of [['qa', 'qaWait'], ['draw', 'entryOpen'], ['draw', 'entryClosed'], ['draw', 'plainOpen']]) {
    assert.deepEqual(target(type, moduleId), { type, moduleId, noticeId: null }, `${moduleId} waits on the screen, with no result attached`);
  }
  assert.throws(() => target('qa', 'qa2'), { status: 409, message: '공개 승인된 질문이 없습니다' });
  for (const moduleId of ['draw2', 'plainClosed']) assert.throws(() => target('draw', moduleId), { status: 409, message: '럭키드로우 결과를 먼저 공개하세요' }, moduleId);
});

test('resolveDisplayTarget is exported and returns the same target keys, in the same order, that display.set stores', () => {
  const { resolveDisplayTarget } = require('../server/commands/engagement');
  const ctx = { input: {}, event: { features: ALL }, workspace: baseWorkspace(undefined), now: NOW, clean, fail };
  assert.deepEqual(Object.keys(resolveDisplayTarget(ctx, { type: 'idle' })), ['type', 'moduleId', 'noticeId']);
  assert.deepEqual(Object.keys(resolveDisplayTarget(ctx, { type: 'draw', moduleId: 'draw1', ready: true, programId: 'dp1' })), ['type', 'moduleId', 'noticeId', 'ready', 'programId']);
  assert.deepEqual(Object.keys(resolveDisplayTarget(ctx, { type: 'draw', moduleId: 'draw1', drawId: 'h1' })), ['type', 'moduleId', 'noticeId', 'drawId']);
  // 마스크(hidden)와 시각(at)은 쓰지 않는다.
  assert.equal(Object.hasOwn(resolveDisplayTarget(ctx, { type: 'idle', hidden: true }), 'hidden'), false);
  assert.equal(Object.hasOwn(resolveDisplayTarget(ctx, { type: 'poll', moduleId: 'poll1' }), 'at'), false);
});
