'use strict';

// 만들거나 띄우면 그 기능이 저절로 켜진다(owner 2026-12-28: 「이미 이벤트를 만들었는데 사용할 기능이 왜 필요한가」).
// 콘솔에는 기능 목록이 없다. 참가자 휴대폰·TV는 지금처럼 켜진 기능만 보여 주므로, 만드는 명령이 같은 트랜잭션에서 켠다.
// 끄는 길은 두 가지다: 만든 것을 지우거나 비공개로 돌리기, 그리고 부스 설정의 「부스 사용」 스위치(event.features).
// 부스(stamp)는 「부스 사용」 스위치가 켜고 끄므로 여기서 켜지 않는다.
// 결제(payment)는 참가비를 정하는 화면이 맡는다.

const { madeWheels } = require('./roulette-wheels');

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
  'reward.unreceive': ['reward'],
  'venue.save': ['venue'],
  'venue.publish': ['venue'],
  'venue.publish-reviewed': ['venue'],
};

const list = (value) => (Array.isArray(value) ? value : []);
// 휴대폰에 띄우는 것이 실제로 만들어져 있을 때만 그 기능을 켠다(없는 룰렛을 띄우려는 요청은 지금처럼 거절된다).
const SPOTLIGHT = {
  quiz: ['quiz', (workspace) => list(workspace.modules).some((item) => item && item.type === 'quiz')],
  roulette: ['draw', (workspace) => madeWheels(workspace).length > 0],
  lucky: ['draw', (workspace) => list(workspace.luckyNumbers).length > 0],
  vote: ['poll', (workspace) => list(workspace.teams).length > 0],
};

function moduleFeature(workspace, id) {
  const found = list(workspace && workspace.modules).find((item) => item && item.id === String(id || '').trim());
  return found && MODULE_TYPES.has(found.type) ? [found.type] : [];
}

function wanted(command, input, workspace) {
  if (command === 'module.save') {
    const type = String((input && input.type) || '').trim().toLowerCase();
    return MODULE_TYPES.has(type) ? [type] : [];
  }
  // 예전에 기능을 꺼 둔 행사에 남아 있는 사진·게시글도 승인하면 참가자에게 보인다.
  if (command === 'photo.moderate' || command === 'post.moderate') {
    if (String((input && input.status) || '').trim().toUpperCase() !== 'APPROVED') return [];
    return [command === 'photo.moderate' ? 'photo' : 'board'];
  }
  // 예전에 기능을 꺼 둔 행사의 이벤트도 다시 열거나 휴대폰에 띄우면 켜진다.
  if (command === 'module.status') return String((input && input.status) || '').trim().toUpperCase() === 'OPEN' ? moduleFeature(workspace, input.id) : [];
  if (command === 'attendee.spotlight.set') {
    const kind = String((input && input.kind) || '').trim();
    if (kind === 'module') return moduleFeature(workspace, input.moduleId);
    if (!Object.hasOwn(SPOTLIGHT, kind)) return [];
    const [feature, made] = SPOTLIGHT[kind];
    return made(workspace || {}) ? [feature] : [];
  }
  // 완주 경품은 켤 때만: 지급에 경품 기능이 필요하다(끄거나 지우는 저장은 그대로 둔다).
  if (command === 'stamp.goal.save') return input && input.prize && input.enabled !== false ? ['reward'] : [];
  return BY_COMMAND[command] || [];
}

/** 켜야 하면 event.features를 늘리고 true를 돌려준다(부르는 쪽이 행사 행도 저장한다). */
function switchOnFeatures(event, command, input, workspace) {
  const current = Array.isArray(event.features) ? event.features : [];
  const missing = wanted(command, input, workspace).filter((feature) => !current.includes(feature));
  if (!missing.length) return false;
  event.features = [...current, ...missing];
  return true;
}

module.exports = { switchOnFeatures };
