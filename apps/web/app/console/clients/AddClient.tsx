"use client";

// 고객사 추가: 이름 → 담당자 → 담당자 이메일. 한 화면에 하나만 묻고(owner 2026-12-28) 이름만 있으면 나머지는 건너뛸 수 있다.
// 로고와 사업자등록증은 추가한 뒤 목록에서 고객사를 눌러 올린다.

import { useState } from "react";
import { confirmsClientSave } from "../../../lib/operator-context";
import { useSafePost } from "../../../lib/use-safe-post";
import { useConsoleDraftGuard } from "../console-draft-guard";
import StepDialog, { type StepQuit } from "../console-ui/StepDialog";
import { StepInput } from "../console-ui/StepParts";

type At = "name" | "contact" | "email";
const ORDER: At[] = ["name", "contact", "email"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const QUIT: StepQuit = { question: "고객사 추가를 그만둘까요?", sub: "적은 내용은 저장되지 않습니다.", stay: "계속하기", leave: "그만두기" };
const QUIT_SENT: StepQuit = { question: "확인하지 않고 닫을까요?", sub: "고객사가 이미 추가됐을 수 있습니다. 닫은 뒤에 목록에서 확인해 주세요.", stay: "돌아가기", leave: "닫기" };

export default function AddClient({ onClose, onAdded }: { onClose: () => void; onAdded: (name: string) => void }) {
  const { post } = useSafePost();
  const [at, setAt] = useState<At>("name");
  const [draft, setDraft] = useState({ name: "", contact: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // 결과를 모르는 동안에는 보낸 내용을 그대로 다시 보내야 하므로 칸을 잠근다.
  const [unsure, setUnsure] = useState<{ email: string } | null>(null);
  const dirty = Boolean(draft.name || draft.contact || draft.email);
  useConsoleDraftGuard(dirty || busy, unsure ? QUIT_SENT.sub : undefined);

  const go = (next: At) => { setError(""); setAt(next); };
  const put = (next: Partial<typeof draft>) => { setError(""); setDraft((current) => ({ ...current, ...next })); };
  const common = {
    stepKey: at, progress: (ORDER.indexOf(at) + 1) / ORDER.length, busy, error, onClose, quit: unsure ? QUIT_SENT : dirty ? QUIT : null,
    onBack: at === "name" || unsure ? undefined : () => go(ORDER[ORDER.indexOf(at) - 1]),
  };

  async function add(email: string) {
    if (busy) return;
    if (email && !EMAIL.test(email)) { setError("이메일 주소를 다시 확인해 주세요."); return; }
    setBusy(true);
    setError("");
    const body = { name: draft.name.trim(), contact: draft.contact.trim(), email };
    const outcome = await post("/api/clients", (commandId) => ({ commandId, ...body }), (data) => confirmsClientSave(body, data));
    setBusy(false);
    if (outcome.ok) { onAdded(body.name); return; }
    setUnsure(outcome.uncertain ? { email } : null);
    if (!outcome.uncertain && outcome.field === "name") setAt("name");
    setError(outcome.uncertain ? "고객사가 추가됐는지 확인하지 못했습니다. 한 번 더 눌러도 두 번 추가되지 않습니다." : outcome.message);
  }

  if (at === "name") {
    return (
      <StepDialog {...common} question="고객사 이름이 무엇인가요?" primary={{ label: "다음", disabled: !draft.name.trim(), onPress: () => go("contact") }}>
        <StepInput id="client-name" label="고객사 이름" placeholder="예: 다온시스템즈" maxLength={80} value={draft.name} onValue={(name) => put({ name })} />
      </StepDialog>
    );
  }
  if (at === "contact") {
    return (
      <StepDialog {...common} question="담당자가 누구인가요?" primary={{ label: "다음", disabled: !draft.contact.trim(), onPress: () => go("email") }}
        link={{ label: "나중에 적기", onPress: () => { put({ contact: "" }); go("email"); } }}>
        <StepInput id="client-contact" label="담당자" placeholder="이름" maxLength={60} value={draft.contact} onValue={(contact) => put({ contact })} />
      </StepDialog>
    );
  }
  return (
    <StepDialog {...common} question="담당자 이메일이 무엇인가요?" primary={{ label: "고객사 추가", disabled: !unsure && !draft.email.trim(), onPress: () => void add(unsure ? unsure.email : draft.email.trim()) }}
      link={unsure ? undefined : { label: "이메일 없이 추가", onPress: () => { put({ email: "" }); void add(""); } }}>
      <StepInput id="client-email" label="담당자 이메일" placeholder="name@example.com" inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={120} disabled={unsure !== null} value={draft.email} onValue={(email) => put({ email })} />
    </StepDialog>
  );
}
