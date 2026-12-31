"use client";

// 가지고 있는 PPT·PDF·그림을 보고서 슬라이드로 넣는다 (owner 2026-12-30): 읽기 → 넣을 쪽 고르기 → 어디에 넣을지.
// PPT의 글은 글상자로 들어가 편집기에서 바로 고친다. PDF와 그림은 한 쪽이 그림 한 장이다(lib/report-pages.ts).
// 올리다 멈추면 다시 눌러 이어 간다: 이미 올린 쪽은 다시 올리지 않는다.

import { useEffect, useRef, useState } from "react";
import { ratioOf, slideOfPage, type Ruler } from "../../../../../lib/report-pages";
import { MAX_DECK_ELEMENTS, MAX_SLIDES, type ReportSlide as SlideData, type SlideImageRef } from "../../../../../lib/report-slides.cjs";
import { PlaceAfterIcon, SwapIcon } from "../../../console-ui/ConsoleIcons";
import StepDialog from "../../../console-ui/StepDialog";
import { StepChoice } from "../../../console-ui/StepParts";
import { fitPicture, uploadEventFile } from "../event-files";
import { NothingRead, ReadingFiles, numbersOf, skippedNote, useFilePages, type FilePage } from "../file-pages";
import ReportSlide, { SlideFrame } from "./ReportSlide";
import styles from "./report-slide-editor.module.css";

/** 종이에 뽑는 그림이라 작은 글자까지 또렷하게 남긴다. */
const PICTURE_MAX = 1_500_000;

type Ready = { pages: FilePage[]; slides: SlideData[]; ruler: Ruler; ratio: string };
/** 읽기는 했지만 슬라이드로 놓지 못한 파일. PDF의 쪽은 그림 한 장이라 언제나 놓인다. */
const PDF_ADVICE = "PowerPoint에서 PDF로 저장한 뒤 그 파일을 골라 주세요.";

const wordsOf = (pages: readonly FilePage[]): string => pages.flatMap((page) => (page.words ?? []).flatMap((words) => words.pieces.map((piece) => piece.text))).join("");

/** 사진 파일의 크기. PPT·PDF의 쪽은 읽을 때 이미 안다. */
async function measured(page: FilePage): Promise<FilePage> {
  if (page.width) return page;
  const image = new Image();
  await new Promise((done) => { image.onload = done; image.onerror = done; image.src = page.url; });
  return { ...page, width: image.naturalWidth || undefined, height: image.naturalHeight || undefined };
}

export default function ReportPages({ eventId, files, slides, ratio, ruler, onClose, onPlace }: {
  eventId: string;
  files: File[];
  /** 지금 보고서의 슬라이드. */
  slides: SlideData[];
  ratio: string;
  /** 이 글을 보고서의 글꼴로 재는 자. */
  ruler: (words: string) => Promise<Ruler>;
  onClose: () => void;
  /** 넣을 슬라이드. swap = 지금 슬라이드를 모두 이것으로 바꿀 때의 문서 비율. */
  onPlace: (pages: SlideData[], swap?: string) => void;
}) {
  const { read, at } = useFilePages(files, MAX_SLIDES, Math.max(0, MAX_DECK_ELEMENTS - MAX_SLIDES - slides.reduce((sum, slide) => sum + (slide.elements?.length ?? 0), 0)));
  const [ready, setReady] = useState<Ready | null>(null);
  const [broken, setBroken] = useState(false);
  const [left, setLeft] = useState<Record<string, boolean>>({});
  const [placing, setPlacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const uploaded = useRef(new Map<string, SlideImageRef>());
  const [sent, setSent] = useState(0);
  const tools = useRef({ ruler, ratio });

  useEffect(() => {
    if (!read) return;
    let gone = false;
    void (async () => {
      const pages = await Promise.all(read.items.map(measured));
      const tool = await tools.current.ruler(wordsOf(pages));
      if (gone) return;
      const own = ratioOf(pages, tools.current.ratio);
      setReady({ pages, ruler: tool, ratio: own, slides: pages.map((page) => slideOfPage(page, own, { fileId: page.key, name: page.name }, tool)) });
    })().catch(() => { if (!gone) setBroken(true); });
    return () => { gone = true; };
  }, [read]);

  if (read && broken) return <NothingRead question="이 파일을 슬라이드로 바꾸지 못했습니다" read={{ ...read, problems: [PDF_ADVICE] }} onClose={onClose} />;
  if (read && !read.items.length) return <NothingRead question="보고서에 넣을 것이 없습니다" read={read} onClose={onClose} />;
  if (!read || !ready) return <ReadingFiles at={at} onClose={onClose} />;
  const chosen = ready.pages.filter((page) => !left[page.key]);

  async function place(swap: boolean) {
    if (busy || !ready) return;
    // 바꾸면 문서 비율은 남긴 쪽들에 맞춘다. 체크를 뺀 쪽은 세지 않는다.
    const shape = swap ? ratioOf(chosen, ratio) : ratio;
    setBusy(true);
    setError("");
    const placed: SlideData[] = [];
    try {
      for (const page of chosen) {
        let picture = uploaded.current.get(page.key);
        if (!picture) {
          picture = await uploadEventFile(eventId, await fitPicture(page.file, { max: PICTURE_MAX, webp: true, sharp: true }), page.commandId);
          uploaded.current.set(page.key, picture);
          setSent(uploaded.current.size);
        }
        placed.push(slideOfPage(page, shape, picture, ready.ruler));
      }
    } catch (reason) {
      setError(`${ready.pages.indexOf(chosen[placed.length]) + 1}쪽에서 멈췄습니다. ${reason instanceof Error ? reason.message : "그림을 올리지 못했습니다."}`);
      return;
    } finally { setBusy(false); }
    onPlace(placed, swap ? shape : undefined);
  }

  if (placing) {
    const over = slides.length + chosen.length > MAX_SLIDES;
    return (
      <StepDialog stepKey="where" small question={busy ? `올리고 있습니다 (${Math.min(sent + 1, chosen.length)}/${chosen.length})` : "어디에 넣을까요?"} busy={busy} error={error}
        progress={busy ? sent / chosen.length : undefined} onBack={() => { setError(""); setPlacing(false); }} onClose={onClose}>
        <StepChoice title="지금 보는 쪽 다음에" icon={<PlaceAfterIcon />} go flat data-choice="after" disabled={busy || over} onPress={() => void place(false)}
          note={over ? `지금 ${slides.length}장에 ${chosen.length}쪽을 더하면 ${MAX_SLIDES}장을 넘습니다` : `지금 슬라이드 ${slides.length}장은 그대로 둡니다`} />
        <StepChoice title={`지금 슬라이드를 이 ${read.fromPpt ? "PPT" : "파일"}로 바꾸기`} icon={<SwapIcon />} go flat data-choice="swap" disabled={busy} onPress={() => void place(true)}
          note={`${slides.length}장을 빼고 올린 ${chosen.length}쪽만 남깁니다`} />
      </StepDialog>
    );
  }

  const [movie, rough, packed] = (["movie", "rough", "packed"] as const).map((kind) => numbersOf(ready.pages, kind, "쪽"));
  const notes = [
    "넣지 않을 쪽은 체크를 빼세요.",
    ready.pages.some((page) => page.words?.length) ? "넣은 뒤에 글을 고치고 순서를 바꿀 수 있습니다." : "PDF와 사진은 그림으로 들어가 글을 고칠 수 없습니다.",
    movie && `${movie}의 동영상은 첫 장면만 그림으로 들어갑니다.`,
    rough && `${rough}은 PowerPoint와 조금 다르게 보입니다.`,
    packed && `${packed}은 글이 많아 일부가 그림으로 들어갑니다.`,
    read.over ? `슬라이드는 모두 ${MAX_SLIDES}장까지라 뒤의 ${read.over}쪽은 뺐습니다.` : "",
    ...read.problems,
    skippedNote(read.skipped),
  ].filter(Boolean);
  return (
    <StepDialog stepKey="pages" wide form={false} question={`이 ${chosen.length}쪽을 보고서에 넣을까요?`} sub={notes.join(" ")} onClose={onClose}
      secondary={{ label: "취소", onPress: onClose }} primary={{ label: "다음", disabled: !chosen.length, onPress: () => setPlacing(true) }}>
      <ul className={styles.pages} aria-label="올린 파일의 쪽">
        {ready.pages.map((page, index) => (
          <li key={page.key}>
            <label className={styles.page} data-off={left[page.key] || undefined}>
              <span className={styles.kindThumb} aria-hidden="true">
                <SlideFrame ratio={ready.ratio}><ReportSlide slide={ready.slides[index]} pageNumber={index + 1} mode="view" imageUrls={{ [page.key]: page.url }} /></SlideFrame>
              </span>
              <span className={styles.pageCheck}>
                <input type="checkbox" checked={!left[page.key]} onChange={(event) => { const off = !event.target.checked; setLeft((now) => ({ ...now, [page.key]: off })); }} />
                {index + 1}쪽<span className="sr-only"> {page.name}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </StepDialog>
  );
}
