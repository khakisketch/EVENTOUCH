"use client";

import { useLayoutEffect, useRef, useState } from "react";

/** 긴 목록을 조금씩 늘려 그린다. 「더 보기」 뒤에는 새로 나온 첫 줄로 초점을 옮긴다: 마지막에는 단추가 사라져 글쇠로 쓰는 사람이 자리를 잃는다. */
export function useMore(page: number) {
  const [limit, setLimit] = useState(page);
  const list = useRef<HTMLUListElement>(null);
  const from = useRef(-1);
  useLayoutEffect(() => {
    const row = from.current < 0 ? null : list.current?.children[from.current] as HTMLElement | undefined;
    from.current = -1;
    if (!row) return;
    const target = row.querySelector<HTMLElement>("button, a[href]") ?? row;
    if (target === row) row.tabIndex = -1;
    target.focus();
  }, [limit]);
  return { limit, list, reset: () => setLimit(page), more: () => { from.current = limit; setLimit(limit + page); } };
}
