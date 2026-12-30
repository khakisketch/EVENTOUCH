"use client";

import { useEffect } from "react";
import { forgetTv, readTv } from "./tv-store";
import { holdTv } from "./tv-windows";

// 번호로 연결한 TV의 화면이 콘솔에서 지워지거나 다른 TV로 바뀌면, 그 TV는 새 번호를 받으러 스스로 돌아간다.
// 주소를 직접 받아 연 화면(예전 방식)은 기억한 것이 없으므로 그대로 둔다.
export default function TvReturn({ token }: { token: string }) {
  useEffect(() => {
    const { own, last } = readTv();
    if ((own ?? last)?.token !== token) return;
    forgetTv(token);
    window.location.replace("/tv");
  }, [token]);
  return null;
}

/** 이 창에 이 화면이 나오는 동안, 번호를 받으려는 다른 창에게 그렇다고 답한다. */
export function useTvHere(token: string): void {
  useEffect(() => holdTv((asked) => asked === token, true), [token]);
}
