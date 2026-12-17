"use client";

// 독립 스크린 패널(대형 화면 창의 두 번째 탭, 2026-12-16 현장 장비 기획서 6.1~6.3·9.1).
// 스크린마다 고유 주소를 가진 읽기 전용 화면을 만들고, 이름·화면 내용·주소를 관리한다. 모든 쓰기는 확인(ConsoleConfirm)을
// 거쳐 screen.* 명령 하나로 나가며(영수증·불확실 잠금은 use-screens), 이 패널은 행사 대형 화면(workspace.display)을 건드리지 않는다.
// 화면 내용을 바꿔도 프로그램은 시작·공개·추첨되지 않는다: 무엇을 보여 줄지만 정한다.

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductInput from "../../../../ui/ProductInput";
import ProductSelect from "../../../../ui/ProductSelect";
import ConsoleChoiceGroup from "../../../console-ui/ConsoleChoiceGroup";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import StatusPill from "../../../console-ui/StatusPill";
import type { LiveDisplayOptions } from "../live/live-schedule";
import ScreenIssueDialog, { type IssuedScreen } from "./ScreenIssueDialog";
import {
  CHECKIN_SECONDS, CHECKIN_SECONDS_DEFAULT, NAME_POLICY_CHOICES, SCREEN_NAME_MAX,
  NAME_CHANGED_NOTE, POLICY_CHANGED_NOTE,
  connectedCount, contentChoices, contentLabel, contentPayload, contentSetWrite, issuedAddress, nextScreenName,
  policyDiscloses, policyDirty, policyDraftStale, policyForm, policySentence, policySummary, policyWrite, presenceChip, quoteNames, resultRows, resultSummary, screenNameIssue, startPolicyDraft,
  type ConsoleScreen, type PolicyDraft, type PolicyForm, type ResultRow, type ScreenContent, type ScreenDesk, type ScreenDrawProgram, type ScreensView, type ScreenWrite,
} from "./screens-model";
import { UNCERTAIN_NOTE, useScreenWriter, type ScreensRead } from "./use-screens";
import styles from "./screens-panel.module.css";

const ENDED_REASON = "종료된 행사에서는 스크린 주소를 새로 만들거나 다시 발급할 수 없습니다.";

export type ScreensPanelProps = {
  eventId: string;
  /** programs scope (display.set와 같은 권한), 보관된 행사가 아님. */
  canManage: boolean;
  /** settings scope: 공개 정보는 행사 설정 권한이 있어야 바꾼다. */
  canPolicy: boolean;
  /** 종료된 행사: 새 주소를 만들거나 다시 발급할 수 없다(서버가 409로 거절한다). 해제·삭제는 그대로. */
  eventEnded?: boolean;
  options: LiveDisplayOptions;
  desks: ScreenDesk[];
  /** 추첨 준비 화면을 올릴 수 있는 프로그램(열려 있고 자리가 남은 것). */
  programs?: ScreenDrawProgram[];
  /** 데스크·프로그램을 읽어 온 작업 목록이 정상인가. 아니면 목록 위에서 알리고 다시 읽게 한다. */
  context?: "loading" | "ready" | "error";
  onRetryContext?: () => void;
  view: ScreensView | null;
  read: ScreensRead;
  reload: () => Promise<ScreensView | null>;
  onBusyChange?: (busy: boolean) => void;
};

type AskKind = "content" | "reissue" | "revoke" | "delete" | "policy";
type Ask = {
  /** 확인이 놓이는 곳: 스크린 id(행 안) 또는 선택·전체·공개 정보. */
  scope: string;
  kind: AskKind;
  summary: string;
  confirmLabel: string;
  danger: boolean;
  write: ScreenWrite;
  /** 확인 때 본 이름: 결과 줄이 이름으로 말하게 한다. */
  names: Record<string, string>;
  title: string;
};
/** 알림·결과는 그것을 낳은 동작 옆에 놓인다: scope는 스크린 id(행 안) 또는 아래 예약어. */
type Message = { scope: string; tone: "info" | "success" | "warning" | "danger"; text: string };

const SCOPE_SELECTION = "@selection";
const SCOPE_ALL = "@all";
const SCOPE_POLICY = "@policy";
const SCOPE_ADD = "@add";
const SCOPE_LIST = "@list";
const RESERVED = new Set([SCOPE_SELECTION, SCOPE_ALL, SCOPE_POLICY, SCOPE_ADD, SCOPE_LIST]);

function rowSelector(scope: string): string {
  return RESERVED.has(scope) ? "[data-screen-manage]" : `[data-screen-manage="${scope}"]`;
}

function triggerSelector(scope: string): string {
  if (scope === SCOPE_SELECTION) return '[data-bulk-trigger="selection"]';
  if (scope === SCOPE_ALL) return '[data-bulk-trigger="all"]';
  if (scope === SCOPE_POLICY) return "[data-policy-save]";
  return `[data-screen-manage="${scope}"]`;
}
const ADD_FIELD = "[data-screen-add]";
const HEADING = "[data-screens-heading]";

/** 화면 내용 고르기: 고정 화면, 데스크별 체크인 결과(표시 시간 5~30초), 프로그램 장면. */
function ContentPicker({ idBase, options, desks, programs, disabled, actionLabel, onSubmit }: {
  idBase: string; options: LiveDisplayOptions; desks: ScreenDesk[]; programs: ScreenDrawProgram[]; disabled: boolean; actionLabel: string;
  onSubmit: (content: ScreenContent, label: string) => void;
}) {
  const choices = contentChoices(options, desks, programs);
  const [value, setValue] = useState("");
  const [seconds, setSeconds] = useState(String(CHECKIN_SECONDS_DEFAULT));
  const current = choices.find((choice) => choice.value === value);
  const content = current ? contentPayload(current.value, Number(seconds)) : null;
  const group = (name: "fixed" | "desk" | "program") => choices.filter((choice) => choice.group === name);
  return (
    <div className={styles.inline}>
      <div className={styles.field}>
        <label htmlFor={`${idBase}-content`}>화면 내용</label>
        <ProductSelect id={`${idBase}-content`} aria-describedby={`${idBase}-content-hint`} value={current ? value : ""} disabled={disabled} onChange={(event) => setValue(event.target.value)}>
          <option value="">내용을 고르세요</option>
          <optgroup label="기본 화면">{group("fixed").map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</optgroup>
          {group("desk").length ? <optgroup label="데스크 체크인 결과">{group("desk").map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</optgroup> : null}
          {group("program").length ? <optgroup label="프로그램 장면">{group("program").map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</optgroup> : null}
        </ProductSelect>
        <p className={styles.note} id={`${idBase}-content-hint`}>‘프로그램 장면’을 고르면 이 TV는 그 프로그램에 고정됩니다. ‘행사 대형 화면과 같게’로 둔 스크린은 프로그램 화면에서 ‘…’ 화면 띄우기를 누를 때마다 함께 바뀝니다.</p>
      </div>
      {current?.group === "desk" ? (
        <div className={styles.field}>
          <label htmlFor={`${idBase}-seconds`}>결과 표시 시간</label>
          <ProductSelect id={`${idBase}-seconds`} value={seconds} disabled={disabled} onChange={(event) => setSeconds(event.target.value)}>
            {CHECKIN_SECONDS.map((item) => <option key={item} value={item}>{item}초</option>)}
          </ProductSelect>
        </div>
      ) : null}
      <ProductButton type="button" variant="ghost" disabled={disabled || !content || !current}
        onClick={() => { if (content && current) onSubmit(content, current.group === "desk" ? `${current.label} · ${seconds}초` : current.label); }}>{actionLabel}</ProductButton>
    </div>
  );
}

function ScreenRow({ screen, label, canManage, locked, ended, expanded, selected, options, desks, programs, renderAsk, renderNotes, onToggleSelect, onToggleOpen, onRename, onAskContent, onAskDanger }: {
  screen: ConsoleScreen; label: string; canManage: boolean; locked: boolean; ended: boolean; expanded: boolean; selected: boolean;
  options: LiveDisplayOptions; desks: ScreenDesk[]; programs: ScreenDrawProgram[];
  renderAsk: (scope: string, kinds: AskKind[]) => ReactNode;
  renderNotes: (scope: string) => ReactNode;
  onToggleSelect: () => void; onToggleOpen: () => void;
  /** done()은 쓰기가 확인된 뒤에만 불린다: 실패하면 입력하던 이름이 남는다. */
  onRename: (name: string, done: () => void) => void;
  onAskContent: (content: ScreenContent, contentName: string) => void;
  onAskDanger: (kind: "reissue" | "revoke" | "delete") => void;
}) {
  const chip = presenceChip(screen);
  // 입력을 시작할 때 본 revision을 같이 둔다: 그사이 스크린이 바뀌었으면 그 입력은 낡았으니 버리고 알린다.
  // 이름이 그대로면(다른 값만 바뀐 revision 변화) 입력은 그대로 이어 간다: 저장은 지금 revision으로 한다.
  const [draft, setDraft] = useState<{ text: string; base: number; baseName: string } | null>(null);
  const draftLive = draft && (draft.base === screen.revision || draft.baseName === screen.name) ? draft : null;
  const draftStale = draft !== null && draftLive === null;
  const nameValue = draftLive?.text ?? screen.name;
  const renameIssue = screenNameIssue(nameValue);
  const manageId = `screen-manage-${screen.id}`;
  const chipTone = chip.tone;
  return (
    <li data-screen-id={screen.id}>
      <div className={`${styles.row} ${canManage ? "" : styles.rowReadOnly}`}>
        {canManage ? (
          <label className={styles.check}>
            <input type="checkbox" checked={selected} onChange={onToggleSelect} aria-label={`${screen.name} 선택`} />
          </label>
        ) : null}
        <div className={styles.main}>
          <span className={styles.name} data-screen-name>{screen.name}</span>
          <span className={styles.content} data-screen-content>{label}</span>
        </div>
        <div className={styles.rowEnd}>
          <StatusPill tone={chipTone} dot size="sm" title={chip.hint}>{chip.label}</StatusPill>
          {canManage ? (
            <ProductButton type="button" variant="ghost" aria-expanded={expanded} aria-controls={manageId} aria-label={`${screen.name} 관리`} data-screen-manage={screen.id} onClick={onToggleOpen}>관리</ProductButton>
          ) : null}
        </div>
      </div>
      {canManage && expanded ? (
        <div className={styles.manageBox} id={manageId}>
          <section aria-label="이름 변경">
            <h4>이름 변경</h4>
            <form className={styles.inline} onSubmit={(event: FormEvent) => {
              event.preventDefault();
              if (renameIssue || locked || nameValue.trim() === screen.name) return;
              onRename(nameValue.trim(), () => setDraft(null));
            }}>
              <div className={styles.field}>
                <label htmlFor={`${manageId}-name`}>스크린 이름</label>
                <ProductInput id={`${manageId}-name`} value={nameValue} maxLength={SCREEN_NAME_MAX + 5} disabled={locked}
                  onChange={(event) => setDraft({ text: event.target.value, base: screen.revision, baseName: screen.name })} aria-invalid={renameIssue ? true : undefined} />
              </div>
              <ProductButton type="submit" variant="ghost" disabled={locked || Boolean(renameIssue) || nameValue.trim() === screen.name}>이름 저장</ProductButton>
            </form>
            {renameIssue && draftLive ? <p className={styles.note} role="status">{renameIssue}</p> : null}
            {draftStale ? <p className={styles.note} role="status">{NAME_CHANGED_NOTE}</p> : null}
            {renderNotes(`${screen.id}:name`)}
          </section>
          <section aria-label="화면 내용">
            <h4>화면 내용</h4>
            <p className={styles.note}>지금: <b>{label}</b></p>
            <ContentPicker idBase={manageId} options={options} desks={desks} programs={programs} disabled={locked} actionLabel="이 스크린에 적용" onSubmit={onAskContent} />
            {renderAsk(screen.id, ["content"])}
            {renderNotes(screen.id)}
          </section>
          <section aria-label="주소와 삭제">
            <h4>주소</h4>
            <div className={styles.actions}>
              <ProductButton type="button" variant="ghost" disabled={locked || ended} title={ended ? ENDED_REASON : undefined} onClick={() => onAskDanger("reissue")}>주소 재발급</ProductButton>
              <ProductButton type="button" variant="ghost" disabled={locked || Boolean(screen.revokedAt)} onClick={() => onAskDanger("revoke")}>접근 해제</ProductButton>
              <ProductButton type="button" variant="ghost" disabled={locked} onClick={() => onAskDanger("delete")}>삭제</ProductButton>
            </div>
            {renderAsk(screen.id, ["reissue", "revoke", "delete"])}
            {renderNotes(`${screen.id}:danger`)}
          </section>
        </div>
      ) : null}
    </li>
  );
}

export default function ScreensPanel({ eventId, canManage, canPolicy, eventEnded = false, options, desks, programs = [], context = "ready", onRetryContext, view, read, reload, onBusyChange }: ScreensPanelProps) {
  const writer = useScreenWriter(eventId);
  const screens = view?.screens ?? [];
  const policy = view?.screenPublic ?? null;
  const [selected, setSelected] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [bulk, setBulk] = useState<"selection" | "all" | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [results, setResults] = useState<{ scope: string; title: string; rows: ResultRow[] } | null>(null);
  const [issued, setIssued] = useState<IssuedScreen | null>(null);
  const [formDraft, setFormDraft] = useState<PolicyDraft | null>(null);
  const uid = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const uncertainRef = useRef<HTMLDivElement>(null);
  useEffect(() => { onBusyChange?.(writer.busy); }, [writer.busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const stale = read === "error";
  // 쓰기 잠금은 공통(처리 중·미확인·최신 상태 불명). 스크린 관리는 programs 권한, 공개 정보는 settings 권한이 따로 필요하다.
  const writeBlocked = writer.locked || stale;
  // 공개 정보 확인이 열려 있는 동안은 입력을 고정한다: 확인한 내용과 저장되는 내용이 달라지지 않게.
  const policyAsking = ask?.kind === "policy";
  const locked = writeBlocked || !canManage;
  const policyLocked = writeBlocked || !canPolicy;
  const uncertain = writer.uncertain || writer.held;
  const liveSelected = selected.filter((id) => screens.some((screen) => screen.id === id));
  const addName = nameDraft ?? nextScreenName(screens);
  const addIssue = nameDraft === null ? null : screenNameIssue(nameDraft);
  // 공개 정보 입력은 시작할 때 본 revision과 함께 든다: 다른 운영자가 그사이 바꿨으면 입력을 버리고 알린다.
  const draftStale = Boolean(policy && policyDraftStale(policy, formDraft));
  const draftLive = formDraft && !draftStale ? formDraft : null;
  const form: PolicyForm | null = draftLive?.form ?? (policy ? policyForm(policy) : null);
  const nameOf = (id: string) => screens.find((screen) => screen.id === id)?.name ?? "";
  const contextKnown = context === "ready";
  const labelOf = (screen: ConsoleScreen) => contentLabel(screen.content, options, desks, programs, contextKnown, screen.contentAt);

  useEffect(() => { if (draftStale && ask?.kind === "policy") setAsk(null); }, [draftStale, ask]);
  // 확인이 열려 있는 동안 잠금이 걸리면(미확인 응답·최신 상태 불명·권한 상실) 확인을 닫고 알린다: 버튼을 잠가 둔 채 남기지 않는다.
  useEffect(() => {
    if (!ask || !(ask.kind === "policy" ? policyLocked : locked)) return;
    setAsk(null);
    // 잠기면 일괄·행 조작부가 사라질 수 있어 알림은 목록 위(항상 보이는 곳)에 둔다.
    say(SCOPE_LIST, "warning", "처리 중이거나 최신 상태를 확인하지 못해 확인을 닫았습니다. 잠금이 풀리면 다시 시도하세요.");
  }, [ask, locked, policyLocked]);
  // 불확실 알림은 한 곳에만 있다: 생기면 시선이 그리로 가게 한다.
  useEffect(() => { if (uncertain) uncertainRef.current?.scrollIntoView?.({ block: "center" }); }, [uncertain]);

  // 초점은 쓸 수 있는 곳으로만 보낸다(잠긴 단추·사라진 행이면 다음 후보로): 마지막은 구역 제목이라 body로 떨어지지 않는다.
  function focusAfter(...selectors: string[]) {
    window.setTimeout(() => {
      const root = rootRef.current;
      if (!root) return;
      for (const selector of [...selectors, ADD_FIELD, HEADING]) {
        const target = root.querySelector<HTMLElement>(`${selector}:not(:disabled)`);
        if (target) { target.focus(); return; }
      }
    }, 0);
  }

  function noteScopeOf(item: Ask): string {
    return item.kind === "content" ? item.scope : item.kind === "policy" ? SCOPE_POLICY : `${item.scope}:danger`;
  }

  function say(scope: string, tone: Message["tone"], text: string) {
    setMessage({ scope, tone, text });
  }

  // 쓰기 한 번: 확인되면 onOk(true 반환), 거절이면 이유와 함께 목록을 새로 읽고(false), 불확실하면 잠근 채 위의 한 알림이 말한다.
  async function run(write: ScreenWrite, scope: string, onOk: (data: Record<string, unknown>) => void, onRejected?: (code: string) => string | null): Promise<boolean> {
    setMessage(null);
    const outcome = await writer.write(write);
    if (!outcome) return false;
    if (outcome.kind === "uncertain") return false;
    if (outcome.kind === "rejected") {
      const custom = onRejected?.(outcome.code) ?? null;
      say(scope, "danger",
        custom ?? (outcome.code === "SCREENS_CHANGED"
          ? "스크린 목록이 그사이 바뀌어 아무것도 적용하지 않았습니다. 목록을 새로 불러왔으니 확인한 뒤 다시 적용하세요."
          : outcome.code === "SCREEN_CHANGED"
            ? "스크린이 그사이 바뀌어 적용하지 않았습니다. 목록을 새로 불러왔으니 확인한 뒤 다시 시도하세요."
            : outcome.message));
      await reload();
      return false;
    }
    onOk(outcome.data);
    await reload();
    return true;
  }

  function submitAdd(event: FormEvent) {
    event.preventDefault();
    if (locked) return;
    const issue = screenNameIssue(addName);
    if (issue) { setNameDraft(addName); return; }
    void run({ command: "screen.create", payload: { name: addName.trim() } }, SCOPE_ADD, (data) => {
      setNameDraft(null);
      const screen = data.screen as { id?: unknown; name?: unknown } | undefined;
      setIssued({
        name: typeof screen?.name === "string" ? screen.name : addName.trim(), url: issuedAddress(data, window.location.origin)?.url ?? null, reissued: false,
        screenId: typeof screen?.id === "string" ? screen.id : undefined,
      });
    });
  }

  function askContent(scope: string, targets: string[] | "all", content: ScreenContent, contentName: string) {
    const ids = targets === "all" ? screens.map((screen) => screen.id) : targets;
    if (!ids.length) return;
    const names = Object.fromEntries(ids.map((id) => [id, nameOf(id)]));
    const list = quoteNames(ids.map((id) => names[id]));
    const subject = targets === "all" ? `전체 ${ids.length}대(${list})` : `${ids.length}대(${list})`;
    setResults(null);
    setMessage(null);
    setAsk({
      scope, kind: "content", danger: false, confirmLabel: "바꾸기", names, title: `‘${contentName}’ 적용 결과`,
      summary: `${subject}의 화면을 ‘${contentName}’(으)로 바꿀까요? 보이는 내용만 바뀌고 프로그램은 시작·공개·추첨되지 않습니다.`,
      write: contentSetWrite(targets, screens, content),
    });
  }

  function askDanger(screen: ConsoleScreen, kind: "reissue" | "revoke" | "delete") {
    setResults(null);
    setMessage(null);
    const scope = screen.id;
    const names = { [screen.id]: screen.name };
    if (kind === "reissue") {
      setAsk({ scope, kind, danger: true, confirmLabel: "재발급", names, title: "", write: { command: "screen.reissue", payload: { id: screen.id, expectedGeneration: screen.generation } },
        summary: `‘${screen.name}’의 새 주소를 발급할까요? 기존 주소는 바로 해제되어 그 주소로 열려 있던 화면은 끊깁니다.` });
    } else if (kind === "revoke") {
      setAsk({ scope, kind, danger: true, confirmLabel: "접근 해제", names, title: "", write: { command: "screen.revoke", payload: { id: screen.id, expectedGeneration: screen.generation } },
        summary: `‘${screen.name}’의 접근을 해제할까요? 이 주소로는 더 열 수 없습니다. 설정은 남고, 재발급하면 다시 쓸 수 있습니다.` });
    } else {
      setAsk({ scope, kind, danger: true, confirmLabel: "삭제", names, title: "", write: { command: "screen.delete", payload: { ids: [screen.id], expected: { [screen.id]: screen.revision } } },
        summary: `‘${screen.name}’을(를) 삭제할까요? 주소도 함께 끊기고 되돌릴 수 없습니다.` });
    }
  }

  // 확인이 열려 있는 동안 잠금이 걸리면(처리 중·미확인·최신 상태 불명) 확인도 막는다.
  function confirmAsk(current: Ask) {
    if (current.kind === "policy" ? policyLocked : locked) return;
    setAsk(null);
    const bulkScope = current.scope === SCOPE_SELECTION || current.scope === SCOPE_ALL;
    const noteScope = noteScopeOf(current);
    void run(current.write, noteScope, (data) => {
      if (current.kind === "content") {
        const rows = resultRows(data, current.names);
        setResults({ scope: current.scope, title: `${current.title} · ${resultSummary(rows)}`, rows });
        // 한 줄에 적용한 것은 다른 줄의 선택을 건드리지 않는다.
        if (bulkScope) { setBulk(null); setSelected([]); }
      } else if (current.kind === "delete") {
        const rows = resultRows(data, current.names);
        const outcome = rows[0]?.outcome;
        if (outcome === "applied") { say(SCOPE_LIST, "success", "스크린을 삭제했습니다. 주소도 끊겼습니다."); setOpenId(null); }
        else if (outcome === "gone") { say(SCOPE_LIST, "info", "이 스크린은 이미 삭제되어 있었습니다. 목록을 새로 불러왔습니다."); setOpenId(null); }
        else say(`${current.scope}:danger`, "warning", "스크린이 그사이 바뀌어 삭제하지 않았습니다. 목록을 새로 불러왔습니다.");
      } else if (current.kind === "reissue") {
        const screen = data.screen as { name?: unknown } | undefined;
        setIssued({ name: typeof screen?.name === "string" ? screen.name : Object.values(current.names)[0] ?? "", url: issuedAddress(data, window.location.origin)?.url ?? null, reissued: true, screenId: current.scope });
      } else if (current.kind === "revoke") {
        say(`${current.scope}:danger`, "success", "접근을 해제했습니다. 이 주소로는 더 열 수 없습니다.");
      } else if (current.kind === "policy") {
        setFormDraft(null);
        say(SCOPE_POLICY, "success", "공개 정보를 저장했습니다.");
      }
    }, current.kind === "policy" ? (code) => {
      if (code !== "SCREEN_CHANGED") return null;
      setFormDraft(null);
      return POLICY_CHANGED_NOTE;
    } : undefined).then((ok) => {
      if (!ok || current.kind !== "reissue") focusAfter(triggerSelector(current.scope), rowSelector(current.scope));
    });
  }

  // 취소하면 확인 창이 자기를 연 단추로 초점을 돌려 준다(ConsoleConfirm). 여기서 다른 곳으로 옮기지 않는다.
  function cancelAsk() {
    setAsk(null);
  }

  function renderAsk(scope: string, kinds: AskKind[]) {
    if (!ask || ask.scope !== scope || !kinds.includes(ask.kind)) return null;
    return (
      <ConsoleConfirm summary={ask.summary} confirmLabel={ask.confirmLabel} tone={ask.danger ? "danger" : "default"}
        presentation={ask.kind === "delete" ? "dialog" : "inline"}
        busy={writer.busy}
        onConfirm={() => confirmAsk(ask)} onCancel={cancelAsk} />
    );
  }

  // 한 동작의 알림과 결과는 그 동작 옆(행 안·선택/전체 영역·공개 정보 블록)에 놓인다. 놓일 자리가 사라졌으면(삭제된 행) 목록 아래에 둔다.
  const baseScope = (scope: string) => scope.split(":")[0] ?? scope;
  const placed = (scope: string) => RESERVED.has(baseScope(scope)) || screens.some((screen) => screen.id === baseScope(scope));
  function renderNotes(scope: string): ReactNode {
    const note = message && (message.scope === scope || (scope === SCOPE_LIST && !placed(message.scope))) ? message : null;
    const shown = results && (results.scope === scope || (scope === SCOPE_LIST && !placed(results.scope))) ? results : null;
    if (!note && !shown) return null;
    return (
      <>
        {note ? <ConsoleNotice tone={note.tone} role={note.tone === "danger" ? "alert" : "status"}>{note.text}</ConsoleNotice> : null}
        {shown ? (
          <div role="status" aria-label="적용 결과" className={styles.section}>
            <p className={styles.note}><b>{shown.title}</b></p>
            <ul className={styles.results}>
              {shown.rows.map((row) => (
                <li key={row.id}><span>{row.name}</span><span data-outcome={row.outcome}>{row.label}</span></li>
              ))}
            </ul>
          </div>
        ) : null}
      </>
    );
  }

  function editPolicy(patch: Partial<PolicyForm>) {
    if (!policy || !form) return;
    const next = { ...form, ...patch };
    setFormDraft(draftLive ? { form: next, baseRevision: draftLive.baseRevision } : startPolicyDraft(policy, next));
  }

  function savePolicy() {
    if (!policy || !form || !draftLive || !canPolicy || policyLocked) return;
    const write = policyWrite(policy, form, draftLive.baseRevision);
    if (!write) return;
    setMessage(null);
    const current: Ask = {
      scope: SCOPE_POLICY, kind: "policy", danger: false, confirmLabel: "공개 정보 저장", names: {}, title: "", write,
      summary: `공개 스크린에 ${policySentence(form)} 표시합니다. 주소를 가진 누구나 볼 수 있으니, 참가자에게 알렸는지 확인하세요.`,
    };
    // 공개 범위를 줄이는 저장은 확인 없이 바로, 넓히는 저장은 확인을 거친다.
    if (policyDiscloses(form)) setAsk(current); else confirmAsk(current);
  }

  const allSelected = screens.length > 0 && liveSelected.length === screens.length;
  const connected = connectedCount(screens);
  const canWriteHere = canManage && !stale;

  return (
    <div className={styles.panel} ref={rootRef}>
      <section className={styles.section} aria-labelledby={`${uid}-screens`}>
        <h3 id={`${uid}-screens`} className={styles.sectionTitle} tabIndex={-1} data-screens-heading="">독립 스크린 {screens.length}대 · 연결 {connected}대</h3>
        <p className={styles.note}>
          스크린마다 고유 주소로 여는 읽기 전용 화면입니다. <b>연결됨</b>은 최근에 서버와 통신했다는 뜻이며, 전원이나 화면이 실제로 나오는지는 보장하지 않습니다.
        </p>

        {read === "forbidden" ? <ConsoleNotice tone="info" role="status">이 계정은 독립 스크린을 볼 수 없습니다. 행사 운영 권한이 필요합니다.</ConsoleNotice> : null}
        {read === "loading" && !view ? <p className={styles.note} role="status">스크린 목록을 불러오는 중입니다.</p> : null}
        {read === "error" ? (
          <ConsoleNotice tone="warning" role="status" roleOn="body" action={{ label: "다시 확인", onClick: () => void reload() }}>
            {view ? "스크린 최신 상태를 확인하지 못했습니다. 확인될 때까지 변경할 수 없습니다." : "스크린 목록을 불러오지 못했습니다."}
          </ConsoleNotice>
        ) : null}
        {context === "error" && read !== "forbidden" ? (
          <ConsoleNotice tone="warning" role="status" roleOn="body" action={onRetryContext ? { label: "다시 확인", onClick: onRetryContext } : undefined}>
            데스크와 프로그램 목록을 불러오지 못했습니다. 데스크 체크인·프로그램 장면을 고르거나 이름을 확인하려면 다시 확인하세요.
          </ConsoleNotice>
        ) : null}
        {uncertain ? <div ref={uncertainRef}><ConsoleNotice tone="warning" role="status">{UNCERTAIN_NOTE}</ConsoleNotice></div> : null}

        {read !== "forbidden" && canManage ? (
          <form className={styles.addForm} onSubmit={submitAdd} noValidate>
            <div className={styles.addField}>
              <label htmlFor={`${uid}-add`}>새 스크린 이름</label>
              <ProductInput id={`${uid}-add`} value={addName} maxLength={SCREEN_NAME_MAX + 5} disabled={locked || eventEnded} placeholder="예: 입구 A" data-screen-add=""
                onChange={(event) => setNameDraft(event.target.value)} aria-invalid={addIssue ? true : undefined} aria-describedby={addIssue ? `${uid}-add-issue` : undefined} />
            </div>
            <ProductButton type="submit" variant="primary" disabled={locked || eventEnded} title={eventEnded ? ENDED_REASON : undefined}>스크린 추가</ProductButton>
            {eventEnded ? <p className={`${styles.note} ${styles.addIssue}`} role="note" data-screen-ended="">{ENDED_REASON}</p> : null}
            {addIssue ? <p id={`${uid}-add-issue`} className={`${styles.note} ${styles.addIssue}`} role="alert">{addIssue}</p> : null}
          </form>
        ) : null}
        {renderNotes(SCOPE_ADD)}

        {view && screens.length === 0 ? (
          <p className={styles.note} role="note">아직 독립 스크린이 없습니다.{canManage ? " 이름을 정해 「스크린 추가」를 누르면 주소가 한 번 나옵니다." : ""}</p>
        ) : null}

        {screens.length ? (
          <>
            {canWriteHere ? (
              <div className={styles.listHead}>
                <label className={styles.check}>
                  <input type="checkbox" checked={allSelected} aria-label="스크린 전체 선택"
                    onChange={() => setSelected(allSelected ? [] : screens.map((screen) => screen.id))} />
                </label>
                <span>{liveSelected.length ? `${liveSelected.length}대 선택` : "여러 대를 고르면 같은 화면을 한 번에 적용할 수 있습니다"}</span>
              </div>
            ) : null}
            <ul className={styles.ledger} aria-label="독립 스크린 목록">
              {screens.map((screen) => (
                <ScreenRow key={screen.id} screen={screen} label={labelOf(screen)} canManage={canManage} locked={locked} ended={eventEnded}
                  expanded={openId === screen.id} selected={liveSelected.includes(screen.id)} options={options} desks={desks} programs={programs}
                  renderAsk={renderAsk} renderNotes={renderNotes}
                  onToggleSelect={() => setSelected((current) => current.includes(screen.id) ? current.filter((id) => id !== screen.id) : [...current, screen.id])}
                  onToggleOpen={() => {
                    setOpenId((current) => current === screen.id ? null : screen.id);
                    if (ask?.scope === screen.id) setAsk(null);
                    // 접었다 펴면 지난 동작의 알림·결과는 낡은 것이다.
                    if (message && baseScope(message.scope) === screen.id) setMessage(null);
                    if (results && baseScope(results.scope) === screen.id) setResults(null);
                  }}
                  onRename={(name, done) => void run({ command: "screen.update", payload: { id: screen.id, name, expectedRevision: screen.revision } }, `${screen.id}:name`, () => { done(); say(`${screen.id}:name`, "success", "이름을 바꿨습니다."); })}
                  onAskContent={(content, contentName) => askContent(screen.id, [screen.id], content, contentName)}
                  onAskDanger={(kind) => askDanger(screen, kind)} />
              ))}
            </ul>
          </>
        ) : null}
        {renderNotes(SCOPE_LIST)}

        {canWriteHere && screens.length ? (
          <div className={styles.bulk} data-screens-bulk>
            <div className={styles.bulkButtons}>
              <ProductButton type="button" variant="ghost" disabled={locked || liveSelected.length === 0} aria-expanded={bulk === "selection"} data-bulk-trigger="selection"
                onClick={() => { setBulk(bulk === "selection" ? null : "selection"); setAsk(null); }}>선택 {liveSelected.length}대에 같은 화면</ProductButton>
              <ProductButton type="button" variant="ghost" disabled={locked} aria-expanded={bulk === "all"} data-bulk-trigger="all"
                onClick={() => { setBulk(bulk === "all" ? null : "all"); setAsk(null); }}>전체 {screens.length}대에 적용</ProductButton>
            </div>
            {bulk ? (
              <>
                <p className={styles.note}>{bulk === "all" ? `전체 ${screens.length}대에 같은 화면을 적용합니다.` : `선택한 ${liveSelected.length}대에 같은 화면을 적용합니다.`} 적용 전에 대상을 확인합니다.</p>
                <ContentPicker idBase={`${uid}-bulk-${bulk}`} options={options} desks={desks} programs={programs} disabled={locked}
                  actionLabel={bulk === "all" ? "전체에 적용 확인" : "선택에 적용 확인"}
                  onSubmit={(content, contentName) => askContent(bulk === "all" ? SCOPE_ALL : SCOPE_SELECTION, bulk === "all" ? "all" : liveSelected, content, contentName)} />
              </>
            ) : null}
            {renderAsk(SCOPE_SELECTION, ["content"])}
            {renderAsk(SCOPE_ALL, ["content"])}
            {renderNotes(SCOPE_SELECTION)}
            {renderNotes(SCOPE_ALL)}
          </div>
        ) : null}
      </section>

      {view && policy && form && read !== "forbidden" ? (
        <section className={`${styles.section} ${styles.policy}`} aria-labelledby={`${uid}-policy`}>
          <h3 id={`${uid}-policy`} className={styles.sectionTitle}>공개 정보</h3>
          <p className={styles.note}>공개 스크린은 기본적으로 개인정보를 보이지 않습니다. 이름·소속을 보이려면 아래에서 고르고, 참가자에게 알렸는지 확인하세요. 연락처·이메일·사번·개인 QR은 어떤 설정에서도 나가지 않습니다.</p>
          <p className={styles.note}>추첨 당첨자 이름은 기존 추첨 공개 설정을 따릅니다.</p>
          {!canPolicy ? <ConsoleNotice tone="info" role="note">공개 정보는 행사 설정 권한이 있는 운영자만 바꿀 수 있습니다.</ConsoleNotice> : null}
          {draftStale ? <ConsoleNotice tone="warning" role="status">{POLICY_CHANGED_NOTE}</ConsoleNotice> : null}
          <ConsoleChoiceGroup id={`${uid}-policy-name`} label="이름" value={form.name} options={NAME_POLICY_CHOICES} disabled={policyLocked || policyAsking}
            onChange={(value) => editPolicy({ name: value as PolicyForm["name"] })} />
          <label className={styles.policyCheck}>
            <input type="checkbox" checked={form.company} disabled={policyLocked || policyAsking} onChange={(event) => editPolicy({ company: event.target.checked })} />
            <span>소속도 함께 보이기</span>
          </label>
          <label className={styles.policyCheck}>
            <input type="checkbox" checked={form.notified} disabled={policyLocked || policyAsking} onChange={(event) => editPolicy({ notified: event.target.checked })}
              required={policyDiscloses(form)} aria-describedby={`${uid}-notified-hint`} />
            <span>참가자에게 공개 사실을 알렸습니다{policyDiscloses(form) ? " (필수)" : ""}</span>
          </label>
          <p id={`${uid}-notified-hint`} className={styles.note}>이름이나 소속을 보이는 설정은 알렸다는 확인이 있어야 저장됩니다. 보이지 않게 되돌릴 때는 필요 없습니다.</p>
          {renderAsk(SCOPE_POLICY, ["policy"])}
          {renderNotes(SCOPE_POLICY)}
          <div className={styles.policyActions}>
            <ProductButton type="button" variant="ghost" data-policy-save="" disabled={policyLocked || !policyDirty(policy, form) || !policyWrite(policy, form)} onClick={savePolicy}>공개 정보 저장</ProductButton>
            <span className={styles.note}>현재: {policySummary(policy)}</span>
          </div>
        </section>
      ) : null}

      {issued ? (
        <ScreenIssueDialog issued={issued} onClose={() => {
          const target = issued;
          setIssued(null);
          focusAfter(...(target.screenId && target.reissued ? [triggerSelector(target.screenId)] : [ADD_FIELD]));
        }} />
      ) : null}
    </div>
  );
}
