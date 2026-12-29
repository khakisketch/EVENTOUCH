"use client";

// 공지사항 화면과 행사 홈이 함께 쓰는 것: 공지마다 어디에 나오는지 읽은 줄과, 쓰기·띄우기·내리기를 묻는 창.

import { useCallback, useMemo, useState } from "react";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import type { BoardData } from "../live-board/use-board-data";
import { onScreen } from "../to-screen/to-screen-model";
import type { Tvs } from "../to-screen/use-tvs";
import NoticeFlow, { type NoticeFlowAt } from "./NoticeFlow";
import { noticeShown, noticeWhere, parseNotices, phoneStateOf } from "./notice-model";

export function useNotices(eventId: string, state: BoardData, tvs: Tvs, reload: () => void) {
  const [flow, setFlow] = useState<NoticeFlowAt | null>(null);
  const [done, setDone] = useState("");
  const open = useCallback((next: NoticeFlowAt | null) => { setDone(""); setFlow(next); }, []);
  const ready = state.kind === "ready" ? state : null;
  const notices = useMemo(() => (ready ? parseNotices(ready.workspace) : []), [ready]);
  const phones = ready ? phoneStateOf(ready.event, ready.workspace) : "early";
  const stage = String(ready?.event.stage ?? "").toUpperCase();
  const archived = stage === "ARCHIVED";
  const ended = stage === "ENDED";
  const may = (command: string) => ready !== null && !archived && canWriteEvent({ role: ready.model.role, userId: ready.model.userId, memberships: ready.model.memberships, eventId }, command);
  const canScreen = may("display.set");
  // TV에 나오는 공지를 맨 위에 둔다: 내릴 것을 먼저 찾게.
  const rows = notices.map((notice) => {
    const shown = noticeShown(notice.id, ready?.source.display ?? {}, tvs.list);
    return { notice, shown, live: onScreen(shown), where: noticeWhere(notice, shown, phones) };
  });
  const dialog = flow && ready ? (
    <NoticeFlow eventId={eventId} slug={ready.model.eventSlug} flow={flow} setFlow={setFlow} notices={notices} display={ready.source.display} source={ready.source} workspace={ready.workspace} tvs={tvs}
      mainOn={Boolean(tvs.view?.main.connected) || ready.source.display.type !== "idle" || tvs.screens.some((screen) => screen.follow)} phones={phones} ended={ended} canScreen={canScreen} reload={reload} onDone={setDone} />
  ) : null;
  return {
    rows: [...rows.filter((row) => row.live), ...rows.filter((row) => !row.live)], archived, ended, canWrite: may("notice.save"), canScreen, open, dialog,
    /** 끝난 일을 알리는 한 줄. */ line: done ? <ConsoleNotice tone="success" role="status" action={{ label: "닫기", onClick: () => setDone("") }}>{done}</ConsoleNotice> : null,
  };
}
