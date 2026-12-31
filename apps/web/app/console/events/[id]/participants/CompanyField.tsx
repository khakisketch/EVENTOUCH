"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { ChevronRightIcon } from "../../../console-ui/ConsoleIcons";
import { suggestCompany } from "../../../../../lib/contact-normalize.cjs";
import { many } from "../../../../../lib/count-words";
import { roParticle } from "../../../../../lib/korean-particle.cjs";
import { companyMatches } from "../../../../../lib/roster-companies";
import styles from "./participants.module.css";

// 로/으로: a final consonant other than ㄹ takes 으로 (삼성전자로, 한울물산으로).
export function withRo(word: string): string {
  return `${word}${roParticle(word)}`;
}

/** 칸과 목록 사이, 목록과 화면 끝 사이. */
const GAP = 8;
/** 목록이 가장 길 때: 다섯 줄 반. 반 줄이 보여야 더 있는 줄을 안다. */
const LIST_MAX = 252;
/** 아래에 이만큼도 없으면 칸 위로 편다. */
const LIST_MIN = 140;

// 소속이 곧 그룹이다(소유자 2026-12-30): 칸을 누르면 이미 있는 소속이 사람 수와 함께 나오고, 없는 소속은 적으면 된다.
// A new name that looks like a well-used one (삼상전자 vs 삼성전자) gets a one-tap fix. Nothing is changed on its own.
export default function CompanyField({ id, value, onChange, counts, disabled = false, required = false, invalid = false }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  counts: Map<string, number>;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
}) {
  const listId = `${id}-options`;
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  /** 눌러서 열면 모두 보이고, 적기 시작하면 맞는 것만 남는다. */
  const [typing, setTyping] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = value.trim();
  const known = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"));
  const options = (typing ? known.filter(([name]) => companyMatches(name, typed)) : known).slice(0, 200);
  // 적은 것과 똑같은 소속 하나만 남았으면 더 고를 것이 없다.
  const showing = open && !disabled && options.length > 0 && !(typing && options.length === 1 && options[0][0] === typed);
  const hit = typed && !counts.has(typed) ? suggestCompany(typed, counts) : null;

  function show(all: boolean) {
    setOpen(true);
    setTyping(!all);
    setActive(-1);
  }
  function choose(name: string) {
    onChange(name);
    setOpen(false);
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // 한글을 조합하는 동안의 Enter·화살표는 글자를 정하는 키다.
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!known.length) return;
      event.preventDefault();
      if (!showing) { show(true); setActive(event.key === "ArrowDown" ? 0 : Math.min(known.length, 200) - 1); return; }
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => current < 0 ? (step > 0 ? 0 : options.length - 1) : (current + step + options.length) % options.length);
    } else if (event.key === "Enter" && showing && options[active]) {
      // 고르는 Enter다. 창을 등록하지 않는다.
      event.preventDefault();
      choose(options[active][0]);
    }
  }

  // Escape는 목록만 닫는다. 창은 document에서 듣고 있어, 이 칸에서 먼저 멈춘다.
  useEffect(() => {
    const input = field.current;
    if (!showing || !input) return;
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    };
    input.addEventListener("keydown", onEscape);
    return () => input.removeEventListener("keydown", onEscape);
  }, [showing]);

  // 창은 안에서 굴러가 목록을 자른다. 목록은 창 위에 따로 떠서(popover) 칸을 따라다닌다.
  useLayoutEffect(() => {
    const input = field.current, box = list.current;
    if (!showing || !input || !box) return;
    const place = () => {
      const at = input.getBoundingClientRect(), view = window.visualViewport;
      const top = view?.offsetTop ?? 0, bottom = top + (view?.height ?? window.innerHeight);
      const below = bottom - at.bottom - GAP * 2, above = at.top - top - GAP * 2;
      box.style.maxHeight = "";
      const up = below < Math.min(box.scrollHeight, LIST_MIN) && above > below;
      const height = Math.min(LIST_MAX, box.scrollHeight + box.offsetHeight - box.clientHeight, Math.max(up ? above : below, 0));
      box.style.maxHeight = `${height}px`;
      box.style.width = `${at.width}px`;
      box.style.left = `${at.left}px`;
      box.style.top = `${up ? at.top - GAP - height : at.bottom + GAP}px`;
    };
    if (typeof box.showPopover === "function" && !box.matches(":popover-open")) box.showPopover();
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [showing, options.length]);

  useEffect(() => {
    if (showing && active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [showing, active]);

  return (
    <>
      <div className={styles.companyPick} data-has-options={known.length ? "" : undefined}>
        <input ref={field} id={id} type="text" maxLength={200} value={value} disabled={disabled} autoComplete="off" required={required}
          placeholder={known.length ? "고르거나 새로 적으세요" : undefined}
          role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={showing} aria-controls={showing ? listId : undefined}
          aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
          aria-invalid={invalid || undefined} aria-describedby={`${id}-hint`}
          onChange={(event) => { onChange(event.target.value); show(!event.target.value.trim()); }}
          onFocus={() => show(true)} onClick={() => { if (!open) show(true); }} onBlur={() => setOpen(false)} onKeyDown={onKeyDown} />
        {known.length ? <ChevronRightIcon /> : null}
        {showing ? (
          // 목록을 눌러도 초점은 칸에 남는다: 칸이 초점을 잃으면 목록이 먼저 닫힌다.
          <div ref={list} id={listId} popover="manual" role="listbox" aria-label="이미 있는 소속" className={styles.companyList} onMouseDown={(event) => event.preventDefault()}>
            {options.map(([name, count], index) => (
              <div key={name} id={`${listId}-${index}`} role="option" aria-selected={name === typed} data-active={index === active || undefined} className={styles.companyOption} onClick={() => choose(name)}>
                <span>{name}</span><small>{many(count, "명")}</small>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <div id={`${id}-hint`} className={styles.companyHint} aria-live="polite">
        {hit ? (
          <>
            <span>이미 등록된 <b>{hit.company}</b>({hit.count}명)와 비슷합니다.</span>
            <ProductButton type="button" variant="ghost" disabled={disabled} onClick={() => onChange(hit.company)}>{withRo(hit.company)} 바꾸기</ProductButton>
          </>
        ) : null}
      </div>
    </>
  );
}
