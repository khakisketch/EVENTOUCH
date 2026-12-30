"use client";

// 「메시지 보내기」: 한 화면에 하나만 묻는 가운데 팝업(owner 2026-12-30, 시안 1안). 무엇으로 → 어떤 내용 → 누구에게 → 언제 → 마지막 확인.
// 「이 내용으로 새로 보내기」와 예약 고치기도 이 창이 맡는다. 답·차례·막는 까닭은 send-model이 갖고, 여기는 그리기와 보내기만 한다.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { confirmsCharsetReviewedMessageCreate } from "../../../../../../lib/operator-context";
import { manageOperatorReceipt } from "../../../../../../lib/operator-receipts";
import { randomCommandId } from "../../../../../../lib/command-id";
import { fitImage } from "../../../../../../lib/image-fit";
import { eulParticle } from "../../../../../../lib/korean-particle.cjs";
import { callerWords } from "../../../../../../lib/phone-words";
import { useSafePost, type RunOutcome } from "../../../../../../lib/use-safe-post";
import {
  CalendarClockIcon, CheckIcon, EnterIcon, GiftIcon, HeartIcon, ImageIcon, InfoRoundIcon, MessageIcon, PencilIcon, PinIcon, QrIcon, SendIcon, TalkIcon,
} from "../../../../console-ui/ConsoleIcons";
import FindField from "../../../../console-ui/FindField";
import StepDialog, { QUIT_UNSURE, type StepAction, type StepQuit } from "../../../../console-ui/StepDialog";
import { StepChips, StepChoice, StepInput, StepLine, StepNote } from "../../../../console-ui/StepParts";
import { eventFileUrl, uploadEventFile } from "../../event-files";
import { friendlyError } from "../../live-board/live-board-model";
import { useMore } from "../../use-more";
import { EVENT_OFFSET_CHOICES, MMS_IMAGE_MAX_BYTES, MMS_IMAGE_WITHIN, asRecord, eventRelativeSchedule, formatWhenShort, koreaToday, maskPhone, parseCampaign, participantStatusLabel, recipientEligible, type Campaign, type Participant, type Template } from "../shared/message-model";
import BodyField from "../shared/BodyField";
import MessageLook from "../shared/MessageLook";
import { sentAnswer } from "../shared/sent-model";
import { settleReceipt } from "../shared/use-campaign-work";
import { firstLine, subjectWords, textProblem } from "../shared/slot-words";
import {
  KEPT, NO_CHANNEL, OWN, anchorWords, answersKey, audience, canFix, choicesFor, copyStart, dropLetters, editAnswers, emptyAnswers, eventWhenLabel, hasOddLetters, isPast, keepDrafts, lengthWords, lookValues, namesText, noKakaoChannel, pendingWarn, pickedDate, plainTitle, reservedAt,
  sendChannel, sendFields, sendMode, sendPayload, sendPeople, sendSteps, sendStop, sendTitle, sendWarns, takeTemplate, takeWay, templateHint, waitingWords, wayWords, whenText, whoText, type SendAnswers, type SendFacts, type SendPhoto, type SendStart, type SendStep, type SendStop, type SendWay,
} from "./send-model";
import styles from "./send-steps.module.css";

type At = SendStep | "fix" | "done";
const PEOPLE_PAGE = 50;
const FIELD_MAX = 100;
const GROUPS_MAX = 8;

const QUIT_WRITING: StepQuit = { question: "그만 쓸까요?", sub: "고르고 적은 내용은 저장되지 않습니다.", stay: "계속 쓰기", leave: "그만 쓰기" };
const QUIT_CHANGING: StepQuit = { question: "그만 고칠까요?", sub: "바꾼 것은 저장되지 않고, 예약은 그대로 남습니다.", stay: "계속 고치기", leave: "그만 고치기" };
const QUIT_CANCELLED: StepQuit = { question: "새로 예약하지 않고 닫을까요?", sub: "앞의 예약은 이미 취소됐습니다. 닫으면 이 메시지는 나가지 않습니다.", stay: "계속하기", leave: "닫기" };
const QUIT_SENT: StepQuit = { ...QUIT_UNSURE, sub: "이미 나갔을 수 있습니다. 닫아도 보낸 것은 취소되지 않습니다. 결과는 「보낸 내역」에서 볼 수 있습니다." };
const UNSURE_SEND = "보냈는지 확인하지 못했습니다. 「다시 시도」를 누르면 같은 요청만 다시 보내고, 두 번 나가지 않습니다.";
const UNSURE_CANCEL = "앞의 예약을 취소했는지 확인하지 못했습니다. 「다시 시도」를 눌러 주세요.";
const NO_SENDER = "발송 연결이 없어 지금은 보낼 수 없습니다";
/** 마지막 확인에 온 뒤 행사를 새로 읽는 데 기다리는 시간. 더 걸리면 보이는 대로 보내고, 서버가 다시 확인한다. */
const READ_WAIT_MS = 4000;

const TEMPLATE_ICONS: Record<string, ReactNode> = { "basic-reminder": <CalendarClockIcon />, "basic-entry": <EnterIcon />, "basic-change": <PinIcon />, "basic-winner": <GiftIcon />, "basic-thanks": <HeartIcon /> };
/** 문구의 아이콘. 템플릿 설정의 줄과 같다. */
export function templateIcon(template: Pick<Template, "id" | "channel" | "buttons">): ReactNode {
  if (template.channel === "ALIMTALK") return template.buttons.some((button) => button.target === "TICKET") ? <QrIcon /> : <InfoRoundIcon />;
  return TEMPLATE_ICONS[template.id] ?? <MessageIcon />;
}

function begin(start: SendStart, facts: SendFacts, campaigns: readonly Campaign[], nowMs: number): { answers: SendAnswers; at: At; note?: string } {
  const saved = "id" in start && start.kind !== "template" ? campaigns.find((item) => item.id === start.id) : undefined;
  if (start.kind === "people") return { answers: { ...emptyAnswers(), who: "pick", ids: start.ids }, at: "way" };
  if (start.kind === "copy" && saved) { const { answers, step, note } = copyStart(saved, facts); return { answers, at: step, note }; }
  if (start.kind === "edit" && saved) {
    const answers = editAnswers(saved, facts);
    return { answers, at: start.step === "fix" ? fixStart(answers, facts) : start.step, note: answers.body !== saved.body ? "예약한 뒤에 승인받은 문구가 바뀌었습니다. 지금 문구로 나갑니다." : "" };
  }
  const template = start.kind === "template" ? facts.templates.find((item) => item.id === start.id) : undefined;
  if (!template) return { answers: emptyAnswers(), at: "way" };
  const way: SendWay = template.channel === "ALIMTALK" ? "ALIMTALK" : "SMS";
  if (template.archived || waitingWords(template)) return { answers: { ...emptyAnswers(), way }, at: "what" };
  const answers = takeTemplate({ ...emptyAnswers(), way }, template, facts, nowMs);
  const steps = sendSteps(answers, facts);
  return { answers, at: steps[steps.indexOf("what") + 1] };
}

/** 내용을 고칠 곳이 하나뿐이면 바로 그 질문, 여럿이면 「바꿀 것을 누르세요」. 사진은 글을 쓰는 창에서 함께 고친다. */
function fixStart(answers: SendAnswers, facts: SendFacts): At {
  const fields = sendFields(answers, facts);
  if (answers.way === "ALIMTALK") return fields.length === 1 ? `field:${fields[0].name}` : "fix";
  return fields.length ? "fix" : "text";
}

export default function SendSteps({ eventId, facts, campaigns, start, clock, locked, onClose, onBack, onSent, onRefresh, onConnect, onTemplates, onRoster }: {
  eventId: string;
  facts: SendFacts;
  campaigns: readonly Campaign[];
  start: SendStart;
  /** 서버 시계로 지금. */
  clock: () => number;
  /** 지금 보낼 수 없는 까닭(보관한 행사, 앞서 보낸 요청 확인 중). mine = 이 창이 보낸 요청인지. */
  locked: (mine: (commandId: string) => boolean) => string;
  /** sent = 이 창에서 보냈거나 예약한 메시지. look = 그 메시지의 창을 바로 연다. unsure = 처리됐는지 모르는 채 닫는다. */
  onClose: (sent?: { id: string; look?: boolean; unsure?: boolean }) => void;
  /** 예약 고치기: 바꾼 것 없이 돌아간다. */
  onBack?: () => void;
  onSent: (campaign: Campaign) => void;
  /** 행사를 다시 읽는다. 읽지 못했으면 false. */
  onRefresh: () => Promise<boolean>;
  /** 발송 연결을 하러 간다. */
  onConnect: () => void;
  onTemplates: () => void;
  onRoster: () => void;
}) {
  const { post, sent: mine } = useSafePost();
  const [first] = useState(() => begin(start, facts, campaigns, clock()));
  const [answers, setAnswers] = useState<SendAnswers>(first.answers);
  // 지나온 질문. 마지막이 지금 질문이다.
  const [trail, setTrail] = useState<readonly At[]>([first.at]);
  const at = trail[trail.length - 1];
  const editing = start.kind === "edit" ? start.id : "";
  /** 마지막 확인(또는 예약)에서 하나만 고치는 중: 답하면 확인으로 돌아가고, 뒤로 가면 고치기 전 답으로 돌아간다. */
  const [mending, setMending] = useState<{ from: number; kept: SendAnswers } | null>(editing ? { from: 0, kept: first.answers } : null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  /** 결과를 모르는 요청: 답을 모두 잠그고 같은 것만 다시 보낸다. */
  const [frozen, setFrozen] = useState<{ payload: Record<string, unknown>; people: readonly Participant[] } | null>(null);
  const [unsureCancel, setUnsureCancel] = useState(false);
  /** 결과를 모르는 요청의 번호. 이 창이 열려 있는 동안은 이 창에서 다시 시도한다(화면 위 「처리 결과 확인」과 겹치지 않게). */
  const [unanswered, setUnanswered] = useState("");
  useEffect(() => (unanswered ? manageOperatorReceipt(unanswered) : undefined), [unanswered]);
  /** 예약 고치기에서 앞의 예약을 이미 취소했다. */
  const [cancelled, setCancelled] = useState(false);
  const [done, setDone] = useState<Campaign | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const handed = start.kind === "people";
  const now = clock();
  const people = frozen?.people ?? sendPeople(answers, facts.participants);
  const mode = sendMode(answers, facts);
  const path = (next: SendAnswers) => sendSteps(next, facts).filter((step) => !(handed && (step === "who" || step === "people")));
  const [original] = useState(() => (start.kind === "edit" && !start.renew ? answersKey(first.answers, facts, sendPeople(first.answers, facts.participants)) : ""));

  // 마지막 확인에 오면 명단을 한 번 새로 읽는다: 그사이 신청한 사람까지 맞는 수를 보고 누른다.
  const refresh = useRef(onRefresh);
  useEffect(() => { refresh.current = onRefresh; });
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (at !== "ok") return;
    let here = true;
    const read = () => { window.clearTimeout(late); if (here) setReading(false); };
    const late = window.setTimeout(read, READ_WAIT_MS);
    setReading(true);
    void refresh.current().then(read, read);
    return () => { here = false; window.clearTimeout(late); };
  }, [at]);

  const push = (step: At) => { setError(""); setTrail([...trail, step]); };
  const leave = () => { if (editing && onBack && !cancelled) onBack(); else onClose(frozen ? { id: unanswered, unsure: true } : undefined); };
  function back() {
    setError("");
    let way = answers.way;
    if (mending && trail.length === mending.from + 1) {
      if (!mending.from) { onBack?.(); return; }
      setAnswers(mending.kept); setMending(null); way = mending.kept.way;
    }
    // 사진을 빼서 「문자」가 됐으면 「사진을 골라 주세요」로는 돌아가지 않는다.
    setTrail(trail.slice(0, trail.at(-2) === "photo" && way !== "MMS" ? -2 : -1));
  }
  /** 하나를 고쳤다: 마지막 확인으로 돌아간다. 예약에서 바뀐 것이 없으면 예약 창으로 돌아간다. */
  function settle(next: SendAnswers) {
    const rest = mending ? trail.slice(0, mending.from) : trail;
    if (editing && !cancelled && !rest.length && answersKey(next, facts, sendPeople(next, facts.participants)) === original) { onBack?.(); return; }
    setMending(null);
    setTrail(rest.length ? rest : ["ok"]);
  }
  /** 답 하나를 받고 다음 질문으로 간다. */
  function answer(patch: Partial<SendAnswers>, from: SendStep) {
    const next = { ...answers, ...patch };
    setAnswers(next); setTouched(true); setError("");
    if (!mending) { const steps = path(next); push(steps[steps.indexOf(from) + 1] ?? "ok"); return; }
    const empty = sendFields(next, facts).find((field) => !field.value.trim());
    const more: SendStep | undefined = from === "who" && next.who === "pick" ? "people" : from === "when" && next.when === "date" ? "date"
      : from === "what" && next.write ? "text" : (from === "what" || from === "text" || from.startsWith("field:")) && empty ? `field:${empty.name}` : undefined;
    if (more) push(more); else settle(next);
  }
  const change = (patch: Partial<SendAnswers>) => { setAnswers((current) => ({ ...current, ...patch })); setTouched(true); setError(""); };
  const mend = (step: At) => { setMending({ from: trail.length, kept: answers }); push(step); };

  // ───────── 보내기 ─────────
  const command = (name: string, payload: Record<string, unknown>, confirms: (data: Record<string, unknown>, id: string) => boolean): Promise<RunOutcome> =>
    post(`/api/events/${encodeURIComponent(eventId)}/commands`, (commandId) => ({ commandId, command: name, payload }), confirms);
  /** 처리됐거나 확실히 거절됐다. 서버는 다른 것을 보기 전에 앞선 처리 기록부터 본다. */
  const settled = ({ commandId }: RunOutcome) => { setUnanswered(""); if (commandId) void settleReceipt(commandId); };

  async function send() {
    if (busy) return;
    const asked = frozen ?? { payload: sendPayload(answers, facts, people), people };
    setBusy("send"); setError("");
    try {
      // 도중에 화면을 떠나도 끝까지 한다: 앞의 예약만 취소되고 새 예약이 없는 채로 남지 않게.
      if (editing && !cancelled) {
        const undone = await command("message.cancel", { id: editing }, (data) => { const message = asRecord(data.message); return message?.id === editing && message.status === "CANCELLED"; });
        if (!undone.ok) {
          setUnsureCancel(undone.uncertain);
          if (undone.uncertain) setUnanswered(undone.commandId ?? ""); else settled(undone);
          setError(undone.uncertain ? UNSURE_CANCEL : friendlyError(undone.status, undone.code, undone.message));
          void onRefresh();
          return;
        }
        setUnsureCancel(false); setCancelled(true); settled(undone);
        if (asRecord(undone.data.message)?.reservationReloadSafe !== true) {
          setError("앞의 예약이 이미 나갔을 수 있어 새로 보내지 않았습니다. 「보낸 내역」에서 확인해 주세요.");
          setHalted(true); void onRefresh();
          return;
        }
      }
      const outcome = await command("message.create-charset-reviewed", asked.payload, (data, id) => asRecord(data.message)?.id === id && confirmsCharsetReviewedMessageCreate(id, asked.payload, data));
      if (!alive.current) { if (outcome.ok || !outcome.uncertain) settled(outcome); return; }
      if (outcome.ok) {
        const made = parseCampaign(outcome.data.message);
        settled(outcome); setFrozen(null);
        if (made) finish(made); else onClose();
        return;
      }
      if (outcome.uncertain) { setFrozen(asked); setUnanswered(outcome.commandId ?? ""); setError(UNSURE_SEND); void onRefresh(); return; }
      settled(outcome); setFrozen(null);
      const changed = outcome.status === 409 && outcome.field === "expectedRecipientVersions";
      const words = changed ? "그사이 참가자 정보가 바뀌어 보내지 않았습니다. 받는 사람을 확인하고 한 번 더 눌러 주세요." : friendlyError(outcome.status, outcome.code, outcome.message);
      setError(editing ? `${words} 앞의 예약은 이미 취소됐습니다.` : words);
      void onRefresh();
    } finally { if (alive.current) setBusy(""); }
  }
  const finish = (made: Campaign) => { setDone(made); setTrail(["done"]); setMending(null); onSent(made); };
  // 답을 못 들었어도 그 번호의 메시지가 목록에 있으면 처리된 것이다(메시지의 번호는 만든 요청의 번호다): 더 묻지 않고 넘어간다.
  const found = unanswered && !busy ? campaigns.find((item) => item.id === unanswered) : undefined;
  useEffect(() => {
    if (!found) return;
    setUnanswered(""); setFrozen(null); setError(""); void settleReceipt(found.id);
    finish(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found]);
  /** 앞의 예약이 나갔을 수 있어 여기서 멈췄다. */
  const [halted, setHalted] = useState(false);

  /** 고치는 예약. 실제로 나갈 예약이면, 발송 연결이 없을 때 지금 보내기로 바꿔 연습 기록만 남기지 않는다. */
  const old = editing ? campaigns.find((item) => item.id === editing) : undefined;
  const stuck = !cancelled && old?.simulate === false && !mode.connected;
  const lockedWords = frozen ? "" : locked(mine);
  const stop: SendStop | null = at !== "ok" || frozen || halted ? null : lockedWords ? { text: lockedWords }
    : editing && !cancelled && !unsureCancel && old?.status !== "SCHEDULED" ? { text: "이 예약은 이미 나갔거나 취소돼 바꿀 수 없습니다." }
      : stuck && mode.forced ? { text: `${NO_SENDER}. 예약은 그대로 있습니다.`, step: "when" } : sendStop(answers, facts, people, now);
  const filled = lookValues(answers, facts, people[0]?.name ?? "");
  // 다 읽기 전에 누르면 읽은 뒤에 이어서 보낸다. 그사이 보이던 것이 달라졌으면 보내지 않고 다시 묻는다.
  const shown = at === "ok" ? JSON.stringify([answersKey(answers, facts, people), mode.practice, mode.auto, filled, stop?.text]) : "";
  const [early, setEarly] = useState("");
  const press = () => { if (reading) { setError(""); setEarly(shown); } else void send(); };
  useEffect(() => {
    if (!early || reading) return;
    setEarly("");
    if (early === shown) void send();
    else if (!stop) setError("그사이 받는 사람이나 내용이 바뀌어 보내지 않았습니다. 확인하고 한 번 더 눌러 주세요.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [early, reading]);

  // ───────── 사진 ─────────
  const photoField = useRef<HTMLInputElement>(null);
  const choosePhoto = () => photoField.current?.click();
  const photoInput = <input ref={photoField} type="file" className="sr-only" tabIndex={-1} aria-label="보낼 사진 고르기" accept="image/png,image/jpeg,image/webp" onChange={(event) => { void takePhoto(event.target.files?.[0]); event.target.value = ""; }} />;
  /** 사진을 뺀다: 이제 그냥 문자다. */
  const NO_PHOTO: Partial<SendAnswers> = { way: "SMS", photo: null };
  // 같은 파일을 다시 올리면 같은 번호를 쓴다: 응답만 놓쳤으면 처음 올린 것을 돌려받는다.
  const upload = useRef<{ key: string; id: string } | null>(null);
  async function takePhoto(file: File | undefined) {
    if (!file || busy) return;
    setBusy("photo"); setError("");
    try {
      const fitted = await fitImage(file, MMS_IMAGE_MAX_BYTES, { requireJpeg: true, within: MMS_IMAGE_WITHIN });
      if ("error" in fitted) { setError(fitted.error); return; }
      const key = [file.name, file.size, file.lastModified].join("/");
      if (upload.current?.key !== key) upload.current = { key, id: randomCommandId() };
      const saved = await uploadEventFile(eventId, fitted.file, upload.current.id);
      if (alive.current) change({ photo: { id: saved.fileId, name: saved.name } });
    } catch (problem) {
      if (alive.current) setError(problem instanceof Error ? problem.message : "사진을 올리지 못했습니다. 다시 골라 주세요.");
    } finally { if (alive.current) setBusy(""); }
  }

  // ───────── 그리기 ─────────
  const steps = path(answers);
  const place = steps.indexOf(at as SendStep);
  const fresh = !touched && !cancelled;
  const quit = frozen ? QUIT_SENT : unsureCancel ? QUIT_UNSURE : halted ? null : cancelled ? QUIT_CANCELLED
    : fresh || (editing && at === "ok" && answersKey(answers, facts, people) === original) ? null : editing ? QUIT_CHANGING : QUIT_WRITING;
  const waiting = busy !== "" || early !== "";
  /** 적은 글이나 사진이 있거나 앞의 예약을 이미 취소했다: 다른 화면으로 가기 전에도 묻는다. */
  const leaves = cancelled || answers.photo !== null || Object.keys(answers.fields).length > 0 || Object.keys(keepDrafts(answers, facts.templates)).length > 0;
  const channel: StepAction = { label: "카카오 채널 연결하기", onPress: onConnect, leaves };
  const noChannel = noKakaoChannel(facts);
  const common = {
    stepKey: at, busy: waiting, quit, onClose: leave,
    // 앞서 보낸 요청을 먼저 확인해야 하거나 알림톡을 보낼 수 없으면 다 답한 뒤가 아니라 첫 질문에서 말한다.
    error: error || (trail.length === 1 && !touched && at !== "ok" ? lockedWords || (answers.way === "ALIMTALK" && noChannel && !mode.practice ? NO_CHANNEL : "") : ""),
    onBack: frozen || cancelled && at === "ok" || trail.length < 2 && !(mending && onBack) ? undefined : back,
    progress: mending || editing || at === "fix" || place < 0 ? undefined : (place + 1) / steps.length,
  };
  /** 앞서 보낸 것과 달라지는 점은 첫 질문에서 한 번 말한다. */
  const note = (trail.length === 1 && first.note) || undefined;
  /** 하나만 고치는 중이면 「바꾸기」. */
  const next = (onPress: () => void, disabled: boolean, label = mending ? "바꾸기" : "다음"): StepAction => ({ label, onPress, disabled });

  if (at === "done" && done) return <Done campaign={done} edited={editing !== ""} who={whoText(answers, people)} onClose={onClose} />;

  if (at === "way") {
    const lost = handed ? start.ids.length - people.length : 0;
    const pick = (way: SendWay) => answer(answers.way === way ? {} : takeWay(answers, way, facts.templates, handed), "way");
    const sub = [
      handed ? `명단에서 고른 ${namesText(people)}에게 보냅니다.` : "",
      lost ? `신청을 취소했거나 명단에 없는 ${lost.toLocaleString("ko-KR")}명은 뺐습니다.` : "",
      mode.connected ? "" : "발송 연결이 없어 지금은 연습 기록만 남길 수 있습니다.",
    ].filter(Boolean).join(" ");
    return (
      <StepDialog {...common} question="무엇으로 보낼까요?" sub={sub || undefined} link={!mode.connected ? { label: "솔라피 연결하기", onPress: onConnect, leaves } : noChannel ? channel : undefined}>
        <StepChoice flat go title="문자" note="글을 보냅니다. 사진도 붙일 수 있습니다" icon={<MessageIcon />} tone="info" selected={answers.way === "SMS"} data-choice="SMS" onPress={() => pick("SMS")} />
        <StepChoice flat go title="사진 문자" note="사진 1장을 함께 보냅니다" icon={<ImageIcon />} tone="info" selected={answers.way === "MMS"} data-choice="MMS" onPress={() => pick("MMS")} />
        <StepChoice flat go title="카카오 알림톡" note={noChannel ? "카카오 채널을 연결해야 보낼 수 있습니다" : "카카오가 승인한 문구만 보냅니다"} disabled={noChannel} icon={<TalkIcon />} tone="kakao" selected={answers.way === "ALIMTALK"} data-choice="ALIMTALK" onPress={() => pick("ALIMTALK")} />
      </StepDialog>
    );
  }

  if (at === "photo") {
    return (
      <StepDialog {...common} question="사진을 골라 주세요" sub="사진 문자는 요금이 더 듭니다." primary={next(() => answer({}, "photo"), !answers.photo, mending ? "넣기" : "다음")}>
        {photoInput}
        {answers.photo ? (
          <div className={styles.got}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={eventFileUrl(eventId, answers.photo.id)} alt={`고른 사진: ${answers.photo.name || "사진 1장"}`} decoding="async" />
            <button type="button" className={styles.plain} disabled={waiting} onClick={choosePhoto}>{busy === "photo" ? "사진을 올리는 중…" : "다른 사진으로 바꾸기"}</button>
            {mending ? <button type="button" className={styles.plain} disabled={waiting} onClick={() => answer(NO_PHOTO, "photo")}>사진 빼기</button> : null}
          </div>
        ) : (
          <button type="button" className={styles.drop} disabled={waiting} onClick={choosePhoto} onDragOver={(moved) => moved.preventDefault()} onDrop={(moved) => { moved.preventDefault(); void takePhoto(moved.dataTransfer.files[0]); }}>
            <ImageIcon /><b>{busy === "photo" ? "사진을 올리는 중…" : "사진 고르기"}</b><small>큰 사진은 알아서 줄여 보냅니다</small>
          </button>
        )}
      </StepDialog>
    );
  }

  if (at === "what") {
    const kakao = answers.way === "ALIMTALK";
    const choices = choicesFor(answers.way || "SMS", facts.templates);
    const usable = choices.some((template) => !waitingWords(template));
    const pick = (template: Template | null) => {
      const id = template?.id ?? OWN;
      // 같은 것을 다시 누르면 적은 것은 그대로 둔다. 알림톡은 그사이 승인받은 문구가 바뀌었을 수 있어 지금 문구로 읽는다.
      if (answers.what === id) { answer(kakao && template ? { body: template.body } : {}, "what"); return; }
      const taken = takeTemplate(answers, template, facts, clock(), handed || mending !== null);
      answer(mending ? { ...taken, when: answers.when, day: answers.day, anchor: answers.anchor } : taken, "what");
    };
    return (
      <StepDialog {...common} question={kakao ? "어떤 문구를 보낼까요?" : "어떤 내용을 보낼까요?"} sub={kakao && !usable ? "아직 보낼 수 있는 문구가 없습니다." : note}
        primary={kakao && !usable ? { label: "템플릿 설정 열기", onPress: onTemplates, leaves } : undefined}>
        {choices.map((template) => {
          const wait = waitingWords(template);
          return <StepChoice key={template.id} flat go={!wait} title={template.name} note={wait ? "승인되면 보낼 수 있습니다" : templateHint(template)} icon={templateIcon(template)} tone={wait ? "plain" : kakao ? "kakao" : "brand"}
            tag={wait || undefined} tagTone="wait" disabled={wait !== ""} selected={answers.what === template.id} data-choice={template.id} onPress={() => pick(template)} />;
        })}
        {kakao ? <div className={styles.foot}><StepNote>새 문구는 「템플릿 설정」에서 만들고 승인을 받습니다.</StepNote></div>
          : <StepChoice flat go title="직접 쓰기" note="빈 칸에서 시작합니다" icon={<PencilIcon />} tone="plain" selected={answers.what === OWN} data-choice={OWN} onPress={() => pick(null)} />}
      </StepDialog>
    );
  }

  if (at === "text") {
    const odd = hasOddLetters(answers.body, facts);
    const wrong = textProblem(answers.body);
    const question = mending || answers.what === KEPT ? "내용을 고쳐 주세요" : answers.what === "basic-change" ? "무엇이 바뀌었나요?" : "내용을 적어 주세요";
    return (
      <StepDialog {...common} question={question} sub={note} error={error || (odd ? "문자로 보낼 수 없는 글자(그림 글자 등)가 있습니다." : wrong)}
        link={odd ? { label: "그 글자만 지우기", onPress: () => change({ body: dropLetters(answers.body) }) } : undefined}
        // 사진 줄에도 「바꾸기」가 있다: 무엇을 바꾸는 버튼인지 갈라 적는다.
        primary={next(() => answer({}, "text"), !answers.body.trim() || odd || wrong !== "", mending && answers.photo ? "내용 바꾸기" : undefined)}>
        <BodyField value={answers.body} length={lengthWords(answers, facts)} onValue={(body) => change({ body })} />
        {photoInput}
        <AttachedPhoto photo={answers.photo} src={answers.photo ? eventFileUrl(eventId, answers.photo.id) : ""} uploading={busy === "photo"} onChoose={choosePhoto} onFile={(file) => void takePhoto(file)} onRemove={() => change(NO_PHOTO)} />
      </StepDialog>
    );
  }

  if (at.startsWith("field:")) {
    const name = at.slice("field:".length);
    const fields = sendFields(answers, facts);
    const field = fields.find((item) => item.name === name);
    const given = fields.filter((item) => item.given).map((item) => item.label);
    const label = field?.label ?? name;
    const value = field?.value ?? "";
    return (
      <StepDialog {...common} question={`${label}${eulParticle(label)} 적어 주세요`} sub={given.length && !mending ? `${given.join("과 ")}${given.at(-1) === "장소" ? "는" : "은"} 행사 설정에 적은 대로 들어갑니다.` : note}
        primary={next(() => answer({}, at as SendStep), !value.trim())}>
        <StepInput label={label} value={value} maxLength={FIELD_MAX} placeholder={field?.placeholder || undefined} onValue={(typed) => change({ fields: { ...answers.fields, [name]: typed.replace(/[{}]/g, "") } })} />
      </StepDialog>
    );
  }

  if (at === "who") {
    const all = audience(facts.participants, "approved").length;
    const out = audience(facts.participants, "not-entered").length;
    const chosen = sendPeople({ who: "pick", ids: answers.ids }, facts.participants);
    const nobody = !facts.participants.some(recipientEligible);
    return (
      <StepDialog {...common} question="누구에게 보낼까요?" sub={nobody ? "아직 보낼 사람이 없습니다. 참가자를 먼저 등록해 주세요." : note} link={nobody ? { label: "참가자 명단 열기", onPress: onRoster, leaves } : undefined}>
        <StepChoice title="참가 확정 전원" note={`${all.toLocaleString("ko-KR")}명`} selected={answers.who === "approved"} disabled={!all} data-choice="approved" onPress={() => answer({ who: "approved" }, "who")} />
        <StepChoice title="아직 입장 안 한 사람" note={`${out.toLocaleString("ko-KR")}명`} selected={answers.who === "not-entered"} disabled={!out} data-choice="not-entered" onPress={() => answer({ who: "not-entered" }, "who")} />
        <StepChoice go title="명단에서 고르기" note={chosen.length ? namesText(chosen) : "이름으로 찾아 고릅니다"} selected={answers.who === "pick"} disabled={nobody} data-choice="pick" onPress={() => answer({ who: "pick" }, "who")} />
      </StepDialog>
    );
  }

  if (at === "people") {
    const chosen = sendPeople({ who: "pick", ids: answers.ids }, facts.participants);
    const many = `${chosen.length.toLocaleString("ko-KR")}명 고르기`;
    return (
      <StepDialog {...common} question="받을 사람을 골라 주세요" warn={pendingWarn(chosen) || undefined} primary={{ label: chosen.length ? many : "받을 사람을 고르세요", disabled: !chosen.length, onPress: () => answer({ ids: chosen.map((person) => person.id) }, "people") }}>
        <People people={facts.participants} ids={answers.ids} onIds={(ids) => change({ ids })} />
      </StepDialog>
    );
  }

  if (at === "when") {
    const local = eventRelativeSchedule(facts.eventDate, answers.day);
    const gone = isPast(local, now);
    const picked = answers.when === "date" ? formatWhenShort(reservedAt(answers, facts.eventDate)) : "";
    const pickDate = () => {
      const day = /^\d{4}-\d{2}-\d{2}/.exec(facts.eventDate)?.[0] ?? "";
      const good = day && !isPast(`${day}T${answers.time}`, now);
      answer({ when: "date", ...(answers.date ? {} : { date: good ? day : tomorrow(), anchor: good ? 0 : null }) }, "when");
    };
    return (
      <StepDialog {...common} question="언제 보낼까요?">
        <StepChoice title="지금" note={stuck ? NO_SENDER : mode.connected ? undefined : "발송 연결이 없어 연습 기록만 남습니다"} selected={answers.when === "now"} disabled={stuck} data-choice="now" onPress={() => answer({ when: "now", anchor: null }, "when")} />
        {local ? <StepChoice title={eventWhenLabel(answers)} note={`${formatWhenShort(local)}${gone ? " · 이미 지남" : ""}`} selected={answers.when === "event"} disabled={gone} data-choice="event" onPress={() => answer({ when: "event", anchor: null }, "when")} /> : null}
        <StepChoice go title="날짜·시각 정하기" note={picked || "원하는 때를 직접 고릅니다"} selected={answers.when === "date"} data-choice="date" onPress={pickDate} />
      </StepDialog>
    );
  }

  if (at === "date") {
    const local = reservedAt(answers, facts.eventDate);
    const gone = local !== "" && isPast(local, now);
    const near = EVENT_OFFSET_CHOICES.map((choice) => ({ ...choice, local: eventRelativeSchedule(facts.eventDate, { days: choice.days, time: answers.time || "09:00" }) })).filter((choice) => choice.local && !isPast(choice.local, now));
    return (
      <StepDialog {...common} question="보낼 날짜와 시각을 정해 주세요" error={error || (gone ? "이미 지난 시각입니다. 다시 정해 주세요." : "")} primary={next(() => answer({}, "date"), !local || gone)}>
        <div className={styles.moment}>
          <StepInput label="날짜" type="date" look="row" min={koreaToday()} value={pickedDate(answers, facts.eventDate)} onValue={(date) => change({ date, anchor: null })} />
          <StepInput label="시각" type="time" look="row" value={answers.time} onValue={(time) => change({ time })} />
        </div>
        {near.length ? <StepChips label="행사 날짜에 맞추기" items={near.map((choice, index) => (index ? choice.label.replace(/^행사 /, "") : choice.label))}
          onPick={(word) => { const choice = near.find((item) => item.label.endsWith(word)); if (choice) change({ date: choice.local.slice(0, 10), anchor: choice.days }); }} /> : null}
      </StepDialog>
    );
  }

  if (at === "fallback") {
    return (
      <StepDialog {...common} question="알림톡이 안 가면 문자로 보낼까요?">
        <StepChoice title="네, 문자로 대신 보냅니다" note="문자 요금이 들 수 있습니다" selected={answers.fallback === true} data-choice="yes" onPress={() => answer({ fallback: true }, "fallback")} />
        <StepChoice title="아니요, 알림톡만 보냅니다" note="카카오톡을 안 쓰는 사람은 받지 못합니다" selected={answers.fallback === false} data-choice="no" onPress={() => answer({ fallback: false }, "fallback")} />
      </StepDialog>
    );
  }

  const fields = sendFields(answers, facts);
  if (at === "fix") {
    return (
      <StepDialog {...common} question="바꿀 것을 누르세요">
        {answers.way !== "ALIMTALK" && answers.photo ? <StepLine label="사진" value={answers.photo.name || "사진 1장"} onPress={() => push("photo")} /> : null}
        {answers.way !== "ALIMTALK" ? <StepLine label="내용" value={firstLine(answers.body) || "없음"} onPress={() => push("text")} /> : null}
        {fields.map((field) => <StepLine key={field.name} label={field.label} value={field.value || "없음"} onPress={() => push(`field:${field.name}`)} />)}
      </StepDialog>
    );
  }

  // ───────── 마지막 확인 ─────────
  const same = editing !== "" && !cancelled && !unsureCancel && answersKey(answers, facts, people) === original;
  const kakao = answers.way === "ALIMTALK";
  const template = kakao ? facts.templates.find((item) => item.id === answers.templateId) : undefined;
  const total = `${people.length.toLocaleString("ko-KR")}명`;
  const reserving = mode.reserved;
  const caller = mode.connected && facts.integrations.sender ? ` · 보내는 번호 ${callerWords(facts.integrations.sender)}` : mode.connected ? "" : " · 발송 연결 없음";
  const question = mode.practice ? `${total}에게 ${reserving ? "보내는 연습을 예약할까요?" : "보내는 연습을 할까요?"}` : !reserving ? `${total}에게 지금 보낼까요?` : editing ? "예약을 이렇게 바꿀까요?" : `${total}에게 예약할까요?`;
  const label = frozen || unsureCancel ? "다시 시도" : editing && reserving ? "예약 바꾸기" : mode.practice ? (reserving ? "연습 예약하기" : "연습 기록 남기기") : reserving ? "예약하기" : "보내기";
  const fixes: Partial<Record<string, string>> = { who: "받는 사람 다시 고르기", what: "다른 문구 고르기", text: "내용 고치기", photo: "사진 고르기", when: "보낼 때 다시 정하기", fallback: "「알림톡이 안 가면」 바꾸기" };
  const drop = stop?.drop;
  const rest = drop ? people.filter((person) => !drop.includes(person.id)) : [];
  const link: StepAction | undefined = !stop ? undefined : drop ? (rest.length ? { label: `${drop.length.toLocaleString("ko-KR")}명 빼기`, onPress: () => change({ who: "pick", ids: rest.map((person) => person.id) }) } : { label: "받는 사람 다시 고르기", onPress: () => mend("who") })
    : stop.connect ? channel : stop.reload ? { label: "다시 불러오기", onPress: () => void onRefresh() } : stop.step ? { label: fixes[stop.step] ?? "칸 채우기", onPress: () => mend(stop.step as SendStep) } : undefined;
  const changed = editing && first.note && answers.body === first.answers.body ? first.note : "";
  const warns = stop || halted ? [] : [...sendWarns(answers, facts, people), ...(changed ? [changed] : [])];
  const fixed = waiting || frozen !== null || halted;
  const anchored = anchorWords(answers);
  return (
    <StepDialog {...common} question={question} sub={`${wayWords[sendChannel(answers) || "SMS"]}${caller}`} error={error || stop?.text || ""} warn={warns.length ? warns.join("\n") : undefined} link={error && !stop ? undefined : link}
      primary={halted ? { label: "보낸 내역 보기", onPress: () => onClose() } : { label, onPress: press, disabled: stop !== null || same }}>
      <StepLine label="받는 사람" value={whoText(answers, people) || "없음"} disabled={fixed} onPress={() => mend("who")} />
      <StepLine label={`보낼 때${anchored ? ` · ${anchored}` : ""}`} value={whenText(answers, facts)} disabled={fixed} onPress={() => mend("when")} />
      {kakao ? <StepLine label="알림톡이 안 가면" value={answers.fallback ? "문자로 대신 보냅니다" : "보내지 않습니다"} disabled={fixed} onPress={() => mend("fallback")} /> : null}
      <MessageLook kakao={kakao} subject={subjectWords(sendChannel(answers), sendTitle(answers, facts), answers.body, filled)} body={answers.body} filled={filled} buttons={template?.buttons} photo={answers.photo ? eventFileUrl(eventId, answers.photo.id) : undefined} photoName={answers.photo?.name}
        disabled={fixed} onEdit={canFix(answers, facts) ? () => mend(fixStart(answers, facts)) : undefined} />
      <StepChoice flat title="연습으로 기록만 남기고 실제로는 보내지 않기" note={mode.connected ? undefined : mode.forced ? "발송 연결이 없어 지금은 연습 기록만 남길 수 있습니다" : "발송 연결이 없어 예약은 나중에 직접 보내야 합니다"}
        checked={mode.practice} disabled={fixed || mode.forced} data-choice="practice" onPress={() => change({ practice: !mode.practice })} />
    </StepDialog>
  );
}

function tomorrow(): string {
  const day = new Date(`${koreaToday()}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/** 글을 쓰는 창에서 사진 1장을 붙이고 바꾸고 뺀다(owner 2026-12-30: 「문자로 발송하기에 사진도 첨부할 수 있도록」). 붙이면 사진 문자로 나간다. */
function AttachedPhoto({ photo, src, uploading, onChoose, onFile, onRemove }: { photo: SendPhoto | null; src: string; uploading: boolean; onChoose: () => void; onFile: (file: File | undefined) => void; onRemove: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const state = uploading ? "uploading" : photo?.id ?? "";
  const drawn = useRef(state);
  // 누른 버튼이 사라지면 그 자리에 생긴 버튼이 초점을 이어받는다. 그사이 글을 쓰고 있었으면 그대로 둔다.
  useEffect(() => {
    if (drawn.current === state) return;
    drawn.current = state;
    if (!uploading && (!document.activeElement || document.activeElement === document.body)) box.current?.querySelector("button")?.focus();
  }, [state, uploading]);
  return (
    <div className={styles.attach} ref={box} role="group" aria-label="사진" data-attach={photo ? "on" : "off"}>
      {photo ? (
        <div className={styles.attached}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={`붙인 사진: ${photo.name || "사진 1장"}`} decoding="async" />
          <span><b>{uploading ? "사진을 올리는 중…" : "사진 1장"}</b><small>사진 문자로 나갑니다</small></span>
          <div>
            <button type="button" className={styles.plain} aria-label="사진 바꾸기" disabled={uploading} onClick={onChoose}>바꾸기</button>
            <button type="button" className={styles.plain} aria-label="사진 빼기" disabled={uploading} onClick={onRemove}>빼기</button>
          </div>
        </div>
      ) : (
        <button type="button" className={styles.attachOne} disabled={uploading} onClick={onChoose} onDragOver={(moved) => moved.preventDefault()} onDrop={(moved) => { moved.preventDefault(); onFile(moved.dataTransfer.files[0]); }}>
          <ImageIcon /><span><b>{uploading ? "사진을 올리는 중…" : "사진 붙이기"}</b><small>1장까지. 붙이면 요금이 더 듭니다</small></span>
        </button>
      )}
    </div>
  );
}

/** 명단에서 고르기: 이름·소속·그룹·상태·연락처로 찾고 눌러서 고른다. 열 때 이미 고른 사람이 위에 있다. */
function People({ people, ids, onIds }: { people: readonly Participant[]; ids: readonly string[]; onIds: (ids: string[]) => void }) {
  const [query, setQuery] = useState("");
  const [lead] = useState(() => new Set(ids));
  const shown = useMore(PEOPLE_PAGE);
  const chosen = new Set(ids);
  const plain = (text: string) => text.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/[\s-]/g, "");
  const word = plain(query);
  const able = people.filter(recipientEligible);
  const found = able.filter((person) => !word || plain(`${person.name}\n${person.company}\n${person.group}\n${participantStatusLabel(person.status)}\n${person.phone}`).includes(word))
    .sort((a, b) => Number(lead.has(b.id)) - Number(lead.has(a.id)));
  const every = found.length > 0 && found.every((person) => chosen.has(person.id));
  const groups = [...new Set(able.map((person) => person.group))].filter(Boolean);
  const toggle = (id: string) => onIds(chosen.has(id) ? ids.filter((item) => item !== id) : [...ids, id]);
  const all = () => { const now = new Set(found.map((person) => person.id)); onIds(every ? ids.filter((id) => !now.has(id)) : [...new Set([...ids, ...now])]); };
  return (
    <>
      <FindField className={styles.find} label="받을 사람 찾기" placeholder="이름·소속·연락처로 찾기" value={query} onValue={(value) => { setQuery(value); shown.reset(); }} />
      {groups.length > 1 && groups.length <= GROUPS_MAX ? <div className={styles.slots}><StepChips label="그룹으로 찾기" items={groups} onPick={(group) => { setQuery(plain(query) === plain(group) ? "" : group); shown.reset(); }} /></div> : null}
      {!found.length ? <StepNote>찾는 사람이 없습니다.</StepNote> : found.length > 1 ? <button type="button" className={styles.plain} onClick={all}>{`${word ? "찾은 " : ""}${found.length.toLocaleString("ko-KR")}명 모두 ${every ? "빼기" : "고르기"}`}</button> : null}
      <ul ref={shown.list} className={styles.people} aria-label="받을 사람">
        {found.slice(0, shown.limit).map((person) => (
          <li key={person.id} data-person={person.id}>
            <StepChoice flat title={person.name} note={[person.company, maskPhone(person.phone)].filter(Boolean).join(" · ")} tag={person.status === "APPROVED" ? undefined : participantStatusLabel(person.status)} tagTone="wait" checked={chosen.has(person.id)} onPress={() => toggle(person.id)} />
          </li>
        ))}
      </ul>
      {found.length > shown.limit ? <button type="button" className={styles.plain} onClick={shown.more}>{`${(found.length - shown.limit).toLocaleString("ko-KR")}명 더 보기`}</button> : null}
    </>
  );
}

/** 서버가 답한 결과 그대로 말한다. 못 나간 것은 이유와 할 일을 볼 수 있는 창으로 잇는다(owner 2026-12-30: 「자세히 보기」). */
function Done({ campaign, edited, who, onClose }: { campaign: Campaign; edited: boolean; who: string; onClose: (sent?: { id: string; look?: boolean }) => void }) {
  const result = sentAnswer(campaign);
  const reserved = campaign.status === "SCHEDULED";
  const question = edited && reserved && !campaign.simulate ? "예약을 바꿨습니다" : result.head;
  const when = reserved ? formatWhenShort(koreaLocal(campaign.scheduled)) : "지금";
  return (
    <StepDialog stepKey="done" question={question} sub={result.text} onClose={() => onClose({ id: campaign.id })}
      secondary={result.ok ? undefined : { label: "닫기", onPress: () => onClose({ id: campaign.id }) }}
      primary={result.ok ? { label: "확인", onPress: () => onClose({ id: campaign.id }) } : { label: "자세히 보기", onPress: () => onClose({ id: campaign.id, look: true }) }}>
      <div className={styles.sent} data-bad={!result.ok || undefined}>
        <span className={styles.mark} aria-hidden="true">{reserved || campaign.simulate ? <CheckIcon /> : <SendIcon />}</span>
        <span><b>{plainTitle(campaign.title)}</b><small>{`${who} · ${when}`}</small></span>
      </div>
    </StepDialog>
  );
}

const koreaLocal = (instant: string): string => { const at = Date.parse(instant); return Number.isFinite(at) ? new Date(at + 9 * 3_600_000).toISOString().slice(0, 16) : ""; };
