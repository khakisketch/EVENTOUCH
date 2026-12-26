"use client";

import ProductButton from "../../ui/ProductButton";

import { useState } from "react";
import { RefreshIcon } from "./ConsoleIcons";
import styles from "./console-ui.module.css";

type ConsoleRefreshButtonProps = {
  label: string;
  /** Quiet extra for the tooltip only ("마지막 조회 18:40:17"); the accessible name stays `label`. */
  hint?: string;
  /** Visible words after the icon (codex 01: 「11:42 기준 새로고침」). The accessible name is then this text, so it contains what is drawn. */
  text?: string;
  onRefresh: () => void | Promise<unknown>;
  busy?: boolean;
  disabled?: boolean;
};

export default function ConsoleRefreshButton({
  label, hint, text, onRefresh, busy = false, disabled = false,
}: ConsoleRefreshButtonProps) {
  const [pending, setPending] = useState(false);
  const refreshing = busy || pending;

  async function activate() {
    if (refreshing || disabled) return;
    setPending(true);
    try {
      await onRefresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <ProductButton
        type="button"
        className={`button button-quiet ${text ? styles.refreshText : `console-icon-button ${styles.refreshTool}`}`}
        aria-label={text ?? label}
        title={hint ? `${label} · ${hint}` : label}
        busy={refreshing}
        aria-disabled={refreshing || undefined}
        disabled={disabled}
        icon={<RefreshIcon />}
        onClick={() => void activate()}
      >
        {text ? <span>{text}</span> : null}
      </ProductButton>
      <span className="sr-only" role="status">{refreshing ? "새로고침 중" : ""}</span>
    </>
  );
}
