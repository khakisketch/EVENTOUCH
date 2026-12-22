"use client";

// 「전광판 장면」 탭의 장면 줄 (owner 2026-12-22): 장면 썸네일 줄과 「장면 편집」 버튼만 둔다.
// 편집은 창 전체를 덮는 SceneDeck(위 바·왼쪽 장면 목록·편집기)에서 한다.
// canShow일 때만 장면을 대형 화면에 띄우는 display.set 을 보낸다(탭에서는 끄고, 띄우기는 라이브 이벤트 현황이 한다). 장면 저장·삭제·순서는 SceneDeck 이 scene.save · scene.delete · scene.reorder 로 보낸다.

import { useEffect, useMemo, useRef, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { SCENE_TEMPLATE_LABEL, SCENES_MAX, type SceneRecord } from "../../../../../lib/screen-scenes";
import SceneStage, { sceneImageUrls } from "../../../../screen/[slug]/scene-stage";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import StatusPill from "../../../console-ui/StatusPill";
import { useActionConfirm } from "../../../console-ui/useActionConfirm";
import SceneDeck from "./SceneDeck";
import type { RunOutcome } from "../live-board/use-run-command";
import styles from "./scene-studio.module.css";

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
  // deck: 닫힘(null) 또는 처음 열 장면(null = 새 장면)
  const [deck, setDeck] = useState<{ startId: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const pressing = useRef(false);
  useEffect(() => { setOrigin(window.location.origin); }, []);

  const fileBase = `/api/events/${encodeURIComponent(eventId)}/files`;
  const context = useMemo(() => ({
    logoUrl: logoFileId ? `${fileBase}/${encodeURIComponent(logoFileId)}` : "",
    venueName,
    pageUrl: origin ? `${origin}/event/${encodeURIComponent(eventSlug)}` : "",
  }), [fileBase, logoFileId, venueName, origin, eventSlug]);

  const confirmAction = useActionConfirm();
  async function show(scene: SceneRecord) {
    if (busy || pressing.current || !canShow) return;
    pressing.current = true; setBusy(true); setError(null);
    try {
      const outcome = await send("display.set", { type: "scene", sceneId: scene.id });
      if (!outcome.ok) { setError(outcome.message); if (outcome.status === 409) onChanged(); return; }
      onNotice(`‘${scene.title || SCENE_TEMPLATE_LABEL[scene.template]}’ 장면을 대형 화면에 띄웠습니다.`);
      onChanged();
    } finally { pressing.current = false; setBusy(false); }
  }

  return (
    <section className={styles.studio} aria-label="전광판 장면" data-scene-studio>
      <p className={styles.lead}>환영 인사, 안내 공지, 쉬는 시간처럼 직접 만든 화면을 대형 화면에 띄웁니다. 「장면 편집」에서 글상자·사진·도형을 자유롭게 놓고 순서를 정합니다.</p>
      {canEdit ? (
        <div className={styles.stripActions}>
          <ProductButton type="button" variant="ghost" disabled={scenes.length === 0} onClick={() => setDeck({ startId: scenes.find((scene) => scene.id === onAirId)?.id ?? scenes[0]?.id ?? null })}>장면 편집</ProductButton>
          <ProductButton type="button" variant="ghost" disabled={scenes.length >= SCENES_MAX} onClick={() => setDeck({ startId: null })}>＋ 새 장면</ProductButton>
        </div>
      ) : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {scenes.length === 0 ? (
        <ConsoleEmptyState kind="empty" title="아직 만든 장면이 없습니다" description={canEdit ? "「＋ 새 장면」에서 시작 틀을 고르고 글과 사진을 놓은 뒤 저장하면 여기에 쌓입니다." : "이 계정에는 장면을 만들 권한이 없습니다."} />
      ) : (
        <ul className={styles.strip} aria-label="저장한 장면">
          {scenes.map((scene, i) => {
            const air = onAirId === scene.id;
            const name = scene.title || SCENE_TEMPLATE_LABEL[scene.template];
            return (
              <li key={scene.id} className={styles.card} data-air={air ? "true" : undefined} data-scene-item={scene.id}>
                <span className={styles.cardThumb} aria-hidden="true">
                  <SceneStage elements={scene.elements} background={scene.background} imageUrls={sceneImageUrls(scene.elements, fileBase)} context={context} />
                </span>
                <span className={styles.cardTitle}>{i + 1}. {name}</span>
                <span className={styles.cardActions}>
                  {air ? <StatusPill tone="ok" size="sm">지금 화면</StatusPill> : null}
                  {canShow ? <ProductButton type="button" variant="ghost" aria-label={`${name} 화면에 띄우기`} disabled={busy || air} onClick={() => confirmAction.ask({ summary: `‘${name}’ 장면을 대형 화면에 띄울까요? 지금 나가던 화면이 바뀝니다.`, confirmLabel: "화면에 띄우기", run: () => { void show(scene); } })}>화면에 띄우기</ProductButton> : null}
                  {canEdit ? <ProductButton type="button" variant="ghost" aria-label={`${name} 고치기`} disabled={busy} onClick={() => setDeck({ startId: scene.id })}>고치기</ProductButton> : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {confirmAction.dialog}
      {deck ? (
        <SceneDeck eventId={eventId} scenes={scenes} startId={deck.startId} context={context} onAirId={onAirId} canShow={canShow}
          send={send} onChanged={onChanged} onNotice={onNotice} onClose={() => setDeck(null)} />
      ) : null}
    </section>
  );
}
