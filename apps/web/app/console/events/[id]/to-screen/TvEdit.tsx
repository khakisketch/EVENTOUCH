"use client";

// TV 한 대 고치기: 「바꿀 것을 누르세요」 → 이름 · 아무것도 띄우지 않을 때 나올 화면 · 다른 TV로 바꾸기 · 지우기.
// 「어느 화면에 띄울까요?」와 「라이브 화면」이 함께 쓴다. 다른 TV로 바꾸는 번호 넣기(ConnectTv)는 부르는 쪽이 연다.

import { useState } from "react";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice, StepInput, StepLine } from "../../../console-ui/StepParts";
import type { ConsoleScreen, ScreenContent } from "../programs/screens-model";
import { UNCERTAIN_NOTE, useScreenWriter } from "../programs/use-screens";
import { MAIN_NAME, STANDING_CHOICES, contentWords, mainInUse, quotedObject } from "./to-screen-model";
import { useStepRunner, type Tvs } from "./use-tvs";

type Ask = "tv" | "rename" | "standing" | "remove";

export default function TvEdit({ eventId, tv, start = "tv", tvs, onSwap, onBack, onRemoved, onClose }: {
  eventId: string; tv: ConsoleScreen; /** 처음 물을 것. remove = 바로 「지울까요?」. */ start?: "tv" | "remove"; tvs: Tvs;
  onSwap: () => void; /** 처음 물은 것의 앞 자리. 없으면 창을 닫는다. */ onBack?: () => void; onRemoved: () => void; onClose: () => void;
}) {
  const [ask, setAsk] = useState<Ask>(start);
  const [name, setName] = useState(tv.name);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const writer = useScreenWriter(eventId);
  const run = useStepRunner(eventId, tvs);
  const names = tvs.view?.names ?? null;
  const go = (next: Ask) => { setError(""); setAsk(next); };
  /** 보내고, 다 되면(까닭이 없으면) done. */
  const settle = async (work: () => Promise<string>, done: () => void) => {
    if (working) return;
    setWorking(true);
    setError("");
    try {
      const problem = await work();
      if (problem) setError(problem); else done();
    } finally { setWorking(false); }
  };

  if (ask === "tv") {
    return (
      <StepDialog stepKey={`tv-edit-${tv.id}`} question={tv.name} sub="바꿀 것을 누르세요." onBack={onBack} onClose={onClose}>
        <StepLine label="이름" value={tv.name} onPress={() => { setName(tv.name); go("rename"); }} />
        <StepLine label="아무것도 띄우지 않을 때" value={contentWords(tv.baseContent, names)} onPress={() => go("standing")} />
        <StepLine label="연결" value="다른 TV로 바꾸기" onPress={onSwap} />
        <StepLine label="목록에서 빼기" value="지우기" onPress={() => go("remove")} />
      </StepDialog>
    );
  }
  if (ask === "rename") {
    const next = name.trim();
    return (
      <StepDialog stepKey={`tv-rename-${tv.id}`} question="이 TV를 뭐라고 부를까요?" busy={working} error={error} onBack={() => go("tv")} onClose={onClose}
        primary={{ label: "바꾸기", disabled: !next, onPress: () => void settle(async () => {
          if (next === tv.name) return "";
          if (tvs.list.some((screen) => screen.id !== tv.id && screen.name === next)) return "이미 있는 이름입니다. 다른 이름을 적어 주세요.";
          const outcome = await writer.write({ command: "screen.update", payload: { id: tv.id, name: next, expectedRevision: tv.revision } });
          await tvs.reload();
          return !outcome || outcome.kind === "ok" ? "" : outcome.kind === "uncertain" ? UNCERTAIN_NOTE : outcome.message;
        }, () => go("tv")) }}>
        <StepInput label="TV 이름" value={name} maxLength={40} placeholder="TV 이름" onValue={(value) => { setName(value); setError(""); }} />
      </StepDialog>
    );
  }
  if (ask === "standing") {
    const on = tv.content.kind === "program" || tv.content.kind === "quiz";
    const follow = mainInUse(tvs.view) || tv.baseContent.kind === "follow";
    const choices = [...STANDING_CHOICES, ...(follow ? [{ kind: "follow" as const, title: MAIN_NAME, note: "행사 대형 화면과 같은 것이 나옵니다" }] : [])];
    return (
      <StepDialog stepKey={`tv-standing-${tv.id}`} question="아무것도 띄우지 않을 때 무엇이 나올까요?" sub={on ? `지금 나오는 ${quotedObject(contentWords(tv.content, names))} 내리고 바꿉니다.` : undefined}
        busy={working} error={error} onBack={() => go("tv")} onClose={onClose}>
        {choices.map((choice) => (
          <StepChoice key={choice.kind} title={choice.title} note={choice.note} selected={tv.baseContent.kind === choice.kind} disabled={working}
            onPress={() => void settle(async () => {
              const outcome = await run([{ command: "screen.content.set", payload: { targets: [tv.id], expected: {}, content: { kind: choice.kind } satisfies ScreenContent } }]);
              await tvs.reload();
              return outcome.ok ? "" : outcome.message;
            }, () => go("tv"))} />
        ))}
      </StepDialog>
    );
  }
  return (
    <StepDialog stepKey={`tv-remove-${tv.id}`} small question={`${quotedObject(tv.name)} 지울까요?`} sub="그 TV에는 더 이상 아무것도 나오지 않습니다. 다시 쓰려면 TV를 새로 연결해야 합니다." busy={working} error={error} onClose={onClose}
      secondary={{ label: "그대로 두기", onPress: start === "remove" ? onBack ?? onClose : () => go("tv") }}
      primary={{ label: "지우기", danger: true, onPress: () => void settle(async () => {
        const outcome = await writer.write({ command: "screen.delete", payload: { ids: [tv.id], expected: { [tv.id]: tv.revision } } });
        await tvs.reload();
        if (!outcome || outcome.kind === "ok") {
          const results = outcome && Array.isArray(outcome.data.results) ? (outcome.data.results as Array<{ applied?: unknown }>) : [];
          return results.some((item) => item.applied === true) ? "" : "그사이 다른 곳에서 바뀌었습니다. 한 번 더 눌러 주세요.";
        }
        return outcome.kind === "uncertain" ? UNCERTAIN_NOTE : outcome.message;
      }, onRemoved) }} />
  );
}
