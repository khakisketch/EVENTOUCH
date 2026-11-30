"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./fullscreen-toggle.module.css";

// The venue screen runs on an external monitor. Guests should never see a
// control, so the button only appears while the operator moves the mouse (or
// focuses it) in a normal window, and never inside the console's preview frame.
// F toggles full screen too; Esc leaves it the browser's own way.
const IDLE_MS = 3000;

export default function FullscreenToggle() {
  const [available, setAvailable] = useState(false);
  const [full, setFull] = useState(false);
  const [awake, setAwake] = useState(true);
  const [focused, setFocused] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let framed = true;
    try { framed = window.self !== window.top; } catch { framed = true; }
    if (framed || !document.fullscreenEnabled) return;
    setAvailable(true);

    const wake = () => {
      setAwake(true);
      document.documentElement.removeAttribute("data-screen-idle");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        setAwake(false);
        if (document.fullscreenElement) document.documentElement.setAttribute("data-screen-idle", "");
      }, IDLE_MS);
    };
    // The button unmounts while full screen without a blur event, so focus is reset here.
    const onChange = () => { setFull(Boolean(document.fullscreenElement)); setFocused(false); wake(); };
    const onKey = (event: KeyboardEvent) => {
      // event.code keeps F working while the laptop is in Korean input mode (ㄹ).
      if (event.code !== "KeyF" && event.key !== "f" && event.key !== "F") return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      event.preventDefault();
      void toggle();
    };
    wake();
    document.addEventListener("fullscreenchange", onChange);
    window.addEventListener("pointermove", wake);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer.current);
      document.documentElement.removeAttribute("data-screen-idle");
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!available || full) return null;
  return (
    <button
      type="button"
      className={styles.toggle}
      data-hidden={!awake && !focused ? "true" : undefined}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onClick={() => void toggle()}
      aria-keyshortcuts="F"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></svg>
      전체화면
    </button>
  );
}

async function toggle() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
  } catch {
    // The browser refused (no user gesture or policy). The board keeps showing; nothing to recover.
  }
}
