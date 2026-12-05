"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ProductButton from "../ui/ProductButton";
import ConsoleDialog from "./console-ui/ConsoleDialog";
import ConsoleNotice from "./console-ui/ConsoleNotice";
import { consoleFetch, subscribeConsoleFreshness } from "../../lib/console-api";
import { randomCommandId } from "../../lib/command-id";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsOperationsCommand } from "../../lib/operator-context";
import { forgetOperatorReceipt, waitForOperatorReceiptIdle } from "../../lib/operator-receipts";
import { useEventReceipts } from "../../lib/use-event-receipts";
import { readScreen } from "./events/[id]/content/notice-screen";
import ScreenManagementPanel from "./events/[id]/programs/ScreenManagementPanel";
import { reviewedDisplaySnapshot, screenNowLabel, type ProgramScreen } from "./events/[id]/programs/program-display";
import { displayKey } from "./events/[id]/live/live-schedule";

export default function EventScreenControl({eventId, canDisplay}: {eventId: string; canDisplay: boolean}) {
  const [open, setOpen] = useState(false);
  const [screen, setScreen] = useState<ProgramScreen | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [readError, setReadError] = useState(false);
  const active = useRef(true), reading = useRef(0), sending = useRef(false);
  const receipts = useEventReceipts(eventId);
  const held = receipts.some(item => item.command === "display.set");
  const refresh = useCallback(async () => {
    const seq = ++reading.current;
    const result = await readScreen(eventId, consoleFetch);
    if (!active.current || reading.current !== seq) return;
    setReadError(!result);
    if (result) setScreen(result);
  }, [eventId]);
  useEffect(() => {
    active.current = true;
    void refresh();
    const unsubscribe = subscribeConsoleFreshness(() => { void refresh(); });
    const openFor = (event: Event) => { if ((event as CustomEvent).detail?.eventId === eventId) setOpen(true); };
    window.addEventListener("eventouch:open-screen-control", openFor);
    return () => { active.current = false; ++reading.current; unsubscribe(); window.removeEventListener("eventouch:open-screen-control", openFor); };
  }, [eventId, refresh]);
  useEffect(() => { if (open) void refresh(); }, [open, refresh]);
  async function send(payload: Record<string, unknown>, expected?: ReturnType<typeof reviewedDisplaySnapshot>) {
    if (!screen?.screenOn || !canDisplay || readError || held || sending.current) return;
    sending.current = true; setBusy(true); setNote("");
    const body = { ...payload, expectedDisplay: expected ?? reviewedDisplaySnapshot(screen) };
    const commandId = randomCommandId();
    try {
      const r = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({command:"display.set", commandId, payload:body})});
      const data = await r.json().catch(() => null);
      if (!active.current) return;
      if (r.ok && confirmsOperationsCommand("display.set", body, data)) {
        // Same settlement as the live desk: a confirmed write releases its receipt, or the controls stay locked.
        await waitForOperatorReceiptIdle(commandId);
        acknowledgeOperatorReceipt(commandId);
        forgetOperatorReceipt(commandId);
        setNote(payload.hidden === true ? "화면 가림을 적용했습니다." : payload.hidden === false ? "화면 가림을 해제했습니다." : "대형 화면을 바꿨습니다.");
      } else if (r.status >= 400 && r.status < 500 && ![408,425,429].includes(r.status)) {
        abandonOperatorAttempt(commandId);
        forgetOperatorReceipt(commandId);
        setNote(r.status === 409 ? "대형 화면이 그사이 바뀌었습니다. 지금 화면을 확인한 뒤 다시 선택하세요." : typeof data?.error === "string" ? data.error : "대형 화면을 바꿀 수 없습니다.");
      }
      else setNote("처리 결과가 불확실합니다. 창을 닫고 공통 처리 결과에서 확인하세요.");
    } catch { if (active.current) setNote("연결을 확인하지 못했습니다. 창을 닫고 공통 처리 결과에서 확인하세요."); }
    finally { if (active.current) { await refresh(); setBusy(false); } sending.current = false; }
  }
  const locked = held || busy || readError;
  return <>
    {/* W38: the page says something only while the audience screen is masked; the entry itself is in the left menu. */}
    {screen?.hidden ? <ConsoleNotice tone="warning" role="status" roleOn="body" action={{ label: "대형 화면 열어 확인", onClick: () => setOpen(true) }}>대형 화면을 가린 상태입니다.</ConsoleNotice> : null}
    {open ? <ConsoleDialog title="대형 화면" presentation="drawer" onClose={() => setOpen(false)} busy={busy}
      footer={<>
        <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>닫기</ProductButton>
        {screen?.screenOn && canDisplay ? <ProductButton type="button" variant="ghost" disabled={locked} onClick={() => void send({hidden:!screen.hidden})}>{screen.hidden ? "화면 복원" : "화면 가리기"}</ProductButton> : null}
      </>}>
      {readError || !screen ? <p role="status">대형 화면 상태를 확인하는 중입니다. <ProductButton type="button" variant="ghost" onClick={() => void refresh()}>다시 확인</ProductButton></p> : null}
      {held ? <p role="status">이전 화면 변경 요청의 처리 결과를 먼저 확인하세요.</p> : null}
      {note ? <p role="status">{note}</p> : null}
      {screen ? <ScreenManagementPanel screen={screen} display={screen.display} options={screen.options} currentKey={displayKey(screen.display)} canDisplay={canDisplay} locked={locked} busyKey={busy ? "display.set" : null} settingsHref={`/console/events/${encodeURIComponent(eventId)}/settings#settings-features`} onSend={(target, expected) => void send(target?.payload ?? {type:"idle"}, expected)} /> : null}
    </ConsoleDialog> : null}
  </>;
}
