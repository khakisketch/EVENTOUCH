"use client";

// 받을 항목 하나를 묻는 창: 더하기(무엇을 → 어떻게 → 보기 → 꼭 답해야 하는지), 고치기(바꿀 것을 누르면 바로 저장), 지우기.

import { useState } from "react";
import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import StepDialog, { QUIT_EDITING, QUIT_MAKING } from "../../../console-ui/StepDialog";
import { StepAdd, StepChips, StepChoice, StepInput, StepLine, StepNote, StepRow } from "../../../console-ui/StepParts";
import {
  ANSWER_WAYS, KNOWN_QUESTIONS, LABEL_MAX, OPTIONS_MAX, OPTION_MAX, fixedWay, newQuestion, optionsProblem, questionCall, removeCalls, tidyOptions, wayWords,
  type Intake, type Question,
} from "./form-model";
import { movedKey, movedWords } from "../moved-answer";
import { useFormWrites } from "./use-form-writes";

/** show = 신청을 받는 중인데 신청 화면에 아직 없는 항목을 올린다. */
export type QuestionAt = { do: "add" | "show" } | { do: "edit" | "remove"; id: string };
type Step = "label" | "way" | "options" | "required" | "desk" | "all";

const CHIPS = [...Object.keys(KNOWN_QUESTIONS), "알게 된 경로"];

export default function QuestionSteps({ eventId, at, seed, onClose, onChanged, onDone }: {
  eventId: string; at: QuestionAt; /** 뒤의 화면이 이미 읽어 둔 신청 상태. */ seed: Intake; onClose: () => void; onChanged: () => void;
  /** 끝난 일 한 줄과, 미리보기에서 보여 줄 항목. */ onDone: (text: string, id?: string) => void;
}) {
  const { busy, error, setError, save } = useFormWrites(eventId, seed, onChanged);
  const editing = at.do === "edit";
  const [item, setItem] = useState<Question>(() => ("id" in at ? seed.questions.find((one) => one.id === at.id) : undefined) ?? newQuestion());
  const [step, setStep] = useState<Step>(editing ? "all" : "label");
  // 「이대로 추가할까요?」까지 온 뒤에 하나만 고치면 그 목록으로 돌아간다.
  const [reviewing, setReviewing] = useState(editing);
  // 적는 중인 값. 「다음」이나 「바꾸기」를 눌러야 답이 된다.
  const [typed, setTyped] = useState("");
  const [options, setOptions] = useState<string[]>([]);
  const [way, setWay] = useState("");
  const go = (next: Step) => { setError(""); setStep(next); };

  if (at.do === "show") {
    return (
      <StepDialog stepKey="show" small question="고친 항목을 신청 화면에 보일까요?" sub="지금 신청하는 사람부터 새 항목으로 답합니다. 이미 받은 신청은 그대로 있습니다." busy={busy} error={error} onClose={onClose}
        secondary={{ label: "나중에", onPress: onClose }} primary={{ label: "보이기", onPress: () => void save(() => []).then((done) => { if (done) { onDone("고친 항목이 신청 화면에 보입니다."); onClose(); } }) }} />
    );
  }
  if (at.do === "remove") {
    const remove = async () => {
      if (!(await save((latest) => removeCalls(latest, at.id)))) return;
      onDone(`「${item.label}」${eulParticle(item.label)} 지웠습니다.`);
      onClose();
    };
    return (
      <StepDialog stepKey="remove" small question={`「${item.label}」${eulParticle(item.label)} 지울까요?`} sub="앞으로 신청하는 사람에게 묻지 않습니다. 이미 받은 답은 참가자 정보에 남습니다." busy={busy} error={error} onClose={onClose}
        secondary={{ label: "그대로 두기", onPress: onClose }} primary={{ label: "지우기", danger: true, onPress: () => void remove() }} />
    );
  }

  /** 한 가지를 답했다. 더하는 중이면 다음 질문으로, 고치는 중이면 바로 저장한다. */
  async function answer(patch: Partial<Question>, next: Step) {
    if (busy) return;
    const wanted = { ...item, ...patch };
    if (!editing) { setItem(wanted); go(reviewing ? "all" : next); return; }
    const saved = await save((latest) => {
      const found = latest.questions.find((one) => one.id === item.id);
      if (!found) return "다른 곳에서 이 항목을 지웠습니다. 창을 닫고 다시 확인해 주세요.";
      const moved = movedKey(item, found, patch);
      if (!moved) return [questionCall(latest, { ...found, ...patch })];
      setItem(found);
      return movedWords(moved === "label" ? found.label : moved === "options" ? found.options.join(", ") : "");
    });
    if (saved) { setItem(wanted); go("all"); onDone("", item.id); }
  }
  async function add() {
    // 응답이 끊긴 뒤 다시 눌러도 하나만 생긴다: 이미 있는 항목이면 신청 화면만 맞춘다.
    if (!(await save((latest) => (latest.questions.some((one) => one.id === item.id) ? [] : [questionCall(latest, item)])))) return;
    onDone(`「${item.label}」${eulParticle(item.label)} 추가했습니다.`, item.id);
    onClose();
  }

  const edit = (next: Step) => {
    setTyped(item.label);
    setWay("");
    setOptions(item.options.length ? item.options : ["", ""]);
    go(next);
  };
  const common = { busy, error, onClose, quit: editing ? null : item.label || typed ? QUIT_MAKING : null };
  const toAll = reviewing ? () => go("all") : undefined;
  const confirm = editing ? "바꾸기" : "다음";
  const place = (now: number) => (reviewing ? undefined : now);

  if (step === "label") {
    const label = typed.trim();
    const taken = seed.questions.some((one) => one.id !== item.id && one.label.trim() === label);
    const next = () => {
      const known = editing ? undefined : KNOWN_QUESTIONS[label];
      const { id = item.id, type } = known ?? {};
      // 소속을 이미 받고 있으면(이름만 바꿔 둔 때) 보통 항목으로 더한다.
      const patch = { label, ...(type ? { type } : {}), ...(id !== item.id && !seed.questions.some((one) => one.id === id) ? { id } : {}) };
      void answer(patch, type ? "required" : "way");
    };
    return (
      <StepDialog {...common} stepKey="label" progress={place(0.2)} question="무엇을 물어볼까요?" sub="신청하는 사람에게 이 말로 묻습니다." onBack={toAll} error={error || (taken ? "같은 이름의 항목이 이미 있습니다." : "")}
        quit={editing && label !== item.label ? QUIT_EDITING : common.quit} primary={{ label: confirm, disabled: !label || taken, onPress: next }}>
        <StepInput label="항목 이름" value={typed} maxLength={LABEL_MAX} placeholder="예: 직함" onValue={(value) => { setError(""); setTyped(value); }} />
        {editing ? null : <StepChips label="자주 받는 항목" items={CHIPS.filter((chip) => !seed.questions.some((one) => one.label.trim() === chip))} onPick={(value) => { setError(""); setTyped(value); }} />}
      </StepDialog>
    );
  }
  if (step === "way") {
    return (
      <StepDialog {...common} stepKey="way" progress={place(0.45)} question="어떻게 답하게 할까요?" sub={editing ? "이미 받은 답이 있으면 바꿀 수 없습니다." : undefined} onBack={toAll ?? (() => go("label"))}>
        {ANSWER_WAYS.map((one) => (
          <StepChoice key={one.type} title={one.title} note={one.note} go={!reviewing || one.type === "select"} selected={reviewing ? one.type === item.type : undefined} disabled={busy} data-choice={one.type}
            onPress={() => { if (one.type === "select") { setWay("select"); setOptions(item.options.length ? item.options : ["", ""]); go("options"); } else void answer({ type: one.type, options: [] }, "required"); }} />
        ))}
      </StepDialog>
    );
  }
  if (step === "options") {
    const problem = optionsProblem(options);
    const write = (index: number, value: string) => { setError(""); setOptions(options.map((option, at) => (at === index ? value : option))); };
    return (
      <StepDialog {...common} stepKey="options" progress={place(0.6)} question="보기를 적어 주세요" sub={editing && item.type === "select" ? "이미 누가 고른 보기는 지울 수 없습니다." : "신청하는 사람이 하나를 고릅니다."} onBack={way ? () => go("way") : toAll}
        error={error || (problem && tidyOptions(options).length > 1 ? problem : "")} quit={editing && options.join("\n") !== item.options.join("\n") ? QUIT_EDITING : common.quit}
        primary={{ label: confirm, disabled: Boolean(problem), onPress: () => void answer({ type: "select", options: tidyOptions(options) }, "required") }}>
        {options.map((option, index) => (
          <StepRow key={index} lead={index + 1} drop={options.length > 2 ? { label: `${index + 1}번 보기 지우기`, onPress: () => { setError(""); setOptions(options.filter((_, at) => at !== index)); } } : null}>
            <StepInput label={`${index + 1}번 보기`} look="row" value={option} maxLength={OPTION_MAX} onValue={(value) => write(index, value)} />
          </StepRow>
        ))}
        {options.length < OPTIONS_MAX ? <StepAdd onPress={() => setOptions([...options, ""])}>보기 추가</StepAdd> : null}
      </StepDialog>
    );
  }
  if (step === "required") {
    const yesNo = item.type === "checkbox";
    const pick = (required: boolean) => void answer({ required }, "all").then(() => { if (!editing) setReviewing(true); });
    return (
      <StepDialog {...common} stepKey="required" progress={place(0.8)} question={yesNo ? "「네」라고 답해야만 신청할 수 있나요?" : "꼭 답해야 하나요?"} onBack={toAll ?? (() => go(item.type === "select" ? "options" : KNOWN_QUESTIONS[item.label] ? "label" : "way"))}>
        <StepChoice title={yesNo ? "「네」라고 답해야 합니다" : "꼭 답해야 합니다"} note={yesNo ? "확인이나 동의를 꼭 받아야 할 때" : "답하지 않으면 신청할 수 없습니다"} selected={reviewing ? item.required : undefined} go={!reviewing} disabled={busy} data-choice="required" onPress={() => pick(true)} />
        <StepChoice title={yesNo ? "어느 쪽이든 괜찮습니다" : "넘어가도 됩니다"} note={yesNo ? "「네」와 「아니요」 가운데 고릅니다" : "답하지 않고도 신청할 수 있습니다"} selected={reviewing ? !item.required : undefined} go={!reviewing} disabled={busy} data-choice="optional" onPress={() => pick(false)} />
      </StepDialog>
    );
  }
  if (step === "desk") {
    return (
      <StepDialog {...common} stepKey="desk" question="입장할 때 이 답을 보여 줄까요?" sub="출입구에서 QR을 찍으면 이름 아래에 함께 보입니다." onBack={toAll}>
        <StepChoice title="보이지 않기" note="명단에서만 봅니다" selected={!item.showAtDesk} disabled={busy} data-choice="hide" onPress={() => void answer({ showAtDesk: false }, "all")} />
        <StepChoice title="입장 화면에 보이기" note="식사 종류처럼 들어올 때 확인할 것" selected={item.showAtDesk} disabled={busy} data-choice="show" onPress={() => void answer({ showAtDesk: true }, "all")} />
      </StepDialog>
    );
  }
  const lines = (
    <>
      <StepLine label="묻는 말" value={item.label} disabled={busy} onPress={() => edit("label")} />
      <StepLine label="답하는 방법" value={wayWords(item.type)} disabled={busy || fixedWay(item.id)} onPress={() => edit("way")} />
      {item.type === "select" ? <StepLine label="보기" value={item.options.join(", ")} disabled={busy} onPress={() => edit("options")} /> : null}
      <StepLine label={item.type === "checkbox" ? "꼭 「네」여야 하는지" : "꼭 답해야 하는지"} value={item.required ? "필수" : "선택"} disabled={busy} onPress={() => edit("required")} />
      <StepLine label="입장 화면" value={item.showAtDesk ? "보임" : "보이지 않음"} disabled={busy} onPress={() => edit("desk")} />
    </>
  );
  if (editing) return <StepDialog {...common} stepKey="all" question="바꿀 것을 누르세요" sub={`「${item.label}」 항목입니다.`}>{lines}</StepDialog>;
  return (
    <StepDialog {...common} stepKey="all" progress={1} question="이대로 추가할까요?" sub="바꿀 것이 있으면 누르세요." onBack={() => { setReviewing(false); go("required"); }} primary={{ label: "추가하기", onPress: () => void add() }}>
      {lines}
      {seed.taking ? <StepNote>신청을 받는 중이라 추가하면 신청 화면에 바로 보입니다.</StepNote> : null}
    </StepDialog>
  );
}
