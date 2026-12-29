"use client";

// 가지고 있는 파일로 화면 만들기 (owner 2026-12-29): PPT·PDF의 한 쪽, 그림 한 장이 한 화면이 된다. 캔바·미리캔버스에서 내려받은 파일도 같다.
// 고른 것을 그림으로 보고 → 만들기. 중간에 멈춰도 이미 만든 화면은 다시 만들지 않는다(그림마다 올린 파일과 저장한 화면을 기억한다).

import { useEffect, useRef, useState } from "react";
import { randomCommandId } from "../../../../../lib/command-id";
import { many } from "../../../../../lib/count-words";
import { readPictures, type NamedPicture, type PicturesRead } from "../../../../../lib/screen-files";
import { SCENES_MAX } from "../../../../../lib/screen-scenes";
import StepDialog, { type StepQuit } from "../../../console-ui/StepDialog";
import { fitPicture, uploadEventFile, type EventPicture } from "../event-files";
import type { RunOutcome } from "../live-board/use-run-command";
import styles from "./scene-deck.module.css";

// 그림 뒤에 두는 색. TV와 비율이 다른 그림은 양옆이나 위아래가 이 색으로 남는다.
const GROUND = "#111827";

type Item = NamedPicture & { key: string; url: string; commandId: string };

const QUIT: StepQuit = { question: "여기까지만 만들까요?", sub: "이미 만든 화면은 그대로 있습니다. 남은 것은 만들지 않습니다.", stay: "이어서 만들기", leave: "여기까지만" };

/** 그림 한 장이 가득 찬 화면. TV와 비율이 다른 그림은 자르지 않고 남는 곳을 어둡게 둔다. */
export function pictureScene(name: string, picture: EventPicture): Record<string, unknown> {
  const shape = picture.width && picture.height ? picture.width / picture.height / (16 / 9) : 1;
  return {
    template: "image", title: name, background: GROUND,
    elements: [{ id: "el-1", kind: "image", x: 0, y: 0, w: 100, h: 100, z: 0, fit: Math.abs(shape - 1) <= 0.03 ? "cover" : "contain", imageRef: { fileId: picture.fileId }, label: name }],
  };
}

export default function ScenePictures({ eventId, files, room, send, onClose, onMade }: {
  eventId: string;
  files: File[];
  /** 더 만들 수 있는 화면 수. */
  room: number;
  send: (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>;
  onClose: () => void;
  /** 만들어 저장한 화면들. */
  onMade: (scenes: unknown[]) => void;
}) {
  const [read, setRead] = useState<(PicturesRead & { items: Item[] }) | null>(null);
  const [page, setPage] = useState<{ done: number; total: number } | null>(null);
  const [left, setLeft] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const uploaded = useRef(new Map<string, EventPicture>());
  const made = useRef(new Map<string, unknown>());
  const [count, setCount] = useState(0);
  const space = useRef(room);

  useEffect(() => {
    const stop = new AbortController();
    const urls: string[] = [];
    void readPictures(files, space.current, { signal: stop.signal, onPage: (done, total) => { if (!stop.signal.aborted) setPage({ done, total }); } }).then((found) => {
      if (stop.signal.aborted) return;
      setRead({ ...found, items: found.pictures.map((item, index) => {
        const url = URL.createObjectURL(item.file);
        urls.push(url);
        return { ...item, key: `${index}`, url, commandId: randomCommandId() };
      }) });
    }, () => undefined);
    return () => { stop.abort(); for (const url of urls) URL.revokeObjectURL(url); };
  }, [files]);

  if (!read) {
    return (
      <StepDialog stepKey="read" question="파일을 읽고 있습니다" sub={page && page.total > 1 ? `${page.total}쪽 가운데 ${page.done + 1}쪽째입니다. 파일은 이 컴퓨터 안에서만 읽습니다.` : "잠시만 기다려 주세요."}
        progress={page ? page.done / Math.max(1, page.total) : 0} onClose={onClose} secondary={{ label: "그만두기", onPress: onClose }} />
    );
  }
  const { items } = read;
  if (!items.length) {
    return (
      <StepDialog stepKey="none" small question="화면으로 만들 것이 없습니다" sub={read.problems.join(" ") || "PPT·PDF·PNG·JPG 파일이나, 그림이 든 ZIP 파일을 골라 주세요."}
        onClose={onClose} primary={{ label: "확인", onPress: onClose }} />
    );
  }
  const chosen = items.filter((item) => !left[item.key]);
  const finish = () => { if (made.current.size) onMade([...made.current.values()]); else onClose(); };

  async function make() {
    if (busy || !chosen.length) return;
    setBusy(true);
    setError("");
    try {
      for (const item of chosen) {
        if (made.current.has(item.key)) continue;
        try {
          if (!uploaded.current.has(item.key)) uploaded.current.set(item.key, await uploadEventFile(eventId, await fitPicture(item.file, { webp: true, sharp: true }), item.commandId));
        } catch (reason) {
          setError(`「${item.name}」에서 멈췄습니다. ${reason instanceof Error ? reason.message : "그림을 올리지 못했습니다."}`);
          return;
        }
        const outcome = await send("scene.save", pictureScene(item.name, uploaded.current.get(item.key)!));
        if (!outcome.ok) { setError(outcome.message); return; }
        made.current.set(item.key, outcome.data.scene);
        setCount(made.current.size);
      }
      finish();
    } finally { setBusy(false); }
  }

  const which = (kind: "rough" | "movie"): string => {
    const at = items.flatMap((item, index) => (item[kind] ? [index + 1] : []));
    return at.length ? `${at.slice(0, 5).join(", ")}번${at.length > 5 ? " 등" : ""}` : "";
  };
  const notes = [
    "만든 뒤에 글이나 QR을 얹고 순서를 바꿀 수 있습니다.",
    which("movie") && `${which("movie")}의 동영상은 첫 장면만 그림으로 들어갑니다.`,
    which("rough") ? `${which("rough")}은 PowerPoint와 조금 다르게 보입니다. PDF로 저장한 파일을 고르면 그대로 나옵니다.`
      : read.fromPpt ? "PPT와 다르게 보이면 PowerPoint에서 PDF로 저장한 파일을 골라 주세요." : "",
    read.over ? `화면은 모두 ${SCENES_MAX}개까지라 뒤의 ${many(read.over, "장")}은 뺐습니다.` : "",
    ...read.problems,
    read.skipped.length ? `읽지 못한 파일 ${many(read.skipped.length, "개")}는 뺐습니다: ${read.skipped.slice(0, 3).join(", ")}${read.skipped.length > 3 ? " …" : ""}` : "",
  ].filter(Boolean);
  return (
    <StepDialog stepKey="ask" wide form={false} busy={busy} error={error} quit={count ? QUIT : null} onClose={finish}
      question={busy ? `화면을 만들고 있습니다 (${Math.min(count + 1, chosen.length)}/${chosen.length})` : `이 그림으로 화면 ${many(chosen.length, "개")}를 만들까요?`}
      progress={busy || count ? count / Math.max(1, chosen.length) : undefined} sub={notes.join(" ")}
      secondary={{ label: count ? "여기까지만" : "취소", onPress: finish }}
      primary={{ label: count && !busy ? "이어서 만들기" : `화면 ${many(chosen.length, "개")} 만들기`, disabled: !chosen.length, onPress: () => void make() }}>
      <ul className={styles.pictures} aria-label="화면이 될 그림">
        {items.map((item, index) => (
          <li key={item.key}>
            <label className={styles.picture} data-off={left[item.key] || undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.url} alt="" decoding="async" style={{ background: GROUND }} />
              <span>
                <input type="checkbox" checked={!left[item.key]} disabled={busy || made.current.has(item.key)} onChange={(event) => setLeft((now) => ({ ...now, [item.key]: !event.target.checked }))} />
                {index + 1}. {item.name}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </StepDialog>
  );
}
