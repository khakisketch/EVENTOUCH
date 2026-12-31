"use client";

// 돌림판 그림 하나: 둘레, 칸, 칸 안의 이름이나 번호, 가운데, 화살표. 참가자 휴대폰(RouletteCard)과 TV(screen/[slug]/WheelScene)가 같은 그림을 쓴다.
// 돌리는 일은 부르는 쪽이 rotor로 한다: 휴대폰은 CSS transition이고 TV는 서버 시각에 맞춘 각도다. 크기는 className이 정한다.

import type { ComponentProps } from "react";
import { readableInk } from "../../../../lib/attendee-home";
import type { WheelPrize } from "../../../../lib/attendee-wheels";
import { sliceColor } from "../../../../lib/wheel-look";
import { NAME_LINE, WHEEL_HUB, WHEEL_RIM, type WheelNames } from "../../../../lib/wheel-names";
import styles from "./wheel-face.module.css";

/** 칸의 번호. 이름이 칸에 들어가지 않을 때 칸과 목록에 똑같이 적는다. */
export function wheelNumber(prize: WheelPrize, index: number): number {
  return Number.isInteger(prize.tier) && prize.tier > 0 ? prize.tier : index + 1;
}

const point = (degrees: number, radius: number) => {
  const radians = (degrees - 90) * Math.PI / 180;
  return { x: Number((160 + radius * Math.cos(radians)).toFixed(2)), y: Number((160 + radius * Math.sin(radians)).toFixed(2)) };
};

function slicePath(index: number, count: number): string {
  const step = 360 / count;
  const [from, to] = [point((index - 0.5) * step, WHEEL_RIM), point((index + 0.5) * step, WHEEL_RIM)];
  return `M160 160 L${from.x} ${from.y} A${WHEEL_RIM} ${WHEEL_RIM} 0 ${step > 180 ? 1 : 0} 1 ${to.x} ${to.y}Z`;
}

export default function WheelFace({ prizes, names, colors, rest, label, pointing = true, className, rotor = {} }: {
  prizes: WheelPrize[];
  /** 칸 안에 적을 이름. 들어가지 않으면 null이고 번호를 적는다. */
  names: WheelNames | null;
  colors: readonly string[];
  /** 멈췄을 때의 각도. 번호는 그때 모두 똑바로 선다. */
  rest: number;
  label: string;
  pointing?: boolean;
  className?: string;
  /** 돌아가는 <g>에 얹는 것. */
  rotor?: ComponentProps<"g">;
}) {
  return (
    <svg className={`${styles.face} ${className ?? ""}`} viewBox="0 0 320 320" role="img" aria-label={label}>
      <circle className={styles.frame} cx="160" cy="160" r={WHEEL_RIM + 8} />
      <g {...rotor} className={`${styles.rotor} ${rotor.className ?? ""}`} data-wheel-rotor="">
        {prizes.map((prize, index) => {
          const fill = sliceColor(colors, index, prizes.length), turn = index * (360 / prizes.length);
          const number = point(turn, 108);
          return (
            <g key={prize.id} data-wheel-slice="">
              {prizes.length === 1
                ? <circle cx="160" cy="160" r={WHEEL_RIM} fill={fill} />
                : <path className={styles.slice} d={slicePath(index, prizes.length)} fill={fill} />}
              {names ? (
                // 이름은 칸과 함께 돈다: 멈추면 화살표 아래의 이름이 똑바로 선다.
                <text className={styles.name} fontSize={names.size} fill={readableInk(fill)} transform={`rotate(${turn} 160 160)`}>
                  {names.lines[index].map((line, row, rows) => (
                    <tspan key={row} x="160" y={Number((160 - names.radius + ((row - (rows.length - 1) / 2) * NAME_LINE + 0.35) * names.size).toFixed(2))}>{line}</tspan>
                  ))}
                </text>
              ) : (
                // 번호는 멈췄을 때 모두 똑바로 선다: 거꾸로 선 6과 9는 헷갈린다.
                <text className={styles.name} fontSize="20" fill={readableInk(fill)} x={number.x} y={number.y} dy="0.35em" transform={`rotate(${-rest} ${number.x} ${number.y})`}>{wheelNumber(prize, index)}</text>
              )}
            </g>
          );
        })}
        <circle className={styles.frame} cx="160" cy="160" r={WHEEL_HUB} />
      </g>
      {pointing ? <path className={styles.pin} d="M160 17.5 144.5 -11.5h31z" /> : null}
    </svg>
  );
}
