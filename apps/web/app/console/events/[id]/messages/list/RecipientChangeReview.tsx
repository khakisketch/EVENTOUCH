"use client";

// 예약한 뒤 바뀐 사람(이름·상태·그룹·연락처): 서버가 예약할 때와 지금 명단을 견준 것을 읽어 보인다. 보내지도 바꾸지도 않는다.

import { useEffect, useState } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import { consoleFetch } from "../../../../../../lib/console-api";
import { asRecord, formatDate, parseRecipientChanges, participantStatusLabel, type ChangeDetails, type RecipientChange } from "../shared/message-model";
import styles from "./sent-history.module.css";

const PAGE = 10;

function changeLines(entry: RecipientChange): string[] {
  const has = (reason: string) => (entry.reasons as readonly string[]).includes(reason);
  return [
    has("name") ? "메시지에 들어갈 이름이 바뀌었습니다." : "",
    has("name-unavailable") ? "메시지에 들어갈 이름을 확인할 수 없습니다." : "",
    has("status") ? `상태가 바뀌었습니다: ${participantStatusLabel(entry.beforeStatus ?? "")} → ${participantStatusLabel(entry.afterStatus ?? "")}` : "",
    has("group") ? `그룹이 바뀌었습니다: ${entry.beforeGroup} → ${entry.afterGroup}` : "",
    has("phone") ? `연락처가 바뀌었습니다: ${entry.beforePhone} → ${entry.afterPhone}${entry.beforePhone === entry.afterPhone ? " (가려진 자리가 다릅니다)" : ""}` : "",
    has("routing") ? "상태나 그룹이 바뀌었습니다. 전에 무엇이었는지는 확인할 수 없습니다." : "",
    has("cancelled") ? "신청이 취소됐거나 티켓을 확인해야 합니다." : "",
    has("missing") ? "지금 명단에 없습니다." : "",
    has("ambiguous") ? "같은 참가자가 여러 명으로 나와 확인할 수 없습니다." : "",
    has("unavailable") ? "예약할 때의 정보가 남아 있지 않습니다." : "",
  ].filter(Boolean);
}

export default function RecipientChangeReview({ eventId, campaignId, observedAt, onRefresh }: { eventId: string; campaignId: string; observedAt: string; onRefresh: () => void }) {
  const [limit, setLimit] = useState(PAGE);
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
        const review = asRecord(asRecord(body?.state)?.messageChangeReview);
        if (!active) return;
        if (!response.ok || !review || review.id !== campaignId || typeof review.observedAt !== "string" || !Number.isFinite(Date.parse(review.observedAt))) { setResult({ kind: "failed" }); return; }
        if (review.status === "unchanged") { setResult({ kind: "unchanged" }); return; }
        const details = review.status === "changed" && typeof review.count === "number" ? parseRecipientChanges(review.details, review.count) : null;
        setResult(details ? { kind: "ready", details, observedAt: review.observedAt } : { kind: "failed" });
      } catch {
        if (active) setResult({ kind: "failed" });
      } finally { window.clearTimeout(timeout); }
    })();
    return () => { active = false; window.clearTimeout(timeout); controller.abort(); };
  }, [eventId, campaignId, observedAt, attempt]);

  if (result.kind === "loading") return <p className={styles.quiet} role="status">누가 바뀌었는지 확인하고 있습니다.</p>;
  if (result.kind === "failed") return <div className={styles.changed}><p role="status">누가 바뀌었는지 불러오지 못했습니다. 그래도 메시지는 나가지 않습니다.</p><ProductButton type="button" variant="secondary" onClick={() => setAttempt((value) => value + 1)}>다시 불러오기</ProductButton></div>;
  if (result.kind === "unchanged") return <div className={styles.changed}><p role="status">지금 명단에서는 바뀐 사람이 없습니다.</p><ProductButton type="button" variant="secondary" onClick={onRefresh}>새로 확인하기</ProductButton></div>;
  const { details } = result;
  if (!details.available) return <p className={styles.quiet}>누가 바뀌었는지 알 수 없습니다. 참가자 명단을 확인해 주세요.</p>;
  return (
    <section className={styles.changed} aria-label="바뀐 사람">
      <h3>바뀐 사람 {details.changes.length.toLocaleString("ko-KR")}명</h3>
      <ul>
        {details.changes.slice(0, limit).map((entry) => (
          <li key={entry.id}>
            <b>{entry.name}</b> <small>{entry.identityPhone}</small>
            {entry.currentName && entry.currentName !== entry.name ? <p>지금 이름은 {entry.currentName}입니다.</p> : null}
            {changeLines(entry).map((line) => <p key={line}>{line}</p>)}
          </li>
        ))}
      </ul>
      {limit < details.changes.length ? <ProductButton type="button" variant="secondary" onClick={() => setLimit((current) => current + PAGE)}>{`${(details.changes.length - limit).toLocaleString("ko-KR")}명 더 보기`}</ProductButton> : null}
      <p className={styles.quiet}>{formatDate(result.observedAt)}의 명단으로 견준 것입니다.</p>
    </section>
  );
}
