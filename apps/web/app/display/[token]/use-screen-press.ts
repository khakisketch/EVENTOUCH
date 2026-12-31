"use client";

import { useEffect, useRef, useState } from "react";
import { createPresser, isPressKey, parsePress, type BoardPress, type PressAnswer, type PressView } from "../../../lib/screen-press";
import type { ScreenView } from "./screen-feed";

// TV 주소의 화면에서 스페이스·엔터·발표용 리모컨과 화면의 버튼을 서버의 …/press로 잇는다. 규칙은 lib/screen-press.ts에 있다.
// 로그인이 없다: 이 주소를 연 화면이 곧 권한이고, 서버는 그 TV에 지금 나오는 추첨과 룰렛만 돌리게 한다.

const SEND_TIMEOUT_MS = 4000;
const IDLE: PressView = { offer: "", pending: "", held: false, notice: "" };

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `tvpress-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function sendPress(token: string, body: { commandId: string; seen: string }): Promise<PressAnswer | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const response = await fetch(`/api/public/screens/${encodeURIComponent(token)}/press`, {
      method: "POST", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: controller.signal,
    });
    // 답을 모르는 것(서버 오류, 잠깐 붐빔)은 같은 번호로 다시 보낸다.
    if (response.status >= 500 || response.status === 408 || response.status === 429) return null;
    const data = (await response.json().catch(() => null)) as { code?: unknown; did?: unknown } | null;
    // 도는 사이에 사람이 모자라게 됐으면 서버는 뽑지 않고 멈추기만 한다(server/commands/screen-press.js).
    return { ok: response.ok, code: data?.did === "cancel" ? "DRAW_POOL_EMPTY" : typeof data?.code === "string" ? data.code : "" };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** 룰렛이 멈추기까지 남은 ms. 봉투의 시각은 서버의 것이다. */
function wheelLandsIn(view: Extract<ScreenView, { kind: "scene" }>): number {
  const wheel = view.envelope.board?.workspace.stageWheel as { last?: { landAt?: unknown } | null } | null | undefined;
  const landMs = Date.parse(String(wheel?.last?.landAt));
  return Number.isFinite(landMs) ? landMs - (Date.now() + view.offsetMs) : -Infinity;
}

export function useScreenPress(token: string, view: ScreenView): BoardPress {
  const [state, show] = useState<PressView>(IDLE);
  const presser = useRef<ReturnType<typeof createPresser> | null>(null);
  const press = useRef(() => presser.current?.press()).current;
  useEffect(() => {
    const own = createPresser({ send: (body) => sendPress(token, body), show, newId });
    presser.current = own;
    const onKey = (event: KeyboardEvent) => {
      if (!isPressKey(event) || !own.armed()) return;
      // 전체화면 버튼은 제 일을 한다. 「돌리기」 버튼에 초점이 있으면 키와 클릭이 함께 두 번 누르지 않게 키로만 받는다.
      const control = event.target instanceof Element ? event.target.closest("button, a, input, textarea, select") : null;
      if (control && !control.hasAttribute("data-screen-press")) return;
      event.preventDefault();
      if (event.type === "keydown" && !event.repeat) own.press();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      own.close();
      presser.current = null;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, [token]);

  // 장면이 바뀔 때(h)마다 지금 누르면 하는 일을 새로 받는다.
  const viewRef = useRef(view);
  viewRef.current = view;
  const scene = view.kind === "scene" ? view.envelope.h : "";
  useEffect(() => {
    const now = viewRef.current;
    if (now.kind === "scene") presser.current?.offered(parsePress(now.envelope.press), wheelLandsIn(now));
    else presser.current?.offered(null);
  }, [scene, token]);

  return { ...state, press };
}
