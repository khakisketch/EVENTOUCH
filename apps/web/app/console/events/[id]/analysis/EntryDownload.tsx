"use client";

// 출입 기록 내려받기: 어떤 기록인지 고르면 몇 건인지 보여 주고, 엑셀이나 CSV로 받는다. 기간은 통계 화면에서 고른 대로다.
// 처리되지 못한 스캔(이미 입장, 티켓 없음 …)도 까닭과 함께 들어간다.

import { useEffect, useState } from "react";
import { consoleFetch } from "../../../../../lib/console-api";
import { checkinExportFilename, checkinHistoryRows, type CheckinHistory } from "../../../../../lib/checkin-export";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice, StepNote } from "../../../console-ui/StepParts";
import { saveTable } from "../event-files";
import { entryPicks, entryQuery, refusedWords, type EntryPick, type Span } from "./stats-model";

const FAILED = "출입 기록을 불러오지 못했습니다. 연결을 확인하고 다시 눌러 주세요.";

export default function EntryDownload({ eventId, eventName, workspace, span, words, onClose, onDone }: {
  eventId: string; eventName: string; workspace: Record<string, unknown>; span: Span; /** 「12월 16일 – 12월 23일」 */ words: string; onClose: () => void; onDone: (text: string) => void;
}) {
  const [picks] = useState(() => entryPicks(workspace));
  const [pick, setPick] = useState<EntryPick | null>(picks.length === 1 ? picks[0] : null);
  const [history, setHistory] = useState<CheckinHistory | null>(null);
  const [error, setError] = useState("");
  const [again, setAgain] = useState(0);
  const [busy, setBusy] = useState(false);
  const { from, to } = span;

  useEffect(() => {
    if (!pick) return;
    let gone = false;
    (async () => {
      try {
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/checkin-history?${entryQuery(pick, { from, to })}`, { cache: "no-store" });
        const data = (await response.json().catch(() => null)) as (CheckinHistory & { error?: unknown }) | null;
        if (gone) return;
        if (response.ok && Array.isArray(data?.rows)) { setHistory(data); setError(""); } else setError(typeof data?.error === "string" ? data.error : FAILED);
      } catch { if (!gone) setError(FAILED); }
    })();
    return () => { gone = true; };
  }, [again, eventId, from, pick, to]);

  if (!pick) {
    return (
      <StepDialog stepKey="pick" question="어떤 기록을 받을까요?" sub={`${words} 기록입니다. 다른 날은 화면에서 기간을 바꾸고 받으세요.`} onClose={onClose}>
        {picks.map((item) => <StepChoice key={item.key} title={item.title} note={item.note} go data-choice={item.key} onPress={() => { setHistory(null); setError(""); setPick(item); }} />)}
      </StepDialog>
    );
  }

  const total = history?.rows.length ?? 0;
  const refused = history ? refusedWords(history) : null;
  const save = async (kind: "xlsx" | "csv") => {
    if (!history || busy) return;
    setBusy(true);
    try {
      await saveTable(checkinHistoryRows(history), checkinExportFilename(eventName, kind), "출입 기록", kind);
      onDone(`출입 기록 ${total.toLocaleString("ko-KR")}건을 내려받았습니다.`);
    } catch { setError("파일을 만들지 못했습니다. 다시 눌러 주세요."); setBusy(false); }
  };
  return (
    <StepDialog stepKey="save" question={!history ? (error ? "기록을 불러오지 못했습니다" : "기록을 모으고 있습니다") : total ? `기록 ${total.toLocaleString("ko-KR")}건을 받을까요?` : "받을 기록이 없습니다"}
      sub={[words, pick.key === "all" ? "" : pick.title].filter(Boolean).join(" · ")} busy={busy} error={error} onClose={onClose} onBack={picks.length > 1 ? () => { setPick(null); setHistory(null); setError(""); } : undefined}
      primary={history ? (total ? { label: "엑셀로 받기", onPress: () => void save("xlsx") } : { label: "확인", onPress: onClose }) : { label: error ? "다시 불러오기" : "엑셀로 받기", disabled: !error, onPress: () => { setError(""); setAgain((value) => value + 1); } }}
      link={total ? { label: "CSV로 받기", onPress: () => void save("csv") } : undefined}>
      {refused?.count ? <StepNote>{`처리되지 못한 스캔 ${refused.count.toLocaleString("ko-KR")}건도 이유와 함께 들어갑니다. ${refused.words}`}</StepNote> : null}
      {history?.truncated ? <StepNote>기록이 너무 많아 일부만 담깁니다. 기간을 나누어 받아 주세요.</StepNote> : null}
      {history && !total ? <StepNote>이 기간에 찍힌 기록이 없습니다. 화면에서 다른 기간을 골라 보세요.</StepNote> : null}
    </StepDialog>
  );
}
