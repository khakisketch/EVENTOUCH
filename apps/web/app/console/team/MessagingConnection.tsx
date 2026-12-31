"use client";

// 문자·알림톡 연결 (2026-12-28 owner: 솔라피 API 키를 입력하는 곳). The owner types the supplier's API key here instead of editing the
// server's settings file. The secret is sent once and never comes back; the server checks the key before it keeps it.

import { useCallback, useEffect, useState } from "react";
import ProductButton from "../../ui/ProductButton";
import ConsoleFeedback from "../console-ui/ConsoleFeedback";
import { useActionConfirm } from "../console-ui/useActionConfirm";
import ConnectSteps from "./ConnectSteps";
import { askConnection, type Connection } from "./connection-model";
import styles from "./messaging-connection.module.css";

function sinceText(connection: Connection): string {
  if (connection.source === "SERVER") return "서버 설정 파일의 값을 쓰고 있습니다.";
  if (connection.source !== "SAVED" || !connection.updatedAt) return "";
  const at = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(connection.updatedAt));
  return `${at}${connection.updatedBy ? ` ${connection.updatedBy}` : ""} 저장`;
}

export default function MessagingConnection({ onChanged }: { onChanged: () => void }) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const confirmAction = useActionConfirm();

  const load = useCallback(async () => {
    const answer = await askConnection<{ connection?: Connection }>("", "GET");
    setFailed(!answer.ok || !answer.data.connection);
    if (answer.ok && answer.data.connection) setConnection(answer.data.connection);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function remove() {
    if (removing) return;
    setRemoving(true);
    setError("");
    const answer = await askConnection<{ connection: Connection }>("", "DELETE");
    setRemoving(false);
    if (!answer.ok) { setError(answer.message); return; }
    setConnection(answer.data.connection);
    setNotice(answer.data.connection.connected ? "입력한 연결을 지웠습니다. 서버 설정 파일의 값을 씁니다." : "연결을 끊었습니다. 새로 연결할 때까지 문자와 알림톡이 나가지 않습니다.");
    onChanged();
  }

  if (failed) return <p className="notice" role="status">연결 정보를 불러오지 못했습니다. <ProductButton type="button" variant="ghost" onClick={() => void load()}>다시 불러오기</ProductButton></p>;
  if (!connection) return <p className="notice" role="status">연결 정보를 불러오고 있습니다.</p>;
  return (
    <div className={styles.box} data-messaging-connection={connection.source}>
      <div className={styles.now}>
        <div className={styles.copy}>
          <strong>솔라피 {connection.connected ? "연결됨" : "연결 안 됨"}</strong>
          <span>{connection.connected
            ? `API Key ···${connection.apiKeyEnd} · 발신번호 ${connection.sender} · 알림톡 ${connection.alimtalkReady ? "사용" : "채널 없음"}`
            : connection.source === "UNREADABLE" ? "저장된 연결을 읽지 못했습니다. API Key를 다시 입력하세요." : "솔라피 API Key를 넣으면 문자와 알림톡을 보낼 수 있습니다."}</span>
          {sinceText(connection) ? <span>{sinceText(connection)}</span> : null}
        </div>
        <div className={styles.actions}>
          {connection.source === "SAVED" || connection.source === "UNREADABLE" ? <ProductButton type="button" variant="destructive" disabled={removing} onClick={() => confirmAction.ask({
            question: connection.serverFallback ? "입력한 솔라피 연결을 지울까요?" : "솔라피 연결을 끊을까요?",
            summary: connection.serverFallback ? "서버 설정 파일의 값으로 돌아갑니다." : "새로 연결할 때까지 문자와 알림톡, 참가자 인증번호가 나가지 않습니다.",
            confirmLabel: "연결 끊기", danger: true, run: () => { void remove(); },
          })}>연결 끊기</ProductButton> : null}
          <ProductButton type="button" variant="secondary" aria-haspopup="dialog" disabled={removing} onClick={() => { setError(""); setNotice(""); setOpen(true); }}>{connection.connected ? "연결 바꾸기" : "솔라피 연결하기"}</ProductButton>
        </div>
      </div>
      {notice ? <ConsoleFeedback kind="success">{notice}</ConsoleFeedback> : null}
      {error ? <ConsoleFeedback kind="error">{error}</ConsoleFeedback> : null}
      {open ? (
        <ConnectSteps connection={connection} onClose={() => setOpen(false)} onSaved={(saved) => {
          setConnection(saved);
          setOpen(false);
          setNotice(saved.alimtalkReady ? "연결했습니다. 문자와 알림톡을 보낼 수 있습니다." : "연결했습니다. 문자를 보낼 수 있습니다.");
          onChanged();
        }} />
      ) : null}
      {confirmAction.dialog}
    </div>
  );
}
