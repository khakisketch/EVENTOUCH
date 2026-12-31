"use client";

// 받는 사람에게 보이는 모습: 문자 말풍선, 사진 문자, 카카오 알림톡. 보내기의 마지막 확인·보낸 내역·템플릿 설정·자동 안내가 같은 모양을 쓴다.

import { useState } from "react";
import { PencilIcon } from "../../../../console-ui/ConsoleIcons";
import type { TemplateButton } from "./message-model";
import { slotParts } from "./slot-words";
import styles from "./message-look.module.css";

export default function MessageLook({ title = "받는 사람에게 이렇게 보입니다", kakao = false, subject = "", body, filled, buttons = [], photo, photoName, empty, onEdit, disabled }: {
  title?: string;
  kakao?: boolean;
  /** 긴 문자와 사진 문자에 함께 나가는 제목(slot-words subjectWords). */
  subject?: string;
  body: string;
  /** 아는 값. 모르는 자리(사람마다 다른 티켓 링크)는 밑줄이나 색으로 남는다. */
  filled: Readonly<Record<string, string>>;
  buttons?: readonly TemplateButton[];
  /** 사진 문자의 사진 주소. */
  photo?: string;
  photoName?: string;
  /** 내용이 없을 때의 말. */
  empty?: string;
  /** 있으면 오른쪽에 「고치기」가 붙는다. */
  onEdit?: () => void;
  disabled?: boolean;
}) {
  const [broken, setBroken] = useState("");
  const text = body ? slotParts(body, filled).map((part, index) => (part.link ? <u key={index}>{part.text}</u> : part.slot ? <mark key={index}>{part.text}</mark> : part.text)) : empty ?? "";
  return (
    <div className={styles.look} role="group" aria-label={title} data-message-look={kakao ? "kakao" : "text"}>
      <div className={styles.head}>
        <p>{title}</p>
        {onEdit ? <button type="button" className={styles.edit} disabled={disabled} onClick={onEdit}><PencilIcon />고치기</button> : null}
      </div>
      {kakao ? (
        <div className={styles.card}>
          <p className={styles.cardHead}>알림톡 도착</p>
          <p className={styles.text}>{text}</p>
          {buttons.length ? <div className={styles.buttons}>{buttons.map((button, index) => <span key={index}>{button.name.trim() || "버튼 이름"}</span>)}</div> : null}
        </div>
      ) : (
        <div className={styles.bubble}>
          {photo && broken !== photo
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={photo} alt={`사진: ${photoName || "1장"}`} decoding="async" onError={() => setBroken(photo)} />
            : photo || photoName ? <p className={styles.lost}>{`사진: ${photoName || "1장"}`}</p> : null}
          {subject ? <p className={styles.subject}><span className="sr-only">제목 </span>{subject}</p> : null}
          <p className={styles.text}>{text}</p>
        </div>
      )}
    </div>
  );
}
