"use strict";

// 독립 스크린의 전달 규칙(HT12~HT16, HT20)을 순수 reducer로 시험한다. 브라우저·타이머 없이:
// SSE 정상이면 폴링이 없고, 오류·워치독이면 5초(추첨·퀴즈 1초) 폴링으로 내려가며, 같거나 오래된 판은 버리고,
// 재연결 뒤 첫 state에서 폴링이 멈추고, 해제·종료는 되돌아오지 않으며, 체크인 항목은 서버 시계로 스스로 만료된다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("../apps/web/node_modules/typescript");

const root = path.join(__dirname, "..");
const file = "apps/web/app/display/[token]/screen-feed.ts";
const source = fs.readFileSync(path.join(root, file), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const sandbox = { exports: {}, require: (name) => { assert.equal(name, "react"); return { useEffect() {}, useReducer() {}, useRef() {} }; } };
vm.runInNewContext(js, sandbox);
const feed = sandbox.exports;
// vm 안에서 만든 값은 프로토타입이 달라 deepEqual 전에 평범한 값으로 바꾼다.
const plain = (value) => JSON.parse(JSON.stringify(value));

const T0 = 1_800_000_000_000;
let hashCounter = 0;
function envelope({ er = 5, wr = 7, t = T0, h, kind = "welcome", name = "입구", extra = {} } = {}) {
  hashCounter += 1;
  return {
    v: `${er}.${wr}`, t, h: h ?? `h${hashCounter}`, serverTimeMs: t, status: "ok", screen: { name, kind }, nextEdgeAt: null,
    welcome: { eventName: "행사", date: "2026-12-20", venueName: "홀" }, ...extra,
  };
}
const boardEnvelope = (opts = {}, workspace = {}) => envelope({
  kind: "follow", ...opts,
  extra: { welcome: undefined, board: { event: { slug: "ev", name: "행사" }, workspace: { display: { type: "idle" }, modules: [], ...workspace } } },
});
const checkinEnvelope = (items, opts = {}) => envelope({
  kind: "checkins", ...opts,
  extra: { welcome: undefined, checkins: { desk: { name: "입구 A", action: "IN" }, items } },
});
const item = (key, expiresAt, extra = {}) => ({ key, action: "IN", at: expiresAt - 10_000, expiresAt, ...extra });

const reduce = (state, ...actions) => actions.reduce((current, action) => feed.reduceFeed(current, action), state);
const received = (env, via, now = T0 + 10) => ({ type: "received", envelope: env, via, now });
const lost = (now = T0 + 20) => ({ type: "stream-lost", now });
const booted = (env = envelope(), now = T0 + 10) => reduce(feed.initialFeed(), received(env, "get", now));
const liveState = (env = envelope(), now = T0 + 10) => reduce(booted(env, now), received(env, "sse", now + 5));

test("boot reads once, then connecting; the first state or ping makes it live and nothing polls", () => {
  const start = feed.initialFeed();
  assert.equal(start.phase, "boot");
  assert.equal(feed.selectView(start).kind, "loading");
  assert.equal(feed.pollPlan(start).active, false, "no poll timer while booting");

  const connecting = booted();
  assert.equal(connecting.phase, "connecting");
  assert.equal(feed.pollPlan(connecting).active, false, "no poll timer while connecting");

  const viaState = reduce(connecting, received(envelope({ wr: 8, t: T0 + 100 }), "sse"));
  assert.equal(viaState.phase, "live");
  assert.equal(feed.pollPlan(viaState).active, false, "no poll timer while live");

  const viaPing = reduce(connecting, { type: "ping", now: T0 + 50 });
  assert.equal(viaPing.phase, "live", "a ping also proves the first connection");
  assert.equal(feed.pollPlan(viaPing).active, false);
  assert.equal(viaPing.lastOkAt, T0 + 50);
});

test("an error or the watchdog drops a live screen to fallback polling at 5 s, 1 s while a draw or quiz is on", () => {
  const live = liveState();
  const fallback = reduce(live, lost());
  assert.equal(fallback.phase, "fallback");
  assert.deepEqual(plain(feed.pollPlan(fallback)), { active: true, intervalMs: 5000 });
  assert.equal(fallback.envelope.h, live.envelope.h, "the last frame stays while polling");
  assert.equal(feed.POLL_MS, 5000);
  assert.equal(feed.ACTIVE_POLL_MS, 1000);
  assert.equal(feed.POLL_TIMEOUT_MS, 8000);
  assert.equal(feed.WATCHDOG_MS, 35000, "no message for 35 s counts as a failed stream");

  const draw = reduce(liveState(boardEnvelope({}, { display: { type: "draw", moduleId: "m1" } })), lost());
  assert.equal(feed.pollPlan(draw).intervalMs, 1000, "a visible draw polls every second");
  const drawModule = reduce(liveState(boardEnvelope({}, { modules: [{ id: "d1", type: "draw" }] })), lost());
  assert.equal(feed.pollPlan(drawModule).intervalMs, 1000, "the same rule DisplayBoard uses: any draw module");
  const quiz = reduce(liveState(boardEnvelope({}, { quizLive: { active: true, phase: "QUESTION" } })), lost());
  assert.equal(feed.pollPlan(quiz).intervalMs, 1000, "a live quiz polls every second");
  const checkins = reduce(liveState(checkinEnvelope([])), lost());
  assert.equal(feed.pollPlan(checkins).intervalMs, feed.CHECKIN_POLL_MS, "a check-in welcome polls faster than 5 s so a 5 s arrival is seen");
  assert.ok(feed.CHECKIN_POLL_MS >= 1000 / 4 && feed.CHECKIN_POLL_MS < feed.POLL_MS, "inside the server snapshot bucket (4/s)");
  const idleQuiz = reduce(liveState(boardEnvelope({}, { quizLive: { active: false } })), lost());
  assert.equal(feed.pollPlan(idleQuiz).intervalMs, 5000);

  // board가 아닌 장면 중 체크인만 2초(위), 나머지는 5초.
  assert.equal(feed.pollPlan(reduce(liveState(envelope({ kind: "welcome" })), lost())).intervalMs, 5000);
});

test("the presence write throttle stays shorter than the alive interval, which stays inside the 75 s connected window", () => {
  const hub = fs.readFileSync(path.join(__dirname, "..", "server", "screen-hub.js"), "utf8");
  const projection = fs.readFileSync(path.join(__dirname, "..", "server", "screen-projection.js"), "utf8");
  const throttle = Number(hub.match(/presenceThrottleMs: (\d+),/u)[1]);
  const window = Number(projection.match(/PRESENCE_CONNECTED_MS = (\d+);/u)[1]);
  assert.equal(throttle, 20000);
  assert.ok(throttle < feed.ALIVE_MS, "an alive that arrives a little early is still recorded");
  assert.ok(feed.ALIVE_MS * 2 < window, "one lost alive is not a disconnect");
});

test("a first read that fails keeps polling with no frame; a later read fills it", () => {
  const failed = reduce(feed.initialFeed(), { type: "read-failed", now: T0 });
  assert.equal(failed.phase, "fallback");
  assert.equal(feed.selectView(failed).kind, "unavailable");
  assert.equal(feed.pollPlan(failed).active, true);
  const polled = reduce(failed, received(envelope(), "poll"));
  assert.equal(polled.phase, "fallback", "a poll alone never makes it live");
  assert.equal(feed.selectView(polled).kind, "scene");
});

test("older, equal and same-scene payloads are dropped; (er, wr, t) decides the order", () => {
  const first = envelope({ er: 5, wr: 7, t: T0 + 1000, h: "A" });
  const state = liveState(first, T0 + 1000);
  const keep = state.envelope;

  // 같은 키 = 중복
  assert.equal(reduce(state, received(envelope({ er: 5, wr: 7, t: T0 + 1000, h: "B" }), "sse")).envelope, keep);
  // t만 작은 것, wr이 작은 것, er이 작은 것 = 역순
  assert.equal(reduce(state, received(envelope({ er: 5, wr: 7, t: T0 + 999, h: "B" }), "poll")).envelope, keep);
  assert.equal(reduce(state, received(envelope({ er: 5, wr: 6, t: T0 + 9999, h: "B" }), "poll")).envelope, keep);
  assert.equal(reduce(state, received(envelope({ er: 4, wr: 99, t: T0 + 9999, h: "B" }), "poll")).envelope, keep);

  // 더 새 키 + 같은 h = 같은 장면: 장면 조각은 그대로(다시 그리지 않음), 판만 따라간다.
  const same = reduce(state, received(envelope({ er: 5, wr: 8, t: T0 + 2000, h: "A" }), "sse", T0 + 2000));
  assert.equal(same.envelope.welcome, keep.welcome, "scene parts are not rebuilt");
  assert.equal(same.envelope.v, "5.8");
  assert.deepEqual(plain(same.key), [5, 8, T0 + 2000]);

  // 더 새 키 + 다른 h = 새 장면
  const next = reduce(state, received(envelope({ er: 5, wr: 8, t: T0 + 2000, h: "C" }), "sse", T0 + 2000));
  assert.equal(next.envelope.h, "C");

  // 역순 payload는 버려도 통신은 성공한 것이다.
  const late = reduce(state, received(envelope({ er: 5, wr: 6, t: T0 + 1, h: "B" }), "poll", T0 + 5000));
  assert.equal(late.lastOkAt, T0 + 5000);

  // t만 커진 재계산(시각 경계)은 같은 h면 장면은 그대로, 다른 h면 바뀐다.
  const edge = reduce(state, received(envelope({ er: 5, wr: 7, t: T0 + 3000, h: "D" }), "sse", T0 + 3000));
  assert.equal(edge.envelope.h, "D");
});

test("a rename keeps the scene (same h) and shows the new name", () => {
  const state = liveState(envelope({ wr: 7, t: T0 + 1000, h: "SAME", name: "입구 A" }), T0 + 1000);
  const renamed = reduce(state, received(envelope({ wr: 8, t: T0 + 2000, h: "SAME", name: "정문" }), "sse", T0 + 2000));
  assert.equal(renamed.envelope.screen.name, "정문");
  assert.equal(renamed.envelope.welcome, state.envelope.welcome, "no scene rebuild for a rename");
  assert.equal(renamed.envelope.h, "SAME");
});

test("reconnect: polling continues until the first state after reconnecting, then stops", () => {
  const live = liveState(envelope({ wr: 7, t: T0 + 1000 }), T0 + 1000);
  const down = reduce(live, lost(T0 + 2000));
  assert.equal(feed.pollPlan(down).active, true);
  // 재연결 중 폴링이 새 판을 가져와도 fallback을 유지한다.
  const polled = reduce(down, received(envelope({ wr: 8, t: T0 + 3000 }), "poll", T0 + 3000));
  assert.equal(polled.phase, "fallback");
  assert.equal(feed.pollPlan(polled).active, true);
  // ping만으로는 돌아오지 않는다.
  const pinged = reduce(polled, { type: "ping", now: T0 + 3500 });
  assert.equal(pinged.phase, "fallback");
  assert.equal(feed.pollPlan(pinged).active, true);
  // 첫 state(서버는 연결 때마다 최신 스냅샷을 보낸다)에서 live로, 폴링 중단.
  const resynced = reduce(pinged, received(envelope({ wr: 9, t: T0 + 4000 }), "sse", T0 + 4000));
  assert.equal(resynced.phase, "live");
  assert.equal(feed.pollPlan(resynced).active, false);
  assert.equal(resynced.envelope.v, "5.9", "the state after reconnecting is applied");
  // 또 끊기면 다시 내려간다.
  assert.equal(reduce(resynced, lost(T0 + 5000)).phase, "fallback");
});

test("reconnect delay is 3/6/12/24/30 s with +-20% jitter and stays at 30 s", () => {
  assert.deepEqual(plain([...feed.RECONNECT_DELAYS_MS]), [3000, 6000, 12000, 24000, 30000]);
  const mid = [0, 1, 2, 3, 4, 5, 9].map((attempt) => feed.reconnectDelayMs(attempt, 0.5));
  assert.deepEqual(mid, [3000, 6000, 12000, 24000, 30000, 30000, 30000]);
  for (let attempt = 0; attempt < 7; attempt += 1) {
    const base = feed.RECONNECT_DELAYS_MS[Math.min(attempt, 4)];
    assert.equal(feed.reconnectDelayMs(attempt, 0), Math.round(base * 0.8));
    assert.equal(feed.reconnectDelayMs(attempt, 1), Math.round(base * 1.2));
  }
  assert.equal(feed.reconnectDelayMs(-3, 0.5), 3000);
});

test("alive is presence only: it keeps the connection fresh and never asks for a new snapshot", () => {
  assert.equal(feed.ALIVE_MS, 30000);
  assert.equal(feed.versionAhead, undefined, "no catch-up helper: the server pushes state while live");
  const live = liveState(envelope({ wr: 7, t: T0 + 1000 }), T0 + 1000);
  const after = reduce(live, { type: "alive-ok", now: T0 + 31_000 });
  assert.equal(after.phase, "live");
  assert.equal(after.envelope, live.envelope, "alive changes no scene");
  assert.equal(after.lastOkAt, T0 + 31_000);
  assert.equal(feed.pollPlan(after).active, false);
});

test("an alive 429 (or any non-204/404/410 answer) changes nothing: not the state, not the failure count, not the frame", () => {
  const live = liveState(envelope({ wr: 7, t: T0 + 1000 }), T0 + 1000);
  for (const status of [429, 500, 503, 200, 304]) {
    assert.equal(feed.aliveAction(status, T0 + 31_000), null, `alive ${status} is ignored`);
  }
  assert.equal(JSON.stringify(feed.aliveAction(204, T0 + 31_000)), JSON.stringify({ type: "alive-ok", now: T0 + 31_000 }));
  // 404·410만 의미가 있다(본문 code가 우리 코드일 때): 해제와 종료. 다른 404/410은 무시한다.
  assert.equal(reduce(live, feed.aliveAction(404, T0 + 31_000, "SCREEN_NOT_FOUND")).phase, "revoked");
  assert.equal(reduce(live, feed.aliveAction(410, T0 + 31_000, "SCREEN_EVENT_CLOSED")).phase, "ended");
  assert.equal(feed.aliveAction(404, T0 + 31_000), null, "a 404 without our code (proxy, deploy) is not a revoke");
  assert.equal(feed.aliveAction(410, T0 + 31_000, "SCREEN_NOT_FOUND"), null);
  // 429를 무시했으니 상태는 그대로다.
  assert.equal(live.phase, "live");
});

test("404/410 end the screen only with our error code; any other 404/410 is a failed read", () => {
  assert.equal(feed.terminalStatus(404, "SCREEN_NOT_FOUND"), 404);
  assert.equal(feed.terminalStatus(410, "SCREEN_EVENT_CLOSED"), 410);
  for (const [status, code] of [[404, null], [404, "OTHER"], [410, null], [404, "SCREEN_EVENT_CLOSED"], [410, "SCREEN_NOT_FOUND"], [503, "SCREEN_NOT_FOUND"]]) {
    assert.equal(feed.terminalStatus(status, code), null, `${status} ${code}`);
  }
});

test("after a reconnect the first state, and after entering fallback the first poll, win even with a lower key", () => {
  const live = liveState(envelope({ er: 5, wr: 9, t: T0 + 9000, h: "NEW" }), T0 + 9000);
  const restored = envelope({ er: 5, wr: 2, t: T0 + 100, h: "OLD" }); // DB 복구·다른 인스턴스

  // 연결이 열린 채로는 낮은 키를 버린다.
  assert.equal(reduce(live, received(restored, "sse", T0 + 9500)).envelope.h, "NEW");
  // 재연결(stream-open) 뒤 첫 state는 낮아도 받는다. 그 다음부터는 다시 순서를 지킨다.
  const reopened = reduce(live, { type: "stream-open" }, received(restored, "sse", T0 + 9500));
  assert.equal(reopened.envelope.h, "OLD");
  assert.deepEqual(plain(reopened.key), [5, 2, T0 + 100]);
  assert.equal(reopened.resync, false);
  assert.equal(reduce(reopened, received(envelope({ er: 5, wr: 1, t: T0 + 1, h: "OLDER" }), "sse", T0 + 9600)).envelope.h, "OLD");
  assert.equal(reduce(reopened, received(envelope({ er: 5, wr: 3, t: T0 + 200, h: "NEXT" }), "sse", T0 + 9600)).envelope.h, "NEXT");

  // 폴백 진입 뒤 첫 폴링도 같다. 그 다음 폴링부터는 순서를 지킨다.
  const fallback = reduce(live, lost(T0 + 9100));
  assert.equal(fallback.resync, true);
  const polled = reduce(fallback, received(restored, "poll", T0 + 9200));
  assert.equal(polled.envelope.h, "OLD");
  assert.equal(reduce(polled, received(envelope({ er: 5, wr: 1, t: T0 + 1, h: "OLDER" }), "poll", T0 + 9300)).envelope.h, "OLD");

  // 처음 GET은 정본이 아니어도 키가 없어 그냥 받는다.
  assert.equal(booted(restored).envelope.h, "OLD");
});

test("the clock offset comes only from accepted messages", () => {
  const live = liveState(envelope({ wr: 7, t: T0 + 1000 }), T0 + 1000);
  const offset = live.offsetMs;
  // 버린(오래된) 메시지의 시계는 쓰지 않는다.
  const dropped = reduce(live, received(envelope({ wr: 6, t: T0 + 1, extra: { serverTimeMs: T0 + 999_999 } }), "poll", T0 + 2000));
  assert.equal(dropped.offsetMs, offset);
  assert.equal(dropped.lastOkAt, T0 + 2000, "but the link is alive");
  const accepted = reduce(live, received(envelope({ wr: 8, t: T0 + 3000, extra: { serverTimeMs: T0 + 3500 } }), "sse", T0 + 3000));
  assert.equal(accepted.offsetMs, 500);
});

test("a busy answer (429) or a failed read keeps the last frame and never leaves live or fallback", () => {
  const fallback = reduce(liveState(), lost());
  const busy = reduce(fallback, { type: "read-failed", now: T0 + 5000 });
  assert.equal(busy.phase, "fallback");
  assert.equal(busy.envelope, fallback.envelope);
  assert.equal(feed.selectView(busy).kind, "scene");
  assert.equal(feed.REPLACED_PAUSE_MS, 60000, "an evicted stream rests 60 s before the normal backoff");
});

test("revoked and ended are terminal: no last frame, no polling, no way back", () => {
  const live = liveState(boardEnvelope());
  for (const [action, phase] of [
    [{ type: "http-status", status: 404, now: T0 + 50 }, "revoked"],
    [{ type: "gone", code: "SCREEN_NOT_FOUND" }, "revoked"],
    [{ type: "http-status", status: 410, now: T0 + 50 }, "ended"],
    [{ type: "gone", code: "SCREEN_EVENT_CLOSED" }, "ended"],
  ]) {
    const end = reduce(live, action);
    assert.equal(end.phase, phase);
    assert.equal(end.envelope, null, "the last frame is dropped");
    assert.equal(feed.pollPlan(end).active, false);
    assert.deepEqual(plain(feed.selectView(end)), { kind: "terminal", reason: phase });
    // 그 뒤의 어떤 동작도 되살리지 못한다.
    const after = reduce(end, received(envelope({ wr: 99, t: T0 + 9999 }), "sse"), received(envelope({ wr: 100 }), "poll"), lost(), { type: "ping", now: T0 + 1 }, { type: "tick", now: T0 + 2 });
    assert.equal(after, end);
  }
  // 404는 처음 읽기에서도, 폴링에서도 같다.
  assert.equal(reduce(feed.initialFeed(), { type: "http-status", status: 404, now: T0 }).phase, "revoked");
  assert.equal(reduce(reduce(liveState(), lost()), { type: "http-status", status: 410, now: T0 + 99 }).phase, "ended");
  // 다른 오류 코드는 종료가 아니다.
  assert.equal(reduce(live, { type: "http-status", status: 503, now: T0 + 50 }).phase, "live");
});

test("a standby envelope keeps the stream and shows the neutral stage, with no scene parts", () => {
  const standby = { v: "5.7", t: T0, h: "S", serverTimeMs: T0, status: "standby", standby: "feature-off", screen: { name: "n", kind: "follow" }, nextEdgeAt: null };
  const state = liveState(standby);
  assert.equal(state.phase, "live");
  assert.deepEqual(plain(feed.selectView(state)), { kind: "standby", reason: "feature-off" });
  assert.equal(feed.pollPlan(state).active, false);
  const waiting = reduce(state, received({ ...standby, h: "S2", standby: "desk-missing", v: "5.8" }, "sse", T0 + 50));
  assert.deepEqual(plain(feed.selectView(waiting)), { kind: "standby", reason: "desk-missing" });
});

test("check-in items expire locally at expiresAt using the server clock offset", () => {
  // 이 기기 시계는 서버보다 2초 느리다: 서버 T0+2000 이 이 기기에서는 T0.
  const localNow = T0;
  const env = { ...checkinEnvelope([item("c3", T0 + 2000 + 12_000), item("c2", T0 + 2000 + 4_000), item("c1", T0 + 2000 + 1_000)], { t: T0 + 2000 }), serverTimeMs: T0 + 2000 };
  const state = reduce(feed.initialFeed(), received(env, "get", localNow));
  assert.equal(state.offsetMs, 2000, "offset = server time - this clock");
  assert.deepEqual(plain(state.view.items.map((entry) => entry.key)), ["c3", "c2", "c1"]);

  const t1 = reduce(state, { type: "tick", now: localNow + 1500 });
  assert.deepEqual(plain(t1.view.items.map((entry) => entry.key)), ["c3", "c2"], "c1 expired at its own time, not before");
  // 변화가 없으면 같은 객체(재렌더 없음).
  assert.equal(reduce(t1, { type: "tick", now: localNow + 1600 }), t1);
  const t2 = reduce(t1, { type: "tick", now: localNow + 4500 });
  assert.deepEqual(plain(t2.view.items.map((entry) => entry.key)), ["c3"]);
  const t3 = reduce(t2, { type: "tick", now: localNow + 12_100 });
  assert.deepEqual(plain(t3.view.items), []);
  // 원본 봉투는 그대로이므로 서버가 다시 보내지 않아도 이름은 되살아나지 않는다.
  assert.equal(t3.envelope.checkins.items.length, 3);
  assert.equal(feed.selectView(t3).kind, "scene");
});

test("stale after 35 s without a good message; 60 s turns the check-in scene to standby with no names", () => {
  const env = checkinEnvelope([item("c1", T0 + 500_000, { name: "홍*동" })]);
  const state = reduce(feed.initialFeed(), received(env, "get", T0));
  assert.equal(state.view.stale, false);
  assert.equal(reduce(state, { type: "tick", now: T0 + 34_000 }).view.stale, false);
  const stale = reduce(state, { type: "tick", now: T0 + 35_000 });
  assert.equal(stale.view.stale, true);
  assert.equal(feed.selectView(stale).kind, "scene");
  assert.equal(feed.selectView(stale).stale, true);
  assert.equal(feed.selectView(stale).items.length, 1, "names stay until 60 s");

  const long = reduce(stale, { type: "tick", now: T0 + 60_000 });
  assert.deepEqual(plain(feed.selectView(long)), { kind: "standby", reason: "stale" });
  assert.deepEqual(plain(long.view.items), [], "no names at all");
  assert.equal(feed.CHECKIN_STANDBY_MS, 60000);

  // 아무 성공 메시지(ping, alive, 폴링)가 오면 곧바로 풀린다.
  for (const action of [{ type: "ping", now: T0 + 61_000 }, { type: "alive-ok", now: T0 + 61_000 }]) {
    const back = reduce(long, action);
    assert.equal(back.view.stale, false);
    assert.equal(feed.selectView(back).kind, "scene");
  }
  // 환영 장면은 60초가 지나도 대기 화면으로 바뀌지 않는다(개인정보가 없다).
  const welcome = reduce(reduce(feed.initialFeed(), received(envelope(), "get", T0)), { type: "tick", now: T0 + 120_000 });
  assert.equal(feed.selectView(welcome).kind, "scene");
  assert.equal(feed.selectView(welcome).stale, true);
});

test("the screen never invents state: only validated envelopes are accepted", () => {
  assert.equal(feed.parseEnvelope(null), null);
  assert.equal(feed.parseEnvelope({}), null);
  assert.equal(feed.parseEnvelope({ ...envelope(), v: "x" }), null);
  assert.equal(feed.parseEnvelope({ ...envelope(), status: "weird" }), null);
  assert.equal(feed.parseEnvelope({ ...envelope(), welcome: undefined }), null, "an ok welcome scene needs its part");
  assert.equal(feed.parseEnvelope({ ...checkinEnvelope([]), checkins: { items: [] } }), null, "a check-in scene needs its desk");
  assert.ok(feed.parseEnvelope(envelope()));
  assert.ok(feed.parseEnvelope(checkinEnvelope([])));
  assert.ok(feed.parseEnvelope(boardEnvelope()));
  assert.ok(feed.parseEnvelope({ v: "1.2", t: 1, h: "x", status: "standby", standby: "not-ready", screen: { name: "", kind: "welcome" } }));
  // 서버 시계가 없으면 t로 대신한다.
  assert.equal(feed.parseEnvelope({ ...envelope(), serverTimeMs: undefined, t: 42 }).serverTimeMs, 42);
});
