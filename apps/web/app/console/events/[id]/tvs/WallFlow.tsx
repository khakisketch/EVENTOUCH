"use client";

// 「라이브 화면」에서 누른 다음의 창들(owner 2026-12-31: 이 창에서도 TV를 더하고 지우고, 만들어 둔 것을 띄운다).
// 「이벤트 진행」·「공지사항」·「입장·퇴장」과 같은 조각을 쓴다. 다른 점은 하나, 화면을 먼저 골랐으므로 어느 화면인지 다시 묻지 않는다.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { EnterIcon, ImageIcon, MegaphoneIcon } from "../../../console-ui/ConsoleIcons";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice, StepNote } from "../../../console-ui/StepParts";
import EventFlow, { type Flow, type Here } from "../live-board/EventFlow";
import { KIND_LOOK } from "../live-board/kinds";
import { boardCards, confirmedPeople, mainShows, screensShowing, type Step, type Target } from "../live-board/live-board-model";
import { useBoardData, type BoardData } from "../live-board/use-board-data";
import { firstWords, noticeIdsOf, parseNotices, phoneStateOf, showSteps } from "../notices/notice-model";
import EntryScreenFlow, { firstEntryStep, type EntryScreenAt } from "../operations/EntryScreenFlow";
import { ENTRY_TITLE, entryPlaces } from "../operations/entry-screen-model";
import { postFactsOf } from "../posts/post-model";
import ConnectTv from "../to-screen/ConnectTv";
import PutStep from "../to-screen/PutStep";
import TvEdit from "../to-screen/TvEdit";
import { mainInUse, quotedObject } from "../to-screen/to-screen-model";
import { useStepRunner, type Tvs } from "../to-screen/use-tvs";
import { hasOf, lowerHere, putWords, wallCards, type WallPress, type WallTv } from "./tv-wall-model";
import styles from "./wall-flow.module.css";

export type WallAct = { at: "add" } | { at: WallPress; /** WallTv.key */ key: string; /** 누를 때 띄워져 있던 것(WallTv.air). */ air?: string; /** 방금 연결한 TV. */ fresh?: boolean; from?: "edit" };

const POLL_MS = 5000;
const PHOTOS = "참가자 사진";

export default function WallFlow({ eventId, act, setAct, wall, tvs, onFresh }: {
  eventId: string; act: WallAct; setAct: (act: WallAct | null) => void; /** 창에 보이는 화면들. */ wall: WallTv[]; tvs: Tvs; /** 이 창에서 방금 연결한 TV. */ onFresh: (id: string) => void;
}) {
  const close = useCallback(() => setAct(null), [setAct]);
  const key = act.at === "add" ? "" : act.key;
  const tv = wall.find((item) => item.key === key);
  const screen = tvs.list.find((item) => item.id === key);
  // 그사이 지워진 TV를 붙들고 있지 않는다. 방금 연결한 것은 목록에 나타날 때까지 기다린다.
  const gone = act.at !== "add" && !tv && !act.fresh;
  useEffect(() => { if (gone) close(); }, [gone, close]);
  if (act.at === "add") return <ConnectTv eventId={eventId} tvs={tvs} onClose={close} onDone={(id) => { onFresh(id); setAct({ at: "put", key: id, fresh: true }); }} />;
  if (!tv) return gone ? null : <Wait question="무엇을 띄울까요?" onClose={close} />;
  if (act.at === "swap" || act.at === "edit" || act.at === "remove") {
    if (!screen) return null;
    if (act.at === "swap") {
      return <ConnectTv eventId={eventId} tvs={tvs} replace={screen} onBack={act.from ? () => setAct({ at: "edit", key }) : undefined} onClose={close} onDone={(id) => { onFresh(id); close(); }} />;
    }
    return <TvEdit eventId={eventId} tv={screen} start={act.at === "remove" ? "remove" : "tv"} tvs={tvs} onSwap={() => setAct({ at: "swap", key, from: "edit" })} onRemoved={close} onClose={close} />;
  }
  const air = act.air ?? "";
  // 이벤트가 아닌 것은 TV 목록만으로 내릴 수 있다: 행사 전체를 읽지 않는다.
  if (act.at === "lower" && hasOf(air) === "other") return <LowerHere eventId={eventId} tv={tv} air={air} tvs={tvs} onClose={close} />;
  return <WithEvent eventId={eventId} act={act.at} air={air} fresh={act.fresh === true} tv={tv} tvs={tvs} onClose={close} />;
}

function Wait({ question, sub, onClose, failed }: { question: string; sub?: string; onClose: () => void; failed?: { message: string; again: () => void } }) {
  return (
    <StepDialog stepKey="wall-wait" question={question} sub={sub} error={failed?.message} onClose={onClose} primary={failed ? { label: "다시 불러오기", onPress: failed.again } : undefined}>
      {failed ? null : <StepNote>불러오고 있습니다.</StepNote>}
    </StepDialog>
  );
}

/** 공지사항·참가자 사진·입장·퇴장 고객 내리기. air = 내리려는 것. */
function LowerHere({ eventId, tv, air, tvs, onClose }: { eventId: string; tv: WallTv; air: string; tvs: Tvs; onClose: () => void }) {
  const run = useStepRunner(eventId, tvs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // 이미 내려갔으면(답을 놓쳤거나 다른 사람이 먼저 내렸거나) 그 아래 있던 것까지 내리려고 묻지 않는다.
  const lowered = (!tv.has || tv.air !== air) && !busy;
  useEffect(() => { if (lowered) onClose(); }, [lowered, onClose]);
  if (lowered) return null;
  const { steps, sub } = lowerHere(tv, tvs.list.find((item) => item.id === tv.id));
  const lower = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await run(steps);
      if (result.ok) onClose(); else setError(result.message);
      void tvs.reload();
    } finally { setBusy(false); }
  };
  return (
    <StepDialog stepKey="wall-lower" small question={`${quotedObject(tv.showing)} ${tv.name}에서 내릴까요?`} sub={sub} busy={busy} error={error} onClose={onClose}
      secondary={{ label: "그대로 두기", onPress: onClose }} primary={{ label: "내리기", onPress: () => void lower() }} />
  );
}

type Asked = "put" | "run" | "lower";
/** 만든 이벤트와 공지를 읽는다. 창이 열려 있는 동안만 읽고, 진행하는 동안에는 「이벤트 진행」과 같은 간격으로 다시 읽는다. */
function WithEvent(props: { eventId: string; act: Asked; air: string; fresh: boolean; tv: WallTv; tvs: Tvs; onClose: () => void }) {
  const { state, reload } = useBoardData(props.eventId, "행사를 불러오지 못했습니다.", POLL_MS);
  if (state.kind === "ready") return <Showing {...props} data={state} reload={reload} />;
  const question = props.act === "put" ? "무엇을 띄울까요?" : `「${props.tv.showing}」`;
  return <Wait question={question} sub={props.tv.name} onClose={props.onClose} failed={state.kind === "failed" ? { message: state.message, again: reload } : undefined} />;
}

type Stage = { at: "list" | "photo" | "lower" } | { at: "event"; flow: Flow } | { at: "notice"; id: string } | { at: "entry"; flow: EntryScreenAt };

function Showing({ eventId, act, air, fresh, tv, tvs, data, reload, onClose }: {
  eventId: string; act: Asked; air: string; fresh: boolean; tv: WallTv; tvs: Tvs; data: Extract<BoardData, { kind: "ready" }>; reload: () => void; onClose: () => void;
}) {
  const { model, source, workspace, event } = data;
  const cards = useMemo(() => boardCards(source, tvs.screens), [source, tvs.screens]);
  const notices = useMemo(() => parseNotices(workspace), [workspace]);
  const run = useStepRunner(eventId, tvs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const screen = tvs.list.find((item) => item.id === tv.id);
  const place: Target = tv.id ? { kind: "screen", id: tv.id } : { kind: "main" };
  const here: Here = { place, name: tv.name, sub: putWords(tv), follow: tv.follow };
  const isHere = (card: (typeof cards)[number]) => (tv.id && !tv.follow ? screensShowing(card, tvs.screens, source).includes(tv.id) : mainShows(card, source));
  const [stage, setStage] = useState<Stage>(() => {
    const card = act === "put" ? undefined : cards.find(isHere);
    if (card) return { at: "event", flow: act === "run" ? { at: "run", key: card.key } : { at: "lower", key: card.key, here: true } };
    return { at: act === "lower" ? "lower" : "list" };
  });
  const go = (next: Stage) => { setError(""); setStage(next); };
  const back = () => go({ at: "list" });
  const may = (command: string) => canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, command);

  if (stage.at === "event") {
    return (
      <EventFlow eventId={eventId} flow={stage.flow} setFlow={(flow) => { if (flow) setStage({ at: "event", flow }); else onClose(); }} model={model} source={source} workspace={workspace} cards={cards} tvs={tvs}
        mainOn={mainInUse(tvs.view)} people={confirmedPeople(workspace)} ended={false} canRun={may("module.status")} canSpin={may("draw.spin.start")} canManage={may("module.save")} reload={reload} onNotice={() => {}}
        onRewards={() => { window.open(`/console/events/${encodeURIComponent(eventId)}/rewards`, "_blank", "noopener"); }} here={here} onBack={back} />
    );
  }
  if (stage.at === "lower") return <LowerHere eventId={eventId} tv={tv} air={air} tvs={tvs} onClose={onClose} />;

  /** 이벤트가 아닌 것은 띄우면 끝이다: 창을 닫으면 그 TV에 바로 보인다. */
  const put = async (steps: Step[]) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await run(steps, [place]);
      if (result.ok) onClose(); else { setError(result.message); reload(); }
      void tvs.reload();
    } finally { setBusy(false); }
  };
  const shown = tv.id && !tv.follow ? (screen?.content.kind === "program" ? screen.content.display : {}) : source.display;
  const notice = stage.at === "notice" ? notices.find((item) => item.id === stage.id) : undefined;
  if (notice) {
    const adds = !tv.follow && noticeIdsOf(shown).length > 0;
    const phones = notice.published ? "" : { open: "참가자 휴대폰의 공지사항에도 올라갑니다.", early: "행사를 공개하면 참가자 휴대폰의 공지사항에도 나옵니다.", off: "", closed: "" }[phoneStateOf(event, workspace)];
    return <PutStep title={notice.title} place={tv.name} sub={[putWords(tv, adds), phones].filter(Boolean).join(" ")} there={noticeIdsOf(shown).includes(notice.id)} onThere={onClose} busy={busy} error={error} onPut={() => void put(showSteps(notice, [place], source.display, tvs.list))} onBack={back} onClose={onClose} />;
  }
  if (stage.at === "photo") return <PutStep title={PHOTOS} place={tv.name} sub={putWords(tv)} there={shown.type === "photo"} onThere={onClose} busy={busy} error={error} onPut={() => void put([{ show: { type: "photo" } }])} onBack={back} onClose={onClose} />;
  const desks = entryPlaces(workspace.desks);
  if (stage.at === "entry" && screen) {
    return <EntryScreenFlow eventId={eventId} slug={model.eventSlug} desks={desks} canNames={may("screen.publicFields")} tvs={tvs} flow={stage.flow} only={{ tv: screen, sub: putWords(tv) }} onBack={back} setFlow={(flow) => { if (flow) setStage({ at: "entry", flow }); else onClose(); }} />;
  }

  // 입장·퇴장 고객과 참가자 사진은 행사를 공개한 뒤에만 나올 것이 있다(그 화면들과 같은 조건).
  const facts = postFactsOf(event, workspace);
  const open = facts.stage === "READY" || facts.stage === "LIVE";
  /** 이미 이 TV에 나오는 것은 다시 고를 수 없다. */
  const row = (here: boolean) => (here ? { flat: true, tag: "나오는 중", disabled: true } : { flat: true, go: true });
  const groups = ([
    ["이벤트", wallCards(cards).map((card) => (
      <StepChoice key={card.key} title={card.title} note={card.detail} icon={KIND_LOOK[card.kind].icon} tone={KIND_LOOK[card.kind].tone} data-choice={card.key} {...row(isHere(card))}
        onPress={() => go({ at: "event", flow: { at: "put", key: card.key } })} />
    ))],
    ["공지사항", notices.filter((item) => item.published || may("notice.publish")).map((item) => (
      <StepChoice key={item.id} title={item.title} note={firstWords(item.body, 40)} icon={<MegaphoneIcon />} tone="info" data-choice={`notice:${item.id}`} {...row(noticeIdsOf(shown).includes(item.id))} onPress={() => go({ at: "notice", id: item.id })} />
    ))],
    ["그 밖에", [
      open && screen ? <StepChoice key="entry" title={ENTRY_TITLE} note="방금 들어오고 나간 사람이 나옵니다" icon={<EnterIcon />} tone="plain" data-choice="entry" {...row(screen.content.kind === "checkins" && desks.length < 2)} onPress={() => go({ at: "entry", flow: firstEntryStep(may("screen.publicFields"), desks.length) })} /> : null,
      open && facts.posts.photo.some((post) => post.state === "open") ? <StepChoice key="photo" title={PHOTOS} note="공개한 사진이 차례로 나옵니다" icon={<ImageIcon />} tone="plain" data-choice="photo" {...row(shown.type === "photo")} onPress={() => go({ at: "photo" })} /> : null,
    ].filter(Boolean)],
  ] as Array<[string, ReactNode[]]>).filter(([, rows]) => rows.length > 0);
  return (
    <StepDialog stepKey="wall-list" question="무엇을 띄울까요?" sub={fresh ? `${quotedObject(tv.name)} 연결했습니다.` : tv.name} onClose={onClose}
      primary={groups.length ? undefined : { label: "확인", onPress: onClose }} link={fresh && groups.length ? { label: "나중에 띄우기", onPress: onClose } : undefined}>
      {groups.length ? null : <StepNote>아직 띄울 것이 없습니다. 「이벤트 진행」에서 먼저 만들어 주세요.</StepNote>}
      {groups.map(([title, rows]) => <section key={title} className={styles.group} aria-label={title}>{groups.length > 1 ? <h3>{title}</h3> : null}{rows}</section>)}
    </StepDialog>
  );
}
