"use client";

// 솔라피 연결: API Key → API Secret → 발신번호 → 카카오 채널 → 이대로 연결할까요. 한 화면에 하나만 묻는다(owner 2026-12-28).
// 이미 연결돼 있으면 「바꿀 것을 누르세요」 목록부터 연다. 키가 맞는지는 서버가 솔라피에 물어보고, Secret은 한 번 보낸 뒤 다시 보이지 않는다.

import { useEffect, useRef, useState } from "react";
import StepDialog, { QUIT_EDITING, type StepQuit } from "../console-ui/StepDialog";
import { StepChoice, StepInput, StepLine, StepNote } from "../console-ui/StepParts";
import { askConnection, digits, type Connection, type ConnectionOptions } from "./connection-model";

type At = "key" | "secret" | "sender" | "channel" | "all";
type Values = { apiKey: string; apiSecret: string; sender: string; channel: string };

const QUIT_CONNECTING: StepQuit = { question: "연결을 그만둘까요?", sub: "적은 내용은 저장되지 않습니다.", stay: "계속하기", leave: "그만두기" };

export default function ConnectSteps({ connection, onClose, onSaved }: { connection: Connection; onClose: () => void; onSaved: (connection: Connection) => void }) {
  const start: Values = { apiKey: "", apiSecret: "", sender: connection.sender, channel: connection.kakaoPfId };
  const [at, setAt] = useState<At>(connection.connected ? "all" : "key");
  const [now, setNow] = useState<Values>(start);
  // 「바꿀 것을 누르세요」에서 한 가지를 고치는 중이면 고치기 전 값: 뒤로 가면 되돌린다.
  const [before, setBefore] = useState<Values | null>(null);
  const [options, setOptions] = useState<ConnectionOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const pair = { apiKey: now.apiKey.trim(), apiSecret: now.apiSecret.trim() };
  const newKey = Boolean(pair.apiKey && pair.apiSecret);
  const changed = newKey || digits(now.sender) !== digits(connection.sender) || now.channel !== connection.kakaoPfId;
  const dirty = changed || Boolean(now.apiKey || now.apiSecret);
  const go = (next: At) => { setError(""); setAt(next); };
  const put = (next: Partial<Values>) => { setError(""); setNow((current) => ({ ...current, ...next })); };

  /** 이 키로 보낼 수 있는 번호와 채널을 읽는다. 새 키라면 그 계정에 있는 것으로 다시 고르게 하고, 하나뿐이면 고른 것으로 둔다. */
  async function read(typed: { apiKey: string; apiSecret: string }): Promise<boolean> {
    const found = await askConnection<ConnectionOptions>("/options", "POST", typed);
    if (!live.current) return false;
    if (!found.ok) { setError(found.message); return false; }
    const { senders, channels } = found.data;
    setOptions(found.data);
    if (typed.apiKey) setNow((current) => ({
      ...current,
      sender: senders?.length && !senders.includes(digits(current.sender)) ? (senders.length === 1 ? senders[0] : "") : current.sender,
      channel: channels && !channels.some((item) => item.id === current.channel) ? (channels.length === 1 ? channels[0].id : "") : current.channel,
    }));
    return true;
  }
  // 이미 연결돼 있으면 채널을 코드가 아니라 이름으로 보이도록 먼저 읽어 둔다.
  useEffect(() => {
    if (!connection.connected) return;
    setReading(true);
    void read({ apiKey: "", apiSecret: "" }).finally(() => { if (live.current) { setReading(false); setError(""); } });
    // 창을 열 때 한 번만 읽는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function checkKey() {
    if (busy) return;
    setBusy(true);
    setError("");
    setOptions(null);
    const ok = await read(pair);
    if (!live.current) return;
    setBusy(false);
    if (!ok) return;
    // 계정이 바뀌면 번호와 채널도 그 계정의 것으로 다시 고른다.
    setBefore(null);
    setAt("sender");
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await askConnection<{ connection: Connection }>("", "PUT", { ...pair, sender: now.sender, kakaoPfId: now.channel });
    if (!live.current) return;
    setBusy(false);
    if (result.ok) onSaved(result.data.connection);
    else setError(result.message);
  }

  const order: At[] = ["key", "secret", "sender", "channel", "all"];
  const making = !connection.connected || newKey;
  const progress = making && !before ? (order.indexOf(at) + 1) / order.length : undefined;
  const undo = () => { if (before) setNow(before); setBefore(null); go("all"); };
  const back = at === "all" ? (making ? () => go("channel") : undefined) : before ? undo : at === "key" ? (connection.connected ? () => { put({ apiKey: "", apiSecret: "" }); go("all"); } : undefined) : () => go(order[order.indexOf(at) - 1]);
  const common = { stepKey: at, progress, busy, error, onClose, onBack: back, quit: dirty ? (connection.connected ? QUIT_EDITING : QUIT_CONNECTING) : null };
  const edit = (step: At) => { setBefore(step === "key" ? null : now); go(step); };
  /** 번호나 채널을 정했다: 한 가지만 고치던 중이면 목록으로, 아니면 다음 질문으로. */
  const next = (step: At) => { if (before) { setBefore(null); go("all"); } else go(order[order.indexOf(step) + 1]); };

  if (at === "key") {
    return (
      <StepDialog {...common} question="솔라피 API Key를 붙여 넣어 주세요" sub="솔라피 홈페이지에서 만듭니다. 만들 때 메시지 보내기와 카카오 권한을 켜 주세요."
        primary={{ label: "다음", disabled: !pair.apiKey, onPress: () => go("secret") }}>
        <StepInput id="connection-api-key" label="API Key" spellCheck={false} autoCapitalize="none" maxLength={100} value={now.apiKey} onValue={(apiKey) => put({ apiKey })} />
      </StepDialog>
    );
  }
  if (at === "secret") {
    return (
      <StepDialog {...common} question="API Secret을 붙여 넣어 주세요" sub="API Key와 함께 나온 값입니다. 저장한 뒤에는 다시 보이지 않습니다."
        primary={{ label: busy ? "확인하는 중…" : "다음", disabled: !pair.apiSecret, onPress: () => void checkKey() }}>
        <StepInput id="connection-api-secret" label="API Secret" type="password" autoComplete="new-password" spellCheck={false} maxLength={200} value={now.apiSecret} onValue={(apiSecret) => put({ apiSecret })} />
      </StepDialog>
    );
  }
  if (at === "sender") {
    const numbers = options?.senders ?? [];
    return (
      <StepDialog {...common} question="어느 번호로 보낼까요?" sub="받는 사람에게 이 번호가 보입니다."
        primary={numbers.length ? undefined : { label: before ? "바꾸기" : "다음", disabled: !digits(now.sender), onPress: () => next("sender") }}>
        {reading ? <StepNote>번호를 불러오고 있습니다.</StepNote> : numbers.length ? numbers.map((item) => (
          <StepChoice key={item} title={item} selected={now.sender ? digits(now.sender) === item : undefined} data-choice={item} onPress={() => { put({ sender: item }); next("sender"); }} />
        )) : <>
          <StepInput id="connection-sender" label="발신번호" type="tel" inputMode="numeric" maxLength={20} value={now.sender} onValue={(sender) => put({ sender })} />
          <StepNote>{options?.senders ? "솔라피에 등록된 번호가 없습니다. 솔라피에서 번호를 먼저 등록해 주세요." : "번호 목록을 볼 수 없어 직접 적어야 합니다. 솔라피에 등록한 번호를 적어 주세요."}</StepNote>
        </>}
      </StepDialog>
    );
  }
  if (at === "channel") {
    const channels = options?.channels ?? null;
    return (
      <StepDialog {...common} question="알림톡은 어느 카카오 채널로 보낼까요?" sub={channels && !channels.length ? "이 솔라피 계정에 연결된 채널이 없습니다. 알림톡을 쓰려면 솔라피에서 먼저 연결해 주세요." : undefined}
        primary={channels ? (channels.length ? undefined : { label: "문자만 쓰기", onPress: () => { put({ channel: "" }); next("channel"); } }) : { label: before ? "바꾸기" : "다음", disabled: !now.channel.trim(), onPress: () => next("channel") }}
        link={channels && !channels.length ? undefined : { label: "문자만 쓰기", onPress: () => { put({ channel: "" }); next("channel"); } }}>
        {reading ? <StepNote>채널을 불러오고 있습니다.</StepNote> : channels ? channels.map((item) => (
          <StepChoice key={item.id} title={item.name} selected={now.channel ? now.channel === item.id : undefined} data-choice={item.id} onPress={() => { put({ channel: item.id }); next("channel"); }} />
        )) : <>
          <StepInput id="connection-channel" label="카카오 채널 ID" spellCheck={false} autoCapitalize="none" maxLength={80} value={now.channel} onValue={(channel) => put({ channel })} />
          <StepNote>채널 목록을 볼 수 없어 직접 적어야 합니다. 솔라피의 채널 화면에 있는 ID를 적어 주세요.</StepNote>
        </>}
      </StepDialog>
    );
  }
  const channelName = options?.channels?.find((item) => item.id === now.channel)?.name ?? now.channel;
  const otherChannel = connection.connected && connection.kakaoPfId !== "" && now.channel !== connection.kakaoPfId;
  return (
    <StepDialog {...common} question={connection.connected && !changed ? "바꿀 것을 누르세요" : connection.connected ? "이대로 바꿀까요?" : "이대로 연결할까요?"}
      sub={connection.connected && !changed ? undefined : "앞으로 모든 문자와 알림톡이 여기로 나갑니다."}
      primary={changed ? { label: "저장하고 연결", disabled: !digits(now.sender), onPress: () => void save() } : undefined}>
      <StepLine label="API Key" value={newKey ? `···${pair.apiKey.slice(-4)}` : connection.apiKeyEnd ? `···${connection.apiKeyEnd}` : "없음"} changed={newKey && connection.connected} disabled={busy} onPress={() => edit("key")} />
      <StepLine label="발신번호" value={now.sender || "정하지 않음"} changed={connection.connected && digits(now.sender) !== digits(connection.sender)} disabled={busy} onPress={() => edit("sender")} />
      <StepLine label="카카오 채널" value={channelName || "쓰지 않음"} changed={connection.connected && now.channel !== connection.kakaoPfId} disabled={busy} onPress={() => edit("channel")} />
      {newKey || otherChannel ? connection.connected ? <StepNote>다른 계정이나 다른 채널로 바꾸면 이미 승인된 알림톡 문구를 다시 승인받아야 합니다.</StepNote> : null : null}
    </StepDialog>
  );
}
