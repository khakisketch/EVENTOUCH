import type { MouseEventHandler, ReactNode } from "react";
import ProductLink from "../../../ui/ProductLink";
import styles from "./AttendeeTopBar.module.css";

// 참가자 화면의 위쪽 한 줄: ← 와 제목뿐이다(소유자 2026-12-29 「상단 부분이 너무 복잡해」). 홈을 뺀 참가자 화면이 모두 이것을 쓴다.
// 돌아갈 곳은 ←의 이름(backLabel)으로만 말하고, 행사 이름이나 앞 화면 이름을 눈에 다시 보이지 않는다.
// 짧은 제목은 내려도 위에 남고, 투표 질문처럼 긴 제목은 줄여 쓰지 않고 다 보인 채 내용과 함께 올라간다.

/** 이보다 긴 제목은 두 줄을 넘기 쉬워 화면 위에 붙여 두지 않는다. */
const LONG_TITLE = 20;

type Back = { href: string; onBack?: MouseEventHandler<HTMLElement> } | { href?: undefined; onBack: () => void };

export default function AttendeeTopBar({ title, titleId, backLabel, menu, ...back }: {
  title: string;
  /** 이 이름의 제목으로 초점을 옮기는 화면이 있을 때만. */
  titleId?: string;
  /** ←를 누르면 어디로 가는지: 「참가자 홈으로 돌아가기」. */
  backLabel: string;
  /** 오른쪽 끝의 ⋯. */
  menu?: ReactNode;
} & Back) {
  const arrow = (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none">
      <path d="M19 12H5m7 7-7-7 7-7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  return (
    <header className={styles.bar} data-attendee-top-bar="" data-long={title.length > LONG_TITLE || undefined}>
      {back.href !== undefined
        ? <ProductLink variant="ghost" className={styles.back} href={back.href} onClick={back.onBack} aria-label={backLabel}>{arrow}</ProductLink>
        : <button type="button" className={styles.back} onClick={back.onBack} aria-label={backLabel}>{arrow}</button>}
      <h1 id={titleId} tabIndex={titleId ? -1 : undefined} className={styles.title}>{title}</h1>
      {menu ? <div className={styles.menu}>{menu}</div> : null}
    </header>
  );
}
