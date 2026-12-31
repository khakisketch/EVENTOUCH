"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import WheelFace, { wheelNumber } from "../../event/[slug]/home/WheelFace";
import { readableInk } from "../../../lib/attendee-home";
import { stageWheelNow, stageWheelWords, TOLD_MS, type StageWheel } from "../../../lib/stage-wheel";
import { WHEEL, type WheelLook } from "../../../lib/wheel-look";
import { STAGE_NAME_SIZES, wheelNames, type WheelNames } from "../../../lib/wheel-names";
import { wheelFree, wheelGlide } from "../../../lib/wheel-turn";
import type { BoardPress } from "../../../lib/screen-press";
import Confetti from "./Confetti";
import JoinCard from "./JoinCard";
import styles from "./wheel-scene.module.css";

// TV의 룰렛 장면(소유자 2026-12-30): 휴대폰과 같은 돌림판을 크게 그리고, 그 TV 앞에서 「돌리기」나 스페이스로 바로 돌린다.
// 무엇이 나오는지는 서버가 정한다. 화면은 누른 순간부터 돌다가 서버가 알려 준 시각(last.landMs)에 그 칸에서 멈추므로, 같은 룰렛을 띄운 TV가 함께 멈춘다.

/** 누른 것이 되지 않았을 때 제자리로 돌아가는 시간. */
const BACK_MS = 1200;

function useWheelTurn({ rest, landMs, free, still, clock }: { rest: number; landMs: number; /** 누른 뒤 서버의 답을 기다리는 동안. */ free: boolean; still: boolean; clock: () => number }) {
  const rotor = useRef<SVGGElement>(null);
  const angle = useRef<number | null>(null);
  useLayoutEffect(() => {
    const put = (value: number) => {
      angle.current = value;
      if (rotor.current) rotor.current.style.transform = `rotate(${value}deg)`;
    };
    const from = (angle.current ?? rest) % 360, left = landMs - clock();
    const span = free ? Infinity : left > 0 ? left : BACK_MS;
    if (still || (!free && left <= 0 && Math.abs(from - rest) < 0.01)) { put(rest); return; }
    const path = free ? (elapsed: number) => wheelFree(from, elapsed) : wheelGlide(from, rest, span);
    const started = performance.now();
    let frame = requestAnimationFrame(function turn() {
      const elapsed = performance.now() - started;
      put(path(elapsed));
      if (elapsed < span) frame = requestAnimationFrame(turn);
    });
    return () => cancelAnimationFrame(frame);
  }, [rest, landMs, free, still, clock]);
  return rotor;
}

/** 칸에 적을 이름. 들어가지 않으면 null이고, 칸에는 번호를 적고 옆에 목록을 둔다. */
export const stageNames = (wheel: StageWheel): WheelNames | null => wheelNames(wheel.prizes.map((prize) => prize.label), STAGE_NAME_SIZES);

export default function WheelScene({ wheel, names, title, kicker, guide, look, ink, play, still, clock, slug, publicBase }: {
  wheel: StageWheel;
  names: WheelNames | null;
  title: string;
  /** 행사 전체의 꾸미기 제목. */ kicker: string;
  /** 운영자가 적은 안내 한 줄. */ guide: string;
  /** 이 룰렛의 꾸미기(칸 색, 버튼 글). */ look: WheelLook | null;
  /** 이 장면의 글자색. 버튼은 이 색으로 채운다. */ ink: string;
  /** 이 TV에서 돌릴 수 있으면 누르기, 콘솔의 미리보기면 "picture", 휴대폰으로만 돌리는 행사 대형 화면이면 null이다. */ play: BoardPress | "picture" | null;
  /** 움직임을 줄인 화면. */ still: boolean;
  /** 서버 시각(ms). */ clock: () => number;
  slug: string;
  publicBase: string | null;
}) {
  const { prizes } = wheel, now = clock();
  const { at, landMs, landing, told, rest } = stageWheelNow(wheel, now, still);
  const free = play !== null && play !== "picture" && play.pending === "wheel";
  const rotor = useWheelTurn({ rest, landMs, free, still, clock });

  // 멈추는 순간과 결과를 거두는 순간에 다시 그린다(시계가 뒤로 가서 일찍 깨면 beat가 남은 만큼 다시 기다리게 한다). 이 화면이 멈추는 것을 본 결과에만 색종이가 떨어진다.
  const [seen, setSeen] = useState(0);
  const [beat, redraw] = useState(0);
  const telling = !free && told;
  useEffect(() => {
    const next = landing ? landMs : telling ? landMs + TOLD_MS : 0;
    if (!next) return;
    const timer = window.setTimeout(() => { if (landing) setSeen(landMs); redraw((count) => count + 1); }, Math.max(0, next - clock()) + 1);
    return () => window.clearTimeout(timer);
  }, [landing, telling, landMs, clock, beat]);

  const spinning = free || landing;
  const won = telling ? prizes[at] : null;
  const words = stageWheelWords(wheel, now);
  const line = words || guide || (play === null ? "휴대폰에서 룰렛을 돌려 보세요" : "");
  const button = spinning ? "돌아가는 중" : look?.button || "돌리기";
  const [columns, tall] = [prizes.length > 10 ? 2 : 1, prizes.length > 4 ? 2 : 1];
  const tones = { "--wheel-ink": ink, "--wheel-on-ink": readableInk(ink) } as CSSProperties;
  return (
    <>
      {/* 결과는 제목이 있던 자리에 크게 나온다: 다른 것은 움직이지 않는다. */}
      <article className={`display-frame ${styles.head}`} data-told={won ? "" : undefined} style={tones}>
        <div className={styles.intro}>
          {kicker ? <p className={styles.kicker} data-live-title="true">{kicker}</p> : null}
          <span className="display-live">{wheel.open || spinning ? "참여하는 중" : wheel.ended ? "끝남" : "준비 중"}</span>
          <h2>{title}</h2>
          {line ? <p className={styles.line} data-wheel-line="">{line}</p> : null}
        </div>
        <div className={styles.result} role="status" data-wheel-result="">
          {won ? (won.noReward ? <p className={styles.prize}>아쉽지만 다음 기회에</p> : (
            <>
              <p className={styles.cheer}>축하합니다!</p>
              <p className={styles.prize} data-long={Array.from(won.label).length > 12 ? "" : undefined}>{won.label}</p>
            </>
          )) : null}
        </div>
      </article>
      <div className={styles.wheel} style={{ "--wheel-pin": look?.css["--wheel-pin"] ?? WHEEL[0] } as CSSProperties}>
        <WheelFace
          className={styles.face} prizes={prizes} names={names} colors={look?.colors ?? WHEEL} rest={rest} rotor={{ ref: rotor }}
          label={names ? `경품 룰렛: ${prizes.map((prize) => prize.label).join(", ")}` : `경품 ${prizes.length}개 룰렛. 칸의 번호는 경품 목록의 번호입니다.`}
        />
      </div>
      {names ? null : (
        <div className={styles.list} style={{ "--rows": Math.ceil(prizes.length / columns), "--columns": columns, "--rows-tall": Math.ceil(prizes.length / tall), "--columns-tall": tall } as CSSProperties}>
          <ol aria-label="룰렛 경품 목록">
            {prizes.map((prize, index) => <li key={prize.id}><b>{wheelNumber(prize, index)}</b><span>{prize.label}</span></li>)}
          </ol>
        </div>
      )}
      <div className={styles.foot} style={tones}>
        {play === null || !(wheel.open || spinning) ? null : play === "picture" ? <span className={styles.button} aria-hidden="true">{button}</span> : (
          <button type="button" className={styles.button} data-screen-press="" aria-keyshortcuts="Space" disabled={spinning || play.held || play.offer !== "wheel"} onClick={play.press}>{button}</button>
        )}
        {/* 끝났거나 다 나간 룰렛에서는 참여하라고 하지 않는다. */}
        {wheel.ended && !spinning ? null : <div className={styles.join}><JoinCard slug={slug} publicBase={publicBase} /></div>}
      </div>
      {won && !won.noReward && seen === landMs ? <Confetti key={landMs} /> : null}
    </>
  );
}
