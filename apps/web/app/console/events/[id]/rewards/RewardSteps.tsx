"use client";

// 경품 지급의 창: 수령 처리, 업체 당첨의 받을 사람 정하기(정하면 바로 수령 처리로 이어진다), 수령 취소, 경품 취소, 처리 기록.

import { useState } from "react";
import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChips, StepChoice, StepInput, StepList, StepNote } from "../../../console-ui/StepParts";
import EventAsk, { type AskShared } from "../EventAsk";
import { useEventSteps } from "../use-event-steps";
import { blockWords, pickable, prizeFactsOf, prizeHistory, prizeWords, type Prize, type PrizeFacts, type PrizePerson } from "./reward-model";

export type RewardAt = { do: "receive" | "pick" | "undo" | "cancel" | "history"; id: string };

export const GONE = "이미 없는 경품입니다. 창을 닫고 목록을 확인해 주세요.";
export const TAKEN = "다른 곳에서 이미 수령 처리했습니다. 한 번 더 건네지 않도록 확인해 주세요.";
const REASONS = ["다른 사람을 눌렀어요", "아직 건네지 않았어요", "경품을 돌려받았어요"];
/** 이보다 많으면 이름으로 찾는 칸을 보인다. */
const MANY = 8;
const REASON_MAX = 200;

export const named = (prize: Prize) => `「${prize.prize}」${eulParticle(prize.prize)}`;

export default function RewardSteps({ eventId, facts, at, setAt, onChanged, onDone }: {
  eventId: string; /** 화면이 마지막으로 읽은 것. */ facts: PrizeFacts; at: RewardAt; setAt: (at: RewardAt | null) => void; onChanged: () => void; onDone: (text: string) => void;
}) {
  /** 받을 사람을 정한 뒤에 새로 읽은 것: 뒤의 목록이 다시 읽기 전에도 다음 질문에 그 사람 이름이 나온다. */
  const [picked, setPicked] = useState<PrizeFacts | null>(null);
  const seed = picked ?? facts;
  const prize = seed.prizes.find((item) => item.id === at.id);
  const close = () => setAt(null);
  if (!prize) return <StepDialog stepKey="gone" small question="이미 없는 경품입니다" sub="다른 곳에서 지웠습니다." onClose={close} primary={{ label: "확인", onPress: close }} />;
  const shared: AskShared<PrizeFacts> = { eventId, parse: prizeFactsOf, seed, onClose: close, onChanged, onDone };
  const latestOf = (latest: PrizeFacts) => latest.prizes.find((item) => item.id === prize.id);

  if (at.do === "history") {
    return (
      <StepDialog stepKey="history" question={`${prize.owner}의 경품`} sub={prizeWords(prize)} onClose={close} primary={{ label: "확인", onPress: close }}>
        <StepList label="처리 기록" items={prizeHistory(prize)} />
      </StepDialog>
    );
  }
  if (at.do === "pick") return <Pick {...shared} prize={prize} onPicked={(latest) => { setPicked(latest); setAt({ do: "receive", id: prize.id }); }} />;
  if (at.do === "undo") return <Undo {...shared} prize={prize} />;
  if (at.do === "cancel") {
    return (
      <EventAsk {...shared} danger yes="경품 취소" no="그대로 두기" question={`${prize.owner}의 경품을 취소할까요?`} sub={`${named(prize)} 받을 수 없게 됩니다. 되돌릴 수 없습니다.`}
        notes={prize.kind === "draw" ? ["추첨 결과에는 당첨자로 남습니다. 다른 사람을 뽑으려면 「이벤트 진행」에서 이 추첨을 여세요."] : []} done={`${prize.owner}의 ${named(prize)} 취소했습니다.`}
        calls={(latest) => {
          const now = latestOf(latest);
          if (!now) return GONE;
          if (now.state === "received") return "그사이 수령 처리한 경품입니다. 창을 닫고 확인해 주세요.";
          return now.state === "cancelled" ? [] : [{ command: "reward.cancel", payload: { id: prize.id } }];
        }} />
    );
  }
  return (
    <EventAsk {...shared} yes="수령 처리" no={picked ? "나중에 하기" : undefined} question={`${prize.owner}이 경품을 받아 갔나요?`} sub={prizeWords(prize)} done={`${prize.owner}이 ${named(prize)} 받았습니다.`}
      calls={(latest, lost) => {
        const now = latestOf(latest);
        if (!now) return GONE;
        // 응답이 끊겨 다시 누른 것이면 이미 된 것이고, 아니면 다른 곳에서 먼저 건넨 것이다.
        if (now.state === "received") return lost === "reward.fulfill" ? [] : TAKEN;
        if (now.state !== "hand") return `${blockWords(now) || "취소된 경품입니다"}. 창을 닫고 확인해 주세요.`;
        return [{ command: "reward.fulfill", payload: { id: prize.id } }];
      }} />
  );
}

/** 업체가 당첨된 경품: 그 업체에서 누가 받을지 고르고 확인한다. came = 티켓을 찍은 사람: 고르지 않고 바로 확인한다. */
export function Pick({ eventId, prize, seed, came, onBack, onClose, onChanged, onDone, onPicked }: AskShared<PrizeFacts> & { prize: Prize; came?: PrizePerson; onBack?: () => void; onPicked: (latest: PrizeFacts) => void }) {
  const { facts, busy, error, setError, run } = useEventSteps(eventId, prizeFactsOf, onChanged, seed);
  const [person, setPerson] = useState<PrizePerson | null>(came ?? null);
  const [find, setFind] = useState("");
  const people = pickable(facts ?? seed, prize);
  if (!person) {
    const shown = people.filter((one) => one.name.includes(find.trim()));
    return (
      <StepDialog stepKey="pick" question="누가 받을까요?" sub={people.length ? `「${prize.company}」에서 참가 확정된 사람입니다.` : `「${prize.company}」에서 참가 확정된 사람이 아직 없습니다.`} onClose={onClose}
        primary={people.length ? undefined : { label: "확인", onPress: onClose }}>
        {people.length > MANY ? <StepInput label="이름 찾기" look="box" placeholder="이름으로 찾기" value={find} onValue={setFind} /> : null}
        {shown.map((one) => <StepChoice key={one.id} title={one.name} note={one.tail && people.filter((other) => other.name === one.name).length > 1 ? `연락처 끝자리 ${one.tail}` : undefined} go onPress={() => { setError(""); setPerson(one); }} />)}
        {people.length && !shown.length ? <StepNote>찾는 이름이 없습니다.</StepNote> : null}
      </StepDialog>
    );
  }
  const go = async () => {
    const result = await run((latest) => {
      const now = latest.prizes.find((item) => item.id === prize.id);
      if (!now) return GONE;
      if (now.state !== "pick") return now.who === person.name ? [] : "그사이 다른 곳에서 정했습니다. 창을 닫고 확인해 주세요.";
      return [{ command: "reward.assign", payload: { id: prize.id, participantId: person.id } }];
    });
    if (!result) return;
    onDone(`${named(prize)} 받을 사람을 ${person.name}님으로 정했습니다.`);
    onPicked(result.facts);
  };
  return (
    <StepDialog stepKey="sure" question={`${named(prize)} ${person.name}님이 받나요?`} sub="정한 뒤에는 다른 사람으로 바꿀 수 없습니다." busy={busy} error={error} onClose={onClose} onBack={onBack ?? (() => { setError(""); setPerson(null); })}
      secondary={{ label: "취소", onPress: onBack ?? onClose }} primary={{ label: "정하기", onPress: () => void go() }} />
  );
}

/** 잘못 누른 수령 처리를 되돌린다. 이유는 처리 기록에 남는다. */
function Undo({ eventId, prize, seed, onClose, onChanged, onDone }: AskShared<PrizeFacts> & { prize: Prize }) {
  const { busy, error, setError, run } = useEventSteps(eventId, prizeFactsOf, onChanged, seed);
  const [why, setWhy] = useState("");
  const reason = why.trim();
  const write = (value: string) => { setError(""); setWhy(value); };
  const go = async () => {
    const result = await run((latest, lost) => {
      const now = latest.prizes.find((item) => item.id === prize.id);
      if (!now) return GONE;
      if (now.state !== "received") return lost === "reward.unreceive" ? [] : "이미 수령이 취소된 경품입니다. 창을 닫고 확인해 주세요.";
      return [{ command: "reward.unreceive", payload: { id: prize.id, reason } }];
    });
    if (!result) return;
    onDone(`${prize.owner}의 「${prize.prize}」 수령을 취소했습니다. ${prize.broken ? "부스 완주가 취소된 경품이라 다시 줄 수 없습니다." : "지급 대기로 돌아갔습니다."}`);
    onClose();
  };
  return (
    <StepDialog stepKey="undo" question="수령 처리를 왜 취소하나요?" busy={busy} error={error} onClose={onClose}
      sub={prize.broken ? `${prize.owner}의 「${prize.prize}」 경품이 취소됩니다. 부스 완주가 취소되어 다시 줄 수 없습니다.` : `${prize.owner}의 「${prize.prize}」 경품이 지급 대기로 돌아갑니다.`}
      secondary={{ label: "그대로 두기", onPress: onClose }} primary={{ label: "수령 취소", danger: true, disabled: !reason, onPress: () => void go() }}>
      <StepInput label="취소하는 이유" value={why} maxLength={REASON_MAX} placeholder="이유를 적거나 아래에서 고르세요" onValue={write} />
      <StepChips label="자주 쓰는 이유" items={REASONS} onPick={write} />
    </StepDialog>
  );
}
