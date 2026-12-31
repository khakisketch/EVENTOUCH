"use client";

// 결과를 알리는 가운데 창(owner 2026-12-29): 추첨에 당첨된 사람의 휴대폰(DrawWin)과, 룰렛이 멈춘 뒤에 뜬다.
// 저절로 뜨는 창이라 바깥을 눌러서는 닫히지 않고, 뜨는 동안에는 눌리지 않으며, 초점은 버튼이 아니라 창에 둔다: 다른 것을 누르거나 적던
// 손가락이 축하를 지우면 안 된다. 닫기, 휴대폰의 뒤로 가기, Esc로 닫는다.

import { useEffect, useId, useRef, type CSSProperties } from "react";
import styles from "./ResultWindow.module.css";

export type Result = {
  /** 어느 이벤트인지: 「점심 룰렛」, 「경품 추첨 · 1등」. */ from: string;
  /** 받은 상품. 상품을 정하지 않은 추첨이면 빈 글자다. */ prize: string;
};

/** 색종이. x와 delay는 떨어질 때, side와 y는 멈춰 있을 때의 자리다: 제목 옆과 선물 옆에만 두어 글자 뒤에 놓이지 않는다. */
const PIECES = Array.from({ length: 22 }, (_, index) => ({
  "--x": `${(index * 37) % 98}%`, "--delay": `${((index % 7) * 0.12).toFixed(2)}s`, "--turn": `${index * 41}deg`,
  "--side": `${(index % 2 ? 2 : 84) + ((index * 5) % 12)}%`, "--y": `${index < 10 ? 10 + ((index * 23) % 62) : 134 + ((index * 19) % 84)}px`,
}) as CSSProperties);

export default function ResultWindow({ result, ticketHref, onClose }: {
  /** 꽝이면 null이다. */
  result: Result | null;
  /** 티켓 QR 화면. 이미 그 화면이면 null이고, 창을 닫으면 QR이 보인다. */
  ticketHref: string | null;
  onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const opener = document.activeElement;
    if (box.current && !box.current.open) { box.current.showModal(); box.current.focus({ preventScroll: true }); }
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  const close = () => box.current?.close();
  return (
    <dialog ref={box} tabIndex={-1} className={styles.window} aria-labelledby={`${id}-title`} aria-describedby={`${id}-what`} onClose={onClose} data-result-window={result ? "win" : "miss"}>
      {result ? (
        <>
          <div className={styles.confetti} aria-hidden="true">{PIECES.map((place, index) => <i key={index} style={place} />)}</div>
          <h2 id={`${id}-title`}>축하합니다!</h2>
          <div id={`${id}-what`}>
            <p className={styles.from}>{result.from}</p>
            <Gift />
            <p className={styles.prize} data-long={result.prize.length > 18 || undefined}>{result.prize || "당첨되었습니다"}</p>
            <p className={styles.how}>경품 지급 데스크에서 티켓 QR을 보여 주세요.</p>
          </div>
          {ticketHref ? <a className={styles.main} href={ticketHref} onClick={onClose}>내 티켓 QR 보기</a> : <button type="button" className={styles.main} onClick={close}>내 티켓 QR 보기</button>}
          <button type="button" className={styles.plain} onClick={close}>닫기</button>
        </>
      ) : (
        <>
          <h2 id={`${id}-title`} className={styles.miss}>아쉽지만 다음 기회에</h2>
          <p id={`${id}-what`} className={styles.how}>이번에는 경품이 없습니다.<br />참여해 주셔서 고맙습니다.</p>
          <button type="button" className={styles.main} onClick={close}>확인</button>
        </>
      )}
    </dialog>
  );
}

function Gift() {
  return (
    <span className={styles.gift} aria-hidden="true">
      <svg viewBox="0 0 88 88">
        <rect className={styles.box} x="14" y="38" width="60" height="40" rx="6" />
        <rect className={styles.lid} x="9" y="26" width="70" height="16" rx="5" />
        <rect className={styles.ribbon} x="38" y="26" width="12" height="52" />
        <path className={styles.bow} d="M44 26C36 6 16 10 20 20c2 6 14 6 24 6Zm0 0c8-20 28-16 24-6-2 6-14 6-24 6Z" />
      </svg>
    </span>
  );
}
