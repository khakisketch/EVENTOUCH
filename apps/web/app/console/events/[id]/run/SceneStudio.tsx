"use client";

// 전광판 장면 만들기: 정해진 모양을 고르고 칸을 채운다 (owner 2026-12-21).
// 왼쪽은 모양과 칸, 오른쪽은 대형 화면과 같은 그림을 그리는 16:9 미리보기, 아래는 저장한 장면이다.
// 저장·지우기·화면에 띄우기는 scene.save · scene.delete · display.set 한 번씩이고, 서버의 권한·장면별 revision·영수증이 그대로 적용된다.

import { useEffect, useMemo, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductTextarea from "../../../../ui/ProductTextarea";
import { consoleFetch } from "../../../../../lib/console-api";
import { randomCommandId } from "../../../../../lib/command-id";
import {
  SCENE_BODY_MAX, SCENE_DEFAULT_BACKGROUND, SCENE_PALETTE, SCENE_TEMPLATES, SCENE_TEMPLATE_LABEL, SCENE_TITLE_MAX, SCENE_TOGGLES, SCENES_MAX,
  type SceneImage, type SceneRecord, type SceneShow, type SceneTemplate,
} from "../../../../../lib/screen-scenes";
import SceneStage from "../../../../screen/[slug]/scene-stage";
import ConsoleChoiceGroup from "../../../console-ui/ConsoleChoiceGroup";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import ConsoleFormActions from "../../../console-ui/ConsoleFormActions";
import StatusPill from "../../../console-ui/StatusPill";
import type { RunOutcome } from "./use-run-command";
import styles from "./scene-studio.module.css";

type Draft = {
  id: string | null;
  revision: number;
  template: SceneTemplate;
  title: string;
  body: string;
  background: string;
  image: SceneImage | null;
  show: SceneShow;
};

const IMAGE_MAX = 499999;
const CONFLICT = "다른 곳에서 먼저 바뀌었습니다. 최신 내용으로 다시 불러왔으니 확인한 뒤 다시 저장하세요.";
const BLANK_SHOW: SceneShow = { logo: false, qr: false, clock: false, venue: false };

function blank(template: SceneTemplate = "welcome"): Draft {
  return {
    id: null, revision: 0, template, title: "", body: "", background: SCENE_DEFAULT_BACKGROUND, image: null,
    show: template === "welcome" ? { logo: true, qr: true, clock: false, venue: false } : template === "break" ? { ...BLANK_SHOW, clock: true } : { ...BLANK_SHOW },
  };
}

function draftOf(scene: SceneRecord): Draft {
  return { id: scene.id, revision: scene.revision, template: scene.template, title: scene.title, body: scene.body, background: scene.background, image: scene.image, show: { ...scene.show } };
}

function sameDraft(a: Draft, b: Draft): boolean {
  return a.id === b.id && a.template === b.template && a.title === b.title && a.body === b.body && a.background === b.background
    && (a.image?.fileId ?? "") === (b.image?.fileId ?? "") && SCENE_TOGGLES.every(({ key }) => a.show[key] === b.show[key]);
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
  const [draft, setDraft] = useState<Draft>(() => blank());
  const [base, setBase] = useState<Draft>(() => blank());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<SceneRecord | null>(null);
  const [origin, setOrigin] = useState("");
  const pressing = useRef(false);
  useEffect(() => { setOrigin(window.location.origin); }, []);

  const fileBase = `/api/events/${encodeURIComponent(eventId)}/files`;
  const dirty = !sameDraft(draft, base);
  const editing = draft.id !== null;
  const full = scenes.length >= SCENES_MAX && !editing;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((old) => ({ ...old, [key]: value }));
  const preview = useMemo(() => ({
    imageUrl: draft.image ? `${fileBase}/${encodeURIComponent(draft.image.fileId)}` : "",
    logoUrl: logoFileId ? `${fileBase}/${encodeURIComponent(logoFileId)}` : "",
    pageUrl: origin ? `${origin}/event/${encodeURIComponent(eventSlug)}` : "",
  }), [draft.image, fileBase, logoFileId, origin, eventSlug]);

  function open(next: Draft) { setDraft(next); setBase(next); setError(null); }
  function chooseTemplate(value: string) {
    if (value === draft.template) return;
    // 새 장면이면 모양에 맞는 기본 칸을 켜고, 고치는 중이면 칸 값은 그대로 두고 모양만 바꾼다.
    if (!editing && !dirty) { open(blank(value as SceneTemplate)); return; }
    set("template", value as SceneTemplate);
  }

  function failure(outcome: Extract<RunOutcome, { ok: false }>) {
    setError(outcome.status === 409 && outcome.code === "SCENE_CHANGED" ? CONFLICT : outcome.message);
    if (outcome.status === 409) onChanged();
  }

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!["image/png", "image/jpeg"].includes(file.type)) { setError("JPG 또는 PNG 이미지만 올릴 수 있습니다."); return; }
    if (file.size > IMAGE_MAX) { setError("이미지는 500KB보다 작아야 합니다."); return; }
    setBusy(true);
    try {
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/files?name=${encodeURIComponent(file.name)}&commandId=${encodeURIComponent(randomCommandId())}`,
        { method: "POST", headers: { "content-type": file.type }, body: file });
      const data = (await response.json().catch(() => null)) as { file?: { fileId?: unknown; name?: unknown }; error?: unknown } | null;
      const fileId = typeof data?.file?.fileId === "string" ? data.file.fileId : "";
      if (!response.ok || !/^[A-Za-z0-9_-]{1,160}$/.test(fileId)) { setError(typeof data?.error === "string" ? data.error : "이미지를 올리지 못했습니다. 다시 시도하세요."); return; }
      set("image", { fileId, name: typeof data?.file?.name === "string" ? data.file.name : file.name });
    } catch { setError("이미지를 올리지 못했습니다. 연결을 확인하세요."); } finally { setBusy(false); }
  }

  const missing = draft.template === "image" ? (draft.image ? null : "이미지 전체 장면은 그림을 올려야 저장할 수 있습니다.") : draft.title.trim() ? null : "큰 제목을 입력하면 저장할 수 있습니다.";

  async function save() {
    if (busy || pressing.current || !canEdit || missing) return;
    pressing.current = true; setBusy(true); setError(null);
    try {
      const outcome = await send("scene.save", {
        ...(draft.id ? { id: draft.id, expectedRevision: draft.revision } : {}),
        template: draft.template, title: draft.title.trim(), body: draft.body.trim(), background: draft.background,
        image: draft.image ? { fileId: draft.image.fileId } : null, show: draft.show,
      });
      if (!outcome.ok) { failure(outcome); return; }
      onNotice(editing ? "장면을 고쳐 저장했습니다." : "장면을 저장했습니다. 오늘 순서 맨 아래에 붙었습니다.");
      open(blank(draft.template));
      onChanged();
    } finally { pressing.current = false; setBusy(false); }
  }

  async function show(scene: SceneRecord) {
    if (busy || pressing.current || !canShow) return;
    pressing.current = true; setBusy(true); setError(null);
    try {
      const outcome = await send("display.set", { type: "scene", sceneId: scene.id });
      if (!outcome.ok) { failure(outcome); return; }
      onNotice(`‘${scene.title || SCENE_TEMPLATE_LABEL[scene.template]}’ 장면을 대형 화면에 띄웠습니다.`);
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
      if (draft.id === scene.id) open(blank());
      onNotice("장면을 지웠습니다.");
      onChanged();
    } finally { pressing.current = false; setBusy(false); }
  }

  return (
    <section className={styles.studio} aria-label="전광판 장면 만들기" data-scene-studio>
      <p className={styles.lead}>환영 인사, 안내 공지, 쉬는 시간처럼 직접 만든 화면을 대형 화면에 띄웁니다. 모양을 고르고 칸만 채우면 됩니다.</p>
      {canEdit ? (
        <div className={styles.editor}>
          <div className={styles.form}>
            <ConsoleChoiceGroup id="scene-template" label="모양" value={draft.template} disabled={busy} onChange={chooseTemplate}
              options={SCENE_TEMPLATES.map((item) => ({ value: item.value, label: item.label, description: item.hint }))} />
            <div className={styles.field}>
              <label htmlFor="scene-title">큰 제목{draft.template === "image" ? " (글을 덧붙일 때만)" : ""}</label>
              <input id="scene-title" type="text" maxLength={SCENE_TITLE_MAX} value={draft.title} disabled={busy} onChange={(event) => set("title", event.target.value)} placeholder="예: 환영합니다" autoComplete="off" />
              <span className={styles.count}>{Array.from(draft.title).length} / {SCENE_TITLE_MAX}자</span>
            </div>
            <div className={styles.field}>
              <label htmlFor="scene-body">설명 문구 (여러 줄 가능)</label>
              <ProductTextarea id="scene-body" maxLength={SCENE_BODY_MAX} rows={3} value={draft.body} disabled={busy} onChange={(event) => set("body", event.target.value)} placeholder="예: 와이파이 이름 EVENT-GUEST · 비밀번호 1234" />
              <span className={styles.count}>{Array.from(draft.body).length} / {SCENE_BODY_MAX}자</span>
            </div>
            <fieldset className={styles.palette} disabled={busy}>
              <legend className={styles.legend}>배경색</legend>
              {SCENE_PALETTE.map((color) => (
                <label key={color.value} className={styles.swatch} style={{ background: color.value }} title={color.label}>
                  <input type="radio" name="scene-background" value={color.value} checked={draft.background === color.value} onChange={() => set("background", color.value)} aria-label={color.label} />
                </label>
              ))}
            </fieldset>
            <div className={styles.field}>
              <label htmlFor="scene-image">{draft.template === "image" ? "이미지 (필수)" : "배경 이미지 (선택)"}</label>
              <input id="scene-image" type="file" accept="image/png,image/jpeg" disabled={busy} onChange={(event) => { void chooseFile(event.target.files?.[0]); event.target.value = ""; }} />
              {draft.image ? <p className={styles.hint}>{draft.image.name || "올린 이미지"} <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => set("image", null)}>이미지 빼기</ProductButton></p> : <p className={styles.hint}>JPG·PNG, 500KB 미만</p>}
            </div>
            <fieldset className={styles.toggles} disabled={busy}>
              <legend className={styles.legend}>함께 보일 것</legend>
              {SCENE_TOGGLES.map((item) => (
                <label key={item.key} className={styles.check}>
                  <input type="checkbox" checked={draft.show[item.key]} onChange={(event) => set("show", { ...draft.show, [item.key]: event.target.checked })} />
                  {item.label}
                </label>
              ))}
            </fieldset>
            {missing ? <p className={styles.hint}>{missing}</p> : null}
            {full ? <p className={styles.hint} role="status">장면은 {SCENES_MAX}개까지 만들 수 있습니다. 쓰지 않는 장면을 지워 주세요.</p> : null}
            {error ? <p className={styles.error} role="alert">{error}</p> : null}
            <ConsoleFormActions>
              {editing ? <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => open(blank())}>새 장면으로</ProductButton> : null}
              <ProductButton type="button" variant="primary" busy={busy} disabled={busy || full || Boolean(missing) || !dirty} onClick={() => void save()}>저장</ProductButton>
            </ConsoleFormActions>
          </div>
          <div className={styles.preview}>
            <div className={styles.previewFrame}>
              <SceneStage template={draft.template} title={draft.title} body={draft.body} background={draft.background} imageUrl={preview.imageUrl}
                show={draft.show} logoUrl={preview.logoUrl} venueName={venueName} pageUrl={preview.pageUrl} />
            </div>
            <p className={styles.hint}>대형 화면에 나가는 모습입니다. 저장하기 전에도 바로 바뀝니다.</p>
          </div>
        </div>
      ) : null}
      {scenes.length === 0 ? (
        <ConsoleEmptyState kind="empty" title="아직 만든 장면이 없습니다" description={canEdit ? "위에서 모양을 고르고 큰 제목을 쓴 뒤 저장하면 여기에 쌓입니다." : "이 계정에는 장면을 만들 권한이 없습니다."} />
      ) : (
        <ul className={styles.list} aria-label="저장한 장면">
          {scenes.map((scene) => {
            const air = onAirId === scene.id;
            const name = scene.title || SCENE_TEMPLATE_LABEL[scene.template];
            return (
              <li key={scene.id} className={styles.item} data-air={air ? "true" : undefined} data-scene-item={scene.id}>
                <span className={styles.itemText}>
                  <span className={styles.itemTitle}>{name}</span>
                  <span className={styles.itemMeta}>{SCENE_TEMPLATE_LABEL[scene.template]}{scene.body ? ` · ${Array.from(scene.body.replace(/\s+/g, " ")).slice(0, 40).join("")}` : ""}</span>
                </span>
                <span className={styles.itemActions}>
                  {air ? <StatusPill tone="ok" size="sm">지금 화면</StatusPill> : null}
                  {canShow ? <ProductButton type="button" variant="ghost" aria-label={`${name} 화면에 띄우기`} disabled={busy || air} onClick={() => void show(scene)}>화면에 띄우기</ProductButton> : null}
                  {canEdit ? <ProductButton type="button" variant="ghost" aria-label={`${name} 고치기`} disabled={busy} onClick={() => open(draftOf(scene))}>고치기</ProductButton> : null}
                  {canEdit ? <ProductButton type="button" variant="ghost" aria-label={`${name} 지우기`} disabled={busy} onClick={() => setDeleting(scene)}>지우기</ProductButton> : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {deleting ? (
        <ConsoleConfirm summary={`‘${deleting.title || SCENE_TEMPLATE_LABEL[deleting.template]}’ 장면을 지울까요? 대형 화면에 나가고 있으면 기본 안내로 돌아가고, 오늘 순서에서도 빠집니다.`}
          confirmLabel="지우기" tone="danger" presentation="dialog" dialogTitle="장면 지우기" busy={busy}
          onConfirm={() => void remove(deleting)} onCancel={() => setDeleting(null)} />
      ) : null}
    </section>
  );
}
