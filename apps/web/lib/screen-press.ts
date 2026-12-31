// TV 화면(/display/[token]) 앞에서 누르기의 규칙(소유자 2026-12-30: 경품은 스페이스만 눌러도 돌아가고 멈추고, 룰렛은 그 화면에서 돌린다).
// 누르면 무엇을 하는지는 서버가 정해 봉투의 press로 보낸다(server/screen-press.js). 화면은 보고 있던 seen을 그대로 돌려보낼 뿐이라,
// 그사이 달라졌으면 서버가 거절하고 아무 일도 없다. 여기에는 시계와 보내기만 받는 순수한 규칙이 있고, 키와 화면은 use-screen-press.ts가 잇는다.

export type PressAct = "spin" | "stop" | "cell" | "wheel";
export type PressOffer = { do: PressAct; seen: string } | { do: ""; why: string };
/** 화면에 보일 상태. */
export type PressView = {
  /** 지금 누르면 하는 일. 빈 글자면 눌러도 하지 않는다. */ offer: PressAct | "";
  /** 누른 뒤 화면이 바뀌기를 기다리는 일. */ pending: PressAct | "";
  /** 방금 나온 결과를 보이는 동안이라 새로 돌리지 않는다. */ held: boolean;
  /** 눌렀는데 하지 못한 까닭. 잠깐 보이고 사라진다. */ notice: string;
};
/** 보드에 넘기는 모양. 실제 TV 주소에서만 있다: 콘솔의 미리보기와 행사 대형 화면(/screen)은 누를 수 없다. */
export type BoardPress = PressView & { press: () => void };

const ACTS = ["spin", "stop", "cell", "wheel"];

export function parsePress(value: unknown): PressOffer | null {
  if (typeof value !== "object" || value === null) return null;
  const { do: act, seen, why } = value as Record<string, unknown>;
  if (act === "") return { do: "", why: typeof why === "string" ? why : "" };
  return typeof act === "string" && ACTS.includes(act) && typeof seen === "string" && seen ? { do: act as PressAct, seen } : null;
}

/** 나온 결과를 이만큼은 보인다: 잘못 이어 눌러 당첨자를 지나치지 않게 그동안 새로 돌리지 않는다. 추첨은 멈춘 뒤 이름이 3초에 나온다. */
const HOLD_MS = { stop: 5000, cell: 2500, wheel: 2500 };
/** 누르자마자 다시 눌린 것은 손이 두 번 닿은 것으로 본다. */
const DOUBLE_MS = 800;
/** 서버는 했다고 했는데 화면이 바뀌지 않을 때 기다리는 끝. */
const SETTLE_MS = 6000;
const NOTICE_MS = 4000;
/** 답을 모를 때 같은 번호로 다시 보내기까지. 서버는 같은 번호를 한 번만 한다. */
const RETRY_MS = [400, 1200];

const REFUSED: Record<string, string> = { ENTRY: "응모를 마감한 뒤 돌릴 수 있습니다", DONE: "모두 뽑았습니다", CLOSED: "끝난 추첨입니다", REVEAL: "앞 당첨자를 다 보인 뒤 돌릴 수 있습니다" };
/** 빈 글자는 적지 않는다: 본 것이 이미 달라져 새 화면이 곧 온다. */
const PROBLEM: Record<string, string> = {
  DRAW_POOL_EMPTY: "지금 뽑을 수 있는 사람이 모자랍니다", DRAW_SPIN_BUSY: "다른 화면의 추첨이 끝난 뒤 돌릴 수 있습니다",
  SCREEN_PRESS_STALE: "", SCREEN_NOT_FOUND: "", SCREEN_EVENT_CLOSED: "",
};

/** code: 하지 못한 까닭. 멈추기는 했지만 사람이 모자라 뽑지 않았을 때도 DRAW_POOL_EMPTY다. */
export type PressAnswer = { ok: boolean; code: string };

export function createPresser({ send, show, newId, now = Date.now, later = (run, ms) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); } }: {
  /** 한 번 보낸다. 답을 모르면(끊김, 시간 초과, 서버 오류) null이다. */ send: (body: { commandId: string; seen: string }) => Promise<PressAnswer | null>;
  show: (view: PressView) => void;
  newId: () => string;
  now?: () => number;
  later?: (run: () => void, ms: number) => () => void;
}) {
  let offer: PressOffer | null = null;
  /** 보내 놓은 것. again: 돌리기가 아직 가는 중일 때 멈추려고 또 눌렀다. */
  let sent: { act: PressAct; seen: string; again: boolean } | null = null;
  let firedAt = -Infinity, holdUntil = 0, notice = "", closed = false;
  const timers: Record<"hold" | "notice" | "settle", () => void> = { hold: () => {}, notice: () => {}, settle: () => {} };
  const after = (name: keyof typeof timers, ms: number, run: () => void) => { timers[name](); timers[name] = later(() => { if (!closed) run(); }, ms); };
  const fresh = (act: string | undefined) => act === "spin" || act === "wheel";
  const tell = () => { if (!closed) show({ offer: offer?.do ?? "", pending: sent?.act ?? "", held: fresh(offer?.do) && now() < holdUntil, notice }); };
  const say = (words: string) => { notice = words; if (words) after("notice", NOTICE_MS, () => { notice = ""; tell(); }); };
  // 시계가 조금 뒤로 가서 일찍 깨면 남은 만큼 다시 기다린다: 버튼이 눌리지 않는 채로 남지 않게.
  const rest = () => { if (now() < holdUntil) after("hold", holdUntil - now(), () => { tell(); rest(); }); };
  const hold = (until: number) => { holdUntil = until; rest(); };

  async function deliver(mine: NonNullable<typeof sent>, commandId: string) {
    for (let attempt = 0; ; attempt += 1) {
      const answer = await send({ commandId, seen: mine.seen });
      if (closed) return;
      if (answer?.ok && answer.code) { say(PROBLEM[answer.code] ?? ""); tell(); }
      // 화면이 먼저 바뀌었다: 이 답은 이미 알고 있는 일이다.
      if (sent !== mine) return;
      if (answer?.ok) {
        after("settle", SETTLE_MS, () => { if (sent === mine) { sent = null; tell(); } });
        return;
      }
      if (answer || attempt >= RETRY_MS.length) {
        sent = null;
        say(answer ? PROBLEM[answer.code] ?? "지금은 할 수 없습니다" : "연결을 확인한 뒤 다시 눌러 주세요");
        tell();
        return;
      }
      await new Promise<void>((done) => { later(done, RETRY_MS[attempt]); });
      if (closed || sent !== mine) return;
    }
  }
  function fire() {
    if (!offer?.do) return;
    const mine = sent = { act: offer.do, seen: offer.seen, again: false };
    firedAt = now();
    say("");
    tell();
    void deliver(mine, newId());
  }

  return {
    /** 누를 것이 있는 장면인가. 아니면 키를 건드리지 않는다. */
    armed: () => offer !== null || sent !== null,
    /** 새 화면이 왔다. wheelLandsIn: 룰렛이 멈추기까지 남은 ms(지났으면 0 이하). */
    offered(next: PressOffer | null, wheelLandsIn = -Infinity) {
      const before = offer?.do;
      offer = next;
      if (sent && !(next?.do && next.seen === sent.seen)) {
        const again = sent.again && next?.do === "stop";
        sent = null;
        if (again) { fire(); return; }
      }
      if (next?.do === "spin" && (before === "stop" || before === "cell")) hold(now() + HOLD_MS[before]);
      else if (next?.do === "wheel") hold(now() + wheelLandsIn + HOLD_MS.wheel);
      tell();
    },
    press() {
      if (closed || now() - firedAt < DOUBLE_MS) return;
      if (sent) { if (sent.act === "spin") sent.again = true; return; }
      if (!offer) return;
      if (!offer.do) { say(REFUSED[offer.why] ?? "지금은 할 수 없습니다"); tell(); return; }
      if (fresh(offer.do) && now() < holdUntil) return;
      fire();
    },
    close() { closed = true; for (const stop of Object.values(timers)) stop(); },
  };
}

/** 키보드와 발표용 리모컨. 콘솔의 이벤트 진행 창과 같은 키다(live-board/use-advance-keys.ts). */
const PRESS_KEYS = ["ArrowRight", " ", "Spacebar", "PageDown", "Enter"];

export function isPressKey(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): boolean {
  return !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && (PRESS_KEYS.includes(event.key) || event.code === "Space");
}
