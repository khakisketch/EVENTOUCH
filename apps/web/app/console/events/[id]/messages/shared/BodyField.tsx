"use client";

// 보낼 내용을 적는 칸과 「받는 사람마다 바뀌는 자리」 버튼. 보내기·템플릿·자동 안내가 같은 것을 쓴다.
// 칸에는 [이름]으로 보이고, 부르는 쪽과 주고받는 글은 늘 저장하는 모양({{이름}})이다(slot-words).

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { StepChips, StepTextarea } from "../../../../console-ui/StepParts";
import { BODY_MAX, WRITTEN_SLOTS, huggedSlots, putSlot, shownBody, slotNames, slotWord, writtenBody } from "./slot-words";
import styles from "./body-field.module.css";

/** 「- 변경 전: 」처럼 뒤를 비워 둔 줄. */
const BLANK_LINE = /^[^\n:]{1,20}:[ \t]*$/m;

/** 칸을 떠난 자리. at = 칸에 보이는 글에서의 커서, hugged = 그 칸이 괄호 하나로 보이던 자리. */
export type BodyCaret = { at: readonly [number, number]; hugged: readonly string[] };

export default function BodyField({ value, onValue, slots = WRITTEN_SLOTS, length, placeholder = "보낼 내용을 적어 주세요", disabled, caret }: {
  value: string;
  onValue: (body: string) => void;
  slots?: readonly string[];
  /** 「30자 · 단문」. */
  length?: string;
  placeholder?: string;
  disabled?: boolean;
  /** 다른 질문에 다녀와도 남는 커서 자리. 없거나 비었으면 비워 둔 줄이나 글의 끝에서 시작한다. */
  caret?: RefObject<BodyCaret | null>;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [hugged] = useState(() => caret?.current?.hugged ?? huggedSlots(value));
  // 이 글에 있었던 자리: 괄호를 지웠다가 다시 적어도 같은 자리로 읽는다.
  const seen = useRef(new Set<string>());
  useEffect(() => { for (const name of slotNames(value)) seen.current.add(name); }, [value]);
  useEffect(() => {
    const box = field.current;
    if (!box) return;
    const blank = BLANK_LINE.exec(box.value);
    const end = blank ? blank.index + blank[0].length : box.value.length;
    const [from, to] = caret?.current?.at ?? [end, end];
    box.setSelectionRange(from, to);
    return () => { if (caret) caret.current = { at: [box.selectionStart, box.selectionEnd], hugged }; };
  }, [caret, hugged]);

  /** 버튼으로 자리를 넣은 뒤 커서가 갈 곳. 글이 바뀌자마자 옮긴다: 한 박자라도 늦으면 그사이 친 글자가 엉뚱한 곳에 들어간다. */
  const landing = useRef<number | null>(null);
  function land() {
    const box = field.current;
    if (!box || landing.current === null) return;
    box.focus(); box.setSelectionRange(landing.current, landing.current);
    landing.current = null;
  }
  useLayoutEffect(land);

  function insert(word: string) {
    const box = field.current;
    const end = shownBody(value, hugged).length;
    const put = putSlot(value, slots.find((slot) => slotWord(slot) === word) ?? word, box ? [box.selectionStart, box.selectionEnd] : [end, end], hugged);
    landing.current = put.caret;
    if (put.body === value) land(); else onValue(put.body);
  }
  return (
    <>
      <StepTextarea field={field} label="보낼 내용" value={shownBody(value, hugged)} placeholder={placeholder} maxLength={BODY_MAX} rows={4} disabled={disabled} onValue={(typed) => onValue(writtenBody(typed, value, [...slots, ...seen.current], hugged))} />
      <div className={styles.meta}><span>누르면 받는 사람마다 알맞게 들어갑니다</span>{length ? <span id="message-length">{length}</span> : null}</div>
      <div className={styles.slots}><StepChips label="받는 사람마다 바뀌는 자리 넣기" items={slots.map(slotWord)} onPick={insert} /></div>
    </>
  );
}
