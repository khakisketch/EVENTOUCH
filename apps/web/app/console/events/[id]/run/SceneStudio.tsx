"use client";

// 전광판 장면 만들기 (owner 2026-12-22: PPT처럼). 장면은 16:9 슬라이드 한 장이고, 글상자·사진·도형과
// 자동으로 채워지는 요소(QR·현재 시간·장소 이름·로고)를 자유롭게 놓는다. 편집기는 SceneSlideEditor(보고서 편집기와 같은 부품).
// 환영/공지/일정·휴식/이미지 전체는 「시작 틀」: 고르면 그 모양의 요소가 깔린 장면이 생긴다.
// 저장·지우기·화면에 띄우기는 scene.save · scene.delete · display.set 한 번씩이고, 서버의 권한·장면별 revision·영수증이 그대로 적용된다.

import { useEffect, useMemo, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import type { ReportElement, SlideImageRef } from "../../../../../lib/report-slides.cjs";
import { START_FRAMES, START_FRAME_HINTS, START_FRAME_LABELS, blankScene, startFrame, type StartFrameId } from "../../../../../lib/scene-elements.cjs";
import { SCENE_DEFAULT_BACKGROUND, SCENE_TEMPLATE_LABEL, SCENES_MAX, type SceneRecord } from "../../../../../lib/screen-scenes";
import SceneStage, { sceneImageUrls } from "../../../../screen/[slug]/scene-stage";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import StatusPill from "../../../console-ui/StatusPill";
import SceneSlideEditor, { emptySlide, type SceneDraft } from "./SceneSlideEditor";
import type { RunOutcome } from "./use-run-command";
import styles from "./scene-studio.module.css";

const CONFLICT = "다른 곳에서 먼저 바뀌었습니다. 최신 내용으로 다시 불러왔으니 확인한 뒤 다시 저장하세요.";
const FIXED_CLOCK = "14:30";

function draftOfFrame(template: string): SceneDraft {
  const frame = template === "blank" ? blankScene() : startFrame(template);
  return { id: null, revision: 0, template: frame.template, name: "", slide: emptySlide(frame.background, frame.elements) };
}

function draftOfScene(scene: SceneRecord): SceneDraft {
  return { id: scene.id, revision: scene.revision, template: scene.template, name: scene.title, slide: emptySlide(scene.background, structuredClone(scene.elements)) };
}

// 저장하는 값만 남긴다: 서버가 모르는 항목은 거절하므로 요소마다 허용된 항목만 보낸다.
function payloadElements(elements: ReportElement[]): Array<Record<string, unknown>> {
  return elements.map((element) => {
    const out: Record<string, unknown> = { id: element.id, kind: element.kind, x: element.x, y: element.y, w: element.w, h: element.h, z: element.z };
    if (element.style && Object.keys(element.style).length) out.style = element.style;
    if (element.kind === "text") out.text = element.text ?? "";
    else if (element.kind === "image") {
      out.fit = element.fit ?? "cover";
      out.imageRef = element.imageRef ? { fileId: element.imageRef.fileId } : null;
      if (element.label) out.label = element.label;
      if (element.alt) out.alt = element.alt;
    } else if (element.kind === "shape") out.shape = element.shape ?? "rect";
    else out.live = element.live;
    return out;
  });
}

function snapshot(draft: SceneDraft): string {
  return JSON.stringify([draft.name.trim(), draft.slide.background, payloadElements(draft.slide.elements ?? [])]);
}

export default function SceneStudio({ eventId, eventSlug, scenes, onAirId, logoFileId, venueName, canEdit, canShow, send, onChanged, onNotice }: {
  eventId: string;
  eventSlug: string;
  scenes: SceneRecord[];
  /** 지금 대형 화면에 올라 있는 장면. */
  onAirId: string;
  logoFileId: string;
  venueName: string;
  canEdit: boolean;
  canShow: boolean;
  send: (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>;
  onChanged: () => void;
  onNotice: (text: string) => void;
}) {
  const [draft, setDraft] = useState<SceneDraft | null>(null);
  const [base, setBase] = useState("");
  const [editorKey, setEditorKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<SceneRecord | null>(null);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const [origin, setOrigin] = useState("");
  const pressing = useRef(false);
  useEffect(() => { setOrigin(window.location.origin); }, []);

  const fileBase = `/api/events/${encodeURIComponent(eventId)}/files`;
  const context = useMemo(() => ({
    logoUrl: logoFileId ? `${fileBase}/${encodeURIComponent(logoFileId)}` : "",
    venueName,
    pageUrl: origin ? `${origin}/event/${encodeURIComponent(eventSlug)}` : "",
  }), [fileBase, logoFileId, venueName, origin, eventSlug]);
  const dirty = draft !== null && snapshot(draft) !== base;
  const full = scenes.length >= SCENES_MAX && draft?.id === null;
  const usedPhotos = useMemo(() => {
    const seen = new Map<string, SlideImageRef>();
    for (const scene of scenes) for (const element of scene.elements) if (element.kind === "image" && element.imageRef && !seen.has(element.imageRef.fileId)) seen.set(element.imageRef.fileId, element.imageRef);
    return [...seen.values()];
  }, [scenes]);

  function open(next: SceneDraft, fresh = false) {
    setDraft(next);
    setBase(fresh ? "" : snapshot(next));
    setEditorKey((key) => key + 1);
    setError(null);
  }
  // 저장하지 않은 변경이 있으면 먼저 묻는다.
  function guarded(action: () => void) {
    if (dirty) setLeaving(() => action); else action();
  }

  function failure(outcome: Extract<RunOutcome, { ok: false }>) {
    setError(outcome.status === 409 && outcome.code === "SCENE_CHANGED" ? CONFLICT : outcome.message);
    if (outcome.status === 409) onChanged();
  }

  const elements = draft?.slide.elements ?? [];
  const saveHint = !draft ? null
    : full ? `장면은 ${SCENES_MAX}개까지 만들 수 있습니다. 쓰지 않는 장면을 삭제해 주세요.`
    : elements.length === 0 ? "요소를 하나 이상 넣으면 저장할 수 있습니다."
    : elements.some((element) => element.kind === "image" && !element.imageRef) ? "비어 있는 사진 칸에 사진을 넣거나 그 칸을 지워 주세요."
    : null;

  async function save() {
    if (!draft || busy || pressing.current || !canEdit || saveHint) return;
    pressing.current = true; setBusy(true); setError(null);
    try {
      const outcome = await send("scene.save", {
        ...(draft.id ? { id: draft.id, expectedRevision: draft.revision } : {}),
        template: draft.template, title: draft.name.trim(), background: draft.slide.background ?? SCENE_DEFAULT_BACKGROUND,
        elements: payloadElements(elements),
      });
      if (!outcome.ok) { failure(outcome); return; }
      onNotice(draft.id ? "장면을 고쳐 저장했습니다." : "장면을 저장했습니다. 오늘 순서 맨 아래에 붙었습니다.");
      const saved = (outcome.data as { scene?: unknown }).scene;
      const record = saved && typeof saved === "object" ? (saved as { id?: unknown; revision?: unknown; title?: unknown }) : null;
      if (record && typeof record.id === "string" && Number.isSafeInteger(record.revision)) {
        const next = { ...draft, id: record.id, revision: record.revision as number, name: typeof record.title === "string" && !draft.name.trim() ? "" : draft.name };
        setDraft(next);
        setBase(snapshot(next));
      }
      onChanged();
    } finally { pressing.current = false; setBusy(false); }
  }

  async function show(id: string, name: string) {
    if (busy || pressing.current || !canShow) return;
    pressing.current = true; setBusy(true); setError(null);
    try {
      const outcome = await send("display.set", { type: "scene", sceneId: id });
      if (!outcome.ok) { failure(outcome); return; }
      onNotice(`‘${name}’ 장면을 대형 화면에 띄웠습니다.`);
      onChanged();
    } finally { pressing.current = false; setBusy(false); }
  }

  async function remove(scene: SceneRecord) {
    if (busy || pressing.current || !canEdit) return;
    pressing.current = true; setBusy(true); setError(null);
    try {
      const outcome = await send("scene.delete", { id: scene.id, expectedRevision: scene.revision });
      setDeleting(null);
      if (!outcome.ok) { failure(outcome); return; }
      if (draft?.id === scene.id) { setDraft(null); setBase(""); }
      onNotice("장면을 삭제했습니다.");
      onChanged();
    } finally { pressing.current = false; setBusy(false); }
  }

  function copy(scene: SceneRecord) {
    guarded(() => open({ ...draftOfScene(scene), id: null, revision: 0, name: `${scene.title || SCENE_TEMPLATE_LABEL[scene.template]} 복사` }, true));
  }

  return (
    <section className={styles.studio} aria-label="전광판 장면 만들기" data-scene-studio>
      <p className={styles.lead}>환영 인사, 안내 공지, 쉬는 시간처럼 직접 만든 화면을 대형 화면에 띄웁니다. 시작 틀을 고른 뒤 글상자·사진·도형을 자유롭게 놓고 고칩니다.</p>
      {canEdit ? (
        draft ? (
          <SceneSlideEditor
            key={editorKey} eventId={eventId} draft={draft} onDraft={setDraft} context={context} usedPhotos={usedPhotos}
            dirty={dirty} busy={busy} canShow={canShow} saveHint={saveHint} error={error}
            onSave={() => void save()} onShow={() => draft.id && void show(draft.id, draft.name.trim() || SCENE_TEMPLATE_LABEL[draft.template as keyof typeof SCENE_TEMPLATE_LABEL] || "장면")}
            onClose={() => guarded(() => { setDraft(null); setBase(""); setError(null); })} onNotice={onNotice}
          />
        ) : (
          <div className={styles.chooser}>
            <h3 className={styles.chooserTitle}>새 장면: 시작 틀을 고르세요</h3>
            <ul className={styles.frames}>
              {[...START_FRAMES, "blank" as const].map((frame) => {
                const preview = frame === "blank" ? blankScene() : startFrame(frame);
                const label = frame === "blank" ? "빈 장면" : START_FRAME_LABELS[frame as StartFrameId];
                const hint = frame === "blank" ? "아무것도 없는 화면에서 직접 놓습니다." : START_FRAME_HINTS[frame as StartFrameId];
                return (
                  <li key={frame}>
                    <button type="button" className={styles.frame} aria-label={`${label} 틀로 시작`} disabled={busy || scenes.length >= SCENES_MAX} onClick={() => open(draftOfFrame(frame), true)}>
                      <span className={styles.frameThumb} aria-hidden="true">
                        <SceneStage elements={preview.elements} background={preview.background} imageUrls={{}} context={{ ...context, clockText: FIXED_CLOCK, editing: true }} />
                      </span>
                      <span className={styles.frameName}>{label}</span>
                      <span className={styles.frameHint}>{hint}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {scenes.length >= SCENES_MAX ? <p className={styles.hint} role="status">장면은 {SCENES_MAX}개까지 만들 수 있습니다. 쓰지 않는 장면을 삭제해 주세요.</p> : null}
            {error ? <p className={styles.error} role="alert">{error}</p> : null}
          </div>
        )
      ) : null}
      {scenes.length === 0 ? (
        <ConsoleEmptyState kind="empty" title="아직 만든 장면이 없습니다" description={canEdit ? "위에서 시작 틀을 고르고 글과 사진을 놓은 뒤 저장하면 여기에 쌓입니다." : "이 계정에는 장면을 만들 권한이 없습니다."} />
      ) : (
        <ul className={styles.list} aria-label="저장한 장면">
          {scenes.map((scene) => {
            const air = onAirId === scene.id;
            const name = scene.title || SCENE_TEMPLATE_LABEL[scene.template];
            const open_ = draft?.id === scene.id;
            return (
              <li key={scene.id} className={styles.item} data-air={air ? "true" : undefined} data-open={open_ ? "true" : undefined} data-scene-item={scene.id}>
                <span className={styles.itemThumb} aria-hidden="true">
                  <SceneStage elements={scene.elements} background={scene.background} imageUrls={sceneImageUrls(scene.elements, fileBase)} context={{ ...context, clockText: FIXED_CLOCK }} />
                </span>
                <span className={styles.itemText}>
                  <span className={styles.itemTitle}>{name}</span>
                  <span className={styles.itemMeta}>{scene.template === "blank" || scene.free ? "직접 만든 장면" : SCENE_TEMPLATE_LABEL[scene.template]} · 요소 {scene.elements.length}개</span>
                </span>
                <span className={styles.itemActions}>
                  {air ? <StatusPill tone="ok" size="sm">지금 화면</StatusPill> : null}
                  {canShow ? <ProductButton type="button" variant="ghost" aria-label={`${name} 화면에 띄우기`} disabled={busy || air} onClick={() => void show(scene.id, name)}>화면에 띄우기</ProductButton> : null}
                  {canEdit ? <ProductButton type="button" variant="ghost" aria-label={`${name} 고치기`} disabled={busy || open_} onClick={() => guarded(() => open(draftOfScene(scene)))}>고치기</ProductButton> : null}
                  {canEdit ? <ProductButton type="button" variant="ghost" aria-label={`${name} 복제`} disabled={busy || scenes.length >= SCENES_MAX} onClick={() => copy(scene)}>복제</ProductButton> : null}
                  {canEdit ? <ProductButton type="button" variant="ghost" aria-label={`${name} 삭제`} disabled={busy} onClick={() => setDeleting(scene)}>삭제</ProductButton> : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {deleting ? (
        <ConsoleConfirm summary={`‘${deleting.title || SCENE_TEMPLATE_LABEL[deleting.template]}’ 장면을 삭제할까요? 대형 화면에 나가고 있으면 기본 안내로 돌아가고, 오늘 순서에서도 빠집니다.`}
          confirmLabel="삭제" tone="danger" presentation="dialog" dialogTitle="장면 삭제" busy={busy}
          onConfirm={() => void remove(deleting)} onCancel={() => setDeleting(null)} />
      ) : null}
      {leaving ? (
        <ConsoleConfirm summary="저장하지 않은 변경이 있습니다. 버리고 계속할까요?" confirmLabel="버리고 계속" tone="danger" presentation="dialog" dialogTitle="저장하지 않은 변경"
          onConfirm={() => { const next = leaving; setLeaving(null); next(); }} onCancel={() => setLeaving(null)} />
      ) : null}
    </section>
  );
}
