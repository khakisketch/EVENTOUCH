"use client";

// 이벤트 하나의 흐름: 만들기 → 어느 화면에 띄울까요? → 진행 → 내리기. 고치기·꾸미기·결과·지우기도 같은 창에서 끝난다.
// 다른 메뉴로 옮겨 다니지 않게 하려는 것이 이 파일의 목적이다(owner 2026-12-28: 만들고 띄우는 흐름이 한 줄로 이어져야 한다).

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { parseScenes } from "../../../../../lib/screen-scenes";
import StepDialog from "../../../console-ui/StepDialog";
import SceneDeck from "../scenes/SceneDeck";
import type { LiveModel } from "../live/live-model";
import LowerStep from "../to-screen/LowerStep";
import WhereStep from "../to-screen/WhereStep";
import { PHONES_PLACE, backSentence, displayTitle, mainPlace, quotedObject, tvPlace } from "../to-screen/to-screen-model";
import { useSettling } from "../to-screen/use-settling";
import { useStepRunner, type Tvs } from "../to-screen/use-tvs";
import EditSteps from "./EditSteps";
import LookStep from "./LookStep";
import MakeSteps from "./MakeSteps";
import ResultStep from "./ResultStep";
import RunStep from "./RunStep";
import { launchSteps, lookOf, lowerSteps, quizKeyOf, removeSpec, shownTargets, type BoardCard, type BoardSource, type Target } from "./live-board-model";
import { PHONE_NOTE } from "./kinds";
import { useRunCommand } from "./use-run-command";

export type Flow =
  | { at: "make" }
  | { at: "where"; key: string; /** 방금 만든 것 */ fresh?: { title: string; progress?: number }; from?: "run"; /** 끊긴 TV를 바꾸러 왔을 때 */ tvId?: string }
  | { at: "run" | "result" | "edit" | "look" | "delete"; key: string }
  | { at: "lower"; key: string; from?: "run" | "result" }
  | { at: "scene"; startId: string | null };

export default function EventFlow({ eventId, flow, setFlow, model, source, workspace, cards, tvs, mainOn, people, ended, canRun, canSpin, canManage, reload, onNotice }: {
  eventId: string; flow: Flow; setFlow: (flow: Flow | null) => void;
  model: LiveModel; source: BoardSource; workspace: Record<string, unknown>; cards: BoardCard[]; tvs: Tvs; mainOn: boolean; people: number;
  ended: boolean; canRun: boolean; canSpin: boolean; canManage: boolean; reload: () => void; onNotice: (text: string) => void;
}) {
  const router = useRouter();
  const send = useRunCommand(eventId);
  const run = useStepRunner(eventId, tvs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { settling, changed } = useSettling(source, reload, tvs);
  const go = useCallback((next: Flow | null) => { setError(""); setFlow(next); }, [setFlow]);
  const close = useCallback(() => go(null), [go]);

  const key = "key" in flow ? flow.key : "";
  const card = cards.find((item) => item.key === key) ?? null;
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const rewards = () => router.push(`${base}/rewards`);
  // 그사이 지워진 이벤트를 붙들고 있지 않는다. 방금 만든 것은 목록에 나타날 때까지 기다린다.
  const gone = key !== "" && !card && !(flow.at === "where" && flow.fresh);
  useEffect(() => { if (gone) setFlow(null); }, [gone, setFlow]);
  if (gone) return null;

  if (flow.at === "make") {
    return (
      <MakeSteps source={source} workspace={workspace} people={people} send={send} onClose={close} onScene={() => go({ at: "scene", startId: null })}
        onMade={({ key: made, title, progress }) => { changed(); go({ at: "where", key: made, fresh: { title, progress } }); }} />
    );
  }
  if (flow.at === "scene") {
    const files = `/api/events/${encodeURIComponent(eventId)}/files`;
    return (
      <SceneDeck eventId={eventId} scenes={parseScenes(source.sceneRaw)} startId={flow.startId} onAirId={source.display.type === "scene" ? source.display.sceneId : ""} canShow={false} send={send} onChanged={changed} onNotice={onNotice}
        context={{ logoUrl: source.logoFileId ? `${files}/${encodeURIComponent(source.logoFileId)}` : "", venueName: source.venueName, pageUrl: `${window.location.origin}/event/${encodeURIComponent(model.eventSlug)}` }}
        onShow={canRun ? (id, title) => go({ at: "where", key: `scene:${id}`, fresh: { title } }) : undefined} onClose={close} />
    );
  }
  if (flow.at === "where") {
    const title = card?.title ?? flow.fresh?.title ?? "";
    const kind = card?.kind ?? "scene";
    const already = card ? shownTargets(card, source, tvs.screens) : [];
    const other = source.quizLive?.active && card?.kind === "quiz" && quizKeyOf(source.quizLive) !== card.key ? "다른 퀴즈를 진행하고 있습니다. 그 퀴즈를 내린 뒤에 띄워 주세요." : "";
    const launch = async (targets: Target[]) => {
      if (!card || busy) return;
      setBusy(true);
      setError("");
      try {
        const result = await run(launchSteps(card, source, targets, tvs.screens), targets);
        changed();
        if (!result.ok) { setError(result.message); return; }
        go({ at: "run", key: card.key });
      } finally { setBusy(false); }
    };
    return (
      <WhereStep eventId={eventId} title={title} fresh={Boolean(flow.fresh)} progress={flow.fresh?.progress} phoneNote={card?.phones ? PHONE_NOTE[kind] : undefined} tv={card ? card.tv : true} ended={ended} mainOn={mainOn} mainNow={displayTitle(source.display, workspace)}
        tvs={tvs} workspace={workspace} already={already} busy={busy || settling || !card} error={error || other} canEditTvs={canManage} startAt={flow.tvId} onLaunch={(targets) => void launch(targets)}
        onLater={flow.fresh ? close : undefined} onBack={flow.from === "run" ? () => go({ at: "run", key }) : undefined} onClose={close} />
    );
  }
  if (!card) return null;
  if (flow.at === "run") {
    return (
      <RunStep key={card.key} eventId={eventId} slug={model.eventSlug} card={card} source={source} stageDraw={model.stageDraw} tvs={tvs} canSpin={canSpin} settling={settling} run={run} onChanged={changed}
        onFollow={(next) => go({ at: "run", key: next })} onLower={() => go({ at: "lower", key: card.key, from: "run" })} onWhere={(tvId) => go({ at: "where", key: card.key, from: "run", tvId })} onRewards={rewards} onClose={close} />
    );
  }
  if (flow.at === "lower") {
    const shown = shownTargets(card, source, tvs.screens);
    const own = tvs.list.filter((tv) => shown.some((item) => item.kind === "screen" && item.id === tv.id));
    const main = shown.some((item) => item.kind === "main");
    const phones = shown.some((item) => item.kind === "phones");
    const quiz = card.kind === "quiz" && quizKeyOf(source.quizLive) === card.key;
    const back = flow.from ? { at: flow.from, key: card.key } : null;
    // 진행 중인 퀴즈는 다음 문제에서 행사 대형 화면을 다시 켠다: 대형 화면만 따로 내릴 수는 없다.
    const places = [...(main && !quiz ? [mainPlace()] : []), ...own.map((tv) => tvPlace(tv)), ...(phones ? [PHONES_PLACE] : [])];
    return (
      <LowerStep stepKey="lower" title={card.title} places={places} busy={busy || settling} error={error} onClose={close} keep={{ label: "계속 두기", onPress: () => go(back) }}
        sub={[backSentence(own, main, phones), quiz ? "퀴즈도 멈춥니다. 다시 띄우면 남은 문제부터 이어집니다." : ""].filter(Boolean).join(" ") || "지금 나오는 화면에서 내립니다."}
        note={quiz ? "모두 내리면 퀴즈도 멈춥니다. 다시 띄우면 남은 문제부터 이어집니다." : undefined}
        onLower={(only) => void (async () => {
          setBusy(true);
          setError("");
          try {
            const result = await run(lowerSteps(card, source, tvs.screens, only));
            changed();
            // 한 곳에서만 내렸으면 아직 나오는 중이다: 진행하던 창으로 돌아간다.
            if (result.ok) go(only ? back : null); else setError(result.message);
          } finally { setBusy(false); }
        })()} />
    );
  }
  if (flow.at === "result") {
    return <ResultStep card={card} source={source} eventName={model.eventName} canRun={canRun} settling={settling} act={async (steps) => { const result = await run(steps); changed(); return result; }} onWhere={() => go({ at: "where", key: card.key })} onLower={() => go({ at: "lower", key: card.key, from: "result" })} onRewards={rewards} onClose={close} />;
  }
  if (flow.at === "edit") {
    return <EditSteps key={card.key} card={card} source={source} workspace={workspace} people={people} settling={settling} send={send} onSaved={changed} onClose={close} />;
  }
  if (flow.at === "look") {
    const target = lookOf(card, source);
    if (!target) return null;
    const saved = () => { changed(); onNotice(`${quotedObject(card.title)} 꾸몄습니다.${card.state === "onAir" ? " 지금 나오는 화면도 곧 바뀝니다." : ""}`); go(null); };
    return <LookStep key={card.key} eventId={eventId} eventName={model.eventName} eventDate={model.eventDate} eventSlug={model.eventSlug} card={card} target={target} source={source} workspace={workspace} settling={settling} send={send} onStale={changed} onSaved={saved} onClose={close} />;
  }
  const spec = removeSpec(card, source);
  if (!spec) return null;
  // 화면에 나오는 것을 지우면 먼저 내린다.
  const lower = card.state === "onAir" ? lowerSteps(card, source, tvs.screens) : [];
  const steps = [...lower, ...spec.steps.filter((step) => !(lower.length && "command" in step && step.command === "quiz.live.end"))];
  return (
    <StepDialog stepKey="delete" small question={`${quotedObject(card.title)} 지울까요?`} sub={["지우면 되돌릴 수 없습니다.", spec.loses, card.state === "onAir" ? "지금 나오는 화면에서도 내려갑니다." : ""].filter(Boolean).join(" ")} busy={busy || settling} error={error} onClose={close}
      secondary={{ label: "그대로 두기", onPress: close }}
      primary={{ label: "지우기", danger: true, onPress: () => void (async () => {
        setBusy(true);
        setError("");
        try {
          const result = await run(steps);
          changed();
          if (!result.ok) { setError(result.message); return; }
          onNotice(`${quotedObject(card.title)} 지웠습니다.`);
          go(null);
        } finally { setBusy(false); }
      })() }} />
  );
}

/** 카드에서 처음 열 자리. */
export function flowFor(card: BoardCard): Flow {
  if (card.state === "done") return { at: "result", key: card.key };
  return card.state === "ready" ? { at: "where", key: card.key } : { at: "run", key: card.key };
}
