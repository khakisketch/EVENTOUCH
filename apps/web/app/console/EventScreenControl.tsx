"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ProductButton from "../ui/ProductButton";
import ProductLink from "../ui/ProductLink";
import ConsoleDialog from "./console-ui/ConsoleDialog";
import ConsoleNotice from "./console-ui/ConsoleNotice";
import { consoleFetch, subscribeConsoleFreshness } from "../../lib/console-api";
import { randomCommandId } from "../../lib/command-id";
import { abandonOperatorAttempt, acknowledgeOperatorReceipt, confirmsOperationsCommand } from "../../lib/operator-context";
import { forgetOperatorReceipt, waitForOperatorReceiptIdle } from "../../lib/operator-receipts";
import { useEventReceipts } from "../../lib/use-event-receipts";
import { readScreenContext } from "./events/[id]/content/notice-screen";
import { Seg } from "./console-ui/Seg";
import ScreenManagementPanel from "./events/[id]/programs/ScreenManagementPanel";
import ScreensPanel from "./events/[id]/programs/ScreensPanel";
import { followingCount, liveDesks, liveDrawPrograms, type ScreenDesk, type ScreenDrawProgram } from "./events/[id]/programs/screens-model";
import { useScreensView } from "./events/[id]/programs/use-screens";
import programStyles from "./events/[id]/programs/programs.module.css";
import screensStyles from "./events/[id]/programs/screens-panel.module.css";
import { reviewedDisplaySnapshot, screenLine, screenNowLabel, type ProgramScreen } from "./events/[id]/programs/program-display";
import { displayKey, type LiveDisplayOptions } from "./events/[id]/live/live-schedule";
import { SlidersIcon, MonitorIcon } from "./console-ui/ConsoleIcons";
import barStyles from "./console-ui/live-broadcast-bar.module.css";

const NO_OPTIONS: LiveDisplayOptions = { notices: [], modules: [], approvedPhotos: 0, approvedQuestions: 0 };

// canScreenPolicy: 독립 스크린의 공개 정보(screen.publicFields)는 행사 설정(settings) 권한이 따로 필요하다.
const CONTEXT_REFRESH_MS = 20_000;

/** The strip's place while the event is still being read, so the page under it does not move when the strip arrives. */
export function BroadcastBarPlaceholder() {
  return <div className={barStyles.bar} aria-hidden="true">
    <p className={barStyles.now}><MonitorIcon className={barStyles.icon} /><strong>현재 송출</strong><span className={barStyles.divider} /><span className={barStyles.name}>확인 중…</span></p>
    <div className={barStyles.actions}><ProductButton type="button" variant="ghost" disabled icon={<SlidersIcon className={barStyles.icon} />}>송출 설정</ProductButton></div>
  </div>;
}

export default function EventScreenControl({eventId, canDisplay, canScreenPolicy = false, eventEnded = false, broadcastBar = false}: {eventId: string; canDisplay: boolean; canScreenPolicy?: boolean; eventEnded?: boolean; broadcastBar?: boolean}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"event" | "screens">("event");
  const [panelBusy, setPanelBusy] = useState(false);
  const [desks, setDesks] = useState<ScreenDesk[]>([]);
  const [drawPrograms, setDrawPrograms] = useState<ScreenDrawProgram[]>([]);
  const [screen, setScreen] = useState<ProgramScreen | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [readError, setReadError] = useState(false);
  const active = useRef(true), reading = useRef(0), sending = useRef(false);
  const receipts = useEventReceipts(eventId);
  const held = receipts.some(item => item.command === "display.set");
  const screens = useScreensView(eventId, open, open);
  const refresh = useCallback(async () => {
    const seq = ++reading.current;
    const result = await readScreenContext(eventId, consoleFetch);
    if (!active.current || reading.current !== seq) return;
    setReadError(!result);
    if (result) { setScreen(result.screen); setDesks(liveDesks(result.workspace)); setDrawPrograms(liveDrawPrograms(result.workspace, result.screen.options)); }
  }, [eventId]);
  useEffect(() => {
    active.current = true;
    void refresh();
    const unsubscribe = subscribeConsoleFreshness(() => { void refresh(); });
    const openFor = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.eventId !== eventId) return;
      if (detail.tab === "screens") setTab("screens");
      setOpen(true);
    };
    window.addEventListener("eventouch:open-screen-control", openFor);
    return () => { active.current = false; ++reading.current; unsubscribe(); window.removeEventListener("eventouch:open-screen-control", openFor); };
  }, [eventId, refresh]);
  useEffect(() => { if (open) void refresh(); }, [open, refresh]);
  // 독립 스크린 탭이 열려 있는 동안은 가끔 다시 읽는다: 추첨 준비 장면이 결과를 따라간 것(「결과 표시 중」)처럼 데스크·프로그램 쪽에서 바뀐 이름표를 따라가려는 것이다.
  useEffect(() => {
    if (!open || tab !== "screens") return;
    const timer = window.setInterval(() => { void refresh(); }, CONTEXT_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [open, tab, refresh]);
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
  // 2026-12-21 owner: 라이브 이벤트 화면을 codex 시안대로 - 「현재 송출」 bar, one shared strip on top of every page of the 라이브 이벤트 section.
  // It reads the same stored output as the program boards (screenLine); 송출 설정 opens the existing 대형 화면 drawer. 2026-12-22 owner: no 화면으로 열기 here,
  // 라이브 이벤트 현황 picks the screens (its 「화면 연결」 box keeps the HDMI window and the addresses).
  const line = screen ? screenLine(screen) : null;
  const nowText = !line ? "확인 중…" : line.kind === "hidden" ? `화면 가림 중 · ${line.name.replace("설정된 화면 · ", "")}` : line.kind === "off" ? "대형 화면 꺼짐" : line.name;
  return <>
    {broadcastBar ? <section className={barStyles.bar} aria-label="현재 송출" data-broadcast-bar="">
      <p className={barStyles.now} role="status">
        <MonitorIcon className={barStyles.icon} />
        <strong>현재 송출</strong>
        <span className={barStyles.divider} aria-hidden="true" />
        <span className={barStyles.name} data-broadcast-now={line?.kind ?? "loading"}>{nowText}</span>
      </p>
      <div className={barStyles.actions}>
        <ProductButton type="button" variant="ghost" icon={<SlidersIcon className={barStyles.icon} />} onClick={() => setOpen(true)}>송출 설정</ProductButton>
      </div>
    </section> : null}
    {/* W38: the page says something only while the audience screen is masked; the entry itself is in the left menu. */}
    {screen?.hidden ? <ConsoleNotice tone="warning" role="status" roleOn="body" action={{ label: "대형 화면 열어 확인", onClick: () => setOpen(true) }}>대형 화면을 가린 상태입니다.</ConsoleNotice> : null}
    {open ? <ConsoleDialog title="대형 화면" presentation="drawer" onClose={() => { setOpen(false); setTab("event"); }} busy={busy || panelBusy}
      footer={<>
        <ProductButton type="button" variant="ghost" disabled={busy || panelBusy} onClick={() => { setOpen(false); setTab("event"); }}>닫기</ProductButton>
        <ProductLink variant="ghost" href={`/console/events/${encodeURIComponent(eventId)}/screens-status`} onClick={() => { setOpen(false); setTab("event"); }}>모든 화면 현황</ProductLink>
        {tab === "event" && screen?.screenOn && canDisplay ? <ProductButton type="button" variant="ghost" disabled={locked} onClick={() => void send({hidden:!screen.hidden})}>{screen.hidden ? "화면 복원" : "화면 가리기"}</ProductButton> : null}
      </>}>
      <div className={screensStyles.tabs}>
        <Seg label="대형 화면 종류" value={tab} onChange={setTab} disabled={busy || panelBusy}
          options={[{ value: "event", name: "행사 화면" }, { value: "screens", name: screens.view ? `독립 스크린 (${screens.view.screens.length})` : "독립 스크린" }]} />
      </div>
      {tab === "screens" ? <ScreensPanel eventId={eventId} canManage={canDisplay} canPolicy={canScreenPolicy} eventEnded={eventEnded} options={screen?.options ?? NO_OPTIONS} desks={desks} programs={drawPrograms} context={readError ? "error" : screen ? "ready" : "loading"} onRetryContext={() => void refresh()}
        view={screens.view} read={screens.read} reload={screens.reload} onBusyChange={setPanelBusy} /> : null}
      {tab === "event" && screens.view && followingCount(screens.view.screens) > 0 ? <p className={programStyles.screenManageNote} role="note">이 화면을 따라가는 독립 스크린 {followingCount(screens.view.screens)}대</p> : null}
      {tab === "event" && (readError || !screen) ? <p role="status">대형 화면 상태를 확인하는 중입니다. <ProductButton type="button" variant="ghost" onClick={() => void refresh()}>다시 확인</ProductButton></p> : null}
      {tab === "event" && held ? <p role="status">이전 화면 변경 요청의 처리 결과를 먼저 확인하세요.</p> : null}
      {tab === "event" && note ? <p role="status">{note}</p> : null}
      {tab === "event" && screen ? <ScreenManagementPanel screen={screen} display={screen.display} options={screen.options} currentKey={displayKey(screen.display)} canDisplay={canDisplay} locked={locked} busyKey={busy ? "display.set" : null} settingsHref={`/console/events/${encodeURIComponent(eventId)}/settings#settings-features`} onSend={(target, expected) => void send(target?.payload ?? {type:"idle"}, expected)} /> : null}
    </ConsoleDialog> : null}
  </>;
}
