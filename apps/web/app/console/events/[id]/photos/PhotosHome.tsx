"use client";

// 현장 사진(시안 17): 우리가 찍은 사진을 구역별로 올린다. 올리면 작성 중인 보고서의 그 구역 슬라이드에도 들어간다.

import { useRef, useState, type DragEvent } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { DownloadIcon, ImageIcon, UploadIcon } from "../../../console-ui/ConsoleIcons";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import RowMenu, { type RowMenuItem } from "../../../console-ui/RowMenu";
import PageNotices from "../PageNotices";
import { eventFileUrl, saveFile, saveZip } from "../event-files";
import { useBoardData, type BoardData } from "../live-board/use-board-data";
import { useMore } from "../use-more";
import PhotoSteps, { type PhotoAt } from "./PhotoSteps";
import UploadSteps, { type UploadAt } from "./UploadSteps";
import { SECTIONS, countWords, fieldFactsOf, fieldWords, firstSection, photosIn, sectionName, type FieldPhoto, type Section } from "./photo-model";
import styles from "./photos.module.css";

const POLL_MS = 60000;
/** 한 번에 그리는 수. 사진이 수백 장이어도 화면이 무거워지지 않는다. */
const PAGE = 24;

export default function PhotosHome({ eventId }: { eventId: string }) {
  const { state, reload, stale } = useBoardData(eventId, "현장 사진을 불러오지 못했습니다.", POLL_MS);
  if (state.kind === "ready") return <Ready key={eventId} eventId={eventId} data={state} stale={stale} reload={reload} />;
  return (
    <ConsolePage pageId="photos" eventId={eventId}>
      {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="cards" message="현장 사진을 불러오고 있습니다." /> : <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={reload} />}
    </ConsolePage>
  );
}

function Ready({ eventId, data, stale, reload }: { eventId: string; data: Extract<BoardData, { kind: "ready" }>; stale: boolean; reload: () => void }) {
  const { model, event, workspace } = data;
  const facts = fieldFactsOf(event, workspace);
  const [section, setSection] = useState<Section>(() => firstSection(facts));
  const shown = useMore(PAGE);
  const [at, setAt] = useState<PhotoAt | null>(null);
  const [upload, setUpload] = useState<UploadAt | null>(null);
  const [over, setOver] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const [done, setDone] = useState("");
  const [problem, setProblem] = useState("");
  const [packing, setPacking] = useState(false);

  const archived = facts.stage === "ARCHIVED";
  const canEdit = !archived && canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, "evidence.photo.add");
  const photos = photosIn(facts, section);
  const name = sectionName(section);

  const clear = () => { setDone(""); setProblem(""); };
  const ask = (next: PhotoAt) => { clear(); setAt(next); };
  const start = (next: UploadAt) => { clear(); setUpload(next); };
  const pick = (next: Section) => { setSection(next); shown.reset(); };
  const pack = async () => {
    if (packing) return;
    setPacking(true);
    clear();
    const error = await saveZip(`/api/events/${encodeURIComponent(eventId)}/evidence-photos.zip?section=${section}`);
    setPacking(false);
    if (error) setProblem(error); else setDone(`「${name}」 사진 ${photos.length.toLocaleString("ko-KR")}장을 내려받고 있습니다.`);
  };
  const drop = canEdit ? {
    onDragOver: (moved: DragEvent) => { if (!moved.dataTransfer.types.includes("Files")) return; moved.preventDefault(); moved.dataTransfer.dropEffect = "copy"; setOver(true); },
    onDragLeave: (moved: DragEvent) => { if (!moved.currentTarget.contains(moved.relatedTarget as Node | null)) setOver(false); },
    onDrop: (moved: DragEvent) => { moved.preventDefault(); setOver(false); const files = [...moved.dataTransfer.files]; if (files.length) start({ section, files }); },
  } : {};

  const menu = (photo: FieldPhoto): RowMenuItem[] => [
    { key: "look", label: "크게 보기", onSelect: () => ask({ do: "look", id: photo.id }) },
    { key: "save", label: "내려받기", onSelect: () => saveFile(eventFileUrl(eventId, photo.fileId), photo.fileName) },
    ...(canEdit ? [
      { key: "move", label: "다른 구역으로 옮기기", onSelect: () => ask({ do: "move", id: photo.id }) },
      { key: "remove", label: "지우기", danger: true, onSelect: () => ask({ do: "remove", id: photo.id }) },
    ] : []),
  ];

  return (
    <ConsolePage pageId="photos" eventId={eventId} description={fieldWords(facts)}
      headerActions={canEdit ? <ProductButton type="button" variant="primary" icon={<UploadIcon />} aria-haspopup="dialog" onClick={() => start({ section: null, files: [] })} data-photo-upload="">사진 올리기</ProductButton> : undefined}>
      <PageNotices done={done} problem={problem} onClear={clear} stale={stale} onReload={reload} archived={archived} locked={!canEdit && "사진을 올리거나 옮기려면"} />
      <div className={styles.page}>
        <div className={styles.sections} role="group" aria-label="구역" data-none={facts.photos.length ? undefined : ""}>
          {SECTIONS.map(({ key, name: title }) => {
            const held = photosIn(facts, key).length;
            return <button key={key} type="button" aria-pressed={key === section} data-section={key} onClick={() => pick(key)}><span>{title}</span><b data-empty={held ? undefined : ""}>{countWords(held)}</b></button>;
          })}
        </div>
        <input ref={field} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" aria-label={`${name}에 올릴 사진 고르기`}
          onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) start({ section, files }); }} />
        <section className={styles.block} aria-labelledby="field-photos-title" data-over={over || undefined} {...drop}>
          <div className={styles.head}>
            <h2 id="field-photos-title">{name}</h2>
            {photos.length > 1 ? <ProductButton type="button" variant="ghost" icon={<DownloadIcon />} busy={packing} onClick={() => void pack()}>모두 내려받기</ProductButton> : null}
          </div>
          {photos.length ? (
            <ul ref={shown.list} className={styles.grid} aria-label={`${name} 사진 ${photos.length}장`}>
              {photos.slice(0, shown.limit).map((photo, index) => (
                <li key={photo.id} data-photo={photo.id}>
                  <button type="button" className={styles.thumb} aria-haspopup="dialog" aria-label={`${name} ${index + 1}번째 사진 크게 보기`} onClick={() => ask({ do: "look", id: photo.id })}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={eventFileUrl(eventId, photo.fileId)} alt="" loading="lazy" decoding="async" />
                  </button>
                  <RowMenu className={styles.more} name={`${name} ${index + 1}번째 사진`} items={menu(photo)} />
                </li>
              ))}
            </ul>
          ) : <ConsoleEmptyState icon={<ImageIcon />} title="이 구역에는 아직 사진이 없습니다" description={canEdit ? "여기를 눌러 사진을 고르거나 끌어 놓으세요." : undefined} onPress={canEdit ? () => field.current?.click() : undefined} />}
          {photos.length > shown.limit ? <ProductButton type="button" variant="secondary" className={styles.next} onClick={shown.more}>{`${(photos.length - shown.limit).toLocaleString("ko-KR")}장 더 보기`}</ProductButton> : null}
        </section>
      </div>
      {upload ? <UploadSteps eventId={eventId} facts={facts} start={upload} onClose={() => setUpload(null)} onChanged={reload} onDone={(text, where) => { setDone(text); pick(where); }} /> : null}
      {at ? <PhotoSteps eventId={eventId} facts={facts} at={at} setAt={setAt} onChanged={reload} onDone={setDone} /> : null}
    </ConsolePage>
  );
}
