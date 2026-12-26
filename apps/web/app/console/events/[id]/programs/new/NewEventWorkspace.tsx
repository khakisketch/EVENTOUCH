"use client";

// 이벤트 만들기 1단계: 종류 고르기. 카드는 선택만 하고, 고정 바의 「… 내용 작성」이 기존 만들기 흐름을 연다.
// module 종류는 /programs?create={type} 로, 추첨·순위 계열은 기존 추첨 화면 주소로 이동한다.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ConsolePage from "../../../../console-ui/ConsolePage";
import ConsoleFeedback from "../../../../console-ui/ConsoleFeedback";
import ProductButton from "../../../../../ui/ProductButton";
import ProductLink from "../../../../../ui/ProductLink";
import { consoleFetch } from "../../../../../../lib/console-api";
import { canWriteEvent } from "../../../../../../lib/event-capabilities";
import { loginHrefForLocation } from "../../../../../auth-redirect";
import { EVENT_TEMPLATES, TEMPLATE_GROUPS, templateProgramKind, type EventTemplate } from "../../../../../../lib/participation-events";
import { CONSOLE_PAGES, programKindPage, type ProgramKind } from "../../../../console-navigation";
import { useEventCloseHandoff } from "../../../../use-event-close-handoff";
import ProgramTypeIcon from "../ProgramIcons";
import { templateDrawPath, templateFeatureKey } from "../TemplateChooser";
import styles from "./new-event.module.css";

type Access = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; features: string[]; canManage: boolean; canWrite: boolean; archived: boolean; eventName: string };

function rec(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export default function NewEventWorkspace({ eventId, kind }: { eventId: string; kind?: ProgramKind }) {
  const router = useRouter();
  const closeHref = useEventCloseHandoff(eventId);
  const [access, setAccess] = useState<Access>({ kind: "loading" });
  const [picked, setPicked] = useState<string | null>(null);
  const listHref = closeHref(`/console/events/${encodeURIComponent(eventId)}/programs${kind ? `/${encodeURIComponent(kind)}` : ""}`);
  const templates = EVENT_TEMPLATES.filter((template) => !kind || templateProgramKind(template) === kind);
  const backLabel = kind ? CONSOLE_PAGES[programKindPage(kind)].label : "라이브 이벤트";
  const settingsHref = closeHref(`/console/events/${encodeURIComponent(eventId)}/settings#settings-features`);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [meRes, bootRes] = await Promise.all([
          consoleFetch("/api/auth/me", { cache: "no-store" }),
          consoleFetch(`/api/events/${encodeURIComponent(eventId)}/bootstrap`, { cache: "no-store" }),
        ]);
        if (!live) return;
        if (meRes.status === 401 || bootRes.status === 401) { router.push(loginHrefForLocation(window.location.pathname, window.location.search)); return; }
        const me = rec(await meRes.json().catch(() => null));
        const boot = rec(rec(await bootRes.json().catch(() => null))?.state);
        const user = rec(me?.user);
        if (!meRes.ok || !bootRes.ok || !user || !boot) { setAccess({ kind: "failed" }); return; }
        const role = typeof user.role === "string" ? user.role : "";
        const userId = typeof user.id === "string" ? user.id : "";
        const memberships = (Array.isArray(boot.memberships) ? boot.memberships : []).flatMap((item) => {
          const m = rec(item);
          return m && typeof m.accountId === "string" && typeof m.eventId === "string" ? [{ accountId: m.accountId, eventId: m.eventId, write: m.write }] : [];
        });
        const canManage = role === "AGENCY" || (role === "MANAGER" && memberships.some((m) => m.accountId === userId && m.eventId === eventId));
        let canWrite = canManage;
        try { canWrite = canWriteEvent({ role, userId, memberships, eventId }, "module.save"); } catch { canWrite = canManage; }
        const event = (Array.isArray(boot.events) ? boot.events : []).map(rec).find((item) => item && item.id === eventId) ?? null;
        setAccess({
          kind: "ready",
          features: Array.isArray(event?.features) ? (event.features as unknown[]).filter((f): f is string => typeof f === "string") : [],
          canManage, canWrite,
          archived: String(event?.stage ?? "").toUpperCase() === "ARCHIVED",
          eventName: typeof event?.name === "string" ? event.name : "",
        });
      } catch {
        if (live) setAccess({ kind: "failed" });
      }
    })();
    return () => { live = false; };
  }, [eventId, router]);

  const ready = access.kind === "ready" ? access : null;
  const locked = !ready || !ready.canManage || !ready.canWrite || ready.archived;
  const isOff = (template: EventTemplate) => !ready ? true : template.action === "module" ? !ready.features.includes(template.moduleType) : !ready.features.includes(templateFeatureKey(template));
  const chosen = EVENT_TEMPLATES.find((template) => template.id === picked) ?? null;

  function next() {
    if (!chosen || locked || isOff(chosen)) return;
    router.push(chosen.action === "module"
      ? closeHref(`/console/events/${encodeURIComponent(eventId)}/programs?create=${encodeURIComponent(chosen.moduleType)}`)
      : closeHref(templateDrawPath(chosen, eventId)));
  }

  return (
    <ConsolePage pageId="programs" title="이벤트 만들기" eventId={eventId} eventName={ready?.eventName}
      description="어떻게 참여할지 선택하세요. 다음 단계에서 제목과 내용을 정합니다."
      back={{ href: listHref, label: backLabel }}
      titleAddon={<span className={styles.step} data-new-event-step="">1 / 2 단계</span>}>
      {access.kind === "failed" ? <ConsoleFeedback kind="error">이벤트 종류를 불러오지 못했습니다. 새로고침한 뒤 다시 시도하세요.</ConsoleFeedback> : null}
      {ready && !ready.canManage ? <ConsoleFeedback kind="error">참여 프로그램을 관리할 운영 권한이 없습니다.</ConsoleFeedback> : null}
      {ready && ready.canManage && ready.archived ? <ConsoleFeedback kind="warning">보관된 행사는 읽기 전용입니다. 이벤트를 만들 수 없습니다.</ConsoleFeedback> : null}
      {ready && ready.canManage && !ready.archived && !ready.canWrite ? <ConsoleFeedback kind="warning">이 행사에 대한 콘텐츠 쓰기 권한이 없습니다. 이벤트를 만들 수 없습니다.</ConsoleFeedback> : null}
      <div className={styles.groups} data-new-event="">
        {TEMPLATE_GROUPS.filter((group) => templates.some((template) => template.group === group.key)).map((group) => (
          <section key={group.key} className={styles.group} aria-labelledby={`new-group-${group.key}`}>
            <h2 id={`new-group-${group.key}`} className={styles.groupTitle}>{group.label}</h2>
            <ul>
              {templates.filter((template) => template.group === group.key).map((template) => {
                const off = access.kind === "ready" && isOff(template);
                const selected = picked === template.id;
                return (
                  <li key={template.id}>
                    <button type="button" className={styles.tile} data-template={template.id} data-selected={selected ? "true" : undefined}
                      aria-pressed={selected} disabled={locked || off} onClick={() => setPicked(selected ? null : template.id)}>
                      <ProgramTypeIcon type={template.icon} />
                      <span className={styles.text}>
                        <b>{template.label}</b>
                        <span>{off ? "행사 설정에서 이 기능을 켜면 만들 수 있습니다." : template.description}</span>
                      </span>
                      {selected ? <span className={styles.check} aria-hidden="true">✓</span> : null}
                    </button>
                    {off && !locked ? <ProductLink variant="ghost" className={styles.enable} href={settingsHref}>{template.label} 기능 켜기</ProductLink> : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <div className={styles.bar} role="region" aria-label="선택한 이벤트 종류" data-new-event-bar="">
        <p className={styles.picked} role="status">{chosen ? <><span aria-hidden="true" className={styles.pickedMark}>✓</span> {chosen.label} 선택됨</> : "만들 이벤트 종류를 선택하세요."}</p>
        <div className={styles.actions}>
          <ProductLink variant="ghost" href={listHref}>취소</ProductLink>
          <ProductButton type="button" variant="primary" disabled={!chosen || locked || isOff(chosen)} onClick={next}>
            {chosen ? `${chosen.label} 내용 작성 →` : "내용 작성 →"}
          </ProductButton>
        </div>
      </div>
    </ConsolePage>
  );
}
