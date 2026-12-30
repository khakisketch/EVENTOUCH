'use strict';

// 추첨 회전(무대 연출) 상태 — 기획서 RT-06·RT-07·HT15.
//
// 회전은 당첨을 정하지 않는다. 당첨은 draw.program.run만 정하고, 회전은 "지금 무대에서 이 추첨의 번호가 돌고 있다"는
// 서버 상태 하나다: 행사당 하나, workspace.drawSpin = { programId, moduleId, startedAt, by }.
//   - 시작(draw.spin.start)은 행사 대형 화면이나 TV(독립 스크린) 한 대라도 그 프로그램의 추첨 장면을 보일 때만 된다
//     (programDrawOnAir). 결과 하나를 고정한 TV는 돌지 않으므로 세지 않는다.
//     새 시작은 이전 회전을 대신한다(마지막 시작이 이긴다). 회전은 결과를 정하지 않으므로 겨룰 것이 없다.
//     TV 앞에서 누른 시작만은 다른 추첨이 도는 동안 하지 않는다(commands/screen-press.js, 409 DRAW_SPIN_BUSY).
//   - 결과(draw.program.run)가 같은 트랜잭션에서 회전을 지운다(결과가 회전을 대신한다). 취소는 draw.spin.cancel.
//     「멈추고 추첨」은 멈추는 회전을 expectedSpin { programId, startedAt }으로 가리킨다: 그 회전이 지금도 돌 때만
//     뽑으므로 회전 하나에 결과는 하나다(두 운영자가 함께 멈춰도 한쪽은 409 DRAW_SPIN_ENDED).
//     회전을 이어받은 결과 행에는 spun: true를 남겨, 회전을 못 본 스크린도 같은 착지 규칙(drawnAt + 1.5초)을 쓴다.
//   - 어떤 명령이든 끝난 뒤 settleDrawSpin이 한 곳에서 정리한다(server/commands/domain.js): 그 추첨 장면을 보이는 화면이
//     하나도 없거나(대형 화면의 가리기·복원은 제외), 프로그램이 더는 돌 수 없거나, 기능이 꺼졌거나, 만료된 회전은 지운다.
//     그래서 다른 장면을 거쳐 120초 안에 돌아와도 시작하지 않은 회전이 되살아나지 않는다.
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

// TV(독립 스크린)가 이 추첨을 돌릴 수 있는 장면으로 보이는가: 준비 장면이거나 최신 결과를 따라가는 장면.
function screenShowsProgramDraw(screen, program, modules) {
  const target = object(screen);
  if (target.deletedAt || target.revokedAt) return false;
  const content = object(target.content);
  if (content.kind !== 'program') return false;
  const shown = object(content.display);
  if (typeof shown.drawId === 'string' && shown.drawId) return false;
  return displayShowsProgramDraw(shown, program, modules);
}

// 이 추첨 장면이 어느 화면에든 나오고 있는가. masked가 true면 가려 둔 대형 화면도 센다(가리기는 회전을 끝내지 않는다).
function programDrawOnAir(workspace, program, { masked = false } = {}) {
  const source = object(workspace);
  const main = masked ? { ...object(source.display), hidden: false } : source.display;
  return displayShowsProgramDraw(main, program, source.modules) ||
    list(source.screens).some((screen) => screenShowsProgramDraw(screen, program, source.modules));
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
// remainingMs는 이 투영 시점의 남은 시간이다: 콘솔은 자기 시계가 아니라 받은 순간 + remainingMs로 끝을 잰다.
function operatorDrawSpin(workspace, nowMs) {
  const spin = activeDrawSpin(workspace, nowMs);
  return spin ? {
    programId: spin.programId,
    moduleId: spin.moduleId,
    startedAt: spin.startedAt,
    expiresAt: new Date(spin.expiresMs).toISOString(),
    remainingMs: Math.max(0, spin.expiresMs - nowMs),
  } : null;
}

// 명령 하나가 끝난 뒤의 정리(같은 트랜잭션). 회전은 그 추첨 장면이 방송 중일 때만 산다.
// 지우면 true. features는 행사 기능 목록(Set 또는 배열).
function settleDrawSpin(workspace, features, nowMs) {
  const source = object(workspace);
  if (!Object.hasOwn(source, 'drawSpin')) return false;
  const enabled = features instanceof Set ? features : new Set(list(features));
  const spin = activeDrawSpin(source, nowMs);
  const program = spin ? spinnableProgram(source, spin.programId) : null;
  const live = Boolean(spin && program && program.moduleId === spin.moduleId && enabled.has('draw') && enabled.has('screen') &&
    programDrawOnAir(source, program, { masked: true }));
  if (live) return false;
  delete workspace.drawSpin;
  return true;
}

module.exports = {
  DRAW_SPIN_MAX_MS,
  storedDrawSpin,
  activeDrawSpin,
  displayShowsProgramDraw,
  programDrawOnAir,
  spinnableProgram,
  exposedDrawSpin,
  publicDrawSpin,
  operatorDrawSpin,
  settleDrawSpin,
};
