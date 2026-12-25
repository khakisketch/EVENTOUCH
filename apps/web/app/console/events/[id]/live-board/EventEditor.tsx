"use client";

// 라이브 이벤트 현황의 만들기·설정 팝업 (owner 2026-12-22: 「설정」을 누르면 종류별 목록 화면으로 보내지 말고 그냥 팝업으로).
// 종류마다 팝업 하나이고, 만들기와 고치기가 같은 창이다. 저장하면 현황으로 돌아오고, 새로 만들 때만 「저장하고 띄우기」가 실행 팝업으로 잇는다.
// 시작·마감·띄우기는 여기 없다(실행 팝업이 한다). 명령과 규칙은 모두 기존 서버 그대로다.

import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import { parseScenes } from "../../../../../lib/screen-scenes";
import DrawsWorkspace, { isoFromLocalDateTime, localDateTime, luckySelection, rouletteSnapshot, type RoulettePrizeDraft } from "../draws/DrawsWorkspace";
import { DrawEntryField, PollStyleField, type PollStyle } from "../programs/ChoiceFields";
import QuizBulkDialog, { type QuizBulkResult, type QuizCard } from "../programs/QuizBulkDialog";
import SceneDeck from "../scenes/SceneDeck";
import type { LiveModel } from "../live/live-model";
import { friendlyError, isProgramCard, type BoardCard, type BoardSource } from "./live-board-model";
import type { RunOutcome } from "./use-run-command";
import styles from "./event-editor.module.css";

export type EditorKind = "draw" | "roulette" | "lucky" | "pick" | "poll" | "teamVote" | "quiz" | "qa" | "survey" | "scene";
/** key: 고칠 카드. null이면 새로 만든다. */
export type EditorTarget = { kind: EditorKind; key: string | null; lucky?: boolean };

type Send = (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>;
type Shared = {
  eventId: string;
  workspace: Record<string, unknown>;
  send: Send;
  /** 저장이 끝났다: 알릴 말과, 바로 띄울 카드. */
  onSaved: (text: string, launchKey?: string) => void;
  onClose: () => void;
};

/** 카드의 「설정」이 여는 팝업. 퀴즈 순위처럼 설정할 것이 없으면 null. */
export function editorOf(card: Pick<BoardCard, "key" | "kind">): EditorTarget | null {
  if (isProgramCard(card)) return { kind: "draw", key: card.key };
  return card.kind === "rank" ? null : { kind: card.kind, key: card.key };
}

function record(value: unknown): Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function rows(value: unknown): Record<string, unknown>[] { return Array.isArray(value) ? value.map(record).filter((item) => typeof item.id === "string") : []; }
function text(value: unknown): string { return typeof value === "string" ? value : ""; }
function words(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }
function idOf(key: string): string { return key.slice(key.indexOf(":") + 1); }
function fresh(prefix: string): string { return `${prefix}-${crypto.randomUUID()}`; }
const CHANGED = "그사이 다른 곳에서 바뀌었습니다. 이 창을 닫고 다시 열어 주세요.";

export default function EventEditor({ target, model, source, onChanged, onNotice, onDraw, ...shared }: Shared & {
  target: EditorTarget;
  model: LiveModel;
  source: BoardSource;
  onChanged: () => void;
  onNotice: (text: string) => void;
  /** 럭키번호 창에서 「무대에서 뽑기」 추첨 만들기로 넘어간다. */
  onDraw: () => void;
}) {
  const { eventId, workspace, send, onSaved, onClose } = shared;
  if (target.kind === "draw") {
    return <DrawsWorkspace eventId={eventId} embed={{ programId: target.key ? idOf(target.key) : null, lucky: target.lucky, onClose, onSaved: (key, name, launch) => onSaved(`‘${name}’${eulParticle(name)} 저장했습니다.`, launch ? key : undefined) }} />;
  }
  if (target.kind === "quiz") return <QuizEditor {...shared} cardKey={target.key} source={source} />;
  if (target.kind === "roulette") return <RouletteEditor {...shared} creating={!target.key} />;
  if (target.kind === "lucky") return <LuckyEditor {...shared} onDraw={onDraw} />;
  if (target.kind === "teamVote") return <TeamVoteEditor {...shared} creating={!target.key} />;
  if (target.kind === "scene") {
    const base = `/api/events/${encodeURIComponent(eventId)}/files`;
    return (
      <SceneDeck eventId={eventId} scenes={parseScenes(workspace.screenScenes)} startId={target.key ? idOf(target.key) : null}
        context={{ logoUrl: source.logoFileId ? `${base}/${encodeURIComponent(source.logoFileId)}` : "", venueName: source.venueName, pageUrl: `${window.location.origin}/event/${encodeURIComponent(model.eventSlug)}` }}
        onAirId={source.display.type === "scene" ? source.display.sceneId : ""} canShow={false} send={send} onChanged={onChanged} onNotice={onNotice} onClose={onClose} />
    );
  }
  return <SimpleEditor {...shared} kind={target.kind} cardKey={target.key} canLaunch />;
}

// ---- 공통 틀 ------------------------------------------------------------------------------------

function useSave(send: Send) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 응답을 놓쳐 저장됐는지 모른다: 내용을 잠가 같은 요청(같은 commandId)만 다시 보내게 한다. 내용이 바뀌면 두 번 만들 수 있다. */
  const [unsure, setUnsure] = useState(false);
  const pressing = useRef(false);
  /** 한 번에 하나만 저장한다. 막힌 까닭은 팝업 안에 남긴다. */
  async function run(work: (call: (command: string, payload: Record<string, unknown>) => Promise<Record<string, unknown>>) => Promise<void>) {
    if (pressing.current) return;
    pressing.current = true; setBusy(true); setError(null);
    try {
      await work(async (command, payload) => {
        const outcome = await send(command, payload);
        setUnsure(!outcome.ok && outcome.uncertain);
        if (outcome.ok) return outcome.data;
        throw new Error(outcome.status === 409 && /CHANGED$/.test(outcome.code) ? CHANGED : friendlyError(outcome.status, outcome.code, outcome.message));
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "저장하지 못했습니다.");
    } finally { pressing.current = false; setBusy(false); }
  }
  return { busy, error, setError, unsure, run };
}

function Popup({ title, dirty, busy, error, unsure, launch, blocked, onSubmit, onClose, wide = false, children }: {
  title: string; dirty: boolean; busy: boolean; error: string | null; unsure: boolean;
  /** 새로 만들 때: 「저장하고 띄우기」. */ launch: boolean;
  /** 바꿀 수 없는 까닭. 저장 버튼이 없다. */ blocked?: string;
  onSubmit: (launch: boolean) => void; onClose: () => void; wide?: boolean; children: ReactNode;
}) {
  const launching = useRef(false);
  useConsoleDraftGuard(dirty, "작성 중인 이벤트 설정이 있습니다.");
  const canClose = () => !busy && (!dirty || window.confirm("저장하지 않은 내용이 있습니다. 닫을까요?"));
  return (
    <ConsoleDialog title={title} wide={wide} busy={busy} canClose={canClose} onClose={onClose}
      footer={<>
        <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => { if (canClose()) onClose(); }}>{blocked ? "닫기" : "취소"}</ProductButton>
        {blocked ? null : <>
          {launch && !unsure ? <ProductButton type="submit" form="event-editor" variant="secondary" disabled={busy} onClick={() => { launching.current = false; }}>저장만 하기</ProductButton> : null}
          <ProductButton type="submit" form="event-editor" variant="primary" busy={busy} disabled={busy} onClick={() => { if (!unsure) launching.current = launch; }} data-editor-save="">{unsure ? "다시 확인" : launch ? "저장하고 띄우기" : "저장"}</ProductButton>
        </>}
      </>}>
      <form id="event-editor" className={styles.form} noValidate data-event-editor="" onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit(launching.current); }}>
        {blocked ? <p className={styles.note} role="note">{blocked}</p> : null}
        <fieldset className={styles.fields} disabled={Boolean(blocked) || busy || unsure}>
          <legend className="sr-only">{title}</legend>
          {children}
        </fieldset>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
      </form>
    </ConsoleDialog>
  );
}

/** 한 줄씩 쓰는 목록(투표 보기·설문 질문·팀 이름). */
function Lines({ id, label, name, values, placeholders = [], min, max, fixed = 0, onChange }: {
  id: string; label: string; name: string; values: string[]; placeholders?: string[]; min: number; max: number;
  /** 앞에서부터 이만큼은 뺄 수 없다(이미 등록한 팀). */ fixed?: number;
  onChange: (values: string[]) => void;
}) {
  return (
    <div className={styles.field} role="group" aria-labelledby={id}>
      <span className={styles.label} id={id}>{label}</span>
      {values.map((value, index) => (
        <div key={index} className={styles.line}>
          <input value={value} maxLength={name === "팀" ? 80 : 200} placeholder={placeholders[index] ?? ""} aria-label={`${name} ${index + 1}`} onChange={(event) => onChange(values.map((item, at) => (at === index ? event.target.value : item)))} />
          {values.length > min && index >= fixed ? <ProductButton type="button" variant="ghost" aria-label={`${name} ${index + 1} 빼기`} onClick={() => onChange(values.filter((_, at) => at !== index))}>빼기</ProductButton> : null}
        </div>
      ))}
      {values.length < max ? <div><ProductButton type="button" variant="secondary" onClick={() => onChange([...values, ""])}>＋ {name} 추가</ProductButton></div> : null}
    </div>
  );
}

// ---- 투표 · Q&A · 만족도 평가 · 응모형 추첨 -------------------------------------------------

type SimpleKind = "poll" | "qa" | "survey" | "pick";
const SIMPLE: Record<SimpleKind, { type: string; name: string; titleLabel: string; title: string; placeholder: string }> = {
  poll: { type: "poll", name: "투표", titleLabel: "질문", title: "", placeholder: "예) 다음 세션에서 듣고 싶은 주제는?" },
  qa: { type: "qa", name: "Q&A", titleLabel: "제목", title: "연사에게 질문하기", placeholder: "예) 연사에게 질문하기" },
  survey: { type: "survey", name: "만족도 평가", titleLabel: "제목", title: "행사 만족도 조사", placeholder: "예) 행사 만족도 조사" },
  pick: { type: "draw", name: "응모형 추첨", titleLabel: "추첨 이름", title: "응모 추첨", placeholder: "예) 커피 쿠폰 추첨" },
};
const SURVEY_START = ["전반적인 만족도", "콘텐츠 구성", "현장 운영", "행사장 편의성", "재참석 의향"];

function SimpleEditor({ kind, cardKey, workspace, send, onSaved, onClose, canLaunch }: Shared & { kind: SimpleKind; cardKey: string | null; canLaunch: boolean }) {
  const meta = SIMPLE[kind];
  const id = cardKey ? idOf(cardKey) : "";
  const saved = rows(workspace.modules).find((item) => item.id === id);
  const [start] = useState(() => ({
    title: saved ? text(saved.title) : meta.title,
    options: saved && words(saved.options).length ? words(saved.options) : ["", ""],
    questions: saved && words(saved.questions).length ? words(saved.questions) : SURVEY_START,
    style: (saved?.pollStyle === "ranking" ? "ranking" : "bar") as PollStyle,
    after: saved?.resultsAfterClose === true,
    entry: saved ? saved.entryMode === "ENTRY" : true,
  }));
  const [draft, setDraft] = useState(start);
  const { busy, error, setError, unsure, run } = useSave(send);
  const set = (next: Partial<typeof start>) => { setDraft((now) => ({ ...now, ...next })); setError(null); };
  const answered = Boolean(saved) && (kind === "qa" ? rows(workspace.questions).some((item) => item.moduleId === id)
    : kind === "pick" ? Array.isArray(saved?.drawHistory) && saved.drawHistory.length > 0
    : Array.isArray(workspace.responses) && workspace.responses.some((item) => record(item).moduleId === id));
  const blocked = cardKey && !saved ? "이 이벤트를 찾을 수 없습니다. 이미 지워졌을 수 있습니다."
    : answered ? `이미 받은 ${kind === "qa" ? "질문" : kind === "pick" ? "추첨 결과" : "답"}이 있어 바꿀 수 없습니다. 다르게 하려면 새로 만드세요.` : undefined;

  function submit(launch: boolean) {
    if (!draft.title.trim()) { setError(`${meta.titleLabel}${eulParticle(meta.titleLabel)} 쓰세요.`); document.getElementById("editor-title")?.focus(); return; }
    const options = draft.options.map((item) => item.trim()).filter(Boolean);
    const questions = draft.questions.map((item) => item.trim()).filter(Boolean);
    if (kind === "poll" && options.length < 2) { setError("보기를 2개 이상 쓰세요."); return; }
    if (kind === "survey" && !questions.length) { setError("질문을 1개 이상 쓰세요."); return; }
    void run(async (call) => {
      const data = await call("module.save", {
        type: meta.type, title: draft.title.trim(), ...(saved ? { id, expectedContentVersion: Number(saved.contentVersion) || 0 } : {}),
        ...(kind === "poll" ? { options, pollStyle: draft.style, resultsAfterClose: draft.after } : {}),
        ...(kind === "survey" ? { questions } : {}),
        ...(kind === "pick" ? { entryMode: draft.entry ? "ENTRY" : "PRESENT" } : {}),
      });
      onSaved(`‘${draft.title.trim()}’${eulParticle(draft.title.trim())} 저장했습니다.`, launch ? `${kind}:${text(record(data.module).id)}` : undefined);
    });
  }

  return (
    <Popup title={saved ? `${meta.name} 설정` : `${meta.name} 만들기`} dirty={JSON.stringify(draft) !== JSON.stringify(start)} busy={busy} error={error} unsure={unsure} launch={canLaunch && !cardKey} blocked={blocked} onSubmit={submit} onClose={onClose}>
      <div className={styles.field}>
        <label className={styles.label} htmlFor="editor-title">{meta.titleLabel}</label>
        <input id="editor-title" maxLength={100} value={draft.title} placeholder={meta.placeholder} onChange={(event) => set({ title: event.target.value })} />
      </div>
      {kind === "poll" ? <>
        <Lines id="editor-options" label="보기" name="보기" min={2} max={30} values={draft.options} placeholders={["예) 한식", "예) 양식"]} onChange={(options) => set({ options })} />
        <PollStyleField value={draft.style} onChange={(style) => set({ style })} />
        <label className={styles.check}><input type="checkbox" checked={draft.after} onChange={(event) => set({ after: event.target.checked })} /><span>결과는 투표를 마감한 뒤에 보여 주기</span></label>
      </> : null}
      {kind === "survey" ? <Lines id="editor-questions" label="별점을 받을 질문" name="질문" min={1} max={30} values={draft.questions} onChange={(questions) => set({ questions })} /> : null}
      {kind === "pick" ? <DrawEntryField entry={draft.entry} onChange={(entry) => set({ entry })} /> : null}
    </Popup>
  );
}

// ---- 퀴즈: 만들기와 고치기가 같은 창 -----------------------------------------------------------------

function quizPayload(card: QuizCard): Record<string, unknown> {
  return card.kind === "choice"
    ? { title: card.title.trim(), quizKind: "choice", options: card.options.map((item) => item.trim()).filter(Boolean), answer: card.options[card.correct].trim() }
    : { title: card.title.trim(), quizKind: "text", answers: card.answers.map((item) => item.trim()).filter(Boolean) };
}

function QuizEditor({ cardKey, source, workspace, send, onSaved, onClose }: Shared & { cardKey: string | null; source: BoardSource }) {
  const setId = cardKey?.startsWith("quizSet:") ? idOf(cardKey) : null;
  const [start] = useState(() => {
    const quizzes = rows(workspace.modules).filter((item) => item.type === "quiz").sort((a, b) => (Number(a.order) || 1e9) - (Number(b.order) || 1e9));
    const set = source.quizSets.find((item) => item.id === setId);
    const picked = !cardKey || (setId && !set) ? [] : set ? set.moduleIds.flatMap((id) => quizzes.filter((item) => item.id === id)) : quizzes;
    const answered = new Set((Array.isArray(workspace.responses) ? workspace.responses : []).map((item) => text(record(item).moduleId)));
    const cards = picked.map((item, index): QuizCard => {
      const choice = item.quizKind === "choice";
      const options = words(item.options);
      const answers = words(item.answers).length ? words(item.answers) : text(item.answer) ? [text(item.answer)] : [""];
      return { key: index + 1, id: text(item.id), locked: answered.has(text(item.id)) || undefined, title: text(item.title), kind: choice ? "choice" : "text", answers: choice ? [""] : answers, options: choice && options.length >= 2 ? options : ["", ""], correct: choice ? Math.max(0, options.indexOf(text(item.answer))) : 0 };
    });
    return { title: cardKey ? set ? set.title : null : "", cards, expected: { ...(set ? { title: set.title } : {}), modules: picked.map((item) => ({ id: text(item.id), contentVersion: Number(item.contentVersion) || 0 })) } };
  });

  async function save(title: string, cards: QuizCard[], launch: boolean): Promise<QuizBulkResult> {
    const fail = (outcome: Extract<RunOutcome, { ok: false }>): QuizBulkResult => ({ ok: false, message: outcome.code === "QUIZ_CHANGED" ? CHANGED : friendlyError(outcome.status, outcome.code, outcome.message), field: outcome.field ?? null, unsure: outcome.uncertain });
    if (!cardKey) {
      const outcome = await send("quiz.bulk.save", { questions: cards.map(quizPayload), setTitle: title });
      if (!outcome.ok) return fail(outcome);
      onSaved(`퀴즈 ‘${title}’ ${cards.length}문제를 저장했습니다.`, launch ? `quizSet:${text(record(outcome.data.quizSet).id)}` : undefined);
      return { ok: true };
    }
    // 고치기는 명령 하나다: 이름·내용·추가·삭제·순서가 함께 저장되거나 하나도 저장되지 않는다(server saveQuizEdit).
    const outcome = await send("quiz.edit.save", {
      ...(setId ? { id: setId, title } : {}), expected: start.expected,
      questions: cards.map((card) => {
        const before = card.id ? start.cards.find((item) => item.id === card.id) : undefined;
        const same = before && (card.locked || JSON.stringify(quizPayload(before)) === JSON.stringify(quizPayload(card)));
        return same ? { id: card.id, keep: true } : { ...(card.id ? { id: card.id } : {}), ...quizPayload(card) };
      }),
    });
    if (!outcome.ok) return fail(outcome);
    onSaved(`퀴즈${title ? ` ‘${title}’` : ""}${eulParticle(title || "퀴즈")} 저장했습니다.`);
    return { ok: true };
  }

  const running = Boolean(cardKey && source.quizLive?.active && (source.quizLive.setId ? source.quizLive.setId === setId : !setId));
  return (
    <QuizBulkDialog locked={false} setsFull={false} onClose={onClose} board={{
      heading: cardKey ? "퀴즈 설정" : "퀴즈 만들기", title: start.title, cards: start.cards, canLaunch: !cardKey, onSave: save,
      blocked: setId && start.title === null ? "이 퀴즈를 찾을 수 없습니다. 이미 지워졌을 수 있습니다." : running ? "지금 진행 중인 퀴즈입니다. 퀴즈를 끝낸 뒤에 바꿀 수 있습니다." : undefined,
    }} />
  );
}

// ---- 모바일 룰렛 ----------------------------------------------------------------------------------

function RouletteEditor({ creating, workspace, send, onSaved, onClose }: Shared & { creating: boolean }) {
  const [start] = useState(() => {
    const saved = rouletteSnapshot({ ...workspace, rouletteConfig: workspace.rouletteConfig ?? null, rouletteConfigVersion: workspace.rouletteConfigVersion ?? 0 });
    const blank = (): RoulettePrizeDraft => ({ id: fresh("prize"), label: "", quantity: "", unlimited: false, noReward: false, weight: "" });
    return { version: saved?.version ?? null, set: Boolean(saved?.config.prizes.length), prizes: saved?.config.prizes.length ? saved.config.prizes : [blank(), blank()], from: localDateTime(saved?.config.startsAt), to: localDateTime(saved?.config.endsAt) };
  });
  const [prizes, setPrizes] = useState(start.prizes);
  const [from, setFrom] = useState(start.from);
  const [to, setTo] = useState(start.to);
  const { busy, error, setError, unsure, run } = useSave(send);
  const spun = Array.isArray(workspace.rouletteResults) ? workspace.rouletteResults.length : 0;
  const patch = (id: string, next: Partial<RoulettePrizeDraft>) => { setPrizes((all) => all.map((item) => (item.id === id ? { ...item, ...next } : item))); setError(null); };

  function submit(launch: boolean) {
    const used = prizes.filter((prize) => prize.label.trim() || prize.quantity || prize.unlimited);
    if (!used.length) { setError("경품을 1개 이상 쓰세요."); return; }
    for (const prize of used) {
      if (!prize.label.trim()) { setError("이름이 빈 경품이 있습니다."); return; }
      if (!prize.unlimited && !/^\d+$/.test(prize.quantity)) { setError(`「${prize.label}」의 수량을 숫자로 쓰거나 「수량 제한 없음」을 고르세요.`); return; }
    }
    if (from && to && from >= to) { setError("끝나는 시간은 시작 시간보다 늦어야 합니다."); return; }
    void run(async (call) => {
      await call("roulette.config.save-reviewed", {
        expectedVersion: start.version,
        prizes: used.map((prize) => ({ id: prize.id, label: prize.label.trim(), quantity: prize.unlimited ? null : Number(prize.quantity), ...(prize.weight ? { weight: Number(prize.weight) } : prize.unlimited ? { weight: 1 } : {}), noReward: prize.noReward })),
        ...(from !== start.from ? { startsAt: isoFromLocalDateTime(from) ?? "" } : {}), ...(to !== start.to ? { endsAt: isoFromLocalDateTime(to) ?? "" } : {}),
      });
      onSaved("룰렛을 저장했습니다.", launch ? "roulette" : undefined);
    });
  }

  return (
    <Popup title={start.set ? "모바일 룰렛 설정" : "모바일 룰렛 만들기"} wide dirty={JSON.stringify([prizes, from, to]) !== JSON.stringify([start.prizes, start.from, start.to])} busy={busy} error={error} unsure={unsure} launch={creating}
      blocked={start.version === null ? "룰렛 설정을 읽지 못했습니다. 창을 닫고 새로고침해 주세요." : undefined} onSubmit={submit} onClose={onClose}>
      {spun ? <p className={styles.note} role="note">이미 {spun}번 돌려서 경품 이름과 개수는 그대로 두고 수량만 바꿀 수 있습니다.</p> : null}
      <ul className={styles.prizes} aria-label="경품">
        {prizes.map((prize, index) => (
          <li key={prize.id} className={styles.prize}>
            <div className={styles.field}><label className={styles.label} htmlFor={`prize-${prize.id}`}>경품 {index + 1}</label>
              <input id={`prize-${prize.id}`} maxLength={80} value={prize.label} disabled={spun > 0} placeholder={index ? "예) 다음 기회에" : "예) 커피 쿠폰"} onChange={(event) => patch(prize.id, { label: event.target.value })} /></div>
            <div className={styles.field}><label className={styles.label} htmlFor={`count-${prize.id}`}>수량</label>
              <input id={`count-${prize.id}`} inputMode="numeric" value={prize.unlimited ? "" : prize.quantity} disabled={prize.unlimited} placeholder={prize.unlimited ? "제한 없음" : "예) 10"} onChange={(event) => patch(prize.id, { quantity: event.target.value.replace(/\D/g, "") })} /></div>
            <div className={styles.field}><label className={styles.label} htmlFor={`weight-${prize.id}`}>잘 나오는 정도</label>
              <input id={`weight-${prize.id}`} inputMode="numeric" value={prize.weight} placeholder={prize.unlimited ? "1" : "자동"} onChange={(event) => patch(prize.id, { weight: event.target.value.replace(/\D/g, "") })} /></div>
            <div className={styles.prizeTools}>
              <label className={styles.check}><input type="checkbox" checked={prize.unlimited} disabled={spun > 0} onChange={(event) => patch(prize.id, { unlimited: event.target.checked })} /><span>수량 제한 없음</span></label>
              <label className={styles.check}><input type="checkbox" checked={prize.noReward} disabled={spun > 0} onChange={(event) => patch(prize.id, { noReward: event.target.checked })} /><span>꽝</span></label>
              <ProductButton type="button" variant="ghost" aria-label={`경품 ${index + 1} 빼기`} disabled={spun > 0 || prizes.length <= 1} onClick={() => setPrizes((all) => all.filter((item) => item.id !== prize.id))}>빼기</ProductButton>
            </div>
          </li>
        ))}
      </ul>
      <div><ProductButton type="button" variant="secondary" disabled={spun > 0 || prizes.length >= 20} onClick={() => setPrizes((all) => [...all, { id: fresh("prize"), label: "", quantity: "", unlimited: false, noReward: false, weight: "" }])}>＋ 경품 추가</ProductButton></div>
      <p className={styles.hint}>「잘 나오는 정도」를 비워 두면 남은 수량이 많은 경품이 더 잘 나옵니다.</p>
      <div className={styles.pair}>
        <div className={styles.field}><label className={styles.label} htmlFor="roulette-from">시작 시간 (안 정해도 됩니다)</label><input id="roulette-from" type="datetime-local" value={from} onChange={(event) => setFrom(event.target.value)} /></div>
        <div className={styles.field}><label className={styles.label} htmlFor="roulette-to">끝나는 시간 (안 정해도 됩니다)</label><input id="roulette-to" type="datetime-local" value={to} onChange={(event) => setTo(event.target.value)} /></div>
      </div>
    </Popup>
  );
}

// ---- 럭키번호 --------------------------------------------------------------------------------------

function LuckyEditor({ workspace, send, onSaved, onClose, onDraw }: Shared & { onDraw: () => void }) {
  const config = record(workspace.luckyConfig);
  const [range, setRange] = useState({ min: Number(config.min) || 1, max: Number(config.max) || 900 });
  const [min, setMin] = useState(String(range.min));
  const [max, setMax] = useState(String(range.max));
  const [given, setGiven] = useState<number | null>(null);
  const { busy, error, setError, unsure, run } = useSave(send);
  const people = useMemo(() => luckySelection(
    rows(workspace.participants).map((person) => ({ id: text(person.id), name: text(person.name), company: text(person.company), group: text(person.group), status: text(person.status).toUpperCase(), revoked: person.revoked === true, luckyEligible: (person.revoked == null || person.revoked === false) && (person.cancelled == null || person.cancelled === false) })),
    (Array.isArray(workspace.luckyNumbers) ? workspace.luckyNumbers : []).flatMap((item) => { const entry = record(item); return typeof entry.participantId === "string" ? [{ participantId: entry.participantId, number: Number(entry.number) }] : []; }),
  ), [workspace]);
  const missing = given === null ? people.missing.length : 0;
  const dirty = min !== String(range.min) || max !== String(range.max);

  const lastRef = useRef<"close" | "give" | "draw">("close");
  function submit(wanted: "close" | "give" | "draw") {
    // 응답을 놓친 뒤에는 놓친 그 일을 다시 확인한다.
    const then = unsure ? lastRef.current : wanted;
    lastRef.current = then;
    const next = { min: Number(min), max: Number(max) };
    if (!Number.isInteger(next.min) || !Number.isInteger(next.max) || next.min < 1 || next.max < next.min || next.max > 999999) { setError("번호는 1부터 999999 사이로, 끝 번호가 시작 번호보다 크게 쓰세요."); return; }
    void run(async (call) => {
      if (dirty) { await call("lucky.config.save-reviewed", { ...next, expectedRange: range }); setRange(next); }
      if (then === "draw") { onDraw(); return; }
      if (then === "close") { onSaved("럭키번호 범위를 저장했습니다."); return; }
      const ids = people.missing.map((person) => person.id);
      for (let at = 0; at < ids.length; at += 5000) await call("lucky.preassign-range-reviewed", { participantIds: ids.slice(at, at + 5000), expectedRange: next });
      setGiven(ids.length);
    });
  }

  return (
    <Popup title="럭키번호 설정" dirty={dirty} busy={busy} error={error} unsure={unsure} launch={false} onSubmit={() => submit("close")} onClose={onClose}>
      <div className={styles.pair}>
        <div className={styles.field}><label className={styles.label} htmlFor="lucky-from">시작 번호</label><input id="lucky-from" inputMode="numeric" value={min} onChange={(event) => { setMin(event.target.value.replace(/\D/g, "")); setError(null); }} /></div>
        <div className={styles.field}><label className={styles.label} htmlFor="lucky-to">끝 번호</label><input id="lucky-to" inputMode="numeric" value={max} onChange={(event) => { setMax(event.target.value.replace(/\D/g, "")); setError(null); }} /></div>
      </div>
      <div className={styles.action}>
        <p role="status">{given ? `${given}명에게 번호를 나눠 줬습니다.` : missing ? `아직 번호가 없는 참가자 ${missing}명` : people.eligible.length ? `참가자 ${people.eligible.length}명 모두 번호가 있습니다.` : "번호를 받을 참가자가 아직 없습니다."}</p>
        {missing ? <ProductButton type="button" variant="secondary" disabled={busy} onClick={() => submit("give")}>{missing}명에게 번호 나눠 주기</ProductButton> : null}
      </div>
      <div className={styles.action}>
        <p>번호를 받은 사람 중에서 무대에서 당첨자를 뽑습니다.</p>
        <ProductButton type="button" variant="secondary" disabled={busy} onClick={() => submit("draw")}>무대 추첨 만들기</ProductButton>
      </div>
    </Popup>
  );
}

// ---- 팀 투표 ---------------------------------------------------------------------------------------

function TeamVoteEditor({ creating, workspace, send, onSaved, onClose }: Shared & { creating: boolean }) {
  const [start] = useState(() => {
    const teams = rows(workspace.teams).sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    const config = record(workspace.voteConfig);
    return { teams: teams.map((team) => ({ id: text(team.id), name: text(team.name), order: Number(team.order) || 0 })), pick: Number(config.pickCount) || 5, open: config.resultsPublished === true };
  });
  const [names, setNames] = useState(() => (start.teams.length ? start.teams.map((team) => team.name) : ["", ""]));
  const [pick, setPick] = useState(String(creating && !start.teams.length ? 1 : start.pick));
  const [initial] = useState(() => JSON.stringify([names, pick, start.open]));
  const [open, setOpen] = useState(start.open);
  const done = useRef(new Map<string, string>());
  const { busy, error, setError, unsure, run } = useSave(send);
  const voted = Array.isArray(workspace.votes) && workspace.votes.length > 0;

  function submit(launch: boolean) {
    const count = Number(pick);
    const kept = names.map((name) => name.trim());
    if (start.teams.some((_, index) => !kept[index])) { setError("이미 등록한 팀의 이름은 비울 수 없습니다."); return; }
    const filled = kept.filter(Boolean);
    if (new Set(filled).size !== filled.length) { setError("같은 이름의 팀이 있습니다."); return; }
    if (!Number.isInteger(count) || count < 1 || count > 20) { setError("한 사람이 고르는 팀 수를 1~20으로 쓰세요."); return; }
    if (filled.length < Math.max(2, count)) { setError(`팀을 ${Math.max(2, count)}개 이상 쓰세요.`); return; }
    void run(async (call) => {
      for (const [index, name] of kept.entries()) {
        const old = start.teams[index];
        if (!name || voted || (old ? done.current.get(old.id) ?? old.name : done.current.get(name)) === name) continue;
        await call("team.save", old ? { id: old.id, name, order: old.order } : { name });
        done.current.set(old ? old.id : name, name);
      }
      await call("vote.config.save", { pickCount: count, resultsPublished: open });
      onSaved("팀 투표를 저장했습니다.", launch ? "teamVote" : undefined);
    });
  }

  return (
    <Popup title={start.teams.length ? "팀 투표 설정" : "팀 투표 만들기"} dirty={JSON.stringify([names, pick, open]) !== initial} busy={busy} error={error} unsure={unsure} launch={creating} onSubmit={submit} onClose={onClose}>
      {voted ? <p className={styles.note} role="note">이미 투표가 들어와 팀과 고르는 수는 바꿀 수 없습니다. 결과 공개만 바꿀 수 있습니다.</p> : null}
      <fieldset className={styles.fields} disabled={voted}>
        <legend className="sr-only">팀</legend>
        <Lines id="editor-teams" label="팀이나 작품 이름" name="팀" min={2} max={50} fixed={start.teams.length} values={names} placeholders={["예) 파랑 팀", "예) 주황 팀"]} onChange={(next) => { setNames(next); setError(null); }} />
        <div className={styles.field}><label className={styles.label} htmlFor="vote-pick">한 사람이 고르는 팀 수</label><input id="vote-pick" className={styles.short} inputMode="numeric" value={pick} onChange={(event) => { setPick(event.target.value.replace(/\D/g, "")); setError(null); }} /></div>
      </fieldset>
      <label className={styles.check}><input type="checkbox" checked={open} onChange={(event) => setOpen(event.target.checked)} /><span>참가자에게 결과 보여 주기</span></label>
    </Popup>
  );
}
