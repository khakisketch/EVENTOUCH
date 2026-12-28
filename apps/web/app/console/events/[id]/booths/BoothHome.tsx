"use client";

// 부스(시안 13): 한 표에 모든 부스를 모으고, 인증 방식은 칸에 적는다. 줄에는 지금 쓸 것 하나(QR 안내판, 스탭이 확인하는 부스는 티켓 찍기)만 버튼으로 보이고 나머지는 ⋯ 안에 있다.

import { useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { PlusIcon } from "../../../console-ui/ConsoleIcons";
import RowMenu, { type RowMenuItem } from "../../../console-ui/RowMenu";
import StatusPill from "../../../console-ui/StatusPill";
import Switch from "../../../console-ui/Switch";
import { consolePageHref } from "../../../console-navigation";
import { BoothPosters } from "../operations/DeskPoster";
import { eventOver } from "../operations/gate-model";
import BoothFrame, { type BoothPageProps } from "./BoothFrame";
import BoothSteps, { type BoothAt } from "./BoothSteps";
import { boothName, boothState, boothsLine, modeWord, type Booth } from "./booth-model";
import styles from "./booths.module.css";

export default function BoothHome({ eventId, publicBase = null }: { eventId: string; publicBase?: string | null }) {
  return <BoothFrame eventId={eventId} pageId="booths" shape="list" failed="부스를 불러오지 못했습니다." render={(props) => <Booths {...props} publicBase={publicBase} />} />;
}

function Booths({ page, frame, publicBase }: BoothPageProps & { publicBase: string | null }) {
  const { eventId, facts, eventName, slug, names, can, canEdit, reload, tell } = page;
  const [at, setAt] = useState<BoothAt | null>(null);
  const [posters, setPosters] = useState<string[] | null>(null);
  const over = eventOver(facts.stage);
  const now = Date.now();
  const ask = (next: BoothAt) => { tell(""); setAt(next); };
  const scanned = facts.booths.filter((booth) => booth.mode === "SELF" && booth.status !== "CLOSED");

  const row = (booth: Booth) => {
    const name = boothName(booth);
    const { word, tone, alert } = boothState(booth, now, facts.stage);
    const menu: RowMenuItem[] = [];
    const add = (when: boolean, key: string, label: string, onSelect: () => void, danger = false) => { if (when) menu.push({ key, label, onSelect, danger }); };
    add(canEdit, "edit", "고치기", () => ask({ do: "edit", id: booth.id }));
    add(canEdit && !over && booth.status === "OPEN", "rest", "잠시 쉬기", () => ask({ do: "rest", id: booth.id }));
    add(canEdit && !over && booth.status !== "OPEN", "open", "다시 운영하기", () => ask({ do: "open", id: booth.id }));
    add(true, "visits", "방문 기록", () => ask({ do: "visits", id: booth.id }));
    add(can("staff.unassign") && Boolean(facts.keepers[booth.id]?.length), "release", "담당 해제", () => ask({ do: "release", id: booth.id }));
    add(canEdit, "remove", "지우기", () => ask({ do: "remove", id: booth.id }), true);
    const keepers = (facts.keepers[booth.id] ?? []).map((keeper) => names.get(keeper.accountId)).filter(Boolean).join(", ");
    return (
      <tr key={booth.id} role="row" data-booth-row={booth.id}>
        <th role="rowheader" scope="row" className={styles.name}>
          <b>{name}</b>
          {booth.zone || keepers ? <small>{[booth.zone, keepers ? `담당 ${keepers}` : ""].filter(Boolean).join(" · ")}</small> : null}
          {alert ? <small className={styles.alert}>{alert}</small> : null}
        </th>
        <td role="cell" className={styles.mode}>{modeWord(booth.mode)}</td>
        <td role="cell" className={styles.visits}><span className={styles.visitWord} aria-hidden="true">방문 </span>{booth.used.toLocaleString("ko-KR")}회{booth.capacity ? <small>{Math.max(0, booth.capacity - booth.used).toLocaleString("ko-KR")}개 남음</small> : null}</td>
        <td role="cell" className={styles.state}><StatusPill tone={tone} dot>{word}</StatusPill></td>
        <td role="cell" className={styles.actions}>
          <div>
            {over ? null : tone === "danger" && canEdit ? <ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${name} 고치기`} onClick={() => ask({ do: "edit", id: booth.id })}>고치기</ProductButton>
              : booth.mode === "SELF" ? <ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${name} QR 안내판`} onClick={() => setPosters([booth.id])}>QR 안내판</ProductButton>
                : can("booth.visit") ? <ProductLink variant="secondary" aria-label={`${name} 티켓 찍기`} href={`${consolePageHref("operations", eventId) ?? ""}?booth=${encodeURIComponent(booth.id)}`}>티켓 찍기</ProductLink> : null}
            {menu.length > 1 ? <RowMenu name={name} items={menu} /> : <ProductButton type="button" variant="ghost" aria-haspopup="dialog" aria-label={`${name} 방문 기록`} onClick={menu[0].onSelect}>방문 기록</ProductButton>}
          </div>
        </td>
      </tr>
    );
  };

  const chosen = facts.booths.filter((booth) => posters?.includes(booth.id));
  return (
    <>
      {frame({
        description: (facts.using && boothsLine(facts, now)) || undefined,
        actions: (
          <>
            <span className={styles.use}><span id="booth-use">부스 사용</span><Switch label="부스 사용" on={facts.using} disabled={!can("event.features")} onChange={(on) => ask({ do: "use", on })} /></span>
            {facts.using && canEdit && !over ? <ProductButton type="button" variant="primary" icon={<PlusIcon />} aria-haspopup="dialog" data-booth-add="" onClick={() => ask({ do: "add" })}>부스 추가</ProductButton> : null}
          </>
        ),
        children: facts.booths.length ? (
          <table role="table" className={styles.table} aria-label="부스" data-booth-table="">
            <thead role="rowgroup"><tr role="row">{["부스 이름", "인증 방식", "방문", "상태"].map((label) => <th key={label} role="columnheader" scope="col">{label}</th>)}<th role="columnheader" scope="col"><span className="sr-only">할 일</span></th></tr></thead>
            <tbody role="rowgroup">{facts.booths.map(row)}</tbody>
          </table>
        ) : <ConsoleEmptyState title="아직 부스가 없습니다" description={over ? "이 행사에서는 부스를 만들지 않았습니다." : canEdit ? "「부스 추가」를 눌러 첫 부스를 만드세요." : "담당 운영자가 만들면 여기에 보입니다."} />,
      })}
      {at ? <BoothSteps eventId={eventId} at={at} seed={facts} names={names} canEdit={canEdit && can("booth.visit-correct")} onClose={() => setAt(null)} onChanged={reload} onDone={tell} /> : null}
      {chosen.length ? (
        <BoothPosters key={posters?.join()} eventName={eventName} slug={slug} booths={chosen} publicBase={publicBase} onClose={() => setPosters(null)}
          all={chosen.length === 1 && scanned.length > 1 ? { label: `부스 ${scanned.length}곳 안내판 한꺼번에 인쇄하기`, onPress: () => setPosters(scanned.map((booth) => booth.id)) } : undefined} />
      ) : null}
    </>
  );
}
