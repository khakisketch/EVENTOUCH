"use client";

// 사진 올리기: 구역을 누르면 바로 파일 고르는 창이 열리고, 고른 사진을 한 번 보고 올린다. 한 장씩 차례로 올리고, 안 된 것만 다시 올린다.

import { useEffect, useRef, useState } from "react";
import { randomCommandId } from "../../../../../lib/command-id";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import { CheckIcon, ImageIcon, XIcon } from "../../../console-ui/ConsoleIcons";
import StepDialog, { type StepAction, type StepQuit } from "../../../console-ui/StepDialog";
import { StepChoice, StepList } from "../../../console-ui/StepParts";
import { fitPicture, uploadEventFile } from "../event-files";
import { friendlyError } from "../live-board/live-board-model";
import { useRunCommand } from "../live-board/use-run-command";
import { FILE_MAX, SECTIONS, countWords, fileProblem, photoType, photosIn, sectionName, uploadedWords, type FieldFacts, type Section } from "./photo-model";
import styles from "./photos.module.css";

/** 구역을 이미 아는 채로(빈 칸을 눌러 골랐거나 사진을 끌어 놓았을 때) 시작할 수도 있다. */
export type UploadAt = { section: Section | null; files: File[] };
/** id는 올리기 요청의 번호이기도 하다: 다시 올려도 같은 사진이 두 번 저장되지 않는다. */
type Pick = { id: string; file: File; url: string; /** 이 파일을 올릴 수 없는 까닭. */ problem: string; /** 서버에 올라간 파일. */ fileId: string; done: boolean; /** 방금 올리지 못한 까닭. */ error: string };
type Step = "where" | "choose" | "check" | "run" | "stopping" | "failed";

const QUIT: Partial<Record<Step, StepQuit>> = {
  check: { question: "그만둘까요?", sub: "고른 사진은 아직 올라가지 않았습니다.", stay: "계속하기", leave: "그만두기" },
  run: { question: "그만 올릴까요?", sub: "지금까지 올린 사진은 남습니다.", stay: "계속 올리기", leave: "그만 올리기" },
};
const same = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

function picksOf(files: readonly File[], held: readonly Pick[]): Pick[] {
  const fresh: Pick[] = [];
  for (const given of files) {
    if ([...held, ...fresh].some((pick) => same(pick.file, given))) continue;
    // 파일 종류를 알려 주지 않는 브라우저가 있어 이름으로 채운다(서버가 종류를 본다).
    const file = given.type ? given : new File([given], given.name, { type: photoType(given), lastModified: given.lastModified });
    const problem = fileProblem(file);
    fresh.push({ id: randomCommandId(), file, url: problem ? "" : URL.createObjectURL(file), problem, fileId: "", done: false, error: "" });
  }
  return fresh;
}

export default function UploadSteps({ eventId, facts, start, onClose, onChanged, onDone }: {
  eventId: string; facts: FieldFacts; start: UploadAt; onClose: () => void; onChanged: () => void; onDone: (text: string, section: Section) => void;
}) {
  const send = useRunCommand(eventId);
  const [picks, setPicks] = useState<Pick[]>(() => picksOf(start.files, []));
  const [section, setSection] = useState<Section | null>(start.section);
  const [step, setStep] = useState<Step>(start.section && picks.length ? "check" : "where");
  const field = useRef<HTMLInputElement>(null);
  const held = useRef(picks);
  const stop = useRef(false);
  const good = picks.filter((pick) => !pick.problem);
  const bad = picks.filter((pick) => pick.problem);
  const failed = good.filter((pick) => pick.error);
  const saved = good.filter((pick) => pick.done).length;
  const running = step === "run" || step === "stopping";
  useConsoleDraftGuard(good.length > saved, "아직 올리지 않은 사진이 있습니다.");

  const change = (next: Pick[]) => { held.current = next; setPicks(next); };
  const mark = (id: string, patch: Partial<Pick>) => change(held.current.map((pick) => (pick.id === id ? { ...pick, ...patch } : pick)));
  useEffect(() => {
    stop.current = false;
    return () => { stop.current = true; for (const pick of held.current) if (pick.url) URL.revokeObjectURL(pick.url); };
  }, []);

  const choose = () => field.current?.click();
  const add = (files: File[]) => {
    if (!files.length || running) return;
    change([...held.current, ...picksOf(files, held.current)]);
    setStep("check");
  };
  const drop = (id: string) => {
    const gone = held.current.find((pick) => pick.id === id);
    if (gone?.url) URL.revokeObjectURL(gone.url);
    const next = held.current.filter((pick) => pick.id !== id);
    change(next);
    if (!next.length) setStep("choose");
  };

  /** 한 장: 파일을 올리고 그 구역에 적는다. 파일이 이미 올라갔으면 적는 것만 다시 한다. */
  const one = async (pick: Pick, to: Section): Promise<string> => {
    try {
      let { fileId } = pick;
      if (!fileId) {
        // 한도보다 큰 사진은 여기서 줄인다. 다시 올릴 때 같은 번호로 같은 파일을 보내야 해서 줄인 것을 들고 있는다.
        const file = await fitPicture(pick.file, { max: FILE_MAX, webp: true, photo: true });
        mark(pick.id, { file });
        fileId = (await uploadEventFile(eventId, file, pick.id)).fileId;
        mark(pick.id, { fileId });
      }
      const outcome = await send("evidence.photo.add", { section: to, image: { fileId } });
      return outcome.ok ? "" : outcome.uncertain ? "올라갔는지 확인하지 못했습니다" : friendlyError(outcome.status, outcome.code, outcome.message);
    } catch (error) {
      return error instanceof Error ? error.message : "올리지 못했습니다";
    }
  };
  const go = async () => {
    if (!section || running) return;
    stop.current = false;
    change(held.current.map((pick) => ({ ...pick, error: "" })));
    setStep("run");
    for (const pick of held.current.filter((item) => !item.problem && !item.done)) {
      if (stop.current) break;
      const error = await one(pick, section);
      mark(pick.id, { done: !error, error });
    }
    onChanged();
    if (!stop.current && held.current.some((pick) => pick.error)) setStep("failed"); else leave(stop.current);
  };
  /** 창을 닫으며 올린 수를 말한다. */
  const leave = (stopped = false) => {
    const words = section ? uploadedWords(section, held.current.filter((pick) => pick.done).length, stopped) : "";
    if (words && section) onDone(words, section);
    onClose();
  };
  const halt = () => { stop.current = true; setStep("stopping"); };

  const name = section ? sectionName(section) : "";
  const many = (value: number) => `${value.toLocaleString("ko-KR")}장`;
  const close = step === "run" ? halt : () => leave();
  let question = "어느 구역 사진인가요?";
  let sub = "누르면 바로 사진을 고를 수 있습니다.";
  let primary: StepAction | undefined;
  let secondary: StepAction | undefined;
  let back: (() => void) | undefined;
  if (step === "choose") {
    question = `「${name}」 사진을 골라 주세요`;
    sub = "JPG·PNG·WebP 사진을 여러 장 한 번에 고를 수 있습니다. 큰 사진은 알맞게 줄여서 올립니다.";
    primary = { label: "사진 고르기", onPress: choose };
    back = () => setStep("where");
  } else if (step === "check") {
    question = good.length ? `「${name}」에 ${many(good.length)}을 올릴까요?` : "올릴 수 있는 사진이 없습니다";
    sub = good.length ? "작성 중인 보고서의 그 구역 슬라이드에도 들어갑니다." : "아래 이유를 보고 다른 사진을 골라 주세요.";
    primary = good.length ? { label: "올리기", onPress: () => void go() } : { label: "다른 사진 고르기", onPress: choose };
    secondary = good.length ? { label: "사진 더 고르기", onPress: choose } : undefined;
    back = () => setStep("where");
  } else if (running) {
    question = step === "stopping" ? "멈추고 있습니다" : "사진을 올리고 있습니다";
    sub = step === "stopping" ? "지금 올리던 사진까지만 올립니다." : `${many(good.length)} 중 ${many(saved)}을 올렸습니다. 끝날 때까지 이 창을 열어 두세요.`;
    secondary = { label: "그만 올리기", onPress: halt };
  } else if (step === "failed") {
    question = `${many(failed.length)}을 올리지 못했습니다`;
    sub = `${saved ? `${many(saved)}은 올렸습니다. ` : ""}다시 올려도 같은 사진이 두 번 올라가지 않습니다.`;
    primary = { label: "다시 올리기", onPress: () => void go() };
    secondary = { label: "그만두기", onPress: () => leave() };
  }

  return (
    <StepDialog stepKey={running ? "run" : step} form={false} question={question} sub={sub} progress={running && good.length ? saved / good.length : undefined} busy={step === "stopping"}
      quit={(step === "check" && !good.length ? undefined : QUIT[step]) ?? null} onBack={back} onClose={close} primary={primary} secondary={secondary}>
      <input ref={field} type="file" className="sr-only" tabIndex={-1} aria-label="올릴 사진 고르기" accept="image/png,image/jpeg,image/webp" multiple onChange={(event) => { add([...(event.target.files ?? [])]); event.target.value = ""; }} data-photo-files="" />
      {step === "where" ? SECTIONS.map(({ key, name: title }) => (
        <StepChoice key={key} title={title} tag={countWords(photosIn(facts, key).length)} tagTone="plain" selected={section === key || undefined} data-choice={key}
          onPress={() => { setSection(key); if (picks.length) setStep("check"); else { setStep("choose"); choose(); } }} />
      )) : null}
      {step === "choose" ? (
        <button type="button" className={styles.drop} onClick={choose} onDragOver={(moved) => moved.preventDefault()} onDrop={(moved) => { moved.preventDefault(); add([...moved.dataTransfer.files]); }}><ImageIcon /><span>여기를 누르거나 사진을 끌어 놓으세요.</span></button>
      ) : null}
      {(step === "check" || running) && good.length ? (
        <ul className={styles.picks} aria-label="고른 사진">
          {good.map((pick) => (
            <li key={pick.id} data-done={pick.done || undefined} data-error={(running && Boolean(pick.error)) || undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pick.url} alt={pick.file.name} loading="lazy" decoding="async" />
              {running ? pick.done ? <span aria-hidden="true"><CheckIcon /></span> : null
                : <button type="button" aria-label={`${pick.file.name} 빼기`} onClick={() => drop(pick.id)}><XIcon /></button>}
            </li>
          ))}
        </ul>
      ) : null}
      {step === "check" && bad.length ? <StepList label="올릴 수 없는 사진" items={bad.map((pick) => ({ key: pick.id, title: pick.file.name, note: pick.problem, end: <button type="button" className={styles.off} aria-label={`${pick.file.name} 빼기`} onClick={() => drop(pick.id)}><XIcon /></button> }))} /> : null}
      {step === "failed" ? <StepList label="올리지 못한 사진" items={failed.map((pick) => ({ key: pick.id, title: pick.file.name, note: pick.error }))} /> : null}
    </StepDialog>
  );
}
