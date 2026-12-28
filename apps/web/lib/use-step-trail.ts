"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// 휴대폰에서 한 화면에 하나씩 묻는 흐름의 자리. 다음으로 갈 때마다 같은 주소의 방문 기록을 하나 쌓아서, 휴대폰의 뒤로 가기(밀어서 뒤로 포함)가
// 화면을 떠나 적은 것을 잃게 하지 않고 앞 질문으로 가게 한다. 새로 고치면 적은 것이 남지 않으므로 첫 질문에서 다시 시작하고,
// 그전에 쌓인 기록은 뒤로 갈 때 건너뛴다.

const KEY = "eventouchStep";
type Mark = { run: string; depth: number };

export type StepTrail = {
  /** 지금 질문. */
  at: string;
  /** 첫 질문에서 몇 번 넘어왔는지. 0이면 더 돌아갈 질문이 없다. */
  depth: number;
  forward: (id: string) => void;
  /** 돌아올 필요가 없는 질문(인증번호)을 끝내고 그 자리를 다음 질문으로 바꾼다. */
  replace: (id: string) => void;
  back: () => void;
  /** 지나온 질문이면 그 자리로 돌아가고, 아니면 지금 자리를 그 질문으로 바꾼다. */
  jump: (id: string) => void;
};

export function useStepTrail(first: string): StepTrail {
  const [place, setPlace] = useState({ at: first, depth: 0 });
  const trail = useRef([first]);
  const here = useRef(0);
  const run = useRef("");

  const show = useCallback((depth: number) => {
    here.current = depth;
    setPlace({ at: trail.current[depth], depth });
  }, []);

  useEffect(() => {
    run.current = Math.random().toString(36).slice(2);
    window.history.replaceState({ ...window.history.state, [KEY]: { run: run.current, depth: 0 } }, "");
    function onPop(event: PopStateEvent) {
      const mark = (event.state as Record<string, unknown> | null)?.[KEY] as Mark | undefined;
      // 표시가 없으면 다른 화면으로 나간 것이다.
      if (!mark) return;
      if (mark.run !== run.current) { window.history.back(); return; }
      if (mark.depth < trail.current.length) show(mark.depth);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [show]);

  const forward = useCallback((id: string) => {
    const depth = here.current + 1;
    trail.current = [...trail.current.slice(0, depth), id];
    window.history.pushState({ ...window.history.state, [KEY]: { run: run.current, depth } }, "");
    show(depth);
  }, [show]);
  const replace = useCallback((id: string) => {
    trail.current = [...trail.current.slice(0, here.current), id];
    show(here.current);
  }, [show]);
  const back = useCallback(() => { if (here.current > 0) window.history.back(); }, []);
  const jump = useCallback((id: string) => {
    const found = trail.current.lastIndexOf(id, here.current);
    if (found === here.current) return;
    if (found >= 0) window.history.go(found - here.current);
    else replace(id);
  }, [replace]);

  return useMemo(() => ({ ...place, forward, replace, back, jump }), [place, forward, replace, back, jump]);
}
