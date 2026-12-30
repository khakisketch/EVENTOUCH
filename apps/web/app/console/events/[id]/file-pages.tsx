"use client";

// 고른 파일(PPT·PDF·그림)을 한 쪽씩 읽는 앞부분. 직접 꾸민 화면(scenes/ScenePictures)과 결과 보고서(reports/ReportPages)가 같이 쓴다.

import { useEffect, useRef, useState } from "react";
import { randomCommandId } from "../../../../lib/command-id";
import { readPictures, type NamedPicture, type PicturesRead } from "../../../../lib/screen-files";
import StepDialog from "../../console-ui/StepDialog";

/** 읽은 한 쪽. url = 이 창에서 보여 줄 주소, commandId = 다시 올려도 파일이 하나만 생기게 하는 번호. */
export type FilePage = NamedPicture & { key: string; url: string; commandId: string };
export type FilePages = PicturesRead & { items: FilePage[] };
type Progress = { done: number; total: number };

/** room = 받을 수 있는 쪽 수, words = PPT에서 떼어 낼 수 있는 글의 수(없으면 글도 그림에 남는다). 창이 닫히면 읽기를 멈추고 주소를 놓는다. */
export function useFilePages(files: File[], room: number, words?: number): { read: FilePages | null; at: Progress | null } {
  const [read, setRead] = useState<FilePages | null>(null);
  const [at, setAt] = useState<Progress | null>(null);
  const most = useRef({ room, words });

  useEffect(() => {
    const stop = new AbortController();
    const urls: string[] = [];
    void readPictures(files, most.current.room, { signal: stop.signal, words: most.current.words, onPage: (done, total) => { if (!stop.signal.aborted) setAt({ done, total }); } }).then((found) => {
      if (stop.signal.aborted) return;
      setRead({ ...found, items: found.pictures.map((item, index) => {
        const url = URL.createObjectURL(item.file);
        urls.push(url);
        return { ...item, key: `${index}`, url, commandId: randomCommandId() };
      }) });
    }, () => undefined);
    return () => { stop.abort(); for (const url of urls) URL.revokeObjectURL(url); };
  }, [files]);
  return { read, at };
}

export function ReadingFiles({ at, onClose }: { at: Progress | null; onClose: () => void }) {
  return (
    <StepDialog stepKey="read" question="파일을 읽고 있습니다" sub={at && at.total > 1 ? `${at.total}쪽 가운데 ${at.done + 1}쪽째입니다. 파일은 이 컴퓨터 안에서만 읽습니다.` : "잠시만 기다려 주세요."}
      progress={at ? at.done / Math.max(1, at.total) : 0} onClose={onClose} secondary={{ label: "그만두기", onPress: onClose }} />
  );
}

export function NothingRead({ question, read, onClose }: { question: string; read: PicturesRead; onClose: () => void }) {
  return (
    <StepDialog stepKey="none" small question={question} sub={read.problems.join(" ") || "PPT·PDF·PNG·JPG 파일이나, 그림이 든 ZIP 파일을 골라 주세요."}
      onClose={onClose} primary={{ label: "확인", onPress: onClose }} />
  );
}

/** 해당하는 쪽의 번호들: 「2, 5번」. 없으면 빈 글자. */
export function numbersOf(items: readonly FilePage[], kind: "rough" | "movie" | "packed", unit: string): string {
  const at = items.flatMap((item, index) => (item[kind] ? [index + 1] : []));
  return at.length ? `${at.slice(0, 5).join(", ")}${unit}${at.length > 5 ? " 등" : ""}` : "";
}

/** 읽지 못한 파일들. */
export const skippedNote = (skipped: readonly string[]): string => (skipped.length
  ? `읽지 못한 파일 ${skipped.length}개는 뺐습니다: ${skipped.slice(0, 3).join(", ")}${skipped.length > 3 ? " …" : ""}` : "");
