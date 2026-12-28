"use client";

// 통계(시안 18): 기간을 고르면 숫자 셋과 막대가 함께 바뀐다. 막대를 누르면 그날만 시간대별로 본다.
// 출입 기록 파일도 여기서 고른 기간대로 내려받는다.

import { useMemo, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { DownloadIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import CountTabs from "../../../console-ui/CountTabs";
import StepDialog from "../../../console-ui/StepDialog";
import { DateRange } from "../../../console-ui/StepParts";
import PageNotices from "../PageNotices";
import { useBoardData, type BoardData } from "../live-board/use-board-data";
import EntryDownload from "./EntryDownload";
import StatChart from "./StatChart";
import { columnsOf, countIn, roundSpan, ROUNDS, spanBefore, spanProblem, spanWords, statFactsOf, UNIT_TITLE, type Round, type Span, type StatFacts } from "./stats-model";
import styles from "./stats.module.css";

const POLL_MS = 60000;
const count = (value: number) => value.toLocaleString("ko-KR");

export default function StatsHome({ eventId }: { eventId: string }) {
  const { state, reload, stale } = useBoardData(eventId, "통계를 불러오지 못했습니다.", POLL_MS);
  if (state.kind === "ready") return <Ready key={eventId} eventId={eventId} data={state} stale={stale} reload={reload} />;
  return (
    <ConsolePage pageId="analysis" eventId={eventId}>
      {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="overview" message="통계를 불러오고 있습니다." /> : <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={reload} />}
    </ConsolePage>
  );
}

function Ready({ eventId, data, stale, reload }: { eventId: string; data: Extract<BoardData, { kind: "ready" }>; stale: boolean; reload: () => void }) {
  const { model, event, workspace } = data;
  const facts = useMemo(() => statFactsOf(event, workspace), [event, workspace]);
  const operator = model.role === "AGENCY" || model.role === "MANAGER";
  return (
    <ConsolePage pageId="analysis" eventId={eventId} eventName={model.eventName}>
      <PageNotices stale={stale} onReload={reload} archived={false} />
      {!operator ? <ConsoleNotice tone="info">통계는 행사 운영자만 볼 수 있습니다.</ConsoleNotice>
        : !facts ? <ConsoleNotice tone="warning">참가자나 출입 기록을 다 읽지 못해 숫자를 보여 줄 수 없습니다. 새로고침해도 그대로면 조직 관리자에게 알려 주세요.</ConsoleNotice>
          : <Stats eventId={eventId} eventName={model.eventName} facts={facts} workspace={workspace} />}
    </ConsolePage>
  );
}

function Stats({ eventId, eventName, facts, workspace }: { eventId: string; eventName: string; facts: StatFacts; workspace: Record<string, unknown> }) {
  const [round, setRound] = useState<Round>("all");
  const [own, setOwn] = useState<Span | null>(null);
  const [open, setOpen] = useState<"span" | "download" | null>(null);
  const [done, setDone] = useState("");
  const now = new Date();
  const span = round === "custom" && own ? own : roundSpan(round === "custom" ? "all" : round, facts, now);
  const words = spanWords(span, now);
  const whole = round === "all";
  const { applications, entered } = whole ? { applications: facts.people.registered, entered: facts.people.entered } : countIn(facts, span);
  const { unit, columns } = useMemo(() => columnsOf(facts, { from: span.from, to: span.to }), [facts, span.from, span.to]);
  const empty = columns.every((column) => !column.applications && !column.entered);
  const over = facts.stage === "ENDED" || facts.stage === "ARCHIVED";

  const before = spanBefore(round, span);
  const earlier = before ? countIn(facts, before.span) : null;
  const beside = (value: number | undefined) => (before && value ? ` · ${before.name} ${count(value)}명` : "");
  const show = (next: Span) => { setOwn(next); setRound("custom"); };
  const heading = useRef<HTMLHeadingElement>(null);
  /** 누른 막대는 사라지므로 초점을 새 제목으로 옮긴다. */
  const zoom = (next: Span | null) => { if (next) { show(next); window.setTimeout(() => heading.current?.focus(), 0); } };

  return (
    <div className={styles.page}>
      <div aria-live="polite" aria-atomic="true">{done ? <ConsoleNotice tone="success" role="status" action={{ label: "닫기", onClick: () => setDone("") }}>{done}</ConsoleNotice> : null}</div>
      <div className={styles.bar}>
        <CountTabs ariaLabel="기간" items={ROUNDS} value={round} onChange={(key) => { if (key === "custom") setOpen("span"); else setRound(key as Round); }} />
        <p className={styles.span} data-stat-span={`${span.from} ${span.to}`}>{words}</p>
      </div>

      <dl className={styles.cards}>
        <div data-stat="entered"><dt>입장한 사람</dt><dd><b>{count(entered)}</b>명{whole ? (facts.people.approved ? ` · 참가 확정 ${count(facts.people.approved)}명 중 ${Math.round((entered / facts.people.approved) * 100)}%` : "") : beside(earlier?.entered)}</dd></div>
        <div data-stat="applications"><dt>신청</dt><dd><b>{count(applications)}</b>명{beside(earlier?.applications)}</dd></div>
        <div data-stat="missing"><dt>{over ? "오지 않은 사람" : "아직 안 온 사람"}</dt><dd><b>{count(facts.people.notEntered)}</b>명{whole || over ? "" : " · 지금 기준"}</dd></div>
      </dl>

      <section className={styles.block} aria-labelledby="stat-chart-title">
        <div className={styles.head}>
          <h2 id="stat-chart-title" ref={heading} tabIndex={-1}>{UNIT_TITLE[unit]}</h2>
          <ProductButton type="button" variant="secondary" aria-haspopup="dialog" icon={<DownloadIcon />} onClick={() => { setDone(""); setOpen("download"); }} data-stat-download="">출입 기록 내려받기</ProductButton>
        </div>
        {empty ? (
          <ConsoleEmptyState kind={whole ? "empty" : "filtered"} title={!whole ? "이 기간에는 신청도 입장도 없습니다." : over ? "신청도 입장도 없었습니다." : "아직 신청도 입장도 없습니다."}
            description={!whole ? "위에서 다른 기간을 골라 보세요." : over ? undefined : "신청이 들어오면 여기에 막대로 보입니다."} />
        ) : (
          <>
            <ul className={styles.legend} aria-label="막대 색"><li data-bar="applications">신청</li><li data-bar="entered">입장</li></ul>
            <StatChart title={UNIT_TITLE[unit]} columns={columns} openHint={unit === "day" ? "시간대별로 보기" : "날짜별로 보기"} onOpen={(column) => zoom(column.span)} />
          </>
        )}
      </section>

      {open === "span" ? <SpanStep seed={span} onClose={() => setOpen(null)} onPick={(next) => { show(next); setOpen(null); }} /> : null}
      {open === "download" ? <EntryDownload eventId={eventId} eventName={eventName} workspace={workspace} span={span} words={words} onClose={() => setOpen(null)} onDone={(text) => { setOpen(null); setDone(text); }} /> : null}
    </div>
  );
}

/** 직접 선택: 첫날과 끝날. */
function SpanStep({ seed, onClose, onPick }: { seed: Span; onClose: () => void; onPick: (span: Span) => void }) {
  const [span, setSpan] = useState(seed);
  const [error, setError] = useState("");
  const see = () => { const problem = spanProblem(span); if (problem) setError(problem); else onPick(span); };
  return (
    <StepDialog stepKey="span" question="어느 기간을 볼까요?" error={error} onClose={onClose} primary={{ label: "보기", onPress: see }}>
      <DateRange start={span.from} end={span.to} onValue={(next) => { setError(""); setSpan({ from: next.start ?? span.from, to: next.end ?? span.to }); }} />
    </StepDialog>
  );
}
