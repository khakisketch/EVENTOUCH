'use strict';

// 추첨 회전(무대 연출) 상태 — 기획서 RT-06·RT-07·HT15.
//
// 회전은 당첨을 정하지 않는다. 당첨은 draw.program.run만 정하고, 회전은 "지금 무대에서 이 추첨의 번호가 돌고 있다"는
// 서버 상태 하나다: 행사당 하나, workspace.drawSpin = { programId, moduleId, startedAt, by }.
//   - 시작(draw.spin.start)은 행사 대형 화면이 그 프로그램의 추첨 장면을 가리지 않고 보일 때만 된다(displayShowsProgramDraw).
//     새 시작은 이전 회전을 대신한다(마지막 시작이 이긴다). 회전은 결과를 정하지 않으므로 겨룰 것이 없다.
//   - 결과(draw.program.run)가 같은 트랜잭션에서 회전을 지운다(결과가 회전을 대신한다). 취소는 draw.spin.cancel.
//   - 행사 대형 화면이 다른 장면으로 바뀌면(display.set 대상 변경) 그 회전은 지운다. 가리기·복원은 지우지 않는다.
//   - DRAW_SPIN_MAX_MS가 지난 회전은 없는 것으로 본다. 화면은 그 순간을 시각 경계(nextEdgeAt)로 받아 멈춘다.
// 공개 화면(대형 화면·독립 스크린)은 { programId, startedAt }(서버 시각)만 받는다. 그 화면이 같은 추첨 장면을 보이고
// 가리지 않았을 때만이다. 누가 시작했는지(by)는 공개하지 않는다.

// MC가 말을 이어 가는 동안 멈추지 않을 만큼 길고, 운영자가 자리를 비웠을 때 무대가 끝없이 돌지 않을 만큼 짧은 값.
const DRAW_SPIN_MAX_MS = 120000;

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

// 저장된 회전의 모양만 본다(시각은 보지 않는다). 모양이 어긋나면 없는 것으로 본다.
function storedDrawSpin(workspace) {
  const spin = object(object(workspace).drawSpin);
  const startedMs = Date.parse(spin.startedAt);
  if (typeof spin.programId !== 'string' || !spin.programId || typeof spin.moduleId !== 'string' || !spin.moduleId ||
      typeof spin.startedAt !== 'string' || !Number.isFinite(startedMs)) return null;
  return { programId: spin.programId, moduleId: spin.moduleId, startedAt: spin.startedAt, startedMs, expiresMs: startedMs + DRAW_SPIN_MAX_MS };
}

// 지금 유효한 회전. 만료(DRAW_SPIN_MAX_MS)된 것은 null.
function activeDrawSpin(workspace, nowMs) {
  const spin = storedDrawSpin(workspace);
  return spin && nowMs < spin.expiresMs ? spin : null;
}

function activeWinnerCount(program) {
  return list(object(program).winners).filter((winner) => winner && !winner.cancelled).length;
}

// 이 화면 선택(display: 저장된 것이든 공개 투영이든 같은 모양)이 이 프로그램의 추첨 장면을 보이는가.
// 추첨 장면이고 가리지 않았고 모듈이 같으며, 준비 화면이면 같은 프로그램, 결과 화면이면 보이는 결과가 이 프로그램의 것이어야 한다.
// (같은 모듈의 다른 프로그램 결과 위에서 돌면 무대 제목이 다른 프로그램 이름이 된다.)
function displayShowsProgramDraw(display, program, modules) {
  const shown = object(display);
  const target = object(program);
  if (shown.type !== 'draw' || shown.hidden === true || typeof target.id !== 'string' || !target.id) return false;
  if (typeof shown.moduleId !== 'string' || !shown.moduleId || shown.moduleId !== target.moduleId) return false;
  const drawId = typeof shown.drawId === 'string' ? shown.drawId : '';
  if (shown.ready === true && !drawId) return shown.programId === target.id;
  const module = list(modules).find((item) => item && item.id === shown.moduleId && item.type === 'draw');
  const history = list(object(module).drawHistory).filter((row) => row && row.published === true);
  const result = drawId ? history.find((row) => row.id === drawId) : history[0];
  return Boolean(result) && result.programId === target.id;
}

// 회전을 보일 수 있는 프로그램인가: 공개된 진행 중 프로그램, 남은 자리, 공개된 추첨 모듈.
function spinnableProgram(workspace, programId) {
  const program = list(object(workspace).drawPrograms).find((item) => item && item.id === programId);
  if (!program || program.status !== 'OPEN' || program.published !== true) return null;
  if (!(Number(program.quota) > activeWinnerCount(program))) return null;
  const module = list(object(workspace).modules).find((item) => item && item.id === program.moduleId && item.type === 'draw');
  if (!module || module.published !== true || module.status === 'DRAFT') return null;
  return program;
}

// 공개 화면 하나가 받을 회전. display는 그 화면이 실제로 그리는 선택(공개 투영)이다.
// 결과: { programId, startedAt, expiresMs } | null. expiresMs는 서버 안에서만 쓴다(시각 경계).
function exposedDrawSpin(workspace, display, nowMs, features) {
  const enabled = features instanceof Set ? features : new Set(list(features));
  if (!enabled.has('draw') || !enabled.has('screen')) return null;
  const spin = activeDrawSpin(workspace, nowMs);
  if (!spin) return null;
  const program = spinnableProgram(workspace, spin.programId);
  if (!program || program.moduleId !== spin.moduleId) return null;
  if (!displayShowsProgramDraw(display, program, object(workspace).modules)) return null;
  return { programId: spin.programId, startedAt: spin.startedAt, expiresMs: spin.expiresMs };
}

// 공개 화면 계약의 모양: { programId, startedAt } | null.
function publicDrawSpin(workspace, display, nowMs, features) {
  const spin = exposedDrawSpin(workspace, display, nowMs, features);
  return spin ? { programId: spin.programId, startedAt: spin.startedAt } : null;
}

// 운영 콘솔이 읽는 모양: 지금 유효한 회전과 만료 시각. 만료·모양 불일치는 null.
function operatorDrawSpin(workspace, nowMs) {
  const spin = activeDrawSpin(workspace, nowMs);
  return spin ? { programId: spin.programId, moduleId: spin.moduleId, startedAt: spin.startedAt, expiresAt: new Date(spin.expiresMs).toISOString() } : null;
}

module.exports = {
  DRAW_SPIN_MAX_MS,
  storedDrawSpin,
  activeDrawSpin,
  displayShowsProgramDraw,
  spinnableProgram,
  exposedDrawSpin,
  publicDrawSpin,
  operatorDrawSpin,
};
