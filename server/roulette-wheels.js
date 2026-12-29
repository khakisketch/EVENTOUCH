'use strict';

// 룰렛을 여러 개 만든다(owner 2026-12-29: 「룰렛을 많이 만들어도 된다」). 어느 룰렛의 설정이고 결과인지는 이 파일만 정한다.
//   행사에 하나뿐이던 때의 룰렛은 예전 자리(rouletteConfig·rouletteConfigVersion)에 그대로 있고, id는 빈 글자다.
//   새로 만드는 룰렛은 roulettes에 { id, name, version, prizes, status, startsAt, endsAt }로 하나씩 들어간다.
//   나온 결과는 모두 rouletteResults에 모인다. 예전 자리의 룰렛이 아닌 것만 rouletteId를 단다.
// 그래서 저장된 예전 행사를 고치지 않고 읽는다. 한 사람은 룰렛마다 한 번씩 돌린다.

const WHEELS_MAX = 20;

const list = (value) => (Array.isArray(value) ? value : []);
const record = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : null);
/** 룰렛을 가리키는 값(display·spotlight·결과·경품의 rouletteId). 없으면 예전 자리의 룰렛이다. */
const wheelIdOf = (value) => (typeof value === 'string' ? value.trim() : '');

/** 이 행사의 룰렛 전부, 만든 차례대로. config는 저장된 값 그대로다. */
function wheelsOf(workspace) {
  const source = record(workspace) || {};
  const first = record(source.rouletteConfig);
  return [
    ...(first ? [{ id: '', name: wheelIdOf(first.name), config: first }] : []),
    ...list(source.roulettes).filter((item) => record(item) && wheelIdOf(item.id)).map((item) => ({ id: item.id, name: wheelIdOf(item.name), config: item })),
  ];
}

function wheelOf(workspace, id) {
  return wheelsOf(workspace).find((wheel) => wheel.id === wheelIdOf(id)) || null;
}

/** 그 룰렛에서 나온 결과만. */
function wheelResults(workspace, id) {
  return list(record(workspace) && workspace.rouletteResults).filter((item) => record(item) && wheelIdOf(item.rouletteId) === wheelIdOf(id));
}

/** 경품을 넣었거나 누가 돌린 룰렛. 새 행사의 빈 예전 자리는 만든 것이 아니다. */
function madeWheels(workspace) {
  return wheelsOf(workspace).filter((wheel) => list(wheel.config.prizes).length > 0 || wheelResults(workspace, wheel.id).length > 0);
}

module.exports = { WHEELS_MAX, wheelIdOf, wheelsOf, wheelOf, wheelResults, madeWheels };
