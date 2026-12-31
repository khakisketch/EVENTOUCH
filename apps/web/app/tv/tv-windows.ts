// 한 PC에서 창을 여러 개 열면 창 하나가 TV 한 대다. 어느 화면을 어느 창이 맡았는지 같은 브라우저의 창끼리 묻고 답한다:
// 탭을 복제하면 적어 둔 번호까지 복사되고, 마지막으로 연결한 화면은 다른 창에 이미 나오고 있을 수 있다. 그대로 쓰면 두 창이 같은 TV가 된다.
// 오래된 TV 브라우저에는 이 통로(BroadcastChannel)가 없다. 그런 TV는 창이 하나뿐이라 물을 일도 없다.

const CHANNEL = "eventouch:tv";
const WAIT_MS = 250;

/** 오래된 브라우저에는 없고, 저장을 막아 둔 브라우저에서는 여는 것만으로 오류가 난다. */
function openChannel(): BroadcastChannel | null {
  try { return typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL); } catch { return null; }
}

/** 이 창을 연 시각. 번호를 기다리는 창끼리는 먼저 연 쪽이 임자다. */
const openedAt = (): number => performance.timeOrigin || 0;

/** 다른 창이 물으면 「여기 있습니다」라고 답한다. showing = 지금 그 화면을 보이는 창이라 늘 임자다. 돌려준 함수를 부르면 그만둔다. */
export function holdTv(holds: (token: string) => boolean, showing = false, opened = openedAt()): () => void {
  const channel = openChannel();
  if (!channel) return () => undefined;
  channel.onmessage = ({ data }: MessageEvent<{ ask?: unknown; at?: unknown } | null>) => {
    if (typeof data?.ask !== "string" || !holds(data.ask)) return;
    if (showing || opened < Number(data.at)) channel.postMessage({ here: data.ask, to: data.at });
  };
  return () => channel.close();
}

/** 이 화면을 이미 맡은 창이 있는가. */
export function heldElsewhere(token: string, opened = openedAt()): Promise<boolean> {
  const channel = openChannel();
  if (!channel) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = (held: boolean) => { window.clearTimeout(timer); channel.close(); resolve(held); };
    const timer = window.setTimeout(() => done(false), WAIT_MS);
    // 여러 창이 한꺼번에 물을 수 있다: 이 창에 한 답만 듣는다.
    channel.onmessage = ({ data }: MessageEvent<{ here?: unknown; to?: unknown } | null>) => { if (data?.here === token && data.to === opened) done(true); };
    channel.postMessage({ ask: token, at: opened });
  });
}
