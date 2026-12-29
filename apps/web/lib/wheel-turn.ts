// 돌림판의 각도(도). 첫 칸의 가운데가 맨 위이고 칸은 시계 방향으로 놓인다. 참가자 휴대폰(RouletteCard)과 TV(WheelScene)가 같은 칸에서 같은 자리에 멈춘다.

/** 이만큼 돌리면 그 칸의 가운데가 화살표 아래에 온다. */
export function wheelRest(index: number, count: number): number {
  return (360 - index * (360 / count)) % 360;
}

/** TV의 돌림판이 도는 빠르기(1ms마다 도): 1초에 두 바퀴. */
export const WHEEL_SPEED = 0.72;
/** 누른 뒤 이 시간에 걸쳐 그 빠르기가 된다. */
const WIND_UP_MS = 240;

/** 누른 뒤 서버의 답을 기다리며 도는 동안의 각도. */
export function wheelFree(from: number, elapsed: number): number {
  const time = Math.max(0, elapsed);
  return from + WHEEL_SPEED * (time < WIND_UP_MS ? (time * time) / (2 * WIND_UP_MS) : time - WIND_UP_MS / 2);
}

/** from에서 천천히 느려져 span 뒤에 정확히 rest에서 멈춘다. 처음 빠르기가 WHEEL_SPEED에 가깝도록 바퀴 수를 고른다. */
export function wheelGlide(from: number, rest: number, span: number): (elapsed: number) => number {
  const short = (((rest - from) % 360) + 360) % 360;
  const distance = short + 360 * Math.max(0, Math.round(((WHEEL_SPEED * span) / 3 - short) / 360));
  const power = distance ? Math.min(4, Math.max(2, (WHEEL_SPEED * span) / distance)) : 1;
  return (elapsed) => (elapsed >= span ? from + distance : from + distance * (1 - (1 - Math.max(0, elapsed) / span) ** power));
}
