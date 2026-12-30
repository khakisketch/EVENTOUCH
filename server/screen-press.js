'use strict';

// TV 화면(/display/[token]) 앞에서 누르면 하는 일(소유자 2026-12-30: 「새로운 주소에 룰렛이 있으면 돌리고, 경품이면 스페이스만 눌러도 돌아가고 멈추게」).
//
// 설정은 콘솔에서 하고 돌리기·멈추기는 그 화면 앞에서 한다. 무엇을 하는지는 이 파일 한 곳에서만 정한다.
//   - 공개 봉투(screen-projection.js)는 pressOf의 답을 press로 싣고, TV는 누를 때 보고 있던 seen을 그대로 돌려보낸다.
//   - 명령(commands/screen-press.js)은 행사 행을 잠근 같은 트랜잭션에서 pressOf를 다시 계산해 seen이 같을 때만 한다.
// 그래서 그 TV에 지금 나오는 추첨·룰렛만 돌릴 수 있고, TV 둘이 함께 누르거나 콘솔과 겹쳐도 한 번만 된다.
//
//   do: 'spin' 돌리기 · 'stop' 멈추고 뽑기 · 'cell' 이름·번호 한 칸 더 보이기 · 'wheel' 룰렛 돌리기
//   do가 빈 글자면 눌러도 하지 않는다. why가 까닭이다: ENTRY(응모 받는 중) · DONE(다 뽑음) · CLOSED(끝낸 추첨) · REVEAL(다른 화면에서 앞 결과를 칸마다 여는 중)
//   null이면 누를 것이 없는 장면이다(공지·투표·가린 화면·결과 하나만 고정한 화면 등).
// target은 서버 안에서만 쓰고 봉투에는 싣지 않는다(publicPress).

const { exposedDrawSpin } = require('./draw-spin');
const { revealComplete } = require('./lucky-reveal');
const { wheelIdOf, wheelOf, wheelResults, stageResults } = require('./roulette-wheels');
const { publicWheel } = require('./public-events');

const list = (value) => (Array.isArray(value) ? value : []);
const object = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const text = (value) => (typeof value === 'string' ? value : '');

function wheelPress(workspace, shown, nowMs) {
  const wheel = wheelOf(workspace, shown.rouletteId);
  if (!wheel || !publicWheel(wheel, wheelResults(workspace, wheel.id), nowMs).open) return null;
  return { do: 'wheel', seen: `wheel:${wheel.id}:${stageResults(workspace, wheel.id).length}`, target: { rouletteId: wheel.id } };
}

function drawPress(workspace, features, content, shown, nowMs) {
  const module = list(workspace.modules).find((item) => item && item.id === shown.moduleId && item.type === 'draw');
  if (!module || module.published !== true || module.status === 'DRAFT') return null;
  const drawId = text(shown.drawId);
  const ready = shown.ready === true && !drawId;
  const history = list(module.drawHistory).filter((row) => row && row.published === true);
  const outcome = ready ? null : (drawId ? history.find((row) => row.id === drawId) : history[0]) || null;
  const programId = ready ? text(shown.programId) : outcome ? text(outcome.programId) : '';
  // 무대 추첨 프로그램이 아닌 것(예전 간단 추첨)은 콘솔에서 뽑고 공개한다.
  const program = programId ? list(workspace.drawPrograms).find((item) => item && item.id === programId && item.moduleId === module.id) : null;
  if (!program) return null;
  if (outcome && outcome.reveal && !revealComplete(outcome.reveal)) {
    const revealed = Number.isInteger(outcome.reveal.revealed) ? outcome.reveal.revealed : 0;
    return { do: 'cell', seen: `cell:${outcome.id}:${revealed}`, target: { programId: program.id, outcomeId: outcome.id, revealed } };
  }
  // 결과 하나를 고정한 TV는 새 결과를 따라가지 않으므로 돌리지 않는다(server/draw-spin.js와 같은 규칙).
  if (content.kind === 'program' && content.readyFollow !== true && drawId) return null;
  const spin = exposedDrawSpin(workspace, shown, nowMs, features);
  if (spin && spin.programId === program.id) {
    return { do: 'stop', seen: `stop:${program.id}:${spin.startedAt}`, target: { programId: program.id, startedAt: spin.startedAt } };
  }
  const winners = list(program.winners).filter((winner) => winner && !winner.cancelled).length;
  if (winners >= Number(program.quota)) return { do: '', why: 'DONE' };
  if (program.status !== 'OPEN' || program.published !== true) return { do: '', why: 'CLOSED' };
  if (program.requireEntry === true && module.status !== 'CLOSED') return { do: '', why: 'ENTRY' };
  // 앞 결과의 칸을 다 열기 전에는 draw.spin.start가 받지 않는다. 그 결과가 나온 뒤에 이 추첨을 띄운 화면은 준비 장면이라 여기까지 온다.
  if (list(module.drawHistory).some((row) => row && row.programId === program.id && !revealComplete(row.reveal))) return { do: '', why: 'REVEAL' };
  return { do: 'spin', seen: `spin:${program.id}:${winners}`, target: { programId: program.id, winners } };
}

/** content는 그 TV가 지금 그리는 내용이다(screen-projection.js effectiveContent). */
function pressOf(workspace, features, content, nowMs) {
  const source = object(workspace);
  const shownContent = object(content);
  const enabled = new Set(list(features));
  if (!enabled.has('screen') || !enabled.has('draw')) return null;
  const shown = shownContent.kind === 'follow' ? object(source.display) : shownContent.kind === 'program' ? object(shownContent.display) : {};
  if (shown.hidden === true) return null;
  if (shown.type === 'roulette') return wheelPress(source, { rouletteId: wheelIdOf(shown.rouletteId) }, nowMs);
  return shown.type === 'draw' ? drawPress(source, enabled, shownContent, shown, nowMs) : null;
}

/** 봉투에 싣는 모양. */
function publicPress(press) {
  if (!press) return null;
  return press.do ? { do: press.do, seen: press.seen } : { do: '', why: press.why };
}

module.exports = { pressOf, publicPress };
