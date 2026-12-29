"use client";

// 룰렛 한 장: 돌림판, 경품 목록, 안내, 결과. 돌리는 일(서버 추첨)은 부르는 쪽이 하고 여기서는 보이는 것만 맡는다.
// 참가자 휴대폰(HomeShell)과 콘솔 「화면 꾸미기」의 미리보기가 같은 부품을 쓴다.

import type { CSSProperties } from "react";
import { readableInk } from "../../../../lib/attendee-home";
import type { WheelPrize as RoulettePrize, WheelResult as RouletteResult } from "../../../../lib/attendee-wheels";
import { sliceColor, type WheelLook } from "../../../../lib/wheel-look";
import AttendeeStateMessage from "../ui/AttendeeStateMessage";
import styles from "./home.module.css";

const ROULETTE_SPIN_TURNS = 4;

export default function RouletteCard({ name, prizes, look, result, settlingResult, spinning, open, pending = false, waiting, error = null, onSpin, onSettled }: {
  name: string;
  prizes: RoulettePrize[];
  /** 운영자가 정한 모습. null이면 원래 모습이다. */
  look: WheelLook | null;
  result: RouletteResult | null;
  settlingResult: RouletteResult | null;
  spinning: boolean;
  /** 지금 돌릴 수 있는 룰렛이다. */
  open: boolean;
  /** 앞서 보낸 요청의 답을 기다리는 동안에는 버튼을 내지 않는다. */
  pending?: boolean;
  /** 돌릴 수 없을 때 보일 말. */
  waiting: string;
  error?: string | null;
  onSpin: () => void;
  onSettled: () => void;
}) {
  const matchedPrizeIndex = result ? roulettePrizeIndex(prizes, result) : -1;
  return (
    <div className={styles.eticket} style={look?.css as CSSProperties | undefined} data-roulette-look={look ? "" : undefined}>
      <p className={styles.eticketHead}>룰렛</p>
      <h2 className={styles.eticketTitle}>{look?.title || name || "룰렛 이벤트"}</h2>
      {prizes.length ? (
        <>
          <div className={styles.wheelStage}>
            <RouletteWheel
              prizes={prizes}
              colors={look?.colors ?? null}
              button={look?.button || "START"}
              result={result}
              settlingResult={settlingResult}
              spinning={spinning}
              showStart={!result && open && !pending}
              onSpin={onSpin}
              onSettled={onSettled}
            />
          </div>
          <ol className={styles.roulettePrizes} aria-label="룰렛 경품 목록">
            {prizes.map((prize, index) => (
              <li key={prize.id}>
                <span className={styles.roulettePrizeTier}>{roulettePrizeTier(prize, index)}</span>
                <span className={styles.roulettePrizeName}>{prize.label || "상품명 정보 없음"}</span>
              </li>
            ))}
          </ol>
          <p className={styles.rouletteOddsNote}>
            각 섹터는 경품 목록을 보여주는 표시용입니다. 섹터 크기는 당첨 확률을 나타내지 않습니다.
            섹터 안 번호는 경품 목록 번호와 같습니다.
          </p>
        </>
      ) : (
        // With no prizes the line below ("준비 중" or "운영이 종료되었습니다") already says why;
        // saying "not ready" as well contradicted a closed roulette.
        open || result ? <p className={styles.rouletteWaiting} role="status">룰렛 경품이 아직 준비되지 않았습니다.</p> : null
      )}
      {spinning ? (
        <p className={styles.rouletteSpinStatus} role="status">
          {settlingResult ? "룰렛이 멈추고 있습니다." : "서버가 경품을 추첨하고 있습니다."}
        </p>
      ) : null}
      {result ? (
        <div className={styles.rouletteResult} role="status" aria-live="polite">
          <span className={styles.rouletteResultLabel}>{result.noReward === true ? "내 룰렛 결과" : "내 당첨 경품"}</span>
          <strong className={styles.rouletteResultName}>{result.label || "상품 정보 없음"}</strong>
          {result.noReward === true ? (
            <p className={styles.eticketNote}>이 칸은 지급 없음으로 저장되었습니다. 지급되는 경품이 없습니다.</p>
          ) : null}
          {matchedPrizeIndex < 0 ? (
            <p className={styles.rouletteUnmatched}>
              저장된 당첨 결과가 현재 경품 목록과 일치하지 않아 룰렛 섹터는 표시하지 않았습니다.
            </p>
          ) : null}
          {result.noReward === true ? null : (
            <p className={styles.eticketNote}>당첨 결과는 저장되어 다시 방문해도 확인할 수 있습니다. 현장 수령 안내를 확인하세요.</p>
          )}
        </div>
      ) : open ? (
        <p className={styles.eticketNote}>{look?.guide || `${look?.button ? "가운데 버튼을" : "START를"} 누르면 서버가 경품을 추첨합니다. 기회는 한 번입니다.`}</p>
      ) : (
        <p className={styles.rouletteWaiting} role="status">{waiting}</p>
      )}
      {error && !result ? <AttendeeStateMessage kind="error" title={error} className={styles.stateInline} /> : null}
    </div>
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

function rouletteRestingRotation(index: number, count: number): number {
  if (count <= 1) return 0;
  const degreesFromPointer = -((index + 0.5) * (360 / count));
  return ((degreesFromPointer % 360) + 360) % 360;
}

function rouletteSlicePath(index: number, count: number): string {
  const step = 360 / count;
  const start = (-90 + index * step) * Math.PI / 180;
  const end = start + step * Math.PI / 180;
  const radius = 148;
  const x1 = (160 + radius * Math.cos(start)).toFixed(2);
  const y1 = (160 + radius * Math.sin(start)).toFixed(2);
  const x2 = (160 + radius * Math.cos(end)).toFixed(2);
  const y2 = (160 + radius * Math.sin(end)).toFixed(2);
  return `M 160 160 L ${x1} ${y1} A ${radius} ${radius} 0 ${step > 180 ? 1 : 0} 1 ${x2} ${y2} Z`;
}

function rouletteLabelPosition(index: number, count: number): { x: number; y: number } {
  if (count === 1) return { x: 160, y: 76 };
  const centerAngle = -90 + (index + 0.5) * (360 / count);
  const radians = centerAngle * Math.PI / 180;
  // Sector-center anchor only. Glyph orientation is handled in RouletteWheel
  // by counter-rotating each label against the rotor angle, so a bare
  // rotation here would compose with the rotor and tilt the text.
  return {
    x: Number((160 + 103 * Math.cos(radians)).toFixed(2)),
    y: Number((160 + 103 * Math.sin(radians)).toFixed(2)),
  };
}

function RouletteWheel({
  prizes,
  colors,
  button,
  result,
  settlingResult,
  spinning,
  showStart,
  onSpin,
  onSettled,
}: {
  prizes: RoulettePrize[];
  /** 칸을 차례로 칠할 색. null이면 원래 파랑 두 가지다. */
  colors: string[] | null;
  button: string;
  result: RouletteResult | null;
  settlingResult: RouletteResult | null;
  spinning: boolean;
  showStart: boolean;
  onSpin: () => void;
  onSettled: () => void;
}) {
  const settlingIndex = settlingResult ? roulettePrizeIndex(prizes, settlingResult) : -1;
  const resultIndex = result ? roulettePrizeIndex(prizes, result) : -1;
  const rotating = settlingResult !== null && settlingIndex >= 0;
  const rotation = rotating
    ? ROULETTE_SPIN_TURNS * 360 + rouletteRestingRotation(settlingIndex, prizes.length)
    : resultIndex >= 0 ? rouletteRestingRotation(resultIndex, prizes.length) : 0;
  // Counter-rotate glyphs against the rotor so sector numbers read upright
  // on screen at rest (net orientation rotation + labelRotation = 0, hence no
  // 6/9 ambiguity once stopped). While the settle animation runs the numbers
  // necessarily travel with the wheel; nothing is read mid-spin (the status
  // line announces the spin and the saved-result panel + legend carry the
  // authoritative result after it stops). Positions still rotate with their
  // sectors, so sector-legend-server-winner mapping is untouched.

  return (
    <div className={styles.wheelAssembly}>
      <svg
        className={styles.wheelSvg}
        viewBox="0 0 320 320"
        role="img"
        aria-label={result && resultIndex < 0
          ? `등록된 경품 ${prizes.length}개 룰렛입니다. 저장된 당첨 결과와 일치하는 섹터가 없습니다. 경품 목록을 확인하세요.`
          : `등록된 경품 ${prizes.length}개를 동일 크기 섹터로 표시한 룰렛. 섹터 번호는 경품 목록 번호와 같습니다.`}
      >
        <g
          className={`${styles.wheelRotor} ${rotating ? styles.wheelRotorAnimating : ""}`}
          style={{ transform: `rotate(${rotation}deg)` }}
          onTransitionEnd={(event) => {
            if (
              rotating &&
              event.target === event.currentTarget &&
              event.propertyName === "transform"
            ) onSettled();
          }}
        >
          {prizes.map((prize, index) => {
            const position = rouletteLabelPosition(index, prizes.length);
            // The wheel carries only the legend number: full prize names stay
            // verbatim in the numbered legend and the saved-result panel.
            // Numbers are counter-rotated below so they read upright at rest
            // for any prize count; mapping still comes from the sector index.
            const label = String(roulettePrizeTier(prize, index));
            const labelRotation = -rotation;
            const fill = colors ? sliceColor(colors, index, prizes.length) : prizes.length > 1 && index % 2 === 0 ? "var(--ref-wheel-deep)" : "var(--ref-wheel-blue)";
            return (
              <g key={prize.id}>
                {prizes.length === 1 ? (
                  <circle
                    className={`${styles.wheelSlice} ${resultIndex === index ? styles.wheelSliceSelected : ""}`}
                    cx="160"
                    cy="160"
                    r="148"
                    style={{ fill }}
                  />
                ) : (
                  <path
                    className={`${styles.wheelSlice} ${resultIndex === index ? styles.wheelSliceSelected : ""}`}
                    d={rouletteSlicePath(index, prizes.length)}
                    style={{ fill }}
                  />
                )}
                <text
                  className={styles.wheelSectorLabel}
                  x={position.x}
                  y={position.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  style={colors ? { fill: readableInk(fill), stroke: "none" } : undefined}
                  transform={`rotate(${labelRotation} ${position.x} ${position.y})`}
                >
                  {label}
                </text>
              </g>
            );
          })}
          <circle className={styles.wheelHubDisc} cx="160" cy="160" r="45" />
        </g>
        {!result || resultIndex >= 0 ? (
          <path className={styles.wheelPointer} d="M160 38 144 9h32z" />
        ) : null}
      </svg>
      {showStart ? (
        <button
          type="button"
          className={styles.wheelStart}
          disabled={spinning}
          onClick={onSpin}
          aria-label={spinning ? "서버 추첨 결과를 기다리는 중" : `${button} · 서버 추첨 시작`}
          data-long={Array.from(button).length > 5 ? "" : undefined}
        >
          {spinning ? "···" : button}
        </button>
      ) : (
        <span className={styles.wheelHub} aria-hidden="true">LUCKY</span>
      )}
    </div>
  );
}
