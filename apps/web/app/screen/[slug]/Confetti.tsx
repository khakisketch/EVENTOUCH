import type { CSSProperties } from "react";
import drawStyles from "./draw-stage.module.css";

const PIECES = 28;

/** 당첨을 알리는 색종이. 추첨의 이름이 나올 때와 TV의 룰렛이 경품에서 멈출 때 한 번 떨어진다. 움직임을 줄인 화면에서는 나오지 않는다. */
export default function Confetti() {
  return (
    <div className={drawStyles.confetti} aria-hidden="true">
      {Array.from({ length: PIECES }, (_, index) => (
        <span
          key={index}
          className={drawStyles.confettiPiece}
          style={{
            "--confetti-x": `${(index * 37) % 100}%`,
            "--confetti-delay": `${(index % 7) * 90}ms`,
            "--confetti-drift": `${((index * 53) % 41) - 20}vw`,
            "--confetti-tone": index % 3,
          } as CSSProperties}
        />
      ))}
    </div>
  );
}
