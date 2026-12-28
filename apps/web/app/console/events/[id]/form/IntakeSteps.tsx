"use client";

// 신청 받기: 몇 명까지 → 바로 확정할까요 → 이대로 신청을 받을까요 → 링크와 QR. 새 행사를 만든 바로 뒤와 「양식 설정」이 똑같이 이 순서로 묻는다.
// 행사 단계를 준비로 바꾸고 신청서를 올리는 일은 「신청 받기」 한 번에 함께 한다(owner 2026-12-28: 신청을 열려고 다른 화면에 다녀오지 않는다).

import { useEffect, useState } from "react";
import { consentTemplate } from "../../../../../lib/consent-template";
import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { useVerificationMode } from "../../../../../lib/use-verification-mode";
import StepDialog, { QUIT_EDITING, type StepQuit } from "../../../console-ui/StepDialog";
import { StepLink, useCopyAction } from "../../../console-ui/StepLink";
import { StepChips, StepChoice, StepInput, StepLine, StepNote, StepRow, StepTextarea } from "../../../console-ui/StepParts";
import { useEventSteps } from "../use-event-steps";
import {
  CONSENT_MAX, CONTACT_MAX, COUNT_CHIPS, approvalWords, capacityWords, closedForGood, consentWords, countProblem, intakeOf, intakeWarnings, isDraftConsent, movedRule, openCalls, publishCall, registerUrl, ruleCalls, ruleOf, tidyContact, verificationWords,
  type Call, type Intake, type IntakeRule, type RuleKey,
} from "./form-model";

/** ask = 새 행사를 만든 바로 뒤, count = 양식 설정의 「신청 열기」, rules = 받는 방식 바꾸기, link = 링크와 QR, stop = 신청 그만 받기. */
export type IntakeStart = "ask" | "count" | "rules" | "link" | "stop";
type At = IntakeStart | "review" | Exclude<RuleKey, "capacity">;

const MOVED = "그사이 다른 곳에서 받는 방식이 바뀌었습니다. 바뀐 대로 적어 두었으니 다시 확인해 주세요.";
const QUIT_OPENING: StepQuit = { question: "그만둘까요?", sub: "아직 신청을 받지 않습니다. 「양식 설정」에서 언제든 열 수 있습니다.", stay: "계속하기", leave: "그만두기" };

export default function IntakeSteps({ eventId, publicBase, start, seed = null, can = () => true, onClose, onChanged }: {
  eventId: string; /** 참가자에게 알리는 주소. */ publicBase: string | null; start: IntakeStart; /** 뒤의 화면이 이미 읽어 둔 신청 상태. */ seed?: Intake | null; /** 이 계정이 보낼 수 있는 명령인지. */ can?: (command: string) => boolean; onClose: () => void; /** 저장된 것이 바뀌었다. */ onChanged?: () => void;
}) {
  const verification = useVerificationMode();
  const { facts: now, failed, load, busy, error, setError, run: runSteps } = useEventSteps(eventId, intakeOf, onChanged, seed);
  const [rule, setRule] = useState<IntakeRule | null>(seed ? ruleOf(seed) : null);
  // 받는 방식을 바꿀 권한이 없으면 묻지 않고 지금 방식 그대로 연다.
  const canRule = can("event.basics.save");
  const [at, setAt] = useState<At>(start === "count" && !canRule ? "review" : start);
  // 정원·문의처·동의 안내를 적는 칸. 「다음」이나 「바꾸기」를 눌러야 답이 된다.
  const [typed, setTyped] = useState(seed ? String(Number(seed.basics.capacity) || "") : "");
  // 줄 하나만 고치는 중이면 다 고친 뒤 그 목록으로 돌아간다.
  const [home, setHome] = useState<"" | "review" | "rules">(start === "rules" ? "rules" : "");
  // 처음 읽은 값으로 답을 채운다. 그 뒤에는 고른 답을 지키고, 저장할 때만 새로 읽은 값으로 바꾼다.
  useEffect(() => {
    if (!now) return;
    setRule((current) => current ?? ruleOf(now));
    setTyped((current) => current || String(Number(now.basics.capacity) || ""));
  }, [now]);

  const url = now ? registerUrl(publicBase ?? window.location.origin, now.slug) : "";
  const copy = useCopyAction(url, "링크 복사", setError);

  const go = (next: At) => { setError(""); setAt(next); };

  /** 다 되면 true. 정원을 정하는 일이면 그 정원이 지금 신청한 사람보다 적지 않은지 먼저 본다. */
  async function run(callsOf: (latest: Intake) => Call[] | string, capacity?: number): Promise<boolean> {
    const done = await runSteps((latest) => closedForGood(latest.stage) || (capacity === undefined ? "" : countProblem(String(capacity), latest.people.active)) || callsOf(latest));
    if (done) setRule(ruleOf(done.facts));
    return done !== null;
  }
  async function open() {
    if (busy || !rule || !now) return;
    const before = ruleOf(now);
    const opened = await run((latest) => {
      const moved = movedRule(before, rule, ruleOf(latest));
      if (!moved) return openCalls(latest, rule);
      setRule(moved);
      return MOVED;
    }, rule.capacity);
    if (opened) go("link");
  }
  /** 한 가지를 답했다. 여는 중이면 다음 질문으로, 받는 방식을 고치는 중이면 바로 저장한다. */
  async function answer(patch: Partial<IntakeRule>, next: At = "review") {
    if (busy || !rule) return;
    const wanted = { ...rule, ...patch };
    setRule(wanted);
    if (home !== "rules") { go(home || next); return; }
    const saved = await run((latest) => {
      const target = { ...ruleOf(latest), ...patch };
      const publish = publishCall(latest, target.consent);
      return [...ruleCalls(latest, target), ...("consentText" in publish.payload ? [publish] : [])];
    }, patch.capacity);
    if (saved) go("rules"); else setRule(rule);
  }
  const edit = (key: RuleKey, from: "review" | "rules") => {
    setHome(from);
    setTyped(key === "capacity" ? String(rule?.capacity || "") : key === "contact" ? rule?.contact ?? "" : key === "consent" ? rule?.consent ?? "" : "");
    go(key === "capacity" ? "count" : key);
  };
  const toHome = home ? () => go(home) : undefined;
  const type = (value: string) => { setError(""); setTyped(value); };

  if (failed && !now) {
    return <StepDialog stepKey="failed" small question="행사 정보를 불러오지 못했습니다" sub="연결을 확인한 뒤 다시 눌러 주세요." onClose={onClose} primary={{ label: "다시 불러오기", onPress: () => void load() }} />;
  }
  if (at === "ask") {
    return (
      <StepDialog stepKey="ask" question="신청을 받을까요?" sub={now ? `「${now.name}」 행사를 만들었습니다.` : "행사를 만들었습니다."} onClose={onClose}>
        <StepChoice title="네, 지금 받을게요" note="참가자가 휴대폰에서 직접 신청합니다" go data-choice="open" onPress={() => go("count")} />
        <StepChoice title="나중에 할게요" note="「양식 설정」에서 언제든 열 수 있습니다" data-choice="later" onPress={onClose} />
      </StepDialog>
    );
  }
  const unread = !now || !rule;
  const fresh = home === "";
  const common = { busy, error, onClose, quit: home === "rules" ? null : QUIT_OPENING };

  if (at === "count") {
    const active = now?.people.active ?? 0;
    const problem = countProblem(typed, active);
    return (
      <StepDialog {...common} stepKey="count" progress={fresh ? 0.3 : undefined} question="몇 명까지 받을까요?" sub={active ? `지금까지 ${active}명이 신청했습니다.` : undefined} error={error || problem}
        onBack={toHome ?? (start === "ask" ? () => go("ask") : undefined)}
        primary={{ label: home === "rules" ? "바꾸기" : "다음", disabled: unread || !Number(typed) || Boolean(problem), onPress: () => void answer({ capacity: Number(typed) }, "approvalRequired") }}
        link={{ label: "제한 없이 받기", disabled: unread, onPress: () => { setTyped(""); void answer({ capacity: 0 }, "approvalRequired"); } }}>
        <StepRow unit="명"><StepInput label="정원" look="count" numeric maxLength={8} value={typed} onValue={type} /></StepRow>
        <StepChips label="자주 쓰는 정원" items={COUNT_CHIPS} onPick={type} />
      </StepDialog>
    );
  }
  if (at === "approvalRequired") {
    return (
      <StepDialog {...common} stepKey="approve" progress={fresh ? 0.6 : undefined} question="신청하면 바로 확정할까요?" onBack={toHome ?? (() => go("count"))}>
        <StepChoice title="바로 확정" note="신청하면 바로 티켓이 나갑니다. 정원이 차면 마감됩니다" selected={fresh ? undefined : rule?.approvalRequired === false} disabled={unread || busy} data-choice="auto" onPress={() => void answer({ approvalRequired: false })} />
        <StepChoice title="제가 확인하고 확정" note="명단에서 확정한 사람에게만 티켓이 나갑니다. 정원이 차면 대기로 받습니다" selected={fresh ? undefined : rule?.approvalRequired === true} disabled={unread || busy} data-choice="review" onPress={() => void answer({ approvalRequired: true })} />
      </StepDialog>
    );
  }
  if (at === "verificationRequired") {
    const cannot = verification === "none";
    return (
      <StepDialog {...common} stepKey="verify" question="신청할 때 휴대폰 인증을 받을까요?" onBack={toHome}>
        <StepChoice title="받지 않기" note="이름과 연락처만 적으면 됩니다" selected={rule?.verificationRequired === false} disabled={unread || busy} data-choice="plain" onPress={() => void answer({ verificationRequired: false })} />
        <StepChoice title="인증번호 받기" note={cannot ? "문자를 보낼 준비가 되지 않아 지금은 쓸 수 없습니다" : "문자로 받은 번호를 적어야 신청할 수 있습니다"} selected={rule?.verificationRequired === true} disabled={unread || busy || cannot} data-choice="code" onPress={() => void answer({ verificationRequired: true })} />
      </StepDialog>
    );
  }
  if (at === "contact") {
    const changed = home === "rules" && now !== null && tidyContact(typed) !== now.contact;
    return (
      <StepDialog {...common} stepKey="contact" question="참가자가 물어볼 곳이 어디인가요?" sub="신청이 안 되거나 티켓을 못 찾는 참가자에게 보입니다." quit={changed ? QUIT_EDITING : common.quit} onBack={toHome}
        primary={{ label: home === "rules" ? "바꾸기" : "다음", disabled: unread, onPress: () => void answer({ contact: tidyContact(typed) }) }}>
        <StepInput label="문의처" value={typed} maxLength={CONTACT_MAX} placeholder="예: 운영 사무국 02-123-4567" onValue={type} />
        {now?.venueContact ? <StepNote>비워 두면 행사장 연락처({now.venueContact})가 대신 보입니다.</StepNote> : null}
      </StepDialog>
    );
  }
  if (at === "consent") {
    const changed = home === "rules" && now !== null && typed !== now.consentText;
    return (
      <StepDialog {...common} stepKey="consent" question="참가자가 동의할 글입니다" sub="신청할 때 읽고 동의합니다." quit={changed ? QUIT_EDITING : common.quit} onBack={toHome}
        primary={{ label: home === "rules" ? "바꾸기" : "다음", disabled: unread || !typed.trim(), onPress: () => void answer({ consent: typed }) }}
        link={{ label: "기본 문구로 채우기", disabled: unread, onPress: () => type(consentTemplate(now?.name, rule?.contact)) }}>
        <StepTextarea label="개인정보 동의 안내" value={typed} maxLength={CONSENT_MAX} rows={8} onValue={type} />
        {isDraftConsent(typed) ? <StepNote>기본 문구는 법률 검토를 받기 전의 초안입니다. 보관 기간이 실제와 맞는지 확인해 주세요. 6개월이 지나도 저절로 지워지지 않습니다.</StepNote> : null}
        {home === "rules" ? <StepNote>바꾼 뒤에 신청하는 사람부터 새 글에 동의합니다. 이미 신청한 사람의 동의는 그대로 남습니다.</StepNote> : null}
      </StepDialog>
    );
  }
  if (at === "stop") {
    return (
      <StepDialog stepKey="stop" small question="신청을 그만 받을까요?" sub="새 신청을 받지 않습니다. 이미 신청한 사람과 티켓은 그대로 있습니다." busy={busy} error={error} onClose={onClose}
        secondary={{ label: "계속 받기", onPress: onClose }}
        primary={{ label: "그만 받기", onPress: () => void runSteps((latest) => (latest.open ? [{ command: "form.close", payload: {} }] : [])).then((done) => { if (done) onClose(); }) }} />
    );
  }
  if (at === "link") {
    if (now && !now.taking) {
      return <StepDialog stepKey="closed" small question="지금은 신청을 받지 않습니다" sub={closedForGood(now.stage) || "그사이 다른 곳에서 신청을 닫았습니다."} onClose={onClose} primary={{ label: "확인", onPress: onClose }} />;
    }
    return (
      <StepDialog stepKey="link" question="신청을 받고 있습니다" sub="링크나 QR을 참가자에게 보내 주세요." error={error} onClose={onClose}
        secondary={{ label: "확인", onPress: onClose }}
        primary={copy}
        link={{ label: "신청 화면 열어 보기", disabled: !url, onPress: () => { window.open(url, "_blank", "noopener"); } }}>
        <StepLink url={url} title="참가 신청 QR" />
      </StepDialog>
    );
  }

  // 「이대로 신청을 받을까요?」와 「신청 받는 방식」은 같은 줄을 보인다. 앞은 「신청 받기」를 눌러야 저장되고, 뒤는 고칠 때마다 저장된다.
  const from = at === "rules" ? "rules" : "review";
  const locked = unread || busy;
  const asked = now?.questions.map((item) => item.label).join(", ") ?? "";
  const lines = now && rule ? (
    <>
      <StepLine label="정원" value={capacityWords(rule.capacity)} disabled={locked || !can("event.basics.save")} onPress={() => edit("capacity", from)} />
      <StepLine label="확정" value={approvalWords(rule.approvalRequired)} disabled={locked || !can("event.basics.save")} onPress={() => edit("approvalRequired", from)} />
      <StepLine label="휴대폰 인증" value={verificationWords(rule.verificationRequired)} disabled={locked || !can("event.basics.save")} onPress={() => edit("verificationRequired", from)} />
      <StepLine label="문의처" value={tidyContact(rule.contact) || (now.venueContact ? `행사장 연락처 ${now.venueContact}` : "없음")} disabled={locked || !can("contact.save")} onPress={() => edit("contact", from)} />
      <StepLine label="개인정보 동의 안내" value={consentWords(now, rule.consent)} disabled={locked || !can("form.publish")} onPress={() => edit("consent", from)} />
      {intakeWarnings(now, rule).map((warning) => <StepNote key={warning}>{warning}</StepNote>)}
    </>
  ) : <StepNote>불러오고 있습니다.</StepNote>;
  if (at === "rules") {
    return <StepDialog {...common} stepKey="rules" question="신청 받는 방식" sub="바꿀 것을 누르세요. 이미 신청한 사람은 바뀌지 않습니다." quit={null}>{lines}</StepDialog>;
  }
  return (
    <StepDialog {...common} stepKey="review" progress={1} question="이대로 신청을 받을까요?" sub={asked ? `신청서에서 ${asked}${eulParticle(asked)} 받습니다.` : undefined}
      onBack={canRule ? () => { setHome(""); go("approvalRequired"); } : undefined} primary={{ label: "신청 받기", disabled: unread, onPress: () => void open() }}>
      {lines}
      {rule && isDraftConsent(rule.consent) ? <StepNote>개인정보 동의 안내는 법률 검토를 받기 전의 초안입니다. 눌러서 읽어 보고 실제와 맞게 고쳐 주세요.</StepNote> : null}
      {now?.stage === "DRAFT" ? <StepNote>링크를 아는 사람은 누구나 참가자 페이지를 볼 수 있게 됩니다.</StepNote> : null}
    </StepDialog>
  );
}
