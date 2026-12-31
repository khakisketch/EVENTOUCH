"use client";

// 「내릴까요?」: 큰 화면 하나에만 나오면 그대로 묻고, 둘 이상에 나오면 어디에서 내릴지 고르게 한다(owner 2026-12-30: TV마다 따로).
// 아무것도 고르지 않으면 모두 내린다. 이벤트·공지사항·입장·퇴장·참가자 사진이 함께 쓴다. 무엇을 보낼지는 부르는 쪽이 정한다.

import { useState } from "react";
import StepDialog, { type StepAction } from "../../../console-ui/StepDialog";
import { StepChoice, StepNote } from "../../../console-ui/StepParts";
import { targetKey, type Target } from "../live-board/live-board-model";
import { quotedObject, type LowerPlace } from "./to-screen-model";

export default function LowerStep({ stepKey, title, places, here, sub, note, busy, error, keep, onLower, onClose }: {
  stepKey: string; title: string; /** 지금 나오는 곳들. */ places: LowerPlace[];
  /** 「라이브 화면」에서 먼저 고른 화면과, 거기에서 내린 뒤에 나올 것. 다른 큰 화면에도 나오고 있으면 여기에서만 내린다. */ here?: { target: Target; name: string; back: string };
  /** 한곳에만 나올 때: 내리면 무엇이 다시 나오는지. */ sub: string; /** 여러 곳에 나올 때 목록 아래에 덧붙일 말. */ note?: string;
  busy: boolean; error: string; keep: StepAction;
  /** null = 모두 내리기. */ onLower: (only: Target[] | null) => void; onClose: () => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const big = places.filter((place) => place.target.kind !== "phones");
  // 고른 화면이 이미 비었더라도(다른 사람이 먼저 내렸거나 답을 놓쳤거나) 나머지 화면에서 내리는 일은 없다.
  if (here && big.some((place) => targetKey(place.target) !== targetKey(here.target))) {
    return <StepDialog stepKey={stepKey} small question={`${quotedObject(title)} ${here.name}에서 내릴까요?`} sub={`${here.back} 다른 화면에는 그대로 나옵니다.`} busy={busy} error={error} onClose={onClose} secondary={keep} primary={{ label: "내리기", onPress: () => onLower([here.target]) }} />;
  }
  if (here || big.length < 2) {
    return <StepDialog stepKey={stepKey} small question={`${quotedObject(title)} 내릴까요?`} sub={sub} busy={busy} error={error} onClose={onClose} secondary={keep} primary={{ label: "내리기", onPress: () => onLower(null) }} />;
  }
  // 고르는 사이에 다른 곳에서 내렸으면 그 줄은 사라진다.
  const only = places.filter((place) => picked.includes(targetKey(place.target)));
  const some = only.length > 0 && only.length < places.length;
  return (
    <StepDialog stepKey={stepKey} question="어디에서 내릴까요?" sub={`「${title}」`} busy={busy} error={error} onClose={onClose} secondary={keep}
      primary={{ label: some ? `${only.length}곳에서 내리기` : "모두 내리기", onPress: () => onLower(some ? only.map((place) => place.target) : null) }}>
      {places.map((place) => {
        const key = targetKey(place.target);
        const on = picked.includes(key);
        return <StepChoice key={key} title={place.name} note={place.note} checked={on} disabled={busy} data-choice={key} tag={place.lost ? "연결 끊김" : undefined} tagTone="bad" onPress={() => setPicked(on ? picked.filter((item) => item !== key) : [...picked, key])} />;
      })}
      {note ? <StepNote>{note}</StepNote> : null}
    </StepDialog>
  );
}
