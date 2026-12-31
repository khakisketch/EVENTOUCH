"use client";

// 프로그램 화면의 줄들. 서버는 누구에게나 같은 말을 그리고, 티켓이 있는 휴대폰은 내가 이미 마친 것을 그렇게 고쳐 적는다: 「지금 돌릴 수 있습니다」
// → 「돌렸습니다」(owner 2026-12-29 시안). 화면을 열거나 다시 불러왔을 때 내 티켓을 한 번만 읽고, 고칠 줄이 없으면 읽지 않는다.

import { useEffect, useState } from "react";
import { doneRowKeys, doneWord, type EventRow } from "../../../../lib/attendee-home-extras";
import { readTabTicket, tabTicket } from "../../../../lib/attendee-ticket-intake";
import AttendeeListRow, { AttendeeList } from "../ui/AttendeeListRow";

/** 이 탭이 마지막으로 읽은 것. 다른 화면에 다녀와도 말이 잠깐 되돌아가 보이지 않는다. */
let last: { ticket: string; done: string[] } | null = null;

export default function ProgramRows({ slug, events }: { slug: string; events: EventRow[] }) {
  const [done, setDone] = useState<string[]>(() => (last && last.ticket === tabTicket(slug) ? last.done : []));
  useEffect(() => {
    const ticket = events.some((event) => doneWord(event)) ? tabTicket(slug) : "";
    if (!ticket) return;
    const controller = new AbortController();
    void readTabTicket<{ workspace?: Record<string, unknown> }>(slug, ticket, controller.signal).then(({ res, data }) => {
      if (!res.ok || !data?.workspace || controller.signal.aborted) return;
      last = { ticket, done: doneRowKeys(data.workspace) };
      setDone(last.done);
    }).catch(() => { /* 읽지 못하면 누구에게나 같은 말 그대로다. 누르면 그 화면이 내 결과를 말한다. */ });
    return () => controller.abort();
  }, [slug, events]);
  return (
    <AttendeeList label="프로그램">
      {events.map((event) => {
        const mine = done.includes(event.key) ? doneWord(event) : "";
        return <AttendeeListRow key={event.key} large icon={event.icon} title={event.title} meta={mine || event.meta} href={event.href} active={event.state === "open" && !mine} />;
      })}
    </AttendeeList>
  );
}
