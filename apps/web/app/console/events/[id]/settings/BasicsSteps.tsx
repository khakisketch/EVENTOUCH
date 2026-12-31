"use client";

// 행사 이름·날짜(행사 설정 1번, 시안 19-1): 바꿀 줄을 누르면 그것만 묻고, 「바꾸기」를 누르면 바로 저장한다.
// 날짜를 바꾸면 함께 바뀐 것(일정, 티켓, 예약)을 말해 주고, 이미 쓰는 주소를 바꿀 때는 한 번 더 묻는다.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { consoleFetch } from "../../../../../lib/console-api";
import { readBasics, type Basics } from "../../../../../lib/event-basics-payload";
import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import StepDialog, { QUIT_EDITING } from "../../../console-ui/StepDialog";
import { StepChoice, StepInput, StepLine, StepList, StepNote, TimeRange } from "../../../console-ui/StepParts";
import { friendlyError } from "../live-board/live-board-model";
import type { RunOutcome } from "../live-board/use-run-command";
import { movedWords, overLatest } from "../moved-answer";
import { SLUG, basicsCall, clockWords, dateFollowLines, dayWords, rangeProblem, slugProblem, ticketsToReview, type BasicsKey } from "./setup-model";

type Client = { id: string; name: string };
/** seen = 질문을 연 때의 값. 그사이 다른 사람이 바꾼 것과 견준다. */
type Asked = { draft: Basics; seen: Basics };
type At = { at: "list" } | ({ at: BasicsKey } & Asked) | { at: "moved"; lines: string[]; tickets: boolean } | ({ at: "slugConfirm" } & Asked) | { at: "delete"; typed: string } | { at: "deleteConfirm"; typed: string };

export default function BasicsSteps({ eventId, event, workspace, agency, settling, send, onSaved, onClose }: {
  eventId: string; event: Record<string, unknown>; workspace: Record<string, unknown>; /** 행사를 지울 수 있는 계정(조직 관리자). */ agency: boolean; settling: boolean;
  send: (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>; onSaved: () => void; onClose: () => void;
}) {
  const router = useRouter();
  const [at, setAt] = useState<At>({ at: "list" });
  const [kept, setKept] = useState<Basics | null>(null);
  const [changed, setChanged] = useState<BasicsKey | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [clients, setClients] = useState<Client[]>([]);
  // 결과를 모르는 저장. 다시 누르면 처음 보낸 그대로 다시 보낸다: 새로 읽은 값이 이미 바뀌어 있어도 서버가 처음 결과(함께 옮긴 티켓·일정)를 돌려준다.
  const unsure = useRef<{ asked: string; before: Basics; next: Basics; call: ReturnType<typeof basicsCall> } | null>(null);
  // 방금 저장한 값은 다시 읽어 올 때까지 그대로 보인다.
  const now = settling && kept ? kept : readBasics(event, workspace);
  const opened = typeof event.stage === "string" && event.stage.toUpperCase() !== "DRAFT";

  useEffect(() => {
    let live = true;
    void (async () => {
      const response = await consoleFetch("/api/console/directory", { cache: "no-store" }).catch(() => null);
      const data = response?.ok ? ((await response.json().catch(() => null)) as { directory?: { clients?: unknown } } | null) : null;
      const found = (Array.isArray(data?.directory?.clients) ? data.directory.clients : []) as Array<Record<string, unknown> | null>;
      if (live) setClients(found.flatMap((item) => (typeof item?.id === "string" && typeof item.name === "string" ? [{ id: item.id, name: item.name }] : [])));
    })();
    return () => { live = false; };
  }, []);

  const go = (next: At) => { setError(""); setAt(next); };
  const list = () => go({ at: "list" });

  async function save({ draft, seen }: Asked, key: BasicsKey) {
    if (busy) return;
    const asked = JSON.stringify(draft);
    const held = unsure.current?.asked === asked ? unsure.current : null;
    const fresh = overLatest(seen, draft, now);
    if (!held && fresh.moved) {
      const theirs = fresh.moved === "date" ? dayWords(now.date, true) : fresh.moved === "start" || fresh.moved === "end" ? clockWords(now.start, now.end) : fresh.moved === "clientId" ? clientName(now.clientId) : fresh.moved === "name" || fresh.moved === "slug" ? now[fresh.moved] : "";
      setError(movedWords(theirs));
      setAt((old) => ("seen" in old ? { ...old, seen: now } : old));
      return;
    }
    if (!held && JSON.stringify(fresh.next) === JSON.stringify(now)) { list(); return; }
    setBusy(true);
    setError("");
    const { before, next, call } = held ?? { before: now, next: fresh.next, call: basicsCall(fresh.next, now) };
    const outcome = await send(call.command, call.payload);
    unsure.current = !outcome.ok && outcome.uncertain ? { asked, before, next, call } : null;
    setBusy(false);
    if (!outcome.ok) { if (outcome.status === 409) onSaved(); setError(friendlyError(outcome.status, outcome.code, outcome.message)); return; }
    setKept(next);
    setChanged(key);
    onSaved();
    // 메뉴의 행사 이름·날짜도 새로 읽는다.
    window.dispatchEvent(new CustomEvent("eventouch:shell-reload"));
    const lines = next.date !== before.date ? dateFollowLines(outcome.data) : [];
    go(lines.length || (next.date !== before.date && opened) ? { at: "moved", lines, tickets: ticketsToReview(outcome.data) } : { at: "list" });
  }

  async function remove(typed: string) {
    setBusy(true);
    setError("");
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/delete`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmName: typed.trim() }) });
      const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
      if (!response.ok) { setBusy(false); setError(typeof data?.error === "string" ? data.error : "행사를 지우지 못했습니다."); return; }
      // 화면이 바뀔 때까지 잠가 둔다: 한 번 더 누르면 없는 행사를 부른다.
      window.dispatchEvent(new CustomEvent("eventouch:shell-reload"));
      router.replace("/console");
    } catch {
      setBusy(false);
      setError("지웠는지 확인하지 못했습니다. 전체 행사 목록에서 이 행사가 남아 있는지 확인하세요.");
    }
  }

  const clientName = (id: string) => clients.find((item) => item.id === id)?.name ?? "";
  if (at.at === "list") {
    const line = (key: BasicsKey, label: string, value: string) => <StepLine label={label} value={value || "없음"} changed={changed === key} disabled={busy || settling} onPress={() => { setChanged(""); go({ at: key, draft: now, seen: now }); }} />;
    return (
      <StepDialog stepKey="basics" question="행사 이름·날짜" sub="바꿀 것을 누르세요." error={error} onClose={onClose} link={agency ? { label: "행사 지우기", onPress: () => go({ at: "delete", typed: "" }) } : undefined}>
        {line("name", "행사 이름", now.name)}
        {line("date", "날짜", dayWords(now.date, true))}
        {line("time", "시간", clockWords(now.start, now.end))}
        {clients.length || now.clientId ? line("client", "고객사", clientName(now.clientId) || (now.clientId ? "불러오는 중" : "")) : null}
        {line("slug", "참가자 페이지 주소", now.slug)}
      </StepDialog>
    );
  }
  if (at.at === "moved") {
    return (
      <StepDialog stepKey="moved" question="날짜를 바꿨습니다" sub={at.lines.length ? "함께 바뀐 것입니다." : undefined} onClose={onClose} primary={{ label: "확인", onPress: list }}
        link={at.tickets ? { label: "티켓을 확인할 참가자 보기", onPress: () => router.push(`/console/events/${encodeURIComponent(eventId)}/participants?ticket=review`) } : undefined}>
        {at.lines.length ? <StepList label="함께 바뀐 것" items={at.lines.map((title) => ({ key: title, title }))} /> : null}
        <StepNote>이미 올린 공지나 보낸 문자에 옛 날짜가 적혀 있으면 직접 고쳐 주세요.</StepNote>
      </StepDialog>
    );
  }
  if (at.at === "slugConfirm") {
    return (
      <StepDialog stepKey="slug-confirm" small question="참가자 페이지 주소를 바꿀까요?" sub="이미 보낸 링크와 인쇄한 QR은 더 이상 열리지 않습니다." busy={busy} error={error} onClose={onClose}
        secondary={{ label: "그대로 두기", onPress: list }} primary={{ label: "바꾸기", onPress: () => void save(at, "slug") }} />
    );
  }
  if (at.at === "delete") {
    const match = at.typed.trim() !== "" && at.typed.trim() === now.name.trim();
    return (
      <StepDialog stepKey="delete" question="행사를 지우려면 행사 이름을 적어 주세요" sub={<>참가자와 티켓, 입장 기록, 공지, 일정, 올린 파일이 모두 지워지고 되돌릴 수 없습니다. 「{now.name}」{eulParticle(now.name)} 그대로 적어 주세요.</>}
        onBack={list} onClose={onClose} primary={{ label: "다음", disabled: !match, onPress: () => go({ at: "deleteConfirm", typed: at.typed }) }}>
        <StepInput label="지울 행사 이름" value={at.typed} onValue={(typed) => setAt({ at: "delete", typed })} />
      </StepDialog>
    );
  }
  if (at.at === "deleteConfirm") {
    return (
      <StepDialog stepKey="delete-confirm" small question={`「${now.name}」${eulParticle(now.name)} 지울까요?`} sub="되돌릴 수 없습니다." busy={busy} error={error} onClose={onClose}
        secondary={{ label: "그대로 두기", onPress: list }} primary={{ label: "지우기", danger: true, onPress: () => void remove(at.typed) }} />
    );
  }

  const { draft, seen } = at;
  const key = at.at;
  const put = (next: Partial<Basics>) => { setError(""); setAt({ at: key, draft: { ...draft, ...next }, seen }); };
  const quit = JSON.stringify(draft) === JSON.stringify(seen) ? null : QUIT_EDITING;
  const common = { stepKey: `basics-${key}`, quit, busy: busy || settling, error, onBack: list, onClose };
  if (key === "name") {
    return <StepDialog {...common} question="행사 이름을 적어 주세요" sub="바꾸면 참가자 휴대폰에도 바로 바뀝니다." primary={{ label: "바꾸기", disabled: !draft.name.trim(), onPress: () => void save({ draft: { ...draft, name: draft.name.trim() }, seen }, "name") }}>
      <StepInput label="행사 이름" value={draft.name} onValue={(name) => put({ name })} />
    </StepDialog>;
  }
  if (key === "date") {
    return <StepDialog {...common} question="언제 하는 행사인가요?" sub="바꾸면 일정과 문자 예약도 같은 날수만큼 함께 옮깁니다." primary={{ label: "바꾸기", disabled: !dayWords(draft.date), onPress: () => void save(at, "date") }}>
      <StepInput label="행사 날짜" type="date" look="row" value={draft.date} onValue={(date) => put({ date })} />
      {dayWords(draft.date) ? <StepNote>{dayWords(draft.date, true)}</StepNote> : null}
    </StepDialog>;
  }
  if (key === "time") {
    const problem = rangeProblem(draft.start, draft.end);
    return <StepDialog {...common} error={error || (quit ? problem : "")} question="몇 시부터 몇 시까지인가요?" sub="바꾸면 참가자 휴대폰에도 바로 바뀝니다. 공지에 적어 둔 시간은 직접 고쳐 주세요." primary={{ label: "바꾸기", disabled: Boolean(problem), onPress: () => void save(at, "time") }}>
      <TimeRange start={draft.start} end={draft.end} onValue={put} />
    </StepDialog>;
  }
  if (key === "client") {
    // 한 번 정한 고객사는 다른 고객사로만 바꿀 수 있다(서버 규칙).
    return <StepDialog {...common} question="어느 고객사의 행사인가요?" sub="누르면 바로 바뀝니다.">
      {clients.map((item) => <StepChoice key={item.id} title={item.name} selected={item.id === draft.clientId} disabled={busy || settling} onPress={() => void save({ draft: { ...draft, clientId: item.id }, seen }, "client")} />)}
    </StepDialog>;
  }
  return (
    <StepDialog {...common} question="참가자 페이지 주소를 적어 주세요" sub="영문 소문자와 숫자, 줄표(-)만 쓸 수 있습니다." error={error || slugProblem(draft.slug)}
      primary={{ label: "바꾸기", disabled: !SLUG.test(draft.slug), onPress: () => { if (draft.slug === now.slug) list(); else if (opened) go({ at: "slugConfirm", draft, seen }); else void save(at, "slug"); } }}>
      <StepInput label="참가자 페이지 주소" value={draft.slug} maxLength={50} autoCapitalize="none" spellCheck={false} onValue={(slug) => put({ slug: slug.trim().toLowerCase() })} />
      <StepNote>{`참가자가 여는 주소: …/event/${draft.slug || "주소"}`}</StepNote>
    </StepDialog>
  );
}
