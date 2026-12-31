"use client";

// 입장·퇴장 화면의 「화면에 띄우기」: TV에 이름을 어떻게 보일까요? → 참가자에게 알렸나요? → (입장을 받는 곳이 여럿이면) 어느 출입구 →
// 어느 화면에 띄울까요? → 나오고 있습니다 → 내리기. 한 번 띄워 두면 행사 내내 나온다(owner 2026-12-28).

import { useCallback, useState } from "react";
import StepDialog from "../../../console-ui/StepDialog";
import { CheckIcon } from "../../../console-ui/ConsoleIcons";
import { StepChoice, StepLine } from "../../../console-ui/StepParts";
import { useBoardData } from "../live-board/use-board-data";
import type { Step } from "../live-board/live-board-model";
import type { ConsoleScreen } from "../programs/screens-model";
import LowerStep from "../to-screen/LowerStep";
import PutStep from "../to-screen/PutStep";
import TvPreview, { screenSrc } from "../to-screen/TvPreview";
import WhereStep from "../to-screen/WhereStep";
import { placeWords, tvState } from "../to-screen/to-screen-model";
import { useSettling } from "../to-screen/use-settling";
import { useStepRunner, type Tvs } from "../to-screen/use-tvs";
import airStyles from "../to-screen/to-screen.module.css";
import { ALL_DESKS, ENTRY_TITLE, NAME_CHOICES, choiceOf, entryAir, launchSteps, lowerPlaces, lowerSentence, lowerSteps, mustTell, nameSteps, nameWords, type NameChoice } from "./entry-screen-model";
import styles from "./entry-screen.module.css";

/** only = 이미 나오는 TV의 이름만 바꾼다. choice null = 이름 설정은 건드리지 않는다. */
export type EntryScreenAt =
  | { at: "name"; only?: boolean }
  | { at: "told"; choice: NameChoice; only?: boolean }
  | { at: "desk"; choice: NameChoice | null }
  | { at: "where"; choice: NameChoice | null; deskId: string; more?: boolean }
  | { at: "on"; menu?: boolean }
  | { at: "lower"; menu?: boolean };

/** 처음 묻는 것: 이름을 정할 수 있는 계정이면 이름부터, 아니면 출입구나 화면부터. */
export function firstEntryStep(canNames: boolean, places: number): EntryScreenAt {
  return canNames ? { at: "name" } : places > 1 ? { at: "desk", choice: null } : { at: "where", choice: null, deskId: ALL_DESKS };
}

export default function EntryScreenFlow({ eventId, slug, desks, canNames, tvs, flow, setFlow, only: pickedTv, onBack }: {
  eventId: string; slug: string; /** 입장을 받는 곳. 둘 이상이면 어느 곳을 보일지 묻는다. */ desks: Array<{ id: string; name: string }>;
  /** 이름 보이는 방식은 행사 설정 권한이 있어야 바꾼다. */ canNames: boolean;
  tvs: Tvs; flow: EntryScreenAt; setFlow: (flow: EntryScreenAt | null) => void;
  /** 「라이브 화면」에서 먼저 고른 TV: 어느 화면인지 다시 묻지 않고, 띄우면 창을 닫는다. sub = 무엇이 바뀌는지. */ only?: { tv: ConsoleScreen; sub?: string }; /** 첫 질문의 앞 자리. */ onBack?: () => void;
}) {
  const board = useBoardData(eventId, "행사 정보를 불러오지 못했습니다.", 0);
  const run = useStepRunner(eventId, tvs);
  const { settling, changed } = useSettling(board.state, board.reload, tvs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = useCallback((next: EntryScreenAt | null) => { setError(""); setFlow(next); }, [setFlow]);
  const close = useCallback(() => go(null), [go]);
  const policy = tvs.view?.screenPublic ?? null;
  const air = entryAir(tvs.list);
  const workspace = board.state.kind === "ready" ? board.state.workspace : null;

  const act = async (steps: Step[], next: EntryScreenAt | null) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = steps.length ? await run(steps) : null;
      changed();
      if (result && !result.ok) { setError(result.message); return; }
      go(next);
    } finally { setBusy(false); }
  };

  const afterName = (choice: NameChoice | null): EntryScreenAt => (desks.length > 1 ? { at: "desk", choice } : { at: "where", choice, deskId: ALL_DESKS });
  /** 이름을 정한 다음: 띄우는 중이면 다음 질문으로, 이름만 바꾸는 중이면 저장하고 돌아간다. */
  const named = (choice: NameChoice, only?: boolean) => {
    if (only) { if (policy) void act(nameSteps(choice, policy), { at: "on", menu: true }); return; }
    go(afterName(choice));
  };
  const unread = tvs.read === "error" && !tvs.view ? "TV 목록을 읽지 못했습니다. 잠시 뒤에 다시 열어 주세요." : "";

  if (flow.at === "name") {
    const { only } = flow;
    const current = policy && (policy.revision > 0 || only) ? choiceOf(policy) : null;
    return (
      <StepDialog stepKey="entry-name" question="TV에 이름을 어떻게 보일까요?" sub={only ? "바꾸면 TV에 바로 바뀝니다." : undefined} progress={only ? undefined : 0.33} busy={busy} error={error || unread}
        onBack={only ? () => go({ at: "on", menu: true }) : onBack} onClose={close}>
        {NAME_CHOICES.map((item) => (
          <StepChoice key={item.key} title={item.title} note={item.note} selected={current === item.key} disabled={!policy || busy} data-choice={item.key}
            onPress={() => { if (policy && mustTell(item.key, policy)) go({ at: "told", choice: item.key, only }); else named(item.key, only); }} />
        ))}
      </StepDialog>
    );
  }
  if (flow.at === "told") {
    const { choice, only } = flow;
    const sample = NAME_CHOICES.find((item) => item.key === choice) ?? NAME_CHOICES[0];
    return (
      <StepDialog stepKey="entry-told" question="이름이 나온다고 참가자에게 알렸나요?" sub="신청서나 입구 안내문에 적어 두면 됩니다." progress={only ? undefined : 0.66} busy={busy} error={error}
        onBack={() => go({ at: "name", only })} onClose={close}
        primary={{ label: "알렸습니다", onPress: () => named(choice, only) }}
        link={{ label: only ? "이름 없이 보이기" : "이름 없이 띄우기", onPress: () => named("none", only) }}>
        <TvPreview><p className={styles.sample}><i><CheckIcon /></i><b>{sample.headline}</b>{sample.company ? <span>{sample.company}</span> : null}</p></TvPreview>
      </StepDialog>
    );
  }
  if (flow.at === "desk") {
    const { choice } = flow;
    return (
      <StepDialog stepKey="entry-desk" question="어느 출입구의 손님을 보일까요?" progress={0.8} onBack={canNames ? () => go({ at: "name" }) : onBack} onClose={close}>
        <StepChoice title="모든 출입구" note="들어오는 사람과 나가는 사람이 모두 나옵니다" data-choice={ALL_DESKS} onPress={() => go({ at: "where", choice, deskId: ALL_DESKS })} />
        {desks.map((desk) => <StepChoice key={desk.id} title={desk.name} note="이곳에서 받은 사람만 나옵니다" data-choice={desk.id} onPress={() => go({ at: "where", choice, deskId: desk.id })} />)}
      </StepDialog>
    );
  }
  if (flow.at === "where") {
    const { choice, deskId, more } = flow;
    if (pickedTv) {
      const { content } = pickedTv.tv;
      return (
        <PutStep title={ENTRY_TITLE} place={pickedTv.tv.name} sub={pickedTv.sub} there={content.kind === "checkins" && content.deskId === deskId} onThere={close} busy={busy || settling} error={error} onClose={close} onBack={desks.length > 1 ? () => go({ at: "desk", choice }) : canNames ? () => go({ at: "name" }) : onBack}
          onPut={() => void act([...(policy ? nameSteps(choice, policy) : []), ...launchSteps([pickedTv.tv.id], deskId)], null)} />
      );
    }
    // 이미 나오는 TV는 다시 고를 것이 없다. 다른 출입구를 보이려고 온 것이면 그 TV도 고를 수 있어야 한다.
    const same = air.on.filter((tv) => tv.content.kind === "checkins" && tv.content.deskId === deskId);
    return (
      <WhereStep eventId={eventId} title={ENTRY_TITLE} progress={more ? undefined : 1} tvs={tvs} workspace={workspace} already={(more ? air.on : same).map((tv) => ({ kind: "screen", id: tv.id }))} busy={busy || settling} error={error}
        onBack={more ? () => go({ at: "on", menu: true }) : desks.length > 1 ? () => go({ at: "desk", choice }) : canNames ? () => go({ at: "name" }) : undefined} onLater={more ? undefined : close} onClose={close}
        onLaunch={(targets) => {
          const ids = targets.flatMap((target) => (target.kind === "screen" ? [target.id] : []));
          void act([...(policy ? nameSteps(choice, policy) : []), ...launchSteps(ids, deskId)], { at: "on" });
        }} />
    );
  }

  const shown = [...air.on, ...air.covered];
  if (flow.at === "on") {
    const lit = air.on.filter((tv) => tvState(tv) === "on");
    const cut = air.on.filter((tv) => tvState(tv) !== "on");
    const names = placeWords((lit.length ? lit : air.on).map((tv) => tv.name));
    const tv = lit[0] ?? air.on[0] ?? air.covered[0];
    const deskOf = tv?.content.kind === "checkins" ? tv.content.deskId : ALL_DESKS;
    return (
      <StepDialog stepKey="entry-on" question={air.on.length ? `${names}에 나오고 있습니다` : air.covered.length ? "이벤트가 끝나면 다시 나옵니다" : settling ? "띄우는 중입니다" : "지금은 TV에 나오지 않습니다"}
        onClose={close} primary={{ label: "확인", onPress: close }} link={shown.length ? { label: "내리기", onPress: () => go({ at: "lower", menu: flow.menu }) } : undefined}>
        {lit.length && cut.length ? <p className={airStyles.air} data-off="">{placeWords(cut.map((item) => item.name))} 연결 끊김 · TV를 켜면 나옵니다</p> : null}
        {tv ? <TvPreview src={screenSrc(eventId, slug, tv.id)} off={tvState(tv) !== "on"} small={flow.menu} /> : null}
        {flow.menu && shown.length ? <StepLine label="나오는 TV" value={placeWords(shown.map((item) => item.name))} onPress={() => go({ at: "where", choice: null, deskId: deskOf, more: true })} /> : null}
        {flow.menu && canNames ? <StepLine label="이름" value={policy ? nameWords(policy) : ""} onPress={() => go({ at: "name", only: true })} /> : null}
      </StepDialog>
    );
  }
  return (
    <LowerStep stepKey="entry-lower" title={ENTRY_TITLE} places={lowerPlaces(air)} sub={shown.length ? lowerSentence(air) : "이미 내려가 있습니다."} busy={busy || settling} error={error} onClose={close}
      keep={{ label: "그대로 두기", onPress: () => (flow.menu ? go({ at: "on", menu: true }) : close()) }}
      onLower={(only) => void act(lowerSteps(air, only), only ? { at: "on", menu: true } : null)} />
  );
}
