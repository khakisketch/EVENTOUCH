"use client";

// 방금 연결한 TV는 몇 초 뒤에 켜진다: 그동안은 「연결 끊김」이 아니라 「연결하는 중」이고, 15초 안에 안 켜지면 사실대로 말한다.
// 「어느 화면에 띄울까요?」와 「라이브 화면」이 함께 쓴다.

import { useCallback, useEffect, useState } from "react";
import { tvState } from "./to-screen-model";
import type { Tvs } from "./use-tvs";

const WAIT_SECONDS = 15;

/** fresh = 이 창에서 방금 연결한 TV들. */
export function useFreshTvs({ list, reload }: Pick<Tvs, "list" | "reload">): { fresh: string[]; add: (id: string) => void } {
  const [fresh, setFresh] = useState<string[]>([]);
  const opening = fresh.filter((id) => list.some((screen) => screen.id === id && tvState(screen) !== "on")).join(" ");
  useEffect(() => {
    if (!opening) return;
    let left = WAIT_SECONDS;
    const timer = window.setInterval(() => {
      left -= 1;
      if (left > 0) { void reload(); return; }
      window.clearInterval(timer);
      setFresh((ids) => ids.filter((id) => !opening.split(" ").includes(id)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [opening, reload]);
  const add = useCallback((id: string) => setFresh((ids) => [...ids.filter((item) => item !== id), id]), []);
  return { fresh, add };
}
