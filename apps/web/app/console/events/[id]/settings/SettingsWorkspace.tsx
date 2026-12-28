"use client";

// 행사 설정 (owner 2026-12-28, 시안 19): 탭도 「사용할 기능」도 없는 한 화면. 다섯 줄이 전부이고, 옆 휴대폰의 같은 번호가 그 내용이 나오는 자리다.
// 「고치기」는 가운데 팝업에서 바꿀 것 하나만 묻고 바로 저장한다. 공지사항만 자기 화면이 있다(어디에 나오는지 줄마다 보이고 거기서 띄우고 내린다).
// 기능은 만들면 서버가 켠다(server/feature-on-demand.js). 진행 단계는 행사 홈에, 정원과 승인 방식은 양식 설정에 있다.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import BigRows, { BigRow } from "../../../console-ui/BigRows";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import { readCloseSnapshot } from "../../../console-event-close";
import { useBoardData } from "../live-board/use-board-data";
import { useRunCommand } from "../live-board/use-run-command";
import { parseNotices, phoneStateOf } from "../notices/notice-model";
import { useSettling } from "../to-screen/use-settling";
import BasicsSteps from "./BasicsSteps";
import LookDialog from "./LookDialog";
import ScheduleSteps from "./ScheduleSteps";
import SetupPhone, { phoneDesign } from "./SetupPhone";
import VenueSteps from "./VenueSteps";
import { basicsNote, parseSchedule, scheduleNote, timetableOf, venueNote, venueOf } from "./setup-model";
import styles from "./setup.module.css";

type Part = "basics" | "look" | "schedule" | "venue";
const PARTS: readonly Part[] = ["basics", "look", "schedule", "venue"];
const POLL_MS = 15000;
const FAILED = "행사 설정을 불러오지 못했습니다.";
// 이 화면에는 TV 상태가 없다: 다시 읽을 것은 행사 하나뿐이다.
const NO_TVS = { reload: async () => null };

/** 예전 주소가 가리키던 것: 저장해 둔 링크와 마감 안내가 그대로 맞는 자리로 간다. */
function oldAddress(url: URL): { go: string } | { open: Part } | null {
  const base = url.pathname.replace(/\/settings\/?$/, "");
  const step = url.searchParams.get("closeStep");
  if (url.hash === "#settings-stage" || step === "end" || step === "archive") return { go: `${base}${step ? `?closeStep=${step}` : ""}#event-stage` };
  if (url.hash === "#settings-intake") return { go: `${base}/participants/registration${url.search}` };
  if (url.hash === "#settings-basics") return { open: "basics" };
  const open = url.searchParams.get("open");
  // 일정 화면의 옛 주소는 program이었다.
  const part = open === "program" ? "schedule" : PARTS.find((item) => item === open);
  return part ? { open: part } : null;
}

export default function SettingsWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { state, reload } = useBoardData(eventId, FAILED, POLL_MS);
  const send = useRunCommand(eventId);
  const [part, setPart] = useState<Part | null>(null);
  const [done, setDone] = useState("");
  const ready = state.kind === "ready" ? state : null;
  const { settling, changed } = useSettling(ready ?? NO_TVS, reload, NO_TVS);
  const open = useCallback((next: Part | null) => { setDone(""); setPart(next); }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const found = oldAddress(url);
    if (!found) return;
    if ("go" in found) { router.replace(found.go); return; }
    url.searchParams.delete("open");
    url.hash = "";
    window.history.replaceState(window.history.state, "", url.pathname + url.search);
    setPart(found.open);
  }, [router]);

  const parts = useMemo(() => (ready ? {
    schedule: parseSchedule(ready.workspace), venue: venueOf(ready.workspace), timetable: timetableOf(ready.workspace),
    notices: parseNotices(ready.workspace).filter((item) => item.published), design: phoneDesign(eventId, ready.event, ready.workspace, "published"), phones: phoneStateOf(ready.event, ready.workspace),
  } : null), [ready, eventId]);

  if (!ready || !parts) {
    return (
      <ConsolePage pageId="settings" eventId={eventId}>
        {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="list" message="행사 설정을 불러오고 있습니다." />
          : <ConsoleStatePanel kind="failed" message={state.kind === "failed" ? state.message : FAILED} reason={state.kind === "failed" ? state.reason : undefined} onRetry={reload} />}
      </ConsolePage>
    );
  }
  const { model, event, workspace } = ready;
  const text = (key: string) => (typeof event[key] === "string" ? (event[key] as string) : "");
  const archived = text("stage").toUpperCase() === "ARCHIVED";
  const who = { role: model.role, userId: model.userId, memberships: model.memberships, eventId };
  const can = (command: string) => !archived && canWriteEvent(who, command);
  const allowed: Record<Part, boolean> = { basics: can("event.basics.save"), look: can("attendee.page.save") || can("live.style.save"), schedule: can("program.save"), venue: can("venue.save") };
  const eventName = model.eventName || text("name");
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const { schedule, venue, notices } = parts;
  const noticeNote = notices.length ? parts.phones === "open" ? `${notices.length}개 나오는 중 · 행사 날에는 행사 홈에서 바로 올립니다.` : `${notices.length}개 · ${parts.phones === "early" ? "행사를 공개하면 나옵니다." : "참가자 휴대폰에서 숨겨 두었습니다."}` : "아직 없습니다 · 행사 날에는 행사 홈에서 바로 올립니다.";
  const rows: { part: Part; title: string; note: string }[] = [
    { part: "basics", title: "행사 이름·날짜", note: basicsNote(event) },
    { part: "look", title: "화면 꾸미기", note: "휴대폰 배너와 배경색, TV 로고와 배경색" },
    { part: "schedule", title: "일정", note: scheduleNote(schedule) },
    { part: "venue", title: "행사장 정보", note: venueNote(venue) },
  ];
  const saved = () => changed();
  const close = () => setPart(null);
  const shared = { eventId, settling, send, onSaved: saved, onClose: close };
  return (
    <ConsolePage pageId="settings" eventId={eventId} eventName={eventName || undefined} closeSnapshot={readCloseSnapshot(event, workspace)}>
      {archived ? <ConsoleNotice tone="info" role="status">보관한 행사라 고칠 수 없습니다.</ConsoleNotice>
        : !Object.values(allowed).some(Boolean) ? <ConsoleNotice tone="info" role="status">이 계정은 볼 수만 있습니다. 고치려면 담당 운영자에게 권한을 요청하세요.</ConsoleNotice> : null}
      <div aria-live="polite" aria-atomic="true">{done ? <ConsoleNotice tone="success" role="status" action={{ label: "닫기", onClick: () => setDone("") }}>{done}</ConsoleNotice> : null}</div>
      <div className={styles.page}>
        <BigRows label="행사 설정" tall>
          {rows.map((row, index) => (
            <BigRow key={row.part} data-row={row.part} lead={<b className={styles.number}>{index + 1}</b>} title={row.title} note={row.note}
              actions={allowed[row.part] ? <ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${row.title} 고치기`} onClick={() => open(row.part)}>고치기</ProductButton> : undefined} />
          ))}
          <BigRow data-row="notices" lead={<b className={styles.number}>5</b>} title="공지사항" note={noticeNote} actions={<ProductLink variant="secondary" href={`${base}/content`}>공지 보기</ProductLink>} />
        </BigRows>
        <div className={styles.phone}>
          <SetupPhone design={parts.design} eventName={eventName} event={event} workspace={workspace} venue={venue.name} width={316} numbered label="참가자 휴대폰에 나오는 모습" />
        </div>
      </div>
      {part === "basics" ? <BasicsSteps {...shared} event={event} workspace={workspace} agency={model.role === "AGENCY"} /> : null}
      {part === "schedule" ? <ScheduleSteps {...shared} items={schedule} timetable={parts.timetable} eventDate={text("date")} eventStart={text("start")} venueName={venue.name} /> : null}
      {part === "venue" ? <VenueSteps {...shared} venue={venue} /> : null}
      {part === "look" ? (
        <LookDialog eventId={eventId} eventName={eventName} eventSlug={model.eventSlug} event={event} workspace={workspace} venue={venue.name} canPhone={can("attendee.page.save")} canTv={can("live.style.save")} settling={settling} send={send}
          onSaved={(message) => { changed(); if (message) { close(); setDone(message); } }} onClose={close} />
      ) : null}
    </ConsolePage>
  );
}
