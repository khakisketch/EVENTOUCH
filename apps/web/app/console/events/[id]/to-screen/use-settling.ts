"use client";

// 보낸 뒤에는 최신 내용을 다시 읽을 때까지 버튼을 잠근다: 옛 상태를 보고 같은 것을 또 누르지 않게.

import { useCallback, useEffect, useState } from "react";
import type { Tvs } from "./use-tvs";

const SETTLE_MS = 6000;

/** source는 다시 읽을 때마다 새로 만들어지는 값이다. */
export function useSettling(source: object, reload: () => void, tvs: Pick<Tvs, "reload">) {
  const [stale, setStale] = useState<object | null>(null);
  const [tvsReading, setTvsReading] = useState(false);
  useEffect(() => {
    if (!stale) return;
    const timer = window.setTimeout(() => setStale(null), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [stale]);
  const changed = useCallback(() => {
    setStale(source);
    setTvsReading(true);
    reload();
    void tvs.reload().finally(() => setTvsReading(false));
  }, [source, reload, tvs]);
  return { settling: (stale !== null && stale === source) || tvsReading, changed };
}
