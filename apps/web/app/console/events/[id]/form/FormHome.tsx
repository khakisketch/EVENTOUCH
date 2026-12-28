"use client";

// 양식 설정(시안 03): ① 받을 항목, ② 참가자 받기, 오른쪽에 참가자가 보는 신청 화면.
// 항목을 더하고 고치는 일과 신청을 열고 닫는 일은 모두 하나씩 묻는 창에서 끝난다.

import { useState, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { readPublicEventContext } from "../../../../../lib/public-event-context";
import BigRows, { BigRow } from "../../../console-ui/BigRows";
import { LinkIcon, PlusIcon, SheetIcon, UserPlusIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import RowMenu from "../../../console-ui/RowMenu";
import StatusPill from "../../../console-ui/StatusPill";
import { useBoardData, type BoardData } from "../live-board/use-board-data";
import { phoneDesign } from "../settings/SetupPhone";
import FormPreview from "./FormPreview";
import IntakeSteps, { type IntakeStart } from "./IntakeSteps";
import QuestionSteps, { type QuestionAt } from "./QuestionSteps";
import { alwaysAsked, closedForGood, intakeOf, isFull, moveCalls, questionNote, registerUrl, takingWords } from "./form-model";
import { useFormWrites } from "./use-form-writes";
import styles from "./form.module.css";

const POLL_MS = 60000;
const FAILED = "양식 설정을 불러오지 못했습니다.";

export default function FormHome({ eventId }: { eventId: string }) {
  const { state, reload, stale } = useBoardData(eventId, FAILED, POLL_MS);
  if (state.kind === "ready") return <Board key={eventId} eventId={eventId} data={state} stale={stale} reload={reload} />;
  return (
    <ConsolePage pageId="form" eventId={eventId}>
      {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="split" message="양식 설정을 불러오고 있습니다." />
        : <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={reload} />}
    </ConsolePage>
  );
}

function Board({ eventId, data, stale, reload }: { eventId: string; data: Extract<BoardData, { kind: "ready" }>; stale: boolean; reload: () => void }) {
  const { model, event, workspace } = data;
  const now = intakeOf(event, workspace);
  const { busy, error, setError, save } = useFormWrites(eventId, now, reload);
  const [question, setQuestion] = useState<QuestionAt | null>(null);
  const [intake, setIntake] = useState<IntakeStart | null>(null);
  const [done, setDone] = useState("");
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const can = (command: string) => canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, command);
  const base = `/console/events/${encodeURIComponent(eventId)}`;
  const over = closedForGood(now.stage);
  const archived = now.stage === "ARCHIVED";
  const canEdit = !archived && can("field.save");
  const canOpen = !over && can("form.publish") && (now.stage !== "DRAFT" || can("event.stage"));
  const clear = () => { setDone(""); setError(""); };
  const ask = (at: QuestionAt) => { clear(); setQuestion(at); };
  const take = (start: IntakeStart) => { clear(); setIntake(start); };
  const move = (id: string, delta: 1 | -1) => { clear(); void save((latest) => moveCalls(latest, id, delta)); };
  const taking = now.taking ? (
    <>
      <ProductButton type="button" variant="secondary" aria-haspopup="dialog" data-intake="link" onClick={() => take("link")}>링크·QR 보기</ProductButton>
      {can("form.publish") ? (
        <RowMenu name="신청 링크로 받기" items={[
          { key: "rules", label: "신청 받는 방식 바꾸기", onSelect: () => take("rules") },
          { key: "look", label: "신청 화면 열어 보기", onSelect: () => { window.open(registerUrl(window.location.origin, now.slug), "_blank", "noopener"); } },
          { key: "stop", label: "신청 그만 받기", onSelect: () => take("stop") },
        ]} />
      ) : null}
    </>
  ) : canOpen ? <ProductButton type="button" variant="primary" aria-haspopup="dialog" data-intake="open" onClick={() => take("count")}>접수 열기</ProductButton> : undefined;
  return (
    <ConsolePage pageId="form" eventId={eventId} eventName={model.eventName || undefined}>
      <div aria-live="polite" aria-atomic="true">
        {error ? <ConsoleNotice tone="danger" role="alert" action={{ label: "닫기", onClick: () => setError("") }}>{error}</ConsoleNotice>
          : done ? <ConsoleNotice tone="success" role="status" action={{ label: "닫기", onClick: () => setDone("") }}>{done}</ConsoleNotice> : null}
      </div>
      {stale ? <ConsoleNotice tone="warning" role="status" action={{ label: "다시 불러오기", onClick: reload }}>최신 내용을 불러오지 못했습니다. 아래는 마지막으로 읽은 내용입니다.</ConsoleNotice> : null}
      {archived ? <ConsoleNotice tone="info">보관한 행사라 볼 수만 있습니다.</ConsoleNotice>
        : !canEdit ? <ConsoleNotice tone="info">이 계정은 볼 수만 있습니다. 양식을 바꾸려면 담당 운영자에게 권한을 요청하세요.</ConsoleNotice> : null}
      {now.behind && !busy && !question ? (
        <ConsoleNotice tone="warning" action={can("form.publish") ? { label: "신청 화면에 보이기", onClick: () => ask({ do: "show" }) } : undefined}>고친 항목이 신청 화면에 아직 보이지 않습니다.</ConsoleNotice>
      ) : null}
      <div className={styles.split} data-form-home="">
        <div className={styles.lists}>
          <section aria-labelledby="form-questions">
            <div className={styles.heading}>
              <h2 id="form-questions"><i aria-hidden="true">1</i>받을 항목</h2>
              {canEdit ? <ProductButton type="button" variant="secondary" icon={<PlusIcon />} aria-haspopup="dialog" data-question-add="" onClick={() => ask({ do: "add" })}>항목 추가</ProductButton> : null}
            </div>
            <BigRows label="받을 항목" dense>
              {now.questions.map((item, index) => (
                <BigRow key={item.id} data-row={item.id} heading="h3" title={item.label} note={questionNote(item)} actions={
                  <>
                    <StatusPill tone={item.required ? "ink" : "neutral"}>{item.required ? "필수" : "선택"}</StatusPill>
                    {canEdit && !alwaysAsked(item.id) ? (
                      <RowMenu name={item.label} items={[
                        { key: "edit", label: "고치기", onSelect: () => ask({ do: "edit", id: item.id }) },
                        { key: "up", label: "위로", disabled: busy || index === 0, onSelect: () => move(item.id, -1) },
                        { key: "down", label: "아래로", disabled: busy || index === now.questions.length - 1, onSelect: () => move(item.id, 1) },
                        { key: "remove", label: "지우기", danger: true, onSelect: () => ask({ do: "remove", id: item.id }) },
                      ]} />
                    ) : null}
                  </>
                } />
              ))}
            </BigRows>
          </section>
          <section aria-labelledby="form-people">
            <div className={styles.heading}><h2 id="form-people"><i aria-hidden="true">2</i>참가자 받기</h2></div>
            <BigRows label="참가자 받기" dense>
              <BigRow data-row="link" heading="h3" lead={<Lead><LinkIcon /></Lead>} title="신청 링크로 받기" actions={taking} tone={now.taking && !isFull(now) ? "hot" : undefined}
                note={over || (now.taking ? takingWords(now) : "참가자가 휴대폰에서 직접 신청합니다. 정원과 승인 방식도 여기서 정합니다.")} />
              {over ? null : (
                <>
                  <BigRow data-row="import" heading="h3" lead={<Lead><SheetIcon /></Lead>} title="명단 가져오기" note="이미 받아 둔 엑셀 명단이 있을 때 씁니다."
                    actions={can("participant.create") ? <ProductLink variant="secondary" href={`${base}/participants/import`}>파일 고르기</ProductLink> : undefined} />
                  <BigRow data-row="add" heading="h3" lead={<Lead><UserPlusIcon /></Lead>} title="한 명씩 추가" note="이름과 연락처를 직접 넣습니다."
                    actions={can("participant.create") ? <ProductLink variant="secondary" href={`${base}/participants?add=1`}>참가자 추가</ProductLink> : undefined} />
                </>
              )}
            </BigRows>
          </section>
        </div>
        <FormPreview slug={now.slug} eventName={now.name} context={readPublicEventContext(event, workspace)} accent={phoneDesign(eventId, event, workspace, "published").accent} questions={now.questions}
          outcome={{ waitlist: isFull(now) && now.basics.approvalRequired, approvalRequired: now.basics.approvalRequired, paymentPending: Array.isArray(event.features) && event.features.includes("payment") && Number(workspace.price) > 0 }}
          verify={now.basics.verificationRequired} consentText={now.consentText} consentVersion={now.consentVersion} contact={now.contact || now.venueContact} focus={focus} />
      </div>
      {question ? <QuestionSteps eventId={eventId} at={question} seed={now} onClose={() => setQuestion(null)} onChanged={reload} onDone={(text, id) => { setDone(text); if (id) setFocus({ id }); }} /> : null}
      {intake ? <IntakeSteps eventId={eventId} start={intake} seed={now} can={can} onClose={() => setIntake(null)} onChanged={reload} /> : null}
    </ConsolePage>
  );
}

const Lead = ({ children }: { children: ReactNode }) => <span className={styles.lead}>{children}</span>;
