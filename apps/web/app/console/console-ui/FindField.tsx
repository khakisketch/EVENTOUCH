"use client";

import { SearchIcon } from "./ConsoleIcons";
import styles from "./find-field.module.css";

/** 목록에서 찾기: 돋보기가 붙은 한 칸. 무엇으로 찾는지는 placeholder가 말한다. */
export default function FindField({ label, placeholder, value, onValue, className }: { /** 보조 기술에 읽히는 이름. */ label: string; placeholder: string; value: string; onValue: (value: string) => void; className?: string }) {
  return (
    <label className={[styles.find, className].filter(Boolean).join(" ")}>
      <span className="sr-only">{label}</span>
      <SearchIcon />
      <input type="search" maxLength={100} placeholder={placeholder} value={value} onChange={(event) => onValue(event.target.value)} />
    </label>
  );
}
