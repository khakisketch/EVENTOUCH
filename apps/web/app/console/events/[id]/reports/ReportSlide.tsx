"use client";

import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  BACK_COPY, CANVAS, KINDS, PROGRAM_GROUP, dataSlideFigures, reviewTargets,
  type ReportSlide as SlideData, type SlideImageRef,
} from "../../../../../lib/report-slides.cjs";
import type { SlideImageUrls } from "./use-slide-images";
import styles from "./report-slide.module.css";

const MAI_WHITE = "/report/mai-logo-white.png";
const MAI_ORANGE = "/report/mai-logo-orange.png";

export type SlideMode = "edit" | "view";

export type ReportSlideProps = {
  slide: SlideData;
  slides: SlideData[];
  ratio: string;
  mode: SlideMode;
  pageNumber: number;
  snapshot: unknown;
  imageUrls: SlideImageUrls;
  failedImages?: Record<string, true>;
  onChange?: (next: SlideData) => void;
  /** Edit mode only: controls drawn over an image slot (upload / pick / remove). */
  slotControls?: (slot: number) => ReactNode;
};

/** Scales the fixed logical canvas to the width of its container (print overrides --s in CSS). */
export function SlideFrame({ ratio, children, className }: { ratio: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const canvas = CANVAS[ratio] ?? CANVAS["16:9"];
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => { if (node.clientWidth > 0) setScale(node.clientWidth / canvas.width); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [canvas.width]);
  return (
    <div ref={ref} className={`${styles.frame} ${className ?? ""}`} data-ratio={ratio} data-slide-frame
      style={{ "--s": scale } as CSSProperties}>
      <div className={styles.canvas}>{children}</div>
    </div>
  );
}

type Item = { slot: number; ref: SlideImageRef | null; label?: string; caption?: string };

// Images under the text row (planning PDF p93~101): up to four sit in one row;
// five or more put the first one large and the rest in a two-row grid beside it.
function wideGridFor(count: number): { cols: number; rows: number; big: boolean } {
  if (count <= 4) return { cols: Math.max(count, 1), rows: 1, big: false };
  return { cols: 2 + Math.ceil((count - 1) / 2), rows: 2, big: true };
}

function gridFor(count: number): { cols: number; rows: number; big: boolean } {
  if (count <= 1) return { cols: 1, rows: 1, big: false };
  if (count === 2) return { cols: 2, rows: 1, big: false };
  if (count === 3) return { cols: 3, rows: 1, big: false };
  if (count === 4) return { cols: 2, rows: 2, big: false };
  // One large image plus a grid of the rest.
  return { cols: 4, rows: count - 1 <= 4 ? 2 : 3, big: true };
}

function Section({ title }: { title: string }) {
  const [head, tail] = title.split(" | ");
  return (
    <div className={styles.sectionHead}>
      <i className={styles.sectionBlock} aria-hidden="true" />
      <h3 className={styles.sectionTitle}>{head}{tail ? <> | <em>{tail}</em></> : null}</h3>
    </div>
  );
}

function SubHead({ subtitle, description }: { subtitle: string; description: string }) {
  if (!subtitle) return null;
  return (
    <div className={styles.subHead}>
      <span className={styles.chevron} aria-hidden="true">❯</span>
      <h4 className={styles.subTitle}>{subtitle}</h4>
      <p className={styles.subDesc}>{description}</p>
    </div>
  );
}

type SlideCtx = {
  slide: SlideData;
  def: (typeof KINDS)[string];
  edit: boolean;
  imageUrls: SlideImageUrls;
  failedImages?: Record<string, true>;
  slotControls?: (slot: number) => ReactNode;
  setText: (key: string, value: string) => void;
  setCaption: (index: number, value: string) => void;
  listItems: () => Item[];
};

// Shared through context (not closures) so the inner pieces keep a stable
// component identity and an input never remounts while the operator types.
const Ctx = createContext<SlideCtx | null>(null);
function useSlideCtx(): SlideCtx {
  const value = useContext(Ctx);
  if (!value) throw new Error("slide context missing");
  return value;
}

function Text({ field, className, placeholder }: { field: string; className?: string; placeholder?: string }) {
  const { slide, def, edit, setText } = useSlideCtx();
  const info = def.fields.find((item) => item.key === field);
  const value = slide.texts[field] ?? "";
  if (!edit) return <>{value}</>;
  return info?.box
    ? <textarea className={className ?? styles.field} value={value} maxLength={info.max} placeholder={placeholder} aria-label={info.label}
        onChange={(event) => setText(field, event.target.value)} />
    : <input className={className ?? styles.fieldLine} value={value} maxLength={info?.max} placeholder={placeholder} aria-label={info?.label}
        onChange={(event) => setText(field, event.target.value)} />;
}

function Box({ field, label, tone, grow = 1 }: { field: string; label: string; tone?: "orange"; grow?: number }) {
  return (
    <section className={styles.box} data-grow={grow}>
      <h4 className={styles.boxLabel} data-tone={tone}>{label}</h4>
      <div className={styles.boxBody}><Text field={field} placeholder={`${label}을(를) 입력하세요`} /></div>
    </section>
  );
}

function Slot({ item, fit, square, big }: { item: Item; fit: "cover" | "contain"; square?: boolean; big?: boolean }) {
  const { slide, def, edit, imageUrls, failedImages, slotControls, setCaption } = useSlideCtx();
  const url = item.ref ? imageUrls[item.ref.fileId] : undefined;
  const failed = item.ref ? failedImages?.[item.ref.fileId] : false;
  return (
    <figure className={styles.figure} data-big={big ? 1 : undefined}>
      <div className={styles.imgBox} data-fit={fit} data-square={square ? 1 : undefined}>
        {url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={url} alt={item.caption || item.label || item.ref?.name || "슬라이드 이미지"} />
          : edit || item.ref
            ? <div className={styles.placeholder}>{item.ref ? (failed ? "이미지를 불러오지 못했습니다" : "이미지를 불러오는 중") : (item.label ?? def.images.labels?.[item.slot] ?? "이미지")}</div>
            : null}
        {edit && slotControls ? <div className={styles.slotControls}>{slotControls(item.slot)}</div> : null}
      </div>
      {def.images.captions
        ? edit
          ? <input className={styles.captionInput} value={item.caption ?? ""} maxLength={60} placeholder="이미지 이름" aria-label={`이미지 ${item.slot + 1} 이름`}
              onChange={(event) => setCaption(item.slot, event.target.value)} />
          : item.caption ? <figcaption className={styles.caption}>{item.caption}</figcaption> : null
        : item.label && slide.kind === "prep" ? <figcaption className={styles.caption}>{item.label}</figcaption> : null}
    </figure>
  );
}

function ImageGrid({ fit = "cover", square = false, wide = false }: { fit?: "cover" | "contain"; square?: boolean; wide?: boolean }) {
  const { listItems } = useSlideCtx();
  const list = listItems();
  if (!list.length) return <div className={styles.grid} />;
  const layout = wide ? wideGridFor(list.length) : gridFor(list.length);
  return (
    <div className={styles.grid} data-count={list.length}
      style={{
        gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
        gridTemplateRows: square ? undefined : `repeat(${layout.rows}, minmax(0, 1fr))`,
        alignContent: square ? "center" : undefined,
      }}>
      {list.map((item, index) => <Slot key={item.slot} item={item} fit={fit} square={square} big={layout.big && index === 0} />)}
    </div>
  );
}

export default function ReportSlide(props: ReportSlideProps) {
  const { slide, slides, ratio, mode, pageNumber, snapshot, imageUrls, failedImages, onChange, slotControls } = props;
  void ratio;
  const def = KINDS[slide.kind];
  const edit = mode === "edit" && Boolean(onChange);
  if (!def) return null;

  const setText = (key: string, value: string) => onChange?.({ ...slide, texts: { ...slide.texts, [key]: value } });
  const setCaption = (index: number, value: string) => {
    const captions = [...(slide.captions ?? [])];
    captions[index] = value;
    onChange?.({ ...slide, captions });
  };

  const listItems = (): Item[] => {
    const all: Item[] = slide.images.map((image, slot) => ({
      slot,
      ref: image,
      label: slide.kind === "prep" ? def.images.labels?.[slot] : undefined,
      caption: def.images.captions ? slide.captions?.[slot] ?? "" : undefined,
    }));
    return edit ? all : all.filter((item) => item.ref);
  };
  const items = listItems;
  const ctx: SlideCtx = { slide, def, edit, imageUrls, failedImages, slotControls, setText, setCaption, listItems };
  return <Ctx.Provider value={ctx}><SlideBody {...{ slide, slides, mode, pageNumber, snapshot, onChange, edit, def, items }} /></Ctx.Provider>;
}

type BodyProps = {
  slide: SlideData; slides: SlideData[]; mode: SlideMode; pageNumber: number; snapshot: unknown;
  onChange?: (next: SlideData) => void; edit: boolean; def: (typeof KINDS)[string]; items: () => Item[];
};

function SlideBody({ slide, slides, mode, pageNumber, snapshot, onChange, edit, def, items }: BodyProps) {
  const footer = (
    <footer className={styles.footer}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={MAI_ORANGE} alt="MAI Partners" />
      <span className={styles.footerRight}>
        <span>ⓒ 2026 Mai Partners. All rights Reserved.</span>
        <span className={styles.pageNo}>{pageNumber}</span>
      </span>
    </footer>
  );

  const shell = (body: ReactNode) => (
    <div className={styles.slide} data-mode={mode} data-kind={slide.kind}>
      <Section title={def.section} />
      <SubHead subtitle={def.subtitle} description={def.description} />
      {body}
      {footer}
    </div>
  );

  // Planning PDF layout: 운영내용 and 주요사항 side by side on top, images in a row below.
  const opsAndImages = (fit: "cover" | "contain" = "cover", square = false) => shell(
    <div className={styles.stack}>
      <div className={styles.textRow}>
        <Box field="ops" label="운영내용" />
        <Box field="notes" label="주요사항" tone="orange" />
      </div>
      <div className={styles.imageRow}><ImageGrid fit={fit} square={square} wide /></div>
    </div>,
  );

  switch (slide.kind) {
    case "cover": {
      const logo = items()[0];
      return (
        <div className={styles.slide} data-mode={mode} data-kind="cover" data-tone="orange">
          <div className={styles.coverBody}>
            <div className={styles.coverLogo}>
              {logo && (edit || logo.ref) ? <Slot item={logo} fit="contain" /> : null}
            </div>
            <h2 className={styles.coverTitle}>
              {edit ? <Text field="title" placeholder="행사명" /> : slide.texts.title}
            </h2>
            <p className={styles.coverSub}>결과보고서</p>
            <div className={styles.coverDate}>{edit ? <Text field="date" placeholder="YYYY.MM.DD" /> : slide.texts.date}</div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={styles.coverMai} src={MAI_WHITE} alt="MAI Partners" />
        </div>
      );
    }
    case "back":
      return (
        <div className={styles.slide} data-mode={mode} data-kind="back" data-tone="orange">
          <div className={styles.backBody}>
            <h2 className={styles.backTitle}><b>Thanks</b> for <b>Leading</b></h2>
            <p className={styles.backSub}>{BACK_COPY.subtitle}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={styles.backMai} src={MAI_WHITE} alt="MAI Partners" />
          </div>
        </div>
      );
    case "overview": {
      const rows: Array<[string, string, boolean]> = [
        ["Title", "infoTitle", false], ["Date", "infoDate", false], ["Time", "infoTime", false],
        ["Venue", "infoVenue", false], ["Participant", "infoParticipant", false], ["Program", "infoProgram", true],
      ];
      return shell(
        <div className={styles.overviewMain}>
          <section className={`${styles.box} ${styles.bullets}`} data-grow="1">
            <div className={styles.boxBody}><Text field="bullets" placeholder="· 행사 개요를 입력하세요" /></div>
          </section>
          <div className={styles.infoTable}>
            {rows.map(([label, key]) => (
              <div key={key} style={{ display: "contents" }}>
                <div className={styles.infoKey}>{label}</div>
                <div className={styles.infoValue}><Text field={key} className={key === "infoProgram" ? styles.field : styles.fieldLine} /></div>
              </div>
            ))}
          </div>
        </div>,
      );
    }
    case "keyVisual": {
      const list = items();
      return shell(
        <div className={styles.main}>
          {list.map((item) => (
            <div key={item.slot} className={styles.imageCol} style={{ flex: item.slot === 0 ? 3 : 1.4 }}>
              <div className={styles.grid} style={{ gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "minmax(0, 1fr)" }}>
                <Slot item={item} fit="contain" />
              </div>
            </div>
          ))}
        </div>,
      );
    }
    case "timetable":
      return shell(
        <div className={styles.main}>
          <div className={styles.imageCol}>
            <div className={styles.grid} style={{ gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "minmax(0, 1fr)" }}>
              {items().map((item) => <Slot key={item.slot} item={item} fit="contain" />)}
            </div>
          </div>
        </div>,
      );
    case "space":
      return shell(<div className={styles.main}><div className={styles.imageCol}><ImageGrid square /></div></div>);
    case "prepSetup": {
      const rows = slide.rows ?? [];
      const setRow = (r: number, c: number, value: string) => {
        const next = rows.map((row) => [...row]);
        next[r][c] = value;
        onChange?.({ ...slide, rows: next });
      };
      return shell(
        <div className={styles.stack}>
          <div className={styles.textRow} data-tall="1">
          <div className={styles.col}>
            <div className={styles.setupLine}>
              <span>- 사전 현장 세팅</span>
              <Text field="setupTime" placeholder="세팅 시간" />
            </div>
            <div className={styles.table} style={{ gridTemplateColumns: "92px 1fr" }}>
              {def.table?.header.map((label) => <div key={label} className={styles.th}>{label}</div>)}
              {rows.flatMap((row, r) => row.map((cell, c) => (
                <div key={`${r}-${c}`} className={styles.cell}>
                  {edit
                    ? <input className={styles.fieldLine} style={{ border: 0 }} value={cell} maxLength={300} aria-label={`${def.table?.header[c]} ${r + 1}행`}
                        onChange={(event) => setRow(r, c, event.target.value)} />
                    : cell}
                </div>
              )))}
            </div>
          </div>
          <Box field="notes" label="주요사항" tone="orange" />
          </div>
          <div className={styles.imageRow}><ImageGrid wide /></div>
        </div>,
      );
    }
    case "data": {
      const figures = dataSlideFigures(snapshot);
      const show = (value: number | null, unit = "") => (value === null ? "-" : `${value}${unit}`);
      return shell(
        <div className={styles.dataMain}>
          <div className={styles.col}>
            <Box field="ops" label="운영내용" grow={1} />
            <div>
              <h5 className={styles.panelTitle}>부스(프로그램) 별 이용현황</h5>
              {figures.booths.length
                ? figures.booths.map((booth, index) => (
                  <div key={index} className={styles.boothRow}>
                    <span>{booth.name || "이름 없음"}</span>
                    <span>{show(booth.used)}{booth.capacity !== null ? `/${booth.capacity}` : ""}명</span>
                  </div>))
                : <p className={styles.dim}>기록된 부스가 없습니다.</p>}
            </div>
          </div>
          <div className={styles.col}>
            <div>
              <h5 className={styles.panelTitle}>행사 만족도 평가</h5>
              {figures.satisfaction.map((level) => (
                <div key={level.key} className={styles.satRow}>
                  <span>{level.label}</span>
                  <span className={styles.dots} aria-hidden="true">
                    {[0, 1, 2, 3, 4].map((dot) => <i key={dot} data-on={dot < level.dots ? 1 : undefined} />)}
                  </span>
                  <span className={styles.num}>{show(level.count, "명")}</span>
                </div>
              ))}
            </div>
            <div>
              <h5 className={styles.panelTitle}>참가자 통계</h5>
              <div className={styles.stats}>
                {figures.stats.map((stat) => (
                  <div key={stat.label} className={styles.stat}><b>{show(stat.value, "명")}</b><span>{stat.label}</span></div>
                ))}
              </div>
            </div>
          </div>
        </div>,
      );
    }
    case "review": {
      const targets = reviewTargets(slides);
      const rows = slide.reviewRows ?? {};
      const setCell = (id: string, c: number, value: string) => {
        const row: [string, string] = [...(rows[id] ?? ["", ""])] as [string, string];
        row[c] = value;
        onChange?.({ ...slide, reviewRows: { ...rows, [id]: row } });
      };
      const header = def.review?.header ?? [];
      return shell(
        <div className={styles.main} style={{ flexDirection: "column", gap: 14 }}>
          <section className={styles.box} data-grow="1">
            <div className={styles.boxBody}><Text field="summary" placeholder="행사 전반에 대한 총평을 입력하세요" /></div>
          </section>
          <div>
            <h5 className={styles.panelTitle}>부분별 평가</h5>
            <div className={styles.table} style={{ gridTemplateColumns: "190px 1fr 1fr" }}>
              {header.map((label) => <div key={label} className={styles.th}>{label}</div>)}
              {targets.flatMap((target) => [
                <div key={`${target.id}-k`} className={styles.cell} data-fixed="1">{target.label}</div>,
                ...[0, 1].map((c) => (
                  <div key={`${target.id}-${c}`} className={styles.cell}>
                    {edit
                      ? <input className={styles.fieldLine} style={{ border: 0 }} value={rows[target.id]?.[c] ?? ""} maxLength={300} aria-label={`${target.label} ${header[c + 1]}`}
                          onChange={(event) => setCell(target.id, c, event.target.value)} />
                      : rows[target.id]?.[c] ?? ""}
                  </div>
                )),
              ])}
            </div>
          </div>
        </div>,
      );
    }
    case "stage": case "booth": case "direction": case "prep": case "arrival": case "program": case "awards":
      return opsAndImages();
    default:
      return shell(<div className={styles.main} />);
  }
}

export { PROGRAM_GROUP };
