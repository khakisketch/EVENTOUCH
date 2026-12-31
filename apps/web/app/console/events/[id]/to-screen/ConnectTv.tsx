"use client";

// TV 연결: 주소 열기 → TV에 나온 번호 넣기 → 이름 정하기. 한 화면에 하나씩 묻는다.
// 이미 있는 TV를 다른 TV로 바꿀 때는 이름을 다시 묻지 않는다. 「어느 화면에 띄울까요?」와 「라이브 화면」에서 연다.

import { useEffect, useRef, useState } from "react";
import { consoleFetch } from "../../../../../lib/console-api";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChips, StepInput, StepNote } from "../../../console-ui/StepParts";
import type { ConsoleScreen } from "../programs/screens-model";
import { UNCERTAIN_NOTE, useScreenWriter } from "../programs/use-screens";
import TvPreview from "./TvPreview";
import { TV_NAMES, freeName } from "./to-screen-model";
import type { Tvs } from "./use-tvs";
import styles from "./to-screen.module.css";

type Ask = "address" | "code" | "name";

export default function ConnectTv({ eventId, tvs, replace, onDone, onBack, onClose }: {
  eventId: string; tvs: Tvs;
  /** 이 TV 자리에 새 TV를 연결한다(이름과 나오던 것은 그대로). */
  replace?: ConsoleScreen;
  onDone: (screenId: string) => void; /** 앞에 다른 질문이 있었을 때만. */ onBack?: () => void; onClose: () => void;
}) {
  const [ask, setAsk] = useState<Ask>("address");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [origin, setOrigin] = useState("");
  const writer = useScreenWriter(eventId);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; setOrigin(window.location.origin); return () => { alive.current = false; }; }, []);
  const used = tvs.list.map((screen) => screen.name);
  const address = `${(tvs.view?.publicBase ?? origin).replace(/^https?:\/\//, "")}/tv`;

  async function connect(pairCode: string, tvName: string) {
    setBusy(true);
    setError("");
    try {
      const outcome = await writer.write(replace
        ? { command: "screen.reissue", payload: { id: replace.id, expectedGeneration: replace.generation, pairCode } }
        : { command: "screen.create", payload: { name: tvName, pairCode } });
      if (!alive.current || !outcome) return;
      if (outcome.kind === "ok") {
        const screen = outcome.data.screen as { id?: unknown } | undefined;
        await tvs.reload();
        if (alive.current) onDone(typeof screen?.id === "string" ? screen.id : replace?.id ?? "");
        return;
      }
      if (outcome.kind === "uncertain") { setError(UNCERTAIN_NOTE); return; }
      // 이름을 적는 사이에 번호가 바뀌었으면 번호부터 다시 넣는다.
      if (outcome.status === 404 || outcome.status === 429) { setAsk("code"); setCode(""); }
      setError(outcome.message);
      if (outcome.status === 409) await tvs.reload();
    } finally { if (alive.current) setBusy(false); }
  }

  async function check(value: string) {
    if (busy) return;
    if (replace) { await connect(value, replace.name); return; }
    setBusy(true);
    setError("");
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/screens/tv-code`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: value }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: unknown; error?: unknown } | null;
      if (!alive.current) return;
      if (response.ok && data?.ok === true) { setAsk("name"); return; }
      setError(typeof data?.error === "string" ? data.error : "번호를 확인하지 못했습니다. 다시 눌러 주세요.");
    } catch { if (alive.current) setError("번호를 확인하지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요."); }
    finally { if (alive.current) setBusy(false); }
  }

  if (ask === "address") {
    return (
      <StepDialog stepKey="tv-address" question="TV에서 이 주소를 열어 주세요" sub="리모컨으로 인터넷을 열고 적으면 됩니다." onBack={onBack} onClose={onClose}
        primary={{ label: "열었습니다", onPress: () => { setError(""); setAsk("code"); } }}>
        <p className={styles.address} data-tv-address="">{address}</p>
        {tvs.list.length && !replace ? <StepNote>주소는 모든 TV가 같습니다. 번호가 TV마다 달라서 한 대씩 따로 연결됩니다.</StepNote> : null}
      </StepDialog>
    );
  }
  if (ask === "code") {
    return (
      <StepDialog stepKey="tv-code" question="TV에 나온 번호를 넣어 주세요" busy={busy} error={error} onBack={() => { setError(""); setAsk("address"); }} onClose={onClose}
        primary={{ label: "다음", disabled: code.length !== 6, onPress: () => void check(code) }}>
        <StepInput label="TV에 나온 번호 6자리" value={code} numeric look="code" maxLength={6} placeholder="000000" autoComplete="one-time-code"
          onValue={(value) => { setCode(value); setError(""); if (value.length === 6 && value !== code) void check(value); }} />
        <StepNote>TV에는 이렇게 나옵니다</StepNote>
        <TvPreview small><div className={styles.code}><span>TV 연결 번호</span><b>482157</b></div></TvPreview>
      </StepDialog>
    );
  }
  const finalName = name.trim();
  return (
    <StepDialog stepKey="tv-name" question="이 TV를 뭐라고 부를까요?" busy={busy} error={error} onBack={() => { setError(""); setAsk("code"); }} onClose={onClose}
      primary={{ label: "연결하기", disabled: !finalName || writer.uncertain, onPress: () => {
        if (used.includes(finalName)) { setError("이미 있는 이름입니다. 다른 이름을 적어 주세요."); return; }
        void connect(code, finalName);
      } }}>
      <StepInput label="TV 이름" value={name} maxLength={40} placeholder="TV 이름" onValue={(value) => { setName(value); setError(""); }} />
      <StepChips label="자주 쓰는 이름" items={TV_NAMES.map((item) => freeName(item, used))} onPick={(value) => { setName(value); setError(""); }} />
    </StepDialog>
  );
}
