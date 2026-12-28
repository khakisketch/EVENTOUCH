"use client";

import { useEffect, useState } from "react";
import { useScreenWakeLock } from "../../lib/use-screen-wake-lock";
import { clearTv, readTv, saveTv, type SavedTv } from "./tv-store";
import styles from "./tv.module.css";

// 번호를 받아 크게 보여 주고, 콘솔에서 연결되는 순간 그 화면으로 넘어간다. 조작이 없다.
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

export default function TvPairing() {
  useScreenWakeLock(true);
  const [code, setCode] = useState("");
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let current: SavedTv | null = readTv();
    // 연결을 기다리던 번호가 아직 살아 있으면 새로 고쳐도 같은 번호를 보여 준다.
    if (current?.code) setCode(current.code);
    const later = (ms: number) => { if (!stopped) timer = window.setTimeout(() => void step(), ms); };

    async function step(): Promise<void> {
      if (current) {
        const seen = await read(`/api/public/screens/${encodeURIComponent(current.token)}`, { method: "GET" });
        if (stopped) return;
        if (seen?.ok) {
          saveTv({ token: current.token });
          window.location.replace(`/display/${current.token}`);
          return;
        }
        const alive = current.until !== undefined && current.until > Date.now();
        // 404: 아직 연결 전(번호가 살아 있으면 기다린다)이거나 지워진 화면. 410: 끝난 행사의 화면. 그 밖은 잠깐의 통신 문제다.
        if (seen === null || (seen.status !== 404 && seen.status !== 410)) { setWaiting(!alive); later(ASK_MS); return; }
        if (seen.status === 404 && alive) { later(ASK_MS); return; }
        current = null;
        clearTv();
      }
      const issued = await read("/api/public/tv", { method: "POST" });
      if (stopped) return;
      const body = issued?.ok ? (await issued.json().catch(() => null)) as { code?: unknown; token?: unknown; expiresInMs?: unknown } | null : null;
      if (stopped) return;
      if (!body || typeof body.code !== "string" || typeof body.token !== "string") { setWaiting(true); later(RETRY_MS); return; }
      const until = Date.now() + (typeof body.expiresInMs === "number" ? body.expiresInMs : 0);
      current = { token: body.token, code: body.code, until };
      saveTv(current);
      setCode(body.code);
      setWaiting(false);
      later(ASK_MS);
    }
    void step();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, []);

  return (
    <section className={styles.stage} aria-labelledby="tv-code-label">
      <p className={styles.brand} aria-hidden="true">EVENTOUCH</p>
      <h1 id="tv-code-label" className={styles.label}>TV 연결 번호</h1>
      {code ? <p className={styles.code} data-tv-code="" aria-live="polite">{code}</p> : <p className={styles.wait} role="status">{waiting ? "번호를 받지 못했습니다. 다시 받고 있습니다." : "번호를 받고 있습니다."}</p>}
      {code ? <p className={styles.line}>노트북에서 「TV 연결」을 누르고 이 번호를 넣어 주세요.</p> : null}
    </section>
  );
}
