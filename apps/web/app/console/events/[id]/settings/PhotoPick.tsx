"use client";

// 사진 한 장 고르기: 고른 사진을 바로 보이고, 다른 사진으로 바꾸거나 뺀다. 행사장 안내도, 일정 사진, 시간표 사진이 함께 쓴다.

import { useId, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { ImageIcon } from "../../../console-ui/ConsoleIcons";
import { eventFileUrl, uploadEventFile, uploadPicture, type EventFile } from "../event-files";
import look from "../look-parts.module.css";
import styles from "./setup.module.css";

const PDF_MAX = 600000;

export default function PhotoPick({ eventId, name, value, pdf = false, limit, disabled, onValue, onBusy, onError }: {
  eventId: string; /** 무엇의 사진인지(안내도, 일정 사진). */ name: string; value: EventFile | null; /** 사진 대신 PDF 파일. */ pdf?: boolean; /** 서버가 더 크게 받는 사진(배치도). */ limit?: { max?: number; webp?: boolean }; disabled?: boolean;
  onValue: (file: EventFile | null) => void; onBusy?: (busy: boolean) => void; onError: (message: string) => void;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const work = (on: boolean) => { setBusy(on); onBusy?.(on); };
  async function pick(file: File | undefined) {
    if (!file || busy) return;
    onError("");
    if (pdf && file.type !== "application/pdf") { onError("PDF 파일만 올릴 수 있습니다."); return; }
    if (pdf && file.size > PDF_MAX) { onError("파일은 600KB보다 작아야 합니다."); return; }
    work(true);
    try { onValue(pdf ? await uploadEventFile(eventId, file) : await uploadPicture(eventId, file, limit)); } catch (error) { onError(error instanceof Error ? error.message : "올리지 못했습니다. 다시 골라 주세요."); } finally { work(false); }
  }
  const kind = pdf ? "파일" : "사진";
  return (
    <div className={styles.photo}>
      {value && !pdf ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={eventFileUrl(eventId, value.fileId)} alt={name} decoding="async" />
      ) : value ? <p className={look.fileName}>{value.name || "올린 파일"}</p> : null}
      <input ref={field} id={id} type="file" className="sr-only" tabIndex={-1} aria-label={`${name} ${kind} 고르기`} accept={pdf ? "application/pdf" : "image/png,image/jpeg,image/webp"} disabled={disabled || busy}
        onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = ""; }} />
      <div className={look.buttons}>
        <ProductButton type="button" variant="secondary" icon={<ImageIcon />} busy={busy} disabled={disabled} onClick={() => field.current?.click()}>{value ? `다른 ${kind}${pdf ? "로" : "으로"} 바꾸기` : `${kind} 고르기`}</ProductButton>
        {value ? <ProductButton type="button" variant="ghost" disabled={disabled || busy} onClick={() => onValue(null)}>빼기</ProductButton> : null}
      </div>
    </div>
  );
}
