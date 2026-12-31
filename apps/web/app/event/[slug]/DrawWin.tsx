"use client";

// 추첨에 당첨된 사람의 휴대폰에 뜨는 축하 창(owner 2026-12-29). 어느 참가자 화면을 보고 있어도 뜬다.
// 5초마다 도는 공개 읽기는 AttendeeSpotlight 것 하나뿐이다. 이름이 공개된 당첨이 달라졌을 때와 화면을 다시 켰을 때만 내 티켓을 한 번 읽고,
// 티켓이 없는 휴대폰은 읽지 않는다. 룰렛 경품은 여기서 띄우지 않는다: 돌림판이 멈추기 전에 결과를 말하게 된다.

import { useEffect, useState } from "react";
import { readTabTicket } from "../../../lib/attendee-ticket-intake";
import { drawWins, rememberWin, seenWins, startSeen, winToShow, type DrawWin as Win } from "../../../lib/attendee-wins";
import ResultWindow from "./ui/ResultWindow";

/** 행사장 화면은 이름이 공개되고 1초쯤 뒤에 따라온다. 휴대폰이 먼저 말하지 않게 조금 더 기다린다. */
const AFTER_SCREEN_MS = 2000;
const RETRY_MS = 5000;

/** 공개 읽기에서 온 신호: 이 탭의 티켓, 이름이 공개된 당첨(attendee-wins drawMark), 서버 시각. */
export type DrawPulse = { ticket: string; mark: string; now: number };

export default function DrawWin({ slug, pulse, shown, ticketHref }: { slug: string; pulse: DrawPulse | null; shown: boolean; ticketHref: string | null }) {
  const [found, setFound] = useState<{ wins: Win[]; seen: string[] }>({ wins: [], seen: [] });

  useEffect(() => {
    if (!pulse?.ticket || !pulse.mark) {
      setFound({ wins: [], seen: [] });
      // 아직 뽑힌 사람이 없을 때 연 휴대폰도 적어 둔다: 나중에 다시 열었을 때 그사이의 당첨을 축하할 수 있다.
      if (pulse?.ticket && !seenWins(slug)) startSeen(slug, [], pulse.now);
      return;
    }
    const { ticket, now } = pulse;
    const controller = new AbortController();
    let timer = window.setTimeout(() => void read(), AFTER_SCREEN_MS);
    async function read() {
      try {
        const { res, data } = await readTabTicket<{ workspace?: { rewards?: unknown } }>(slug, ticket, controller.signal);
        if (res.status >= 500) throw new Error(String(res.status));
        const wins = res.ok ? drawWins(data?.workspace?.rewards) : [];
        setFound({ wins, seen: seenWins(slug) ?? (res.ok ? startSeen(slug, wins, now) : []) });
      } catch {
        if (!controller.signal.aborted) timer = window.setTimeout(() => void read(), RETRY_MS);
      }
    }
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [slug, pulse]);

  const win = winToShow(found.wins, found.seen);
  if (!shown || !win) return null;
  return (
    <ResultWindow key={win.id} result={{ from: [win.name || "경품 추첨", win.place].filter(Boolean).join(" · "), prize: win.prize }} ticketHref={ticketHref}
      onClose={() => setFound((last) => ({ ...last, seen: rememberWin(slug, win.id) }))} />
  );
}
