"use client";

// W37: the result of something just done. It floats over the page, so nothing moves, and leaves by itself.
// Only for success: a failure, an unconfirmed request or anything needing an action stays on the page.
import { useEffect, useState } from "react";
import { CheckIcon } from "./ConsoleIcons";
import styles from "./console-toast.module.css";

const SHOW_MS = 5000;

export default function ConsoleToast({ message }: { message: string }) {
  const [shown, setShown] = useState("");
  useEffect(() => {
    setShown(message);
    if (!message) return;
    const timer = window.setTimeout(() => setShown(""), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [message]);
  // The live region is always mounted so a later message is announced.
  return (
    <div className={styles.region} role="status">
      {shown ? <p className={styles.toast}><CheckIcon />{shown}</p> : null}
    </div>
  );
}
