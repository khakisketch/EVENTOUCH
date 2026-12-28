"use client";

// 공지사항(행사 설정 → 공지 보기, 시안 19-4): 어디에 나오는지 줄마다 적혀 있고, 그 줄에서 바로 띄우고 내린다.
// 쓰기·띄우기·내리기·고치기는 모두 한 화면에 하나씩 묻는 창(NoticeFlow)에서 끝난다.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ProductButton from "../../../../ui/ProductButton";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import BigRows, { BigRow } from "../../../console-ui/BigRows";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { MonitorIcon, PlusIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import RowMenu, { type RowMenuItem } from "../../../console-ui/RowMenu";
import { useBoardData } from "../live-board/use-board-data";
import { placeWords } from "../to-screen/to-screen-model";
import { useTvs } from "../to-screen/use-tvs";
import NoticeFlow, { type NoticeFlowAt } from "./NoticeFlow";
import { cutTvs, noticeShown, noticeWhere, onScreen, parseNotices, phoneStateOf, type Notice } from "./notice-model";

const POLL_MS = 10000;
const FAILED = "공지사항을 불러오지 못했습니다.";

export default function NoticesWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { state, reload } = useBoardData(eventId, FAILED, POLL_MS);
  const tvs = useTvs(eventId);
  const [flow, setFlow] = useState<NoticeFlowAt | null>(null);
  const [done, setDone] = useState("");
  const open = useCallback((next: NoticeFlowAt | null) => { setDone(""); setFlow(next); }, []);
  // 행사 홈에서 `?notice=new`로 오면 바로 쓰기를 연다. 예전 주소(#content-program, #content-venue)는 행사 설정으로 보낸다.
  useEffect(() => {
    const url = new URL(window.location.href);
    const old = /^#content-(program|venue)/.exec(url.hash);
    if (old) { router.replace(`/console/events/${encodeURIComponent(eventId)}/settings?open=${old[1]}`); return; }
    if (url.searchParams.get("notice") !== "new") return;
    url.searchParams.delete("notice");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    setFlow({ at: "write" });
  }, [eventId, router]);
  const ready = state.kind === "ready" ? state : null;
  const notices = useMemo(() => (ready ? parseNotices(ready.workspace) : []), [ready]);

  if (!ready) {
    return (
      <ConsolePage pageId="content" eventId={eventId}>
        {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="list" message="공지사항을 불러오고 있습니다." />
          : <ConsoleStatePanel kind="failed" message={state.kind === "failed" ? state.message : FAILED} reason={state.kind === "failed" ? state.reason : undefined} onRetry={reload} />}
      </ConsolePage>
    );
  }
  const { model, source, workspace, event } = ready;
  const who = { role: model.role, userId: model.userId, memberships: model.memberships, eventId };
  const canWrite = canWriteEvent(who, "notice.save");
  const canScreen = canWriteEvent(who, "display.set");
  const phones = phoneStateOf(event, workspace);
  const mainOn = Boolean(tvs.view?.main.connected) || source.display.type !== "idle" || tvs.screens.some((screen) => screen.follow);
  // TV에 나오는 공지를 맨 위에 둔다: 내릴 것을 먼저 찾게.
  const rows = notices.map((notice) => ({ notice, shown: noticeShown(notice.id, source.display, tvs.list) }));
  const ordered = [...rows.filter((row) => onScreen(row.shown)), ...rows.filter((row) => !onScreen(row.shown))];
  const write = <ProductButton type="button" variant="primary" icon={<PlusIcon />} aria-haspopup="dialog" data-notice-write="" onClick={() => open({ at: "write" })}>새 공지</ProductButton>;
  return (
    <ConsolePage pageId="content" eventId={eventId} eventName={model.eventName || undefined} headerActions={canWrite && notices.length ? write : undefined}>
      {!canWrite ? <ConsoleNotice tone="info" role="status">이 계정은 볼 수만 있습니다. 공지를 쓰려면 담당 운영자에게 권한을 요청하세요.</ConsoleNotice> : null}
      <div aria-live="polite" aria-atomic="true">{done ? <ConsoleNotice tone="success" role="status" action={{ label: "닫기", onClick: () => setDone("") }}>{done}</ConsoleNotice> : null}</div>
      {notices.length ? (
        <BigRows label="공지사항">
          {ordered.map(({ notice, shown }) => {
            const where = noticeWhere(notice, shown, phones);
            const cut = cutTvs(shown);
            return (
              <BigRow key={notice.id} data-row={notice.id} title={notice.title || "제목 없는 공지"} note={where.note} tone={where.hot ? "hot" : undefined} alert={cut.length ? `${placeWords(cut.map((tv) => tv.name))} 연결 끊김` : undefined}
                actions={canWrite ? <RowActions notice={notice} live={onScreen(shown)} canScreen={canScreen} open={open} /> : undefined} />
            );
          })}
        </BigRows>
      ) : <ConsoleEmptyState kind="empty" title="아직 공지가 없습니다" description="공지를 쓰면 참가자 휴대폰과 TV에 바로 띄울 수 있습니다." action={canWrite ? write : undefined} />}
      {flow ? (
        <NoticeFlow eventId={eventId} slug={model.eventSlug} flow={flow} setFlow={setFlow} notices={notices} display={source.display} source={source} workspace={workspace} tvs={tvs} mainOn={mainOn} phones={phones} canScreen={canScreen} reload={reload} onDone={setDone} />
      ) : null}
    </ConsolePage>
  );
}

function RowActions({ notice, live, canScreen, open }: { notice: Notice; /** TV에 나오는 중 */ live: boolean; canScreen: boolean; open: (flow: NoticeFlowAt) => void }) {
  const id = notice.id;
  const where = () => open({ at: "where", id });
  const press = live && canScreen ? { label: "내리기", icon: undefined, onPress: () => open({ at: "lower", id }) }
    : canScreen || !notice.published ? { label: "화면에 띄우기", icon: <MonitorIcon />, onPress: where } : null;
  const items: RowMenuItem[] = [
    ...(notice.waiting ? [{ key: "newer", label: "고친 글 보이기", onSelect: () => open({ at: "newer", id }) }] : []),
    { key: "edit", label: "고치기", onSelect: () => open({ at: "edit", id }) },
    ...(notice.waiting ? [] : [{ key: "pin", label: notice.pinned ? "고정 풀기" : "맨 위에 고정", onSelect: () => open({ at: "pin", id }) }]),
    ...(live && canScreen ? [{ key: "where", label: "다른 화면에도 띄우기", onSelect: where }] : []),
    ...(notice.published ? [{ key: "hide", label: "휴대폰에서 내리기", onSelect: () => open({ at: "hide", id }) }] : []),
    { key: "delete", label: "삭제", danger: true, onSelect: () => open({ at: "delete", id }) },
  ];
  return (
    <>
      {press ? <ProductButton type="button" variant="secondary" icon={press.icon} aria-haspopup="dialog" aria-label={`${notice.title} ${press.label}`} onClick={press.onPress}>{press.label}</ProductButton> : null}
      <RowMenu name={notice.title} items={items} />
    </>
  );
}
