"use client";

// 부스 설정의 세 화면(부스 · 부스 지도 · 완주 경품)이 함께 쓰는 틀: 읽기, 끝난 일과 막힌 일 한 줄, 부스를 쓰지 않는 행사의 안내.

import { useState, type ReactNode } from "react";
import ProductLink from "../../../../ui/ProductLink";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import { consolePageHref } from "../../../console-navigation";
import { useBoardData, type BoardData } from "../live-board/use-board-data";
import { boothFactsOf, type BoothFacts } from "./booth-model";

const POLL_MS = 60000;

export type BoothPage = {
  eventId: string; facts: BoothFacts; eventName: string; slug: string; /** 계정 id → 이름. */ names: ReadonlyMap<string, string>;
  can: (command: string) => boolean; /** 부스를 바꿀 수 있는 계정이고 보관한 행사가 아니다. */ canEdit: boolean;
  reload: () => void; /** 끝난 일 한 줄을 화면 위에 보인다. 빈 글자는 지운다. */ tell: (text: string) => void;
};
type FrameParts = { description?: ReactNode; actions?: ReactNode; children: ReactNode };
export type BoothPageProps = { page: BoothPage; /** 제목 줄, 끝난 일 한 줄, 안내를 두르고 내용을 놓는다. */ frame: (parts: FrameParts) => ReactNode };
type FrameProps = { eventId: string; pageId: "booths" | "boothsMap" | "boothsGoal"; shape: "list" | "split" | "form"; failed: string; /** 다 읽은 뒤의 화면. */ render: (props: BoothPageProps) => ReactNode };

export default function BoothFrame(props: FrameProps) {
  const { eventId, pageId, shape, failed } = props;
  const { state, reload, stale } = useBoardData(eventId, failed, POLL_MS);
  if (state.kind === "ready") return <Ready key={eventId} {...props} data={state} stale={stale} reload={reload} />;
  return (
    <ConsolePage pageId={pageId} eventId={eventId}>
      {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape={shape} message="부스를 불러오고 있습니다." /> : <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={reload} />}
    </ConsolePage>
  );
}

function Ready({ eventId, pageId, render, data, stale, reload }: FrameProps & { data: Extract<BoardData, { kind: "ready" }>; stale: boolean; reload: () => void }) {
  const { model, event, workspace, boot } = data;
  const [done, setDone] = useState("");
  const facts = boothFactsOf(event, workspace);
  const archived = facts.stage === "ARCHIVED";
  const can = (command: string) => !archived && canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, command);
  /** 스위치를 누를 수 없는 계정에게 켜라고 하지 않는다. */
  const turnOn = can("event.features") ? "오른쪽 위의 「부스 사용」을 켜면" : "행사 설정 권한이 있는 사람이 「부스 사용」을 켜면";
  const names = new Map((Array.isArray(boot.accounts) ? (boot.accounts as Array<{ id?: unknown; name?: unknown } | null>) : []).flatMap((item) => (typeof item?.id === "string" && typeof item.name === "string" ? [[item.id, item.name] as const] : [])));
  const page: BoothPage = { eventId, facts, eventName: model.eventName, slug: model.eventSlug, names, can, canEdit: can("booth.save"), reload, tell: setDone };
  const frame = ({ description, actions, children }: FrameParts) => (
    <ConsolePage pageId={pageId} eventId={eventId} eventName={model.eventName || undefined} description={description} headerActions={actions}>
      <div aria-live="polite" aria-atomic="true">
        {done ? <ConsoleNotice tone="success" role="status" action={{ label: "닫기", onClick: () => setDone("") }}>{done}</ConsoleNotice> : null}
      </div>
      {stale ? <ConsoleNotice tone="warning" role="status" action={{ label: "다시 불러오기", onClick: reload }}>최신 내용을 불러오지 못했습니다. 아래는 마지막으로 읽은 내용입니다.</ConsoleNotice> : null}
      {archived ? <ConsoleNotice tone="info">보관한 행사라 볼 수만 있습니다.</ConsoleNotice>
        : !page.canEdit ? <ConsoleNotice tone="info">이 계정은 볼 수만 있습니다. 부스를 바꾸려면 담당 운영자에게 권한을 요청하세요.</ConsoleNotice> : null}
      {facts.using ? children : pageId === "booths" ? (
        <ConsoleEmptyState title="부스를 쓰지 않는 행사입니다" description={facts.booths.length ? `만들어 둔 부스 ${facts.booths.length}곳과 방문 기록은 그대로 있습니다. ${turnOn} 참가자 화면에 다시 나옵니다.` : `${turnOn} 참가자가 부스를 돌며 스탬프를 모을 수 있습니다.`} />
      ) : (
        <ConsoleEmptyState title="부스를 쓰지 않는 행사입니다" description="「부스」 화면에서 「부스 사용」을 켜면 여기도 쓸 수 있습니다." action={<ProductLink variant="secondary" href={consolePageHref("booths", eventId) ?? ""}>부스 화면으로 가기</ProductLink>} />
      )}
    </ConsolePage>
  );
  return <>{render({ page, frame })}</>;
}
