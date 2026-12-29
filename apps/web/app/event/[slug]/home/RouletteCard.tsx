"use client";

// 룰렛 하나의 몸통(소유자 2026-12-29 시안): 돌림판, 그 아래 한 줄, 화면 아래쪽 버튼 하나. 제목은 위쪽 한 줄(AttendeeTopBar)이 말하고 바탕과 글자색은
// 화면 전체에 입힌다(lib/wheel-look.ts wheelScreen). 돌리는 일(서버 추첨)은 부르는 쪽이 하고 여기서는 보이는 것만 맡는다.
// 참가자 휴대폰(HomeShell)과 콘솔 「화면 꾸미기」의 미리보기가 같은 부품을 쓴다.

import type { ReactNode } from "react";
import { readableInk } from "../../../../lib/attendee-home";
import type { WheelPrize as RoulettePrize, WheelResult as RouletteResult } from "../../../../lib/attendee-wheels";
import { WHEEL, sliceColor, type WheelLook } from "../../../../lib/wheel-look";
import { NAME_LINE, WHEEL_HUB, WHEEL_RIM, wheelNames, type WheelNames } from "../../../../lib/wheel-names";
import AttendeeStateMessage from "../ui/AttendeeStateMessage";
import BottomAction from "../ui/BottomAction";
import styles from "./home.module.css";

const ROULETTE_SPIN_TURNS = 4;

export default function RouletteCard({ prizes, look, result, resultNote, settlingResult, spinning, open, pending = false, waiting, error = null, placement, children, onSpin, onSettled }: {
  prizes: RoulettePrize[];
  /** 운영자가 정한 모습. null이면 원래 모습이다. */
  look: WheelLook | null;
  result: RouletteResult | null;
  /** 결과 아래 한 줄: 경품을 어떻게 받는지, 받았는지. */
  resultNote?: string;
  settlingResult: RouletteResult | null;
  spinning: boolean;
  /** 지금 돌릴 수 있는 룰렛이다. */
  open: boolean;
  /** 앞서 보낸 요청의 답을 기다리는 동안에는 버튼을 내지 않는다. */
  pending?: boolean;
  /** 돌릴 수 없을 때 보일 말. */
  waiting: string;
  error?: string | null;
  /** 콘솔의 휴대폰 그림 속에서는 버튼이 화면이 아니라 그림의 아래에 붙는다. */
  placement?: "inside";
  /** 버튼 위에 이어지는 것(다른 이벤트에서 받은 내 경품). */
  children?: ReactNode;
  onSpin: () => void;
  onSettled: () => void;
}) {
  const names = wheelNames(prizes.map((prize) => prize.label));
  const canSpin = open && !pending;
  return (
    <>
      {prizes.length ? <RouletteWheel prizes={prizes} names={names} colors={look?.colors ?? WHEEL} result={result} settlingResult={settlingResult} onSettled={onSettled} /> : null}
      <div className={styles.wheelWords} role="status">
        {result ? (
          <>
            <p>내 결과 · <strong>{result.label || "이름 없는 경품"}</strong></p>
            {resultNote ? <p className={styles.wheelNote}>{resultNote}</p> : null}
          </>
        ) : (
          <>
            <p>{open ? look?.guide || "한 번 돌릴 수 있습니다." : waiting}</p>
            {prizes.length > 1 ? <p className={styles.wheelNote}>칸의 크기는 당첨 확률과 관계없습니다.</p> : null}
            {spinning ? <p className={styles.visuallyHidden}>돌림판이 돌아가고 있습니다.</p> : null}
          </>
        )}
      </div>
      {error && !result ? <AttendeeStateMessage kind="error" title={error} /> : null}
      {names || !prizes.length ? null : (
        <ol className={styles.wheelPrizes} aria-label="룰렛 경품 목록">
          {prizes.map((prize, index) => (
            <li key={prize.id}><b>{roulettePrizeTier(prize, index)}</b><span>{prize.label || "이름 없는 경품"}</span></li>
          ))}
        </ol>
      )}
      {children}
      {result || spinning || canSpin ? (
        <div className={styles.wheelAction}>
          <BottomAction label="룰렛 돌리기" placement={placement} primary={{ label: result ? "이미 돌렸습니다" : spinning ? "돌아가는 중" : look?.button || "돌리기", disabled: result !== null || spinning, onClick: onSpin }} />
        </div>
      ) : null}
    </>
  );
}

export function roulettePrizeIndex(prizes: RoulettePrize[], result: RouletteResult): number {
  if (!Number.isInteger(result.tier) || result.tier < 1) return -1;
  const hasTierMetadata = prizes.some((prize) => Number.isInteger(prize.tier) && prize.tier > 0);
  const index = hasTierMetadata
    ? prizes.findIndex((prize) => prize.tier === result.tier)
    : result.tier - 1;
  const configuredLabel = prizes[index]?.label;
  return configuredLabel?.trim() && configuredLabel === result.label ? index : -1;
}

function roulettePrizeTier(prize: RoulettePrize, index: number): number {
  return Number.isInteger(prize.tier) && prize.tier > 0 ? prize.tier : index + 1;
}

/** 첫 칸의 가운데가 맨 위다. 이만큼 돌리면 그 칸이 화살표 아래에 온다. */
function rouletteRestingRotation(index: number, count: number): number {
  return (360 - index * (360 / count)) % 360;
}

const point = (degrees: number, radius: number) => {
  const radians = (degrees - 90) * Math.PI / 180;
  return { x: Number((160 + radius * Math.cos(radians)).toFixed(2)), y: Number((160 + radius * Math.sin(radians)).toFixed(2)) };
};

function rouletteSlicePath(index: number, count: number): string {
  const step = 360 / count;
  const [from, to] = [point((index - 0.5) * step, WHEEL_RIM), point((index + 0.5) * step, WHEEL_RIM)];
  return `M160 160 L${from.x} ${from.y} A${WHEEL_RIM} ${WHEEL_RIM} 0 ${step > 180 ? 1 : 0} 1 ${to.x} ${to.y}Z`;
}

function RouletteWheel({ prizes, names, colors, result, settlingResult, onSettled }: {
  prizes: RoulettePrize[];
  /** 칸 안에 적을 이름. 들어가지 않으면 null이고 번호를 적는다. */
  names: WheelNames | null;
  colors: readonly string[];
  result: RouletteResult | null;
  settlingResult: RouletteResult | null;
  onSettled: () => void;
}) {
  const settlingIndex = settlingResult ? roulettePrizeIndex(prizes, settlingResult) : -1;
  const resultIndex = result ? roulettePrizeIndex(prizes, result) : -1;
  const rotating = settlingIndex >= 0;
  const rotation = rotating
    ? ROULETTE_SPIN_TURNS * 360 + rouletteRestingRotation(settlingIndex, prizes.length)
    : resultIndex >= 0 ? rouletteRestingRotation(resultIndex, prizes.length) : 0;

  return (
    <svg
      className={styles.wheel}
      viewBox="0 0 320 320"
      role="img"
      aria-label={names ? `경품 룰렛: ${prizes.map((prize) => prize.label).join(", ")}` : `경품 ${prizes.length}개 룰렛. 칸의 번호는 경품 목록의 번호입니다.`}
    >
      <circle className={styles.wheelFrame} cx="160" cy="160" r={WHEEL_RIM + 8} />
      <g
        className={`${styles.wheelRotor} ${rotating ? styles.wheelRotorAnimating : ""}`}
        style={{ transform: `rotate(${rotation}deg)` }}
        data-wheel-rotor=""
        onTransitionEnd={(event) => {
          if (rotating && event.target === event.currentTarget && event.propertyName === "transform") onSettled();
        }}
      >
        {prizes.map((prize, index) => {
          const fill = sliceColor(colors, index, prizes.length), turn = index * (360 / prizes.length);
          const number = point(turn, 108);
          return (
            <g key={prize.id} data-wheel-slice="">
              {prizes.length === 1
                ? <circle cx="160" cy="160" r={WHEEL_RIM} fill={fill} />
                : <path className={styles.wheelSlice} d={rouletteSlicePath(index, prizes.length)} fill={fill} />}
              {names ? (
                // 이름은 칸과 함께 돈다: 멈추면 화살표 아래의 이름이 똑바로 선다.
                <text className={styles.wheelName} fontSize={names.size} fill={readableInk(fill)} transform={`rotate(${turn} 160 160)`}>
                  {names.lines[index].map((line, row, rows) => (
                    <tspan key={row} x="160" y={Number((160 - names.radius + ((row - (rows.length - 1) / 2) * NAME_LINE + 0.35) * names.size).toFixed(2))}>{line}</tspan>
                  ))}
                </text>
              ) : (
                // 번호는 멈췄을 때 모두 똑바로 선다: 거꾸로 선 6과 9는 헷갈린다.
                <text className={styles.wheelName} fontSize="20" fill={readableInk(fill)} x={number.x} y={number.y} dy="0.35em" transform={`rotate(${-rotation} ${number.x} ${number.y})`}>{roulettePrizeTier(prize, index)}</text>
              )}
            </g>
          );
        })}
        <circle className={styles.wheelFrame} cx="160" cy="160" r={WHEEL_HUB} />
      </g>
      {/* 돌린 뒤에 운영자가 경품을 고쳐 내 결과가 돌림판에 없으면 화살표를 그리지 않는다: 다른 경품을 가리키게 된다. */}
      {!result || resultIndex >= 0 ? <path className={styles.wheelPin} d="M160 17.5 144.5 -11.5h31z" /> : null}
    </svg>
  );
}
