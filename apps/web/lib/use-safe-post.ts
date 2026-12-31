"use client";

// 화면이 쓰기 요청을 보내는 한 길. 응답만 놓친 요청은 같은 commandId로 한 번 더 보낸다: 서버 영수증이 처음 결과를 그대로 돌려주므로 두 번 실행되지
// 않는다. 그래도 모르면 말하고, 같은 내용을 다시 보낼 때 또 같은 commandId를 쓴다. 처리하지 못한 이유는 서버 말 그대로 돌려준다.
// 끝까지 확인하지 못한 요청의 안내는 공통 OperatorReceiptRecovery가 맡는다.

import { useCallback, useMemo, useRef } from "react";
import { consoleFetch } from "./console-api";
import { randomCommandId } from "./command-id";
import { isOrganizationContextBlock } from "./operator-context";
import { UNSURE, uncheckedWords } from "./unsure-words";

export type RunOutcome =
  | { ok: true; data: Record<string, unknown>; commandId: string }
  | { ok: false; status: number; code: string; message: string; uncertain: boolean; field?: string; commandId?: string };

const RESEND_AFTER_MS = 1200;

export type SafePost = {
  /** body는 commandId를 받아 보낼 내용을 만든다. confirms는 2xx 응답이 정말 이 요청의 결과인지 본다. */
  post: (url: string, body: (commandId: string) => Record<string, unknown>, confirms?: (data: Record<string, unknown>, commandId: string) => boolean) => Promise<RunOutcome>;
  /** 이 화면이 보낸 요청인지(남아 있는 다른 요청과 가른다). */
  sent: (commandId: string) => boolean;
  /** 모르던 결과를 다른 곳에서 확인했다: 같은 내용을 다시 보내도 새 요청이다. */
  drop: (commandId: string) => void;
};

export function useSafePost(): SafePost {
  // 불확실했던 요청의 id: 같은 주소·같은 내용이면 같은 id로 다시 보낸다.
  const held = useRef(new Map<string, string>());
  const mine = useRef(new Set<string>());
  const sent = useCallback((commandId: string) => mine.current.has(commandId), []);
  const drop = useCallback((commandId: string) => { for (const [key, id] of held.current) if (id === commandId) held.current.delete(key); }, []);
  const post = useCallback<SafePost["post"]>(async (url, body, confirms) => {
    const fingerprint = JSON.stringify([url, body("")]);
    const earlier = held.current.get(fingerprint);
    const commandId = earlier ?? randomCommandId();
    mine.current.add(commandId);
    const attempt = async (): Promise<RunOutcome> => {
      try {
        const response = await consoleFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body(commandId)) });
        const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
        if (response.ok && data && !Array.isArray(data) && (!confirms || confirms(data, commandId))) return { ok: true, data, commandId };
        const unsure = response.ok || response.status >= 500 || [408, 425, 429].includes(response.status);
        return {
          ok: false, commandId, status: response.status, code: typeof data?.code === "string" ? data.code : "", uncertain: unsure, ...(typeof data?.field === "string" ? { field: data.field } : {}),
          message: unsure ? UNSURE : typeof data?.error === "string" ? data.error : "처리하지 못했습니다.",
        };
      } catch (error) {
        // 보내기 전에 멈춘 것이다: 다른 탭에서 조직을 바꿨다.
        if (isOrganizationContextBlock(error)) return { ok: false, status: 0, code: "ORGANIZATION_CONTEXT_CHANGED", message: "다른 탭에서 조직을 바꿨습니다. 새로 고친 뒤 다시 해 주세요.", uncertain: false };
        return { ok: false, commandId, status: 0, code: "", message: UNSURE, uncertain: true };
      }
    };
    // 처음 요청이 처리됐을 수 있는데 그사이 조직·로그인·권한이 바뀌어 확인하지 못했다면 아직 모르는 것이다.
    const unchecked = (again: RunOutcome): RunOutcome => (!again.ok && [0, 401, 403].includes(again.status) ? { ...again, uncertain: true, message: uncheckedWords(again.message) } : again);
    let outcome = await attempt();
    if (!outcome.ok && outcome.uncertain) {
      held.current.set(fingerprint, commandId);
      await new Promise((resolve) => { window.setTimeout(resolve, RESEND_AFTER_MS); });
      outcome = unchecked(await attempt());
    } else if (earlier) outcome = unchecked(outcome);
    if (outcome.ok || !outcome.uncertain) held.current.delete(fingerprint);
    return outcome;
  }, []);
  return useMemo(() => ({ post, sent, drop }), [post, sent, drop]);
}
