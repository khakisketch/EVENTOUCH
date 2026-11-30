"use client";

import { useEffect, useRef } from "react";
import type { RosterAddAnswers, RosterAddField } from "../../../../../lib/roster-add-form";
import styles from "./participants.module.css";

// The published application's own questions inside 참가자 추가. A required one
// is always on screen; optional ones wait behind one disclosure so the first
// view stays as short as the form the operator already knows.
export default function RosterAddAnswers({ fields, answers, errorField, onChange }: {
  fields: RosterAddField[];
  answers: RosterAddAnswers;
  errorField: string | null;
  onChange: (id: string, value: string | boolean) => void;
}) {
  const required = fields.filter((field) => field.required);
  const optional = fields.filter((field) => !field.required);
  const disclosure = useRef<HTMLDetailsElement>(null);
  const errorInOptional = optional.some((field) => field.id === errorField);
  useEffect(() => {
    if (errorInOptional && disclosure.current) disclosure.current.open = true;
  }, [errorInOptional]);

  function control(field: RosterAddField) {
    const id = `participant-add-answer-${field.id}`;
    const value = answers[field.id];
    const invalid = errorField === field.id || undefined;
    if (field.type === "checkbox") {
      return (
        <div key={field.id}>
          <label htmlFor={id}>
            <input id={id} type="checkbox" checked={value === true} aria-invalid={invalid} required={field.required}
              onChange={(event) => onChange(field.id, event.target.checked)} />
            {" "}{field.label}{field.required ? "" : " (선택)"}
          </label>
        </div>
      );
    }
    const text = typeof value === "string" ? value : "";
    return (
      <div key={field.id}>
        <label htmlFor={id}>{field.label}{field.required ? "" : " (선택)"}</label>
        {field.type === "select" ? (
          <select id={id} value={field.options.includes(text) ? text : ""} aria-invalid={invalid} required={field.required}
            onChange={(event) => onChange(field.id, event.target.value)}>
            <option value="">{field.required ? "선택하세요" : "선택 안 함"}</option>
            {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        ) : (
          <input id={id} type={field.type === "email" ? "email" : "text"} maxLength={field.type === "email" ? 120 : 4000} value={text}
            aria-invalid={invalid} required={field.required} onChange={(event) => onChange(field.id, event.target.value)} />
        )}
      </div>
    );
  }

  return (
    <>
      {required.map(control)}
      {optional.length ? (
        <details className={styles.nametagDisclosure} ref={disclosure}>
          <summary data-disclosure-indicator="">추가 항목 {optional.length}개 (선택)</summary>
          <div className={styles.addOptional}>{optional.map(control)}</div>
        </details>
      ) : null}
    </>
  );
}
