import type { ReactNode, Ref } from "react";
import { answerProblem, askWords, maxLengthOf, type Answer } from "./apply-model";
import type { PublishedField } from "./register-data";
import styles from "./apply.module.css";

// 참가 신청의 한 화면: 위에 뒤로 가기와 진행 줄, 가운데 질문 하나와 답 칸, 아래 버튼 하나(버튼은 부르는 쪽이 그린다).
// 콘솔 「양식 설정」의 휴대폰 미리보기도 같은 것을 그려서, 미리보기와 실제 화면이 달라지지 않는다.

const BackArrow = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none">
    <path d="M19 12H5m7 7-7-7 7-7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Tick = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none">
    <path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** 위 줄: 뒤로 가기와 화면 이름, 어디까지 왔는지. */
export function AskTop({ back, place, heading: Heading = "h1" }: {
  /** 뒤로 가기 버튼이나 링크. 갈 곳이 없으면 비운다. */
  back?: (props: { className: string; children: ReactNode }) => ReactNode;
  place?: { now: number; all: number };
  heading?: "h1" | "p";
}) {
  return (
    <header className={styles.top}>
      <div className={styles.topRow}>
        {back?.({ className: styles.back, children: <BackArrow /> })}
        <Heading className={styles.title}>참가 신청</Heading>
      </div>
      {place ? (
        <div className={styles.progress} role="progressbar" aria-label="신청 진행" aria-valuemin={1} aria-valuemax={place.all} aria-valuenow={place.now}
          aria-valuetext={`${place.all}개 중 ${place.now}번째`}>
          <span style={{ inlineSize: `${(place.now / place.all) * 100}%` }} />
        </div>
      ) : null}
    </header>
  );
}

export function AskHead({ children, sub, answerId, headingRef, id }: {
  children: ReactNode; sub?: ReactNode; /** 답 칸이 하나면 질문이 그 칸의 이름이 된다. */ answerId?: string; headingRef?: Ref<HTMLHeadingElement>; id?: string;
}) {
  return (
    <div className={styles.head}>
      <h2 className={styles.question} ref={headingRef} tabIndex={-1} id={id}>{answerId ? <label htmlFor={answerId}>{children}</label> : children}</h2>
      {sub ? <div className={styles.sub}>{sub}</div> : null}
    </div>
  );
}

const autoFillOf = (field: PublishedField): string | undefined =>
  field.id === "phone" ? "tel"
  : field.id === "name" ? "name"
  : field.id === "email" ? "email"
  : field.id === "company" ? "organization"
  : undefined;

/** 항목 하나를 묻는 화면. 보기가 있는 항목은 고르면 바로 다음으로 간다. */
export function FieldAsk({ field, value, error = "", busy = false, sub, idPrefix = "", headingRef, onValue, onPick, children }: {
  field: PublishedField; value: Answer; error?: string; busy?: boolean; sub?: ReactNode; idPrefix?: string; headingRef?: Ref<HTMLHeadingElement>;
  onValue?: (value: string) => void; onPick?: (value: string | boolean) => void; children?: ReactNode;
}) {
  const id = `${idPrefix}field-${field.id}`;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const choices: Array<{ value: string | boolean; label: string }> | null = field.type === "select"
    ? field.options.map((option) => ({ value: option, label: option }))
    : field.type === "checkbox" ? [{ value: true, label: "네" }, ...(field.required ? [] : [{ value: false, label: "아니요" }])] : null;
  const hint = field.id === "phone" ? "숫자만 적어도 됩니다. 예: 01012345678" : !field.required ? (choices ? "고르지 않고 넘어가도 됩니다." : "적지 않고 넘어가도 됩니다.") : "";
  const subs = sub || hint ? <>{sub ? <p>{sub}</p> : null}{hint ? <p id={hintId}>{hint}</p> : null}</> : null;
  const problem = error ? <p id={errorId} role="alert" className={styles.error}>{error}</p> : null;
  if (choices) {
    return (
      <>
        <AskHead id={id} headingRef={headingRef} sub={subs}>{askWords(field)}</AskHead>
        <div className={styles.answer}>
          <div className={styles.choices} role="group" aria-labelledby={id} aria-describedby={error ? errorId : undefined}>
            {choices.map((choice) => (
              <button key={String(choice.value)} type="button" className={styles.choice} aria-pressed={value === choice.value} disabled={busy}
                data-answer={String(choice.value)} onClick={() => onPick?.(choice.value)}>
                <span>{choice.label}</span>{value === choice.value ? <Tick /> : null}
              </button>
            ))}
          </div>
          {problem}
          {children}
        </div>
      </>
    );
  }
  return (
    <>
      <AskHead answerId={id} headingRef={headingRef} sub={subs}>{askWords(field)}</AskHead>
      <div className={styles.answer}>
        <input
          id={id}
          className={styles.input}
          type={field.type === "email" ? "email" : field.id === "phone" ? "tel" : "text"}
          inputMode={field.id === "phone" ? "tel" : undefined}
          autoComplete={autoFillOf(field)}
          enterKeyHint="next"
          maxLength={maxLengthOf(field)}
          value={typeof value === "string" ? value : ""}
          readOnly={busy}
          onChange={(event) => onValue?.(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hint ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined}
          required={field.required}
        />
        {problem}
        {children}
      </div>
    </>
  );
}

/** 아래 버튼에 쓸 말. 보기를 고르는 항목은 아직 고르지 않았으면 버튼이 없다(고르면 바로 넘어간다). */
export function nextLabel(field: PublishedField, value: Answer, sendsCode: boolean): string | null {
  if (sendsCode) return "인증번호 받기";
  const empty = value === undefined || value === "";
  if (empty && !field.required) return "건너뛰기";
  if ((field.type === "select" || field.type === "checkbox") && answerProblem(field, value)) return null;
  return "다음";
}
