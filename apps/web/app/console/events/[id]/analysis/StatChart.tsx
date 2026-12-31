"use client";

// 신청·입장 막대(시안 18). stats-model이 센 값을 그대로 그린다.
// 숫자를 모든 막대 위에 적을 수 있으면 적고, 칸이 좁으면 대신 눈금을 그린다. 마우스를 올리거나 초점을 두면 그 칸의 숫자가 뜨고, 누르면 그 기간만 본다.

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { niceTop, type StatColumn } from "./stats-model";
import styles from "./stats.module.css";

/** 12px 굵은 숫자 한 글자와 아래 글 한 칸의 폭, 막대의 가장 큰 폭. */
const DIGIT = 7.7;
const TICK = 42;
const BAR = 22;
/** 눈금 숫자가 차지하는 왼쪽 자리(stats.module.css의 .chart[data-scale]과 같다). */
const SCALE = 40;
const count = (value: number) => value.toLocaleString("ko-KR");
const widthOf = (value: number) => count(value).length * DIGIT;

export default function StatChart({ title, columns, onOpen, openHint }: {
  title: string; columns: readonly StatColumn[]; onOpen: (column: StatColumn) => void; /** 누르면 어떻게 되는지(「시간대별로 보기」). */ openHint: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  /** 화살표로 옮겨 다니는 자리. 처음에는 마지막 칸(가장 가까운 날)이다. */
  const [stop, setStop] = useState(-1);
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setWidth(node.getBoundingClientRect().width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const roomy = columns.every((column) => [column.applications, column.entered].reduce((sum, value) => sum + (value ? widthOf(value) + 4 : 0), 0) <= width / columns.length);
  const slot = (roomy ? width : width - SCALE) / columns.length;
  const bar = Math.max(2, Math.min(BAR, slot * 0.4));
  const most = Math.max(1, ...columns.map((column) => Math.max(column.applications, column.entered)));
  const top = roomy ? most : niceTop(most);
  const lines = roomy ? [] : (top <= 4 ? Array.from({ length: top + 1 }, (_, index) => index) : [0, top / 4, top / 2, (top * 3) / 4, top].filter(Number.isInteger));
  const every = Math.max(1, Math.ceil(TICK / Math.max(1, slot)));
  const home = stop >= 0 && stop < columns.length ? stop : columns.length - 1;
  const shown = active !== null ? columns[active] : undefined;

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = event.key === "ArrowRight" ? home + 1 : event.key === "ArrowLeft" ? home - 1 : event.key === "Home" ? 0 : event.key === "End" ? columns.length - 1 : null;
    if (next === null || !columns[next]) return;
    event.preventDefault();
    setStop(next);
    box.current?.querySelectorAll<HTMLElement>("[data-stat-column]")[next]?.focus();
  };

  return (
    <div className={styles.chart} ref={box} data-scale={roomy ? undefined : ""} data-ready={width > 0 || undefined}>
      {lines.length ? <div className={styles.lines} aria-hidden="true">{lines.map((line) => <span key={line} style={{ "--at": line / top } as CSSProperties}><i>{count(line)}</i></span>)}</div> : null}
      <div className={styles.columns} role="group" aria-label={title} onKeyDown={move} onPointerLeave={() => setActive(null)}>
        {columns.map((column, index) => {
          const said = `${column.name} 신청 ${count(column.applications)}명, 입장 ${count(column.entered)}명`;
          const look = {
            className: styles.column, "data-stat-column": column.key, "data-active": active === index || undefined,
            onPointerEnter: (event: PointerEvent) => { if (event.pointerType !== "touch") setActive(index); },
          };
          // 막대 위 숫자와 아래 날짜는 그림이다(글자는 CSS가 적는다). 버튼의 이름은 aria-label 하나로 말한다.
          const inside = (
            <>
              <span className={styles.bars} aria-hidden="true">
                {(["applications", "entered"] as const).map((key) => (column[key] ? (
                  <span key={key} className={styles.one} data-bar={key} data-wide={widthOf(column[key]) > bar || undefined} style={{ inlineSize: bar }}>
                    {roomy ? <em data-word={count(column[key])} /> : null}
                    <i style={{ "--at": column[key] / top } as CSSProperties} />
                  </span>
                ) : null))}
              </span>
              {/* 칸이 좁으면 마지막 날부터 띄엄띄엄 적는다. */}
              <span className={styles.tick} aria-hidden="true">{(columns.length - 1 - index) % every === 0 ? <span data-word={column.tick} /> : null}</span>
            </>
          );
          return column.span ? (
            <button key={column.key} type="button" {...look} aria-label={`${said}, ${openHint}`} tabIndex={index === home ? 0 : -1} onFocus={() => { setActive(index); setStop(index); }} onBlur={() => setActive(null)} onClick={() => onOpen(column)}>{inside}</button>
          ) : <div key={column.key} {...look} role="img" aria-label={said}>{inside}</div>;
        })}
      </div>
      {shown && active !== null ? (
        // 막대나 위의 버튼을 가리지 않게, 칸의 빈 쪽 옆에 띄운다.
        <div className={styles.tip} aria-hidden="true" data-side={active >= columns.length / 2 ? "before" : "after"} style={{ "--begin": active / columns.length, "--end": (active + 1) / columns.length } as CSSProperties}>
          <span>{shown.name}</span>
          <span data-bar="applications"><b>{count(shown.applications)}명</b>신청</span>
          <span data-bar="entered"><b>{count(shown.entered)}명</b>입장</span>
        </div>
      ) : null}
    </div>
  );
}
