'use strict';

// 만들거나 띄우면 그 기능이 저절로 켜진다(owner 2026-12-28: 「이미 이벤트를 만들었는데 사용할 기능이 왜 필요한가」).
// 콘솔에는 기능 목록이 없다. 참가자 휴대폰·TV는 지금처럼 켜진 기능만 보여 주므로, 만드는 명령이 같은 트랜잭션에서 켠다.
// 끄는 길은 두 가지다: 만든 것을 지우거나 비공개로 돌리기, 그리고 부스 설정의 「부스 사용」 스위치(event.features).
// 부스(stamp)·장소 안내(venue)는 그 화면이 스스로 켜고 끄므로 여기서 켜지 않는다.

const MODULE_TYPES = new Set(['poll', 'quiz', 'qa', 'draw', 'survey', 'photo', 'board']);

const BY_COMMAND = {
  'quiz.bulk.save': ['quiz'],
  'quiz.edit.save': ['quiz'],
  'quiz.set.save': ['quiz'],
  'quiz.config.save': ['quiz'],
  'quiz.live.start': ['quiz'],
  // 당첨은 경품 지급으로 이어지므로 추첨을 만들면 경품도 함께 켠다.
  'draw.program.save': ['draw', 'reward'],
  'lucky.config.save': ['draw'],
  'lucky.config.save-reviewed': ['draw'],
  'lucky.preassign': ['draw'],
  'lucky.preassign-reviewed': ['draw'],
  'lucky.preassign-range-reviewed': ['draw'],
  'roulette.config.save': ['draw', 'reward'],
  'roulette.config.save-reviewed': ['draw', 'reward'],
  'team.save': ['poll'],
  'vote.config.save': ['poll'],
  'scene.save': ['screen'],
  'live.style.save': ['screen'],
  'display.set': ['screen'],
  'screen.create': ['screen'],
  'screen.content.set': ['screen'],
  'reward.create': ['reward'],
  'reward.assign': ['reward'],
  'reward.fulfill': ['reward'],
};

function wanted(command, input) {
  if (command === 'module.save') {
    const type = String((input && input.type) || '').trim().toLowerCase();
    return MODULE_TYPES.has(type) ? [type] : [];
  }
  return BY_COMMAND[command] || [];
}

/** 켜야 하면 event.features를 늘리고 true를 돌려준다(부르는 쪽이 행사 행도 저장한다). */
function switchOnFeatures(event, command, input) {
  const current = Array.isArray(event.features) ? event.features : [];
  const missing = wanted(command, input).filter((feature) => !current.includes(feature));
  if (!missing.length) return false;
  event.features = [...current, ...missing];
  return true;
}

module.exports = { switchOnFeatures };
