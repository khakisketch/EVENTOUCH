"use client";

// 화면 내용 고르기: 독립 스크린 패널과 실시간 화면 보기가 함께 쓴다.
import { useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductSelect from "../../../../ui/ProductSelect";
import type { LiveDisplayOptions } from "../live/live-schedule";
import { CHECKIN_SECONDS, CHECKIN_SECONDS_DEFAULT, contentChoices, contentPayload, type ScreenContent, type ScreenDesk, type ScreenDrawProgram } from "./screens-model";
import styles from "./screens-panel.module.css";

/** 화면 내용 고르기: 고정 화면, 데스크별 체크인 결과(표시 시간 5~30초), 프로그램 장면. */
export default function ContentPicker({ idBase, options, desks, programs, disabled, actionLabel, onSubmit, compact = false }: {
  idBase: string; options: LiveDisplayOptions; desks: ScreenDesk[]; programs: ScreenDrawProgram[]; disabled: boolean; actionLabel: string;
  onSubmit: (content: ScreenContent, label: string) => void;
  /** 좁은 서랍용: 도움말을 한 줄로 줄인다. */
  compact?: boolean;
}) {
  const choices = contentChoices(options, desks, programs);
  const [value, setValue] = useState("");
  const [seconds, setSeconds] = useState(String(CHECKIN_SECONDS_DEFAULT));
  const current = choices.find((choice) => choice.value === value);
  const content = current ? contentPayload(current.value, Number(seconds)) : null;
  const group = (name: "fixed" | "desk" | "program") => choices.filter((choice) => choice.group === name);
  return (
    <div className={styles.inline}>
      <div className={styles.field}>
        <label htmlFor={`${idBase}-content`}>화면 내용</label>
        <ProductSelect id={`${idBase}-content`} aria-describedby={`${idBase}-content-hint`} value={current ? value : ""} disabled={disabled} onChange={(event) => setValue(event.target.value)}>
          <option value="">내용을 고르세요</option>
          <optgroup label="기본 화면">{group("fixed").map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</optgroup>
          {group("desk").length ? <optgroup label="데스크 체크인 결과">{group("desk").map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</optgroup> : null}
          {group("program").length ? <optgroup label="프로그램 장면">{group("program").map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</optgroup> : null}
        </ProductSelect>
        <p className={styles.note} id={`${idBase}-content-hint`}>{compact ? "‘프로그램 장면’을 고르면 그 프로그램에 고정됩니다." : "‘프로그램 장면’을 고르면 이 TV는 그 프로그램에 고정됩니다. ‘행사 대형 화면과 같게’로 둔 스크린은 프로그램 화면에서 ‘…’ 화면 띄우기를 누를 때마다 함께 바뀝니다."}</p>
      </div>
      {current?.group === "desk" ? (
        <div className={styles.field}>
          <label htmlFor={`${idBase}-seconds`}>결과 표시 시간</label>
          <ProductSelect id={`${idBase}-seconds`} value={seconds} disabled={disabled} onChange={(event) => setSeconds(event.target.value)}>
            {CHECKIN_SECONDS.map((item) => <option key={item} value={item}>{item}초</option>)}
          </ProductSelect>
        </div>
      ) : null}
      <ProductButton type="button" variant="ghost" disabled={disabled || !content || !current}
        onClick={() => { if (content && current) onSubmit(content, current.group === "desk" ? `${current.label} · ${seconds}초` : current.label); }}>{actionLabel}</ProductButton>
    </div>
  );
}
