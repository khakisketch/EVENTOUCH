'use strict';

// TV 연결: TV에서 주소(…/tv)를 열면 번호 6자리가 나오고, 콘솔에서 그 번호를 넣으면 그 TV가 이 행사의 화면이 된다.
//
// - 번호와 주소 토큰은 TV에게만 준다. 서버는 토큰의 해시만, 그것도 이 프로세스 메모리에 10분만 갖는다
//   (연결이 끝난 토큰만 display_screen_tokens에 해시로 남는다). 서버가 다시 뜨면 번호를 잊는다: 통신이 끊겼다 돌아온 TV는
//   자기 토큰으로 다시 묻고, 서버가 아는 번호면 그대로, 모르면 새 번호를 받는다.
// - 콘솔은 번호로 TV를 고를 뿐 토큰을 받지 않는다. 그래서 주소가 콘솔 화면·영수증·감사 어디에도 남지 않는다.
// - 남의 행사 TV를 번호로 맞혀 가져가지 못하게, 틀린 번호는 계정마다 10분에 10번까지만 받는다.
// - 이 요청은 로그인 없이 온다. 목록이 차면 새 TV를 돌려보내지 않고, 번호를 가장 많이 받아 간 주소의 가장 오래된 번호를 비운다.

const crypto = require('node:crypto');

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_WAITING = 5000;
const WRONG_LIMIT = 10;
const ISSUE_BURST = 20;
const ISSUE_REFILL_MS = 6000;

function createTvPairing({ now = () => Date.now(), randomCode, maxWaiting = MAX_WAITING } = {}) {
  const waiting = new Map(); // code -> { tokenHash, expiresMs, claimedBy, address }
  const wrong = new Map(); // accountId -> { count, since }
  const issued = new Map(); // address -> { tokens, at }
  const pick = randomCode || (() => String(crypto.randomInt(1000000)).padStart(6, '0'));
  const hashOf = (token) => crypto.createHash('sha256').update(token).digest('hex');

  function sweep(at) {
    for (const [code, entry] of waiting) if (entry.expiresMs <= at) waiting.delete(code);
    for (const [account, entry] of wrong) if (at - entry.since > CODE_TTL_MS) wrong.delete(account);
    for (const [address, entry] of issued) if (at - entry.at > ISSUE_BURST * ISSUE_REFILL_MS) issued.delete(address);
  }

  function limited(address, at) {
    const entry = issued.get(address);
    const tokens = Math.min(ISSUE_BURST, entry ? entry.tokens + (at - entry.at) / ISSUE_REFILL_MS : ISSUE_BURST);
    const blocked = tokens < 1;
    issued.set(address, { tokens: blocked ? tokens : tokens - 1, at });
    return blocked;
  }

  // Map은 넣은 차례를 지키므로 처음 만나는 것이 그 주소의 가장 오래된 번호다.
  function makeRoom() {
    const held = new Map();
    for (const entry of waiting.values()) held.set(entry.address, (held.get(entry.address) || 0) + 1);
    let busiest = null;
    for (const [address, count] of held) if (busiest === null || count > held.get(busiest)) busiest = address;
    for (const [code, entry] of waiting) if (entry.address === busiest) { waiting.delete(code); return; }
  }

  /** TV가 부른다. held는 TV가 이미 받은 토큰이다: 아직 살아 있는 번호면 그것을 다시 준다. null이면 잠시 뒤 다시 받아야 한다. */
  function issue(address = '', held = '') {
    const at = now();
    sweep(at);
    if (limited(String(address), at)) return null;
    const heldHash = held ? hashOf(held) : '';
    if (heldHash) for (const [code, entry] of waiting) if (entry.tokenHash === heldHash) return { code, token: held, expiresInMs: entry.expiresMs - at };
    if (waiting.size >= maxWaiting) makeRoom();
    let code = pick();
    for (let tries = 0; waiting.has(code) && tries < 50; tries += 1) code = pick();
    if (waiting.has(code)) return null;
    const token = crypto.randomBytes(32).toString('base64url');
    waiting.set(code, {
      tokenHash: hashOf(token), expiresMs: at + CODE_TTL_MS, claimedBy: null, address: String(address),
    });
    return { code, token, expiresInMs: CODE_TTL_MS };
  }

  /**
   * 콘솔이 부른다. 같은 작업(claimant)의 재시도는 같은 답을 받고, 다른 작업이 먼저 쓴 번호는 없는 번호다.
   * { tokenHash } | { reason: 'UNKNOWN' | 'TOO_MANY' }
   */
  function claim(code, accountId, claimant) {
    const at = now();
    sweep(at);
    const tries = wrong.get(accountId);
    if (tries && tries.count >= WRONG_LIMIT) return { reason: 'TOO_MANY' };
    const entry = waiting.get(code);
    if (!entry || (entry.claimedBy !== null && entry.claimedBy !== claimant)) {
      wrong.set(accountId, { count: (tries ? tries.count : 0) + 1, since: tries ? tries.since : at });
      return { reason: 'UNKNOWN' };
    }
    entry.claimedBy = claimant;
    return { tokenHash: entry.tokenHash };
  }

  /** 저장이 되지 않은 연결은 번호를 돌려놓는다(TV는 같은 번호를 계속 보여 준다). */
  function release(code, claimant) {
    const entry = waiting.get(code);
    if (entry && entry.claimedBy === claimant) entry.claimedBy = null;
  }

  /** 번호가 맞는지만 본다(이름을 묻기 전에 콘솔이 확인한다). 틀린 횟수에는 넣는다. */
  function check(code, accountId) {
    const claimed = claim(code, accountId, `check:${accountId}`);
    if (claimed.tokenHash) release(code, `check:${accountId}`);
    return claimed.reason ? { ok: false, reason: claimed.reason } : { ok: true };
  }

  return { issue, claim, release, check, size: () => waiting.size };
}

// 이 프로세스의 TV 연결 대기 목록 하나.
const tvPairing = createTvPairing();

module.exports = { CODE_TTL_MS, createTvPairing, tvPairing };
