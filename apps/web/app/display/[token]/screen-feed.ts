"use client";

import { useEffect, useReducer, useRef } from "react";

// 독립 스크린이 서버 상태를 받는 길. 계약: server/screen-projection.js 맨 위의 봉투 설명과 tests/fixtures/screen-snapshot.*.json.
//
//   boot --GET--> connecting --첫 state/ping--> live <--> fallback(폴링) --재연결 뒤 첫 state--> live
//   terminal: revoked(404 또는 gone SCREEN_NOT_FOUND), ended(410 또는 gone SCREEN_EVENT_CLOSED)
//
// 위쪽(reduceFeed·pollPlan·selectView·reconnectDelayMs)은 순수 함수라 브라우저 없이 시험한다.
// 아래쪽 useScreenFeed가 타이머·fetch·EventSource를 돌리고, 그 결과를 reducer 동작으로만 알린다.
// 이 파일은 읽기만 한다: 로컬·세션 저장소도 없다. 하나뿐인 쓰기(…/press, TV 앞에서 누르기)는 use-screen-press.ts에 있다.
// fetch는 credentials:"omit"이다. EventSource는 같은 출처라 쿠키가 그대로 가지만(withCredentials:false는 교차 출처 자격 증명 모드만 정한다),
// 이 화면은 쿠키를 읽지도 쓰지도 않고 서버도 이 공개 경로에서 쿠키를 쓰지 않는다.
// 순서: (er, wr, t)가 같거나 낮은 메시지는 버리되, 재연결 뒤 첫 state와 폴백 진입 뒤 첫 폴링은 정본으로 받는다(DB 복구·인스턴스별 t 차이).

export const POLL_MS = 5000;
export const ACTIVE_POLL_MS = 1000;
// 체크인 환영 화면은 도착이 5초만 보이므로 5초 폴링이면 보이기 전에 지나간다. 서버 스냅샷 버킷(burst 4, 초당 4)에 한참 못 미치는 2초로 당긴다.
export const CHECKIN_POLL_MS = 2000;
export const POLL_TIMEOUT_MS = 8000;
// 이 시간 동안 성공한 메시지(state·ping·폴링·alive)가 없으면 "연결 확인 중" 줄을 띄운다.
export const STALE_MS = 35000;
// 이 시간 동안 아무 메시지도 없으면 SSE가 죽었다고 보고 폴링으로 내려간다(버퍼링 프록시도 이걸로 잡는다).
export const WATCHDOG_MS = 35000;
// alive는 접속 확인(presence)만 한다. 판이 앞섰다고 다시 읽지 않는다: 정상 중에는 서버가 state를 밀어 주고 놓친 알림도 서버가 복구한다.
export const ALIVE_MS = 30000;
// 4번째 기기가 같은 주소로 붙어 이 연결이 밀려났을 때(bye replaced)는 SSE를 이만큼 쉬고 폴링으로 버틴다. 그 뒤 일반 백오프.
export const REPLACED_PAUSE_MS = 60000;
// 체크인 장면은 이 시간 동안 확인이 없으면 이름 없이 대기 화면으로 간다.
export const CHECKIN_STANDBY_MS = 60000;
export const RECONNECT_DELAYS_MS = [3000, 6000, 12000, 24000, 30000] as const;
const JITTER = 0.2;

export type CheckinItem = {
  key: string;
  action: "IN" | "OUT";
  at: number;
  expiresAt: number;
  reentry?: boolean;
  name?: string;
  company?: string;
};

export type StandbyReason = "not-ready" | "feature-off" | "desk-missing";

export type Envelope = {
  v: string;
  t: number;
  h: string;
  serverTimeMs: number;
  status: "ok" | "standby";
  standby?: StandbyReason;
  screen: { name: string; kind: string };
  nextEdgeAt: number | null;
  board?: { event: Record<string, unknown>; workspace: Record<string, unknown> };
  checkins?: { desk: { name: string; action: string }; items: CheckinItem[] };
  attendance?: { inside: number; cumulative: number; exited: number; total: number; updatedAt?: string | null };
  welcome?: { eventName: string; date: string; venueName: string };
  /** 퀴즈 진행 스크린이 진행 중인 퀴즈가 없을 때 보이는 대기 장면(진행 중이면 board). */
  quizWait?: { eventName: string; date: string; venueName: string };
  /** 추첨·룰렛 장면에서 누르면 하는 일(server/screen-press.js). lib/screen-press.ts가 읽는다. */
  press?: unknown;
  timetable?: {
    eventSlug: string;
    /** 행사 날짜(YYYY-MM-DD). 비어 있을 수 있다. */
    date?: string;
    program: Array<Record<string, unknown>>;
    /** 진행 중인(없으면 다음) 일정의 이미지. 서버가 서버 시계로 고르고 바뀌는 순간에 다시 보낸다. */
    image: { fileId: string; alt: string; sessionId?: string; title?: string } | null;
  };
};

export type FeedPhase = "boot" | "connecting" | "live" | "fallback" | "revoked" | "ended";
type FeedKey = readonly [number, number, number];

export type FeedView = { stale: boolean; staleLong: boolean; items: CheckinItem[] };

export type FeedState = {
  phase: FeedPhase;
  /** 마지막으로 적용한 봉투. 종료 상태에서는 마지막 화면을 남기지 않으므로 null. */
  envelope: Envelope | null;
  key: FeedKey | null;
  /** 서버 시계 - 이 기기 시계(ms). */
  offsetMs: number;
  /** 마지막 성공 메시지를 받은 이 기기 시각(ms). 0이면 아직 없음. */
  lastOkAt: number;
  /** 다음 받은 state(재연결 뒤)·폴링(폴백 진입 뒤)은 키가 낮아도 정본으로 받아들인다. */
  resync: boolean;
  view: FeedView;
};

export type FeedAction =
  | { type: "received"; envelope: Envelope; via: "get" | "sse" | "poll"; now: number }
  | { type: "ping"; now: number }
  | { type: "alive-ok"; now: number }
  | { type: "stream-open" }
  | { type: "stream-lost"; now: number }
  | { type: "read-failed"; now: number }
  | { type: "http-status"; status: number; now: number }
  | { type: "gone"; code: string }
  | { type: "tick"; now: number };

const NO_ITEMS: CheckinItem[] = [];
const EMPTY_VIEW: FeedView = { stale: false, staleLong: false, items: NO_ITEMS };

export function initialFeed(): FeedState {
  return { phase: "boot", envelope: null, key: null, offsetMs: 0, lastOkAt: 0, resync: false, view: EMPTY_VIEW };
}

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

const BOARD_KINDS = ["follow", "rotation", "program"];

// 서버 봉투인지 확인한다. 장면 조각이 종류와 맞지 않으면 null(= 읽기 실패로 본다).
export function parseEnvelope(value: unknown): Envelope | null {
  const source = object(value);
  if (!source) return null;
  if (typeof source.v !== "string" || !/^\d+\.\d+$/.test(source.v)) return null;
  if (typeof source.t !== "number" || !Number.isFinite(source.t)) return null;
  if (typeof source.h !== "string") return null;
  if (source.status !== "ok" && source.status !== "standby") return null;
  const screen = object(source.screen);
  if (!screen || typeof screen.kind !== "string") return null;
  const serverTimeMs = typeof source.serverTimeMs === "number" && Number.isFinite(source.serverTimeMs) ? source.serverTimeMs : source.t;
  if (source.status === "ok") {
    const kind = screen.kind;
    const boardOk = Boolean(object(source.board) && object(object(source.board)!.event) && object(object(source.board)!.workspace));
    const ok = BOARD_KINDS.includes(kind)
      ? boardOk
      : kind === "quiz" ? boardOk || Boolean(object(source.quizWait))
      : kind === "checkins" ? Boolean(object(source.checkins) && Array.isArray(object(source.checkins)!.items) && object(object(source.checkins)!.desk))
        : kind === "attendance" ? Boolean(object(source.attendance))
          : kind === "timetable" ? Boolean(object(source.timetable) && Array.isArray(object(source.timetable)!.program))
            : kind === "welcome" ? Boolean(object(source.welcome))
              : false;
    if (!ok) return null;
  }
  return {
    ...(source as unknown as Envelope),
    serverTimeMs,
    screen: { name: typeof screen.name === "string" ? screen.name : "", kind: screen.kind as string },
    nextEdgeAt: typeof source.nextEdgeAt === "number" ? source.nextEdgeAt : null,
  };
}

export function envelopeKey(envelope: Envelope): FeedKey {
  const [er, wr] = envelope.v.split(".").map(Number);
  return [er, wr, envelope.t];
}

// (er, wr, t) 사전식 비교. 양수면 a가 더 새 것.
export function compareKeys(a: FeedKey, b: FeedKey): number {
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}

// alive 응답이 피드에 무엇을 뜻하는가. 204는 접속 확인, 404·410만 화면이 사라졌다는 뜻이다.
// 429(제한)·5xx·그 밖의 응답은 아무것도 바꾸지 않는다: 상태도 실패 횟수도 건드리지 않고 다음 주기를 기다린다.
export function aliveAction(status: number, now: number, code: string | null = null): FeedAction | null {
  if (status === 204) return { type: "alive-ok", now };
  const terminal = terminalStatus(status, code);
  return terminal ? { type: "http-status", status: terminal, now } : null;
}

// 404·410은 본문 code가 우리 코드일 때만 해제·종료다. 프록시·배포 중 다른 404/410은 폴백으로 간다.
export function terminalStatus(status: number, code: string | null): 404 | 410 | null {
  if (status === 404 && code === "SCREEN_NOT_FOUND") return 404;
  if (status === 410 && code === "SCREEN_EVENT_CLOSED") return 410;
  return null;
}

// 3 / 6 / 12 / 24 / 30초, ±20% 흔들림. random은 0~1.
export function reconnectDelayMs(attempt: number, random: number): number {
  const base = RECONNECT_DELAYS_MS[Math.min(Math.max(0, Math.floor(attempt)), RECONNECT_DELAYS_MS.length - 1)];
  return Math.round(base * (1 + (Math.min(1, Math.max(0, random)) * 2 - 1) * JITTER));
}

// 화면이 추첨·룰렛·퀴즈 진행 중이면 폴링을 1초로 당긴다(추첨과 퀴즈는 DisplayBoard가 쓰는 규칙과 같다).
export function activePollMs(envelope: Envelope | null): number {
  if (envelope?.screen?.kind === "checkins") return CHECKIN_POLL_MS;
  const board = envelope?.board;
  if (!board) return POLL_MS;
  const workspace = board.workspace;
  const display = object(workspace.display);
  const modules = Array.isArray(workspace.modules) ? workspace.modules : [];
  const draw = (display && (display.type === "draw" || display.type === "roulette")) || modules.some((item) => object(item)?.type === "draw");
  const quiz = object(workspace.quizLive)?.active === true;
  return draw || quiz ? ACTIVE_POLL_MS : POLL_MS;
}

// 폴링은 fallback에서만 돈다. live·connecting·종료 상태에서는 정기 폴링 타이머가 없다(RT: SSE 정상 시 폴링 중단).
export function pollPlan(state: FeedState): { active: boolean; intervalMs: number } {
  return state.phase === "fallback"
    ? { active: true, intervalMs: activePollMs(state.envelope) }
    : { active: false, intervalMs: 0 };
}

function deriveView(prev: FeedView, envelope: Envelope | null, offsetMs: number, lastOkAt: number, now: number): FeedView {
  const quiet = lastOkAt > 0 ? now - lastOkAt : 0;
  const stale = lastOkAt > 0 && quiet >= STALE_MS;
  const staleLong = lastOkAt > 0 && quiet >= CHECKIN_STANDBY_MS;
  const serverNow = now + offsetMs;
  const source = envelope?.checkins?.items ?? NO_ITEMS;
  // 표시 시간이 끝난 항목은 서버가 다시 보내지 않아도 여기서 스스로 지운다. 오래 끊긴 뒤에는 이름을 아예 두지 않는다.
  const items = staleLong ? NO_ITEMS : source.filter((item) => item.expiresAt > serverNow);
  const sameItems = items.length === prev.items.length && items.every((item, index) => item === prev.items[index]);
  if (prev.stale === stale && prev.staleLong === staleLong && sameItems) return prev;
  return { stale, staleLong, items: sameItems ? prev.items : items.length ? items : NO_ITEMS };
}

function terminal(phase: "revoked" | "ended", state: FeedState): FeedState {
  // 마지막 화면을 남기지 않는다.
  return { ...state, phase, envelope: null, key: null, view: EMPTY_VIEW };
}

function withView(state: FeedState, now: number): FeedState {
  const view = deriveView(state.view, state.envelope, state.offsetMs, state.lastOkAt, now);
  return view === state.view ? state : { ...state, view };
}

export function reduceFeed(state: FeedState, action: FeedAction): FeedState {
  if (state.phase === "revoked" || state.phase === "ended") return state;
  switch (action.type) {
    case "received": {
      const { envelope, via, now } = action;
      const next = envelopeKey(envelope);
      let phase = state.phase;
      if (phase === "boot") phase = via === "get" ? "connecting" : phase;
      if (via === "sse" && (phase === "connecting" || phase === "fallback")) phase = "live";
      // 재연결 뒤 첫 state와 폴백 진입 뒤 첫 폴링은 키가 낮아도 정본이다(DB 복구, 인스턴스마다 다른 t).
      const authoritative = state.resync && via !== "get";
      // 같거나 오래된 판은 버린다(중복·역순). 통신은 성공했으므로 마지막 성공 시각만 갱신한다. 시계 차이는 받아들인 메시지에서만 잰다.
      if (!authoritative && state.key && compareKeys(next, state.key) <= 0) return withView({ ...state, phase, lastOkAt: now }, now);
      const base: FeedState = { ...state, phase, offsetMs: envelope.serverTimeMs - now, lastOkAt: now, resync: authoritative ? false : state.resync };
      // 장면 내용이 같으면(h 동일) 장면을 다시 만들지 않는다. 판·시각·이름(스크린 이름 바꾸기)만 따라간다.
      if (state.envelope && state.envelope.h === envelope.h && state.envelope.status === envelope.status) {
        const merged: Envelope = {
          ...state.envelope,
          v: envelope.v, t: envelope.t, serverTimeMs: envelope.serverTimeMs, nextEdgeAt: envelope.nextEdgeAt,
          screen: envelope.screen,
        };
        return withView({ ...base, envelope: merged, key: next }, now);
      }
      return withView({ ...base, envelope, key: next }, now);
    }
    case "ping": {
      // ping은 연결이 살아 있다는 증거다. 첫 연결(connecting)에서만 live로 올리고, 재연결 뒤의 live 복귀는 state로만 한다.
      const phase = state.phase === "connecting" ? "live" : state.phase;
      return withView({ ...state, phase, lastOkAt: action.now }, action.now);
    }
    case "alive-ok":
      return withView({ ...state, lastOkAt: action.now }, action.now);
    case "stream-open":
      return { ...state, resync: true };
    case "stream-lost": {
      if (state.phase === "boot") return state;
      return withView({ ...state, phase: "fallback", resync: true }, action.now);
    }
    case "read-failed": {
      // 처음 읽기가 실패해도 폴링으로 계속 시도한다. 이미 화면이 있으면 마지막 화면을 둔다.
      if (state.phase === "boot") return { ...state, phase: "fallback" };
      return withView(state, action.now);
    }
    case "http-status":
      if (action.status === 404) return terminal("revoked", state);
      if (action.status === 410) return terminal("ended", state);
      return withView(state, action.now);
    case "gone":
      return terminal(action.code === "SCREEN_EVENT_CLOSED" ? "ended" : "revoked", state);
    case "tick":
      return withView(state, action.now);
    default:
      return state;
  }
}

export type ScreenView =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "terminal"; reason: "revoked" | "ended" }
  | { kind: "standby"; reason: StandbyReason | "stale" }
  | {
    kind: "scene";
    envelope: Envelope;
    stale: boolean;
    items: CheckinItem[];
    offsetMs: number;
    /** 마지막 성공 시각(서버 시계 기준 ms). */
    lastGoodMs: number;
  };

export function selectView(state: FeedState): ScreenView {
  if (state.phase === "revoked" || state.phase === "ended") return { kind: "terminal", reason: state.phase };
  const { envelope } = state;
  if (!envelope) return state.phase === "boot" ? { kind: "loading" } : { kind: "unavailable" };
  if (envelope.status === "standby") return { kind: "standby", reason: envelope.standby ?? "not-ready" };
  if (envelope.screen.kind === "checkins" && state.view.staleLong) return { kind: "standby", reason: "stale" };
  return {
    kind: "scene",
    envelope,
    stale: state.view.stale,
    items: state.view.items,
    offsetMs: state.offsetMs,
    lastGoodMs: state.lastOkAt + state.offsetMs,
  };
}

// ── 아래는 브라우저 쪽 입출력이다 ──

type ReadResult = { kind: "ok"; envelope: Envelope } | { kind: "status"; status: number } | { kind: "busy" } | { kind: "failed" };

async function errorCode(response: Response): Promise<string | null> {
  try {
    const code = object(await response.json())?.code;
    return typeof code === "string" ? code : null;
  } catch { return null; }
}

// outer: 화면이 닫힐 때 진행 중인 읽기를 끊는 신호.
async function readSnapshot(base: string, outer?: AbortSignal): Promise<ReadResult> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (outer?.aborted) return { kind: "failed" };
  outer?.addEventListener("abort", abort);
  // 마감은 본문 읽기까지 덮는다.
  const timeout = window.setTimeout(abort, POLL_TIMEOUT_MS);
  try {
    const response = await fetch(base, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal });
    if (response.status === 404 || response.status === 410) {
      const terminal = terminalStatus(response.status, await errorCode(response));
      return terminal ? { kind: "status", status: terminal } : { kind: "failed" };
    }
    // 429: 서버가 잠깐 붐빈다. 마지막 화면을 그대로 두고 다음 조회 때 다시 읽는다(오류 상태가 아니다).
    if (response.status === 429) return { kind: "busy" };
    if (!response.ok) return { kind: "failed" };
    const envelope = parseEnvelope(await response.json());
    return envelope ? { kind: "ok", envelope } : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  } finally {
    window.clearTimeout(timeout);
    outer?.removeEventListener("abort", abort);
  }
}

function report(dispatch: (action: FeedAction) => void, result: ReadResult, via: "get" | "poll") {
  const now = Date.now();
  if (result.kind === "ok") dispatch({ type: "received", envelope: result.envelope, via, now });
  else if (result.kind === "status") dispatch({ type: "http-status", status: result.status, now });
  else if (result.kind === "failed" || result.kind === "busy") dispatch({ type: "read-failed", now });
}

type Controller = { finish: () => void };

export function useScreenFeed(token: string): FeedState {
  const [state, dispatch] = useReducer(reduceFeed, undefined, initialFeed);
  const stateRef = useRef(state);
  stateRef.current = state;
  const controllerRef = useRef<Controller | null>(null);
  const plan = pollPlan(state);
  const intervalRef = useRef(plan.intervalMs);
  intervalRef.current = plan.intervalMs;

  // 처음 읽기 → SSE 연결·재연결 → alive → 만료 확인 틱.
  useEffect(() => {
    const base = `/api/public/screens/${encodeURIComponent(token)}`;
    let stopped = false;
    let ended = false;
    let source: EventSource | null = null;
    let watchdog: number | null = null;
    let reconnect: number | null = null;
    let attempt = 0;
    const lifecycle = new AbortController();

    const clearWatchdog = () => {
      if (watchdog !== null) window.clearTimeout(watchdog);
      watchdog = null;
    };
    const lost = (pauseMs = 0) => {
      if (stopped || ended) return;
      source?.close();
      source = null;
      clearWatchdog();
      dispatch({ type: "stream-lost", now: Date.now() });
      if (reconnect !== null) window.clearTimeout(reconnect);
      reconnect = window.setTimeout(open, Math.max(pauseMs, reconnectDelayMs(attempt, Math.random())));
      attempt += 1;
    };
    const armWatchdog = () => {
      clearWatchdog();
      watchdog = window.setTimeout(() => lost(), WATCHDOG_MS);
    };
    function open() {
      reconnect = null;
      if (stopped || ended) return;
      source?.close();
      // EventSource가 없는 브라우저는 폴링에 머문다(던지지 않는다).
      if (typeof EventSource === "undefined") {
        source = null;
        dispatch({ type: "stream-lost", now: Date.now() });
        return;
      }
      // 같은 출처라 쿠키는 그대로 가지만, 이 화면은 쿠키를 읽지도 쓰지도 않는다(자격 증명 모드만 명시).
      const next = new EventSource(`${base}/stream`, { withCredentials: false });
      source = next;
      armWatchdog();
      next.onopen = () => { if (source === next) dispatch({ type: "stream-open" }); };
      next.addEventListener("state", (event) => {
        if (source !== next) return;
        armWatchdog();
        let envelope: Envelope | null = null;
        try { envelope = parseEnvelope(JSON.parse((event as MessageEvent<string>).data)); } catch { envelope = null; }
        if (!envelope) return;
        attempt = 0;
        dispatch({ type: "received", envelope, via: "sse", now: Date.now() });
      });
      next.addEventListener("ping", () => {
        if (source !== next) return;
        armWatchdog();
        dispatch({ type: "ping", now: Date.now() });
      });
      next.addEventListener("gone", (event) => {
        if (source !== next) return;
        let code = "SCREEN_NOT_FOUND";
        try { code = String(JSON.parse((event as MessageEvent<string>).data)?.code ?? code); } catch { /* 기본값 */ }
        // 해제·종료: 스트림이 곧 끊겨도 재연결하지 않도록 먼저 닫는다.
        finish();
        dispatch({ type: "gone", code });
      });
      // 서버가 끝내거나(종료·교체) 연결이 끊기면 같은 길로 폴링으로 내려가 다시 붙는다.
      next.addEventListener("bye", (event) => {
        if (source !== next) return;
        let reason = "";
        try { reason = String(JSON.parse((event as MessageEvent<string>).data)?.reason ?? ""); } catch { /* 이유 없음 */ }
        // replaced: 다른 기기에 밀려났다. 곧바로 되받으면 서로 밀어내므로 한참 쉰다. 그 밖(서버 종료)은 일반 백오프.
        lost(reason === "replaced" ? REPLACED_PAUSE_MS : 0);
      });
      next.onerror = () => { if (source === next) lost(); };
    }

    const finish = () => {
      ended = true;
      source?.close();
      source = null;
      clearWatchdog();
      if (reconnect !== null) window.clearTimeout(reconnect);
      reconnect = null;
    };
    controllerRef.current = { finish };

    void (async () => {
      const first = await readSnapshot(base, lifecycle.signal);
      if (stopped) return;
      report(dispatch, first, "get");
      if (first.kind !== "status") open();
    })();

    const aliveTimer = window.setInterval(async () => {
      if (stopped || ended || stateRef.current.phase !== "live") return;
      let response: Response | null = null;
      const controller = new AbortController();
      const abort = () => controller.abort();
      lifecycle.signal.addEventListener("abort", abort);
      const timeout = window.setTimeout(abort, POLL_TIMEOUT_MS);
      try {
        response = await fetch(`${base}/alive`, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal });
      } catch { response = null; }
      window.clearTimeout(timeout);
      lifecycle.signal.removeEventListener("abort", abort);
      if (stopped || ended || !response) return;
      // 429(제한)를 포함해 404·410(본문 code가 우리 코드일 때)이 아니면 아무것도 바꾸지 않는다.
      const code = response.status === 404 || response.status === 410 ? await errorCode(response) : null;
      const action = aliveAction(response.status, Date.now(), code);
      if (action) dispatch(action);
    }, ALIVE_MS);
    // 탭이 다시 보이면(절전·백그라운드 뒤) 기다리지 않고 바로 확인한다: 연결이 live가 아니거나 감시 시간이 지났을 때.
    const onVisible = () => {
      if (document.visibilityState !== "visible" || stopped || ended) return;
      const current = stateRef.current;
      const overdue = current.lastOkAt > 0 && Date.now() - current.lastOkAt > WATCHDOG_MS;
      if (current.phase === "live" && !overdue) return;
      void (async () => {
        const result = await readSnapshot(base, lifecycle.signal);
        if (stopped || ended) return;
        report(dispatch, result, "poll");
      })();
    };
    document.addEventListener("visibilitychange", onVisible);
    const tickTimer = window.setInterval(() => dispatch({ type: "tick", now: Date.now() }), 1000);

    return () => {
      stopped = true;
      lifecycle.abort();
      document.removeEventListener("visibilitychange", onVisible);
      finish();
      controllerRef.current = null;
      window.clearInterval(aliveTimer);
      window.clearInterval(tickTimer);
    };
  }, [token]);

  // 해제·종료가 어느 길로 알려져도 연결과 재연결 타이머를 모두 닫는다.
  useEffect(() => {
    if (state.phase === "revoked" || state.phase === "ended") controllerRef.current?.finish();
  }, [state.phase]);

  // 폴링은 fallback에서만. 들어서는 즉시 한 번 읽고, 그 뒤 5초(추첨·퀴즈 진행 중 1초)마다. 실패하면 다음은 5초 뒤.
  useEffect(() => {
    if (!plan.active) return;
    const base = `/api/public/screens/${encodeURIComponent(token)}`;
    let stopped = false;
    let timer: number | null = null;
    const lifecycle = new AbortController();
    const run = async () => {
      let failed = false;
      if (document.visibilityState === "visible") {
        const result = await readSnapshot(base, lifecycle.signal);
        if (stopped) return;
        // 실패했을 때만 5초로 물러난다. 429(busy)는 다음 일반 주기에 다시 읽는다.
        failed = result.kind === "failed";
        report(dispatch, result, "poll");
      }
      if (!stopped) timer = window.setTimeout(() => void run(), failed ? POLL_MS : intervalRef.current);
    };
    void run();
    return () => {
      stopped = true;
      lifecycle.abort();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [token, plan.active]);

  return state;
}
