"use client";

// 문자·알림톡 목록의 한 줄: 아이콘 + 제목 + 한 줄. 줄 전체가 창을 여는 버튼이고, 오른쪽 끝은 색 글자로 쓴 상태나 스위치다(owner 시안 2026-12-29). 템플릿은 그 옆에 「삭제」가 있다.
// 보낸 내역·템플릿 설정·자동 안내가 같은 줄을 쓴다.

import type { ReactNode } from "react";
import { ChevronRightIcon } from "../../../../console-ui/ConsoleIcons";
import type { StatusPillTone } from "../../../../console-ui/StatusPill";
import styles from "./message-row.module.css";

type Data = { [key: `data-${string}`]: string | boolean | undefined };

/** 작은 회색 제목과 그 아래의 줄들. 제목이 없으면 바깥의 제목이 이름을 준다. */
export function MessageGroup({ id, title, children, list, after }: { id: string; title: string; children: ReactNode; list?: React.Ref<HTMLUListElement>; after?: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} tabIndex={-1} className={styles.group}>{title}</h2>
      <ul ref={list} className={styles.rows}>{children}</ul>
      {after}
    </section>
  );
}

export default function MessageRow({ id, icon, tone = "info", title, note, bad, state, stateData, end, go = false, fresh = false, off = false, item, press, onPress }: {
  id?: string;
  icon: ReactNode;
  tone?: "info" | "brand" | "kakao";
  title: ReactNode;
  note: ReactNode;
  /** 꼭 알아야 하는 문제 한 줄. */
  bad?: string;
  state?: { label: string; tone: StatusPillTone } | null;
  stateData?: Data;
  /** 줄과 따로 눌리는 것(스위치, 삭제). */
  end?: ReactNode;
  go?: boolean;
  /** 방금 만든 줄. */
  fresh?: boolean;
  /** 꺼 둔 줄은 옅게. */
  off?: boolean;
  item?: Data;
  press?: Data;
  onPress: () => void;
}) {
  return (
    <li className={styles.item} data-off={off || undefined} {...item}>
      <button type="button" id={id} className={styles.row} aria-haspopup="dialog" data-fresh={fresh || undefined} {...press} onClick={onPress}>
        <span className={styles.icon} data-tone={tone} aria-hidden="true">{icon}</span>
        <span className={styles.words}><b>{title}</b><small>{note}</small>{bad ? <small data-bad="">{bad}</small> : null}</span>
        {state ? <span className={styles.state} data-tone={state.tone} {...stateData}>{state.label}</span> : null}
        {go ? <ChevronRightIcon /> : null}
      </button>
      {end}
    </li>
  );
}
