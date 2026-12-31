"use client";

// 자동 안내 두 줄과 그 창. 켜 둔 것이나 서버가 저절로 끈 것이 있을 때만 「템플릿 설정」의 목록 위에 보인다(owner 2026-12-25).

import { useState } from "react";
import { CalendarClockIcon, CheckIcon } from "../../../../console-ui/ConsoleIcons";
import StepDialog, { QUIT_EDITING } from "../../../../console-ui/StepDialog";
import { StepChoice, StepInput, StepLine, StepNote, StepRow } from "../../../../console-ui/StepParts";
import Switch from "../../../../console-ui/Switch";
import EventAsk from "../../EventAsk";
import { movedKey, movedWords } from "../../moved-answer";
import { useEventSteps } from "../../use-event-steps";
import BodyField from "../shared/BodyField";
import MessageLook from "../shared/MessageLook";
import MessageRow, { MessageGroup } from "../shared/MessageRow";
import { clockLabel } from "../shared/clock-label";
import type { AutoNotifyRule } from "../shared/message-model";
import { AUTO_KINDS, AUTO_NAMES, DAY_CHOICES, autoCalls, autoFactsOf, dayWord, issueWord, missedWord, turnOnWords, whenText, type AutoFacts, type AutoKind } from "./auto-model";
import { firstLine } from "../shared/slot-words";
import { bodyProblem, sampleValues } from "./template-model";
import type { Told } from "./TemplateSteps";

export type AutoAt = { kind: AutoKind; do: "on" | "off" | "edit" | "view" };

/** 줄마다 언제, 어떤 문구를 보내는지 열지 않고도 보인다. */
export default function AutoNotify({ facts, canEdit, sending, onOpen }: { facts: AutoFacts; canEdit: boolean; /** 서버가 정말로 보내고 있다(발송 연결과 자동 실행). */ sending: boolean; onOpen: (at: AutoAt) => void }) {
  return (
    <MessageGroup id="auto-notify-heading" title="자동 안내">
      {AUTO_KINDS.map((kind) => {
        const rule = facts.rules[kind];
        return (
          <MessageRow key={kind} item={{ "data-auto-notify": kind, "data-on": String(rule.enabled) }} icon={kind === "confirmed" ? <CheckIcon /> : <CalendarClockIcon />} tone="brand" title={whenText(kind, rule, facts.event.date)} note={firstLine(rule.body)}
            bad={rule.issue ? issueWord(rule) : rule.enabled && !sending ? "지금은 서버의 자동 발송이 꺼져 있어 보내지 않습니다." : missedWord(kind, facts) || undefined} off={!rule.enabled}
            end={<Switch label={AUTO_NAMES[kind]} on={rule.enabled} disabled={!canEdit} onChange={(on) => onOpen({ kind, do: on ? "on" : "off" })} />} onPress={() => onOpen({ kind, do: canEdit ? "edit" : "view" })} />
        );
      })}
    </MessageGroup>
  );
}

const AUTO_SLOTS = ["이름", "행사명", "행사일", "티켓링크"];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function AutoSteps({ eventId, seed, at, sending, onClose, onChanged, onTold }: { eventId: string; seed: AutoFacts; at: AutoAt; sending: boolean; onClose: () => void; onChanged: () => void; onTold: (told: Told) => void }) {
  const { kind } = at;
  const name = AUTO_NAMES[kind];
  if (at.do === "edit") return <Answers eventId={eventId} seed={seed} kind={kind} onClose={onClose} onChanged={onChanged} />;
  if (at.do === "view") {
    const rule = seed.rules[kind];
    return <StepDialog stepKey="view" question={name} sub={`${whenText(kind, rule, seed.event.date)} 보냅니다.`} onClose={onClose}><Look rule={rule} event={seed.event} /></StepDialog>;
  }
  const on = at.do === "on";
  const words = on ? turnOnWords(kind, seed, sending) : { sub: "이 문자를 더 보내지 않습니다. 보낼 내용은 그대로 남습니다.", notes: [] };
  return (
    <EventAsk eventId={eventId} parse={autoFactsOf} seed={seed} onClose={onClose} onChanged={onChanged} onDone={(text) => onTold({ ok: true, text })} yes={on ? "켜기" : "끄기"} no="그대로 두기" {...words}
      question={`〈${name}〉 자동 안내를 ${on ? "켤까요?" : "끌까요?"}`} done={`〈${name}〉 자동 안내를 ${on ? "켰습니다." : "껐습니다."}`} calls={(latest) => autoCalls(kind, latest.rules[kind], { enabled: on })} />
  );
}

const Look = ({ rule, event }: { rule: AutoNotifyRule; event: AutoFacts["event"] }) => <MessageLook body={rule.body} filled={sampleValues(rule, event)} />;

/** 바꿀 것을 누르면 그것 하나만 묻고 바로 저장한다. */
function Answers({ eventId, seed, kind, onClose, onChanged }: { eventId: string; seed: AutoFacts; kind: AutoKind; onClose: () => void; onChanged: () => void }) {
  const { facts, busy, error, setError, run } = useEventSteps(eventId, autoFactsOf, onChanged, seed);
  const { rules, event } = facts ?? seed;
  const rule = rules[kind];
  const [step, setStep] = useState<"all" | "day" | "time" | "body">("all");
  const [typed, setTyped] = useState("");
  const go = (next: typeof step) => { setError(""); setTyped(next === "time" ? rule.time : rule.body); setStep(next); };
  const calls = (latest: AutoFacts, patch: Partial<AutoNotifyRule>) => {
    const next = latest.rules[kind], moved = movedKey(rule, next, patch);
    return moved ? movedWords(moved === "time" ? clockLabel(next.time) : moved === "body" ? firstLine(next.body) : "") : autoCalls(kind, next, patch);
  };
  const answer = async (patch: Partial<AutoNotifyRule>) => { if (!busy && await run((latest) => calls(latest, patch))) go("all"); };
  const write = (value: string) => { setError(""); setTyped(value); };
  const changed = step === "time" ? typed !== rule.time : step === "body" && typed.trim() !== rule.body.trim();
  const common = { busy, error, onClose, onBack: () => go("all"), quit: changed ? QUIT_EDITING : null };

  if (step === "day") {
    return (
      <StepDialog {...common} stepKey="day" question="언제 보낼까요?" sub="행사 날짜가 바뀌면 바뀐 날짜에 맞춰 보냅니다.">
        {DAY_CHOICES.map((choice) => <StepChoice key={choice.days} title={choice.label} selected={rule.days === choice.days} disabled={busy} data-choice={String(choice.days)} onPress={() => void answer({ days: choice.days })} />)}
      </StepDialog>
    );
  }
  if (step === "time") {
    return (
      <StepDialog {...common} stepKey="time" question="몇 시에 보낼까요?" sub="한국 시간입니다." primary={{ label: "바꾸기", disabled: !TIME.test(typed), onPress: () => void answer({ time: typed }) }}>
        <StepRow unit="에 보냅니다"><StepInput label="보내는 시각" type="time" look="row" value={typed} onValue={write} /></StepRow>
      </StepDialog>
    );
  }
  if (step === "body") {
    const problem = bodyProblem("SMS", typed);
    return (
      <StepDialog {...common} stepKey="body" question="어떤 내용을 보낼까요?" sub="문자로 보냅니다." error={error || problem} primary={{ label: "바꾸기", disabled: !typed.trim() || problem !== "", onPress: () => void answer({ body: typed.trim() }) }}>
        <BodyField value={typed} slots={AUTO_SLOTS} disabled={busy} onValue={write} />
        {typed.includes("{{티켓링크}}") ? <StepNote>티켓을 만들 수 없는 참가자가 한 명이라도 있으면 이 안내가 저절로 꺼집니다.</StepNote> : null}
      </StepDialog>
    );
  }
  return (
    <StepDialog {...common} stepKey="all" question="바꿀 것을 누르세요" sub={`〈${AUTO_NAMES[kind]}〉 자동 안내입니다.`} onBack={undefined}>
      {rule.issue ? <StepNote>{issueWord(rule)}</StepNote> : null}
      {kind === "reminder" ? <StepLine label="보내는 날" value={dayWord(rule.days)} disabled={busy} onPress={() => go("day")} /> : null}
      {kind === "reminder" ? <StepLine label="보내는 시각" value={clockLabel(rule.time)} disabled={busy} onPress={() => go("time")} /> : null}
      <StepLine label="보낼 내용" value={firstLine(rule.body)} disabled={busy} onPress={() => go("body")} />
      <Look rule={rule} event={event} />
    </StepDialog>
  );
}
