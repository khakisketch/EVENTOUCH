"use client";

// 문자·알림톡 연결 (2026-12-28 owner: 솔라피 API 키를 입력하는 곳). The owner types the supplier's API key here instead of editing the
// server's settings file. The secret is sent once and never comes back; the server checks the key before it keeps it.

import { useCallback, useEffect, useRef, useState } from "react";
import ProductButton from "../../ui/ProductButton";
import ConsoleDialog from "../console-ui/ConsoleDialog";
import ConsoleFeedback from "../console-ui/ConsoleFeedback";
import { useActionConfirm } from "../console-ui/useActionConfirm";
import { consoleFetch } from "../../../lib/console-api";
import styles from "./messaging-connection.module.css";

type Connection = {
  source: "SAVED" | "SERVER" | "NONE" | "UNREADABLE";
  connected: boolean;
  alimtalkReady: boolean;
  apiKeyEnd: string;
  sender: string;
  kakaoPfId: string;
  updatedAt: string | null;
  updatedBy: string;
  serverFallback: boolean;
};
type Options = { senders: string[] | null; channels: Array<{ id: string; name: string }> | null };
type Failure = { message: string; field: string };

const URL_BASE = "/api/messaging-connection";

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
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [sender, setSender] = useState("");
  const [channel, setChannel] = useState("");
  const [options, setOptions] = useState<Options | null>(null);
  const [busy, setBusy] = useState<"" | "options" | "save" | "remove">("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState("");
  const busyRef = useRef(false);
  const confirmAction = useActionConfirm();

  const load = useCallback(async () => {
    try {
      const response = await consoleFetch(URL_BASE, { cache: "no-store" });
      const data = await response.json().catch(() => null) as { connection?: Connection } | null;
      if (!response.ok || !data?.connection) { setFailed(true); return; }
      setConnection(data.connection);
      setFailed(false);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  function start() {
    if (!connection) return;
    setApiKey(""); setApiSecret(""); setOptions(null); setFailure(null); setNotice("");
    setSender(connection.sender); setChannel(connection.kakaoPfId);
    setOpen(true);
    // Connected already: show the channel by its name instead of its code.
    if (connection.connected) void loadOptions({ apiKey: "", apiSecret: "" }, connection.sender, connection.kakaoPfId);
  }

  async function request<T>(kind: "options" | "save" | "remove", path: string, init: RequestInit): Promise<T | null> {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(kind);
    setFailure(null);
    try {
      const response = await consoleFetch(path, { headers: { "content-type": "application/json" }, ...init });
      const data = await response.json().catch(() => null) as (T & { error?: unknown; field?: unknown }) | null;
      if (response.ok && data) return data;
      setFailure({ message: typeof data?.error === "string" ? data.error : "처리하지 못했습니다. 다시 시도하세요.", field: typeof data?.field === "string" ? data.field : "" });
    } catch {
      setFailure({ message: "연결하지 못했습니다. 다시 시도하세요.", field: "" });
    } finally {
      busyRef.current = false;
      setBusy("");
    }
    return null;
  }

  const pair = { apiKey: apiKey.trim(), apiSecret: apiSecret.trim() };
  const typedPair = Boolean(pair.apiKey || pair.apiSecret);
  const pairReady = typedPair ? Boolean(pair.apiKey && pair.apiSecret) : Boolean(connection?.connected);

  async function loadOptions(typed = pair, nowSender = sender, nowChannel = channel) {
    const found = await request<Options>("options", `${URL_BASE}/options`, { method: "POST", body: JSON.stringify(typed) });
    if (!found) return;
    setOptions(found);
    if (found.senders?.length && !found.senders.includes(nowSender.replace(/\D/g, ""))) setSender(found.senders.length === 1 ? found.senders[0] : "");
    if (found.channels && !found.channels.some((item) => item.id === nowChannel)) setChannel(found.channels.length === 1 ? found.channels[0].id : "");
  }

  async function save() {
    const result = await request<{ connection: Connection }>("save", URL_BASE, { method: "PUT", body: JSON.stringify({ ...pair, sender, kakaoPfId: channel }) });
    if (!result) return;
    setConnection(result.connection);
    setApiKey(""); setApiSecret("");
    setOpen(false);
    setNotice(result.connection.alimtalkReady ? "연결했습니다. 문자와 알림톡을 보낼 수 있습니다." : "연결했습니다. 문자를 보낼 수 있습니다.");
    onChanged();
  }

  async function remove() {
    const result = await request<{ connection: Connection }>("remove", URL_BASE, { method: "DELETE" });
    if (!result) return;
    setConnection(result.connection);
    setNotice(result.connection.connected ? "입력한 연결을 지웠습니다. 서버 설정 파일의 값을 씁니다." : "연결을 끊었습니다. 새로 연결할 때까지 문자와 알림톡이 나가지 않습니다.");
    onChanged();
  }

  if (failed) return <p className="notice" role="status">연결 정보를 불러오지 못했습니다. <ProductButton type="button" variant="ghost" onClick={() => void load()}>다시 불러오기</ProductButton></p>;
  if (!connection) return <p className="notice" role="status">연결 정보를 불러오고 있습니다.</p>;
  const invalid = (field: string) => failure?.field === field || undefined;
  const numberHelp = options?.senders ? "솔라피에 등록된 번호입니다." : options ? "이 API Key에는 번호 목록을 볼 권한이 없습니다. 솔라피에 등록한 번호를 직접 넣으세요." : "솔라피에 등록한 번호만 쓸 수 있습니다.";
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
          {connection.source === "SAVED" || connection.source === "UNREADABLE" ? <ProductButton type="button" variant="destructive" disabled={busy !== ""} onClick={() => confirmAction.ask({
            summary: connection.serverFallback ? "입력한 솔라피 연결을 지울까요? 서버 설정 파일의 값으로 돌아갑니다." : "솔라피 연결을 끊을까요? 새로 연결할 때까지 문자와 알림톡, 참가자 인증번호가 나가지 않습니다.",
            confirmLabel: "연결 끊기", danger: true, run: () => { void remove(); },
          })}>연결 끊기</ProductButton> : null}
          <ProductButton type="button" variant="primary" aria-haspopup="dialog" disabled={busy !== ""} onClick={start}>{connection.connected ? "연결 바꾸기" : "솔라피 연결하기"}</ProductButton>
        </div>
      </div>
      {notice ? <ConsoleFeedback kind="success">{notice}</ConsoleFeedback> : null}
      {failure && !open ? <ConsoleFeedback kind="error">{failure.message}</ConsoleFeedback> : null}
      {open ? (
        <ConsoleDialog title="솔라피 연결" stickyChrome busy={busy !== ""} onClose={() => { if (!busyRef.current) setOpen(false); }}
          description="솔라피 홈페이지에서 만든 API Key를 붙여 넣으세요. API Key를 만들 때 메시지 보내기와 카카오 권한을 켜야 합니다."
          footer={<>
            <ProductButton type="button" variant="ghost" disabled={busy !== ""} onClick={() => setOpen(false)}>취소</ProductButton>
            <ProductButton type="submit" form="messaging-connection-form" variant="primary" disabled={busy !== "" || !pairReady || !sender.trim()}>{busy === "save" ? "확인하는 중…" : "저장하고 연결"}</ProductButton>
          </>}>
          <form id="messaging-connection-form" className={styles.form} autoComplete="off" onSubmit={(event) => {
            event.preventDefault();
            if (busyRef.current || !pairReady || !sender.trim()) return;
            confirmAction.ask({
              summary: connection.connected && typedPair
                ? "이 솔라피 연결로 바꿀까요? 앞으로 모든 문자와 알림톡이 이 계정에서 나갑니다. 다른 계정이나 다른 채널로 바꾸면 이미 승인된 알림톡 문구를 다시 승인받아야 합니다."
                : "이 솔라피 연결을 저장할까요? 앞으로 모든 문자와 알림톡이 이 계정에서 나갑니다.",
              confirmLabel: "저장하고 연결", run: () => { void save(); },
            });
          }}>
            {failure ? <ConsoleFeedback kind="error">{failure.message}</ConsoleFeedback> : null}
            <div className="form-field">
              <label htmlFor="connection-api-key">API Key</label>
              <input id="connection-api-key" type="text" autoComplete="off" spellCheck={false} maxLength={100} value={apiKey} aria-invalid={invalid("apiKey")} disabled={busy !== ""}
                placeholder={connection.apiKeyEnd ? `지금 값 ···${connection.apiKeyEnd} (바꿀 때만 입력)` : ""} onChange={(event) => { setApiKey(event.target.value); setOptions(null); }} />
            </div>
            <div className="form-field">
              <label htmlFor="connection-api-secret">API Secret</label>
              <input id="connection-api-secret" type="password" autoComplete="new-password" spellCheck={false} maxLength={200} value={apiSecret} aria-invalid={invalid("apiSecret")} disabled={busy !== ""}
                placeholder={connection.apiKeyEnd ? "저장된 값은 다시 보이지 않습니다" : ""} onChange={(event) => { setApiSecret(event.target.value); setOptions(null); }} />
            </div>
            <ProductButton type="button" variant="ghost" className={styles.fetch} disabled={busy !== "" || !pairReady} onClick={() => void loadOptions()}>{busy === "options" ? "불러오는 중…" : "발신번호·채널 불러오기"}</ProductButton>
            <div className="form-field">
              <label htmlFor="connection-sender">발신번호</label>
              {options?.senders?.length ? (
                <select id="connection-sender" value={sender} aria-invalid={invalid("sender")} disabled={busy !== ""} aria-describedby="connection-sender-help" onChange={(event) => setSender(event.target.value)}>
                  <option value="">고르세요</option>
                  {options.senders.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              ) : (
                <input id="connection-sender" type="tel" inputMode="numeric" maxLength={20} value={sender} aria-invalid={invalid("sender")} disabled={busy !== ""} aria-describedby="connection-sender-help" onChange={(event) => setSender(event.target.value)} />
              )}
              <small id="connection-sender-help">{numberHelp}</small>
            </div>
            <div className="form-field">
              <label htmlFor="connection-channel">카카오 채널 (알림톡)</label>
              {options?.channels ? (
                <select id="connection-channel" value={channel} aria-invalid={invalid("kakaoPfId")} disabled={busy !== ""} aria-describedby="connection-channel-help" onChange={(event) => setChannel(event.target.value)}>
                  <option value="">알림톡 쓰지 않음</option>
                  {options.channels.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              ) : (
                <input id="connection-channel" type="text" autoComplete="off" spellCheck={false} maxLength={80} value={channel} aria-invalid={invalid("kakaoPfId")} disabled={busy !== ""} aria-describedby="connection-channel-help" onChange={(event) => setChannel(event.target.value)} />
              )}
              <small id="connection-channel-help">{options?.channels && !options.channels.length ? "이 솔라피 계정에 연결된 채널이 없습니다. 솔라피에서 먼저 채널을 연결하세요." : "비워 두면 문자만 보냅니다. 「발신번호·채널 불러오기」를 누르면 고를 수 있습니다."}</small>
            </div>
          </form>
        </ConsoleDialog>
      ) : null}
      {confirmAction.dialog}
    </div>
  );
}
