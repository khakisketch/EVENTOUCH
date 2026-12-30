"use client";

// 템플릿 설정의 창: 줄을 누르면 문구를 보고(고치기·이걸로 보내기), 만들고, 켜고 끄고, 카카오 승인을 요청하고, 삭제한다.
// 한 화면에 하나만 묻고, 고칠 때는 고른 것 하나만 바로 저장한다.

import { useRef, useState } from "react";
import { whenWords } from "../../../../../../lib/when-words";
import { MessageIcon, TalkIcon } from "../../../../console-ui/ConsoleIcons";
import StepDialog, { QUIT_EDITING, QUIT_MAKING, type StepAction } from "../../../../console-ui/StepDialog";
import { StepAdd, StepChips, StepChoice, StepInput, StepLine, StepNote } from "../../../../console-ui/StepParts";
import EventAsk from "../../EventAsk";
import { friendlyError } from "../../live-board/live-board-model";
import { useRunCommand } from "../../live-board/use-run-command";
import type { Call } from "../../operations/gate-model";
import { movedKey, movedWords } from "../../moved-answer";
import { useEventSteps } from "../../use-event-steps";
import BodyField, { type BodyCaret } from "../shared/BodyField";
import MessageLook from "../shared/MessageLook";
import { ALIMTALK_BUTTON_LIMIT, ALIMTALK_BUTTON_TARGETS, ALIMTALK_CATEGORIES, ALIMTALK_STARTERS, TEMPLATE_VARIABLE_NAMES, alimtalkReviewView, openRevisionOf, parseTemplate, type AlimtalkStarter, type Template, type TemplateButton } from "../shared/message-model";
import { firstLine, huggedSlots, putSlot, shownBody, subjectWords } from "../shared/slot-words";
import {
  BUTTON_NAME_MAX, NAME_MAX, NOTE_MAX, SLOT_MAX, addressProblem, approvedHere, approvedOutside, askCall, beingRead, bodyProblem, canAsk, categoryWord, isKakao, newWords, removeCall, removeNotes,
  reviewAnswer, sampleValues, saveCalls, slotName, switchCall, targetWord, templateFactsOf, templateNow, wayWord, wordsOf, type TemplateFacts, type TemplateWords,
} from "./template-model";

type About = "view" | "edit" | "on" | "off" | "ask" | "remove";
export type TemplateAt = { do: "make" } | { do: About; id: string; /** 문구를 보던 창에서 이어졌다: 삭제를 물을 때 그 창으로 돌아갈 수 있다. */ viewed?: boolean };
export type Told = { ok: boolean; text: string };
type Shared = {
  eventId: string; /** 뒤의 화면이 이미 읽어 둔 템플릿. */ seed: TemplateFacts; onClose: () => void; onChanged: () => void;
  /** 끝난 일이나 안 된 까닭 한 줄. */ onTold: (told: Told) => void;
};

const GONE = "다른 곳에서 이 템플릿을 삭제했습니다. 창을 닫고 다시 확인해 주세요.";
const withTemplate = (id: string, callsOf: (template: Template) => Call[] | string) => (latest: TemplateFacts): Call[] | string => {
  const template = latest.templates.find((one) => one.id === id);
  return template ? callsOf(template) : GONE;
};

/** 받는 사람에게 보이는 모습. 카카오에서 따로 승인받은 문구의 버튼은 여기서 알 수 없다. */
function Look({ words, event, outside }: { words: Pick<TemplateWords, "name" | "channel" | "body" | "buttons">; event: TemplateFacts["event"]; outside: boolean }) {
  const filled = sampleValues(words, event);
  return <MessageLook kakao={isKakao(words)} subject={subjectWords(words.channel, words.name, words.body, filled)} body={words.body} filled={filled} buttons={outside ? [] : words.buttons} />;
}

export default function TemplateSteps({ at, canEdit, onGo, onSend, ...shared }: Shared & {
  at: TemplateAt; canEdit: boolean; /** 같은 템플릿의 다른 창으로 간다. */ onGo: (what: About) => void; /** 이걸로 보내기. */ onSend: (id: string) => void;
}) {
  // 창을 연 때의 템플릿: 삭제한 뒤 목록에서 먼저 사라져도 창의 말이 바뀌지 않는다.
  const [opened] = useState<Template | null>(() => ("id" in at ? shared.seed.templates.find((one) => one.id === at.id) ?? null : null));
  if (at.do === "make") return <Answers {...shared} opened={null} />;
  if (!opened) return <StepDialog stepKey="gone" small question="이미 없는 템플릿입니다" sub="다른 곳에서 삭제했습니다." onClose={shared.onClose} primary={{ label: "확인", onPress: shared.onClose }} />;
  const back = () => onGo("view");
  // 승인된 문구에 고쳐 둔 것이 있으면 그것을 이어서 고친다.
  if (at.do === "edit") return <Answers {...shared} opened={openRevisionOf(shared.seed.templates, opened) ?? opened} onBack={back} />;
  if (at.do === "ask") return <Answers {...shared} opened={opened} asking onBack={back} />;
  if (at.do === "view") return <View {...shared} template={shared.seed.templates.find((one) => one.id === opened.id) ?? opened} canEdit={canEdit} onGo={onGo} onSend={onSend} />;
  const name = `〈${opened.name}〉`;
  const ask = { ...shared, parse: templateFactsOf, review: true, no: "그대로 두기", onDone: (text: string) => shared.onTold({ ok: true, text }) };
  if (at.do === "remove") {
    return (
      <EventAsk {...ask} danger yes="삭제" question={`${name} 템플릿을 삭제할까요?`} sub="되돌릴 수 없습니다. 보낸 내역과 이미 해 둔 예약은 그대로 남습니다." notes={removeNotes(shared.seed.templates, opened)} done={`${name} 템플릿을 삭제했습니다.`} onBack={at.viewed ? back : undefined}
        calls={(latest) => { const now = latest.templates.find((one) => one.id === opened.id); return now ? [removeCall(now)] : []; }} />
    );
  }
  const on = at.do === "on";
  return (
    <EventAsk {...ask} yes={on ? "켜기" : "끄기"} question={`${name} 템플릿을 ${on ? "켤까요?" : "끌까요?"}`} done={`${name} 템플릿을 ${on ? "켰습니다." : "껐습니다."}`}
      sub={on ? "「메시지 보내기」에서 다시 고를 수 있습니다." : "「메시지 보내기」에서 고를 수 없게 됩니다. 이미 해 둔 예약은 그대로 나갑니다."}
      calls={withTemplate(opened.id, (latest) => (latest.archived === !on ? [] : [switchCall(latest, on)]))} />
  );
}

/** 줄을 누르면 뜨는 창: 받는 사람에게 보이는 모습과, 지금 할 일 하나. */
function View({ template, canEdit, onGo, onSend, eventId, seed, onClose, onChanged, onTold }: Shared & { template: Template; canEdit: boolean; onGo: (what: About) => void; onSend: (id: string) => void }) {
  const send = useRunCommand(eventId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { main, sub, reason } = templateNow(template, seed.templates);
  async function check() {
    setBusy(true); setError("");
    const outcome = await send("template.review-check", { id: template.id });
    setBusy(false);
    if (!outcome.ok) { setError(friendlyError(outcome.status, outcome.code, outcome.message)); return; }
    onTold(reviewAnswer(parseTemplate(outcome.data.template), false));
    onChanged(); onClose();
  }
  const actions: Record<"send" | "check" | "ask" | "edit", StepAction> = { edit: { label: "고치기", onPress: () => onGo("edit") }, send: { label: "이걸로 보내기", onPress: () => onSend(template.id) }, check: { label: "승인 확인", onPress: () => void check() }, ask: { label: "승인 요청", onPress: () => onGo("ask") } };
  return (
    <StepDialog stepKey="view" question={template.name} sub={sub || undefined} busy={busy} error={error} onClose={onClose} primary={canEdit && main ? actions[main] : undefined}
      secondary={canEdit && main ? actions[main === "edit" ? "ask" : "edit"] : undefined} link={canEdit ? { label: "템플릿 삭제", onPress: () => onGo("remove") } : undefined}>
      {reason ? <StepNote>{`까닭: ${reason}`}</StepNote> : null}
      <Look words={template} event={seed.event} outside={approvedOutside(template)} />
    </StepDialog>
  );
}

type Step = "way" | "start" | "id" | "name" | "body" | "slot" | "buttons" | "target" | "address" | "label" | "kind" | "note" | "all" | "ask";
const TARGET_NOTES: Record<TemplateButton["target"], string> = { TICKET: "받는 사람의 입장 QR이 열립니다", HOME: "모바일 티켓·행사 안내·공지사항·프로그램", GUIDE: "날짜·장소와 일정이 열립니다", URL: "직접 적은 주소가 열립니다" };
const BUTTON_NAMES: Record<TemplateButton["target"], readonly string[]> = { TICKET: ["입장 QR코드", "내 티켓"], HOME: ["참여 플랫폼", "행사 홈"], GUIDE: ["행사 안내", "오시는 길"], URL: ["자세히 보기", "설문 참여"] };

/** 새 템플릿 = 차례로 묻고 확인. 고치기 = 바꿀 것을 누르기. asking = 승인 요청만 묻기. */
function Answers({ eventId, seed, opened, asking = false, onClose, onChanged, onTold, onBack }: Shared & { opened: Template | null; asking?: boolean; /** 문구를 보던 창으로 돌아간다. */ onBack?: () => void }) {
  const { facts, busy, error, setError, run } = useEventSteps(eventId, templateFactsOf, onChanged, seed, true);
  const { templates, event } = facts ?? seed;
  const editing = opened !== null;
  // 지금 고치는(또는 방금 저장한) 템플릿. 승인된 문구를 바꾸면 그때부터는 따로 저장된 고친 문구다.
  const [held, setHeld] = useState<Template | null>(opened);
  const template = held ? templates.find((one) => one.id === held.id) ?? held : null;
  const [made, setMade] = useState<TemplateWords>(() => newWords(""));
  const now = template ? wordsOf(template) : made;
  const kakao = isKakao(now);
  // 새로 만들 때 「이미 승인받은 문구」를 골랐다.
  const [given, setGiven] = useState(false);
  const outside = kakao && (template ? approvedOutside(template) : given);
  const reading = template !== null && beingRead(template);
  const again = template !== null && approvedHere(template);

  const [step, setStep] = useState<Step>(asking ? "ask" : editing ? "all" : "way");
  // 「이대로 저장할까요?」까지 온 뒤에 하나만 고치면 그 목록으로 돌아간다.
  const [reviewing, setReviewing] = useState(editing);
  // 지금 화면에서 적고 있는 값. word는 내용이나 버튼 안에서 한 번 더 묻는 것.
  const [typed, setTyped] = useState("");
  const [word, setWord] = useState("");
  const [button, setButton] = useState<TemplateButton & { nth: number }>({ nth: 0, name: "", target: "TICKET" });
  /** 내용 칸의 커서 자리: 칸의 이름을 묻고 돌아와도 떠날 때의 자리에 넣는다. */
  const caret = useRef<BodyCaret | null>(null);

  const order: Step[] = ["way", ...(kakao ? ["start" as const] : []), ...(outside ? ["id" as const] : []), "name", "body", ...(kakao && !outside ? ["buttons" as const, "kind" as const] : []), "all"];
  /** 한 번 더 묻는 것은 그것이 들어갈 질문의 자리에서 센다. */
  const place = order.indexOf(step === "slot" ? "body" : step === "target" || step === "address" || step === "label" ? "buttons" : step);
  /** 「이대로 저장할까요?」 바로 앞의 질문. */
  const before = useRef<Step>("body");

  function go(next: Step) {
    setError("");
    if (next === "name") setTyped(now.name);
    if (next === "note") setTyped(now.description);
    if (next === "id") setTyped(now.solapiTemplateId);
    if (next === "body") { setTyped(now.body); caret.current = null; }
    if (next === "all") { if (!reviewing) before.current = step; setReviewing(true); }
    setStep(next);
  }
  /** 고치는 중이면 바로 저장한다. 새로 만드는 중이면 답을 들고 다음으로 간다. */
  async function answer(patch: Partial<TemplateWords>, to?: Step) {
    if (busy) return;
    if (!template) { setMade({ ...made, ...patch }); go(to ?? (reviewing ? "all" : after(patch))); return; }
    const done = await run(withTemplate(template.id, (latest) => {
      const words = wordsOf(latest), moved = movedKey(now, words, patch);
      return moved ? movedWords(moved === "name" ? words.name : moved === "description" ? words.description : moved === "body" ? firstLine(words.body) : "") : saveCalls(latest, { ...words, ...patch });
    }));
    if (!done) return;
    setHeld(parseTemplate(done.data.template) ?? held);
    go(to ?? "all");
  }
  /** 새로 만들 때의 다음 질문. 방금 고른 보내는 방법에 따라 달라진다. */
  const after = (patch: Partial<TemplateWords>): Step => (patch.channel ? (patch.channel === "ALIMTALK" ? "start" : "name") : order[place + 1]);
  function begin(starter: AlimtalkStarter) {
    setGiven(false);
    setMade({ ...made, name: starter.name, category: starter.category, body: starter.body, buttons: starter.buttons.map((one) => ({ ...one })), solapiTemplateId: "" });
    go("all");
  }
  async function save() {
    const done = await run(() => saveCalls(null, { ...made, solapiTemplateId: outside ? made.solapiTemplateId : "" }));
    if (!done) return;
    const saved = parseTemplate(done.data.template);
    if (saved && canAsk(saved)) { setHeld(saved); setStep("ask"); return; }
    onTold({ ok: true, text: `〈${made.name}〉 템플릿을 저장했습니다. 이제 「메시지 보내기」에서 고를 수 있습니다.` });
    onClose();
  }
  async function askKakao(target: Template) {
    const done = await run(withTemplate(target.id, (latest) => (canAsk(latest) ? [askCall(latest)] : [])));
    if (!done) return;
    onTold(reviewAnswer(parseTemplate(done.data.template) ?? done.facts.templates.find((one) => one.id === target.id) ?? null, true));
    onClose();
  }
  /** 직접 채울 칸을 떠날 때의 커서 자리에 넣고 내용으로 돌아간다. */
  function insert(name: string) {
    const hugged = caret.current?.hugged ?? huggedSlots(typed);
    const end = shownBody(typed, hugged).length;
    const put = putSlot(typed, name, caret.current?.at ?? [end, end], hugged);
    caret.current = { at: [put.caret, put.caret], hugged };
    setTyped(put.body); setError(""); setStep("body");
  }

  const stored = step === "name" ? now.name : step === "note" ? now.description : step === "id" ? now.solapiTemplateId : step === "body" || step === "slot" ? now.body : typed;
  const changed = typed.trim() !== stored.trim();
  const back = reviewing ? () => go("all") : place > 0 ? () => go(order[place - 1]) : undefined;
  const common = {
    busy, error, onClose, onBack: back, progress: reviewing || place < 0 ? undefined : (place + 1) / order.length,
    quit: editing ? (changed ? QUIT_EDITING : null) : made.name || made.body || made.solapiTemplateId || typed.trim() ? QUIT_MAKING : null,
  };
  const write = (value: string) => { setError(""); setTyped(value); };
  const writeWord = (value: string) => { setError(""); setWord(value); };
  const next = (onPress: () => void, disabled = false): StepAction => ({ label: editing ? "바꾸기" : "다음", onPress, disabled });

  if (step === "ask" && template) {
    const later = () => { if (!editing) onTold({ ok: true, text: `〈${template.name}〉 템플릿을 저장했습니다. 카카오 승인을 받으면 보낼 수 있습니다.` }); onClose(); };
    return (
      <StepDialog stepKey="ask" question="카카오에 승인을 요청할까요?" sub={`〈${template.name}〉 문구입니다. 카카오가 승인해야 알림톡으로 보낼 수 있습니다.`} busy={busy} error={error} onClose={later}
        onBack={asking ? onBack : editing ? () => go("all") : undefined} secondary={{ label: "나중에", onPress: later }} primary={{ label: "승인 요청", onPress: () => void askKakao(template) }}>
        <Look words={now} event={event} outside={outside} />
        <StepNote>결과가 나올 때까지 이 문구는 바꿀 수 없습니다. 참가자에게는 아무것도 보내지 않습니다.</StepNote>
      </StepDialog>
    );
  }
  if (step === "way") {
    const pick = (channel: string) => void answer({ channel: channel === "SMS" && now.channel && !kakao ? now.channel : channel });
    return (
      <StepDialog {...common} stepKey="way" question="무엇으로 보낼 템플릿인가요?">
        <StepChoice title="문자" note="저장하면 바로 쓸 수 있습니다" icon={<MessageIcon />} tone="info" selected={now.channel ? !kakao : undefined} go={!reviewing} disabled={busy} data-choice="SMS" onPress={() => pick("SMS")} />
        <StepChoice title="카카오 알림톡" note="카카오가 승인한 문구만 보낼 수 있습니다" icon={<TalkIcon />} tone="kakao" selected={now.channel ? kakao : undefined} go={!reviewing} disabled={busy} data-choice="ALIMTALK" onPress={() => pick("ALIMTALK")} />
      </StepDialog>
    );
  }
  if (step === "start") {
    return (
      <StepDialog {...common} stepKey="start" question="어떤 문구로 시작할까요?" sub="고른 뒤에 모두 바꿀 수 있습니다.">
        {ALIMTALK_STARTERS.map((starter) => <StepChoice key={starter.key} title={starter.name} note={starter.hint} go data-choice={starter.key} onPress={() => begin(starter)} />)}
        <StepChoice title="빈칸에서 시작" note="문구를 직접 씁니다" go data-choice="blank" onPress={() => { setGiven(false); go("name"); }} />
        <StepChoice title="이미 승인받은 문구" note="카카오에서 받은 템플릿 ID가 있을 때" go data-choice="given" onPress={() => { setGiven(true); go("id"); }} />
      </StepDialog>
    );
  }
  if (step === "id") {
    return (
      <StepDialog {...common} stepKey="id" question="카카오에서 받은 템플릿 ID가 무엇인가요?" sub="승인받은 문구의 ID를 그대로 적어 주세요." primary={next(() => void answer({ solapiTemplateId: typed.trim() }), !typed.trim())}>
        <StepInput label="승인받은 템플릿 ID" value={typed} maxLength={120} autoCapitalize="off" spellCheck={false} onValue={write} />
      </StepDialog>
    );
  }
  if (step === "name") {
    return (
      <StepDialog {...common} stepKey="name" question="템플릿 이름이 무엇인가요?" sub="「메시지 보내기」에서 이 이름으로 고릅니다." primary={next(() => void answer({ name: typed.trim() }), !typed.trim())}>
        <StepInput label="템플릿 이름" value={typed} maxLength={NAME_MAX} placeholder="예: 입장 전날 안내" onValue={write} />
      </StepDialog>
    );
  }
  if (step === "note") {
    return (
      <StepDialog {...common} stepKey="note" question="메모를 남길까요?" sub="목록에서 이름 아래에 보입니다. 받는 사람에게는 나가지 않습니다." primary={next(() => void answer({ description: typed.trim() }, "all"))}>
        <StepInput label="메모" value={typed} maxLength={NOTE_MAX} placeholder="예: 전날 저녁에 보내는 안내" onValue={write} />
      </StepDialog>
    );
  }
  if (step === "body") {
    const problem = bodyProblem(now.channel, typed);
    return (
      <StepDialog {...common} stepKey="body" question={outside ? "승인받은 문구가 무엇인가요?" : "어떤 내용을 보낼까요?"} error={error || problem} primary={next(() => void answer({ body: typed.trim() }), !typed.trim() || problem !== "")}
        sub={outside ? "카카오에서 승인받은 그대로 적어 주세요." : undefined}
        link={kakao ? { label: "보낼 때 직접 채울 칸 넣기", onPress: () => { setError(""); setWord(""); setStep("slot"); } } : undefined}>
        <BodyField value={typed} slots={TEMPLATE_VARIABLE_NAMES} placeholder="예: 안녕하세요. 내일 행사장에서 뵙겠습니다." disabled={busy} caret={caret} onValue={write} />
      </StepDialog>
    );
  }
  if (step === "slot") {
    const name = slotName(word);
    return (
      <StepDialog {...common} stepKey="slot" question="칸의 이름이 무엇인가요?" sub="보낼 때마다 이 칸에 넣을 말을 묻습니다. 다르게 적어도 다시 승인받지 않습니다." onBack={() => setStep("body")}
        primary={{ label: "문구에 넣기", disabled: !name, onPress: () => insert(name) }}>
        <StepInput label="칸의 이름" value={word} maxLength={SLOT_MAX + 4} placeholder="예: 준비물" onValue={writeWord} />
      </StepDialog>
    );
  }
  if (step === "buttons") {
    const open = (nth: number, one?: TemplateButton) => { setError(""); setButton(one ? { ...one, nth } : { nth, name: "", target: "TICKET" }); setStep("target"); };
    return (
      <StepDialog {...common} stepKey="buttons" question={now.buttons.length ? "버튼을 더 넣을까요?" : "아래에 버튼을 넣을까요?"} sub={`누르면 휴대폰에서 화면이 열립니다. 없어도 되고, ${ALIMTALK_BUTTON_LIMIT}개까지 넣을 수 있습니다.`}
        primary={editing ? undefined : next(() => go(reviewing ? "all" : "kind"))}>
        {now.buttons.map((one, nth) => <StepLine key={nth} label={targetWord(one)} value={one.name} disabled={busy} onPress={() => open(nth, one)} />)}
        {now.buttons.length < ALIMTALK_BUTTON_LIMIT ? <StepAdd disabled={busy} onPress={() => open(now.buttons.length)}>버튼 추가</StepAdd> : null}
      </StepDialog>
    );
  }
  if (step === "target" || step === "address" || step === "label") {
    const old = button.nth < now.buttons.length;
    if (step === "target") {
      return (
        <StepDialog {...common} stepKey="target" question="버튼을 누르면 무엇이 열리나요?" onBack={() => go("buttons")} link={old ? { label: "이 버튼 빼기", onPress: () => void answer({ buttons: now.buttons.filter((_one, nth) => nth !== button.nth) }, "buttons") } : undefined}>
          {ALIMTALK_BUTTON_TARGETS.map((one) => (
            <StepChoice key={one.value} title={one.value === "URL" ? "다른 주소" : one.label} note={TARGET_NOTES[one.value]} selected={old ? button.target === one.value : undefined} go disabled={busy} data-choice={one.value}
              onPress={() => { setError(""); setButton({ ...button, target: one.value }); setWord(one.value === "URL" ? button.url ?? "" : button.name); setStep(one.value === "URL" ? "address" : "label"); }} />
          ))}
        </StepDialog>
      );
    }
    if (step === "address") {
      const check = () => { const problem = addressProblem(word.trim()); if (problem) { setError(problem); return; } setButton({ ...button, url: word.trim() }); setWord(button.name); setStep("label"); };
      return (
        <StepDialog {...common} stepKey="address" question="어떤 주소를 열까요?" sub="https://로 시작하는 전체 주소를 적어 주세요." onBack={() => { setError(""); setStep("target"); }} primary={{ label: "다음", disabled: !word.trim(), onPress: check }}>
          <StepInput label="버튼이 여는 주소" type="url" inputMode="url" value={word} maxLength={500} placeholder="https://" onValue={writeWord} />
        </StepDialog>
      );
    }
    const done: TemplateButton = { name: word.trim(), target: button.target, ...(button.target === "URL" ? { url: button.url } : {}) };
    const buttons = old ? now.buttons.map((one, nth) => (nth === button.nth ? done : one)) : [...now.buttons, done];
    return (
      <StepDialog {...common} stepKey="label" question="버튼에 뭐라고 적을까요?" sub={`${BUTTON_NAME_MAX}자까지 적을 수 있습니다.`} onBack={() => { setError(""); if (button.target === "URL") setWord(button.url ?? ""); setStep(button.target === "URL" ? "address" : "target"); }}
        primary={{ label: old ? "바꾸기" : "넣기", disabled: !done.name || /[{}]/.test(done.name), onPress: () => void answer({ buttons }, "buttons") }}>
        <StepInput label="버튼 이름" value={word} maxLength={BUTTON_NAME_MAX} placeholder={`예: ${BUTTON_NAMES[button.target][0]}`} onValue={writeWord} />
        <StepChips label="자주 쓰는 이름" items={BUTTON_NAMES[button.target]} onPick={writeWord} />
      </StepDialog>
    );
  }
  if (step === "kind") {
    return (
      <StepDialog {...common} stepKey="kind" question="어떤 안내인가요?" sub="카카오가 문구를 확인할 때 봅니다.">
        {ALIMTALK_CATEGORIES.map((one) => <StepChoice key={one.value} title={one.label} selected={now.category ? now.category === one.value : undefined} disabled={busy} data-choice={one.value} onPress={() => void answer({ category: one.value })} />)}
      </StepDialog>
    );
  }

  const lines = (
    <>
      <StepLine label="보내는 방법" value={wayWord(now.channel)} disabled={busy || reading || again || Boolean(template?.replaces)} onPress={() => go("way")} />
      <StepLine label="이름" value={now.name} disabled={busy} onPress={() => go("name")} />
      <StepLine label="내용" value={firstLine(now.body)} disabled={busy || reading} onPress={() => go("body")} />
      {kakao && !outside ? <StepLine label="버튼" value={now.buttons.length ? now.buttons.map((one) => one.name).join(" · ") : "없음"} disabled={busy || reading} onPress={() => go("buttons")} /> : null}
      {kakao && !outside ? <StepLine label="안내 종류" value={categoryWord(now.category)} disabled={busy || reading} onPress={() => go("kind")} /> : null}
      {outside || (editing && kakao && !again && !reading && !template?.replaces) ? <StepLine label="승인받은 템플릿 ID" value={now.solapiTemplateId || "없음"} disabled={busy} onPress={() => go("id")} /> : null}
      <StepLine label="메모" value={now.description || "없음"} disabled={busy} onPress={() => go("note")} />
    </>
  );
  if (editing && template) {
    const original = template.replaces ? templates.find((one) => one.id === template.replaces) : undefined;
    const view = kakao ? alimtalkReviewView(template) : null;
    const decided = again && template.review ? whenWords(template.review.decidedAt) : "";
    return (
      <StepDialog {...common} stepKey="all" question="바꿀 것을 누르세요" onBack={onBack} primary={canAsk(template) ? { label: "승인 요청", onPress: () => { setError(""); setStep("ask"); } } : undefined}
        sub={original ? `〈${original.name}〉의 고친 문구입니다. 승인되면 이 문구로 바뀝니다.` : `〈${template.name}〉 템플릿입니다.${view ? ` ${decided ? `${decided}에 승인됐습니다.` : `${view.label}.`}` : ""}`}>
        {view?.tone === "danger" && template.review?.reason ? <StepNote>{`카카오의 답: ${template.review.reason}`}</StepNote> : null}
        {lines}
        {reading ? <StepNote>카카오가 확인하고 있어 문구와 버튼은 아직 바꿀 수 없습니다. 결과가 나오면 저절로 표시됩니다.</StepNote>
          : again ? <StepNote>문구나 버튼을 바꾸면 카카오 승인을 다시 받습니다. 승인될 때까지는 지금 문구로 계속 보낼 수 있습니다.</StepNote> : null}
        <Look words={now} event={event} outside={outside} />
      </StepDialog>
    );
  }
  return (
    <StepDialog {...common} stepKey="all" progress={1} question="이대로 저장할까요?" sub="바꿀 것이 있으면 누르세요." onBack={() => { setReviewing(false); go(before.current); }}
      primary={{ label: "저장하기", disabled: !now.name || !now.body || bodyProblem(now.channel, now.body) !== "", onPress: () => void save() }}>
      {lines}
      <Look words={now} event={event} outside={outside} />
    </StepDialog>
  );
}
