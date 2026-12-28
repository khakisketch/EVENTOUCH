"use client";

// 양식 설정 오른쪽의 휴대폰: 참가자가 보는 신청 화면을 그대로 그린다(event/[slug]/register의 같은 부품). 「다음」을 눌러 넘겨 볼 수 있고, 아무것도 보내지 않는다.

import { useEffect, useState } from "react";
import { phoneWords } from "../../../../../lib/phone-words";
import type { PublicEventContext as EventContext } from "../../../../../lib/public-event-context";
import AttendeeSurface from "../../../../event/[slug]/ui/AttendeeSurface";
import BottomAction from "../../../../event/[slug]/ui/BottomAction";
import PublicEventContext from "../../../../event/[slug]/PublicEventContext";
import { SEND_ASK, applyAsWords, askIdOf, asksOf, outcomeWords, type Answers, type OutcomeRule } from "../../../../event/[slug]/register/apply-model";
import { AskTop, CodeAsk, FieldAsk, SendAsk, nextLabel } from "../../../../event/[slug]/register/ask-parts";
import applyStyles from "../../../../event/[slug]/register/apply.module.css";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import type { Question } from "./form-model";
import styles from "./form.module.css";

const SAMPLE_PHONE = "01012345678";

export default function FormPreview({ slug, eventName, context, accent, questions, outcome, verify, consentText, consentVersion, contact, focus }: {
  slug: string; eventName: string; context: EventContext; /** 참가자 화면의 강조색. */ accent: string;
  questions: Question[]; outcome: OutcomeRule; verify: boolean; consentText: string; consentVersion: number; contact: string;
  /** 방금 더하거나 고친 항목: 그 질문을 보여 준다. */ focus: { id: string } | null;
}) {
  const asks = asksOf(questions, verify);
  const [at, setAt] = useState(asks[0].id);
  const [answers, setAnswers] = useState<Answers>({});
  const [code, setCode] = useState("");
  const [agreed, setAgreed] = useState(false);
  useEffect(() => { if (focus) setAt(askIdOf(focus.id)); }, [focus]);
  const index = Math.max(0, asks.findIndex((ask) => ask.id === at));
  const ask = asks[index];
  const next = () => {
    if (ask.id !== SEND_ASK) { setAt(asks[index + 1].id); return; }
    setAnswers({}); setCode(""); setAgreed(false); setAt(asks[0].id);
  };
  const set = (id: string, value: string | boolean) => setAnswers((current) => ({ ...current, [id]: value }));
  const label = ask.kind === "field" ? nextLabel(ask.field, answers[ask.field.id], ask.field.id === "phone" && verify) : ask.kind === "code" ? "확인" : outcome.waitlist ? "대기 신청하기" : "신청하기";
  return (
    <section className={styles.preview} aria-label="참가자가 보는 신청 화면 미리보기" data-form-preview={ask.id}>
      <DeviceFrame variant="phone" viewportHeight={640} maxDisplayWidth={300} scrollLabel="신청 화면">
        <AttendeeSurface color={accent} className={styles.phone}>
          <div className={`${applyStyles.apply} ${styles.screen}`}>
            <AskTop heading="p" place={{ now: index + 1, all: asks.length }} back={index > 0 ? (props) => <button type="button" {...props} aria-label="이전 질문" onClick={() => setAt(asks[index - 1].id)} /> : undefined} />
            <div className={applyStyles.body} key={ask.id}>
              {index === 0 ? <div className={applyStyles.event} inert><strong>{eventName}</strong><PublicEventContext slug={slug} context={context} align="start" /></div> : null}
              {ask.kind === "field" ? (
                <FieldAsk field={ask.field} value={answers[ask.field.id]} idPrefix="preview-" sub={index === 0 ? outcomeWords(outcome) : ask.field.id === "phone" && verify ? "이 번호로 인증번호를 보냅니다." : undefined}
                  onValue={(value) => set(ask.field.id, value)} onPick={(value) => { set(ask.field.id, value); next(); }} />
              ) : ask.kind === "code" ? (
                <CodeAsk idPrefix="preview-" number={phoneWords(typeof answers.phone === "string" && answers.phone ? answers.phone : SAMPLE_PHONE)} contact={contact} value={code} onValue={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))} onAgain={() => setCode("")} />
              ) : (
                <SendAsk idPrefix="preview-" consentText={consentText} consentVersion={consentVersion} contact={contact} applyAs={applyAsWords(answers)} agreed={agreed} onAgree={setAgreed} />
              )}
            </div>
          </div>
          {label ? <BottomAction label="미리보기 넘기기" placement="inside" primary={{ label, onClick: next }} /> : null}
        </AttendeeSurface>
      </DeviceFrame>
    </section>
  );
}
