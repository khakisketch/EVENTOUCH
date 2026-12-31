"use client";

// 공개한 참가자 사진을 TV에 띄우기: 어느 화면에 띄울까요? → 나오고 있습니다 → 내리기.

import { useState } from "react";
import StepDialog from "../../../console-ui/StepDialog";
import type { Step, Target } from "../live-board/live-board-model";
import type { BoardData } from "../live-board/use-board-data";
import LowerStep from "../to-screen/LowerStep";
import TvPreview, { screenSrc } from "../to-screen/TvPreview";
import WhereStep from "../to-screen/WhereStep";
import { MAIN_NAME, airLine, backSentence, displayTitle, mainPlace, shownOn, tvPlace, tvState, type Shown } from "../to-screen/to-screen-model";
import styles from "../to-screen/to-screen.module.css";
import { useSettling } from "../to-screen/use-settling";
import { useStepRunner, type Tvs } from "../to-screen/use-tvs";

export type PhotoScreenAt = "where" | "on" | "lower";
const TITLE = "참가자 사진";
const PHOTOS = { type: "photo" };

export const photosOn = (display: Record<string, unknown>, tvs: Tvs): Shown => shownOn((item) => item.type === "photo", display, tvs.list);

export default function PhotoScreenFlow({ eventId, board, reload, tvs, at, setAt }: {
  eventId: string; board: Extract<BoardData, { kind: "ready" }>; reload: () => void; tvs: Tvs; at: PhotoScreenAt; setAt: (at: PhotoScreenAt | null) => void;
}) {
  const { source, workspace, model } = board;
  const run = useStepRunner(eventId, tvs);
  const { settling, changed } = useSettling(source, reload, tvs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shown = photosOn(source.display, tvs);
  const go = (next: PhotoScreenAt | null) => { setError(""); setAt(next); };
  const close = () => go(null);
  const act = async (steps: Step[], targets: Parameters<typeof run>[1], next: PhotoScreenAt | null) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await run(steps, targets);
      changed();
      if (!result.ok) { setError(result.message); return; }
      go(next);
    } finally { setBusy(false); }
  };

  if (at === "where") {
    return (
      <WhereStep eventId={eventId} title={TITLE} mainOn={Boolean(tvs.view?.main.connected) || source.display.type !== "idle" || tvs.screens.some((screen) => screen.follow)} mainNow={displayTitle(source.display, workspace)}
        tvs={tvs} workspace={workspace} already={[...(shown.main ? [{ kind: "main" as const }] : []), ...shown.tvs.map((tv) => ({ kind: "screen" as const, id: tv.id }))]} busy={busy || settling} error={error}
        onLaunch={(targets) => void act([{ show: PHOTOS }], targets, "on")} onClose={close} />
    );
  }
  if (at === "on") {
    const tv = shown.tvs.find((item) => tvState(item) === "on") ?? shown.tvs[0];
    const air = airLine(shown);
    return (
      <StepDialog stepKey="photo-on" question={air ? "참가자 사진이 나오고 있습니다" : settling ? "띄우는 중입니다" : "지금은 TV에 나오지 않습니다"} sub={air ? "새로 승인하는 사진도 바로 나옵니다." : undefined} onClose={close}
        primary={{ label: "확인", onPress: close }} link={air ? { label: "내리기", onPress: () => go("lower") } : undefined}>
        {air ? <p className={styles.air} data-off={air.tone === "off" ? "" : undefined}>{air.text}</p> : null}
        {air ? <TvPreview src={screenSrc(eventId, model.eventSlug, tv?.id ?? null)} off={Boolean(tv && tvState(tv) !== "on")} /> : null}
      </StepDialog>
    );
  }
  // 대형 화면을 따라 보이는 TV는 대형 화면을 내리면 함께 내려간다.
  const own = shown.tvs.filter((tv) => tv.content.kind === "program");
  const lower = (only: Target[] | null) => {
    const ids = own.map((tv) => tv.id).filter((id) => !only || only.some((item) => item.kind === "screen" && item.id === id));
    void act([
      ...(shown.main && (!only || only.some((item) => item.kind === "main")) ? [{ command: "display.set", payload: { type: "idle" } }] : []),
      ...(ids.length ? [{ command: "screen.content.set", payload: { targets: ids, expected: {}, content: { kind: "base" } } }] : []),
    ], [], only ? "on" : null);
  };
  return (
    <LowerStep stepKey="photo-lower" title={TITLE} places={[...(shown.main ? [mainPlace()] : []), ...own.map((tv) => tvPlace(tv))]} sub={shown.main || own.length ? backSentence(own, shown.main, false) : `이미 ${MAIN_NAME}과 TV에서 내려가 있습니다.`} busy={busy || settling} error={error} onClose={close}
      keep={{ label: "그대로 두기", onPress: close }} onLower={lower} />
  );
}
