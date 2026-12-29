"use client";

// 룰렛 하나의 몸통(소유자 2026-12-29 시안): 돌림판, 그 아래 한 줄, 화면 아래쪽 버튼 하나. 제목은 위쪽 한 줄(AttendeeTopBar)이 말하고 바탕과 글자색은
// 화면 전체에 입힌다(lib/wheel-look.ts wheelScreen). 돌리는 일(서버 추첨)은 부르는 쪽이 하고 여기서는 보이는 것만 맡는다.
// 참가자 휴대폰(HomeShell)과 콘솔 「화면 꾸미기」의 미리보기가 같은 부품을 쓴다.

import type { ReactNode } from "react";
import type { WheelPrize as RoulettePrize, WheelResult as RouletteResult } from "../../../../lib/attendee-wheels";
import { WHEEL, type WheelLook } from "../../../../lib/wheel-look";
import { wheelNames, type WheelNames } from "../../../../lib/wheel-names";
import { wheelRest } from "../../../../lib/wheel-turn";
import AttendeeStateMessage from "../ui/AttendeeStateMessage";
import BottomAction from "../ui/BottomAction";
import WheelFace, { wheelNumber } from "./WheelFace";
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
            <li key={prize.id}><b>{wheelNumber(prize, index)}</b><span>{prize.label || "이름 없는 경품"}</span></li>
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
    ? ROULETTE_SPIN_TURNS * 360 + wheelRest(settlingIndex, prizes.length)
    : resultIndex >= 0 ? wheelRest(resultIndex, prizes.length) : 0;

  return (
    <WheelFace
      className={styles.wheel} prizes={prizes} names={names} colors={colors} rest={rotation}
      label={names ? `경품 룰렛: ${prizes.map((prize) => prize.label).join(", ")}` : `경품 ${prizes.length}개 룰렛. 칸의 번호는 경품 목록의 번호입니다.`}
      // 돌린 뒤에 운영자가 경품을 고쳐 내 결과가 돌림판에 없으면 화살표를 그리지 않는다: 다른 경품을 가리키게 된다.
      pointing={!result || resultIndex >= 0}
      rotor={{
        className: rotating ? styles.wheelRotorAnimating : undefined,
        style: { transform: `rotate(${rotation}deg)` },
        onTransitionEnd: (event) => {
          if (rotating && event.target === event.currentTarget && event.propertyName === "transform") onSettled();
        },
      }}
    />
  );
}
