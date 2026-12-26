// 자동 안내(2026-12-23 owner 시안): 줄마다 언제·무엇을 보내는지와 켜고 끄는 스위치, 「내용 바꾸기」. 문구·시각은 가운데 팝업에서 고친다.
// 초안·저장 중·안내는 패널의 useRuleDraft가 쥐어 팝업을 닫아도 살아 있다.
"use client";

// 자동 안내 (2026-11-24 결정): 참가 확정 안내와 행사 전 안내를 규칙으로 켜 둔다.
// 기본은 꺼짐이다. 이 화면은 규칙만 저장한다. 실제 발송은 서버의 예약 자동 실행(배포 옵트인)이
// 같은 가드로 맡고, 켜기 전에 이미 확정된 사람에게는 보내지 않는다.
import { useCallback, useRef, useState, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ConsoleSection from "../../../console-ui/ConsoleSection";
import ConsoleConfirm from "../../../console-ui/ConsoleConfirm";
import ConsoleDialog from "../../../console-ui/ConsoleDialog";
import ConsoleFeedback from "../../../console-ui/ConsoleFeedback";
import ConsoleToast from "../../../console-ui/ConsoleToast";
import StatusPill from "../../../console-ui/StatusPill";
import { useActionConfirm } from "../../../console-ui/useActionConfirm";
import { consoleFetch } from "../../../../../lib/console-api";
import { autoSavePrimary, type AutoNotifyKind } from "../../../../../lib/auto-notify-save-role";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import styles from "./AutoNotifyPanel.module.css";
import { clockLabel } from "./shared/clock-label";
import look from "./MessageScreens.module.css";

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
    title: "행사 전 안내",
    saveLabel: "행사 전 안내 저장",
    summary: "정한 날과 시각에 참가 확정자 전원에게 한 번 보냅니다. 행사 날짜가 바뀌면 바뀐 날짜에 맞춰 보냅니다.",
    body: "[{{행사명}}] 곧 행사가 열립니다.\n{{이름}}님, 행사일: {{행사일}}\n입장할 때 티켓을 보여 주세요.",
  },
};
const DAY_CHOICES = [
  { days: 7, label: "행사 7일 전" }, { days: 3, label: "행사 3일 전" }, { days: 2, label: "행사 2일 전" },
  { days: 1, label: "행사 하루 전" }, { days: 0, label: "행사 당일" },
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
  return `${at.getUTCMonth() + 1}월 ${at.getUTCDate()}일`;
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

// 카드의 초안·저장 중·오류는 팝업 밖에 산다. 팝업을 닫아도 입력·저장 안내·가드가 사라지지 않고,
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

  // 스위치는 저장된 문구·시각 그대로 켜짐만 바꾼다(고치던 내용이 있으면 스위치 대신 팝업이 열린다). 저장했으면 true.
  async function save(enabledNext = enabled): Promise<boolean> {
    if (busy) return false;
    setBusy(true); setError(""); onNotice(kind, ""); setConfirming(false);
    try {
      const payload: Record<string, unknown> = { rule: kind, enabled: enabledNext, body };
      if (kind === "reminder") { payload.days = days; payload.time = time; }
      const response = await consoleFetch(`/api/events/${encodeURIComponent(eventId)}/commands`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ commandId: commandId(), command: "autoNotify.save", payload }),
      });
      const data = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) {
        const reason = typeof data?.error === "string" && data.error ? data.error : "저장하지 못했습니다.";
        setError(`${reason}${/[.!?]$/.test(reason) ? "" : "."} 입력한 내용은 그대로 남아 있습니다. 「${info.saveLabel}」을 다시 눌러 주세요.`);
        return false;
      }
      onNotice(kind, `${info.title}${objectParticle(info.title)} 저장했습니다. ${enabledNext ? "조건이 맞으면 자동으로 보냅니다." : "자동 안내는 꺼져 있습니다."}`);
      onSaved();
      return true;
    } catch {
      setError(`저장됐는지 확인하지 못했습니다. 연결이 끊겼을 수 있습니다. 새로고침해서 현재 설정을 확인한 뒤, 바뀌지 않았다면 「${info.saveLabel}」을 다시 눌러 주세요.`);
      return false;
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
        <h3 id={`${id}-title`} className="sr-only">{info.title}</h3>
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
      <p className={styles.help}>{"{{이름}}"}, {"{{행사명}}"}, {"{{행사일}}"}은 보낼 때 받는 사람에 맞게 바뀝니다. 문자로 보냅니다.</p>
      {body.includes("{{티켓링크}}") ? <p className={styles.help}>티켓을 만들 수 없는 참가자가 한 명이라도 있으면 이 안내가 자동으로 꺼집니다.</p> : null}
      {preview && body.trim() ? <div className={styles.preview}><span>받는 사람 화면 예시</span><p>{preview(body)}</p></div> : null}
      {kind === "reminder" && scheduledReminders > 0 ? <ConsoleFeedback kind="warning">이 행사에는 직접 예약한 전날 안내가 {scheduledReminders}건 있습니다. 켜면 같은 문자가 두 번 갈 수 있습니다.</ConsoleFeedback> : null}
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
  const switchConfirm = useActionConfirm();
  // 팝업을 닫아도 초안은 사라지지 않는다. 가드는 살아 있다.
  const dirtyByKind: Record<Kind, boolean> = { confirmed: confirmed.dirty, reminder: reminder.dirty };
  const dirty = dirtyByKind.confirmed || dirtyByKind.reminder;
  useConsoleDraftGuard(dirty, "저장하지 않은 자동 안내 변경이 있습니다. 이 페이지를 떠나면 바뀐 내용이 사라집니다. 「내용 바꾸기」를 다시 열면 입력이 그대로 있습니다.");
  const primaryKind = autoSavePrimary(dirtyByKind, touched);
  const shared = { eventId, canWrite, active, serverNote, preview, scheduledReminders, onTouch: setTouched, onNoticeClear: clearNotice };
  // 저장 중에는 닫히지 않는다. 미저장 변경은 팝업을 닫아도 초안이 유지되므로 따로 묻지 않는다.
  function canClosePopup(): boolean {
    if (open === null) return true;
    if (drafts[open].busy) return false;
    return true;
  }
  function dismissPopup(): void {
    if (open === null) return;
    drafts[open].setConfirming(false);
    setOpen(null);
  }
  // 스위치: 켜고 끄기 전에 팝업으로 묻는다. 고치던 내용이 있거나 문구를 확인해야 하면 스위치 대신 「내용 바꾸기」를 연다.
  function toggle(kind: Kind, next: boolean) {
    const draft = drafts[kind];
    if (!canWrite || draft.busy) return;
    if (draft.dirty || (next && rules[kind]?.issue)) { setOpen(kind); return; }
    const title = DEFAULTS[kind].title;
    switchConfirm.ask({
      title: next ? "자동 안내를 켤까요?" : "자동 안내를 끌까요?",
      summary: next
        ? <>{kind === "confirmed" ? "지금부터 참가가 확정되는 사람에게 바로 문자를 보냅니다. 이미 확정된 사람에게는 보내지 않습니다." : `${whenText(kind)}에 참가 확정자 전원(지금 ${confirmedCount}명)에게 문자를 보냅니다.`} 보낸 문자는 취소할 수 없습니다.
          {kind === "reminder" && scheduledReminders > 0 ? ` 직접 예약한 전날 안내가 ${scheduledReminders}건 있어 같은 문자가 두 번 갈 수 있습니다.` : null}
          {active ? null : " 지금은 서버의 자동 발송이 꺼져 있어, 켜 두어도 나가지 않습니다."}</>
        : `〈${title}〉 문자를 더 보내지 않습니다. 문구는 그대로 남습니다.`,
      confirmLabel: next ? "켜기" : "끄기",
      run: () => { void draft.save(next).then((saved) => { if (!saved) { draft.setEnabled(next); setOpen(kind); } }); },
    });
  }
  function whenText(kind: Kind): string {
    if (kind === "confirmed") return "참가가 확정되면 바로";
    const days = rules.reminder?.days ?? 1;
    const day = reminderDay(eventDate, days);
    return `${DAY_CHOICES.find((choice) => choice.days === days)?.label ?? `행사 ${days}일 전`} ${clockLabel(rules.reminder?.time || "18:00")}${day ? ` (${day})` : ""}`;
  }
  // 줄마다 언제, 어떤 문구를 보내는지 열지 않고도 보인다.
  function row(kind: Kind) {
    const rule = rules[kind];
    const on = rule?.enabled === true;
    const body = rule?.body || DEFAULTS[kind].body;
    const firstLine = body.split("\n").find((line) => line.trim()) ?? "";
    return (
      <li key={kind} className={look.autoRow}>
        <div className={look.rowText}>
          <h3 id={`auto-notify-${kind}-when`}>{whenText(kind)}</h3>
          <p>{preview ? preview(firstLine) : firstLine}</p>
          {rule?.issue ? <p className={look.autoIssue}>{ISSUE_LABELS[rule.issue] || "확인이 필요해 자동으로 꺼졌습니다."}</p> : null}
        </div>
        <div className={look.autoState}>
          {dirtyByKind[kind] ? <StatusPill tone="wait">저장 안 함</StatusPill> : null}
          <span id={`auto-notify-${kind}-state`}>{on ? (active ? "켜짐" : "켜짐 · 지금은 보내지 않음") : "꺼짐"}</span>
          <button type="button" role="switch" className={look.switch} aria-checked={on} aria-labelledby={`auto-notify-${kind}-when`} disabled={!canWrite || drafts[kind].busy} onClick={() => toggle(kind, !on)}><i /></button>
          <ProductButton id={`auto-notify-${kind}-settings`} type="button" variant="secondary" aria-haspopup="dialog" onClick={() => setOpen(kind)}>
            {canWrite ? "내용 바꾸기" : "내용 보기"}
          </ProductButton>
        </div>
      </li>
    );
  }
  return (
    <ConsoleSection headingId="auto-notify-heading" title="자동 안내">
      <ConsoleToast message={open === null ? notices.confirmed || notices.reminder : ""} />
      {!canWrite ? <ConsoleFeedback kind="info">자동 안내를 바꿀 권한이 없거나 읽기 전용 상태입니다.</ConsoleFeedback> : null}
      <ul className={look.rows}>
        {row("confirmed")}
        {row("reminder")}
      </ul>
      {open !== null ? (
        <ConsoleDialog
          title={DEFAULTS[open].title}
          titleId={`auto-notify-${open}-settings-title`}
          stickyChrome
          onClose={dismissPopup}
          busy={drafts[open].busy}
          canClose={canClosePopup}
        >
          <RuleCard kind={open} rule={rules[open]} primary={primaryKind === open} notice={notices[open]} draft={drafts[open]} {...shared} />
        </ConsoleDialog>
      ) : null}
      {switchConfirm.dialog}
    </ConsoleSection>
  );
}
