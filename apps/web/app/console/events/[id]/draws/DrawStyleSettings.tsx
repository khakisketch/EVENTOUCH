"use client";

import { useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ValidatedForm from "../../../../ui/ValidatedForm";
import ConsoleFormActions from "../../../console-ui/ConsoleFormActions";
import { consoleFetch } from "../../../../../lib/console-api";
import styles from "./draws.module.css";

// Look of the stage draw scene and the phone lucky-number card (LD-03).
// Everything is optional; "원래대로" leaves the original dark stage untouched.

export type DrawStyleValue = { textColor: string; bgColor: string; bgImage: { fileId: string; name: string } | null };

const BG_IMAGE_MAX_BYTES = 499999;
const HEX = /^#[0-9a-f]{6}$/i;

function randomId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `drawstyle-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export default function DrawStyleSettings({
  eventId,
  initial,
  disabled,
  post,
  onSaved,
}: {
  eventId: string;
  initial: DrawStyleValue;
  disabled: boolean;
  post: (command: string, payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onSaved: () => void;
}) {
  const [textColor, setTextColor] = useState(initial.textColor);
  const [bgColor, setBgColor] = useState(initial.bgColor);
  const [bgImage, setBgImage] = useState(initial.bgImage);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const dirty = textColor !== initial.textColor || bgColor !== initial.bgColor || (bgImage?.fileId ?? "") !== (initial.bgImage?.fileId ?? "");

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    if (!["image/png", "image/jpeg"].includes(file.type)) {
      setMessage({ tone: "error", text: "JPG 또는 PNG 이미지만 올릴 수 있습니다." });
      return;
    }
    if (file.size > BG_IMAGE_MAX_BYTES) {
      setMessage({ tone: "error", text: "배경 이미지는 500KB보다 작아야 합니다." });
      return;
    }
    setBusy(true);
    try {
      const response = await consoleFetch(
        `/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(file.name)}&commandId=${encodeURIComponent(randomId())}`,
        { method: "POST", headers: { "content-type": file.type }, body: file },
      );
      const data = (await response.json().catch(() => null)) as { file?: { fileId?: unknown; name?: unknown }; error?: unknown } | null;
      const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
      if (!response.ok || !/^[A-Za-z0-9_-]{1,160}$/.test(fileId)) {
        setMessage({ tone: "error", text: typeof data?.error === "string" ? data.error : "이미지를 올리지 못했습니다. 다시 시도하세요." });
        return;
      }
      setBgImage({ fileId, name: typeof data?.file?.name === "string" ? data.file.name : file.name });
    } catch {
      setMessage({ tone: "error", text: "이미지를 올리지 못했습니다. 연결을 확인하세요." });
    } finally {
      setBusy(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || disabled) return;
    setBusy(true);
    setMessage(null);
    try {
      await post("draw.style.save", { textColor, bgColor, bgImage: bgImage ? { fileId: bgImage.fileId } : null });
      setMessage({ tone: "ok", text: "럭키드로우 화면 꾸미기를 저장했습니다." });
      onSaved();
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "저장하지 못했습니다." });
    } finally {
      setBusy(false);
    }
  }

  function colorField(id: string, label: string, value: string, set: (next: string) => void) {
    return (
      <div className={styles.programField}>
        <label htmlFor={id}>{label}</label>
        <input id={id} type="color" value={HEX.test(value) ? value : "#000000"} disabled={disabled || busy || value === ""} onChange={(event) => set(event.target.value)} />
        <label className={styles.checkLine}>
          <input type="checkbox" checked={value === ""} disabled={disabled || busy} onChange={(event) => set(event.target.checked ? "" : "#ffffff")} />
          원래 색 사용
        </label>
      </div>
    );
  }

  return (
    <details className={styles.setupDetails} id="draws-style-setup" open>
      <summary className={styles.setupSummary} data-disclosure-indicator="">럭키드로우 화면 꾸미기 · 글자색 · 배경</summary>
      <ValidatedForm className={styles.configForm} onSubmit={save}>
        <div className={styles.configGrid}>
          {colorField("draw-style-text", "글자색", textColor, setTextColor)}
          {colorField("draw-style-bg", "배경색", bgColor, setBgColor)}
        </div>
        <div className={styles.programField}>
          <label htmlFor="draw-style-image">배경 이미지 (JPG·PNG, 500KB 미만)</label>
          <input id="draw-style-image" type="file" accept="image/png,image/jpeg" disabled={disabled || busy} onChange={(event) => { void chooseFile(event.target.files?.[0]); event.target.value = ""; }} />
          {bgImage ? (
            <p className={styles.hint}>
              {bgImage.name || "배경 이미지"}{" "}
              <ProductButton type="button" variant="ghost" disabled={disabled || busy} onClick={() => setBgImage(null)}>이미지 빼기</ProductButton>
            </p>
          ) : <p className={styles.hint}>이미지가 없으면 기본 무대 배경을 씁니다.</p>}
        </div>
        <p className={styles.hint}>전광판 럭키드로우 장면과 참가자 휴대폰의 럭키번호 카드에 적용됩니다.</p>
        {message ? <p role={message.tone === "error" ? "alert" : "status"} className={message.tone === "error" ? styles.fieldError : styles.hint}>{message.text}</p> : null}
        <ConsoleFormActions>
          <ProductButton type="submit" variant="secondary" disabled={disabled || busy || !dirty}>{busy ? "처리 중입니다" : "꾸미기 저장"}</ProductButton>
        </ConsoleFormActions>
      </ValidatedForm>
    </details>
  );
}
