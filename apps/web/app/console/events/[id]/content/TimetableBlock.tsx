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
//
// The write itself goes through ContentWorkspace's command path (onSave): its
// idempotency id comes from the full payload (expected included), and a lost
// response becomes the same "확인 필요" receipt every content command uses. The
// block stays mounted (hidden) while another tab or editor is open so a chosen
// file and its upload identity survive.
export type Timetable = { fileId: string; name: string; alt: string };

const MAX_BYTES = 499999;
const ALT_MAX = 240;
const FILE_HELP = "JPG 또는 PNG, 500KB 미만. 저장하면 바로 참가자 「행사 안내」 화면에 보입니다.";

function newId(): string {
  return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `web-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

type Problem = { message: string; field: string | null };

export default function TimetableBlock({ eventId, timetable, canWrite, archived, receiptBlocked, transientBusy, awaitingReceipt, onSave, onReload, onDirtyChange }: {
  eventId: string;
  timetable: Timetable | null;
  canWrite: boolean;
  archived: boolean;
  /** Another content write has an unconfirmed outcome (its recovery panel resolves it). */
  receiptBlocked: boolean;
  /** Something else is in flight or being checked; nothing to adopt when it ends. */
  transientBusy: boolean;
  /** This block's own save has no confirmed outcome yet (the recovery panel above resolves it). */
  awaitingReceipt: boolean;
  onSave: (payload: Record<string, unknown>) => Promise<unknown>;
  onReload: () => Promise<unknown>;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [alt, setAlt] = useState(timetable?.alt ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [sync, setSync] = useState(0);
  // The state the operator started editing from: it is the `expected` of the next write.
  const baseRef = useRef<Timetable | null>(timetable);
  const latestRef = useRef(timetable);
  latestRef.current = timetable;
  const uploadRef = useRef<{ key: string; commandId: string; fileId: string } | null>(null);
  const altRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const wasLocked = useRef(false);

  // Only an unconfirmed receipt ending means the server value may have changed underneath: adopt it then.
  const locked = receiptBlocked || awaitingReceipt;
  const dirty = Boolean(file) || alt !== (baseRef.current?.alt ?? "");

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  function adoptLatest() {
    baseRef.current = latestRef.current;
    setAlt(latestRef.current?.alt ?? "");
    setFile(null);
    uploadRef.current = null;
    setError(null);
  }

  // A refreshed server state replaces the form only while nothing is being edited;
  // an edit in progress keeps the `expected` it began from, so a second operator's change still conflicts.
  const savedKey = `${timetable?.fileId ?? ""}|${timetable?.alt ?? ""}`;
  useEffect(() => {
    if (!dirty) { baseRef.current = timetable; setAlt(timetable?.alt ?? ""); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);
  // The explicit "load latest" (and a resolved receipt) always take the server's value.
  useEffect(() => { if (sync > 0) adoptLatest(); }, [sync]);
  useEffect(() => {
    if (wasLocked.current && !locked) { adoptLatest(); setNotice(null); }
    wasLocked.current = locked;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const shownSrc = preview ?? (timetable ? `/api/events/${encodeURIComponent(eventId)}/files/${encodeURIComponent(timetable.fileId)}` : null);
  const inert = busy || archived || locked || transientBusy;

  async function upload(picked: File): Promise<string> {
    const key = `${picked.name}:${picked.size}:${picked.lastModified}`;
    const attempt = uploadRef.current?.key === key ? uploadRef.current : { key, commandId: newId(), fileId: "" };
    uploadRef.current = attempt;
    if (attempt.fileId) return attempt.fileId;
    const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(picked.name)}&commandId=${encodeURIComponent(attempt.commandId)}`, {
      method: "POST", headers: { "content-type": picked.type }, body: picked,
    });
    const data = await response.json().catch(() => null) as { file?: { fileId?: unknown }; error?: unknown } | null;
    if (!response.ok || typeof data?.file?.fileId !== "string") {
      const definitive = !response.ok && response.status >= 400 && response.status < 500 && ![408, 425, 429].includes(response.status);
      if (definitive) uploadRef.current = null;
      throw Object.assign(new Error(definitive && typeof data?.error === "string" ? data.error : "이미지를 올리지 못했습니다. 같은 파일로 다시 저장하세요."), { field: "file" });
    }
    attempt.fileId = data.file.fileId;
    return attempt.fileId;
  }

  async function run(work: () => Promise<{ saved: Timetable | null }>, done: string) {
    if (inert) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { saved } = await work();
      baseRef.current = saved;
      latestRef.current = saved;
      setAlt(saved?.alt ?? "");
      setFile(null);
      uploadRef.current = null;
      setConfirmRemove(false);
      setNotice(done);
    } catch (caught) {
      const field = (caught as { field?: string | null }).field ?? null;
      setError({ message: caught instanceof Error ? caught.message : "저장하지 못했습니다.", field });
    } finally {
      setBusy(false);
    }
  }

  function expected() {
    return { fileId: baseRef.current?.fileId ?? "", alt: baseRef.current?.alt ?? "" };
  }

  function save() {
    const text = alt.trim();
    if (!file && !baseRef.current) { setError({ message: "타임테이블 이미지를 선택하세요.", field: "file" }); fileRef.current?.focus(); return; }
    if (!text) { setError({ message: "이미지에 대한 설명을 입력하세요.", field: "alt" }); altRef.current?.focus(); return; }
    const picked = file;
    void run(async () => {
      const fileId = picked ? await upload(picked) : baseRef.current!.fileId;
      await onSave({ timetable: { image: { fileId }, alt: text }, expected: expected() });
      return { saved: { fileId, name: picked?.name ?? baseRef.current?.name ?? "", alt: text } };
    }, "타임테이블을 저장했습니다. 참가자 화면에 바로 반영됩니다.");
  }

  function remove() {
    void run(async () => {
      await onSave({ timetable: null, expected: expected() });
      return { saved: null };
    }, "타임테이블 이미지를 제거했습니다.");
  }

  async function reloadLatest() {
    if (inert) return;
    setBusy(true);
    try {
      await onReload();
      setSync((value) => value + 1);
    } catch {
      setError({ message: "최신 타임테이블을 불러오지 못했습니다. 연결을 확인하고 다시 시도하세요.", field: null });
    } finally { setBusy(false); }
  }

  if (!timetable && !canWrite) return null;
  const conflict = error?.field === "expected";

  return (
    <section className={styles.timetable} aria-labelledby="content-timetable-title">
      <h3 className={styles.groupTitle} id="content-timetable-title">타임테이블 이미지</h3>
      <p className={styles.help}>참가자 「행사 안내」 화면에 한 장으로 보이는 시간표입니다. 개별 일정과 별개로 올리며 게시 검토 없이 저장하면 바로 공개됩니다.</p>
      {shownSrc ? (
        <figure className={styles.timetablePreview}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shownSrc} decoding="async" alt={alt.trim() || timetable?.alt || "선택한 타임테이블 미리보기"} />
          {file ? <figcaption>저장 전 미리보기 · {file.name}</figcaption> : timetable ? <figcaption>{timetable.name || "등록된 이미지"}</figcaption> : null}
        </figure>
      ) : <p className={styles.help}>등록된 타임테이블 이미지가 없습니다. 참가자 화면에는 타임테이블 카드가 나오지 않습니다.</p>}
      {canWrite ? (
        <form className={styles.timetableForm} onSubmit={(event) => { event.preventDefault(); save(); }} noValidate>
          {awaitingReceipt ? <ConsoleFeedback kind="warning">저장 결과를 확인하지 못했습니다. 이미 저장됐을 수 있으니 위의 「콘텐츠 저장 확인 필요」에서 확인하기 전에는 이 블록을 쓸 수 없습니다.</ConsoleFeedback> : null}
          <div>
            <label htmlFor="content-timetable-file">{timetable ? "이미지 바꾸기" : "이미지 선택"}</label>
            <input id="content-timetable-file" ref={fileRef} type="file" accept="image/jpeg,image/png" disabled={inert}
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
            <p className={styles.help}>일정에 이미지를 넣으면 스크린에는 일정 이미지가 대신 나옵니다.</p>
          </div>
          <div>
            <label htmlFor="content-timetable-alt">이미지 설명</label>
            <textarea id="content-timetable-alt" ref={altRef} data-resize-none="true" rows={2} maxLength={ALT_MAX} value={alt} disabled={inert}
              aria-invalid={error?.field === "alt" || undefined}
              onChange={(event) => { setAlt(event.target.value); setNotice(null); setError((current) => current?.field === "alt" ? null : current); }} />
            <p className={styles.help}>화면 낭독기와 이미지가 안 보일 때 대신 읽는 글입니다. 예: 「1층 로비·지하 1층 강당의 시간대별 프로그램표」</p>
          </div>
          {error && !awaitingReceipt ? <ConsoleFeedback kind="error">{error.message}</ConsoleFeedback> : null}
          {notice ? <ConsoleFeedback kind="success">{notice}</ConsoleFeedback> : null}
          <div className={styles.timetableActions}>
            <ProductButton type="submit" variant={dirty || !timetable ? "primary" : "ghost"} disabled={inert || (!dirty && Boolean(timetable))}
              title={archived ? "보관된 행사는 읽기 전용입니다." : undefined}>{busy ? "처리 중…" : "타임테이블 저장"}</ProductButton>
            {conflict ? <ProductButton type="button" variant="ghost" disabled={inert} onClick={() => void reloadLatest()}>최신 타임테이블 불러오기</ProductButton> : null}
            {timetable ? <ProductButton type="button" variant="ghost" disabled={inert} onClick={() => setConfirmRemove(true)}>이미지 제거</ProductButton> : null}
          </div>
          {confirmRemove ? (
            <ConsoleConfirm
              summary="타임테이블 이미지를 제거할까요? 참가자 「행사 안내」 화면에서 바로 사라지며, 같은 이미지는 다시 올려야 합니다."
              confirmLabel="제거하기"
              tone="danger"
              presentation="dialog"
              dialogTitle="제거 확인"
              busy={busy}
              onConfirm={() => { setConfirmRemove(false); remove(); }}
              onCancel={() => setConfirmRemove(false)}
            />
          ) : null}
        </form>
      ) : null}
    </section>
  );
}
