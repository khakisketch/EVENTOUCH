"use client";

// 공지사항(행사 설정 → 공지 보기, 시안 19-4): 어디에 나오는지 줄마다 적혀 있고, 그 줄에서 바로 띄우고 내린다.
// 쓰기·띄우기·내리기·고치기는 모두 한 화면에 하나씩 묻는 창(NoticeFlow)에서 끝난다.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ProductButton from "../../../../ui/ProductButton";
import BigRows, { BigRow } from "../../../console-ui/BigRows";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { MonitorIcon, PlusIcon } from "../../../console-ui/ConsoleIcons";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import RowMenu, { type RowMenuItem } from "../../../console-ui/RowMenu";
import { useBoardData } from "../live-board/use-board-data";
import PageNotices from "../PageNotices";
import { placeWords } from "../to-screen/to-screen-model";
import { useTvs } from "../to-screen/use-tvs";
import type { NoticeFlowAt } from "./NoticeFlow";
import { cutTvs, type Notice } from "./notice-model";
import { useNotices } from "./use-notices";

const POLL_MS = 10000;
const FAILED = "공지사항을 불러오지 못했습니다.";

export default function NoticesWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { state, reload, stale } = useBoardData(eventId, FAILED, POLL_MS);
  const tvs = useTvs(eventId);
  const { rows, archived, ended, canWrite, canScreen, open, dialog, line } = useNotices(eventId, state, tvs, reload);
  const [asked, setAsked] = useState(false);
  // `?notice=new`로 오면 바로 쓰기를 연다(쓸 수 있는 사람인지 읽은 뒤에). 예전 주소(#content-program, #content-venue)는 행사 설정으로 보낸다.
  useEffect(() => {
    const url = new URL(window.location.href);
    const old = /^#content-(program|venue)/.exec(url.hash);
    if (old) { router.replace(`/console/events/${encodeURIComponent(eventId)}/settings?open=${old[1]}`); return; }
    if (url.searchParams.get("notice") !== "new") return;
    url.searchParams.delete("notice");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    setAsked(true);
  }, [eventId, router]);
  useEffect(() => {
    if (!asked || state.kind !== "ready") return;
    setAsked(false);
    if (canWrite) open({ at: "write" });
  }, [asked, state, canWrite, open]);
  if (state.kind !== "ready") {
    return (
      <ConsolePage pageId="content" eventId={eventId}>
        {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="list" message="공지사항을 불러오고 있습니다." />
          : <ConsoleStatePanel kind="failed" message={state.kind === "failed" ? state.message : FAILED} reason={state.kind === "failed" ? state.reason : undefined} onRetry={reload} />}
      </ConsolePage>
    );
  }
  const write = <ProductButton type="button" variant="primary" icon={<PlusIcon />} aria-haspopup="dialog" data-notice-write="" onClick={() => open({ at: "write" })}>새 공지</ProductButton>;
  return (
    <ConsolePage pageId="content" eventId={eventId} headerActions={canWrite && rows.length ? write : undefined}>
      <PageNotices news={line} stale={stale} onReload={reload} archived={archived} locked={!canWrite && "공지를 쓰려면"} />
      {rows.length ? (
        <BigRows label="공지사항">
          {rows.map(({ notice, shown, live, where }) => {
            const cut = cutTvs(shown);
            return (
              <BigRow key={notice.id} data-row={notice.id} title={notice.title || "제목 없는 공지"} note={where.note} tone={where.hot ? "hot" : undefined} alert={cut.length ? `${placeWords(cut.map((tv) => tv.name))} 연결 끊김` : undefined}
                actions={canWrite ? <RowActions notice={notice} live={live} canScreen={canScreen} ended={ended} open={open} /> : undefined} />
            );
          })}
        </BigRows>
      ) : <ConsoleEmptyState kind="empty" title="아직 공지가 없습니다" description={archived ? undefined : `공지를 쓰면 참가자 휴대폰${ended ? "" : "과 TV"}에 바로 띄울 수 있습니다.`} action={canWrite ? write : undefined} />}
      {dialog}
    </ConsolePage>
  );
}

function RowActions({ notice, live, canScreen, ended, open }: { notice: Notice; /** TV에 나오는 중 */ live: boolean; canScreen: boolean; ended: boolean; open: (flow: NoticeFlowAt) => void }) {
  const id = notice.id;
  // 끝난 행사는 TV에 띄울 수 없다. 이미 휴대폰에 나온 공지라면 더 띄울 곳이 없다.
  const toTv = canScreen && !ended;
  const where = () => open({ at: "where", id });
  const press = live && canScreen ? { label: "내리기", icon: undefined, onPress: () => open({ at: "lower", id }) }
    : toTv || !notice.published ? { label: "화면에 띄우기", icon: <MonitorIcon />, onPress: where } : null;
  const items: RowMenuItem[] = [
    ...(notice.waiting ? [{ key: "newer", label: "고친 글 보이기", onSelect: () => open({ at: "newer", id }) }] : []),
    { key: "edit", label: "고치기", onSelect: () => open({ at: "edit", id }) },
    ...(notice.waiting ? [] : [{ key: "pin", label: notice.pinned ? "고정 풀기" : "맨 위에 고정", onSelect: () => open({ at: "pin", id }) }]),
    ...(live && toTv ? [{ key: "where", label: "다른 화면에도 띄우기", onSelect: where }] : []),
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
