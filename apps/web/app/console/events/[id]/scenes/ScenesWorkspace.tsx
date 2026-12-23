"use client";

// 전광판 장면 탭 (owner 2026-12-22: 라이브 진행 화면에 있던 장면 편집기를 「라이브 이벤트」 쪽으로 옮겼다).
// 장면 저장·삭제·순서는 SceneDeck이 scene.save · scene.delete · scene.reorder로 보낸다. 대형 화면에 띄우기는
// 「라이브 이벤트 현황」의 장면 카드에서 한다(만들기 쪽은 설정만).

import { useState } from "react";
import ProductLink from "../../../../ui/ProductLink";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { parseScenes } from "../../../../../lib/screen-scenes";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import { useBoardData } from "../live-board/use-board-data";
import { useRunCommand } from "../live-board/use-run-command";
import SceneStudio from "./SceneStudio";
import styles from "./scene-studio.module.css";

const FAILED = "전광판 장면을 불러오지 못했습니다.";

export default function ScenesWorkspace({ eventId }: { eventId: string }) {
  const { state, reload } = useBoardData(eventId, FAILED, 0);
  const send = useRunCommand(eventId);
  const [notice, setNotice] = useState<string | null>(null);

  if (state.kind === "loading") {
    return (
      <ConsolePage pageId="programsScene" eventId={eventId}>
        <ConsoleStatePanel kind="loading" shape="cards" message="전광판 장면을 불러오고 있습니다." />
      </ConsolePage>
    );
  }
  if (state.kind === "failed") {
    return (
      <ConsolePage pageId="programsScene" eventId={eventId}>
        <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={reload} />
      </ConsolePage>
    );
  }
  const { model, source } = state;
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  if (!model.features.includes("screen")) {
    return (
      <ConsolePage pageId="programsScene" eventId={eventId} eventName={model.eventName || undefined}>
        <ConsoleEmptyState kind="empty" title="대형 화면 기능이 꺼져 있습니다" description="기능을 켜면 대형 화면에 띄울 장면을 만들 수 있습니다."
          action={<ProductLink variant="ghost" href={`${base}/settings#settings-features`}>기본 설정에서 켜기</ProductLink>} />
      </ConsolePage>
    );
  }
  const canEdit = canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, "scene.save");
  return (
    <ConsolePage pageId="programsScene" eventId={eventId} eventName={model.eventName || undefined}>
      <div className={styles.page} data-scenes-page="">
        {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
        <SceneStudio
          eventId={eventId} eventSlug={model.eventSlug} scenes={parseScenes(source.sceneRaw)} onAirId={source.display.type === "scene" ? source.display.sceneId : ""}
          logoFileId={source.logoFileId} venueName={source.venueName} canEdit={canEdit} canShow={false} send={send}
          onChanged={reload} onNotice={setNotice}
        />
        <p className={styles.notice}>만든 장면은 <ProductLink className={styles.inlineLink} href={`${base}/live-board`}>라이브 이벤트 현황</ProductLink>에서 카드를 눌러 대형 화면에 띄웁니다.</p>
      </div>
    </ConsolePage>
  );
}
