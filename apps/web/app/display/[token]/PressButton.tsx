"use client";

import { useEffect, useState } from "react";
import type { BoardPress, PressAct } from "../../../lib/screen-press";
import styles from "./press-button.module.css";

// 경품 추첨 장면의 작은 버튼. 관객에게 보일 것이 아니므로 마우스를 움직이거나 화면을 만진 동안에만 나온다(FullscreenToggle과 같은 3초).
// 스페이스로도 된다는 것을 진행자에게 알리고, 키보드가 없는 터치 TV에서는 이 버튼으로 돌리고 멈춘다. 룰렛은 장면 안에 큰 버튼이 있다.
const IDLE_MS = 3000;
const WORDS: Record<PressAct, string> = { spin: "돌리기", stop: "멈추기", cell: "다음 칸 보이기", wheel: "" };

export default function PressButton({ press }: { press: BoardPress }) {
  const [awake, setAwake] = useState(true);
  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setAwake(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAwake(false), IDLE_MS);
    };
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
    };
  }, []);
  const words = press.offer ? WORDS[press.offer] : "";
  if (!words || press.held || press.notice) return null;
  return (
    <button type="button" className={styles.press} data-screen-press="" data-hidden={awake ? undefined : "true"} aria-keyshortcuts="Space" disabled={press.pending !== ""} onClick={press.press}>
      {words}<kbd>스페이스</kbd>
    </button>
  );
}
