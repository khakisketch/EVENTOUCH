"use client";

// 행사 홈(시안 01): 공지 올리기, 진행 단계, 입장 숫자, 지금 할 일과 오늘의 일정이 전부다(owner 2026-12-28).
// 화면에 띄운 공지만 한 줄로 보이고 그 자리에서 내린다. 이벤트와 입장·퇴장을 띄운 화면은 저마다의 메뉴에서 다룬다.
// 단계는 스스로 바뀌지 않는다: 다음 단계를 누르면 한 번 묻고 넘어간다(「종료」는 행사 마감 창).

import { useEffect, useState, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { BangIcon, CheckIcon, ChevronRightIcon, DocumentIcon, GiftIcon, ImageIcon, ListIcon, MegaphoneIcon, MessageIcon, PencilIcon, QuestionIcon, UserPlusIcon, UsersIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import { useBoardData } from "../live-board/use-board-data";
import { cutTvs } from "../notices/notice-model";
import { useNotices } from "../notices/use-notices";
import { parseSchedule } from "../settings/setup-model";
import { placeWords } from "../to-screen/to-screen-model";
import { useTvs } from "../to-screen/use-tvs";
import StageSteps from "./StageSteps";
import { DAY_STATE, dayOf, homeLine, homeTasks, isStage, peopleOf, readableOf, type HomeTask } from "./home-model";
import { STEPS, nextStageOf, reached, stageFactsOf, stageOf, type NextStage } from "./stage-model";
import styles from "./home.module.css";

const POLL_MS = 60000;
const CLOCK_MS = 30000;
const FAILED = "행사 홈을 불러오지 못했습니다.";
const ICONS: Record<HomeTask["key"], ReactNode> = {
  end: <CheckIcon />, start: <CheckIcon />, publish: <CheckIcon />, people: <UserPlusIcon />, mixed: <BangIcon />, pending: <UsersIcon />, waiting: <ListIcon />, message: <MessageIcon />,
  question: <QuestionIcon />, photo: <ImageIcon />, post: <PencilIcon />, reward: <GiftIcon />, rewardCheck: <GiftIcon />, unclear: <BangIcon />, report: <DocumentIcon />,
};

/** 새로 읽지 않아도 「진행 중」과 「끝남」이 시간에 맞게 바뀐다. */
function useClock(): Date {
  const [at, setAt] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setAt(new Date()), CLOCK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return at;
}

export default function EventHome({ eventId }: { eventId: string }) {
  const { state, reload, stale } = useBoardData(eventId, FAILED, POLL_MS, true);
  const tvs = useTvs(eventId);
  const notices = useNotices(eventId, state, tvs, reload);
  const at = useClock();
  const [move, setMove] = useState<NextStage | null>(null);
  const [done, setDone] = useState("");
  const ready = state.kind === "ready" ? state : null;
  const stage = stageOf(ready?.event.stage);
  const can = (command: string) => ready !== null && canWriteEvent({ role: ready.model.role, userId: ready.model.userId, memberships: ready.model.memberships, eventId }, command);
  const canMove = can("event.stage");
  const next = canMove ? nextStageOf(stage) : null;
  // 다른 화면에서 「행사 홈에서 단계 바꾸기」로 왔다(#event-stage).
  useEffect(() => {
    if (!ready || window.location.hash !== "#event-stage") return;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    if (next) setMove(next);
  }, [ready, next]);

  if (!ready) {
    return (
      <ConsolePage pageId="overview" eventId={eventId} description={"\u00a0"}>
        {state.kind === "failed" ? <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={reload} /> : <ConsoleStatePanel kind="loading" shape="overview" message="행사 홈을 불러오고 있습니다." />}
      </ConsolePage>
    );
  }
  const { event, workspace, boot, model } = ready;
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const frame = { pageId: "overview" as const, eventId, eventName: model.eventName || undefined, description: homeLine(event, workspace) };
  // 스태프 계정은 배정된 출입구만 다룬다: 행사 전체의 숫자 대신 일하는 자리로 보낸다.
  if (model.role === "STAFF") {
    return (
      <ConsolePage {...frame}>
        <ConsoleEmptyState kind="empty" title="입장·퇴장에서 참가자를 맞이하세요" description="행사 전체 숫자는 행사 운영자에게만 보입니다." action={<ProductLink variant="primary" href={`${base}/operations`}>입장·퇴장 열기</ProductLink>} />
      </ConsolePage>
    );
  }

  const readable = readableOf(workspace);
  const people = readable.people ? peopleOf(workspace) : null;
  const items = parseSchedule(workspace);
  const day = dayOf(items, at);
  const tasks = homeTasks({ event, workspace, boot, items, people, at, canMove });
  const over = reached(stage, "ENDED");
  const step = stage === "ARCHIVED" ? STEPS.length - 1 : STEPS.findIndex((item) => item.stage === stage);
  const air = notices.rows.filter((row) => row.live);
  const entered = people && readable.checks ? people.entered : null;
  const rate = people && entered !== null && people.approved ? Math.round((entered / people.approved) * 100) : 0;
  const entryWords = entered === null || !people ? "출입 기록을 읽지 못했습니다. 새로고침해도 그대로면 조직 관리자에게 알려 주세요."
    : people.approved ? `참가 확정 ${people.approved}명 중 ${entered}명 입장` : "아직 참가 확정된 사람이 없습니다";
  const approved = `${base}/participants?status=APPROVED`;
  const tiles = [
    { name: "신청", count: people?.registered, href: `${base}/participants` }, { name: "참가 확정", count: people?.approved, href: approved },
    { name: "승인 대기", count: people?.pending, href: `${base}/participants?status=PENDING`, hot: !over && Boolean(people?.pending) }, { name: "미입장", count: people?.notEntered, href: `${approved}&attendance=NOT_ENTERED` },
  ];
  const openStage = (to: NextStage) => { setDone(""); setMove(to); };
  return (
    <ConsolePage {...frame}>
      <div aria-live="polite" aria-atomic="true">{done ? <ConsoleNotice tone="success" role="status" action={{ label: "닫기", onClick: () => setDone("") }}>{done}</ConsoleNotice> : notices.line}</div>
      {stale ? <ConsoleNotice tone="warning" role="status" action={{ label: "다시 불러오기", onClick: reload }}>최신 내용을 불러오지 못했습니다. 아래는 마지막으로 읽은 내용입니다.</ConsoleNotice> : null}
      {stage === "ARCHIVED" ? <ConsoleNotice tone="info">보관한 행사라 볼 수만 있습니다.</ConsoleNotice> : null}
      <div className={styles.home} data-event-home="">
        {notices.canWrite && stage !== "ARCHIVED" ? (
          <ProductButton type="button" variant="secondary" className={styles.write} icon={<MegaphoneIcon />} aria-haspopup="dialog" data-notice-write="" onClick={() => { setDone(""); notices.open({ at: "write" }); }}>새 공지 올리기</ProductButton>
        ) : null}
        {air.length ? (
          <ul className={styles.air} aria-label="화면에 나오는 공지">
            {air.map(({ notice, shown, where }) => {
              const cut = cutTvs(shown);
              return (
                <li key={notice.id} data-notice-air={notice.id}>
                  <MegaphoneIcon />
                  <div>
                    <b>{notice.title || "제목 없는 공지"}</b>
                    {where.hot ? <small>{where.note}</small> : null}
                    {cut.length ? <small data-off="">{placeWords(cut.map((tv) => tv.name))} 연결 끊김</small> : null}
                  </div>
                  {notices.canWrite && notices.canScreen ? <ProductButton type="button" variant="secondary" aria-haspopup="dialog" onClick={() => { setDone(""); notices.open({ at: "lower", id: notice.id }); }}>내리기<span className="sr-only"> {notice.title}</span></ProductButton> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        <ol id="event-stage" className={styles.steps} aria-label="진행 단계">
          {STEPS.map((item, index) => {
            const words = <><i aria-hidden="true">{index + 1}</i>{item.name}</>;
            return (
              <li key={item.stage} data-look={index < step ? "done" : index === step ? "now" : undefined} aria-current={index === step ? "step" : undefined}>
                {next === item.stage ? <button type="button" className={styles.step} aria-haspopup="dialog" data-stage-next={item.stage} onClick={() => openStage(next)}>{words}<span className="sr-only"> 단계로 넘어가기</span><ChevronRightIcon /></button>
                  : <span className={styles.step}>{words}</span>}
              </li>
            );
          })}
        </ol>
        <div className={styles.top}>
          <section className={styles.entry} aria-labelledby="home-entry">
            <h2 id="home-entry">누적 입장</h2>
            <p className={styles.count}>{entered === null ? <b data-unknown="">확인 불가</b> : <><b>{entered}</b>명</>}</p>
            <div className={styles.bar} role="progressbar" aria-label="참가 확정 대비 입장" aria-valuemin={0} aria-valuemax={100} aria-valuenow={rate} aria-valuetext={entryWords}><span style={{ inlineSize: `${rate}%` }} /></div>
            <div className={styles.foot}>
              <p>{entryWords}</p>
              {over ? <ProductLink variant="primary" href={`${base}/reports`}>결과 보고서 보기</ProductLink> : stage === "DRAFT" ? null : <ProductLink variant="primary" href={`${base}/operations`}>입장·퇴장 열기</ProductLink>}
            </div>
          </section>
          <ul className={styles.tiles} aria-label="참가자">
            {tiles.map((tile) => (
              <li key={tile.name}>
                <ProductLink className={styles.tile} data-hot={tile.hot || undefined} href={tile.href}>
                  <span>{tile.name}</span>
                  <span className={styles.number}>{tile.count === undefined ? <b data-unknown="">확인 불가</b> : <><b>{tile.count}</b>명</>}</span>
                </ProductLink>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.columns}>
          {stage === "ARCHIVED" ? null : (
            <section aria-labelledby="home-tasks">
              <h2 id="home-tasks" className={styles.heading}>지금 할 일</h2>
              {tasks.length ? (
                <ul className={styles.rows}>
                  {tasks.map((task) => {
                    const words = (
                      <>
                        <span className={styles.icon} aria-hidden="true">{ICONS[task.key]}</span>
                        <span className={styles.words}><b>{task.title}</b><small>{task.note}</small></span>
                        {task.count ? <span className={styles.much}>{task.count}</span> : null}
                        <ChevronRightIcon />
                      </>
                    );
                    const { to } = task;
                    return <li key={task.key} data-task={task.key}>{isStage(to) ? <button type="button" className={styles.row} aria-haspopup="dialog" onClick={() => openStage(to)}>{words}</button> : <ProductLink className={styles.row} href={`${base}${to}`}>{words}</ProductLink>}</li>;
                  })}
                </ul>
              ) : <p className={styles.none}>지금 할 일이 없습니다.</p>}
              {!readable.people || !readable.events ? <p className={styles.none}>읽지 못한 자료가 있어 할 일이 더 있을 수 있습니다.</p> : null}
            </section>
          )}
          <section aria-labelledby="home-day">
            <h2 id="home-day" className={styles.heading}>{day?.title ?? "행사 일정"}</h2>
            {day ? (
              <ul className={styles.rows}>
                {day.rows.map((row) => (
                  <li key={row.id} className={styles.row} data-state={row.state} aria-current={row.state === "now" ? "time" : undefined}>
                    <time>{row.time}</time>
                    <span className={styles.words}><b>{row.title}</b>{row.place ? <small>{row.place}</small> : null}</span>
                    <span className={styles.state}>{DAY_STATE[row.state]}</span>
                  </li>
                ))}
              </ul>
            ) : <p className={styles.none}>등록된 일정이 없습니다.</p>}
            {day && day.total > day.rows.length ? <ProductLink variant="ghost" href={`${base}/settings?open=schedule`}>일정 {day.total}개 모두 보기</ProductLink>
              : !day && !over && can("program.save") ? <ProductLink variant="secondary" href={`${base}/settings?open=schedule`}>일정 추가</ProductLink> : null}
          </section>
        </div>
      </div>
      {notices.dialog}
      {move ? <StageSteps eventId={eventId} to={move} seed={stageFactsOf(event, workspace)} can={can} onClose={() => setMove(null)} onChanged={reload} onDone={setDone} /> : null}
    </ConsolePage>
  );
}
