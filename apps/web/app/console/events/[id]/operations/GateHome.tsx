"use client";

// 출입구 설정: 입장·퇴장을 받을 곳의 목록, 그리고 나간 사람을 다시 들일지. 사람을 받는 화면(입장·퇴장)의 ⋯에서 들어온다.
// 줄에는 지금 할 일 하나만 버튼으로 보이고(안내판 인쇄, 멈췄으면 다시 받기) 나머지는 ⋯ 안에 있다.

import { useEffect, useState } from "react";
import ProductButton from "../../../../ui/ProductButton";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import BigRows, { BigRow } from "../../../console-ui/BigRows";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { PlusIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import RowMenu, { type RowMenuItem } from "../../../console-ui/RowMenu";
import StatusPill from "../../../console-ui/StatusPill";
import Switch from "../../../console-ui/Switch";
import { readAssignAccountParam } from "../../../console-handoff";
import { CONSOLE_PAGES } from "../../../console-navigation";
import { useBoardData, type BoardData } from "../live-board/use-board-data";
import CheckinImportSteps from "./CheckinImportSteps";
import { GatePoster } from "./DeskPoster";
import GateFlow, { type GateAt } from "./GateFlow";
import { deskAccessEligible } from "./desk-access";
import { eventOver, gateFactsOf, gateName, gateNote, gateProblem, type Gate } from "./gate-model";

const POLL_MS = 60000;
const FAILED = "출입구를 불러오지 못했습니다.";

type Props = { eventId: string; publicBase?: string | null; /** 입장·퇴장을 처리할 권한이 없는 계정이 「입장·퇴장」 메뉴에서 바로 보는 화면(보기만). */ home?: boolean };

export default function GateHome(props: Props) {
  const { eventId } = props;
  const { state, reload, stale } = useBoardData(eventId, FAILED, POLL_MS);
  if (state.kind === "ready") return <Board key={eventId} {...props} data={state} stale={stale} reload={reload} />;
  return (
    <ConsolePage {...frame(props)}>
      {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="list" message="출입구를 불러오고 있습니다." /> : <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={reload} />}
    </ConsolePage>
  );
}

const frame = ({ eventId, home = false }: Props) => ({
  pageId: "operations" as const, eventId, title: home ? CONSOLE_PAGES.operations.title : "출입구 설정", description: home ? undefined : "입장과 퇴장을 받을 곳을 정합니다.",
  back: home ? undefined : { href: `/console/events/${encodeURIComponent(eventId)}/operations`, label: CONSOLE_PAGES.operations.title },
});

function Board({ data, stale, reload, ...props }: Props & { data: Extract<BoardData, { kind: "ready" }>; stale: boolean; reload: () => void }) {
  const { eventId, publicBase = null, home = false } = props;
  const { model, event, workspace, boot } = data;
  const facts = gateFactsOf(event, workspace);
  const { gates, basics } = facts;
  const [at, setAt] = useState<GateAt | null>(null);
  const [poster, setPoster] = useState<Gate | null>(null);
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState("");
  // 예전 「팀」 화면의 담당 지정 주소(H9): 창을 열지 않고 알리기만 한 뒤 주소에서 그 부분만 지운다.
  const [noAssign, setNoAssign] = useState(false);
  useEffect(() => {
    if (!readAssignAccountParam(window.location.search)) return;
    setNoAssign(true);
    const url = new URL(window.location.href);
    url.searchParams.delete("assignAccount");
    url.searchParams.set("setup", "1");
    window.history.replaceState(null, "", url);
  }, []);
  const can = (command: string) => canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, command);
  const names = new Map((Array.isArray(boot.accounts) ? (boot.accounts as Array<{ id?: unknown; name?: unknown } | null>) : []).flatMap((item) => (typeof item?.id === "string" && typeof item.name === "string" ? [[item.id, item.name] as const] : [])));
  const archived = facts.stage === "ARCHIVED";
  const over = eventOver(facts.stage);
  const canEdit = !archived && can("desk.save");
  const ask = (next: GateAt) => { setDone(""); setAt(next); };
  const now = Date.now();

  const row = (gate: Gate) => {
    const problem = gateProblem(gate);
    const print = gate.action === "IN" && !problem && !over ? () => setPoster(gate) : null;
    const main = problem && canEdit ? { label: "고치기", onPress: () => ask({ do: "edit", id: gate.id }) }
      : !gate.open && !problem && !over && canEdit ? { label: "다시 받기", onPress: () => ask({ do: "open", id: gate.id }) } : print ? { label: "안내판 인쇄", onPress: print } : null;
    const menu: RowMenuItem[] = [];
    const add = (when: boolean, key: string, label: string, onSelect: () => void, danger = false) => { if (when && main?.label !== label) menu.push({ key, label, onSelect, danger }); };
    add(canEdit, "edit", "고치기", () => ask({ do: "edit", id: gate.id }));
    add(print !== null, "poster", "안내판 인쇄", () => print?.());
    // 접수를 받을 수 있는 때에만 주소를 보인다: 준비 중이거나 끝난 행사의 주소는 열어도 받을 수 없다.
    add(can("check.scan") && !problem && (facts.stage === "READY" || facts.stage === "LIVE") && deskAccessEligible(gate), "device", "다른 기기에서 열기", () => ask({ do: "device", id: gate.id }));
    add(canEdit, "copy", "하나 더 만들기", () => ask({ do: "copy", id: gate.id }));
    add(canEdit && gate.open && !over, "stop", "받기 멈추기", () => ask({ do: "stop", id: gate.id }));
    add(canEdit && Boolean(facts.keepers[gate.id]?.length), "release", "담당 해제", () => ask({ do: "release", id: gate.id }));
    add(canEdit, "remove", "지우기", () => ask({ do: "remove", ids: [gate.id] }), true);
    return (
      <BigRow key={gate.id} data-row={gate.id} title={gateName(gate)} note={gateNote(gate, facts, names, now)} alert={problem || undefined} actions={
        <>
          {over || problem ? null : gate.open ? <StatusPill tone={facts.stage === "LIVE" ? "ok" : "neutral"}>{facts.stage === "LIVE" ? "받는 중" : "준비됨"}</StatusPill> : <StatusPill tone="wait">멈춤</StatusPill>}
          {main ? <ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${gateName(gate)} ${main.label}`} onClick={main.onPress}>{main.label}</ProductButton> : null}
          <RowMenu name={gateName(gate)} items={menu} />
        </>
      } />
    );
  };

  const more: RowMenuItem[] = [];
  // 다른 기계로 찍은 기록은 행사 중이거나 끝난 뒤에만 넣을 수 있다(server/commands/checkin-import.js).
  if ((facts.stage === "LIVE" || facts.stage === "ENDED") && gates.length && can("check.import-apply")) more.push({ key: "import", label: "출입 기록 파일로 등록", onSelect: () => { setDone(""); setImporting(true); } });
  if (canEdit && gates.length > 1) more.push({ key: "many", label: "여러 개 지우기", danger: true, onSelect: () => ask({ do: "many" }) });

  return (
    <ConsolePage {...frame(props)} eventName={model.eventName || undefined} headerActions={canEdit ? (
      <>
        <ProductButton type="button" variant="primary" icon={<PlusIcon />} aria-haspopup="dialog" data-gate-add="" onClick={() => ask({ do: "add" })}>출입구 추가</ProductButton>
        <RowMenu name="출입구 설정" items={more} />
      </>
    ) : undefined}>
      <div aria-live="polite" aria-atomic="true">{done ? <ConsoleNotice tone="success" role="status" action={{ label: "닫기", onClick: () => setDone("") }}>{done}</ConsoleNotice> : null}</div>
      {noAssign ? <ConsoleNotice tone="info" role="status" action={{ label: "닫기", onClick: () => setNoAssign(false) }}>지금은 현장 스태프 배정을 제공하지 않습니다.</ConsoleNotice> : null}
      {stale ? <ConsoleNotice tone="warning" role="status" action={{ label: "다시 불러오기", onClick: reload }}>최신 내용을 불러오지 못했습니다. 아래는 마지막으로 읽은 내용입니다.</ConsoleNotice> : null}
      {archived ? <ConsoleNotice tone="info">보관한 행사라 볼 수만 있습니다.</ConsoleNotice>
        : home ? <ConsoleNotice tone="info">이 계정은 입장·퇴장을 처리할 수 없습니다. 맡은 일이 있으면 담당 운영자에게 권한을 요청하세요.</ConsoleNotice>
          : !canEdit ? <ConsoleNotice tone="info">이 계정은 볼 수만 있습니다. 출입구를 바꾸려면 담당 운영자에게 권한을 요청하세요.</ConsoleNotice> : null}
      <div data-gate-home="">
        {gates.length ? <BigRows label="출입구">{gates.map(row)}</BigRows>
          : <ConsoleEmptyState title="아직 출입구가 없습니다" description={canEdit ? "「출입구 추가」를 눌러 입장을 받을 곳을 만드세요." : "담당 운영자가 만들면 여기에 보입니다."} />}
        <BigRows label="들어오는 규칙">
          <BigRow data-row="reentry" title="나간 사람 다시 들이기" note={basics.allowReentry ? "퇴장한 사람도 같은 티켓으로 다시 들어올 수 있습니다." : "퇴장한 사람은 다시 들어올 수 없습니다."}
            actions={<Switch label="나간 사람 다시 들이기" on={basics.allowReentry} disabled={over || !can("event.basics.save")} onChange={(on) => ask({ do: "reentry", on })} />} />
        </BigRows>
      </div>
      {at ? <GateFlow eventId={eventId} at={at} seed={facts} names={names} publicBase={publicBase} onClose={() => setAt(null)} onChanged={reload} onDone={setDone} /> : null}
      {poster ? <GatePoster eventName={model.eventName} slug={model.eventSlug} gateId={poster.id} gateName={gateName(poster)} nametag={poster.nametag} publicBase={publicBase} onClose={() => setPoster(null)} /> : null}
      {importing ? <CheckinImportSteps eventId={eventId} gates={gates.map((gate) => ({ id: gate.id, name: gateName(gate), action: gate.action }))} onClose={() => setImporting(false)} onDone={(text) => { setDone(text); reload(); }} /> : null}
    </ConsolePage>
  );
}
