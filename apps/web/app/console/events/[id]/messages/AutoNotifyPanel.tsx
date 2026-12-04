// W17 자동 안내 요약 행 (2026-12-02): 규칙 2행 + 상태 알약 + 「설정」.
// 편집은 드로어 안의 기존 RuleCard(본문·날짜·시각·저장 전 확인)를 그대로 쓴다.
// 초안·저장 중·안내는 패널의 useRuleDraft가 쥐어 드로어를 닫아도 살아 있다.
"use client";

// 자동 안내 (2026-11-24 결정): 참가 확정 안내와 행사 전 리마인드를 규칙으로 켜 둔다.
// 기본은 꺼짐이다. 이 화면은 규칙만 저장한다. 실제 발송은 서버의 예약 자동 실행(배포 옵트인)이
// 같은 가드로 맡고, 켜기 전에 이미 확정된 사람에게는 보내지 않는다.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleSection from "../../../console-ui/ConsoleSection";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import StatusPill from "../../../console-ui/StatusPill";
import { consoleFetch } from "../../../../../lib/console-api";
import { autoSavePrimary, type AutoNotifyKind } from "../../../../../lib/auto-notify-save-role";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import styles from "./AutoNotifyPanel.module.css";

export type AutoNotifyRule = { enabled: boolean; body: string; days: number; time: string; issue: string };
export type AutoNotifyRules = { confirmed: AutoNotifyRule | null; reminder: AutoNotifyRule | null };
type Kind = AutoNotifyKind;

const DEFAULTS: Record<Kind, { title: string; saveLabel: string; summary: string; body: string }> = {
  confirmed: {
    title: "참가 확정 안내",
    saveLabel: "참가 확정 안내 저장",
    summary: "참가가 확정된 사람에게 한 번 보냅니다. 켠 뒤에 확정된 사람부터 보내고, 이미 확정된 사람에게는 보내지 않습니다.",
    body: "[{{행사명}}] {{이름}}님, 참가가 확정되었습니다.\n행사일: {{행사일}}",
  },
  reminder: {
    title: "행사 리마인드",
    saveLabel: "행사 리마인드 저장",
    summary: "정한 날과 시각에 참가 확정자 전원에게 한 번 보냅니다. 행사 날짜가 바뀌면 바뀐 날짜에 맞춰 보냅니다.",
    body: "[{{행사명}}] 곧 행사가 열립니다.\n{{이름}}님, 행사일: {{행사일}}\n입장할 때 티켓을 보여 주세요.",
  },
};
const DAY_CHOICES = [
  { days: 7, label: "행사 7일 전" }, { days: 3, label: "행사 3일 전" }, { days: 2, label: "행사 2일 전" },
  { days: 1, label: "행사 1일 전" }, { days: 0, label: "행사 당일" },
];
const ISSUE_LABELS: Record<string, string> = {
  TICKET_LINK_UNAVAILABLE: "티켓 링크를 만들 수 없어 자동으로 꺼졌습니다.",
  SMS_CHARSET_UNSUPPORTED: "문자로 보낼 수 없는 글자가 있어 자동으로 꺼졌습니다.",
};

// W41: the reminder's send day, only when the stored event date is readable; never guessed.
function reminderDay(eventDate: string, days: number): string {
  const found = /^(\d{4})[-.](\d{2})[-.](\d{2})/.exec(eventDate);
  if (!found) return "";
  const at = new Date(Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3]) - days));
  return `${at.getUTCMonth() + 1}.${at.getUTCDate()}`;
}

// 을/를 by the last syllable's final consonant (batchim); non-Hangul endings read as open syllables.
function objectParticle(word: string): string {
  const code = word.trim().charCodeAt(word.trim().length - 1);
  return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0 ? "을" : "를";
}

function commandId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

// 요약 행의 상태 알약과 한 줄 설명. 규칙이 켜졌지만 지금은 보내지 않는 상태도 그대로 보여준다.
function ruleStatus(rule: AutoNotifyRule | null, active: boolean): { tone: "ok" | "wait" | "neutral"; label: string } {
  const saved = rule?.enabled === true;
  if (!saved) return { tone: "neutral", label: "꺼짐" };
  return active ? { tone: "ok", label: "켜짐" } : { tone: "wait", label: "켜짐 · 지금은 보내지 않음" };
}

// 카드의 초안·저장 중·오류는 드로어 밖에 산다. 드로어를 닫아도 입력·저장 안내·가드가 사라지지 않고,
// 저장된 규칙이 바뀌면(저장 후 새로고침) 초안을 저장된 값으로 되돌린다.
function useRuleDraft(kind: Kind, rule: AutoNotifyRule | null, eventId: string, onSaved: () => void, onNotice: (kind: Kind, message: string) => void) {
  const info = DEFAULTS[kind];
  const [enabled, setEnabled] = useState(rule?.enabled === true);
  const [body, setBody] = useState(rule?.body || info.body);
  const [days, setDays] = useState(rule?.days ?? 1);
  const [time, setTime] = useState(rule?.time || "18:00");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const snapshot = JSON.stringify(rule);
  const lastSnapshot = useRef(snapshot);
  if (lastSnapshot.current !== snapshot) {
    lastSnapshot.current = snapshot;
    setEnabled(rule?.enabled === true);
    setBody(rule?.body || info.body);
    setDays(rule?.days ?? 1);
    setTime(rule?.time || "18:00");
    setConfirming(false);
    setBusy(false);
    setError("");
  }
  const saved = rule?.enabled === true;
  const dirty = enabled !== saved || body !== (rule?.body || info.body) || (kind === "reminder" && (days !== (rule?.days ?? 1) || time !== (rule?.time || "18:00")));
  const turningOn = enabled && !saved;

  async function save() {
    if (busy) return;
    setBusy(true); setError(""); onNotice(kind, ""); setConfirming(false);
    try {
      const payload: Record<string, unknown> = { rule: kind, enabled, body };
      if (kind === "reminder") { payload.days = days; payload.time = time; }
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: commandId(), command: "autoNotify.save", payload }),
      });
      const data = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) {
        const reason = typeof data?.error === "string" && data.error ? data.error : "저장하지 못했습니다.";
        setError(`${reason}${/[.!?]$/.test(reason) ? "" : "."} 입력한 내용은 그대로 남아 있습니다. 「${info.saveLabel}」을 다시 눌러 주세요.`);
        return;
      }
      onNotice(kind, `${info.title}${objectParticle(info.title)} 저장했습니다. ${enabled ? "이제부터 조건에 맞으면 자동으로 보냅니다." : "자동 안내는 꺼져 있습니다."}`);
      onSaved();
    } catch {
      setError(`저장됐는지 확인하지 못했습니다. 연결이 끊겼을 수 있습니다. 새로고침해서 현재 설정을 확인한 뒤, 바뀌지 않았다면 「${info.saveLabel}」을 다시 눌러 주세요.`);
    } finally {
      setBusy(false);
    }
  }

  return { enabled, setEnabled, body, setBody, days, setDays, time, setTime, confirming, setConfirming, busy, error, dirty, turningOn, save };
}
type Draft = ReturnType<typeof useRuleDraft>;

function RuleCard({ kind, rule, canWrite, active, serverNote, preview, scheduledReminders, primary, notice, draft, onTouch, onNoticeClear }: {
  kind: Kind; rule: AutoNotifyRule | null; canWrite: boolean; active: boolean; serverNote: string;
  preview?: (body: string) => ReactNode; scheduledReminders: number;
  // 변경이 있는 카드 중 마지막으로 만진 카드만 primary다. 저장 직후 안내는 저장이 카드를 다시 그려도 남도록 패널이 쥔다.
  primary: boolean; notice: string; draft: Draft; onTouch: (kind: Kind) => void; onNoticeClear: (kind: Kind) => void;
}) {
  const info = DEFAULTS[kind];
  const { enabled, setEnabled, body, setBody, days, setDays, time, setTime, confirming, setConfirming, busy, error, dirty, turningOn, save } = draft;
  const saved = rule?.enabled === true;
  const id = `auto-notify-${kind}`;
  // 값을 바꾸면 이 카드가 마지막으로 만진 카드가 되고, 지난 저장 안내는 사라진다.
  function touch() { onTouch(kind); onNoticeClear(kind); }

  return (
    <section className={styles.rule} aria-labelledby={`${id}-title`}>
      <header className={styles.ruleHead}>
        <h3 id={`${id}-title`}>{info.title}</h3>
        <span className={styles.headStatus}>
          {dirty ? <StatusPill tone="wait" dot>변경됨</StatusPill> : null}
          <StatusPill tone={saved ? (active ? "ok" : "wait") : "neutral"} dot>{saved ? (active ? "켜짐" : "켜짐 · 지금은 보내지 않음") : "꺼짐"}</StatusPill>
        </span>
      </header>
      <p className={styles.help}>{info.summary}</p>
      {rule?.issue ? <ConsoleFeedback kind="warning">{ISSUE_LABELS[rule.issue] || "확인이 필요해 자동으로 꺼졌습니다."} 문구를 확인한 뒤 다시 켜세요.</ConsoleFeedback> : null}
      <label className={styles.toggle}>
        <input id={`${id}-enabled`} type="checkbox" checked={enabled} disabled={!canWrite || busy} onChange={(event) => { setEnabled(event.target.checked); setConfirming(false); touch(); }} />
        <span>자동으로 보내기</span>
      </label>
      {kind === "reminder" ? (
        <div className={styles.when}>
          <label htmlFor={`${id}-days`}>언제
            <select id={`${id}-days`} value={days} disabled={!canWrite || busy} onChange={(event) => { setDays(Number(event.target.value)); touch(); }}>
              {DAY_CHOICES.map((choice) => <option key={choice.days} value={choice.days}>{choice.label}</option>)}
            </select>
          </label>
          <label htmlFor={`${id}-time`}>시각 (한국 시간)
            <input id={`${id}-time`} type="time" step={60} value={time} disabled={!canWrite || busy}
              onChange={(event) => { if (/^([01]\d|2[0-3]):[0-5]\d$/.test(event.target.value)) { setTime(event.target.value); touch(); } }} />
          </label>
        </div>
      ) : null}
      <label className={styles.bodyField} htmlFor={`${id}-body`}>보낼 내용
        <textarea id={`${id}-body`} value={body} maxLength={2000} rows={5} disabled={!canWrite || busy} onChange={(event) => { setBody(event.target.value); touch(); }} />
      </label>
      <p className={styles.help}>쓸 수 있는 변수: {"{{이름}}"}, {"{{행사명}}"}, {"{{행사일}}"}. 문자(SMS)로 보냅니다.</p>
      <p className={styles.help}>{"{{티켓링크}}"}도 넣을 수 있지만, 티켓을 만들 수 없는 참가자가 한 명이라도 있으면 이 안내가 자동으로 꺼집니다. 그래서 기본 문구에는 넣지 않았습니다.</p>
      {preview && body.trim() ? <div className={styles.preview}><span>받는 사람 화면 예시</span><p>{preview(body)}</p></div> : null}
      {kind === "reminder" && scheduledReminders > 0 ? <ConsoleFeedback kind="warning">이 행사에는 직접 예약한 리마인드가 {scheduledReminders}건 있습니다. 자동 리마인드를 켜면 같은 문자가 두 번 갈 수 있어요.</ConsoleFeedback> : null}
      {dirty ? <p className={styles.help} role="status">저장하지 않은 변경이 있습니다. 저장해야 적용됩니다.</p> : null}
      {enabled ? <p className={styles.help} role="note">{serverNote}</p> : null}
      {error ? <ConsoleFeedback kind="error">{error}</ConsoleFeedback> : null}
      {confirming ? (
        <ConsoleConfirm
          summary={<>
            <strong>‘{info.title}’{objectParticle(info.title)} 켭니다.</strong>
            <span> {kind === "confirmed" ? "켠 뒤에 확정되는 사람에게 자동으로 문자를 보냅니다. 이미 확정된 사람에게는 보내지 않습니다." : `${DAY_CHOICES.find((choice) => choice.days === days)?.label || ""} ${time}에 참가 확정자 전원에게 자동으로 문자를 보냅니다.`} 보낸 문자는 되돌릴 수 없습니다.</span>
          </>}
          confirmLabel="켜기"
          busy={busy}
          onConfirm={() => void save()}
          onCancel={() => setConfirming(false)}
        />
      ) : (
        <div className={styles.actions}>
          <span role="status" className={styles.savedNote}>{notice}</span>
          <ProductButton id={`${id}-save`} type="button" variant={primary ? "primary" : "secondary"} disabled={!canWrite || busy || !dirty || (enabled && !body.trim())}
            onClick={() => (turningOn ? setConfirming(true) : void save())}>
            {busy ? "저장 중" : info.saveLabel}
          </ProductButton>
        </div>
      )}
    </section>
  );
}

export default function AutoNotifyPanel({ confirmedCount, eventDate, eventId, rules, canWrite, active, serverNote, onSaved, preview, scheduledReminders = 0 }: {
  eventId: string; rules: AutoNotifyRules; canWrite: boolean;
  // 작성 화면의 받는 화면 예시를 그대로 쓴다. 없으면 예시를 보이지 않는다.
  preview?: (body: string) => ReactNode; confirmedCount: number; eventDate: string; scheduledReminders?: number;
  // 서버가 자동 실행으로 설정돼 있고 발송이 연결된 경우에만 true. 아니면 규칙이 켜져 있어도 보내지 않는다.
  active: boolean; serverNote: string; onSaved: () => void;
}) {
  const [touched, setTouched] = useState<Kind | null>(null);
  const [notices, setNotices] = useState<Record<Kind, string>>({ confirmed: "", reminder: "" });
  const [open, setOpen] = useState<Kind | null>(null);
  const setNotice = useCallback((kind: Kind, message: string) => setNotices((current) => (current[kind] === message ? current : { ...current, [kind]: message })), []);
  const clearNotice = useCallback((kind: Kind) => setNotice(kind, ""), [setNotice]);
  const confirmed = useRuleDraft("confirmed", rules.confirmed, eventId, onSaved, setNotice);
  const reminder = useRuleDraft("reminder", rules.reminder, eventId, onSaved, setNotice);
  const drafts: Record<Kind, Draft> = { confirmed, reminder };
  // 드로어는 열려 있는 동안만 그린다. 탭을 옮기거나 hash/popstate로 이 구역이
  // 숨겨지면 초안·저장 중·오류·확인은 패널이 그대로 쥐고 드로어만 닫는다.
  const listRef = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    const list = listRef.current;
    const section = list?.closest<HTMLElement>("[data-workspace-section]");
    if (!list || !section) return;
    const observer = new MutationObserver(() => {
      if (section.hidden) {
        // 탭 이동·hash/popstate로 구역이 숨겨지면 드로어만 닫고 켜기 확인도 닫는다.
        // 초안·저장 중·오류는 패널이 그대로 쥐고 있다.
        confirmed.setConfirming(false);
        reminder.setConfirming(false);
        setOpen(null);
      }
    });
    observer.observe(section, { attributes: true, attributeFilter: ["hidden"] });
    return () => observer.disconnect();
  }, []);
  // 드로어를 닫아도 초안은 사라지지 않는다. 가드는 살아 있다.
  const dirtyByKind: Record<Kind, boolean> = { confirmed: confirmed.dirty, reminder: reminder.dirty };
  const dirty = dirtyByKind.confirmed || dirtyByKind.reminder;
  useConsoleDraftGuard(dirty, "저장하지 않은 자동 안내 변경이 있습니다. 이 페이지를 떠나면 바뀐 내용이 사라집니다. 닫은 드로어는 「설정」으로 다시 열면 입력이 그대로 있습니다.");
  const primaryKind = autoSavePrimary(dirtyByKind, touched);
  const shared = { eventId, canWrite, active, serverNote, preview, scheduledReminders, onTouch: setTouched, onNoticeClear: clearNotice };
  // 저장 중에는 닫히지 않는다. 미저장 변경은 드로어를 닫아도 초안이 유지되므로
  // 닫기 확인은 켜기 확인(되돌릴 수 없는 발송)이 떠 있을 때만 묻는다.
  function canCloseDrawer(): boolean {
    if (open === null) return true;
    if (drafts[open].busy) return false;
    if (drafts[open].confirming) return window.confirm("켜기 확인을 닫으면 입력한 내용은 그대로 두고 확인만 닫습니다. 닫을까요?");
    return true;
  }
  function dismissDrawer(): void {
    if (open === null) return;
    drafts[open].setConfirming(false);
    setOpen(null);
  }
  function requestCloseDrawer(): void {
    if (canCloseDrawer()) dismissDrawer();
  }
  // W41: each rule says when, to whom and what it sends, without opening anything.
  function row(kind: Kind) {
    const rule = rules[kind];
    const status = ruleStatus(rule, active);
    const on = rule?.enabled === true;
    const days = rule?.days ?? 1;
    const day = reminderDay(eventDate, days);
    const dayLabel = DAY_CHOICES.find((choice) => choice.days === days)?.label ?? `행사 ${days}일 전`;
    const body = rule?.body || DEFAULTS[kind].body;
    return (
      <li key={kind} className={styles.summaryRow}>
        <div className={styles.summaryText}>
          <span className={styles.summaryTitle}>{DEFAULTS[kind].title}</span>
          <StatusPill tone={status.tone} dot>{status.label}</StatusPill>
          {dirtyByKind[kind] ? <StatusPill tone="wait" dot>변경됨</StatusPill> : null}
        </div>
        <dl className={styles.facts}>
          <div><dt>언제</dt><dd>{kind === "confirmed" ? "참가가 확정되는 즉시, 한 번" : `${dayLabel} ${rule?.time || "18:00"}${day ? ` (${day})` : ""}`}</dd></div>
          <div><dt>누구에게</dt><dd>{kind === "confirmed" ? "켠 뒤에 확정되는 사람 (이미 확정된 사람 제외)" : `참가 확정자 전원 · 현재 ${confirmedCount}명`}</dd></div>
        </dl>
        <div className={styles.preview}>
          <span>{rule?.body ? "보내는 문구 예시" : "기본 문구 예시"}</span>
          <p>{preview ? preview(body) : body}</p>
        </div>
        {rule?.issue ? <span className={styles.help}>{ISSUE_LABELS[rule.issue] || "확인이 필요해 자동으로 꺼졌습니다."}</span> : null}
        <div className={styles.summaryActions}>
          <ProductButton id={`auto-notify-${kind}-settings`} type="button" variant={on ? "ghost" : "secondary"} onClick={() => setOpen(kind)}>
            {!canWrite ? "내용 보기" : on ? "수정하거나 끄기" : "설정하고 켜기"}
          </ProductButton>
        </div>
      </li>
    );
  }
  return (
    <ConsoleSection
      headingId="auto-notify-heading"
      title="자동 안내"
      description="조건이 맞으면 문자를 자동으로 보냅니다. 안내마다 따로 켭니다."
      className={styles.titleHidden}
    >
      {!canWrite ? <ConsoleFeedback kind="info">자동 안내를 바꿀 권한이 없거나 읽기 전용 상태입니다.</ConsoleFeedback> : null}
      <ul className={styles.summary} ref={listRef}>
        {row("confirmed")}
        {row("reminder")}
      </ul>
      {open !== null ? (
        <ConsoleDialog
          title={`${DEFAULTS[open].title} 설정`}
          titleId={`auto-notify-${open}-settings-title`}
          presentation="drawer"
          onClose={dismissDrawer}
          busy={drafts[open].busy}
          canClose={canCloseDrawer}
          footer={
            <ProductButton type="button" variant="ghost" disabled={drafts[open].busy} onClick={requestCloseDrawer}>
              닫기
            </ProductButton>
          }
        >
          <RuleCard kind={open} rule={rules[open]} primary={primaryKind === open} notice={notices[open]} draft={drafts[open]} {...shared} />
        </ConsoleDialog>
      ) : null}
    </ConsoleSection>
  );
}
