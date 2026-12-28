"use client";

// 템플릿 설정(시안 9): 자주 보내는 문구를 줄로 한눈에 본다. 켜 둔 것만 「보내기」에서 고를 수 있고, 「고치기」와 「삭제」는 ⋯ 안에 있다.

import { useEffect, useRef, useState } from "react";
import ProductButton from "../../../../../ui/ProductButton";
import ProductLink from "../../../../../ui/ProductLink";
import { canWriteEvent } from "../../../../../../lib/event-capabilities";
import ConsoleEmptyState from "../../../../console-ui/ConsoleEmptyState";
import { MessageIcon, PlusIcon, SearchIcon } from "../../../../console-ui/ConsoleIcons";
import ConsolePage from "../../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../../console-ui/ConsoleStatePanel";
import FindField from "../../../../console-ui/FindField";
import RowMenu from "../../../../console-ui/RowMenu";
import StatusPill from "../../../../console-ui/StatusPill";
import Switch from "../../../../console-ui/Switch";
import PageNotices from "../../PageNotices";
import { friendlyError } from "../../live-board/live-board-model";
import { useBoardData, type BoardData } from "../../live-board/use-board-data";
import { useRunCommand } from "../../live-board/use-run-command";
import { asRecord, parseOrgIntegrations, parseTemplate, type Template } from "../shared/message-model";
import AutoNotify, { AutoSteps, type AutoAt } from "./AutoNotify";
import { autoFactsOf } from "./auto-model";
import { firstLine } from "../shared/slot-words";
import { reviewAnswer, settledReviews, templateFactsOf, templateRows, type TemplateRow } from "./template-model";
import TemplateSteps, { type TemplateAt, type Told } from "./TemplateSteps";
import styles from "./templates.module.css";

const POLL_MS = 60000;

export default function TemplatesHome({ eventId }: { eventId: string }) {
  const { state, reload, stale } = useBoardData(eventId, "템플릿을 불러오지 못했습니다.", POLL_MS, true);
  if (state.kind === "ready") return <Ready key={eventId} eventId={eventId} data={state} stale={stale} reload={reload} />;
  return (
    <ConsolePage pageId="messageTemplates" eventId={eventId}>
      {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="list" message="템플릿을 불러오고 있습니다." /> : <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={reload} />}
    </ConsolePage>
  );
}

function Ready({ eventId, data, stale, reload }: { eventId: string; data: Extract<BoardData, { kind: "ready" }>; stale: boolean; reload: () => void }) {
  const { model, event, workspace, boot } = data;
  const facts = templateFactsOf(event, workspace);
  const auto = autoFactsOf(event, workspace);
  const send = useRunCommand(eventId);
  const [find, setFind] = useState("");
  const [at, setAt] = useState<TemplateAt | null>(null);
  const [autoAt, setAutoAt] = useState<AutoAt | null>(null);
  const [told, setTold] = useState<Told | null>(null);
  const [checking, setChecking] = useState("");

  const archived = facts.stage === "ARCHIVED";
  const canEdit = !archived && canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, "template.save");
  const sending = parseOrgIntegrations(boot.integrations).connected && asRecord(boot.messageSchedule)?.autoConfigured === true;
  const rows = templateRows(facts.templates, find);

  // 카카오의 답은 화면을 보고 있는 동안에도 온다. 기다리던 문구의 결과가 나오면 한 줄로 알린다.
  const waiting = useRef<string[]>([]);
  useEffect(() => {
    const news = settledReviews(waiting.current, templateFactsOf(event, workspace).templates);
    waiting.current = news.waiting;
    if (news.good || news.bad) setTold({ ok: !news.bad, text: [news.good, news.bad].filter(Boolean).join(" ") });
  }, [event, workspace]);

  const open = (what: Exclude<TemplateAt["do"], "make">, template: Template) => { setTold(null); setAt({ do: what, id: template.id }); };
  async function check(template: Template) {
    setChecking(template.id);
    setTold(null);
    const outcome = await send("template.review-check", { id: template.id });
    setChecking("");
    setTold(outcome.ok ? reviewAnswer(parseTemplate(outcome.data.template), false) : { ok: false, text: friendlyError(outcome.status, outcome.code, outcome.message) });
    reload();
  }

  /** 줄에 보이는 단추 하나. */
  const main = ({ template, main: what }: TemplateRow) => {
    if (!canEdit) return <ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${template.name} 내용 보기`} onClick={() => open("view", template)}>내용 보기</ProductButton>;
    if (what === "send") return <ProductLink variant="secondary" aria-label={`${template.name} 이걸로 보내기`} href={`/console/events/${encodeURIComponent(eventId)}/messages/compose?template=${encodeURIComponent(template.id)}`}>이걸로 보내기</ProductLink>;
    if (what === "check") return <ProductButton type="button" variant="secondary" aria-label={`${template.name} 승인 확인`} busy={checking === template.id} disabled={checking !== ""} onClick={() => void check(template)}>승인 확인</ProductButton>;
    return what === "ask" ? <ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${template.name} 승인 요청`} onClick={() => open("ask", template)}>승인 요청</ProductButton> : null;
  };

  return (
    <ConsolePage pageId="messageTemplates" eventId={eventId}
      headerActions={canEdit ? <ProductButton id="template-new-open" type="button" variant="primary" icon={<PlusIcon />} aria-haspopup="dialog" onClick={() => { setTold(null); setAt({ do: "make" }); }}>새 템플릿</ProductButton> : undefined}>
      <PageNotices done={told?.ok ? told.text : ""} problem={told && !told.ok ? told.text : ""} onClear={() => setTold(null)} stale={stale} onReload={reload} archived={archived} locked={!canEdit && "템플릿을 바꾸려면"} />
      <div className={styles.page} data-templates="">
        {auto.rules.confirmed.enabled || auto.rules.reminder.enabled ? <AutoNotify facts={auto} canEdit={canEdit} sending={sending} onOpen={(next) => { setTold(null); setAutoAt(next); }} /> : null}
        <section className={styles.list} aria-labelledby="templates-heading">
          <h2 id="templates-heading" className="sr-only">{`템플릿 ${facts.templates.length}`}</h2>
          {facts.templates.length ? <FindField id="template-search" label="템플릿 이름·내용으로 찾기" placeholder="이름·내용 찾기" value={find} onValue={setFind} /> : null}
          {rows.length ? (
            <ul className={styles.rows}>
              {rows.map((row) => {
                const { template } = row;
                return (
                  <li key={template.id} data-template-id={template.id} data-template-on={row.on}>
                    <div className={styles.words}>
                      <h3 id={`template-name-${template.id}`}>{template.name}{template.description ? <small>{template.description}</small> : null}</h3>
                      <p>{firstLine(template.body)}</p>
                      {row.notes.map((note) => <p key={note.text} data-bad={note.bad || undefined}>{note.text}</p>)}
                    </div>
                    <span className={styles.way}>{row.way}</span>
                    <span className={styles.state}>{row.pill ? <StatusPill tone={row.pill.tone} dot>{row.pill.label}</StatusPill> : null}</span>
                    <div className={styles.main}>{main(row)}</div>
                    <div className={styles.turn}>
                      <span>{row.on ? "켜짐" : "꺼짐"}</span>
                      {canEdit ? <Switch label={template.name} on={row.on} onChange={(on) => open(on ? "on" : "off", template)} /> : null}
                    </div>
                    {canEdit ? (
                      <RowMenu className={styles.menu} name={template.name} items={[
                        row.readOnly ? { key: "view", label: "내용 보기", onSelect: () => open("view", template) } : { key: "edit", label: "고치기", onSelect: () => open("edit", template) },
                        { key: "remove", label: "삭제", danger: true, onSelect: () => open("remove", template) },
                      ]} />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : facts.templates.length ? <ConsoleEmptyState kind="filtered" icon={<SearchIcon />} title="찾는 템플릿이 없습니다" description="이름이나 내용을 다시 확인해 주세요." action={<ProductButton type="button" variant="secondary" onClick={() => setFind("")}>검색어 지우기</ProductButton>} />
            : <ConsoleEmptyState icon={<MessageIcon />} title="저장한 템플릿이 없습니다" description="자주 보내는 문구를 저장해 두면 보낼 때 골라 쓸 수 있습니다." />}
        </section>
      </div>
      {at ? <TemplateSteps key={at.do === "make" ? "make" : `${at.do}-${at.id}`} eventId={eventId} seed={facts} at={at} onClose={() => setAt(null)} onChanged={reload} onTold={setTold} /> : null}
      {autoAt ? <AutoSteps key={`${autoAt.kind}-${autoAt.do}`} eventId={eventId} seed={auto} at={autoAt} sending={sending} onClose={() => setAutoAt(null)} onChanged={reload} onTold={setTold} /> : null}
    </ConsolePage>
  );
}
