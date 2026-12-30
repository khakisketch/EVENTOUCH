"use client";

import { useLayoutEffect, useRef } from "react";
import type { InputHTMLAttributes, ReactNode, RefObject } from "react";
import ProductInput from "../../ui/ProductInput";
import { CheckIcon, ChevronRightIcon, PlusIcon, XIcon } from "./ConsoleIcons";
import styles from "./step-dialog.module.css";

// 「하나씩 묻기」 팝업 안에 놓는 부품: 누르면 넘어가는 보기, 여러 개 고르는 보기, 밑줄 입력 칸, 추가 버튼.

type StepChoiceProps = {
  title: ReactNode;
  note?: ReactNode;
  icon?: ReactNode;
  tone?: "brand" | "info" | "plain" | "kakao";
  /** 오른쪽 끝의 짧은 말(방금 연결함, 연결 끊김). */
  tag?: ReactNode;
  tagTone?: "ok" | "wait" | "bad" | "plain";
  /** 하나만 고르는 보기에서 지금 고른 것. */
  selected?: boolean;
  /** 여러 개 고르는 보기. 값이 있으면 체크 칸을 그린다. */
  checked?: boolean;
  /** 다음 화면으로 넘어가는 보기에 붙는 화살표. */
  go?: boolean;
  /** 테두리 없는 줄. */
  flat?: boolean;
  disabled?: boolean;
  onPress: () => void;
  "data-choice"?: string;
};

export function StepChoice({ title, note, icon, tone = "brand", tag, tagTone = "ok", selected, checked, go, flat, disabled, onPress, "data-choice": choice }: StepChoiceProps) {
  const on = checked ?? selected ?? false;
  return (
    <button type="button" className={styles.choice} data-on={on || undefined} data-flat={flat || undefined} data-choice={choice}
      aria-pressed={checked !== undefined || selected !== undefined ? on : undefined} disabled={disabled} onClick={onPress}>
      {checked !== undefined ? <span className={styles.check} aria-hidden="true"><CheckIcon /></span> : null}
      {icon ? <span className={styles.icon} data-tone={tone} aria-hidden="true">{icon}</span> : null}
      <span className={styles.choiceText}><b>{title}</b>{note ? <small>{note}</small> : null}</span>
      {tag ? <span className={styles.tag} data-tone={tagTone}>{tag}</span> : null}
      {go ? <span className={styles.chevron} aria-hidden="true"><ChevronRightIcon /></span> : null}
    </button>
  );
}

/** 「바꿀 것을 누르세요」 목록의 한 줄: 작은 이름 + 지금 값. onPress가 없으면 읽기만 하는 줄이다. */
export function StepLine({ label, value, changed, disabled, onPress }: { label: ReactNode; value: ReactNode; changed?: boolean; disabled?: boolean; onPress?: () => void }) {
  if (!onPress) return <div className={styles.choice} data-flat="" data-still=""><span className={styles.choiceText}><small>{label}</small><b>{value}</b></span></div>;
  return (
    <button type="button" className={styles.choice} data-flat="" data-hot={changed || undefined} disabled={disabled} onClick={onPress}>
      <span className={styles.choiceText}><small>{label}</small><b>{value}</b></span>
      <span className={styles.chevron} aria-hidden="true"><ChevronRightIcon /></span>
    </button>
  );
}

type StepInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "size"> & {
  /** 화면에는 질문이 이름을 대신하므로 보조 기술에만 읽힌다. */
  label: string;
  value: string;
  onValue: (value: string) => void;
  numeric?: boolean;
  look?: "name" | "row" | "count" | "code" | "box";
  /** 커서 자리에 글을 끼워 넣을 때만. */
  field?: RefObject<HTMLInputElement | null>;
};

export function StepInput({ label, value, onValue, numeric, look = "name", className, maxLength = 100, field, ...props }: StepInputProps) {
  return (
    <ProductInput {...props} ref={field} aria-label={label} value={value} maxLength={maxLength} autoComplete={props.autoComplete ?? "off"} enterKeyHint="next"
      inputMode={numeric ? "numeric" : props.inputMode} className={[styles.input, className].filter(Boolean).join(" ")} data-look={look}
      onChange={(event) => onValue(numeric ? event.target.value.replace(/[^0-9]/g, "") : event.target.value)} />
  );
}

/** 글이 길어지면 스스로 늘어나는 여러 줄 칸. Enter는 줄을 바꾼다. */
export function StepTextarea({ label, value, onValue, placeholder, maxLength = 2000, rows = 4, disabled, field }: { label: string; value: string; onValue: (value: string) => void; placeholder?: string; maxLength?: number; rows?: number; disabled?: boolean; /** 커서 자리에 글을 끼워 넣을 때만. */ field?: RefObject<HTMLTextAreaElement | null> }) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = field ?? own;
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    box.style.blockSize = "auto";
    box.style.blockSize = `${box.scrollHeight + 2}px`;
  }, [value, ref]);
  return <textarea ref={ref} className={`product-native-field ${styles.textarea}`} aria-label={label} value={value} placeholder={placeholder} maxLength={maxLength} rows={rows} disabled={disabled} onChange={(event) => onValue(event.target.value)} />;
}

/** 번호·칸·단위를 한 줄에: 1등 [상품] [1] 명. drop을 주면 줄 끝에 이 줄을 지우는 ×가 붙는다. */
export function StepRow({ lead, children, unit, drop }: { lead?: ReactNode; children: ReactNode; unit?: ReactNode; drop?: { label: string; onPress: () => void } | null }) {
  return (
    <div className={styles.row}>
      {lead ? <b>{lead}</b> : null}{children}{unit ? <small>{unit}</small> : null}
      {drop ? <button type="button" className={styles.drop} aria-label={drop.label} onClick={drop.onPress}><XIcon /></button> : null}
    </div>
  );
}

export function StepAdd({ children, onPress, disabled }: { children: ReactNode; onPress: () => void; disabled?: boolean }) {
  return <button type="button" className={styles.add} onClick={onPress} disabled={disabled}><PlusIcon />{children}</button>;
}

/** 자주 쓰는 말을 눌러 칸을 채운다. */
export function StepChips({ label, items, onPick }: { label: string; items: readonly string[]; onPick: (value: string) => void }) {
  return <div className={styles.chips} role="group" aria-label={label}>{items.map((item) => <button key={item} type="button" onClick={() => onPick(item)}>{item}</button>)}</div>;
}

export function StepNote({ children, align = "start" }: { children: ReactNode; align?: "start" | "center" }) {
  return <p className={styles.note} data-align={align}>{children}</p>;
}

/** 이미 넣은 것 목록(문제·일정·상품 결과). */
export function StepList({ items, label }: { label: string; items: readonly { key: string; lead?: ReactNode; title: ReactNode; note?: ReactNode; end?: ReactNode; hot?: boolean }[] }) {
  return (
    <ol className={styles.list} aria-label={label}>
      {items.map((item) => (
        <li key={item.key} data-hot={item.hot || undefined}>
          {item.lead ? <b>{item.lead}</b> : null}
          <span>{item.title}{item.note ? <small>{item.note}</small> : null}</span>
          {item.end ?? null}
        </li>
      ))}
    </ol>
  );
}

/** 「09:00 부터 18:00 까지」. 행사 시간과 일정 시간이 함께 쓴다. */
export function TimeRange({ start, end, onValue }: { start: string; end: string; onValue: (next: { start?: string; end?: string }) => void }) {
  return (
    <>
      <StepRow unit="부터"><StepInput label="시작 시간" type="time" look="row" value={start} onValue={(value) => onValue({ start: value })} /></StepRow>
      <StepRow unit="까지"><StepInput label="끝나는 시간" type="time" look="row" value={end} onValue={(value) => onValue({ end: value })} /></StepRow>
    </>
  );
}

/** 「12월 16일부터 12월 23일까지」. 볼 기간을 고른다. */
export function DateRange({ start, end, onValue }: { start: string; end: string; onValue: (next: { start?: string; end?: string }) => void }) {
  return (
    <>
      <StepRow unit="부터"><StepInput label="시작하는 날" type="date" look="row" value={start} onValue={(value) => onValue({ start: value })} /></StepRow>
      <StepRow unit="까지"><StepInput label="끝나는 날" type="date" look="row" value={end} onValue={(value) => onValue({ end: value })} /></StepRow>
    </>
  );
}
