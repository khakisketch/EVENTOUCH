"use client";

/*
 * FeatureUseSwitch — the 「사용설정 · 사용함/사용안함」 block at the top of a feature screen (v1.2 step 5, proposal p41~p83).
 *
 * It is NOT a second setting: it reads and writes the event's stored feature list, with the same command
 * (`event.features`, expected list + idempotent command id), the same conflict and lost-response handling and the same
 * permission as 「기본 설정 › 운영 기능」. Changing it here changes that list, and the other way round. The menu row stays in the
 * menu either way (owner); the screen says it is off. Feature keys without a menu row stay only in 운영 기능.
 */
import { useCallback, useEffect, useRef, useState } from "react";

/** 기능 사용 여부가 바뀌었다는 신호. 스위치 아래 작업 화면이 들어 둔 기능 목록을 다시 읽는다. */
export const FEATURES_CHANGED_EVENT = "eventouch:features-changed";
import ProductButton from "../../ui/ProductButton";
import { consoleFetch } from "../../../lib/console-api";
import { randomCommandId } from "../../../lib/command-id";
import { classifyRejection, SETTINGS_RECEIPT_COMMANDS } from "../../../lib/command-outcome";
import { canWriteEvent } from "../../../lib/event-capabilities";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsSettingsCommand, isOrganizationContextBlock } from "../../../lib/operator-context";
import { forgetOperatorReceipt, manageOperatorReceipt } from "../../../lib/operator-receipts";
import { useEventReceipts } from "../../../lib/use-event-receipts";
import { CONSOLE_PAGES, MENU_USE_FEATURE, type ConsolePageId } from "../console-navigation";
import ConsoleNotice from "./ConsoleNotice";
import { useActionConfirm } from "./useActionConfirm";
import { arrowMove, type SegOption } from "./Seg";
import styles from "./feature-use-switch.module.css";

export type Loaded = { features: string[]; role: string; userId: string; memberships: Array<{ accountId: string; eventId: string; write?: unknown }>; archived: boolean };
type Load = { kind: "loading" } | { kind: "failed" } | ({ kind: "ready" } & Loaded);
type Attempt = { commandId: string; payload: Record<string, unknown>; use: boolean };
type Choice = "on" | "off";

const OPTIONS: Array<SegOption<Choice>> = [{ value: "on", name: "사용함" }, { value: "off", name: "사용안함" }];

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export async function readLoaded(eventId: string): Promise<Loaded | null> {
  const [meRes, bootRes] = await Promise.all([
    consoleFetch("/api/auth/me", { cache: "no-store" }),
    consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" }),
  ]);
  if (!meRes.ok || !bootRes.ok) {
    // 쓰지 않는 응답도 본문을 닫는다. 읽지 않은 본문은 연결을 열어 둔 채 남는다.
    void meRes.body?.cancel().catch(() => undefined);
    void bootRes.body?.cancel().catch(() => undefined);
    return null;
  }
  const user = record(record(await meRes.json().catch(() => null))?.user);
  const state = record(record(await bootRes.json().catch(() => null))?.state);
  const event = Array.isArray(state?.events) ? state.events.map(record).find((item) => item?.id === eventId) : null;
  if (!user || !state || !event || !Array.isArray(event.features) || event.features.some((feature) => typeof feature !== "string")) return null;
  const memberships = Array.isArray(state.memberships)
    ? state.memberships.flatMap((value) => {
        const item = record(value);
        return item && typeof item.accountId === "string" && typeof item.eventId === "string" ? [{ accountId: item.accountId, eventId: item.eventId, write: item.write }] : [];
      })
    : [];
  return {
    features: event.features as string[],
    role: typeof user.role === "string" ? user.role : "",
    userId: typeof user.id === "string" ? user.id : "",
    memberships,
    archived: typeof event.stage === "string" && event.stage.toUpperCase() === "ARCHIVED",
  };
}

export default function FeatureUseSwitch({ eventId, pageId }: { eventId: string; pageId: ConsolePageId }) {
  const feature = MENU_USE_FEATURE[pageId];
  const label = CONSOLE_PAGES[pageId].label;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Attempt | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "danger" | "warning"; text: string } | null>(null);
  const busyRef = useRef(false);
  const pendingRef = useRef<Attempt | null>(null);
  const eventRef = useRef(eventId);
  eventRef.current = eventId;
  const receipts = useEventReceipts(eventId);
  const otherReceipt = receipts.some((entry) => SETTINGS_RECEIPT_COMMANDS.has(entry.command) && entry.commandId !== pending?.commandId);

  const reload = useCallback(async () => {
    try {
      const loaded = await readLoaded(eventId);
      if (eventRef.current !== eventId) return;
      setLoad(loaded ? { kind: "ready", ...loaded } : { kind: "failed" });
    } catch {
      if (eventRef.current === eventId) setLoad((previous) => (previous.kind === "ready" ? previous : { kind: "failed" }));
    }
  }, [eventId]);

  useEffect(() => {
    setLoad({ kind: "loading" });
    setPending(null);
    pendingRef.current = null;
    setMessage(null);
    void reload();
  }, [eventId, reload]);
  // Another surface (기본 설정, another tab of the shell) changed the list: read it again unless a write is on its way.
  useEffect(() => {
    const onReload = () => { if (!busyRef.current && !pendingRef.current) void reload(); };
    window.addEventListener("eventouch:shell-reload", onReload);
    return () => window.removeEventListener("eventouch:shell-reload", onReload);
  }, [reload]);
  useEffect(() => (pending && load.kind === "ready" ? manageOperatorReceipt(pending.commandId) : undefined), [pending, load.kind]);

  const confirmAction = useActionConfirm();
  if (!feature) return null;
  const on = load.kind === "ready" && load.features.includes(feature);
  const canWrite = load.kind === "ready" && canWriteEvent({ role: load.role, userId: load.userId, memberships: load.memberships, eventId }, "event.features");
  const archived = load.kind === "ready" && load.archived;
  const locked = busy || otherReceipt || pending !== null;

  function settle(attempt: Attempt, features: string[]) {
    acknowledgeOperatorReceipt(attempt.commandId);
    forgetOperatorReceipt(attempt.commandId);
    pendingRef.current = null;
    setPending(null);
    setLoad((previous) => (previous.kind === "ready" ? { ...previous, features } : previous));
    setMessage({ tone: "success", text: attempt.use ? `「${label}」 사용을 켰습니다. 참가자 행사 페이지에 메뉴와 기능이 생깁니다.` : `「${label}」 사용을 껐습니다. 기존 기록은 지워지지 않습니다.` });
    window.dispatchEvent(new CustomEvent("eventouch:shell-reload"));
    window.dispatchEvent(new CustomEvent(FEATURES_CHANGED_EVENT));
  }

  async function send(attempt: Attempt, retry: boolean) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const res = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: attempt.commandId, command: "event.features", payload: attempt.payload }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (eventRef.current !== eventId) return;
      if (!res.ok || data === null) {
        const outcome = classifyRejection({ command: "event.features", status: res.status, ok: res.ok, data, retry });
        if (outcome.kind === "features-conflict") {
          abandonOperatorAttempt(attempt.commandId);
          forgetOperatorReceipt(attempt.commandId);
          pendingRef.current = null;
          setPending(null);
          setMessage({ tone: "warning", text: "다른 작업에서 운영 기능이 먼저 바뀌었습니다. 최신 상태를 불러왔으니 다시 선택해 주세요." });
          await reload();
        } else if (outcome.kind === "definitive") {
          pendingRef.current = null;
          setPending(null);
          setMessage({ tone: "danger", text: typeof data?.error === "string" ? data.error : "사용 설정을 바꾸지 못했습니다." });
        } else {
          pendingRef.current = attempt;
          setPending(attempt);
          setMessage({ tone: "warning", text: "처리 결과를 확인하지 못했습니다. 서버 처리 확인이나 같은 요청 다시 시도를 선택하세요." });
        }
        return;
      }
      if (!confirmsSettingsCommand("event.features", eventId, attempt.payload, data)) {
        pendingRef.current = attempt;
        setPending(attempt);
        setMessage({ tone: "warning", text: "처리 결과를 확인하지 못했습니다. 서버 처리 확인이나 같은 요청 다시 시도를 선택하세요." });
        return;
      }
      settle(attempt, data.features as string[]);
    } catch (error) {
      if (eventRef.current !== eventId) return;
      if (!retry && isOrganizationContextBlock(error)) {
        setMessage({ tone: "danger", text: "현재 조직을 확인한 뒤 다시 시도하세요." });
      } else {
        pendingRef.current = attempt;
        setPending(attempt);
        setMessage({ tone: "warning", text: "처리 결과를 확인하지 못했습니다. 서버 처리 확인이나 같은 요청 다시 시도를 선택하세요." });
      }
    } finally {
      busyRef.current = false;
      if (eventRef.current === eventId) setBusy(false);
    }
  }

  function choose(choice: Choice) {
    if (load.kind !== "ready" || !feature || locked || !canWrite || archived) return;
    const use = choice === "on";
    if (use === on) return;
    const next = use ? [...load.features, feature] : load.features.filter((item) => item !== feature);
    const expected = load.features;
    confirmAction.ask({
      summary: use ? `「${label}」 메뉴를 켤까요? 참가자 행사 페이지에 메뉴와 기능이 생깁니다.` : `「${label}」 메뉴를 끌까요? 참가자 행사 페이지에서 메뉴가 사라집니다. 기존 기록은 지워지지 않습니다.`,
      confirmLabel: use ? "사용함으로 바꾸기" : "사용안함으로 바꾸기",
      run: () => { void send({ commandId: randomCommandId(), payload: { features: next, expectedFeatures: expected }, use }, false); },
    });
  }

  async function checkReceipt() {
    const attempt = pendingRef.current;
    if (!attempt || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/command-receipts/${encodeURIComponent(attempt.commandId)}`, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { status?: unknown; command?: unknown } | null;
      if (eventRef.current !== eventId) return;
      if (res.ok && data?.status === "APPLIED" && data.command === "event.features") {
        acknowledgeOperatorReceipt(attempt.commandId);
        forgetOperatorReceipt(attempt.commandId);
        pendingRef.current = null;
        setPending(null);
        setMessage({ tone: "success", text: "서버에 반영된 것을 확인했습니다." });
        window.dispatchEvent(new CustomEvent("eventouch:shell-reload"));
    window.dispatchEvent(new CustomEvent(FEATURES_CHANGED_EVENT));
        await reload();
      } else {
        setMessage({ tone: "warning", text: res.ok && data?.status === "UNCONFIRMED" ? "아직 처리 여부를 확인할 수 없습니다. 잠시 후 다시 확인하세요." : "처리 결과를 확인하지 못했습니다. 계정과 행사 접근 권한을 확인한 뒤 다시 확인하세요." });
      }
    } catch {
      if (eventRef.current === eventId) setMessage({ tone: "warning", text: "서버에 연결하지 못했습니다. 요청은 다시 보내지 않았습니다." });
    } finally {
      busyRef.current = false;
      if (eventRef.current === eventId) setBusy(false);
    }
  }

  const readOnlyReason = archived ? "종료된 행사는 사용 설정을 바꿀 수 없습니다." : !canWrite ? "사용 설정은 행사 설정 권한이 있는 운영자가 바꿀 수 있습니다. 지금은 확인만 할 수 있습니다." : null;
  const headingId = `feature-use-${pageId}`;
  return (
    <section className={styles.block} aria-labelledby={headingId} data-feature-use-switch={feature} data-state={load.kind === "ready" ? (on ? "on" : "off") : load.kind}>
      {confirmAction.dialog}
      <div className={styles.head}>
        <div className={styles.copy}>
          <h2 id={headingId} className={styles.title}>사용설정</h2>
          <p className={styles.help}>
            「{label}」 메뉴를 쓸지 고릅니다. 기본은 사용안함이며, 사용함으로 바꾸면 행사 페이지에 메뉴(버튼)와 기능이 생깁니다.
            {feature === "stamp" ? " 부스 이용 인증형과 스탭 인증형은 같은 설정입니다." : ""}
          </p>
        </div>
        {load.kind === "ready" ? (
          <div className={styles.seg} role="radiogroup" aria-label={`${label} 사용 여부`} aria-describedby={readOnlyReason ? `${headingId}-ro` : undefined}>
            {OPTIONS.map((option) => {
              const checked = (option.value === "on") === on;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  disabled={locked || !canWrite || archived}
                  className={styles.segItem}
                  onClick={() => choose(option.value)}
                  onKeyDown={(event) => arrowMove(event, OPTIONS, on ? "on" : "off", choose)}
                >
                  {option.name}
                </button>
              );
            })}
          </div>
        ) : load.kind === "loading" ? (
          <span className={styles.loading} role="status">사용 설정을 불러오는 중입니다.</span>
        ) : null}
      </div>
      {load.kind === "failed" ? (
        <ConsoleNotice tone="warning" role="alert" action={{ label: "다시 불러오기", onClick: () => { setLoad({ kind: "loading" }); void reload(); } }}>
          사용 설정을 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도하세요.
        </ConsoleNotice>
      ) : null}
      {load.kind === "ready" && !on ? (
        <ConsoleNotice tone="info" role="status">
          「{label}」 메뉴는 지금 사용 안 함입니다. 참가자 행사 페이지에 메뉴와 기능이 보이지 않습니다. 이미 만든 내용과 기록은 지워지지 않습니다.
        </ConsoleNotice>
      ) : null}
      {readOnlyReason ? <p id={`${headingId}-ro`} className={styles.readOnly}>{readOnlyReason}</p> : null}
      {otherReceipt && !pending ? <p className={styles.readOnly} role="status">이전 설정 요청의 처리 결과를 화면 위에서 먼저 확인하세요.</p> : null}
      {pending ? (
        <div className={styles.recovery}>
          <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => void checkReceipt()}>서버 처리 확인</ProductButton>
          <ProductButton type="button" variant="ghost" disabled={busy || !canWrite || archived} onClick={() => void send(pending, true)}>같은 요청 다시 시도</ProductButton>
        </div>
      ) : null}
      {message ? <div className={styles.result}><ConsoleNotice tone={message.tone} role={message.tone === "danger" ? "alert" : "status"}>{message.text}</ConsoleNotice></div> : null}
    </section>
  );
}
