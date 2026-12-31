import type { ReactNode } from "react";
import styles from "./big-rows.module.css";

// 화면 한 장을 채우는 큰 줄 목록(DESIGN.md 「큰 줄」): 제목, 지금 상태 한 줄, 오른쪽 끝에 버튼 하나와 ⋯.
// 행사 설정·공지사항·양식 설정·입장·퇴장이 같은 모양을 쓴다. 좁은 화면에서는 자리가 모자랄 때만 버튼이 아래로 내려온다.

export default function BigRows({ label, tall = false, dense = false, children }: { label: string; /** 행사 설정처럼 줄 수가 적은 화면. */ tall?: boolean; /** 제목 아래 묶음이 둘 이상인 화면(양식 설정). */ dense?: boolean; children: ReactNode }) {
  return <ul className={styles.rows} aria-label={label} data-size={tall ? "tall" : dense ? "dense" : undefined}>{children}</ul>;
}

export function BigRow({ lead, title, note, tone, alert, actions, heading: Heading = "h2", ...props }: {
  /** 번호 동그라미나 아이콘. */ lead?: ReactNode;
  title: ReactNode; note?: ReactNode;
  /** hot = 지금 화면에 나오는 중. */ tone?: "hot";
  /** 고쳐야 할 것(연결 끊김). 상태 줄 아래 빨간 글자. */ alert?: ReactNode;
  actions?: ReactNode;
  /** 묶음 제목(h2)이 따로 있으면 h3. */ heading?: "h2" | "h3";
  id?: string; "data-row"?: string;
}) {
  return (
    <li className={styles.row} {...props}>
      {lead ? <span className={styles.lead} aria-hidden="true">{lead}</span> : null}
      <div className={styles.text}>
        <Heading className={styles.title}>{title}</Heading>
        {note ? <p className={styles.note} data-tone={tone}>{note}</p> : null}
        {alert ? <p className={styles.note} data-tone="bad">{alert}</p> : null}
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </li>
  );
}
