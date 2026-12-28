"use client";

// 화면 꾸미기: 행사장 대형 화면과 독립 스크린의 모든 라이브 장면(럭키드로우·룰렛·퀴즈·투표·질문·설문·사진·게시판)이
// 함께 쓰는 한 벌(행사 기본)과, 프로그램마다 따로 두는 덮어쓰기. 값은 비워 두면 원래 화면이다.
// 미리보기는 실제 장면 컴포넌트(DisplayBoard)를 그대로 쓴다. 저장은 live.style.save 한 명령이고,
// 같은 요청은 같은 commandId로 다시 보내 응답을 잃어도 두 번 적용되지 않는다.

import { useMemo, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductSelect from "../../../../ui/ProductSelect";
import ConsoleChoiceGroup from "../../../console-ui/ConsoleChoiceGroup";
import ConsoleFormActions from "../../../console-ui/ConsoleFormActions";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import { consoleFetch } from "../../../../../lib/console-api";
import { lowQuizContrast } from "../../../../../lib/quiz-answer";
import DisplayBoard from "../../../../screen/[slug]/DisplayBoard";
import styles from "./live-style.module.css";

export type LiveStyleImage = { fileId: string; name?: string } | null;
export type LiveStyleDraft = {
  title: string; guide: string; logo: LiveStyleImage; textColor: string; bgColor: string; bgImage: LiveStyleImage; accentColor: string; cellShape: "" | "round" | "square";
};
export type LiveStyleStored = { revision: number; default: LiveStyleDraft; programs: Record<string, LiveStyleDraft> };
export type StyleModule = { id: string; title: string; type: string };

const EMPTY: LiveStyleDraft = { title: "", guide: "", logo: null, textColor: "", bgColor: "", bgImage: null, accentColor: "", cellShape: "" };
const HEX = /^#[0-9a-f]{6}$/i;
const IMAGE_MAX = 499999;
const TYPE_LABEL: Record<string, string> = { draw: "럭키드로우", quiz: "퀴즈", poll: "투표", qa: "질문", survey: "설문", photo: "사진", board: "게시판" };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function draftOf(value: unknown): LiveStyleDraft {
  const source = record(value) ?? {};
  const text = (key: string) => (typeof source[key] === "string" ? (source[key] as string) : "");
  const color = (key: string) => (HEX.test(text(key)) ? text(key).toLowerCase() : "");
  const image = (key: string): LiveStyleImage => {
    const found = record(source[key]);
    return found && typeof found.fileId === "string" && found.fileId ? { fileId: found.fileId, name: typeof found.name === "string" ? found.name : "" } : null;
  };
  return {
    title: text("title"), guide: text("guide"), logo: image("logo"), textColor: color("textColor"), bgColor: color("bgColor"),
    bgImage: image("bgImage"), accentColor: color("accentColor"), cellShape: text("cellShape") === "round" || text("cellShape") === "square" ? (text("cellShape") as "round" | "square") : "",
  };
}

export function parseStoredLiveStyle(value: unknown): LiveStyleStored {
  const source = record(value) ?? {};
  const programs: Record<string, LiveStyleDraft> = {};
  for (const [id, style] of Object.entries(record(source.programs) ?? {})) programs[id] = draftOf(style);
  return { revision: typeof source.revision === "number" && Number.isSafeInteger(source.revision) ? source.revision : 0, default: draftOf(source.default), programs };
}

function sameDraft(a: LiveStyleDraft, b: LiveStyleDraft): boolean {
  return a.title === b.title && a.guide === b.guide && (a.logo?.fileId ?? "") === (b.logo?.fileId ?? "") && a.textColor === b.textColor && a.bgColor === b.bgColor
    && (a.bgImage?.fileId ?? "") === (b.bgImage?.fileId ?? "") && a.accentColor === b.accentColor && a.cellShape === b.cellShape;
}

function randomId(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

// What the preview board reads: the same public shape the server projects (images read through the operator route).
function previewPayload(eventName: string, eventDate: string, scene: string, module: StyleModule | null, stored: LiveStyleStored, scope: string, draft: LiveStyleDraft) {
  const image = (value: LiveStyleImage) => (value ? { fileId: value.fileId, name: value.name ?? "", type: "image/png", size: 0 } : undefined);
  const pub = (style: LiveStyleDraft) => ({
    ...(style.title ? { title: style.title } : {}), ...(style.guide ? { guide: style.guide } : {}), ...(style.textColor ? { textColor: style.textColor } : {}),
    ...(style.bgColor ? { bgColor: style.bgColor } : {}), ...(style.accentColor ? { accentColor: style.accentColor } : {}), ...(style.cellShape ? { cellShape: style.cellShape } : {}),
    ...(style.logo ? { logo: image(style.logo) } : {}), ...(style.bgImage ? { bgImage: image(style.bgImage) } : {}),
  });
  const programs: Record<string, unknown> = {};
  for (const [id, style] of Object.entries(stored.programs)) programs[id] = pub(style);
  const base = scope === "default" ? draft : stored.default;
  if (scope !== "default") programs[scope] = pub(draft);
  const moduleId = module?.id ?? `preview-${scene}`;
  const type = scene === "draw" ? "draw" : scene === "quiz" ? "quiz" : scene === "poll" ? "poll" : "idle";
  return {
    event: { id: "preview", name: eventName || "행사 이름", date: eventDate || "2026-01-01", features: ["screen", "draw", "quiz", "poll"] },
    workspace: {
      venue: { name: "" }, notices: [{ id: "n1", title: "공지 미리보기", body: "행사장 안내 문구가 이렇게 보입니다." }], program: [],
      modules: scene === "idle" ? [] : [{ id: moduleId, type, title: module?.title ?? (scene === "poll" ? "가장 좋았던 순서는?" : scene === "quiz" ? "이 행사가 처음 열린 해는?" : "럭키드로우"), status: "OPEN", published: true,
        ...(scene === "quiz" ? { quizKind: "choice" } : {}),
        options: scene === "poll" ? ["첫 번째", "두 번째", "세 번째"] : scene === "quiz" ? ["2019년", "2021년", "2023년", "2025년"] : [], counts: scene === "poll" ? [8, 5, 3] : [], drawHistory: [] }],
      display: scene === "idle" ? { type: "idle", moduleId: null } : { type, moduleId, ready: scene === "draw", programId: "" },
      liveStyle: { default: pub(base), programs },
      drawPrograms: [], luckyDigits: 3, quizConfig: { menuTitle: "퀴즈", textColor: "", bgColor: "" }, branding: { logo: null },
    },
  };
}

/** 저장 전 모습 그대로의 행사장 화면 한 장. 행사 설정의 「화면 꾸미기」도 같은 그림을 쓴다. */
export function LiveStylePreview({ eventId, eventName, eventDate = "", eventSlug, scene, module = null, stored, scope = "default", draft, maxDisplayWidth, caption }: {
  eventId: string; eventName: string; eventDate?: string; eventSlug: string; scene: string; module?: StyleModule | null; stored: LiveStyleStored; scope?: string; draft: LiveStyleDraft; maxDisplayWidth: number; caption: string;
}) {
  const feed = useMemo(() => ({
    payload: previewPayload(eventName, eventDate, scene, module, stored, scope, draft), key: JSON.stringify([scene, scope, draft]), stale: false, offsetMs: 0, lastGoodMs: 0,
  }), [eventName, eventDate, scene, module, stored, scope, draft]);
  return (
    <DeviceFrame variant="screen" fixed maxDisplayWidth={maxDisplayWidth} caption={caption}>
      <div className={styles.previewStage} aria-label="꾸미기 미리보기">
        <DisplayBoard slug={eventSlug} external={feed} readOnly previewFileBase={`/api/events/${encodeURIComponent(eventId)}/files`} />
      </div>
    </DeviceFrame>
  );
}

export default function LiveStyleEditor({ eventId, eventName, eventSlug, modules, stored, initialScope, disabled, legacyNote, onSaved, onClose }: {
  eventId: string; eventName: string; eventSlug: string; modules: StyleModule[]; stored: LiveStyleStored; initialScope: string; disabled: boolean;
  /** Names the older draw style / quiz colors that still apply where nothing here is set. */
  legacyNote: string | null;
  onSaved: () => void; onClose: () => void;
}) {
  const [scope, setScope] = useState(initialScope === "default" || modules.some((module) => module.id === initialScope) ? initialScope : "default");
  const [revision, setRevision] = useState(stored.revision);
  const [saved, setSaved] = useState(stored);
  const current = scope === "default" ? saved.default : saved.programs[scope] ?? EMPTY;
  const [draft, setDraft] = useState<LiveStyleDraft>(current);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [sceneChoice, setSceneChoice] = useState("draw");
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const module = scope === "default" ? null : modules.find((item) => item.id === scope) ?? null;
  const scene = module ? (["draw", "quiz", "poll"].includes(module.type) ? module.type : "idle") : sceneChoice;
  const dirty = !sameDraft(draft, current);
  const lowContrast = lowQuizContrast(draft.textColor, draft.bgColor);

  function chooseScope(next: string) {
    if (busy) return;
    setScope(next);
    setDraft(next === "default" ? saved.default : saved.programs[next] ?? EMPTY);
    setMessage(null);
  }
  const set = <K extends keyof LiveStyleDraft>(key: K, value: LiveStyleDraft[K]) => setDraft((old) => ({ ...old, [key]: value }));

  async function chooseFile(key: "logo" | "bgImage", file: File | undefined) {
    if (!file) return;
    setMessage(null);
    if (!["image/png", "image/jpeg"].includes(file.type)) { setMessage({ tone: "error", text: "JPG 또는 PNG 이미지만 올릴 수 있습니다." }); return; }
    if (file.size > IMAGE_MAX) { setMessage({ tone: "error", text: "이미지는 500KB보다 작아야 합니다." }); return; }
    setBusy(true);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(file.name)}&commandId=${encodeURIComponent(randomId("livestyle-file"))}`,
        { method: "POST", headers: { "content-type": file.type }, body: file });
      const data = (await response.json().catch(() => null)) as { file?: { fileId?: unknown; name?: unknown }; error?: unknown } | null;
      const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
      if (!response.ok || !/^[A-Za-z0-9_-]{1,160}$/.test(fileId)) {
        setMessage({ tone: "error", text: typeof data?.error === "string" ? data.error : "이미지를 올리지 못했습니다. 다시 시도하세요." });
        return;
      }
      set(key, { fileId, name: typeof data?.file?.name === "string" ? data.file.name : file.name });
    } catch { setMessage({ tone: "error", text: "이미지를 올리지 못했습니다. 연결을 확인하세요." }); } finally { setBusy(false); }
  }

  async function send(payload: Record<string, unknown>, done: string) {
    if (busy || disabled) return;
    setBusy(true); setMessage(null);
    // 같은 내용의 다시 보내기는 같은 commandId라, 응답을 잃어도 서버가 한 번만 적용한다.
    const key = JSON.stringify(payload);
    if (!attempt.current || attempt.current.key !== key) attempt.current = { key, id: randomId("livestyle") };
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: attempt.current.id, command: "live.style.save", payload }),
      });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        if (response.status < 500 && ![408, 425, 429].includes(response.status)) attempt.current = null;
        setMessage({ tone: "error", text: response.status === 409 && data?.code === "LIVE_STYLE_CHANGED" ? "다른 곳에서 먼저 바뀌었습니다. 닫았다가 다시 열어 최신 내용을 확인하세요." : typeof data?.error === "string" ? data.error : "저장하지 못했습니다. 같은 버튼을 다시 누르면 같은 요청으로 다시 보냅니다." });
        return;
      }
      attempt.current = null;
      const next = parseStoredLiveStyle(data?.liveStyle);
      setSaved(next); setRevision(next.revision);
      setDraft(scope === "default" ? next.default : next.programs[scope] ?? EMPTY);
      setMessage({ tone: "ok", text: data?.lowContrast === true ? `${done} 글자색과 배경색이 비슷해 멀리서 읽기 어려울 수 있습니다.` : done });
      onSaved();
    } catch { setMessage({ tone: "error", text: "서버에 연결하지 못했습니다. 같은 버튼을 다시 누르면 같은 요청으로 다시 보냅니다." }); } finally { setBusy(false); }
  }

  function save() {
    const patch: Record<string, unknown> = {};
    for (const key of ["title", "guide", "textColor", "bgColor", "accentColor", "cellShape"] as const) patch[key] = draft[key] || null;
    for (const key of ["logo", "bgImage"] as const) patch[key] = draft[key] ? { fileId: draft[key]!.fileId } : null;
    void send({ scope: scope === "default" ? "default" : "program", ...(scope === "default" ? {} : { moduleId: scope }), expectedRevision: revision, style: patch },
      scope === "default" ? "모든 라이브 화면의 기본 꾸미기를 저장했습니다." : "이 프로그램만 다르게 저장했습니다.");
  }
  function reset() {
    void send({ scope: scope === "default" ? "default" : "program", ...(scope === "default" ? {} : { moduleId: scope }), expectedRevision: revision, reset: true },
      "원래 화면으로 되돌렸습니다.");
  }

  const colorField = (id: string, label: string, key: "textColor" | "bgColor" | "accentColor") => (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.colorRow}>
        <input id={id} type="color" value={HEX.test(draft[key]) ? draft[key] : "#000000"} disabled={disabled || busy || draft[key] === ""} onChange={(event) => set(key, event.target.value)} />
        <label className={styles.checkLine}>
          <input type="checkbox" checked={draft[key] === ""} disabled={disabled || busy} onChange={(event) => set(key, event.target.checked ? "" : "#ffffff")} />
          원래 색
        </label>
      </div>
    </div>
  );
  const imageField = (id: string, label: string, key: "logo" | "bgImage") => (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="file" accept="image/png,image/jpeg" disabled={disabled || busy} onChange={(event) => { void chooseFile(key, event.target.files?.[0]); event.target.value = ""; }} />
      {draft[key] ? <p className={styles.hint}>{draft[key]?.name || "올린 이미지"} <ProductButton type="button" variant="ghost" disabled={disabled || busy} onClick={() => set(key, null)}>이미지 빼기</ProductButton></p> : <p className={styles.hint}>JPG·PNG, 500KB 미만</p>}
    </div>
  );

  return (
    <div className={styles.editor}>
      <div className={styles.field}>
        <label htmlFor="live-style-scope">꾸밀 범위</label>
        <ProductSelect id="live-style-scope" value={scope} disabled={busy} onChange={(event) => chooseScope(event.target.value)}>
          <option value="default">모든 라이브 화면 (기본)</option>
          {modules.map((item) => <option key={item.id} value={item.id}>이 프로그램만 다르게 · {item.title} ({TYPE_LABEL[item.type] ?? item.type}){saved.programs[item.id] ? " · 설정됨" : ""}</option>)}
        </ProductSelect>
        <p className={styles.hint}>{scope === "default" ? "비워 둔 칸은 장면마다 원래 모양으로 나옵니다." : "여기서 비워 둔 칸은 모든 라이브 화면의 기본을 따릅니다."}</p>
      </div>

      <div className={styles.preview}>
        {!module ? (
          <ProductSelect id="live-style-scene" aria-label="미리볼 장면" value={sceneChoice} onChange={(event) => setSceneChoice(event.target.value)}>
            <option value="draw">럭키드로우 장면</option><option value="poll">투표 장면</option><option value="quiz">퀴즈 장면</option><option value="idle">안내 장면</option>
          </ProductSelect>
        ) : null}
        <LiveStylePreview eventId={eventId} eventName={eventName} eventSlug={eventSlug} scene={scene} module={module} stored={saved} scope={scope} draft={draft} maxDisplayWidth={520} caption="행사장 화면 미리보기 (저장 전 모습)" />
      </div>

      <div className={styles.field}>
        <label htmlFor="live-style-title">제목 (최대 40자)</label>
        <input id="live-style-title" type="text" maxLength={40} value={draft.title} disabled={disabled || busy} onChange={(event) => set("title", event.target.value)} placeholder="비우면 장면의 기본 제목" />
      </div>
      <div className={styles.field}>
        <label htmlFor="live-style-guide">안내 문구 (최대 80자)</label>
        <input id="live-style-guide" type="text" maxLength={80} value={draft.guide} disabled={disabled || busy} onChange={(event) => set("guide", event.target.value)} placeholder="제목 아래에 한 줄로 보입니다" />
      </div>
      {imageField("live-style-logo", "로고 (왼쪽 위)", "logo")}
      <div className={styles.grid}>
        {colorField("live-style-text", "글자색", "textColor")}
        {colorField("live-style-bg", "배경색", "bgColor")}
        {colorField("live-style-accent", "칸·강조색", "accentColor")}
      </div>
      {lowContrast ? <p className={styles.warn} role="status">글자색과 배경색이 비슷해 멀리서 읽기 어렵습니다. 그래도 저장할 수 있습니다.</p> : null}
      {imageField("live-style-bgimage", "배경 이미지", "bgImage")}
      <ConsoleChoiceGroup id="live-style-shape" label="칸 모양" value={draft.cellShape} disabled={disabled || busy}
        onChange={(value) => set("cellShape", value as LiveStyleDraft["cellShape"])}
        options={[{ value: "", label: "원래대로" }, { value: "round", label: "둥글게" }, { value: "square", label: "각지게" }]} />
      {legacyNote ? <p className={styles.hint}>{legacyNote}</p> : null}
      {message ? <p role={message.tone === "error" ? "alert" : "status"} className={message.tone === "error" ? styles.error : styles.hint}>{message.text}</p> : null}
      <ConsoleFormActions>
        <ProductButton type="button" variant="primary" disabled={disabled || busy || !dirty} onClick={save}>{busy ? "처리 중입니다" : "저장"}</ProductButton>
        <ProductButton type="button" variant="ghost" disabled={disabled || busy || sameDraft(current, EMPTY)} onClick={reset}>원래대로</ProductButton>
        <ProductButton type="button" variant="ghost" disabled={busy} onClick={onClose}>닫기</ProductButton>
      </ConsoleFormActions>
    </div>
  );
}
