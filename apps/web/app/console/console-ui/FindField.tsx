"use client";

import { SearchIcon } from "./ConsoleIcons";
import styles from "./find-field.module.css";

/** 목록에서 찾기: 돋보기가 붙은 한 칸. 무엇으로 찾는지는 placeholder가 말한다. */
export default function FindField({ id, label, placeholder, value, onValue, className }: { /** 다른 곳에서 이 칸으로 초점을 옮길 때만. */ id?: string; /** 보조 기술에 읽히는 이름. */ label: string; placeholder: string; value: string; onValue: (value: string) => void; className?: string }) {
  return (
    <label className={[styles.find, className].filter(Boolean).join(" ")}>
      <span className="sr-only">{label}</span>
      <SearchIcon />
      <input id={id} type="search" maxLength={100} placeholder={placeholder} value={value} onChange={(event) => onValue(event.target.value)} />
    </label>
  );
}
