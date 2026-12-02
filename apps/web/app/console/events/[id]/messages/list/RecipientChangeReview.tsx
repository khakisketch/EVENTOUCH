import { useEffect, useState } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import { consoleFetch } from "../../../../../../lib/console-api";
import { asRecord, formatDate, parseRecipientChanges, participantStatusLabel, type ChangeDetails } from "../shared/message-model";
import styles from "../MessagingWorkspace.module.css";

function RecipientChangeReview({ eventId, campaignId, observedAt, onRefresh }: { eventId: string; campaignId: string; observedAt: string; onRefresh: () => void }) {
  const [limit, setLimit] = useState(10);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ kind: "loading" } | { kind: "failed" } | { kind: "unchanged" } | { kind: "ready"; details: ChangeDetails; observedAt: string }>({ kind: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    setResult({ kind: "loading" });
    void (async () => {
      try {
        const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap?messageRecipientReview=1&messageChangeId=${encodeURIComponent(campaignId)}`, { cache: "no-store", signal: controller.signal });
        const body = asRecord(await response.json().catch(() => null));
        const state = asRecord(body?.state);
        const review = asRecord(state?.messageChangeReview);
        if (!active) return;
        if (!response.ok || !review || review.id !== campaignId || typeof review.observedAt !== "string" || !Number.isFinite(Date.parse(review.observedAt))) {
          setResult({ kind: "failed" }); return;
        }
        if (review.status === "unchanged") { setResult({ kind: "unchanged" }); return; }
        const details = review.status === "changed" && typeof review.count === "number" ? parseRecipientChanges(review.details, review.count) : null;
        if (!details) { setResult({ kind: "failed" }); return; }
        setResult({ kind: "ready", details, observedAt: review.observedAt });
      } catch {
        if (active) setResult({ kind: "failed" });
      } finally { window.clearTimeout(timeout); }
    })();
    return () => { active = false; window.clearTimeout(timeout); controller.abort(); };
  }, [eventId, campaignId, observedAt, attempt]);
  if (result.kind === "loading") return <p className={styles.comparisonNote} role="status">변경된 수신자를 확인하고 있습니다.</p>;
  if (result.kind === "failed") return <div className={styles.changedRecipients}><p className={styles.campaignHint} role="status">변경 내역을 확인하지 못했습니다. 발송은 계속 보류됩니다.</p><ProductButton type="button" variant="ghost" onClick={() => setAttempt((value) => value + 1)}>변경 내역 다시 확인</ProductButton></div>;
  if (result.kind === "unchanged") return <div className={styles.changedRecipients}><p className={styles.campaignHint} role="status">최신 명단에서는 변경된 수신자가 없습니다. 발송 기록을 새로고침해 상태를 다시 확인하세요.</p><ProductButton type="button" variant="ghost" onClick={onRefresh}>발송 기록 새로고침</ProductButton></div>;
  const { details } = result;
  if (!details.available) return <p className={styles.campaignHint}>변경된 수신자 상세를 확인할 수 없습니다. 참가자 명단을 다시 확인하세요.</p>;
  return <div className={styles.changedRecipients}>
    <h4>변경된 수신자 {details.changes.length}명</h4>
    <ul aria-label="변경된 수신자 목록" aria-live="polite">
      {details.changes.slice(0, limit).map((entry) => <li key={entry.id}>
        <div><strong>{entry.currentName && entry.currentName !== entry.name ? `요청 당시: ${entry.name}` : entry.name}</strong> <span>{entry.identityPhone}</span></div>
        {entry.currentName && entry.currentName !== entry.name ? <p>현재 이름: {entry.currentName}</p> : null}
        {entry.reasons.includes("name") ? <p>메시지에 삽입할 이름이 변경됐습니다.</p> : null}
        {entry.reasons.includes("name-unavailable") ? <p>메시지에 삽입할 이름을 확인할 수 없습니다.</p> : null}
        {entry.reasons.includes("status") ? <p>참가 상태: {participantStatusLabel(entry.beforeStatus ?? "")} → {participantStatusLabel(entry.afterStatus ?? "")}</p> : null}
        {entry.reasons.includes("group") ? <p>그룹: {entry.beforeGroup} → {entry.afterGroup}</p> : null}
        {entry.reasons.includes("phone") ? <p>연락처: {entry.beforePhone} → {entry.afterPhone}{entry.beforePhone === entry.afterPhone ? " (표시되지 않은 자리 포함)" : ""}</p> : null}
        {entry.reasons.includes("routing") ? <p>참가 상태 또는 그룹이 변경됐습니다. 이전 값은 확인할 수 없습니다.</p> : null}
        {entry.reasons.includes("cancelled") ? <p>취소 또는 티켓 상태를 확인하세요.</p> : null}
        {entry.reasons.includes("missing") ? <p>현재 참가자 명단에서 찾을 수 없습니다.</p> : null}
        {entry.reasons.includes("ambiguous") ? <p>같은 식별자의 참가자가 여러 명이라 확인할 수 없습니다.</p> : null}
        {entry.reasons.includes("unavailable") ? <p>예약 당시 수신자 검토 정보를 확인할 수 없습니다.</p> : null}
      </li>)}
    </ul>
    {limit < details.changes.length ? <ProductButton type="button" variant="ghost" onClick={() => setLimit((current) => current + 10)}>수신자 더 보기 · {details.changes.length - limit}명 남음</ProductButton> : null}
    <p className={styles.comparisonNote}>{formatDate(result.observedAt)} 확인한 명단 기준입니다. 이후 변경은 다시 확인해야 합니다.</p>
  </div>;
}

export default RecipientChangeReview;
