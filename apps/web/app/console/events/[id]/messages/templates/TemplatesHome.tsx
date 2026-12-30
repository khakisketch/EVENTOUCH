"use client";

// 템플릿 설정(owner 시안 2026-12-29 그림 5): 「문자」와 「카카오 알림톡」 두 묶음. 줄에는 스위치와 「삭제」가 있고(owner 2026-12-30), 줄을 누르면 문구를 보고 고치거나 그걸로 보낸다.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ProductButton from "../../../../../ui/ProductButton";
import { canWriteEvent } from "../../../../../../lib/event-capabilities";
import { consolePageHref } from "../../../../console-navigation";
import ConsoleEmptyState from "../../../../console-ui/ConsoleEmptyState";
import { MessageIcon, PlusIcon, SearchIcon } from "../../../../console-ui/ConsoleIcons";
import ConsolePage from "../../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../../console-ui/ConsoleStatePanel";
import FindField from "../../../../console-ui/FindField";
import Switch from "../../../../console-ui/Switch";
import PageNotices from "../../PageNotices";
import { useBoardData, type BoardData } from "../../live-board/use-board-data";
import { templateIcon } from "../send/SendSteps";
import MessageRow, { MessageGroup } from "../shared/MessageRow";
import { asRecord, parseOrgIntegrations } from "../shared/message-model";
import AutoNotify, { AutoSteps, type AutoAt } from "./AutoNotify";
import { AUTO_KINDS, autoFactsOf } from "./auto-model";
import { isKakao, settledReviews, templateFactsOf, templateRows, wayWord, type TemplateRow } from "./template-model";
import TemplateSteps, { type TemplateAt, type Told } from "./TemplateSteps";
import styles from "./templates.module.css";

const POLL_MS = 60000;
/** 이보다 많을 때만 찾는 칸을 둔다. */
const ENOUGH_TO_FIND = 10;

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
  const router = useRouter();
  const facts = templateFactsOf(event, workspace);
  const auto = autoFactsOf(event, workspace);
  const [find, setFind] = useState("");
  const [at, setAt] = useState<TemplateAt | null>(null);
  const [autoAt, setAutoAt] = useState<AutoAt | null>(null);
  const [told, setTold] = useState<Told | null>(null);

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

  const open = (next: TemplateAt) => { setTold(null); setAt(next); };
  const row = ({ template, on, hint, state }: TemplateRow) => (
    <MessageRow key={template.id} item={{ "data-template-id": template.id, "data-template-on": String(on) }} icon={templateIcon(template)} tone={isKakao(template) ? "kakao" : "brand"} title={template.name} note={hint} off={!on} state={state}
      end={
        <>
          {state ? null : <Switch label={template.name} on={on} disabled={!canEdit} onChange={(next) => open({ do: next ? "on" : "off", id: template.id })} />}
          {canEdit ? <ProductButton type="button" variant="destructive" aria-haspopup="dialog" aria-label={`${template.name} 삭제`} onClick={() => open({ do: "remove", id: template.id })}>삭제</ProductButton> : null}
        </>
      } onPress={() => open({ do: "view", id: template.id })} />
  );
  const groups = [false, true].map((kakao) => ({ kakao, rows: rows.filter((one) => isKakao(one.template) === kakao) })).filter((group) => group.rows.length);

  return (
    <ConsolePage pageId="messageTemplates" eventId={eventId}
      headerActions={canEdit ? <ProductButton id="template-new-open" type="button" variant="secondary" icon={<PlusIcon />} aria-haspopup="dialog" onClick={() => open({ do: "make" })}>새 템플릿</ProductButton> : undefined}>
      <PageNotices done={told?.ok ? told.text : ""} problem={told && !told.ok ? told.text : ""} onClear={() => setTold(null)} stale={stale} onReload={reload} archived={archived} locked={!canEdit && "템플릿을 바꾸려면"} />
      <div className={styles.page} data-templates="">
        {AUTO_KINDS.some((kind) => auto.rules[kind].enabled || auto.rules[kind].issue) ? <AutoNotify facts={auto} canEdit={canEdit} sending={sending} onOpen={(next) => { setTold(null); setAutoAt(next); }} /> : null}
        {find || facts.templates.length > ENOUGH_TO_FIND ? <FindField id="template-search" label="템플릿 이름·내용으로 찾기" placeholder="이름·내용 찾기" value={find} onValue={setFind} /> : null}
        {groups.map((group) => <MessageGroup key={String(group.kakao)} id={group.kakao ? "templates-kakao-heading" : "templates-heading"} title={wayWord(group.kakao ? "ALIMTALK" : "SMS")}>{group.rows.map(row)}</MessageGroup>)}
        {groups.length ? null : facts.templates.length ? <ConsoleEmptyState kind="filtered" icon={<SearchIcon />} title="찾는 템플릿이 없습니다" description="이름이나 내용을 다시 확인해 주세요." action={<ProductButton type="button" variant="secondary" onClick={() => setFind("")}>검색어 지우기</ProductButton>} />
          : <ConsoleEmptyState icon={<MessageIcon />} title="저장한 템플릿이 없습니다" description="자주 보내는 문구를 저장해 두면 보낼 때 골라 쓸 수 있습니다." />}
      </div>
      {at ? (
        <TemplateSteps key={at.do === "make" ? "make" : `${at.do}-${at.id}`} eventId={eventId} seed={facts} at={at} canEdit={canEdit} onClose={() => setAt(null)} onChanged={reload} onTold={setTold}
          onGo={(what) => { if ("id" in at) setAt({ do: what, id: at.id, viewed: true }); }} onSend={(id) => router.push(`${consolePageHref("messages", eventId)}?send=1&template=${encodeURIComponent(id)}`)} />
      ) : null}
      {autoAt ? <AutoSteps key={`${autoAt.kind}-${autoAt.do}`} eventId={eventId} seed={auto} at={autoAt} sending={sending} onClose={() => setAutoAt(null)} onChanged={reload} onTold={setTold} /> : null}
    </ConsolePage>
  );
}
