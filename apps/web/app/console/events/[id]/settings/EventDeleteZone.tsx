"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import { consoleFetch } from "../../../../../lib/console-api";
import styles from "./settings.module.css";

// 행사 삭제 (소유자 2026-12-15 「시연을 처음부터 다시 해 보게」). 조직 관리자에게만 보이고 서버도 같은 규칙으로 막는다.
// 행사 이름을 그대로 입력해야 지워지며, 참가자·티켓·입장 기록·공지·일정·파일이 함께 사라지고 되돌릴 수 없다.
export default function EventDeleteZone({ eventId, eventName }: { eventId: string; eventName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim() !== "" && typed.trim() === eventName.trim();

  async function remove() {
    // The confirmation is a dialog that closes first; progress and errors show on the page, so a
    // request that never answers cannot hold a modal open.
    setConfirming(false);
    let navigating = false;
    setBusy(true);
    setError(null);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/delete`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmName: typed.trim() }),
      });
      const data = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) {
        setError(typeof data?.error === "string" ? data.error : "행사를 삭제하지 못했습니다.");
        setConfirming(false);
        return;
      }
      // Stay busy until the page changes: a second press would only meet a 404.
      navigating = true;
      window.dispatchEvent(new CustomEvent("eventouch:shell-reload"));
      router.replace("/console");
    } catch {
      // The request may have reached the server: say so instead of guessing.
      setError("삭제 결과를 확인하지 못했습니다. 전체 행사 목록에서 이 행사가 남아 있는지 확인하세요.");
      setConfirming(false);
    } finally {
      if (!navigating) setBusy(false);
    }
  }

  return (
    <section className={styles.deleteZone} aria-labelledby="event-delete-heading" data-event-delete>
      <h2 id="event-delete-heading" className={styles.blockTitle}>행사 삭제</h2>
      <p className={styles.help}>행사와 참가자, 티켓, 입장 기록, 공지, 일정, 올린 파일이 모두 지워집니다. 되돌릴 수 없습니다.</p>
      {open ? (
        <div className={styles.deleteForm}>
          <label htmlFor="event-delete-name">지우려면 행사 이름 「{eventName}」{eulParticle(eventName)} 그대로 입력하세요</label>
          <input id="event-delete-name" type="text" autoComplete="off" value={typed} disabled={busy}
            onChange={(event) => { setTyped(event.target.value); setError(null); }} />
          {busy ? <p role="status" className={styles.help}>행사를 삭제하는 중입니다…</p> : null}
          {error ? <p role="alert" className={styles.fieldError}>{error}</p> : null}
          <div className={styles.deleteActions}>
            <ProductButton type="button" variant="destructive" disabled={!matches || busy} onClick={() => setConfirming(true)}>행사 삭제</ProductButton>
            <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => { setOpen(false); setTyped(""); setError(null); }}>취소</ProductButton>
          </div>
          {confirming ? (
            <ConsoleConfirm
              tone="danger"
              presentation="dialog"
              summary={`「${eventName}」 행사를 지웁니다. 참가자와 기록이 모두 사라지고 되돌릴 수 없습니다.`}
              confirmLabel="영구 삭제"
              onConfirm={() => void remove()}
              onCancel={() => setConfirming(false)}
            />
          ) : null}
        </div>
      ) : (
        <ProductButton type="button" variant="ghost" className={styles.deleteOpen} onClick={() => setOpen(true)}>행사 삭제하기</ProductButton>
      )}
    </section>
  );
}
