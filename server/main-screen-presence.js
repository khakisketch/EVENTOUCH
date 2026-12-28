'use strict';

// 예전 방식으로 연 행사 대형 화면(/screen/<행사 주소>)이 지금 어디엔가 열려 있는지.
// 이 주소는 화면마다의 토큰이 없어 DB에 통신 기록이 남지 않는다. 그래서 그 화면이 내용을 읽을 때마다 여기에 시각만 적는다.
// 콘솔은 열려 있을 때만 「어느 화면에 띄울까요?」에 이 화면을 함께 보여 준다. 프로세스 메모리라 다시 뜨면 다음 읽기에 채워진다.

const CONNECTED_MS = 75000;
const MAX_SLUGS = 5000;
const seen = new Map(); // slug -> ms

function touchMainScreen(slug, at = Date.now()) {
  const key = String(slug || '');
  if (!key) return;
  seen.delete(key);
  seen.set(key, at);
  if (seen.size > MAX_SLUGS) seen.delete(seen.keys().next().value);
}

function mainScreenPresence(slug, at = Date.now()) {
  const last = seen.get(String(slug || ''));
  return {
    lastSeenAt: last === undefined ? null : new Date(last).toISOString(),
    connected: last !== undefined && at - last <= CONNECTED_MS,
  };
}

module.exports = { touchMainScreen, mainScreenPresence };
