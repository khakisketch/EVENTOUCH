"use client";

// 현장 사진 한 장의 창: 크게 넘겨 보기, 다른 구역으로 옮기기, 지우기.

import { useEffect, useState } from "react";
import { roParticle } from "../../../../../lib/korean-particle.cjs";
import { whenWords } from "../../../../../lib/when-words";
import { ChevronRightIcon } from "../../../console-ui/ConsoleIcons";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice } from "../../../console-ui/StepParts";
import { eventFileUrl, saveFile } from "../event-files";
import { friendlyError } from "../live-board/live-board-model";
import { useRunCommand } from "../live-board/use-run-command";
import { SECTIONS, beside, countWords, photosIn, sectionName, type FieldFacts, type FieldPhoto, type Section } from "./photo-model";
import styles from "./photos.module.css";

export type PhotoAt = { do: "look" | "move" | "remove"; id: string };
type Shared = { eventId: string; facts: FieldFacts; setAt: (at: PhotoAt | null) => void; onChanged: () => void; /** 끝난 일 한 줄. */ onDone: (text: string) => void };

export default function PhotoSteps({ at, ...shared }: Shared & { at: PhotoAt }) {
  const photo = shared.facts.photos.find((item) => item.id === at.id);
  const close = () => shared.setAt(null);
  if (!photo) return <StepDialog stepKey="gone" small question="이미 없는 사진입니다" sub="다른 곳에서 지웠습니다." onClose={close} primary={{ label: "확인", onPress: close }} />;
  if (at.do === "look") return <Look {...shared} photo={photo} />;
  return <Change key={at.do} {...shared} photo={photo} what={at.do} />;
}

function Look({ eventId, facts, setAt, photo }: Shared & { photo: FieldPhoto }) {
  const photos = photosIn(facts, photo.section);
  const many = photos.length > 1;
  const turn = (step: 1 | -1) => { const next = beside(photos, photo.id, step); if (next) setAt({ do: "look", id: next.id }); };
  useEffect(() => {
    if (!many) return;
    const press = (event: KeyboardEvent) => { if (event.key === "ArrowLeft") turn(-1); else if (event.key === "ArrowRight") turn(1); };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });
  const close = () => setAt(null);
  const words = [many ? `${photos.length}장 중 ${photos.indexOf(photo) + 1}번째` : "", whenWords(photo.at), photo.fileName].filter(Boolean).join(" · ");
  return (
    <StepDialog stepKey="look" wide form={false} question={sectionName(photo.section)} sub={<span aria-live="polite">{words}</span>} onClose={close} primary={{ label: "확인", onPress: close }}
      link={{ label: "내려받기", onPress: () => saveFile(eventFileUrl(eventId, photo.fileId), photo.fileName) }}>
      <div className={styles.big}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={eventFileUrl(eventId, photo.fileId)} alt={`${sectionName(photo.section)} 현장 사진 ${photos.indexOf(photo) + 1}번째`} decoding="async" />
        {many ? <button type="button" aria-label="앞 사진" data-turn="back" onClick={() => turn(-1)}><ChevronRightIcon /></button> : null}
        {many ? <button type="button" aria-label="다음 사진" data-turn="next" onClick={() => turn(1)}><ChevronRightIcon /></button> : null}
      </div>
    </StepDialog>
  );
}

function Change({ eventId, facts, setAt, onChanged, onDone, photo, what }: Shared & { photo: FieldPhoto; what: "move" | "remove" }) {
  const send = useRunCommand(eventId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => setAt(null);
  const run = async (command: string, payload: Record<string, unknown>, done: string) => {
    if (busy) return;
    setBusy(true);
    setError("");
    const outcome = await send(command, payload);
    setBusy(false);
    // 창을 먼저 닫는다: 다시 읽은 화면에는 이 사진이 없거나 다른 구역에 있다.
    if (outcome.ok) { onDone(done); close(); } else setError(friendlyError(outcome.status, outcome.code, outcome.message));
    onChanged();
  };
  if (what === "move") {
    const move = (to: Section) => void run("evidence.photo.move", { id: photo.id, section: to }, `사진을 「${sectionName(to)}」${roParticle(sectionName(to))} 옮겼습니다.`);
    return (
      <StepDialog stepKey="move" question="어느 구역으로 옮길까요?" sub={`지금은 「${sectionName(photo.section)}」에 있습니다. 작성 중인 보고서에서도 함께 옮겨집니다.`} busy={busy} error={error} onClose={close}>
        {SECTIONS.filter(({ key }) => key !== photo.section).map(({ key, name }) => <StepChoice key={key} title={name} tag={countWords(photosIn(facts, key).length)} tagTone="plain" disabled={busy} onPress={() => move(key)} data-choice={key} />)}
      </StepDialog>
    );
  }
  return (
    <StepDialog stepKey="remove" question="이 사진을 지울까요?" sub="현장 사진에서 없어집니다. 이미 저장한 보고서에는 그대로 남습니다." busy={busy} error={error} onClose={close}
      secondary={{ label: "그대로 두기", onPress: close }} primary={{ label: "지우기", danger: true, onPress: () => void run("evidence.photo.remove", { id: photo.id }, "사진을 지웠습니다.") }}>
      <div className={styles.big}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={eventFileUrl(eventId, photo.fileId)} alt="지울 사진" decoding="async" />
      </div>
    </StepDialog>
  );
}
