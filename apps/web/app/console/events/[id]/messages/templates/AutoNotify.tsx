"use client";

// 자동 안내 두 줄과 그 창. 켜 둔 것이 있을 때만 「템플릿 설정」의 목록 위에 보인다(owner 2026-12-25).

import { useState } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import StepDialog, { QUIT_EDITING } from "../../../../console-ui/StepDialog";
import { StepChips, StepChoice, StepInput, StepLine, StepNote, StepRow, StepTextarea } from "../../../../console-ui/StepParts";
import Switch from "../../../../console-ui/Switch";
import EventAsk from "../../EventAsk";
import { movedKey, movedWords } from "../../moved-answer";
import { useEventSteps } from "../../use-event-steps";
import messageLook from "../MessageScreens.module.css";
import { clockLabel } from "../shared/clock-label";
import { previewMessageExample, type AutoNotifyRule } from "../shared/message-model";
import { AUTO_KINDS, AUTO_NAMES, DAY_CHOICES, autoCalls, autoFactsOf, dayWord, issueWord, turnOnWords, whenText, type AutoFacts, type AutoKind } from "./auto-model";
import { firstLine, slotWord } from "../shared/slot-words";
import { BODY_MAX, bodyProblem } from "./template-model";
import type { Told } from "./TemplateSteps";
import styles from "./templates.module.css";

export type AutoAt = { kind: AutoKind; do: "on" | "off" | "edit" | "view" };

/** 줄마다 언제, 어떤 문구를 보내는지 열지 않고도 보인다. */
export default function AutoNotify({ facts, canEdit, sending, onOpen }: { facts: AutoFacts; canEdit: boolean; /** 서버가 정말로 보내고 있다(발송 연결과 자동 실행). */ sending: boolean; onOpen: (at: AutoAt) => void }) {
  return (
    <section className={styles.auto} aria-labelledby="auto-notify-heading">
      <h2 id="auto-notify-heading">자동 안내</h2>
      <ul className={styles.rows}>
        {AUTO_KINDS.map((kind) => {
          const rule = facts.rules[kind];
          return (
            <li key={kind} data-auto-notify={kind} data-on={rule.enabled}>
              <div className={styles.words}>
                <h3>{whenText(kind, rule, facts.event.date)}</h3>
                <p>{firstLine(rule.body)}</p>
                {rule.issue ? <p data-bad="">{issueWord(rule)}</p> : rule.enabled && !sending ? <p data-bad="">지금은 서버의 자동 발송이 꺼져 있어 보내지 않습니다.</p> : null}
              </div>
              <div className={styles.main}><ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${AUTO_NAMES[kind]} ${canEdit ? "내용 바꾸기" : "내용 보기"}`} onClick={() => onOpen({ kind, do: canEdit ? "edit" : "view" })}>{canEdit ? "내용 바꾸기" : "내용 보기"}</ProductButton></div>
              <div className={styles.turn}>
                <span>{rule.enabled ? "켜짐" : "꺼짐"}</span>
                {canEdit ? <Switch label={AUTO_NAMES[kind]} on={rule.enabled} onChange={(on) => onOpen({ kind, do: on ? "on" : "off" })} /> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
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
    <EventAsk eventId={eventId} parse={autoFactsOf} seed={seed} onClose={onClose} onChanged={onChanged} onDone={(text) => onTold({ ok: true, text })} yes={on ? "켜기" : "끄기"} {...words}
      question={`〈${name}〉 자동 안내를 ${on ? "켤까요?" : "끌까요?"}`} done={`〈${name}〉 자동 안내를 ${on ? "켰습니다." : "껐습니다."}`} calls={(latest) => autoCalls(kind, latest.rules[kind], { enabled: on })} />
  );
}

function Look({ rule, event }: { rule: AutoNotifyRule; event: AutoFacts["event"] }) {
  return <figure className={styles.look}><figcaption>받는 사람에게 이렇게 보입니다</figcaption><p className={messageLook.bubble}>{previewMessageExample(rule.body, event.name, event.date)}</p></figure>;
}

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
      <StepDialog {...common} stepKey="body" question="어떤 내용을 보낼까요?" sub="문자로 보냅니다. 버튼을 누르면 받는 사람마다 바뀌는 자리가 맨 끝에 붙습니다." error={error || problem} primary={{ label: "바꾸기", disabled: !typed.trim() || problem !== "", onPress: () => void answer({ body: typed.trim() }) }}>
        <div className={styles.slots}><StepChips label="바뀌는 자리 넣기" items={AUTO_SLOTS.map(slotWord)} onPick={(item) => write(`${typed}{{${AUTO_SLOTS.find((slot) => slotWord(slot) === item) ?? item}}}`.slice(0, BODY_MAX))} /></div>
        <StepTextarea label="보낼 내용" value={typed} maxLength={BODY_MAX} rows={5} disabled={busy} onValue={write} />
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
