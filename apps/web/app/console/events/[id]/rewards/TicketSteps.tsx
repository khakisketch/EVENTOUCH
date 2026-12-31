"use client";

// 티켓 QR로 경품 건네기: 찍으면 그 사람이 받을 경품이 나오고, 건넨 뒤 「수령 처리」를 누르면 다음 사람을 찍는다(owner 2026-12-29).
// 참가자 휴대폰은 「경품 지급 데스크에서 티켓 QR을 보여 주세요」라고 말한다. 누구의 티켓인지는 이미 읽은 명단에서 찾고,
// 건네기는 목록의 「수령 처리」와 같은 명령이다. 찍는 것만으로는 아무것도 바뀌지 않는다.

import { useCallback, useEffect, useRef, useState } from "react";
import { saysUnsure } from "../../../../../lib/unsure-words";
import { whenWords } from "../../../../../lib/when-words";
import CameraScan from "../../../../CameraScan";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice, StepList, StepNote } from "../../../console-ui/StepParts";
import { readEvent } from "../read-event";
import { useEventSteps } from "../use-event-steps";
import { GONE, Pick, TAKEN, named } from "./RewardSteps";
import { blockWords, handoutOf, prizeFactsOf, prizeWords, strangeTicket, type Prize, type PrizeFacts } from "./reward-model";
import styles from "./rewards.module.css";

export type TicketAt =
  | { step: "scan"; /** 앞사람에게 한 일 한 줄. */ said?: string }
  | { step: "found"; code: string; /** 끝나면 카메라로 돌아간다. 창을 열지 않고 스캐너로 찍었으면 창을 닫는다. */ back: boolean };

export default function TicketSteps({ eventId, facts, at, setAt, warn, onHold, onFind, onChanged, onDone }: {
  eventId: string; facts: PrizeFacts; at: TicketAt; setAt: (at: TicketAt | null) => void;
  /** 처리를 마치기 전에 다음 사람을 찍었을 때 할 말. */ warn: string; /** 건넬 경품을 보이는 중인지. 그동안 찍은 다음 사람은 받지 않는다. */ onHold: (hold: boolean) => void;
  /** 이름으로 찾으러 가기(찾을 목록이 있을 때만). */ onFind?: () => void; onChanged: () => void; onDone: (text: string) => void;
}) {
  const close = () => setAt(null);
  if (at.step === "found") {
    return (
      <Found key={at.code} eventId={eventId} facts={facts} code={at.code} back={at.back} warn={warn} onHold={onHold} onChanged={onChanged} onClose={close}
        onNext={(said) => { if (said) onDone(said); setAt(at.back ? { step: "scan", said } : null); }} />
    );
  }
  return (
    <StepDialog stepKey="scan" form={false} question="티켓 QR을 찍어 주세요" sub="참가자 휴대폰의 티켓 QR을 카메라에 비추세요. QR 스캐너로 찍어도 됩니다." onClose={close}
      link={onFind ? { label: "이름으로 찾기", onPress: onFind } : undefined}>
      {at.said ? <p className={styles.said} role="status">{at.said}</p> : null}
      <div className={styles.camera}>
        <CameraScan variant="field" onDetected={(code) => setAt({ step: "found", code, back: true })} onClose={close} manualHint={onFind ? "QR 스캐너로 찍거나 「이름으로 찾기」를 누르세요." : "QR 스캐너로 찍어 주세요."} />
      </div>
    </StepDialog>
  );
}

function Found({ eventId, facts, code, back, warn, onHold, onChanged, onNext, onClose }: {
  eventId: string; facts: PrizeFacts; code: string; back: boolean; warn: string; onHold: (hold: boolean) => void; onChanged: () => void; onNext: (said?: string) => void; onClose: () => void;
}) {
  const [latest, setLatest] = useState(facts);
  // 방금 당첨된 사람이 목록보다 먼저 올 수 있다: 줄 것이 없어 보이면 새로 읽고 나서 말한다.
  const [reading, setReading] = useState(() => !handoutOf(facts, code)?.ready.length);
  const [failed, setFailed] = useState(false);
  const [picking, setPicking] = useState<Prize | null>(null);
  /** 이번에 건네지 않기로 한 것. */
  const [left, setLeft] = useState<readonly string[]>([]);
  /** 보낸 뒤 결과를 모르는 것: 다시 누르면 같은 일을 확인하게 그대로 보인다. */
  const [sent, setSent] = useState<readonly Prize[]>([]);
  const steps = useEventSteps(eventId, prizeFactsOf, onChanged, facts);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { if (steps.facts) setLatest(steps.facts); }, [steps.facts]);

  const read = useCallback(async () => {
    setFailed(false);
    setReading(true);
    const now = await readEvent(eventId);
    if (!alive.current) return;
    if (now) setLatest(prizeFactsOf(now.event, now.workspace)); else setFailed(true);
    setReading(false);
  }, [eventId]);
  const first = useRef(reading);
  useEffect(() => { if (first.current) void read(); }, [read]);

  const found = handoutOf(latest, code);
  const unsure = saysUnsure(steps.error);
  const ready = unsure && sent.length ? sent : found?.ready ?? [];
  const holding = !reading && !failed && ready.length > 0;
  useEffect(() => { onHold(holding); return () => onHold(false); }, [holding, onHold]);

  const again = { label: back ? "다음 사람 찍기" : "확인", onPress: () => onNext() };
  if (reading) return <StepDialog stepKey="reading" small question="받을 경품을 찾고 있습니다" onClose={onClose} />;
  if (failed) return <StepDialog stepKey="failed" small question="경품을 불러오지 못했습니다" sub="연결을 확인한 뒤 다시 눌러 주세요." onClose={onClose} primary={{ label: "다시 불러오기", onPress: () => void read() }} />;
  if (!found) {
    const strange = strangeTicket(code, eventId);
    return <StepDialog stepKey="strange" small question={strange.title} sub={strange.sub} onClose={onClose} primary={{ ...again, label: back ? "다시 찍기" : "확인" }} />;
  }
  const { owner, picks, received, held } = found;
  if (picking) {
    return (
      <Pick eventId={eventId} parse={prizeFactsOf} seed={latest} prize={picking} came={owner} onBack={() => setPicking(null)} onClose={onClose} onChanged={onChanged} onDone={() => {}}
        onPicked={(now) => { setLatest(now); setPicking(null); }} />
    );
  }

  const chosen = ready.filter((prize) => !left.includes(prize.id));
  const give = async () => {
    setSent(chosen);
    const result = await steps.run((now, lost) => {
      const calls = [];
      for (const { id } of chosen) {
        const prize = now.prizes.find((item) => item.id === id);
        if (!prize) return GONE;
        // 응답이 끊겨 다시 누른 것이면 이미 된 것이고, 아니면 다른 곳에서 먼저 건넨 것이다.
        if (prize.state === "received") { if (lost === "reward.fulfill") continue; return TAKEN; }
        if (prize.state !== "hand" || prize.personId !== owner.id) return `${blockWords(prize) || "취소된 경품입니다"}. 창을 닫고 확인해 주세요.`;
        calls.push({ command: "reward.fulfill", payload: { id } });
      }
      return calls;
    });
    if (result) onNext(`${owner.name}님이 ${chosen.length > 1 ? `경품 ${chosen.length}개를` : named(chosen[0])} 받았습니다.`);
  };
  /** 업체가 당첨된 경품: 온 사람을 받을 사람으로 정하면 바로 건넬 수 있다. */
  const company = picks.map((prize) => <StepChoice key={prize.id} title={prize.prize} note={`「${prize.company}」 업체 당첨 · 이 사람이 받으면 누르세요`} go disabled={steps.busy} data-choice={prize.id} onPress={() => { steps.setError(""); setPicking(prize); }} />);
  const past = received.map((prize) => ({ key: prize.id, title: prizeWords(prize), note: [whenWords(prize.claimAt), "받아 갔습니다"].filter(Boolean).join(" ") }));
  const stuck = held.map((prize) => <StepNote key={prize.id}>{`「${prize.prize}」: ${blockWords(prize) || "취소된 경품입니다"}`}</StepNote>);

  if (!ready.length) {
    return (
      <StepDialog stepKey="none" form={false} onClose={onClose} error={steps.error} primary={again}
        question={picks.length ? `${owner.name}님의 업체가 당첨됐습니다` : received.length ? `${owner.name}님은 이미 받아 갔습니다` : `${owner.name}님이 받을 경품은 없습니다`}
        sub={owner.company || undefined}>
        {company}
        {past.length ? <StepList label="받아 간 경품" items={past} /> : null}
        {stuck}
      </StepDialog>
    );
  }
  const many = ready.length > 1;
  return (
    <StepDialog stepKey="give" question={`${owner.name}님이 받을 경품입니다`} sub={[owner.company, many ? "건넨 것만 고르고 「수령 처리」를 누르세요." : "건넨 뒤에 「수령 처리」를 누르세요."].filter(Boolean).join(" · ")}
      busy={steps.busy} error={steps.error || warn} onClose={onClose}
      secondary={{ label: back ? "건너뛰기" : "취소", onPress: () => onNext() }} primary={{ label: many ? `${chosen.length}개 수령 처리` : "수령 처리", disabled: !chosen.length, onPress: () => void give() }}>
      {many ? ready.map((prize) => (
        <StepChoice key={prize.id} title={prize.prize} note={prize.from === prize.prize ? undefined : prize.from} checked={!left.includes(prize.id)} disabled={steps.busy} data-choice={prize.id}
          onPress={() => setLeft((now) => (now.includes(prize.id) ? now.filter((id) => id !== prize.id) : [...now, prize.id]))} />
      )) : <StepList label="받을 경품" items={ready.map((prize) => ({ key: prize.id, title: prize.prize, note: prize.from === prize.prize ? undefined : prize.from, hot: true }))} />}
      {company}
      {past.length ? <StepNote>{`이미 받아 간 경품: ${past.map((item) => `${item.title} (${item.note})`).join(", ")}`}</StepNote> : null}
      {stuck}
    </StepDialog>
  );
}
