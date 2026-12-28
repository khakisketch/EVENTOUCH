"use client";

// 참가자 › 참가 접수 (V3.3, 2026-12-02; W11: 「어떻게 받는지」). 공개 접수의 열기·닫기, 참가 확정 방식(자동 확정 / 운영자 승인),
// 정원, 재입장, 연락처 인증과 참가자 문의처를 한 화면에서 관리한다. 모두 기존 명령이다: 접수 정책은 event.basics.save
// (settings 권한, 행사 설정과 같은 페이로드 빌더), 접수 열기는 form.publish(초안 게시와 접수 열기를 함께 한다),
// 닫기는 form.close(participants 권한), 문의처는 contact.save. 새 설정(접수 마감일 등)은 없다. 양식 게시는 이 화면이 아니라
// 행사 페이지 › 신청 양식에서만 한다(W11): 여기는 한 줄 요약 링크와, 닫힌 접수를 초안 게시와 함께 여는 「접수 열기」만 둔다.
import { iGaParticle } from "../../../../../../lib/korean-particle.cjs";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { loginHrefForLocation } from "../../../../../auth-redirect";
import ProductButton from "../../../../../ui/ProductButton";
import ProductLink from "../../../../../ui/ProductLink";
import QRCode from "react-qr-code";
import ConsoleConfirm from "../../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../../console-ui/ConsoleDialog";
import ConsoleFormActions from "../../../../console-ui/ConsoleFormActions";
import ConsoleFeedback from "../../../../console-ui/ConsoleFeedback";
import ConsoleNotice from "../../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../../console-ui/ConsolePage";
import ConsoleStatePanel, { type ConsoleStateReason } from "../../../../console-ui/ConsoleStatePanel";
import ConsoleToast from "../../../../console-ui/ConsoleToast";
import { FormViewSwitch } from "../../../../console-ui/ConsoleViewSwitch";
import StatusPill from "../../../../console-ui/StatusPill";
import { useConsoleDraftGuard } from "../../../../console-draft-guard";
import { readCloseSnapshot, type CloseSnapshot } from "../../../../console-event-close";
import { useEventCloseHandoff } from "../../../../use-event-close-handoff";
import { parsePublishedRegisterFields, type PublishedField } from "../../../../../event/[slug]/register/register-data";
import { consoleFetch } from "../../../../../../lib/console-api";
import { useLiveReload } from "../../../../../../lib/live-changes";
import { canWriteEvent } from "../../../../../../lib/event-capabilities";
import { CAPACITY_MESSAGE, intakePolicySavePayload, carryPolicyConflicts, mergePolicyDraft, policyOf, POLICY_FIELD_LABEL, readBasics, type Basics, type IntakePolicy, type PolicyField } from "../../../../../../lib/event-basics-payload";
import { canOpenIntake, formPublishSuccessMessage, formSummaryLink, formSyncState, intakeStatusLabel } from "../../../../../../lib/form-publish-label";
import { participantContactOf, publicRecoveryContact } from "../../../../../../lib/public-recovery-contact";
import { isRecoveryBlocked, useVerificationMode } from "../../../../../../lib/use-verification-mode";
import { INTAKE_COMMAND_LABEL, useIntakeWrites, type IntakeCommand } from "./use-intake-writes";
import styles from "./registration.module.css";

type DraftField = { id: string; label: string; type: string; required: boolean; options: string[] };
type Ready = {
  kind: "ready";
  name: string;
  slug: string;
  stage: string;
  closeSnapshot: CloseSnapshot;
  role: string;
  userId: string;
  memberships: Array<{ accountId: string; eventId: string; write?: unknown }>;
  basics: Basics;
  registrationOpen: boolean;
  formVersion: number;
  publishedVersion: number;
  consentText: string;
  consentVersion: number;
  fields: DraftField[];
  publishedFields: PublishedField[] | null;
  participantContact: string;
  recoveryContact: string;
  counts: { active: number; pending: number; waitlist: number };
};
type State = { kind: "loading" } | { kind: "failed"; message: string; reason?: ConsoleStateReason } | Ready;

const CONTACT_MAX = 200;
// 서버가 저장하는 모양(공백을 한 칸으로, 앞뒤 공백 제거, 200자)과 같게 맞춘다.
function normalizeContact(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, CONTACT_MAX);
}
function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function str(value: unknown): string { return typeof value === "string" ? value : ""; }

function draftFieldsFrom(value: unknown): DraftField[] {
  return Array.isArray(value) ? value.flatMap((item) => {
    const field = record(item);
    if (!field || typeof field.id !== "string" || !field.id) return [];
    return [{ id: field.id, label: str(field.label), type: str(field.type), required: field.required === true,
      options: Array.isArray(field.options) ? field.options.filter((option): option is string => typeof option === "string") : [] }];
  }) : [];
}

const POLICY_NO_WRITE_REASON = "접수 정책 저장은 행사 정보 변경 권한이 필요합니다. 필요하면 담당 행사 운영자에게 요청하세요.";
const CONTACT_NO_WRITE_REASON = "참가자 문의처 저장은 행사 정보 변경 권한이 필요합니다. 접수 열기·닫기 권한과는 별개이며, 필요하면 담당 행사 운영자에게 요청하세요.";
const INTAKE_NO_WRITE_REASON = "접수 게시·마감은 참가자 쓰기 권한이 필요합니다. 행사 정보 권한과는 별개이며, 필요하면 담당 행사 운영자에게 요청하세요.";
const ARCHIVED_REASON = "보관된 행사는 읽기 전용입니다";

export default function RegistrationWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const verificationMode = useVerificationMode();
  const closeHref = useEventCloseHandoff(eventId);
  const [state, setState] = useState<State>({ kind: "loading" });
  const loadedEventRef = useRef<string | null>(null);
  const activeEventRef = useRef(eventId);
  activeEventRef.current = eventId;
  const [policy, setPolicy] = useState<IntakePolicy | null>(null);
  const [contactDraft, setContactDraft] = useState("");
  const [capacityError, setCapacityError] = useState<string | null>(null);
  const [closeAsk, setCloseAsk] = useState(false);
  const [publishAsk, setPublishAsk] = useState(false);
  // W36: settings are read on the page and edited in a drawer. Closing a drawer keeps the draft (the row says 「저장 안 됨」).
  const [drawer, setDrawer] = useState<"policy" | "contact" | "qr" | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "done" | "failed">("idle");
  useEffect(() => {
    if (copyState !== "done") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [copyState]);
  // Policy fields the operator edited that another screen changed to something else: the choice is theirs (「내 입력으로 계속 / 최신 사용」).
  const [policyConflict, setPolicyConflict] = useState<{ fields: PolicyField[]; latest: IntakePolicy } | null>(null);
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);
  const policyConflictRef = useRef<{ fields: PolicyField[]; latest: IntakePolicy } | null>(null);
  policyConflictRef.current = policyConflict;
  const [loadNote, setFailureNote] = useState<string | null>(null);
  // Mirrors of the independently dirty inputs and their loaded baselines: a refresh after another write keeps what
  // the operator is still typing (a dirty form against its previous baseline).
  const liveRef = useRef<{ state: State; policy: IntakePolicy | null; contact: string }>({ state: { kind: "loading" }, policy: null, contact: "" });
  useEffect(() => { liveRef.current = { state, policy, contact: contactDraft }; });

  async function load(silent: boolean): Promise<boolean> {
    const selected = eventId;
    const keep = () => silent || (loadedEventRef.current === selected && liveRef.current.state.kind === "ready");
    if (!keep()) setState({ kind: "loading" });
    const fail = (message: string, reason?: ConsoleStateReason) => {
      if (keep()) { setFailureNote(`${message} 작성 중인 내용은 유지됩니다.`); return false; }
      setState({ kind: "failed", message, reason });
      return false;
    };
    try {
      const [meRes, bootRes] = await Promise.all([
        consoleFetch("/api/auth/me", { cache: "no-store" }),
        consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" }),
      ]);
      if (activeEventRef.current !== selected) return false;
      if (meRes.status === 401 || bootRes.status === 401) {
        if (keep()) return fail("최신 내용을 불러오지 못했습니다. 로그인과 접근 권한을 확인하세요.");
        router.push(loginHrefForLocation(window.location.pathname, window.location.search));
        return false;
      }
      const me = record(record(await meRes.json().catch(() => null))?.user);
      const bootstrap = record(record(await bootRes.json().catch(() => null))?.state);
      if (activeEventRef.current !== selected) return false;
      if (!meRes.ok || !bootRes.ok || !me || !bootstrap) return fail("참가 접수를 불러오지 못했습니다.");
      const event = Array.isArray(bootstrap.events) ? bootstrap.events.map(record).find((item) => item?.id === eventId) : null;
      const workspace = record(record(bootstrap.workspaces)?.[eventId]);
      if (!event || !workspace) return fail("행사를 찾을 수 없습니다.", "notFound");
      const memberships = Array.isArray(bootstrap.memberships) ? bootstrap.memberships.flatMap((value) => {
        const row = record(value);
        return row && typeof row.accountId === "string" && typeof row.eventId === "string" ? [{ accountId: row.accountId, eventId: row.eventId, write: row.write }] : [];
      }) : [];
      if (![workspace.formVersion, workspace.publishedVersion, workspace.consentVersion].every((value) => Number.isSafeInteger(Number(value)) && value !== null && value !== undefined && value !== "") || typeof workspace.consentText !== "string") {
        return fail("참가 접수를 불러오지 못했습니다.");
      }
      const features = Array.isArray(event.features) ? event.features.filter((feature): feature is string => typeof feature === "string") : [];
      const people = (Array.isArray(workspace.participants) ? workspace.participants : []).map(record).filter((item): item is Record<string, unknown> => item !== null);
      const basics = readBasics(event, workspace);
      const contact = participantContactOf(workspace);
      const live = liveRef.current;
      const previous = live.state.kind === "ready" ? live.state : null;
      loadedEventRef.current = selected;
      // A confirmation left over from before this read must not send against the new state (another tab may have opened the intake).
      setPublishAsk(false);
      setState({
        kind: "ready",
        name: str(event.name) || eventId,
        slug: str(event.slug),
        stage: str(event.stage).toUpperCase(),
        closeSnapshot: readCloseSnapshot(event, workspace),
        role: str(me.role), userId: str(me.id), memberships, basics,
        registrationOpen: workspace.registrationOpen === true,
        formVersion: Number(workspace.formVersion) || 0,
        publishedVersion: Number(workspace.publishedVersion) || 0,
        consentText: str(workspace.consentText),
        consentVersion: Number(workspace.consentVersion) || 1,
        fields: draftFieldsFrom(workspace.fields),
        publishedFields: parsePublishedRegisterFields(workspace.publishedFields, "workspace"),
        participantContact: contact,
        recoveryContact: publicRecoveryContact(workspace, features),
        counts: {
          active: people.filter((person) => person.status !== "CANCELLED" && person.cancelled !== true).length,
          pending: people.filter((person) => person.status === "PENDING").length,
          waitlist: people.filter((person) => person.status === "WAITLIST").length,
        },
      });
      // A clean form takes the fresh values; a form the operator edited keeps its edits (the baseline moved, the choices stay).
      // Three-way merge per field (base = what the draft was written against): an untouched field takes the latest value, so it is
      // never reverted by the next save; a touched one keeps the draft, and a touched one another screen also changed is a conflict.
      if (!live.policy || !previous) {
        setPolicy(policyOf(basics));
      } else {
        const merge = mergePolicyDraft(policyOf(previous.basics), live.policy, policyOf(basics));
        setPolicy(merge.merged);
        // An unresolved clash outlives unrelated reloads (a 문의처 save, closing intake): it stays until the operator chooses.
        const fields = carryPolicyConflicts(policyConflictRef.current?.fields ?? [], merge.merged, policyOf(basics), merge.conflicts);
        setPolicyConflict(fields.length ? { fields, latest: policyOf(basics) } : null);
        // The notice stays until it is dismissed (a later quiet reload does not wipe it).
        if (merge.changedElsewhere.length) setPolicyNotice(`다른 화면에서 ${merge.changedElsewhere.map((field) => POLICY_FIELD_LABEL[field]).join("·")}${iGaParticle(POLICY_FIELD_LABEL[merge.changedElsewhere[merge.changedElsewhere.length - 1]])} 바뀌어 최신 값을 반영했습니다.`);
      }
      setContactDraft((current) => !previous || normalizeContact(current) === previous.participantContact || normalizeContact(current) === contact ? contact : current);
      return true;
    } catch {
      if (activeEventRef.current !== selected) return false;
      return fail("연결하지 못했습니다. 다시 시도하세요.");
    }
  }
  const readyState = state.kind === "ready" ? state : null;
  const writes = useIntakeWrites({
    eventId,
    archived: readyState?.stage === "ARCHIVED",
    reload: () => load(true),
    canWrite: (command: IntakeCommand) => Boolean(readyState) && canWriteEvent({ role: readyState!.role, userId: readyState!.userId, memberships: readyState!.memberships, eventId }, command),
  });

  useEffect(() => {
    loadedEventRef.current = null;
    liveRef.current = { state: { kind: "loading" }, policy: null, contact: "" };
    setPolicy(null); setContactDraft(""); setCapacityError(null); setCloseAsk(false); setPublishAsk(false); setDrawer(null); setCopyState("idle"); setPolicyConflict(null); setPolicyNotice(null); setFailureNote(null);
    void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  const policyDirty = Boolean(readyState && policy && JSON.stringify(policy) !== JSON.stringify(policyOf(readyState.basics)));
    const contactDirty = Boolean(readyState && normalizeContact(contactDraft) !== readyState.participantContact);
  useConsoleDraftGuard(
    policyDirty || contactDirty || Boolean(policyConflict) || Boolean(writes.pending) || writes.otherReceipt,
    writes.pending || writes.otherReceipt ? "응답을 확인하지 못한 요청이 있습니다. 페이지를 떠나기 전에 처리 결과를 확인하세요."
      : "저장하지 않은 접수 정책 변경이 있습니다. 페이지를 떠나면 사라집니다.",
  );

  useLiveReload(eventId, () => load(true), { held: !readyState || writes.locked });

  // An unconfirmed request or a policy clash is answered on the page, so no drawer may cover it.
  const needsPageAttention = Boolean(writes.pending) || Boolean(policyConflict) || Boolean(writes.conflict);
  useEffect(() => { if (needsPageAttention) setDrawer(null); }, [needsPageAttention]);

  const tabs = <FormViewSwitch eventId={eventId} current="participantRegistration" />;
  if (state.kind === "loading" || (state.kind === "ready" && loadedEventRef.current !== eventId)) {
    return <ConsolePage pageId="participantRegistration" titleSwitch={tabs} eventId={eventId}><ConsoleStatePanel kind="loading" shape="form" message="참가 접수를 불러오고 있습니다." /></ConsolePage>;
  }
  if (state.kind === "failed") {
    return <ConsolePage pageId="participantRegistration" titleSwitch={tabs} eventId={eventId}><ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={() => void load(false)} /></ConsolePage>;
  }

  const ready = state;
  const draftPolicy = policy ?? policyOf(ready.basics);
  const archived = ready.stage === "ARCHIVED";
  const capabilities = { role: ready.role, userId: ready.userId, memberships: ready.memberships, eventId };
  const canPolicy = canWriteEvent(capabilities, "event.basics.save");
  const canIntake = canWriteEvent(capabilities, "form.publish");
  const canContact = canWriteEvent(capabilities, "contact.save");
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  // The one verdict 신청 양식 uses too (form-publish-label.ts): the summary link and the open sentence read it.
  const sync = formSyncState({ fields: ready.fields, publishedFields: ready.publishedFields, formVersion: ready.formVersion, publishedVersion: ready.publishedVersion });
  const waiting = ready.stage === "DRAFT" && ready.registrationOpen;
  const publiclyOpen = ready.registrationOpen && (ready.stage === "READY" || ready.stage === "LIVE");
  const policyLocked = writes.locked || archived || !canPolicy || Boolean(policyConflict);
  const intakeLocked = writes.locked || archived || !canIntake;
  // 문의처는 settings 권한의 contact.save이므로 접수 열기·닫기 권한과 따로 잠근다.
  const contactLocked = writes.locked || archived || !canContact;
  // The seats left are read from the saved capacity: an unsaved box does not change what the server will accept.
  const savedCapacity = Number(ready.basics.capacity) || 0;
  const seatsLeft = savedCapacity > 0 ? Math.max(savedCapacity - ready.counts.active, 0) : null;
  // 「접수 열기」 is offered only where the open is possible (form-publish-label.ts): a closed intake of a 운영 준비·진행 중 행사.
  const intakeOpenable = canOpenIntake(ready);
  const publishVariant = !policyDirty ? "primary" : "secondary";
  const formSummary = formSummaryLink(sync, ready.fields.length);

  function savePolicy() {
    if (policyLocked || !policyDirty) return;
    const payload = intakePolicySavePayload(ready.basics, draftPolicy);
    if (!payload) { setCapacityError(CAPACITY_MESSAGE); document.getElementById("registration-capacity")?.focus(); return; }
    setCapacityError(null);
    void writes.run("event.basics.save", payload, "접수 정책을 저장했습니다. 기존 신청 상태는 바뀌지 않았습니다.").then((saved) => { if (saved) setDrawer(null); });
  }
  function saveContact() {
    if (contactLocked || !contactDirty) return;
    const next = normalizeContact(contactDraft);
    void writes.run("contact.save", { participantContact: next }, next ? "참가자 문의처를 저장했습니다." : "참가자 문의처를 비웠습니다.").then((saved) => { if (saved) setDrawer(null); });
  }
  // 접수 열기 always asks first: it publishes the saved draft together with the open.
  function publishForm() {
    if (intakeLocked || !intakeOpenable) return;
    setPublishAsk(true);
  }
  function confirmPublish() {
    setPublishAsk(false);
    if (intakeLocked || !intakeOpenable) return;
    // Omitted consent text leaves the stored notice as it is; the form screen owns its editing.
    void writes.run("form.publish",
      { expectedFormVersion: ready.formVersion, expectedConsentVersion: ready.consentVersion, expectedConsentText: ready.consentText },
      formPublishSuccessMessage(ready));
  }

  const bandLine = ready.stage === "READY" || ready.stage === "LIVE"
    ? <>게시된 양식 버전 {ready.publishedVersion}</>
    : ready.stage === "DRAFT"
      // 기획 단계는 공개 접수가 열리지 않는다. 게시한 양식은 "접수 대기"로 말하고, 운영 준비로 바꾸면 열린다.
      ? waiting
        ? <>양식 게시됨 · 접수 대기 (행사 단계를 운영 준비로 바꾸면 열립니다)</>
        : <>현재 접수 닫힘 · {ready.publishedVersion ? `게시된 양식 ${ready.publishedVersion}회차` : "아직 게시한 양식이 없습니다"}</>
      // ENDED cannot publicly accept whatever the flag says, so the stored line names itself as a setting.
      : <>현재 {ready.registrationOpen ? "접수 중" : "접수 닫힘"} (설정) · 게시된 양식 버전 {ready.publishedVersion}</>;
  // Only an opening publishes the draft from here (W11), so the sentence is shown only where 「접수 열기」 is.
  const changeLine = !intakeOpenable || archived ? null
    : sync.state === "unpublished" ? `아직 게시한 양식이 없습니다 · 열면 신청 항목 ${ready.fields.length}개가 함께 공개됩니다`
    : sync.state === "unreadable" ? "게시본을 확인하지 못했습니다 · 열면 저장된 신청 항목이 함께 공개됩니다"
    : sync.state === "changed" ? (sync.changes ? `게시본(버전 ${ready.publishedVersion})과 다른 변경 ${sync.changes}건 · 열면 함께 공개됩니다` : "게시본과 다른 변경이 있을 수 있습니다 · 열면 함께 공개됩니다")
    : null;

  // The saved values: what the page lists. An unsaved draft is only marked, never shown as the current rule.
  const saved = policyOf(ready.basics);
  const registerPath = ready.slug ? `/event/${encodeURIComponent(ready.slug)}/register` : "";
  const registerUrl = publiclyOpen && registerPath ? `${window.location.origin}${registerPath}` : "";
  async function copyLink() {
    let copied = false;
    try {
      if (navigator.clipboard) { await navigator.clipboard.writeText(registerUrl); copied = true; }
    } catch { /* fall through to the selection copy */ }
    if (!copied) {
      // Plain-http addresses have no clipboard API.
      const area = document.createElement("textarea");
      area.value = registerUrl; area.setAttribute("readonly", ""); area.style.position = "fixed"; area.style.opacity = "0";
      document.body.appendChild(area); area.select();
      copied = document.execCommand("copy"); area.remove();
    }
    setCopyState(copied ? "done" : "failed");
  }
  const drawerFailure = writes.failure ? <p className={styles.fieldError} role="alert">{writes.failure.message}</p> : null;

  return (
    <ConsolePage
      pageId="participantRegistration"
      titleSwitch={tabs}
      eventId={eventId}
      eventName={ready.name}
      closeSnapshot={ready.closeSnapshot}
      feedback={<>
        {archived ? <ConsoleFeedback kind="warning">보관된 행사는 읽기 전용입니다. 접수 정책을 볼 수 있지만 저장·게시·닫기는 할 수 없습니다.</ConsoleFeedback> : null}
        {writes.failure ? <ConsoleFeedback kind="error" id="registration-error">{writes.failure.message}</ConsoleFeedback> : null}
        {writes.conflict === "basics" ? <ConsoleFeedback kind="warning">다른 화면에서 행사 정보가 바뀌어 최신 내용을 다시 불러왔습니다. 입력한 접수 정책은 그대로 두었습니다. 확인한 뒤 다시 저장하세요.</ConsoleFeedback> : null}
        {writes.conflict === "form" ? <ConsoleFeedback kind="warning">다른 작업에서 신청 양식이 바뀌어 이번 게시는 반영되지 않았습니다. 최신 내용을 다시 불러왔으니 확인한 뒤 다시 게시하세요.</ConsoleFeedback> : null}
        {loadNote ? <ConsoleFeedback kind="warning">{loadNote}</ConsoleFeedback> : null}
        {writes.refreshing ? <ConsoleFeedback kind="info">최신 내용을 불러오고 있습니다.</ConsoleFeedback> : null}
        {writes.otherReceipt && !writes.pending ? <ConsoleFeedback kind="warning">이전 행사 설정 또는 신청 양식의 처리 결과를 화면 위에서 먼저 확인하세요. 서버 확인은 요청을 다시 보내지 않습니다.</ConsoleFeedback> : null}
      </>}
    >
      {writes.pending ? <section className={styles.recovery} aria-labelledby="intake-recovery-heading">
        <h2 id="intake-recovery-heading" tabIndex={-1} className={styles.title}>참가 접수 처리 확인 필요</h2>
        <p>{INTAKE_COMMAND_LABEL[writes.pending.command]} 요청이 반영됐을 수 있습니다. 서버 확인은 요청을 다시 보내지 않습니다.</p>
        {archived || !canWriteEvent(capabilities, writes.pending.command) ? <p>현재 권한이나 행사 상태에서는 같은 요청을 다시 보낼 수 없습니다. 서버 처리 확인이나 담당자 확인을 이용하세요.</p> : null}
        {writes.recoveryError ? <p role="alert">{writes.recoveryError}</p> : null}
        <div className={styles.recoveryActions}>
          <ProductButton type="button" variant="secondary" disabled={writes.busy || writes.checking || writes.abandonAsk || writes.operatorChanged} onClick={() => void writes.check()}>{writes.checking ? "확인 중…" : "서버 처리 확인"}</ProductButton>
          <ProductButton type="button" variant="secondary" disabled={writes.busy || writes.checking || writes.abandonAsk || archived || writes.operatorChanged || !canWriteEvent(capabilities, writes.pending.command)} onClick={() => void writes.retry()}>같은 요청 다시 시도</ProductButton>
          <ProductButton type="button" variant="ghost" disabled={writes.busy || writes.checking || writes.abandonAsk} onClick={() => writes.setAbandonAsk(true)}>확인 전 그만두기</ProductButton>
        </div>
        {writes.abandonAsk ? <ConsoleConfirm summary="이미 반영된 설정은 취소되지 않습니다. 확인을 그만두고 최신 내용을 확인할까요?" confirmLabel="확인 그만두기" onConfirm={writes.abandon} onCancel={() => writes.setAbandonAsk(false)} /> : null}
      </section> : null}

      <section className={`${styles.band} ${ready.registrationOpen ? styles.bandOpen : styles.bandClosed}`} aria-labelledby="registration-band-title">
        <span className={styles.bandDot} data-open={ready.registrationOpen && !waiting} aria-hidden="true" />
        <div className={styles.bandText}>
          <h2 id="registration-band-title" className={styles.bandTitle}>{intakeStatusLabel(ready)}<span className="sr-only"> · 온라인 참가 접수</span></h2>
          <p className={styles.help} role="status">{bandLine}</p>
          {changeLine ? <p className={styles.changeNote}>{changeLine}</p> : null}
          {!canIntake ? <p className={styles.help} role="note">{INTAKE_NO_WRITE_REASON}</p> : null}
          {ready.stage === "DRAFT" && !ready.registrationOpen ? <p className={styles.help} role="note">공개 접수: 닫힘 — 기획 단계에서는 공개 페이지가 열리지 않습니다. 접수를 열려면 양식을 게시하고, <ProductLink variant="ghost" href={closeHref(`${base}#event-stage`)}>진행 단계에서 운영 준비 단계로 전환</ProductLink>하세요.</p> : null}
          {ready.stage === "DRAFT" && ready.registrationOpen ? <p className={styles.help} role="note">공개 접수: 닫힘 — 기획 단계에서는 공개 페이지가 열리지 않아 참가 신청을 받을 수 없습니다. <ProductLink variant="ghost" href={closeHref(`${base}#event-stage`)}>진행 단계에서 운영 준비 단계로 전환</ProductLink>하면 게시된 양식대로 접수가 열립니다.</p> : null}
          {ready.stage === "ENDED" && ready.registrationOpen ? <p className={styles.help} role="note">공개 접수: 닫힘 — 종료된 행사에서는 신청을 받을 수 없습니다. 공개 신청 화면은 닫혀 있습니다. 보관하려면 접수를 닫으세요.</p> : null}
        </div>
        <dl className={styles.stats}>
          <div><dt>{savedCapacity > 0 ? "신청 / 정원" : "신청"}</dt><dd>{savedCapacity > 0 ? `${ready.counts.active} / ${savedCapacity}명` : `${ready.counts.active}명`}</dd></div>
          {seatsLeft !== null ? <div><dt>남은 자리</dt><dd>{seatsLeft}자리</dd></div> : null}
          <div>
            <dt>승인 대기</dt>
            <dd>{ready.counts.pending}명{ready.counts.pending > 0 ? <ProductLink variant="ghost" className={styles.statLink} href={closeHref(`${base}/participants?status=PENDING`)}>명단에서 검토 ›</ProductLink> : null}</dd>
          </div>
          {ready.counts.waitlist > 0 ? <div><dt>대기 명단</dt><dd>{ready.counts.waitlist}명</dd></div> : null}
        </dl>
        <div className={styles.bandActions}>
          {ready.registrationOpen ? <ProductButton type="button" variant="secondary" disabled={intakeLocked} title={archived ? ARCHIVED_REASON : !canIntake ? INTAKE_NO_WRITE_REASON : undefined} onClick={() => setCloseAsk(true)}>접수 닫기</ProductButton> : null}
          {intakeOpenable ? <ProductButton type="button" variant={publishVariant} disabled={intakeLocked} title={archived ? ARCHIVED_REASON : !canIntake ? INTAKE_NO_WRITE_REASON : undefined} onClick={publishForm}>{writes.busy ? "처리 중입니다" : "접수 열기"}</ProductButton> : null}
        </div>
        {publishAsk && intakeOpenable ? <ConsoleConfirm
          summary={`저장된 신청 양식을 게시하고 참가 접수를 열까요?${changeLine ? ` ${changeLine}.` : ""} 접수가 열리면 참가자가 바로 신청할 수 있습니다.`}
          confirmLabel="접수 열기" busy={writes.busy} onConfirm={confirmPublish} onCancel={() => setPublishAsk(false)}
        /> : null}
        {closeAsk ? <ConsoleConfirm
          summary="접수를 닫으면 새 신청을 받지 않습니다. 이미 접수된 참가자와 티켓은 유지됩니다. 접수를 닫을까요?"
          confirmLabel="접수 닫기"
          onConfirm={() => { setCloseAsk(false); void writes.run("form.close", {}, "접수를 닫았습니다."); }}
          onCancel={() => setCloseAsk(false)}
        /> : null}
      </section>


      {policyNotice ? <ConsoleNotice tone="info" role="status" roleOn="body" action={{ label: "확인", onClick: () => setPolicyNotice(null) }}>{policyNotice}</ConsoleNotice> : null}
      {policyConflict ? <section className={styles.recovery} aria-labelledby="policy-conflict-heading">
        <h2 id="policy-conflict-heading" tabIndex={-1} className={styles.title}>다른 화면에서도 바뀐 접수 정책이 있습니다</h2>
        <p>아래 항목은 내가 바꾼 값과 다른 화면에서 저장된 값이 다릅니다. 선택만으로 저장되지는 않습니다.</p>
        <table className={styles.compare}>
          <caption className="sr-only">최신 접수 정책과 내 입력 비교</caption>
          <thead><tr><th scope="col">항목</th><th scope="col">최신</th><th scope="col">내 입력</th></tr></thead>
          <tbody>{policyConflict.fields.map((field) => <tr key={field}>
            <th scope="row">{POLICY_FIELD_LABEL[field]}</th>
            <td>{policyValueText(field, policyConflict.latest[field])}</td>
            <td>{policyValueText(field, draftPolicy[field])}</td>
          </tr>)}</tbody>
        </table>
        <div className={styles.recoveryActions}>
          <ProductButton type="button" variant="ghost" disabled={writes.locked} onClick={() => setPolicyConflict(null)}>내 입력으로 계속</ProductButton>
          <ProductButton type="button" variant="ghost" disabled={writes.locked} onClick={() => { setPolicy({ ...draftPolicy, ...Object.fromEntries(policyConflict.fields.map((field) => [field, policyConflict.latest[field]])) } as IntakePolicy); setPolicyConflict(null); }}>최신 사용</ProductButton>
        </div>
      </section> : null}
      <section className={styles.block} aria-labelledby="registration-link-title">
        <h2 id="registration-link-title" className={styles.sectionTitle}>신청 링크</h2>
        {registerUrl ? <>
          <p className={styles.linkText} title={registerUrl}>{registerUrl}</p>
          <div className={styles.linkActions}>
            <ProductButton type="button" variant="primary" className={styles.copyButton} onClick={() => void copyLink()}>{copyState === "done" ? "복사됨" : "링크 복사"}</ProductButton>
            <ProductButton type="button" variant="secondary" onClick={() => setDrawer("qr")}>QR 보기</ProductButton>
            <ProductLink variant="secondary" href={registerPath} target="_blank" rel="noopener noreferrer">참가 신청 화면 보기<span className="sr-only"> (새 탭)</span></ProductLink>
          </div>
          <p className={copyState === "failed" ? styles.help : "sr-only"} role="status">{copyState === "failed" ? "복사하지 못했습니다. 주소를 선택해 복사하세요." : copyState === "done" ? "링크를 복사했습니다." : ""}</p>
        </> : <p className={styles.help}>접수가 열리면 여기에서 신청 링크를 복사하거나 QR로 보여 줄 수 있습니다.</p>}
      </section>

      <section className={styles.block} aria-labelledby="registration-settings-title">
        <div className={styles.blockHead}>
          <h2 id="registration-settings-title" className={styles.sectionTitle}>접수 설정</h2>
          {policyDirty ? <StatusPill tone="wait" size="sm" dot>저장 안 됨</StatusPill> : null}
          <ProductButton type="button" variant="secondary" onClick={() => setDrawer("policy")}>설정 변경</ProductButton>
        </div>
        {!canPolicy ? <p className={styles.help} role="note">{POLICY_NO_WRITE_REASON}</p> : null}
        <dl className={styles.rows}>
          <div><dt>참가 확정</dt><dd>{saved.approvalRequired ? "운영자 승인" : "자동 확정"}</dd></div>
          <div><dt>정원</dt><dd>{savedCapacity > 0 ? `${savedCapacity}명` : "제한 없음"}</dd></div>
          <div><dt>연락처 인증</dt><dd>{saved.verificationRequired ? "신청 전 인증" : "사용 안 함"}</dd></div>
          <div><dt>재입장</dt><dd>{saved.allowReentry ? "허용" : "허용 안 함"}</dd></div>
          <div>
            <dt>신청 항목</dt>
            <dd>
              <span>{ready.publishedVersion === 0 ? "아직 게시된 신청 양식이 없습니다" : ready.publishedFields?.length ? ready.publishedFields.map((field) => field.label).join(" · ") : ready.publishedFields ? "게시된 신청 항목이 없습니다" : "게시된 항목을 확인하지 못했습니다"}</span>
              <ProductLink variant="ghost" className={styles.formLink} href={`${base}/form`}>{formSummary}</ProductLink>
            </dd>
          </div>
          <div>
            <dt>문의처</dt>
            <dd>
              <span className={!ready.participantContact && !ready.recoveryContact ? styles.rowWarning : undefined}>
                {ready.participantContact || (ready.recoveryContact ? `장소 안내의 연락처 사용 (${ready.recoveryContact})` : "없음 · 티켓을 잃은 참가자가 연락할 곳이 없습니다")}
              </span>
              {contactDirty ? <StatusPill tone="wait" size="sm" dot>저장 안 됨</StatusPill> : null}
              <ProductButton type="button" variant="secondary" onClick={() => setDrawer("contact")}>{ready.participantContact ? "문의처 변경" : "문의처 입력"}</ProductButton>
            </dd>
          </div>
        </dl>
      </section>

      {drawer === "policy" ? <ConsoleDialog
        title="접수 설정 변경"
        presentation="drawer"
        onClose={() => setDrawer(null)}
        busy={writes.busy}
        footer={<ConsoleFormActions>
          <ProductButton type="button" variant="ghost" disabled={writes.busy} onClick={() => setDrawer(null)}>닫기</ProductButton>
          <ProductButton type="button" variant="primary" disabled={policyLocked || !policyDirty}
            title={archived ? ARCHIVED_REASON : !canPolicy ? POLICY_NO_WRITE_REASON : undefined} onClick={savePolicy}>접수 정책 저장</ProductButton>
        </ConsoleFormActions>}
      >
        <div className={styles.drawerBody}>
          {drawerFailure}
          <fieldset className={styles.choiceGroup} disabled={policyLocked}>
            <legend>참가 확정 방식</legend>
            <p className={styles.help}>행사에 맞는 신청 처리 방식을 선택하세요.</p>
            <div className={styles.cards}>
              <label className={styles.card}>
                <input type="radio" name="registration-approval" checked={!draftPolicy.approvalRequired} onChange={() => setPolicy({ ...draftPolicy, approvalRequired: false })} />
                <b>자동 확정</b>
                <span>신청이 접수되면 참가 확정 및 티켓 발급</span>
              </label>
              <label className={styles.card}>
                <input type="radio" name="registration-approval" checked={draftPolicy.approvalRequired} onChange={() => setPolicy({ ...draftPolicy, approvalRequired: true })} />
                <b>운영자 승인</b>
                <span>신청 자격을 검토한 뒤 참가 확정</span>
              </label>
            </div>
          </fieldset>
          {!canPolicy ? <p className={styles.help} role="note">{POLICY_NO_WRITE_REASON}</p> : null}
            <fieldset className={styles.fields} disabled={policyLocked}>
              <div className={styles.field}>
                <label htmlFor="registration-capacity">정원 (0 = 제한 없음)</label>
                <input id="registration-capacity" type="number" min={0} inputMode="numeric" placeholder="제한 없음"
                  value={draftPolicy.capacity === "0" ? "" : draftPolicy.capacity}
                  aria-invalid={capacityError ? true : undefined} aria-describedby="registration-capacity-help"
                  onChange={(event) => { setCapacityError(null); setPolicy({ ...draftPolicy, capacity: event.target.value }); }} />
              </div>
              <p className={styles.counts} id="registration-capacity-help">
                <span>현재 신청 {ready.counts.active}명</span>
                {seatsLeft !== null ? <span>{seatsLeft}자리 남음</span> : <span>정원 제한 없음</span>}
                {ready.counts.waitlist > 0 ? <span>대기 명단 {ready.counts.waitlist}명</span> : null}
              </p>
              {capacityError ? <p className={styles.fieldError} role="alert">{capacityError}</p> : null}
              <p className={styles.help}>
                {draftPolicy.approvalRequired
                  ? "정원에 도달하면 새 신청은 대기 명단에 올라가고, 운영자가 명단에서 확정합니다."
                  : "정원에 도달하면 새 신청은 받지 않습니다(정원 마감). 대기 명단으로 받으려면 운영자 승인을 선택하세요."}
                {" "}현재 신청 인원보다 적게는 줄일 수 없습니다.
              </p>
              <label className={styles.check}>
                <input type="checkbox" checked={draftPolicy.allowReentry} onChange={(event) => setPolicy({ ...draftPolicy, allowReentry: event.target.checked })} />
                퇴장 후 재입장 허용
              </label>
              <label className={styles.check}>
                <input type="checkbox" checked={draftPolicy.verificationRequired} onChange={(event) => setPolicy({ ...draftPolicy, verificationRequired: event.target.checked })} />
                참가 신청 전 연락처 인증 필요
              </label>
              <p className={styles.help}>인증번호는 신청자의 휴대전화로 발송됩니다. 발송 준비가 안 된 상태에서는 신청이 막히므로, 먼저 인증번호 1건을 테스트하세요.</p>
            </fieldset>
          <p className={styles.help}>정책 변경은 기존 신청 상태를 바꾸지 않습니다.</p>
        </div>
      </ConsoleDialog> : null}

      {drawer === "contact" ? <ConsoleDialog
        title="참가자 문의처"
        presentation="drawer"
        onClose={() => setDrawer(null)}
        busy={writes.busy}
        footer={<ConsoleFormActions>
          <ProductButton type="button" variant="ghost" disabled={writes.busy} onClick={() => setDrawer(null)}>닫기</ProductButton>
          <ProductButton type="button" variant="primary" disabled={contactLocked || !contactDirty}
            title={archived ? ARCHIVED_REASON : !canContact ? CONTACT_NO_WRITE_REASON : undefined} onClick={saveContact}>문의처 저장</ProductButton>
        </ConsoleFormActions>}
      >
        <div className={styles.drawerBody}>
          {drawerFailure}
          <div className={styles.contactRow}>
            <label className="sr-only" htmlFor="registration-contact">참가자 문의처</label>
            <input id="registration-contact" type="text" maxLength={CONTACT_MAX} value={contactDraft}
              placeholder="예: 운영 사무국 02-123-4567 · help@example.com"
              aria-describedby="registration-contact-help" disabled={contactLocked}
              aria-invalid={writes.failure?.field === "participantContact" || undefined}
              onChange={(event) => setContactDraft(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); saveContact(); } }} />
          </div>
            <p className={styles.help} id="registration-contact-help">티켓을 잃은 참가자와 신청 중 문제가 생긴 참가자에게 보여 줍니다. 전화번호나 이메일을 한 줄로 적으세요. (최대 {CONTACT_MAX}자)</p>
            {!canContact ? <p className={styles.help} role="note">{CONTACT_NO_WRITE_REASON}</p> : null}
            {!ready.participantContact && ready.recoveryContact ? <p className={styles.help} role="note">문의처가 비어 있어 장소 안내의 연락처({ready.recoveryContact})를 대신 보여 줍니다.</p> : null}
            {!ready.participantContact && !ready.recoveryContact ? <ConsoleFeedback kind="warning">
              {isRecoveryBlocked(verificationMode)
                ? <>
                  <p className={styles.help}>참가자 문의처가 없습니다. 문자로 티켓을 다시 연결할 수 없어, 문의처를 저장하기 전까지 티켓을 잃은 참가자는 물어볼 곳이 없습니다.</p>
                  <ProductLink variant="ghost" href={`${base}/content/venue`}>장소 안내의 문의 정보</ProductLink>
                </>
                : "참가자 문의처가 없습니다. 티켓을 잃은 참가자가 연락할 곳이 없습니다."}
            </ConsoleFeedback> : null}
        </div>
      </ConsoleDialog> : null}

      {drawer === "qr" && registerUrl ? <ConsoleDialog
        title="참가 신청 QR"
        onClose={() => setDrawer(null)}
        footer={<ConsoleFormActions><ProductButton type="button" variant="ghost" onClick={() => setDrawer(null)}>닫기</ProductButton></ConsoleFormActions>}
      >
        <div className={styles.qr}>
          <QRCode value={registerUrl} size={240} level="M" title="참가 신청 QR" />
          <p className={styles.linkText}>{registerUrl}</p>
        </div>
      </ConsoleDialog> : null}
      <ConsoleToast message={writes.notice ?? ""} />
    </ConsolePage>
  );
}

function policyValueText(field: PolicyField, value: string | boolean): string {
  if (field === "capacity") return value === "0" || value === "" ? "제한 없음" : `${value}명`;
  if (field === "approvalRequired") return value ? "운영자 승인" : "자동 확정";
  return value ? "켜짐" : "꺼짐";
}
