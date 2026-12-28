"use client";

import type { RosterAddAnswers, RosterAddField } from "../../../../../lib/roster-add-form";
import FieldLabel from "../../../console-ui/FieldLabel";

// The published application's own questions inside 참가자 추가, in the order the
// form asks them. Every question is on screen (owner 2026-12-25: no fold for the
// optional ones); the dialog shows them right after 이름·연락처·소속·이메일.
export default function RosterAddAnswers({ fields, answers, errorField, onChange }: {
  fields: RosterAddField[];
  answers: RosterAddAnswers;
  errorField: string | null;
  onChange: (id: string, value: string | boolean) => void;
}) {
  function control(field: RosterAddField) {
    const id = `participant-add-answer-${field.id}`;
    const value = answers[field.id];
    const invalid = errorField === field.id || undefined;
    if (field.type === "checkbox") {
      return (
        <div key={field.id}>
          <FieldLabel htmlFor={id} required={field.required}>
            <input id={id} type="checkbox" checked={value === true} aria-invalid={invalid} required={field.required}
              onChange={(event) => onChange(field.id, event.target.checked)} />
            {" "}{field.label}
          </FieldLabel>
        </div>
      );
    }
    const text = typeof value === "string" ? value : "";
    return (
      <div key={field.id}>
        <FieldLabel htmlFor={id} required={field.required}>{field.label}</FieldLabel>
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

  return <>{fields.map(control)}</>;
}
