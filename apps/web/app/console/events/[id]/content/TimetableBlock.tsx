"use client";

import { useEffect, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import { consoleFetch } from "../../../../../lib/console-api";
import styles from "./content.module.css";

// The event-wide timetable picture shown on the attendee 프로그램 page.
// Mirrors server/commands/preparation.js saveTimetable: PNG/JPEG under 500KB,
// a description is required, and every write carries the state it replaced so
// a second operator's change is reported instead of overwritten. Saving is the
// publication (no draft), so the copy says so.
export type Timetable = { fileId: string; name: string; alt: string };

const MAX_BYTES = 499999;
const ALT_MAX = 240;
const FILE_HELP = "JPG 또는 PNG, 500KB 미만. 저장하면 바로 참가자 「프로그램」 화면에 보입니다.";

function newId(): string {
  return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `web-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

export default function TimetableBlock({ eventId, timetable, canWrite, archived, onSaved }: {
  eventId: string;
  timetable: Timetable | null;
  canWrite: boolean;
  archived: boolean;
  onSaved: () => Promise<unknown>;
}) {
  const [alt, setAlt] = useState(timetable?.alt ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field: "file" | "alt" | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const baseRef = useRef(timetable);
  const attemptRef = useRef<{ key: string; uploadId: string; commandId: string } | null>(null);
  const altRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // A refreshed server state replaces the form unless the operator is mid-edit.
  const savedKey = `${timetable?.fileId ?? ""}|${timetable?.alt ?? ""}`;
  useEffect(() => {
    baseRef.current = timetable;
    setAlt(timetable?.alt ?? "");
    setFile(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const shownSrc = preview ?? (timetable ? `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(timetable.fileId)}` : null);
  const dirty = Boolean(file) || (timetable !== null && alt !== timetable.alt);
  const locked = busy || archived;

  async function send(body: { timetable: { image: { fileId: string }; alt: string } | null }, key: string) {
    const base = baseRef.current;
    const attempt = attemptRef.current?.key === key ? attemptRef.current : { key, uploadId: newId(), commandId: newId() };
    attemptRef.current = attempt;
    let fileId = base?.fileId ?? "";
    if (body.timetable && file) {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(file.name)}&commandId=${encodeURIComponent(attempt.uploadId)}`, {
        method: "POST", headers: { "content-type": file.type }, body: file,
      });
      const data = await response.json().catch(() => null) as { file?: { fileId?: unknown }; error?: unknown } | null;
      if (!response.ok || typeof data?.file?.fileId !== "string") {
        throw Object.assign(new Error(typeof data?.error === "string" ? data.error : "이미지를 올리지 못했습니다. 다시 시도하세요."), { field: "file" });
      }
      fileId = data.file.fileId;
    }
    const payload = {
      timetable: body.timetable ? { image: { fileId: file ? fileId : (base?.fileId ?? "") }, alt: body.timetable.alt } : null,
      expected: { fileId: base?.fileId ?? "", alt: base?.alt ?? "" },
    };
    const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ commandId: attempt.commandId, command: "timetable.save", payload }),
    });
    const data = await response.json().catch(() => null) as { error?: unknown; field?: unknown } | null;
    if (!response.ok) {
      const field = data?.field === "timetableAlt" ? "alt" : data?.field === "timetable" ? "file" : null;
      throw Object.assign(new Error(typeof data?.error === "string" ? data.error : "저장하지 못했습니다. 다시 시도하세요."), { field });
    }
    attemptRef.current = null;
  }

  async function run(work: () => Promise<void>, done: string) {
    if (locked) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
      setFile(null);
      setConfirmRemove(false);
      await onSaved();
      setNotice(done);
    } catch (caught) {
      const field = (caught as { field?: "file" | "alt" | null }).field ?? null;
      setError({ message: caught instanceof Error ? caught.message : "저장하지 못했습니다.", field });
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const text = alt.trim();
    if (!file && !timetable) { setError({ message: "타임테이블 이미지를 선택하세요.", field: "file" }); fileRef.current?.focus(); return; }
    if (!text) { setError({ message: "이미지에 대한 설명을 입력하세요.", field: "alt" }); altRef.current?.focus(); return; }
    void run(() => send({ timetable: { image: { fileId: "" }, alt: text } }, `save:${file?.name ?? ""}:${file?.size ?? 0}:${text}`), "타임테이블을 저장했습니다. 참가자 화면에 바로 반영됩니다.");
  }

  const visible = timetable !== null || canWrite;
  if (!visible) return null;

  return (
    <section className={styles.timetable} aria-labelledby="content-timetable-title">
      <h3 className={styles.groupTitle} id="content-timetable-title">타임테이블 이미지</h3>
      <p className={styles.help}>참가자 「프로그램」 화면에 한 장으로 보이는 시간표입니다. 개별 일정과 별개로 올리며 게시 검토 없이 저장하면 바로 공개됩니다.</p>
      {shownSrc ? (
        <figure className={styles.timetablePreview}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shownSrc} decoding="async" alt={alt.trim() || timetable?.alt || "선택한 타임테이블 미리보기"} />
          {file ? <figcaption>저장 전 미리보기 · {file.name}</figcaption> : timetable ? <figcaption>{timetable.name || "등록된 이미지"}</figcaption> : null}
        </figure>
      ) : <p className={styles.help}>등록된 타임테이블 이미지가 없습니다. 참가자 화면에는 타임테이블 카드가 나오지 않습니다.</p>}
      {canWrite ? (
        <form className={styles.timetableForm} onSubmit={(event) => { event.preventDefault(); save(); }} noValidate>
          <div>
            <label htmlFor="content-timetable-file">{timetable ? "이미지 바꾸기" : "이미지 선택"}</label>
            <input id="content-timetable-file" ref={fileRef} type="file" accept="image/jpeg,image/png" disabled={locked}
              aria-describedby="content-timetable-help" aria-invalid={error?.field === "file" || undefined}
              onChange={(event) => {
                const picked = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!picked) return;
                if (!["image/jpeg", "image/png"].includes(picked.type) || picked.size <= 0 || picked.size > MAX_BYTES) {
                  setError({ message: "JPG 또는 PNG 중 500KB 미만 파일을 선택하세요.", field: "file" });
                  return;
                }
                setError(null);
                setNotice(null);
                setFile(picked);
              }} />
            <p className={styles.help} id="content-timetable-help">{FILE_HELP}</p>
          </div>
          <div>
            <label htmlFor="content-timetable-alt">이미지 설명</label>
            <textarea id="content-timetable-alt" ref={altRef} data-resize-none="true" rows={2} maxLength={ALT_MAX} value={alt} disabled={locked}
              aria-invalid={error?.field === "alt" || undefined}
              onChange={(event) => { setAlt(event.target.value); setError((current) => current?.field === "alt" ? null : current); }} />
            <p className={styles.help}>화면 낭독기와 이미지가 안 보일 때 대신 읽는 글입니다. 예: 「1층 로비·지하 1층 강당의 시간대별 프로그램표」</p>
          </div>
          {error ? <ConsoleFeedback kind="error">{error.message}</ConsoleFeedback> : null}
          {notice ? <ConsoleFeedback kind="success">{notice}</ConsoleFeedback> : null}
          <div className={styles.timetableActions}>
            <ProductButton type="submit" variant={dirty || !timetable ? "primary" : "ghost"} disabled={locked || (!dirty && Boolean(timetable))}
              title={archived ? "보관된 행사는 읽기 전용입니다." : undefined}>{busy ? "저장 중…" : "타임테이블 저장"}</ProductButton>
            {timetable ? <ProductButton type="button" variant="ghost" disabled={locked} onClick={() => setConfirmRemove(true)}>이미지 제거</ProductButton> : null}
          </div>
          {confirmRemove ? (
            <ConsoleConfirm
              summary="타임테이블 이미지를 제거할까요? 참가자 「프로그램」 화면에서 바로 사라지며, 같은 이미지는 다시 올려야 합니다."
              confirmLabel="제거하기"
              tone="danger"
              busy={busy}
              onConfirm={() => void run(() => send({ timetable: null }, "remove"), "타임테이블 이미지를 제거했습니다.")}
              onCancel={() => setConfirmRemove(false)}
            />
          ) : null}
        </form>
      ) : null}
    </section>
  );
}
