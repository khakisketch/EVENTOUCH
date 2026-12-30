"use client";

import { useEffect, useState } from "react";
import { useScreenWakeLock } from "../../lib/use-screen-wake-lock";
import { forgetTv, openTv, readTv, saveShown, saveWaiting } from "./tv-store";
import { heldElsewhere, holdTv } from "./tv-windows";
import styles from "./tv.module.css";

// 번호를 받아 크게 보여 주고, 콘솔에서 연결되는 순간 그 화면으로 넘어간다.
// 전에 연결했던 TV에는 버튼이 하나 있다: 번호 없이 그 화면으로 돌아가기. 그 화면이 다른 창에 나오고 있으면 버튼도 없다.
const ASK_MS = 2000;
const RETRY_MS = 5000;
const TIMEOUT_MS = 8000;

async function read(url: string, init: RequestInit): Promise<Response | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal });
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

const screenUrl = (token: string) => `/api/public/screens/${encodeURIComponent(token)}`;
const isGone = (response: Response | null) => response?.status === 404 || response?.status === 410;

function show(token: string): void {
  saveShown(token);
  window.location.replace(`/display/${token}`);
}

export default function TvPairing() {
  useScreenWakeLock(true);
  const [code, setCode] = useState("");
  const [waiting, setWaiting] = useState(false);
  // 전에 나오던 화면. 아직 있는지 확인하기 전에는 자리만 잡아 둔다(번호가 움직이지 않게).
  const [back, setBack] = useState<{ token: string; name: string; ready: boolean } | null>(null);

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    const { own, last } = readTv();
    let { waiting: current, before } = openTv(own, last);
    let asked = before === "";
    let lost = false;
    // 새로 고쳐도 살아 있는 번호는 그대로다. 창을 닫은 사이에 끝난 번호는 보여 주지 않는다.
    let shown = current !== null && current.until > Date.now();
    if (current && shown) setCode(current.code);
    if (before) setBack({ token: before, name: "", ready: false });
    // 이 창이 맡은 번호와 돌아갈 화면. 나중에 연 창이 물으면 여기 있다고 답한다.
    const letGo = holdTv((token) => token === current?.token || token === before);

    /** 돌아갈 화면이 없어졌다: 버튼을 거두고 번호만 보인다. */
    function dropBefore(): void {
      asked = true;
      before = "";
      setBack(null);
      saveWaiting(current);
    }

    /** 전에 나오던 화면이 아직 있고, 다른 창이 보이고 있지 않은가. 묻기만 하므로(peek) 콘솔에 연결된 TV로 나오지 않는다. */
    async function askBefore(): Promise<boolean> {
      if (!before) return false;
      const token = before;
      const [seen, taken] = await Promise.all([read(`${screenUrl(token)}?peek=1`, { method: "GET" }), heldElsewhere(token)]);
      if (stopped) return false;
      if (taken) { dropBefore(); return false; }
      if (seen?.ok) {
        const body = (await seen.json().catch(() => null)) as { screen?: { name?: unknown } } | null;
        if (stopped) return false;
        asked = true;
        setBack({ token, name: typeof body?.screen?.name === "string" ? body.screen.name : "", ready: true });
        return true;
      }
      if (isGone(seen)) { dropBefore(); forgetTv(token); }
      return false;
    }

    /** 한 번 묻고, 다음에 물을 때까지의 시간을 돌려준다. 0이면 다른 화면으로 넘어가는 중이다. */
    async function turn(): Promise<number> {
      if (current) {
        const seen = await read(screenUrl(current.token), { method: "GET" });
        if (stopped) return 0;
        if (seen?.ok) { show(current.token); return 0; }
        const alive = current.until > Date.now();
        // 404: 아직 연결 전이거나 지워진 화면. 410: 끝난 행사의 화면. 그 밖은 잠깐의 통신 문제다.
        if (!isGone(seen)) {
          lost = true;
          if (!alive) { setCode(""); setWaiting(true); }
          return ASK_MS;
        }
        if (seen?.status === 404 && alive && !lost) return ASK_MS;
        // 10분 동안 아무도 번호를 쓰지 않았다. 저절로 켜진 TV가 번호에 머물지 않게 전 화면으로 돌아간다.
        if (!alive && shown && (await askBefore())) { show(before); return 0; }
        if (stopped) return 0;
        if (!(seen?.status === 404 && alive)) current = null;
      }
      // 통신이 끊겼다 돌아왔으면 서버가 새로 떠서 번호를 잊었을 수 있다. 내 것을 함께 보내면 살아 있는 번호는 그대로 돌려받는다.
      const issued = await read("/api/public/tv", current
        ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: current.token }) }
        : { method: "POST" });
      if (stopped) return 0;
      const body = issued?.ok ? (await issued.json().catch(() => null)) as { code?: unknown; token?: unknown; expiresInMs?: unknown } | null : null;
      if (stopped) return 0;
      if (!body || typeof body.code !== "string" || typeof body.token !== "string") {
        if (!current) { setCode(""); setWaiting(true); }
        return RETRY_MS;
      }
      current = { token: body.token, code: body.code, until: Date.now() + (typeof body.expiresInMs === "number" ? body.expiresInMs : 0) };
      lost = false;
      shown = true;
      saveWaiting({ ...current, ...(before ? { before } : {}) });
      setCode(body.code);
      setWaiting(false);
      return ASK_MS;
    }

    async function step(): Promise<void> {
      const [next] = await Promise.all([turn(), asked ? false : askBefore()]);
      if (!stopped && next > 0) timer = window.setTimeout(() => void step(), next);
    }
    async function start(): Promise<void> {
      // 탭을 복제하면 기다리던 번호까지 복사된다. 먼저 연 창의 번호이므로 이 창은 새로 받는다.
      if (current && (await heldElsewhere(current.token)) && !stopped) {
        current = null;
        shown = false;
        setCode("");
      }
      if (!stopped) void step();
    }
    void start();
    return () => { stopped = true; window.clearTimeout(timer); letGo(); };
  }, []);

  return (
    <section className={styles.stage} aria-labelledby="tv-code-label">
      <p className={styles.brand} aria-hidden="true">EVENTOUCH</p>
      <h1 id="tv-code-label" className={styles.label}>TV 연결 번호</h1>
      {code ? <p className={styles.code} data-tv-code="" aria-live="polite">{code}</p> : <p className={styles.wait} role="status">{waiting ? "번호를 받지 못했습니다. 다시 받고 있습니다." : "번호를 받고 있습니다."}</p>}
      {code ? <p className={styles.line}>노트북에서 「TV 연결」을 누르고 이 번호를 넣어 주세요.</p> : null}
      {back ? (
        <button type="button" className={styles.back} data-tv-back="" disabled={!back.ready} onClick={() => show(back.token)}>
          {back.name ? `「${back.name}」 화면으로 돌아가기` : "전에 나오던 화면으로 돌아가기"}
        </button>
      ) : null}
    </section>
  );
}
