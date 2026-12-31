'use strict';

// screen.press: TV 화면(/display/[token]) 앞에서 누른 한 번. 무엇을 하는지는 server/screen-press.js가 정한다.
//
//   - 하는 이는 운영자도 참가자도 아닌 그 스크린이다. 권한은 그 TV의 주소(해제되지 않은 토큰)이고, 그 TV에 지금 나오는
//     추첨·룰렛만, TV가 보고 있던 상태(seen) 그대로일 때만 돌릴 수 있다. 운영자·참가자의 길로는 부를 수 없다(domain.js).
//   - 잠금 → 영수증 → 적용 → 활동 기록의 차례는 다른 명령과 같다. 활동 기록에는 스크린 이름이 남는다.
//   - 당첨은 콘솔에서 누를 때와 같은 명령(draw.spin.start · draw.program.run · draw.reveal.next)이 정한다.
//   - 답과 영수증에는 무엇을 했는지만 담는다. 당첨자와 경품은 그 화면이 공개 봉투로 받는다.

const attendeeExperience = require('./attendee-experience');
const { failure } = require('./shared.ts');
const { createEventView, liveScreen } = require('../screen-projection');
const { activeDrawSpin, displayShowsProgramDraw } = require('../draw-spin');
const { WHEEL_TURN_MS, stageResults } = require('../roulette-wheels');

const COMMANDS = new Set(['screen.press']);

/** 이 주소의 스크린. 없거나 해제됐으면 읽기와 같은 404, 끝난 행사는 410이다. 행사 행을 잠근 뒤에 부른다. */
async function resolveScreen(client, event, workspace, tokenHash) {
  const found = await client.query(
    'SELECT screen_id FROM display_screen_tokens WHERE token_hash = $1 AND event_id = $2 AND revoked_at IS NULL',
    [String(tokenHash), event.id]
  );
  const screen = found.rows[0] ? liveScreen(workspace.screens, found.rows[0].screen_id) : null;
  if (!screen) throw failure(404, '스크린 주소를 확인할 수 없습니다', undefined, 'SCREEN_NOT_FOUND');
  if (['ENDED', 'ARCHIVED'].includes(String(event.stage || '').toUpperCase())) {
    throw failure(410, '행사가 종료되어 이 스크린을 더 이상 쓸 수 없습니다', undefined, 'SCREEN_EVENT_CLOSED');
  }
  return screen;
}

async function apply(ctx) {
  const nowMs = Date.parse(ctx.now);
  const view = createEventView({ event_id: ctx.event.id, slug: ctx.event.slug, event_payload: ctx.event, workspace_payload: ctx.workspace, er: 0, wr: 0 }, nowMs);
  const press = view.press(ctx.screen);
  if (!press || !press.do || press.seen !== ctx.input.seen) {
    throw ctx.fail(409, '화면이 그사이 바뀌었습니다. 다시 눌러 주세요', 'seen', 'SCREEN_PRESS_STALE');
  }
  const { target } = press;
  if (press.do === 'wheel') {
    const last = stageResults(ctx.workspace, target.rouletteId).at(-1);
    if (last && nowMs < Date.parse(last.at) + WHEEL_TURN_MS) throw ctx.fail(409, '돌림판이 아직 돌고 있습니다', undefined, 'SCREEN_PRESS_STALE');
    const spun = attendeeExperience.spinRouletteOnStage(ctx, target.rouletteId, ctx.screen.id);
    return { body: { did: 'wheel' }, auditDetail: `${spun.name || '룰렛'} 돌리기 · ${spun.label}` };
  }

  const run = (command, input) => attendeeExperience.apply({ ...ctx, command, input });
  const { program, count, units } = attendeeExperience.stageRunPlan(ctx, target.programId);
  const name = String(program.name || '추첨');
  if (press.do === 'cell') {
    await run('draw.reveal.next', { id: program.id, outcomeId: target.outcomeId, expectedRevealed: target.revealed });
    return { body: { did: 'cell' }, auditDetail: `${name} 한 칸 더 보이기` };
  }
  if (press.do === 'spin') {
    // 회전은 행사에 하나라 새 시작이 앞의 것을 대신한다. 다른 TV에서 돌던 추첨을 말없이 멈추게 하지 않는다.
    const other = activeDrawSpin(ctx.workspace, nowMs);
    if (other && other.programId !== program.id) throw ctx.fail(409, '다른 화면에서 추첨이 돌고 있습니다. 그 추첨이 끝난 뒤 돌리세요', undefined, 'DRAW_SPIN_BUSY');
    // 멈출 때 뽑을 수 없는 추첨은 돌리지 않는다: 무대에서 멈추지 못한 채 남는다.
    if (units < count) throw ctx.fail(409, '지금 뽑을 수 있는 사람이 모자랍니다', undefined, 'DRAW_POOL_EMPTY');
    await run('draw.spin.start', { programId: program.id, expectedWinners: target.winners });
    return { body: { did: 'spin' }, auditDetail: `${name} 돌리기` };
  }
  const spin = { programId: program.id, startedAt: target.startedAt };
  if (units < count) {
    // 도는 사이에 사람이 나가 모자라게 됐으면 뽑지 않고 멈추기만 한다.
    await run('draw.spin.cancel', spin);
    return { body: { did: 'cancel' }, auditDetail: `${name} 멈춤 · 뽑을 사람이 모자람` };
  }
  // 행사 대형 화면이 같은 추첨을 보이고 있으면 그 화면도 이 결과로 바뀐다(콘솔의 「멈추기」와 같다).
  const onMain = displayShowsProgramDraw(ctx.workspace.display, program, ctx.workspace.modules);
  await run('draw.program.run', { id: program.id, count, expectedSpin: spin, ...(onMain ? { showOnScreen: true } : {}) });
  return { body: { did: 'stop' }, auditDetail: `${name} 멈추고 뽑기` };
}

module.exports = { COMMANDS, resolveScreen, apply };
