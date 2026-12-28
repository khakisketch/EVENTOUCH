"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OperationsWorkspace from "./OperationsWorkspace";
import DeskPoster from "./DeskPoster";
import StaffEventWork from "../../../../staff/StaffEventWork";
import { readStaffBootstrap, staffReadErrorMessage } from "../../../../staff/staff-bootstrap";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { useConsoleLeaveConfirmation } from "../../../console-draft-guard";
import { useLiveReload } from "../../../../../lib/live-changes";
import ConsolePageHeader from "../../../console-ui/ConsolePageHeader";
import { MonitorIcon } from "../../../console-ui/ConsoleIcons";
import { CONSOLE_PAGES, consolePageHref } from "../../../console-navigation";
import StageSteps, { GateSteps } from "../home/StageSteps";
import { useTvs } from "../to-screen/use-tvs";
import EntryScreenFlow, { type EntryScreenAt } from "./EntryScreenFlow";
import { ALL_DESKS, airWords, entryAir } from "./entry-screen-model";
import airStyles from "./entry-screen.module.css";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import styles from "./entry-home.module.css";

// 현장 관리, formerly 출입 관리 (owner decision 2026-11-25): the menu opens straight onto the screen people are
// received on. Before the event it holds one next step; desks and booths are
// a separate setup view (`?setup=1`, any `#ops-` link, or a 팀·권한 assignment handoff).

type Desk = { id: string; name: string; action: string; open: boolean; nametag: boolean; mode: string };
type Snapshot = {
  stage: string; name: string; slug: string; desks: Desk[];
  /** 스태프 계정(배정된 데스크만 다룬다). 프로그램·경품 등 다른 화면 탭은 이 계정이 쓰는 곳이 아니라서 보이지 않는다. */
  staff: boolean;
  /** 이 계정이 보낼 수 있는 명령인지. */ can: (command: string) => boolean;
  canRun: boolean; canStart: boolean; canPrepare: boolean; canRegister: boolean;
  /** TV에 띄울 수 있는지, 이름 보이는 방식을 바꿀 수 있는지(행사 설정 권한). */
  canScreen: boolean; canNames: boolean;
  /** Booths certified by ticket check (STAFF mode) are run from this screen too: 2026-12-02 freeze H0·H8. */
  staffBooths: boolean; canBooth: boolean;
};

const text = (value: unknown) => (typeof value === "string" ? value : "");

async function readSnapshot(eventId: string, signal: AbortSignal): Promise<Snapshot | string> {
  const { status, state } = await readStaffBootstrap(new AbortController(), signal);
  if (status === 401) return "로그인이 필요합니다. 다시 로그인해 주세요.";
  const event = (Array.isArray(state?.events) ? state.events : []).find((item) => item?.id === eventId) as Record<string, unknown> | undefined;
  if (!state || !event) return "행사 정보를 불러오지 못했습니다.";
  const viewer = (state.viewer ?? {}) as { id?: unknown; role?: unknown };
  const may = (command: string) => canWriteEvent({ role: viewer.role, userId: viewer.id, memberships: state.memberships, eventId }, command);
  const raw = state.workspaces?.[eventId]?.desks;
  // 현장 장비 기획서 DESK-03: 데스크 주소는 기존 직원 로그인과 데스크별 배정으로 연다. 스태프 계정은 자기에게 배정된 데스크만 보고 다룬다
  // (서버가 check.scan마다 배정을 다시 확인한다). 이 화면은 무엇을 보일지만 정한다.
  const staffViewer = viewer.role === "STAFF";
  const rawAssignments = state.workspaces?.[eventId]?.assignments;
  const assignedDeskIds = new Set((Array.isArray(rawAssignments) ? rawAssignments as Array<Record<string, unknown>> : [])
    .filter((item) => item && item.type === "DESK" && item.accountId === viewer.id)
    .map((item) => text(item.targetId)));
  const desks = (Array.isArray(raw) ? raw as Array<Record<string, unknown>> : []).filter((desk) => desk && text(desk.id) && !desk.deletedAt && (!staffViewer || assignedDeskIds.has(text(desk.id)))).map((desk) => ({
    id: text(desk.id), name: text(desk.name), action: text(desk.action), open: desk.open !== false,
    nametag: desk.nametag !== false, mode: text(desk.mode) || "desk",
  }));
  const workspace = (state.workspaces?.[eventId] ?? {}) as Record<string, unknown>;
  const stampOn = !Array.isArray(event.features) || (event.features as unknown[]).includes("stamp");
  const boothCount = Array.isArray(workspace.booths) ? (workspace.booths as unknown[]).length : 0;
  return {
    stage: text(event.stage), name: text(event.name), slug: text(event.slug), desks, staff: staffViewer, can: may,
    canRun: staffViewer ? desks.some((desk) => desk.open && (desk.action === "IN" || desk.action === "OUT")) : may("check.scan"), canStart: may("event.stage"), canPrepare: may("desk.save"), canRegister: may("participant.create"),
    canScreen: !staffViewer && may("screen.content.set"), canNames: may("screen.publicFields"),
    // Same reading as staff-scope: a workspace without a stored mode is STAFF.
    staffBooths: stampOn && boothCount > 0 && workspace.stampMode !== "SELF", canBooth: may("booth.visit"),
  };
}

const wantsSetup = (query: URLSearchParams, hash: string) =>
  query.has("setup") || query.has("assignAccount") || hash.startsWith("#ops-");

// The booth sections moved to the 부스 tab (X3, 2026-12-08). Old setup addresses that name one of them (X5) are carried there
// with their hash and every other query (handoffs); only `setup` is dropped.
const BOOTH_ANCHORS = new Set(["#ops-booths", "#ops-booth-mode", "#ops-stamp-goal", "#ops-booth-map"]);

const entryDesk = (desks: Snapshot["desks"]) =>
  desks.find((item) => item.action === "IN" && item.open) ?? desks.find((item) => item.action === "IN") ?? null;

export default function EntryHome({ eventId, publicBase = null }: { eventId: string; publicBase?: string | null }) {
  const query = useSearchParams();
  const router = useRouter();
  const confirmLeave = useConsoleLeaveConfirmation();
  const [setup, setSetup] = useState<boolean | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  // 지금 묻는 창: 행사 시작, 멈춘 입장 다시 받기, 안내판을 인쇄할 출입구 만들기.
  const [asking, setAsking] = useState<"" | "start" | "resume" | "poster">("");
  // 「화면에 띄우기」에서 지금 묻는 것, 그리고 제목 줄의 ⋯ 자리(내용은 접수 화면이 넣는다).
  const [screenAt, setScreenAt] = useState<EntryScreenAt | null>(null);
  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null);
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const setupHref = `${base}/operations?setup=1`;

  // The address decides which view shows. The setup view removes a 팀·권한 handoff from the
  // address once it has read it; that removal alone must not close the view.
  const handoff = useRef(false);
  useEffect(() => {
    const apply = () => {
      const now = new URLSearchParams(window.location.search);
      if (BOOTH_ANCHORS.has(window.location.hash)) {
        // Leaving the setup view this way asks the draft guard like any other leave: a pending desk or booth edit is never dropped silently.
        // A declined leave on the first read keeps the setup view (never the endless loading line).
        if (!confirmLeave()) { setSetup((current) => current ?? true); return; }
        now.delete("setup");
        const rest = now.toString();
        router.replace(`${base}/booths${rest ? `?${rest}` : ""}${window.location.hash}`);
        return;
      }
      const consumed = handoff.current && !now.has("assignAccount");
      handoff.current = now.has("assignAccount");
      setSetup((current) => wantsSetup(now, window.location.hash) || (current === true && consumed));
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, [query, base, router, confirmLeave]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError("");
    try {
      const next = await readSnapshot(eventId, signal ?? new AbortController().signal);
      if (signal?.aborted) return;
      if (typeof next === "string") setError(next);
      else setSnapshot(next);
    } catch (problem) {
      if (!signal?.aborted) setError(staffReadErrorMessage(problem));
    }
  }, [eventId]);

  useEffect(() => {
    if (setup !== false) return;
    const controller = new AbortController();
    setSnapshot(null);
    void load(controller.signal);
    return () => controller.abort();
  }, [setup, load]);

  // Another device may start the event or make the desk; a working screen is only replaced by a good read.
  useLiveReload(setup === false ? eventId : null, async () => {
    const next = await readSnapshot(eventId, new AbortController().signal);
    if (typeof next === "string") return false;
    setSnapshot(next);
    return true;
  }, { held: asking !== "" || snapshot === null });

  const desk = snapshot ? entryDesk(snapshot.desks) : null;
  // 행사 전날 TV를 미리 걸어 둘 수 있게 시작 전에도 띄울 수 있다. 끝난 행사에는 더 나올 사람이 없다.
  const canScreen = setup === false && snapshot?.canScreen === true && (snapshot.stage === "LIVE" || snapshot.stage === "READY");
  const tvs = useTvs(eventId, canScreen);
  const air = airWords(entryAir(tvs.list));

  // 제목 오른쪽에는 「화면에 띄우기」와 ⋯만 있다(owner 2026-12-28). 띄운 뒤에는 어느 TV에 나오는지와 「내리기」가 그 자리에 보인다.
  const places = (snapshot?.desks ?? []).filter((item) => item.open && item.action === "IN").map((item) => ({ id: item.id, name: item.name || "입장" }));
  const startScreen: EntryScreenAt = snapshot?.canNames ? { at: "name" } : places.length > 1 ? { at: "desk", choice: null } : { at: "where", choice: null, deskId: ALL_DESKS };
  const head = (
    <div className={styles.head} data-entry-head="">
      <ConsolePageHeader title={CONSOLE_PAGES.operations.title} eventName={snapshot?.name || undefined} reserveEventLine
        actions={snapshot ? <>
          {!canScreen || !tvs.view ? null : air ? <>
            <p className={airStyles.air} data-tone={air.tone} role="status">{air.text}</p>
            <ProductButton type="button" variant="secondary" onClick={() => setScreenAt({ at: "lower" })}>내리기</ProductButton>
          </> : <ProductButton type="button" variant="secondary" icon={<MonitorIcon />} data-entry-screen="" onClick={() => setScreenAt(startScreen)}>화면에 띄우기</ProductButton>}
          <span ref={setMenuSlot} className={styles.menuSlot} />
        </> : null} />
    </div>
  );
  const screenFlow = screenAt && snapshot && canScreen ? (
    <EntryScreenFlow eventId={eventId} slug={snapshot.slug} desks={places} canNames={snapshot.canNames} tvs={tvs} flow={screenAt} setFlow={setScreenAt} />
  ) : null;
  if (setup === null) return <>{head}<p className={styles.loading} role="status">{CONSOLE_PAGES.operations.label} 화면을 불러오고 있습니다.</p></>;
  if (setup) {
    return <OperationsWorkspace eventId={eventId} publicBase={publicBase} receiveHref={`${base}/operations`} />;
  }
  if (!snapshot) {
    return <>{head}{error ? (
      <section className={styles.panel}>
        <p role="alert">{error}</p>
        <ProductButton type="button" variant="primary" onClick={() => void load()}>다시 불러오기</ProductButton>
      </section>
    ) : <p className={styles.loading} role="status">{CONSOLE_PAGES.operations.label} 화면을 불러오고 있습니다.</p>}</>;
  }

  const over = snapshot.stage === "ENDED" || snapshot.stage === "ARCHIVED";
  // Without field permission there is nothing to receive with: show the read-only setup view.
  const boothWork = snapshot.staffBooths && snapshot.canBooth;
  if (!snapshot.canRun && !boothWork && !over) return <OperationsWorkspace eventId={eventId} publicBase={publicBase} />;
  // A STAFF-mode booth is worked here even with no desk running (booth-only events, desks paused).
  const running = (snapshot.canRun && snapshot.desks.some((item) => item.open && (item.action === "IN" || item.action === "OUT"))) || boothWork;
  if (snapshot.stage === "LIVE" && running) {
    return (
      <>
        {head}
        <StaffEventWork eventId={eventId} embedded={{
          slug: snapshot.slug, publicBase, setupHref, menuSlot,
          onsiteHref: snapshot.canRegister ? consolePageHref("participantOnsite", eventId) ?? null : null,
          menuItems: [
            ...(air ? [{ key: "tv", label: "TV 보기·바꾸기", onSelect: () => setScreenAt({ at: "on", menu: true }) }] : []),
            ...(snapshot.canPrepare ? [{ key: "setup", label: "출입구·담당자", onSelect: () => { if (confirmLeave()) router.push(setupHref); } }] : []),
          ],
        }} />
        {screenFlow}
      </>
    );
  }

  const paused = snapshot.stage === "LIVE";
  const ready = snapshot.stage === "READY";
  const title = over ? "끝난 행사입니다" : paused ? "입장을 받지 않고 있습니다" : ready ? "아직 행사 시작 전입니다" : "행사 준비를 먼저 마쳐 주세요";
  const lead = over ? "출입 기록은 결과 보고서에서 확인합니다." : paused ? "다시 받으면 이 화면에서 바로 처리합니다." : ready ? "시작하면 이 화면에서 바로 입장을 받습니다." : "남은 준비를 마치면 이 화면에서 행사를 시작할 수 있습니다.";
  return (
    <>
      {head}
      <section id="ops-entry" className={styles.panel} aria-labelledby="ops-entry-title">
        <h2 id="ops-entry-title" className={styles.title}>{title}</h2>
        <p className={styles.lead}>{lead}</p>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        {over ? (
          <ProductLink variant="primary" href={`${base}/reports`}>결과 보고서 보기</ProductLink>
        ) : paused ? (
          <ProductButton type="button" variant="primary" className={styles.cta} aria-haspopup="dialog" disabled={!snapshot.canPrepare} onClick={() => setAsking("resume")}>다시 받기</ProductButton>
        ) : ready ? (
          snapshot.canStart ? (
            <ProductButton type="button" variant="primary" className={styles.cta} aria-haspopup="dialog" onClick={() => setAsking("start")}>행사 시작</ProductButton>
          ) : <p className={styles.lead}>행사 설정 권한이 있는 사람이 시작할 수 있습니다.</p>
        ) : (
          <ProductLink variant="primary" href={base}>남은 준비 보기</ProductLink>
        )}
        {!over ? (
          <div className={styles.quiet}>
            {desk ? (
              <DeskPoster eventName={snapshot.name} slug={snapshot.slug} deskId={desk.id} deskName={desk.name || "입장"} nametag={desk.nametag} publicBase={publicBase}
                trigger={(open) => <ProductButton type="button" variant="ghost" onClick={open}>안내판 인쇄</ProductButton>} />
            ) : snapshot.canPrepare ? (
              <ProductButton type="button" variant="ghost" aria-haspopup="dialog" onClick={() => setAsking("poster")}>안내판 준비</ProductButton>
            ) : null}
            {snapshot.canPrepare ? <ProductLink variant="ghost" href={setupHref}>출입구·담당자</ProductLink> : null}
          </div>
        ) : null}
      </section>
      {screenFlow}
      {asking === "start" ? <StageSteps eventId={eventId} to="LIVE" can={snapshot.can} onClose={() => setAsking("")} onChanged={() => void load()} />
        : asking ? <GateSteps eventId={eventId} why={asking} onClose={() => setAsking("")} onChanged={() => void load()} /> : null}
    </>
  );
}
