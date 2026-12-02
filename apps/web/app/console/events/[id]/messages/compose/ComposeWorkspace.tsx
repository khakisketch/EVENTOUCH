"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ProductLink from "../../../../../ui/ProductLink";
import { loginHrefForLocation } from "../../../../../auth-redirect";
import { useEventCloseHandoff } from "../../../../use-event-close-handoff";
import ConsolePage from "../../../../console-ui/ConsolePage";
import ConsoleFeedback from "../../../../console-ui/ConsoleFeedback";
import ConsoleNotice from "../../../../console-ui/ConsoleNotice";
import StatusPill from "../../../../console-ui/StatusPill";
import ConsoleStatePanel from "../../../../console-ui/ConsoleStatePanel";
import { consoleFetch } from "../../../../../../lib/console-api";
import { parseMessagesBootstrap } from "../shared/use-messages-data";
import { isNewOrgSimOnly, type WorkspaceState } from "../shared/message-model";

/**
 * Message compose route foundation (2-1, W14). Only the route shell: the
 * shared ConsolePage header (back to the list, h1, one description line),
 * the shared read states (loading / failed / no permission / archived) and
 * the read-only connection strip from the same bootstrap parse the list
 * uses. No write path, no sections, no handoff handling: those arrive in
 * 2-2..2-4, and the list keeps its own composer until the 2-5 cutover.
 */
export default function ComposeWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const closeHref = useEventCloseHandoff(eventId);
  const activeRef = useRef<string | null>(null);
  const [state, setState] = useState<WorkspaceState>({ kind: "loading" });

  async function refresh() {
    const requestEventId = eventId;
    setState({ kind: "loading" });
    try {
      const [meResponse, bootstrapResponse] = await Promise.all([
        consoleFetch("/api/auth/me", { cache: "no-store" }),
        consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap?messageRecipientReview=1`, { cache: "no-store" }),
      ]);
      if (activeRef.current !== requestEventId) return;
      if (meResponse.status === 401 || bootstrapResponse.status === 401) {
        router.push(
          loginHrefForLocation(window.location.pathname, window.location.search)
        );
        return;
      }
      const meData = await meResponse.json().catch(() => null) as unknown;
      const bootstrapData = await bootstrapResponse.json().catch(() => null) as unknown;
      if (activeRef.current !== requestEventId) return;
      const parsed = parseMessagesBootstrap({ eventId, meOk: meResponse.ok, bootstrapOk: bootstrapResponse.ok, meData, bootstrapData });
      if (parsed.kind === "invalid") {
        setState({ kind: "failed", message: "메시지 정보를 불러오지 못했습니다." });
        return;
      }
      if (parsed.kind === "notFound") {
        setState({ kind: "failed", message: "행사를 찾을 수 없습니다.", reason: "notFound" });
        return;
      }
      setState(parsed.ready);
    } catch {
      if (activeRef.current !== requestEventId) return;
      setState({ kind: "failed", message: "연결하지 못했습니다. 다시 시도하세요." });
    }
  }

  useEffect(() => {
    activeRef.current = eventId;
    void refresh();
    return () => {
      activeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  const listHref = closeHref(`/console/events/${encodeURIComponent(eventId)}/messages`);
  const back = { href: listHref, label: "메시지" };
  const description = "발송 대상과 내용을 확인한 후 메시지를 보냅니다.";

  if (state.kind === "loading") {
    return (
      <ConsolePage pageId="messageCompose" eventId={eventId} back={back} description={description}>
        <ConsoleStatePanel
          kind="loading" shape="form"
          message="메시지 작성 화면을 불러오고 있습니다."
        />
      </ConsolePage>
    );
  }
  if (state.kind === "failed") {
    return (
      <ConsolePage pageId="messageCompose" eventId={eventId} back={back} description={description}>
        <ConsoleStatePanel
          kind="failed"
          message={state.message}
          onRetry={() => { void refresh(); }}
          actions={(
            <ProductLink
              className="button button-secondary"
              href={`/console/events/${encodeURIComponent(eventId)}/messages`}
            >
              메시지 목록으로
            </ProductLink>
          )}
        />
      </ConsolePage>
    );
  }

  if (!state.canManage) {
    return (
      <ConsolePage pageId="messageCompose" eventId={eventId} back={back} description={description}>
        <ConsoleFeedback kind="error">메시지 발송을 관리할 운영 권한이 없습니다.</ConsoleFeedback>
      </ConsolePage>
    );
  }

  const archived = state.stage === "ARCHIVED";
  const newOrgSimOnly = isNewOrgSimOnly(state.integrations);
  return (
    <ConsolePage pageId="messageCompose" eventId={eventId} back={back} description={description}>
      {archived ? (
        <ConsoleFeedback kind="info">
          보관된 행사는 읽기 전용입니다. 발송 기록은 볼 수 있지만 새로 발송·예약·취소할 수 없습니다.
        </ConsoleFeedback>
      ) : null}
      {state.canManage && !state.canWriteMessages && !archived ? (
        <ConsoleFeedback kind="warning">
          이 행사에 대한 메시지 쓰기 권한이 없습니다. 새로 작성·발송·취소할 수 없습니다. 발송 기록과 템플릿 내용은 확인할 수 있습니다.
        </ConsoleFeedback>
      ) : null}
      <ConsoleNotice
        role="status"
        tone={state.integrations.connected ? "success" : newOrgSimOnly ? "info" : "warning"}
        lead={<StatusPill tone={state.integrations.connected ? "ok" : "wait"}>{state.integrations.connected ? "발송 연결됨" : "미연동"}</StatusPill>}
      >
        {state.integrations.connected
          ? `이 조직은 문자를 실제로 발송합니다 · 발신 ${state.integrations.sender || "설정됨"}`
          : newOrgSimOnly
            ? "이 조직은 새 조직이라 발송 수단이 없어 모의 기록만 남고 실제로는 전달되지 않습니다."
            : "이 조직은 발송 연결이 없거나 확인되지 않아 즉시 실제 발송은 할 수 없고, 모의 기록과 예약만 할 수 있습니다."}
      </ConsoleNotice>
      {!archived && state.canWriteMessages ? (
        <ConsoleFeedback kind="info">작성 입력(발송 대상·내용·시간)은 다음 단계에서 연결됩니다.</ConsoleFeedback>
      ) : null}
    </ConsolePage>
  );
}
