"use client";

// 출입구를 더하고, 고치고, 멈추고, 지우는 창. 한 화면에 하나만 묻고, 고칠 때는 고른 것 하나만 바로 저장한다.
// 새 담당자는 지정하지 않는다(owner 2026-12-02 스태프 동결). 예전에 지정해 둔 담당만 해제할 수 있다.

import { useState } from "react";
import { eulParticle, roParticle, waParticle } from "../../../../../lib/korean-particle.cjs";
import StepDialog, { QUIT_EDITING, QUIT_MAKING } from "../../../console-ui/StepDialog";
import { StepLink, useCopyAction } from "../../../console-ui/StepLink";
import { StepChips, StepChoice, StepInput, StepLine, StepNote } from "../../../console-ui/StepParts";
import EventAsk, { ReleaseKeeper } from "../EventAsk";
import { movedKey, movedWords } from "../moved-answer";
import { useEventSteps } from "../use-event-steps";
import { DESK_ACCESS_BANNER, deskAccessUrl } from "./desk-access";
import {
  MODES, NAME_MAX, actionWord, gateFactsOf, gateName, keeperNames, lastEntries, missingAnswer, modeWord, newGate, openGateCall, reentryCall, removeGatesCall, removeNotes, reopenCalls, saveGateCall,
  type Call, type Gate, type GateAnswers, type GateFacts,
} from "./gate-model";

export type GateAt =
  | { do: "add" | "many" } | { do: "edit" | "copy" | "open" | "stop" | "release" | "device"; id: string } | { do: "remove"; ids: string[] } | { do: "reentry"; on: boolean };
type Shared = {
  eventId: string; /** 뒤의 화면이 이미 읽어 둔 출입구. */ seed: GateFacts; /** 계정 id → 이름. */ names: ReadonlyMap<string, string>; publicBase: string | null;
  onClose: () => void; onChanged: () => void; /** 끝난 일 한 줄. */ onDone: (text: string) => void;
};

const NAMES = ["정문", "후문", "로비", "2층 입구"];
const GONE = "다른 곳에서 이 출입구를 지웠습니다. 창을 닫고 다시 확인해 주세요.";
const withGate = (id: string, callsOf: (gate: Gate) => Call[] | string) => (latest: GateFacts): Call[] | string => {
  const gate = latest.gates.find((one) => one.id === id);
  return gate ? callsOf(gate) : GONE;
};
const quoted = (name: string): string => `「${name}」${eulParticle(name)}`;

export default function GateFlow({ at, ...shared }: Shared & { at: GateAt }) {
  const gate = "id" in at ? shared.seed.gates.find((one) => one.id === at.id) ?? null : null;
  if ("id" in at && !gate) return <StepDialog stepKey="gone" small question="이미 없는 출입구입니다" sub="다른 곳에서 지웠습니다." onClose={shared.onClose} primary={{ label: "확인", onPress: shared.onClose }} />;
  const ask = { ...shared, parse: gateFactsOf };
  if (at.do === "many") return <PickMany {...shared} />;
  if (at.do === "device" && gate) return <OtherDevice {...shared} gate={gate} />;
  if (at.do === "add") return <Answers {...shared} way="add" gate={null} />;
  if ((at.do === "edit" || at.do === "copy") && gate) return <Answers {...shared} way={at.do} gate={gate} />;
  if (at.do === "release" && gate) return <ReleaseKeeper {...ask} place={gateName(gate)} keepers={keeperNames(gate, shared.seed, shared.names)} still={(latest, id) => Boolean(latest.keepers[gate.id]?.some((one) => one.id === id))} />;
  if (at.do === "remove") return <Remove {...shared} ids={at.ids} />;
  if (at.do === "reentry") {
    return (
      <EventAsk {...ask} calls={(latest) => (latest.basics.allowReentry === at.on ? [] : [reentryCall(latest, at.on)])} yes={at.on ? "켜기" : "끄기"}
        question={at.on ? "나간 사람이 다시 들어올 수 있게 할까요?" : "나간 사람은 다시 들어오지 못하게 할까요?"} sub={at.on ? "퇴장한 사람도 같은 티켓으로 다시 입장합니다." : "퇴장한 사람이 QR을 찍으면 들여보내지 않습니다."}
        done={at.on ? "이제 나간 사람도 다시 들어올 수 있습니다." : "이제 나간 사람은 다시 들어올 수 없습니다."} />
    );
  }
  if (!gate) return null;
  const name = gateName(gate);
  const live = shared.seed.stage === "LIVE";
  if (at.do === "open") {
    // 물어보는 사이 방향이 바뀌었으면 모르고 여는 일이 없게 다시 묻는다.
    const reopen = withGate(gate.id, (latest) => (latest.open ? [] : reopenCalls(latest)));
    return (
      <EventAsk {...ask} question={`「${name}」에서 다시 받을까요?`} sub={live ? `누르면 바로 ${actionWord(gate.action)}을 받습니다.` : `행사를 시작하면 ${actionWord(gate.action)}을 받습니다.`} yes="다시 받기" done={`「${name}」에서 다시 받습니다.`}
        calls={(latest) => { const now = latest.gates.find((one) => one.id === gate.id); return now && now.action !== gate.action ? `그사이 이 출입구가 「${actionWord(now.action)}」${roParticle(actionWord(now.action))} 바뀌었습니다. 창을 닫고 다시 확인해 주세요.` : reopen(latest); }} />
    );
  }
  return (
    <EventAsk {...ask} question={`「${name}」 받기를 멈출까요?`} yes="멈추기" done={`「${name}」 받기를 멈췄습니다.`} calls={withGate(gate.id, (latest) => (latest.open ? [openGateCall(latest, false)] : []))}
      sub={lastEntries(shared.seed, [gate.id]) ? "입장을 받는 출입구가 하나도 남지 않습니다. 언제든 다시 받을 수 있습니다." : `멈춘 동안 이 출입구에서는 ${actionWord(gate.action)}을 처리할 수 없습니다. 언제든 다시 받을 수 있습니다.`} />
  );
}

function Remove({ ids, onBack, ...shared }: Shared & { ids: string[]; onBack?: () => void }) {
  const gates = shared.seed.gates.filter((gate) => ids.includes(gate.id));
  const what = gates.length === 1 ? quoted(gateName(gates[0])) : `출입구 ${gates.length}곳을`;
  return (
    <EventAsk {...shared} parse={gateFactsOf} onBack={onBack} danger yes="지우기" question={`${what} 지울까요?`} sub="되돌릴 수 없습니다. 출입 기록과 참가자 상태는 그대로 남습니다." notes={removeNotes(shared.seed, ids)} done={`${what} 지웠습니다.`}
      calls={(latest) => { const left = latest.gates.filter((gate) => ids.includes(gate.id)); return left.length ? [removeGatesCall(left)] : []; }} />
  );
}

/** 여러 개 지우기: 고른 다음 한 번에 지운다. */
function PickMany(shared: Shared) {
  const [ids, setIds] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  if (asking) return <Remove {...shared} ids={ids} onBack={() => setAsking(false)} />;
  return (
    <StepDialog stepKey="many" question="지울 출입구를 고르세요" onClose={shared.onClose} primary={{ label: ids.length ? `${ids.length}곳 지우기` : "지우기", danger: true, disabled: !ids.length, onPress: () => setAsking(true) }}>
      {shared.seed.gates.map((gate) => (
        <StepChoice key={gate.id} title={gateName(gate)} note={actionWord(gate.action)} checked={ids.includes(gate.id)} data-choice={gate.id} onPress={() => setIds(ids.includes(gate.id) ? ids.filter((id) => id !== gate.id) : [...ids, gate.id])} />
      ))}
    </StepDialog>
  );
}

/** 이 출입구를 다른 노트북·태블릿에서 여는 주소. 여는 사람도 로그인해야 하고, 권한은 서버가 계정마다 본다(HD5). 참가자 안내판과 섞이지 않게 「운영자 전용」을 먼저 적는다. */
function OtherDevice({ eventId, gate, publicBase, onClose }: Shared & { gate: Gate }) {
  const [error, setError] = useState("");
  const url = deskAccessUrl(publicBase ?? window.location.origin, eventId, gate);
  const copy = useCopyAction(url, "주소 복사", setError);
  return (
    <StepDialog stepKey="device" question="다른 기기에서 이 출입구 열기" sub={`이 주소를 열고 로그인하면 「${gateName(gate)}」 ${actionWord(gate.action)} 화면이 바로 나옵니다.`} error={error} onClose={onClose}
      secondary={{ label: "확인", onPress: onClose }} primary={copy}>
      <StepLink url={url} title={`${gateName(gate)} 운영자 접속 QR`} />
      <StepNote align="center">{DESK_ACCESS_BANNER}</StepNote>
    </StepDialog>
  );
}

type Step = "name" | "action" | "turn" | "nametag" | "mode" | "all";

/** add = 이름 → 받는 것 → 확인, copy = 이름만 새로 짓기, edit = 바꿀 것을 누르기. */
function Answers({ eventId, seed, way, gate, onClose, onChanged, onDone }: Shared & { way: "add" | "copy" | "edit"; gate: Gate | null }) {
  const { facts, busy, error, setError, run } = useEventSteps(eventId, gateFactsOf, onChanged, seed);
  const editing = way === "edit";
  // 고치는 중에는 방금 읽은 값 위에 아직 저장하지 못한 답만 얹는다(이름이 없는 오래된 출입구는 다 채워야 저장된다).
  const [answers, setAnswers] = useState<Partial<GateAnswers>>({});
  const saved: GateAnswers = (gate && facts?.gates.find((one) => one.id === gate.id)) || gate || newGate();
  const now: GateAnswers = { ...saved, ...answers };
  const [step, setStep] = useState<Step>(editing ? "all" : "name");
  const [typed, setTyped] = useState("");
  // 「이대로 추가할까요?」까지 온 뒤에 하나만 고치면 그 목록으로 돌아간다.
  const [reviewing, setReviewing] = useState(editing);
  const go = (next: Step) => { setError(""); if (next === "name") setTyped(now.name); setStep(next); };

  async function answer(patch: Partial<GateAnswers>, next: Step) {
    if (busy) return;
    const wanted = { ...answers, ...patch };
    const missing = editing ? missingAnswer({ ...saved, ...wanted }) : null;
    if (!editing || missing) { setAnswers(wanted); go(missing ?? (reviewing ? "all" : next)); return; }
    const calls = (latest: Gate) => {
      const moved = movedKey(saved, latest, wanted);
      return moved ? movedWords(moved === "name" ? latest.name : moved === "action" ? actionWord(latest.action) : moved === "mode" ? modeWord(latest.mode) : "") : [saveGateCall(latest, { ...latest, ...wanted })];
    };
    if (await run(withGate(gate?.id ?? "", calls))) { setAnswers({}); go("all"); }
  }
  async function make(name: string, open: boolean) {
    // 응답이 끊긴 뒤 다시 눌러도 같은 요청을 다시 보내 하나만 생긴다.
    if (!(await run(() => [saveGateCall(null, { ...now, name }, open)]))) return;
    onDone(`${quoted(name)} ${open ? "추가했습니다." : "만들었습니다. 받기는 멈춰 있습니다."}`);
    onClose();
  }

  const common = { busy, error, onClose, quit: editing ? null : now.name || typed ? QUIT_MAKING : null };
  const back = reviewing ? () => go("all") : undefined;

  if (step === "name") {
    const name = typed.trim();
    return (
      <StepDialog {...common} stepKey="name" progress={way === "add" && !reviewing ? 0.3 : undefined} question={way === "copy" ? "새 출입구 이름이 무엇인가요?" : "출입구 이름이 무엇인가요?"} onBack={back}
        sub={way === "copy" ? `「${gateName(saved)}」${waParticle(gateName(saved))} 같은 설정으로 만듭니다.` : "받는 화면과 안내판에 이 이름이 나옵니다."} quit={editing && name !== saved.name ? QUIT_EDITING : common.quit}
        primary={{ label: way === "copy" ? "만들기" : editing ? "바꾸기" : "다음", disabled: !name, onPress: () => void (way === "copy" ? make(name, false) : answer({ name }, "action")) }}>
        <StepInput label="출입구 이름" value={typed} maxLength={NAME_MAX} placeholder="예: 정문" onValue={(value) => { setError(""); setTyped(value); }} />
        {editing ? null : <StepChips label="자주 쓰는 이름" items={NAMES.filter((name) => !seed.gates.some((one) => one.name === name))} onPick={(value) => { setError(""); setTyped(value); }} />}
      </StepDialog>
    );
  }
  if (step === "action") {
    const pick = (action: "IN" | "OUT") => {
      // 방향을 바꾸면 받기가 멈추므로 먼저 알린다. 아직 정하지 않은 출입구는 바꾸는 것이 아니라 정하는 것이다.
      if (editing && saved.action && saved.action !== action) { setAnswers({ ...answers, action }); go("turn"); return; }
      void answer({ action }, "all").then(() => { if (!editing) setReviewing(true); });
    };
    return (
      <StepDialog {...common} stepKey="action" progress={reviewing ? undefined : 0.65} question="무엇을 받는 곳인가요?" onBack={back ?? (() => go("name"))}>
        <StepChoice title="입장" note="들어오는 사람을 확인합니다" selected={now.action === null ? undefined : now.action === "IN"} go={!reviewing} disabled={busy} data-choice="IN" onPress={() => pick("IN")} />
        <StepChoice title="퇴장" note="나가는 사람을 확인합니다" selected={now.action === null ? undefined : now.action === "OUT"} go={!reviewing} disabled={busy} data-choice="OUT" onPress={() => pick("OUT")} />
      </StepDialog>
    );
  }
  if (step === "turn") {
    const word = actionWord(now.action);
    const undo = () => { setAnswers({}); go("all"); };
    return (
      <StepDialog {...common} stepKey="turn" small question={`「${gateName(saved)}」${eulParticle(gateName(saved))} ${word}${roParticle(word)} 바꿀까요?`} onBack={undo}
        sub="지금 이 출입구를 쓰는 사람이 모르고 잘못 처리하지 않게 받기가 멈춥니다. 확인한 뒤 「다시 받기」를 눌러 주세요."
        secondary={{ label: "그대로 두기", onPress: undo }} primary={{ label: "바꾸기", onPress: () => void answer({ action: now.action }, "all") }} />
    );
  }
  if (step === "nametag") {
    return (
      <StepDialog {...common} stepKey="nametag" question="입장할 때 명찰을 인쇄하나요?" onBack={back}>
        <StepChoice title="인쇄합니다" note="QR을 찍으면 명찰이 나옵니다" selected={now.nametag} disabled={busy} data-choice="print" onPress={() => void answer({ nametag: true }, "all")} />
        <StepChoice title="인쇄하지 않습니다" note="확인만 하고 들여보냅니다" selected={!now.nametag} disabled={busy} data-choice="none" onPress={() => void answer({ nametag: false }, "all")} />
      </StepDialog>
    );
  }
  if (step === "mode") {
    return (
      <StepDialog {...common} stepKey="mode" question="어떤 기기로 받나요?" onBack={back}>
        {MODES.map((one) => <StepChoice key={one.mode} title={one.title} note={one.note} selected={now.mode === one.mode} disabled={busy} data-choice={one.mode} onPress={() => void answer({ mode: one.mode }, "all")} />)}
      </StepDialog>
    );
  }
  const lines = (
    <>
      <StepLine label="이름" value={now.name || "정해 주세요"} disabled={busy} onPress={() => go("name")} />
      <StepLine label="받는 것" value={now.action ? actionWord(now.action) : "정해 주세요"} disabled={busy} onPress={() => go("action")} />
      {now.action === "OUT" ? null : <StepLine label="명찰" value={now.nametag ? "인쇄합니다" : "인쇄하지 않습니다"} disabled={busy} onPress={() => go("nametag")} />}
      <StepLine label="받는 기기" value={modeWord(now.mode)} disabled={busy} onPress={() => go("mode")} />
    </>
  );
  if (editing) return <StepDialog {...common} stepKey="all" question="바꿀 것을 누르세요" sub={`「${gateName(saved)}」 출입구입니다.`}>{lines}</StepDialog>;
  return (
    <StepDialog {...common} stepKey="all" progress={1} question="이대로 추가할까요?" sub="바꿀 것이 있으면 누르세요." onBack={() => { setReviewing(false); go("action"); }} primary={{ label: "추가하기", onPress: () => void make(now.name, true) }}>
      {lines}
      {seed.stage === "LIVE" ? <StepNote>추가하면 바로 {actionWord(now.action)}을 받을 수 있습니다.</StepNote> : null}
    </StepDialog>
  );
}
