import type { ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { ChevronRightIcon } from "../../../console-ui/ConsoleIcons";
import { StaffFaces, StatusDot, type Staffer } from "./LocationParts";
import styles from "./booth-table.module.css";

export type BoothTableRow = {
  id: string;
  name: string;
  /** Quiet line under the name: zone and ticket kind (the booth has no separate code). */
  code: string;
  /** Own 인증 방식 or the event default; `inherited` marks the default. */
  modeLabel: string;
  inherited: boolean;
  /** Visit count and distinct visitors; visitors is null while the records cannot be read. */
  visits: number;
  visitors: number | null;
  stock: string;
  status: string;
  statusLabel: string;
  tone: "good" | "wait" | "muted";
  warning: string | null;
  staff: Staffer[];
  staffSummary: string;
  poster: ReactNode;
};

/** The booth list as a table (시안 04): name+code, 인증 방식, 방문 수, 상태, 상세. On a phone each row becomes a stacked card. */
export default function BoothTable({ rows, onOpen, onEdit, onDelete, blocked, blockedReason }: {
  rows: BoothTableRow[];
  onOpen: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  blocked: boolean;
  blockedReason?: string;
}) {
  return (
    <div className={styles.table} role="table" aria-label="부스 목록">
      <div className={styles.head} role="row">
        <span role="columnheader">부스 이름</span>
        <span role="columnheader">인증 방식</span>
        <span role="columnheader">방문 수</span>
        <span role="columnheader">상태</span>
        <span role="columnheader" className="sr-only">상세</span>
      </div>
      {rows.map((row) => (
        <div key={row.id} className={styles.row} role="row" data-booth-row={row.id}>
          <div className={styles.name} role="cell">
            <strong>{row.name}</strong>
            <span className={styles.sub}>{row.code}</span>
            {row.warning ? <span className={styles.warn}>{row.warning}</span> : null}
            {row.staff.length ? (
              <span className={styles.duty}>
                <StaffFaces staff={row.staff} />
                <span className="sr-only">{row.staffSummary}</span>
                <span aria-hidden="true">{row.staff[0].name}{row.staff.length > 1 ? ` 외 ${row.staff.length - 1}명` : ""}</span>
              </span>
            ) : null}
          </div>
          <div className={styles.mode} role="cell" data-label="인증 방식">
            <span>{row.modeLabel}</span>
            {row.inherited ? <small>행사 기본값</small> : null}
          </div>
          <div className={styles.visits} role="cell" data-label="방문 수">
            <strong>{row.visits}회</strong>
            <small>{row.visitors === null ? "" : `${row.visitors}명`}{row.visitors === null ? "" : " · "}{row.stock}</small>
          </div>
          <div className={styles.state} role="cell" data-label="상태">
            <StatusDot tone={row.tone}>{row.statusLabel}</StatusDot>
          </div>
          <div className={styles.actions} role="cell">
            {row.poster}
            <ProductButton type="button" variant="ghost" disabled={blocked} title={blockedReason} aria-label={`${row.name} 편집`} onClick={() => onEdit(row.id)}>편집</ProductButton>
            <ProductButton type="button" variant="destructive" disabled={blocked} title={blockedReason} aria-label={`${row.name} 삭제`} onClick={() => onDelete(row.id)}>삭제</ProductButton>
            <button type="button" className={styles.open} onClick={() => onOpen(row.id)} aria-label={`${row.name} 상세`}>
              <span>상세</span>
              <ChevronRightIcon />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
