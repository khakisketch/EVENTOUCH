"use client";

// 전광판 장면 편집 화면 (owner 2026-12-22): 「장면 편집」을 누르면 콘솔 메뉴 없이 창 전체를 덮는다 — 사진 보고서의 전체 화면 편집과 같은 꼴.
// 위 바(제목·저장 상태·화면으로 열기·대형 화면에 띄우기·저장·닫기), 왼쪽 장면 썸네일 목록(PPT 슬라이드 패널: 고르기·새 장면·복제·삭제·순서),
// 가운데 편집기(SceneSlideEditor). 저장·삭제·순서·띄우기는 scene.save · scene.delete · scene.reorder · display.set 이고,
// 서버의 권한·장면별 revision·영수증이 그대로 적용된다. 「화면으로 열기」는 장면을 목록 순서대로 ←/→ 로 넘긴다.

import { useEffect, useMemo, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import type { SlideImageRef } from "../../../../../lib/report-slides.cjs";
import { START_FRAMES, START_FRAME_HINTS, START_FRAME_LABELS, blankScene, startFrame, type StartFrameId } from "../../../../../lib/scene-elements.cjs";
import { SCREEN_FILES } from "../../../../../lib/screen-files";
import { SCENE_DEFAULT_BACKGROUND, SCENE_TEMPLATE_LABEL, SCENES_MAX, parseScene, type SceneRecord } from "../../../../../lib/screen-scenes";
import SceneStage, { sceneImageUrls, type SceneLiveContext } from "../../../../screen/[slug]/scene-stage";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import { useActionConfirm } from "../../../console-ui/useActionConfirm";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import StatusPill from "../../../console-ui/StatusPill";
import ScenePictures from "./ScenePictures";
import SceneSlideEditor, { type SceneDraft } from "./SceneSlideEditor";
import { draftOfFrame, draftOfScene, draftSnapshot, payloadElements } from "./scene-draft";
import type { RunOutcome } from "../live-board/use-run-command";
import styles from "./scene-deck.module.css";

const CONFLICT = "다른 곳에서 먼저 바뀌었습니다. 최신 내용으로 다시 불러왔으니 확인한 뒤 다시 시도하세요.";

export default function SceneDeck({ eventId, scenes, startId, context, onAirId, canShow, send, onChanged, onNotice, onShow, onClose }: {
  eventId: string;
  scenes: SceneRecord[];
  /** 처음 열 장면. 없으면 새 장면을 만든다(시작 틀 창). */
  startId: string | null;
  context: Omit<SceneLiveContext, "editing" | "clockText">;
  onAirId: string;
  canShow: boolean;
  send: (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>;
  onChanged: () => void;
  onNotice: (text: string) => void;
  /** 저장한 장면을 보고 있으면 「저장」 자리가 「화면에 띄우기」가 된다: 만들고 띄우는 일이 한 줄로 이어진다. */
  onShow?: (sceneId: string, title: string) => void;
  onClose: () => void;
}) {
  const first = startId ? scenes.find((scene) => scene.id === startId) : null;
  const [draft, setDraft] = useState<SceneDraft | null>(first ? draftOfScene(first) : null);
  const [base, setBase] = useState(first ? draftSnapshot(draftOfScene(first)) : "");
  const [editorKey, setEditorKey] = useState(0);
  const [choosing, setChoosing] = useState(!first);
  // 가지고 있는 파일로 만들기: 고른 파일들. 창이 떠 있는 동안에는 편집기가 끌어다 놓은 파일을 받지 않는다.
  const [files, setFiles] = useState<File[] | null>(null);
  const [over, setOver] = useState(false);
  const filePicker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<SceneRecord | null>(null);
  const [guard, setGuard] = useState<(() => void) | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const pressing = useRef(false);
  const fileBase = `/api/events/${encodeURIComponent(eventId)}/files`;

  const dirty = draft !== null && draftSnapshot(draft) !== base;
  const elements = draft?.slide.elements ?? [];
  const index = draft?.id ? scenes.findIndex((scene) => scene.id === draft.id) : -1;
  const full = scenes.length >= SCENES_MAX && draft?.id === null;
  const saveHint = !draft ? null
    : full ? `장면은 ${SCENES_MAX}개까지 만들 수 있습니다. 쓰지 않는 장면을 삭제해 주세요.`
    : elements.length === 0 ? "요소를 하나 이상 넣으면 저장할 수 있습니다."
    : null;
  const usedPhotos = useMemo(() => {
    const seen = new Map<string, SlideImageRef>();
    for (const scene of scenes) for (const element of scene.elements) if (element.kind === "image" && element.imageRef && !seen.has(element.imageRef.fileId)) seen.set(element.imageRef.fileId, element.imageRef);
    return [...seen.values()];
  }, [scenes]);

  function open(next: SceneDraft, fresh = false) {
    setDraft(next);
    setBase(fresh ? "" : draftSnapshot(next));
    setEditorKey((key) => key + 1);
    setError(null);
  }
  function guarded(action: () => void) {
    if (dirty) setGuard(() => action); else action();
  }
  function failure(outcome: Extract<RunOutcome, { ok: false }>) {
    setError(outcome.status === 409 && outcome.code === "SCENE_CHANGED" ? CONFLICT : outcome.message);
    if (outcome.status === 409) onChanged();
  }
  async function run<T>(task: () => Promise<T>): Promise<T | undefined> {
    if (busy || pressing.current) return undefined;
    pressing.current = true; setBusy(true); setError(null);
    try { return await task(); } finally { pressing.current = false; setBusy(false); }
  }

  const nameOf = (scene: SceneRecord) => scene.title || SCENE_TEMPLATE_LABEL[scene.template];

  async function save() {
    if (!draft || saveHint) return;
    await run(async () => {
      const outcome = await send("scene.save", {
        ...(draft.id ? { id: draft.id, expectedRevision: draft.revision } : {}),
        template: draft.template, title: draft.name.trim(), background: draft.slide.background ?? SCENE_DEFAULT_BACKGROUND,
        elements: payloadElements(elements),
      });
      if (!outcome.ok) { failure(outcome); return; }
      onNotice(draft.id ? "장면을 고쳐 저장했습니다." : "장면을 저장했습니다. 장면 목록 맨 뒤에 붙었습니다.");
      const saved = (outcome.data as { scene?: unknown }).scene;
      const record = saved && typeof saved === "object" ? (saved as { id?: unknown; revision?: unknown }) : null;
      if (record && typeof record.id === "string" && Number.isSafeInteger(record.revision)) {
        const next = { ...draft, id: record.id, revision: record.revision as number };
        setDraft(next);
        setBase(draftSnapshot(next));
      }
      onChanged();
    });
  }

  const confirmAction = useActionConfirm();
  async function show(scene: SceneRecord) {
    await run(async () => {
      const outcome = await send("display.set", { type: "scene", sceneId: scene.id });
      if (!outcome.ok) { failure(outcome); return; }
      onNotice(`‘${nameOf(scene)}’ 장면을 대형 화면에 띄웠습니다.`);
      onChanged();
    });
  }

  async function remove(scene: SceneRecord) {
    await run(async () => {
      const outcome = await send("scene.delete", { id: scene.id, expectedRevision: scene.revision });
      setDeleting(null);
      if (!outcome.ok) { failure(outcome); return; }
      onNotice("장면을 삭제했습니다.");
      const rest = scenes.filter((item) => item.id !== scene.id);
      const neighbour = rest[Math.min(Math.max(scenes.findIndex((item) => item.id === scene.id), 0), rest.length - 1)];
      if (draft?.id === scene.id) { if (neighbour) open(draftOfScene(neighbour)); else { setDraft(null); setBase(""); setChoosing(true); } }
      onChanged();
    });
  }

  /** 올린 그림을 행사 로고로(화면 꾸미기의 TV 로고와 같은 자리). */
  async function saveLogo(fileId: string): Promise<string> {
    const outcome = await send("live.style.save", { scope: "default", style: { logo: { fileId } } });
    if (!outcome.ok) return outcome.message;
    onChanged();
    return "";
  }

  async function move(id: string, to: number) {
    const from = scenes.findIndex((scene) => scene.id === id);
    if (from < 0 || to < 0 || to >= scenes.length || to === from) return;
    const order = scenes.map((scene) => scene.id);
    order.splice(to, 0, order.splice(from, 1)[0]);
    await run(async () => {
      const outcome = await send("scene.reorder", { order });
      if (!outcome.ok) { failure(outcome); return; }
      setAnnounce(`${to + 1}번째로 옮겼습니다.`);
      onChanged();
    });
  }

  function copy(scene: SceneRecord) {
    guarded(() => open({ ...draftOfScene(scene), id: null, revision: 0, name: `${nameOf(scene)} 복사` }, true));
  }

  // ---- 화면으로 열기: 저장한 장면을 목록 순서대로 ←/→ 로 넘긴다 ----------------------------------------

  async function present(target: SceneRecord) {
    await run(async () => {
      const outcome = await send("display.set", { type: "scene", sceneId: target.id });
      if (!outcome.ok) { failure(outcome); return; }
      setPresenting(true);
      open(draftOfScene(target));
      onChanged();
    });
  }
  const presentRef = useRef({ present, index, scenes, presenting, dirty });
  presentRef.current = { present, index, scenes, presenting, dirty };
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const state = presentRef.current;
      if (!state.presenting || (event.key !== "ArrowRight" && event.key !== "ArrowLeft")) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      event.preventDefault();
      event.stopPropagation();
      const next = state.scenes[state.index + (event.key === "ArrowRight" ? 1 : -1)];
      if (next) void state.present(next);
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  function takeFiles(list: FileList | null | undefined) {
    const picked = Array.from(list ?? []);
    if (picked.length) setFiles(picked);
  }
  function filesMade(saved: unknown[]) {
    setFiles(null);
    setChoosing(false);
    setPresenting(false);
    const made = saved.map(parseScene).filter((scene): scene is SceneRecord => scene !== null);
    if (made.length) open(draftOfScene(made[0]));
    onNotice(`화면 ${saved.length}개를 만들었습니다. 장면 목록 맨 뒤에 붙었습니다.`);
    setAnnounce(`화면 ${saved.length}개를 만들었습니다.`);
    onChanged();
  }

  // 저장하지 않은 변경은 닫기 전에 묻는다.
  function close() { guarded(() => { setPresenting(false); onClose(); }); }

  const current = index >= 0 ? scenes[index] : null;
  const unsaved = draft !== null && draft.id === null;
  const chip = !draft ? null : dirty || unsaved ? <StatusPill tone="wait" size="sm">저장하지 않은 변경</StatusPill> : <StatusPill tone="ok" size="sm">저장됨</StatusPill>;

  return (
    <div className={styles.deck} role="dialog" aria-modal="true" aria-labelledby="scene-deck-title" data-scene-deck>
      <header className={styles.bar}>
        <h2 id="scene-deck-title" className={styles.title}>직접 꾸민 화면{draft ? <span className={styles.name}> · {draft.name.trim() || (current ? nameOf(current) : "새 장면")}</span> : null}</h2>
        {chip}
        <span className={styles.spacer} />
        {canShow ? (
          <>
            <ProductButton type="button" variant="ghost" disabled={busy || dirty || !current} title={dirty ? "저장한 뒤에 열 수 있습니다" : "저장한 장면을 목록 순서대로 ←/→ 로 넘깁니다"}
              onClick={() => current && void present(current)}>화면으로 열기</ProductButton>
            {onShow ? null : <ProductButton type="button" variant="ghost" disabled={busy || dirty || !current || onAirId === current.id} title={dirty ? "저장한 뒤에 띄울 수 있습니다" : undefined}
              onClick={() => current && confirmAction.ask({ summary: `‘${nameOf(current)}’ 장면을 대형 화면에 띄울까요? 지금 나가던 화면이 바뀝니다.`, confirmLabel: "대형 화면에 띄우기", run: () => { void show(current); } })}>{current && onAirId === current.id ? "지금 화면에 나가는 중" : "대형 화면에 띄우기"}</ProductButton>}
          </>
        ) : null}
        {onShow && current && !dirty
          ? <ProductButton type="button" variant="primary" disabled={busy} onClick={() => onShow(current.id, nameOf(current))}>화면에 띄우기</ProductButton>
          : <ProductButton type="button" variant="primary" busy={busy} disabled={busy || !draft || Boolean(saveHint) || !dirty} onClick={() => void save()}>저장</ProductButton>}
        <ProductButton type="button" variant="ghost" disabled={busy} onClick={close}>{dirty ? "저장하지 않고 닫기" : "닫기"}</ProductButton>
      </header>
      {presenting && current ? (
        <p className={styles.presenting} role="status">
          <StatusPill tone="info" size="sm">발표 중</StatusPill>
          {index + 1} / {scenes.length}번째 · 키보드 ←/→ 로 장면을 넘기면 대형 화면이 따라 바뀝니다.
          <ProductButton type="button" variant="ghost" size="sm" disabled={busy || index <= 0} onClick={() => void present(scenes[index - 1])}>이전 장면</ProductButton>
          <ProductButton type="button" variant="ghost" size="sm" disabled={busy || index >= scenes.length - 1} onClick={() => void present(scenes[index + 1])}>다음 장면</ProductButton>
          <ProductButton type="button" variant="ghost" size="sm" onClick={() => setPresenting(false)}>발표 끝내기</ProductButton>
        </p>
      ) : null}
      <p className={styles.srOnly} role="status" aria-live="polite">{announce}</p>
      <div className={styles.body}>
        <nav className={styles.rail} aria-label="장면 목록">
          <p className={styles.railHead}>장면 {scenes.length}개</p>
          <ol className={styles.thumbs}>
            {scenes.map((scene, i) => {
              const active = draft?.id === scene.id;
              return (
                <li key={scene.id} className={styles.thumbItem} data-dragging={dragId === scene.id ? "true" : undefined} draggable={!busy}
                  onDragStart={() => setDragId(scene.id)} onDragEnd={() => setDragId(null)}
                  onDragOver={(event) => { if (dragId) event.preventDefault(); }}
                  onDrop={(event) => { event.preventDefault(); if (dragId) void move(dragId, i); setDragId(null); }}>
                  <button type="button" className={styles.thumb} data-active={active ? "true" : undefined} aria-current={active ? "true" : undefined}
                    aria-label={`${i + 1}번째 장면 ${nameOf(scene)} 편집`} disabled={busy} onClick={() => !active && guarded(() => { setPresenting(false); open(draftOfScene(scene)); })}>
                    <span className={styles.thumbNo} aria-hidden="true">{i + 1}</span>
                    <span className={styles.thumbFrame} aria-hidden="true">
                      <SceneStage elements={scene.elements} background={scene.background} imageUrls={sceneImageUrls(scene.elements, fileBase)} context={context} />
                    </span>
                    <span className={styles.thumbLabel}>{nameOf(scene)}{onAirId === scene.id ? " · 지금 화면" : ""}</span>
                  </button>
                  <span className={styles.order}>
                    <ProductButton type="button" variant="ghost" className={styles.orderButton} aria-label={`${nameOf(scene)} 위로 옮기기`} disabled={busy || i === 0} onClick={() => void move(scene.id, i - 1)}>▲</ProductButton>
                    <ProductButton type="button" variant="ghost" className={styles.orderButton} aria-label={`${nameOf(scene)} 아래로 옮기기`} disabled={busy || i === scenes.length - 1} onClick={() => void move(scene.id, i + 1)}>▼</ProductButton>
                  </span>
                </li>
              );
            })}
            {unsaved ? (
              <li className={styles.thumbItem}>
                <span className={styles.thumb} data-active="true" aria-current="true">
                  <span className={styles.thumbNo} aria-hidden="true">{scenes.length + 1}</span>
                  <span className={styles.thumbFrame} aria-hidden="true">
                    <SceneStage elements={elements} background={draft?.slide.background ?? SCENE_DEFAULT_BACKGROUND} imageUrls={sceneImageUrls(elements, fileBase)} context={context} />
                  </span>
                  <span className={styles.thumbLabel}>새 장면 (저장 전)</span>
                </span>
              </li>
            ) : null}
          </ol>
          <div className={styles.railActions} role="group" aria-label="장면 관리">
            <ProductButton type="button" variant="ghost" className={styles.addScene} disabled={busy || scenes.length >= SCENES_MAX} onClick={() => guarded(() => setChoosing(true))}>＋ 새 장면</ProductButton>
            <div className={styles.railTools}>
              <ProductButton type="button" variant="ghost" disabled={busy || !current || scenes.length >= SCENES_MAX} onClick={() => current && copy(current)}>복제</ProductButton>
              <ProductButton type="button" variant="destructive" disabled={busy || !current} onClick={() => current && setDeleting(current)}>삭제</ProductButton>
            </div>
            <p className={styles.help}>끌어서 순서를 바꾸거나 ▲▼ 를 누르세요.{canShow ? " 「화면으로 열기」에서 ←/→ 로 넘기는 순서입니다." : ""}</p>
          </div>
        </nav>
        <main className={styles.main}>
          {draft ? (
            <SceneSlideEditor key={editorKey} eventId={eventId} draft={draft} onDraft={setDraft} context={context} usedPhotos={usedPhotos} onLogo={saveLogo} onClose={close} blocked={choosing || files !== null} />
          ) : (
            <p className={styles.help}>왼쪽에서 장면을 고르거나 ＋ 새 장면으로 시작 틀을 고르세요.</p>
          )}
          {saveHint && draft ? <p className={styles.help} role="status">{saveHint}</p> : null}
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
        </main>
      </div>

      {choosing ? (
        <ConsoleDialog title="새 화면 만들기" titleId="scene-frame-title" wide onClose={() => setChoosing(false)}
          description="가지고 있는 파일을 올리거나 아래 틀에서 고르세요. 만든 뒤 마음대로 고칩니다.">
          <div className={styles.fromFiles} data-over={over || undefined}
            onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(event) => { event.preventDefault(); setOver(false); if (scenes.length < SCENES_MAX) takeFiles(event.dataTransfer.files); }}>
            <p><b>PPT나 그림으로 만들기</b><span className={styles.help}>PPT·PDF는 한 쪽이, 그림은 한 장이 한 화면이 됩니다. 캔바·미리캔버스에서 내려받은 파일도 됩니다.</span></p>
            <ProductButton type="button" variant="secondary" disabled={scenes.length >= SCENES_MAX} onClick={() => filePicker.current?.click()}>파일 고르기</ProductButton>
            <input ref={filePicker} type="file" multiple hidden accept={SCREEN_FILES} aria-label="화면으로 만들 파일 고르기"
              onChange={(event) => { takeFiles(event.target.files); event.target.value = ""; }} />
          </div>
          <ul className={styles.frames} aria-label="시작 틀">
            {[...START_FRAMES, "blank" as const].map((frame) => {
              const preview = frame === "blank" ? blankScene() : startFrame(frame);
              const label = frame === "blank" ? "빈 장면" : START_FRAME_LABELS[frame as StartFrameId];
              const hint = frame === "blank" ? "아무것도 없는 화면에서 직접 놓습니다." : START_FRAME_HINTS[frame as StartFrameId];
              return (
                <li key={frame}>
                  <button type="button" className={styles.frame} aria-label={`${label} 틀로 시작`} disabled={scenes.length >= SCENES_MAX}
                    onClick={() => { setChoosing(false); setPresenting(false); open(draftOfFrame(frame), true); }}>
                    <span className={styles.frameThumb} aria-hidden="true">
                      <SceneStage elements={preview.elements} background={preview.background} imageUrls={{}} context={{ ...context, editing: true }} />
                    </span>
                    <span className={styles.frameName}>{label}</span>
                    <span className={styles.help}>{hint}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </ConsoleDialog>
      ) : null}
      {files ? <ScenePictures eventId={eventId} files={files} room={SCENES_MAX - scenes.length} send={send} onClose={() => setFiles(null)} onMade={filesMade} /> : null}
      {confirmAction.dialog}
      {deleting ? (
        <ConsoleConfirm summary={`‘${nameOf(deleting)}’ 장면을 삭제할까요? 대형 화면에 나가고 있으면 기본 안내로 돌아가고, 오늘 순서에서도 빠집니다.`}
          confirmLabel="삭제" tone="danger" busy={busy}
          onConfirm={() => void remove(deleting)} onCancel={() => setDeleting(null)} />
      ) : null}
      {guard ? (
        <ConsoleConfirm summary="저장하지 않은 변경이 있습니다. 버리고 계속할까요?" confirmLabel="버리고 계속" tone="danger"
          onConfirm={() => { const next = guard; setGuard(null); next(); }} onCancel={() => setGuard(null)} />
      ) : null}
    </div>
  );
}
