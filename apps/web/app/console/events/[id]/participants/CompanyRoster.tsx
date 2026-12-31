"use client";

// 명단의 「소속별」 보기(소유자 2026-12-30: 소속이 곧 그룹). 소속 한 줄을 누르면 그 소속 사람들이 아래에 나온다.
// 사람 줄은 「한 명씩」과 같은 줄이고, 값·권한·실행은 모두 ParticipantList가 갖는다.

import { useState, type MouseEvent, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { ChevronRightIcon } from "../../../console-ui/ConsoleIcons";
import StatusPill from "../../../console-ui/StatusPill";
import { many } from "../../../../../lib/count-words";
import type { CompanyGroup } from "../../../../../lib/roster-companies";
import styles from "./participants.module.css";

/** 한 소속에 사람이 아주 많으면 이만큼씩 이어 보인다. */
const PEOPLE_STEP = 50;

type Props<Person extends { id: string }> = {
  groups: CompanyGroup<Person>[];
  /** 좁은 화면: 표 대신 줄 목록. */
  phone: boolean;
  /** 들어온 사람 수를 적을 때가 됐는지(행사 날부터). */
  came: boolean;
  /** 고른 사람. 고를 수 없는 계정이면 null이고 고르기 칸을 그리지 않는다. */
  picked: ReadonlySet<string> | null;
  isOpen: (key: string) => boolean;
  onToggle: (key: string) => void;
  onPick: (people: Person[], on: boolean) => void;
  renderPerson: (person: Person) => ReactNode;
};

export default function CompanyRoster<Person extends { id: string }>({ groups, phone, came, picked, isOpen, onToggle, onPick, renderPerson }: Props<Person>) {
  const [limits, setLimits] = useState<Record<string, number>>({});
  const rows = groups.map((group) => {
    const open = isOpen(group.key), limit = limits[group.key] ?? PEOPLE_STEP;
    const chosen = picked ? group.people.filter((person) => picked.has(person.id)).length : 0;
    const rest = open ? group.people.length - limit : 0;
    return {
      ...group, open, chosen, id: group.key || "-",
      count: many(group.people.length, "명"),
      presence: came ? `입장 ${many(group.came, "명")} · 아직 ${many(group.notYet, "명")}` : "",
      shown: open ? group.people.slice(0, limit) : [],
      pick: picked ? (
        <label className={styles.pick}>
          <input type="checkbox" aria-label={`${group.name} ${many(group.people.length, "명")} 모두 고르기`} checked={chosen === group.people.length}
            ref={(input) => { if (input) input.indeterminate = chosen > 0 && chosen < group.people.length; }}
            onChange={(event) => onPick(group.people, event.target.checked)} />
        </label>
      ) : null,
      more: rest > 0 ? (
        <ProductButton type="button" variant="ghost" onClick={() => {
          const next = group.people[limit]?.id;
          setLimits((current) => ({ ...current, [group.key]: limit + PEOPLE_STEP }));
          // 버튼은 아래로 밀려나므로 새로 나온 첫 사람으로 초점을 옮긴다.
          window.requestAnimationFrame(() => Array.from(document.querySelectorAll<HTMLElement>("[data-roster-detail]")).find((row) => row.dataset.rosterDetail === next)?.focus());
        }}>{`${many(rest, "명")} 더 보기`}</ProductButton>
      ) : null,
    };
  });
  // 줄 어디를 눌러도 펴지고 접힌다. 고르기 칸과 단추는 자기 일을 한다.
  const press = (event: MouseEvent<HTMLElement>, key: string) => {
    if ((event.target as HTMLElement).closest("input, button, a, label")) return;
    onToggle(key);
  };

  if (phone) {
    return (
      <ul className={styles.companies}>
        {rows.map((row) => (
          <li key={row.id} data-company={row.name} data-open={row.open || undefined}>
            <div className={styles.companyTop}>
              {row.pick}
              <button type="button" className={styles.card} aria-expanded={row.open} onClick={() => onToggle(row.key)}>
                <span className={styles.cardTop}><strong>{row.name}</strong>{row.waiting ? <StatusPill tone="wait" dot>{`승인 대기 ${row.waiting}`}</StatusPill> : null}</span>
                <small>{[row.count, row.presence].filter(Boolean).join(" · ")}</small>
              </button>
              <span className={styles.companyArrow} aria-hidden="true"><ChevronRightIcon /></span>
            </div>
            {row.open ? <ul className={styles.cards}>{row.shown.map(renderPerson)}</ul> : null}
            {row.more}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="소속별 참가자 명단 표">
      <table className={`${styles.table} ${styles.byCompany}`}>
        <caption className="sr-only">소속별 참가자 목록. 소속을 누르면 그 소속 사람들이 나오고, 이름을 누르면 자세히 볼 수 있습니다.</caption>
        <colgroup>{picked ? <col className={styles.pickColumn} /> : null}<col /><col className={styles.phoneWidth} /><col className={styles.statusWidth} /><col className={styles.presenceWidth} /><col className={styles.actionWidth} /></colgroup>
        {rows.map((row) => (
          <tbody key={row.id} data-company={row.name} data-open={row.open || undefined}>
            <tr className={styles.companyRow} onClick={(event) => press(event, row.key)}>
              {row.pick ? <td className={styles.pickColumn}>{row.pick}</td> : null}
              <th scope="rowgroup" className={styles.who}>
                <button type="button" aria-expanded={row.open} onClick={() => onToggle(row.key)}><strong>{row.name}</strong><span className="sr-only">{` ${[row.count, row.presence].filter(Boolean).join(" · ")}`}</span></button>
              </th>
              <td aria-hidden="true">{row.count}</td>
              <td>{row.waiting ? <StatusPill tone="wait" dot>{`승인 대기 ${row.waiting}`}</StatusPill> : null}</td>
              <td aria-hidden="true" className={styles.companyPresence}>{row.presence}</td>
              <td className={styles.actionColumn}><span className={styles.companyArrow} aria-hidden="true"><ChevronRightIcon /></span></td>
            </tr>
            {row.shown.map(renderPerson)}
            {row.more ? <tr className={styles.companyMore}>{row.pick ? <td /> : null}<td colSpan={5}>{row.more}</td></tr> : null}
          </tbody>
        ))}
      </table>
    </div>
  );
}
