"use client";

// 예·아니요 하나를 묻고 바로 실행하는 작은 창. 출입구·부스·지도·완주 경품이 함께 쓴다.
// 보내기 직전에 행사를 새로 읽고, 그때 맞는 명령만 보낸다(use-event-steps).

import { useState } from "react";
import StepDialog from "../../console-ui/StepDialog";
import { StepChoice, StepNote } from "../../console-ui/StepParts";
import { releaseCall, type Call } from "./operations/gate-model";
import { useEventSteps } from "./use-event-steps";

type Loose = Record<string, unknown>;
export type AskShared<T> = {
  eventId: string; /** 행사에서 이 창이 볼 것을 읽는 함수(화면 밖에 둔 것). */ parse: (event: Loose, workspace: Loose) => T; /** 뒤의 화면이 이미 읽어 둔 값. */ seed: T;
  onClose: () => void; onChanged: () => void; /** 끝난 일 한 줄. */ onDone: (text: string) => void; /** readEvent의 것(템플릿 설정). */ review?: boolean;
};

export default function EventAsk<T>({ eventId, parse, seed, onClose, onChanged, onDone, question, sub, notes = [], yes, no = "취소", danger = false, calls, done, onBack, review }: AskShared<T> & {
  question: string; sub: string; notes?: string[]; yes: string; no?: string; danger?: boolean; /** use-event-steps run의 callsOf. */ calls: (latest: T, lost: string) => Call[] | string;
  /** 끝난 뒤에 할 말. 서버 응답에 따라 달라지면 함수로 준다. */ done: string | ((data: Loose) => string); onBack?: () => void;
}) {
  const { busy, error, run } = useEventSteps(eventId, parse, onChanged, seed, review);
  const go = async () => {
    const result = await run(calls);
    if (result) { onDone(typeof done === "string" ? done : done(result.data)); onClose(); }
  };
  return (
    <StepDialog stepKey="ask" small question={question} sub={sub} busy={busy} error={error} onClose={onClose} onBack={onBack}
      secondary={{ label: no, onPress: onClose }} primary={{ label: yes, danger, onPress: () => void go() }}>
      {notes.map((note) => <StepNote key={note}>{note}</StepNote>)}
    </StepDialog>
  );
}

/** 예전에 지정해 둔 담당자를 푼다. 새로 지정하지는 않는다(owner 2026-12-02 스태프 동결). */
export function ReleaseKeeper<T>({ place, keepers, still, ...shared }: AskShared<T> & {
  /** 어디의 담당인지: 출입구·부스 이름. */ place: string; keepers: ReadonlyArray<{ id: string; name: string }>; /** 아직 담당인지(다른 곳에서 먼저 풀었을 수 있다). */ still: (latest: T, assignmentId: string) => boolean;
}) {
  const [who, setWho] = useState(keepers.length === 1 ? keepers[0].id : "");
  const keeper = keepers.find((one) => one.id === who);
  if (!keeper) {
    return (
      <StepDialog stepKey="who" question="누구의 담당을 해제할까요?" sub={`「${place}」 담당입니다.`} onClose={shared.onClose}>
        {keepers.map((one) => <StepChoice key={one.id} title={one.name} go onPress={() => setWho(one.id)} />)}
      </StepDialog>
    );
  }
  return (
    <EventAsk {...shared} onBack={keepers.length > 1 ? () => setWho("") : undefined} danger yes="해제하기" question={`${keeper.name}님의 담당을 해제할까요?`}
      sub={`「${place}」에서 더 이상 참가자를 처리할 수 없습니다. 담당은 다시 지정할 수 없습니다.`} done={`${keeper.name}님의 담당을 해제했습니다.`} calls={(latest) => (still(latest, keeper.id) ? [releaseCall(keeper.id)] : [])} />
  );
}
