"use client";

// 행사 단계 넘기기: 준비(참가자에게 공개) → 진행(입장을 받기 시작) → 종료(행사 마감). 한 번 묻고, 필요한 것은 함께 한다.
// 행사 홈의 진행 단계와 입장·퇴장의 「행사 시작」이 같은 창을 연다.

import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice, StepList, StepNote } from "../../../console-ui/StepParts";
import CloseSteps from "../close/CloseSteps";
import { gateName } from "../operations/gate-model";
import { useEventSteps } from "../use-event-steps";
import { localDay } from "./home-model";
import { gateCalls, publishCalls, reached, stageFactsOf, startCalls, startNotes, type NextStage, type StageFacts } from "./stage-model";

export default function StageSteps({ eventId, to, seed = null, can, onClose, onChanged, onDone }: {
  eventId: string; to: NextStage; /** 뒤의 화면이 이미 읽어 둔 행사. */ seed?: StageFacts | null; /** 이 계정이 보낼 수 있는 명령인지. */ can: (command: string) => boolean; onClose: () => void;
  /** 저장된 것이 바뀌었다. */ onChanged?: () => void; /** 단계를 넘겼다: 화면에 한 줄로 알린다. */ onDone?: (text: string) => void;
}) {
  const changed = () => { onChanged?.(); window.dispatchEvent(new CustomEvent("eventouch:shell-reload")); };
  return to === "ENDED" ? <CloseSteps eventId={eventId} can={can} onClose={onClose} onChanged={changed} />
    : <MoveOn eventId={eventId} to={to} seed={seed} can={can} onClose={onClose} onChanged={changed} onDone={onDone} />;
}

function MoveOn({ eventId, to, seed, can, onClose, onChanged, onDone }: {
  eventId: string; to: "READY" | "LIVE"; seed: StageFacts | null; can: (command: string) => boolean; onClose: () => void; onChanged: () => void; onDone?: (text: string) => void;
}) {
  const steps = useEventSteps(eventId, stageFactsOf, onChanged, seed);
  const { facts, first, busy, error, run } = steps;
  if (!facts || !first) return <Reading failed={steps.failed} load={steps.load} onClose={onClose} />;
  const starting = to === "LIVE";
  if (reached(first.stage, to)) {
    return <StepDialog stepKey="already" small question={starting ? "이미 시작한 행사입니다" : "이미 공개한 행사입니다"} onClose={onClose} primary={{ label: "확인", onPress: onClose }} />;
  }
  const move = async () => {
    const done = await run((latest) => (starting ? startCalls(latest) : publishCalls(latest)));
    if (!done) return;
    onDone?.(starting ? "행사를 시작했습니다. 이제 입장·퇴장을 받을 수 있습니다." : "준비 단계로 넘어갔습니다. 참가자가 행사 페이지를 볼 수 있습니다.");
    onClose();
  };
  const keep = { label: "그만두기", onPress: onClose };
  if (!starting) {
    return (
      <StepDialog stepKey="ready" question="준비 단계로 넘어갈까요?" sub="기획 단계로 되돌릴 수 없습니다." busy={busy} error={error} onClose={onClose} secondary={keep} primary={{ label: "준비로 넘어가기", onPress: () => void move() }}>
        <StepList label="넘어가면 달라지는 것" items={["참가자 페이지에서 행사 안내와 공지사항이 보입니다", facts.taking ? "참가 신청을 받기 시작합니다" : "참가 신청은 「양식 설정」에서 열 때까지 받지 않습니다"].map((line) => ({ key: line, title: line }))} />
      </StepDialog>
    );
  }
  // 입장을 받을 곳을 만들 권한이 없으면 시작 명령도 거절된다: 미리 말한다.
  const stuck = !facts.gateOpen && !can("desk.save");
  const notes = startNotes(facts, localDay(new Date()));
  return (
    <StepDialog stepKey="live" question="행사를 시작할까요?" sub="시작하면 입장·퇴장을 받을 수 있습니다. 준비 단계로 되돌릴 수 없습니다." busy={busy} error={error} onClose={onClose} secondary={keep}
      primary={{ label: "행사 시작", disabled: stuck, onPress: () => void move() }}>
      {notes.length ? <StepList label="시작하기 전에 볼 것" items={notes.map((line) => ({ key: line, title: line }))} /> : null}
      {stuck ? <StepNote>입장을 받을 출입구가 없습니다. 현장 담당 운영자가 출입구를 만들면 시작할 수 있습니다.</StepNote> : null}
    </StepDialog>
  );
}

function Reading({ failed, load, onClose }: { failed: boolean; load: () => void; onClose: () => void }) {
  return failed
    ? <StepDialog stepKey="failed" small question="행사 정보를 불러오지 못했습니다" sub="연결을 확인한 뒤 다시 눌러 주세요." onClose={onClose} primary={{ label: "다시 불러오기", onPress: () => void load() }} />
    : <StepDialog stepKey="loading" small question="행사를 살펴보고 있습니다" onClose={onClose} />;
}

/** 입장을 받을 곳 마련하기. resume = 멈춘 입장을 다시 받기, poster = 안내판을 인쇄할 출입구 만들기. */
export function GateSteps({ eventId, why, onClose, onChanged }: { eventId: string; why: "resume" | "poster"; onClose: () => void; onChanged: () => void }) {
  const steps = useEventSteps(eventId, stageFactsOf, onChanged);
  const { facts, busy, error, run } = steps;
  if (!facts) return <Reading failed={steps.failed} load={steps.load} onClose={onClose} />;
  const open = async (id?: string) => { if (await run((latest: StageFacts) => gateCalls(latest, id))) onClose(); };
  const { stopped } = facts;
  if (why === "resume" && stopped.length > 1) {
    return (
      <StepDialog stepKey="gates" question="어디에서 다시 받을까요?" sub="누르면 바로 입장을 받습니다." busy={busy} error={error} onClose={onClose}>
        {stopped.map((gate) => <StepChoice key={gate.id} title={gateName(gate)} go disabled={busy} onPress={() => void open(gate.id)} />)}
      </StepDialog>
    );
  }
  const make = !stopped.length;
  return (
    <StepDialog stepKey="gate" small busy={busy} error={error} onClose={onClose} secondary={{ label: "그만두기", onPress: onClose }}
      question={why === "poster" ? "안내판을 준비할까요?" : "입장을 다시 받을까요?"}
      sub={make ? `입장을 받을 출입구 「입장」을 만듭니다.${why === "poster" ? " 만들면 참가자가 찍을 QR 안내판을 인쇄할 수 있습니다." : ""}` : `「${gateName(stopped[0])}」에서 다시 받습니다.`}
      primary={{ label: why === "poster" ? "만들기" : "다시 받기", onPress: () => void open() }} />
  );
}
