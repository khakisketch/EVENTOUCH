"use client";

// 부스 지도(시안 14): 왼쪽 그림의 번호와 오른쪽 목록이 짝이 맞는다. 위치는 하나 정할 때마다 바로 저장되고, 「게시」해야 참가자 휴대폰에 나온다.

import { useState, type MouseEvent, type ReactNode } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductLink from "../../../../ui/ProductLink";
import { axisName, mapDescription, parseMapPercent, percentText, type MapAxis } from "../../../../../lib/booth-map-position";
import { eulParticle, eunParticle, waParticle } from "../../../../../lib/korean-particle.cjs";
import BigRows, { BigRow } from "../../../console-ui/BigRows";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { UploadIcon } from "../../../console-ui/ConsoleIcons";
import RowMenu from "../../../console-ui/RowMenu";
import StepDialog, { QUIT_EDITING } from "../../../console-ui/StepDialog";
import { StepInput, StepRow } from "../../../console-ui/StepParts";
import { consolePageHref } from "../../../console-navigation";
import EventAsk, { type AskShared } from "../EventAsk";
import { eventFileUrl } from "../event-files";
import PhotoPick from "../settings/PhotoPick";
import { useEventSteps } from "../use-event-steps";
import BoothFrame, { type BoothPageProps } from "./BoothFrame";
import { boothFactsOf, boothName, mapIsOut, pictureCall, placeCall, placeOf, publishMapCall, unpublishMapCall, type Booth, type BoothFacts, type MapVersion } from "./booth-model";
import styles from "./booths.module.css";

type MapAt = { do: "picture" | "publish" | "unpublish" } | { do: "place"; id: string };
type Shared = AskShared<BoothFacts>;

/** 부스 지도에서 고칠 수 있는 그림 크기. 글자가 작은 배치도가 많아 다른 사진보다 크게 받는다. */
const MAP_PICTURE = { max: 600000, webp: true };

export default function BoothMap({ eventId }: { eventId: string }) {
  return <BoothFrame eventId={eventId} pageId="boothsMap" shape="split" failed="부스 지도를 불러오지 못했습니다." render={(props) => <MapPage {...props} />} />;
}

function MapPage({ page, frame }: BoothPageProps) {
  const { eventId, facts, can, reload, tell } = page;
  const [at, setAt] = useState<MapAt | null>(null);
  const { booths, draft, published } = facts;
  const canEdit = can("booth.map.save");
  const out = mapIsOut(facts);
  const ask = (next: MapAt) => { tell(""); setAt(next); };
  const line = !draft ? undefined : out ? (facts.stage === "DRAFT" ? "게시했습니다. 참가자 화면이 열리면 「행사 안내」에 나옵니다." : "참가자 휴대폰의 「행사 안내」에 나오는 중입니다.")
    : published ? "바꾼 내용이 아직 참가자 휴대폰에 나오지 않습니다." : "아직 참가자 휴대폰에 나오지 않습니다.";
  const button = (what: "picture" | "publish" | "unpublish", label: string, look: "primary" | "secondary", icon?: ReactNode) => (
    <ProductButton type="button" variant={look} icon={icon} aria-haspopup="dialog" data-map-do={what} onClick={() => ask({ do: what })}>{label}</ProductButton>
  );
  const shared: Shared = { eventId, parse: boothFactsOf, seed: facts, onClose: () => setAt(null), onChanged: reload, onDone: tell };
  return (
    <>
      {frame({
        description: facts.using ? line : undefined,
        actions: !facts.using || !canEdit ? null : !draft ? button("picture", "배치도 올리기", "primary", <UploadIcon />) : published && !out ? (
          // 셋을 나란히 두면 휴대폰에서 제목이 밀린다. 지금 할 일인 「게시」만 밖에 둔다.
          <>
            {button("publish", "게시", "primary")}
            <RowMenu name="부스 지도" items={[
              { key: "picture", label: "배치도 바꾸기", onSelect: () => ask({ do: "picture" }) },
              { key: "unpublish", label: "게시 내리기", onSelect: () => ask({ do: "unpublish" }) },
            ]} />
          </>
        ) : (
          <>
            {button("picture", "배치도 바꾸기", "secondary", <UploadIcon />)}
            {out ? button("unpublish", "게시 내리기", "secondary") : button("publish", "게시", "primary")}
          </>
        ),
        children: !draft ? (
          <ConsoleEmptyState title="아직 배치도가 없습니다" description={canEdit ? "「배치도 올리기」를 눌러 행사장 그림을 올리면, 그 위에 부스 위치를 정할 수 있습니다." : "담당 운영자가 올리면 여기에 보입니다."} />
        ) : (
          <div className={styles.mapPage} data-booth-map="">
            <div className={styles.mapBox}>
              <Picture eventId={eventId} map={draft} booths={booths} label={`부스 배치도. ${mapDescription(booths.map((booth) => ({ name: boothName(booth), point: placeOf(draft, booth.id) })))}`} />
            </div>
            {booths.length ? (
              <BigRows label="부스 위치" dense>
                {booths.map((booth, index) => {
                  const placed = placeOf(draft, booth.id);
                  const name = boothName(booth);
                  return (
                    <BigRow key={booth.id} data-row={booth.id} lead={<i className={styles.pin} data-off={placed ? undefined : ""}>{index + 1}</i>} title={name} note={placed ? undefined : "아직 위치가 없습니다"}
                      actions={canEdit ? <ProductButton type="button" variant={placed ? "ghost" : "secondary"} aria-haspopup="dialog" aria-label={`${name} ${placed ? "위치 바꾸기" : "위치 정하기"}`} onClick={() => ask({ do: "place", id: booth.id })}>{placed ? "위치 바꾸기" : "위치 정하기"}</ProductButton> : null} />
                  );
                })}
              </BigRows>
            ) : <ConsoleEmptyState title="아직 부스가 없습니다" description="부스를 먼저 만들면 여기서 위치를 정할 수 있습니다." action={<ProductLink variant="secondary" href={consolePageHref("booths", eventId) ?? ""}>부스 화면으로 가기</ProductLink>} />}
          </div>
        ),
      })}
      {at?.do === "picture" ? <PictureStep {...shared} /> : null}
      {at?.do === "place" ? <PlaceSteps {...shared} id={at.id} /> : null}
      {at?.do === "publish" ? <Publish {...shared} /> : null}
      {at?.do === "unpublish" ? (
        <EventAsk {...shared} danger yes="내리기" question="부스 지도를 내릴까요?" sub="참가자 휴대폰에서 지도가 사라집니다. 정해 둔 위치는 그대로 남아서 언제든 다시 게시할 수 있습니다."
          done="부스 지도를 내렸습니다." calls={(latest) => (latest.published ? [unpublishMapCall(latest)] : [])} />
      ) : null}
    </>
  );
}

/** 배치도 위에 번호를 얹은 그림. 번호는 오른쪽 목록의 순서와 같다. */
function Picture({ eventId, map, booths, label, now, onTap }: {
  eventId: string; map: MapVersion; booths: readonly Booth[]; label: string;
  /** 지금 정하고 있는 부스와 그 자리. */ now?: { id: string; point: { x: number; y: number } | null }; onTap?: (point: { x: number; y: number }) => void;
}) {
  const tap = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const inside = (value: number) => Math.min(1, Math.max(0, value));
    onTap?.({ x: inside((event.clientX - box.left) / box.width), y: inside((event.clientY - box.top) / box.height) });
  };
  return (
    <div className={styles.map} data-tap={onTap ? "" : undefined} data-map-picture="" onClick={onTap ? tap : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={eventFileUrl(eventId, map.fileId)} alt={label} decoding="async" draggable={false} />
      {booths.map((booth, index) => {
        const mine = now?.id === booth.id;
        const point = mine ? now.point : placeOf(map, booth.id);
        return point ? <i key={booth.id} className={styles.pin} data-now={mine || undefined} data-off={now && !mine ? "" : undefined} style={{ insetInlineStart: `${point.x * 100}%`, insetBlockStart: `${point.y * 100}%` }} aria-hidden="true">{index + 1}</i> : null;
      })}
    </div>
  );
}

function Publish(shared: Shared) {
  const { booths, draft, published } = shared.seed;
  const left = booths.filter((booth) => !placeOf(draft, booth.id)).map(boothName);
  return (
    <EventAsk {...shared} yes="게시하기" question={published ? "바꾼 지도를 참가자에게 보일까요?" : "부스 지도를 참가자에게 보일까요?"} sub="참가자 휴대폰의 「행사 안내」에 부스 이름과 함께 나옵니다."
      notes={left.length ? [`아직 위치가 없는 부스 ${left.length}곳은 지도에 나오지 않습니다: ${left.slice(0, 3).join(", ")}${left.length > 3 ? " 외" : ""}`] : []}
      done="부스 지도를 게시했습니다." calls={(latest) => (mapIsOut(latest) ? [] : latest.draft ? [publishMapCall(latest)] : "배치도가 없습니다. 창을 닫고 배치도를 먼저 올려 주세요.")} />
  );
}

/** 배치도 그림을 올리거나 바꾼다. */
function PictureStep({ eventId, seed, onClose, onChanged, onDone }: Shared) {
  const { busy, error, setError, run } = useEventSteps(eventId, boothFactsOf, onChanged, seed);
  const [picked, setPicked] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const placed = seed.draft?.points.length ?? 0;
  async function save() {
    if (!picked || !(await run((latest) => (latest.draft?.fileId === picked ? [] : [pictureCall(latest, picked)])))) return;
    onDone(seed.draft ? `배치도를 바꿨습니다.${placed ? " 부스 위치를 다시 정해 주세요." : ""}` : "배치도를 올렸습니다. 이제 부스 위치를 정해 주세요.");
    onClose();
  }
  return (
    <StepDialog stepKey="picture" question={seed.draft ? "어떤 그림으로 바꿀까요?" : "행사장 배치도를 올려 주세요"} busy={busy} error={error} onClose={onClose} quit={picked ? QUIT_EDITING : null}
      sub={placed ? `그림을 바꾸면 정해 둔 부스 위치 ${placed}곳을 다시 정해야 합니다.${seed.published ? " 「게시」하기 전까지 참가자에게는 지금 지도가 그대로 보입니다." : ""}` : "부스가 어디 있는지 보이는 그림이면 됩니다. PNG나 JPG로 올려 주세요."}
      primary={{ label: seed.draft ? "이 그림으로 바꾸기" : "이 그림으로 하기", disabled: !picked || loading, onPress: () => void save() }}>
      <PhotoPick eventId={eventId} name="배치도" limit={MAP_PICTURE} value={picked ? { fileId: picked, name: "" } : null} disabled={busy} onValue={(file) => setPicked(file?.fileId ?? null)} onBusy={setLoading} onError={setError} />
    </StepDialog>
  );
}

/** 그림을 눌러 자리를 정한다. 키보드로는 가로·세로를 숫자로 적는다. 처음 정할 때는 자리가 없는 다음 부스로 이어진다. */
function PlaceSteps({ id: first, eventId, seed, onClose, onChanged, onDone }: Shared & { id: string }) {
  const { facts, busy, error, setError, run } = useEventSteps(eventId, boothFactsOf, onChanged, seed);
  const now = facts ?? seed;
  const [id, setId] = useState(first);
  const [setCount, setSetCount] = useState(0);
  // 누른 자리는 그대로 저장하고, 칸에는 읽기 쉬운 숫자만 보인다. 숫자를 고치면 그 숫자가 자리가 된다.
  const [tapped, setTapped] = useState<Partial<Record<MapAxis, number>>>({});
  const [typed, setTyped] = useState<Partial<Record<MapAxis, string>>>({});
  const booth = now.booths.find((one) => one.id === id);
  const map = now.draft;
  if (!booth || !map) return <StepDialog stepKey="gone" small question={map ? "이미 없는 부스입니다" : "배치도가 없습니다"} sub="다른 곳에서 지웠습니다." onClose={onClose} primary={{ label: "확인", onPress: onClose }} />;
  const saved = placeOf(map, id);
  const name = boothName(booth);
  const shown = (axis: MapAxis): string => typed[axis] ?? (tapped[axis] !== undefined ? String(percentText(tapped[axis])) : saved ? String(percentText(saved[axis])) : "");
  const read = (axis: MapAxis): number | null => {
    if (typed[axis] !== undefined) { const result = parseMapPercent(typed[axis], axis); return result.ok ? result.value : null; }
    return tapped[axis] ?? saved?.[axis] ?? null;
  };
  const x = read("x"), y = read("y");
  const point = x === null || y === null ? null : { x, y };
  const same = !point || (saved !== null && saved.x === point.x && saved.y === point.y);
  const moved = Object.keys(tapped).length > 0 || Object.keys(typed).length > 0;
  const problem = (["x", "y"] as const).map((axis) => (typed[axis] ? parseMapPercent(typed[axis], axis) : null)).find((result) => result && !result.ok);
  const finish = (text: string) => { onDone(text); onClose(); };

  async function save(next: { x: number; y: number } | null) {
    const done = await run((latest) => { const call = placeCall(latest, id, next); return call ? [call] : "다른 곳에서 부스나 배치도를 지웠습니다. 창을 닫고 다시 확인해 주세요."; });
    if (!done) return;
    if (!next) { finish(`「${name}」${eulParticle(name)} 지도에서 뺐습니다.`); return; }
    // 이미 자리가 있던 부스를 옮긴 것이면 여기서 끝낸다.
    const left = saved ? undefined : done.facts.booths.find((one) => !placeOf(done.facts.draft, one.id));
    if (!left) { finish(setCount ? `부스 ${setCount + 1}곳의 위치를 정했습니다.` : `「${name}」 위치를 ${saved ? "바꿨습니다" : "정했습니다"}.`); return; }
    setSetCount(setCount + 1);
    setTapped({}); setTyped({}); setId(left.id);
  }
  const stop = () => { if (setCount) onDone(`부스 ${setCount}곳의 위치를 정했습니다.`); onClose(); };
  return (
    <StepDialog stepKey={`place-${id}`} wide question={`「${name}」${eunParticle(name)} 어디에 있나요?`} sub={`${setCount ? `앞에서 정한 ${setCount}곳은 저장했습니다. ` : ""}그림에서 부스 자리를 누르세요.`} busy={busy} error={error || (problem && !problem.ok ? problem.message : "")} onClose={stop} quit={moved ? QUIT_EDITING : null}
      primary={{ label: "이 자리로 정하기", disabled: same, onPress: () => { if (point) void save(point); } }}
      secondary={setCount ? { label: "나머지는 나중에", onPress: stop } : saved ? { label: "지도에서 빼기", onPress: () => void save(null) } : undefined}>
      <Picture eventId={eventId} map={map} booths={now.booths} now={{ id, point }} label={`부스 배치도. ${point ? `「${name}」${waParticle(name)} 다른 부스의 자리가 보입니다.` : "아직 이 부스의 자리가 없습니다."}`}
        onTap={(next) => { if (busy) return; setError(""); setTyped({}); setTapped(next); }} />
      <div className={styles.axes}>
        {(["x", "y"] as const).map((axis) => (
          <StepRow key={axis} lead={axisName(axis)} unit="%">
            <StepInput label={`${axisName(axis)} 위치`} look="count" numeric maxLength={3} value={shown(axis)} disabled={busy} onValue={(value) => { setError(""); setTyped({ ...typed, [axis]: value }); }} />
          </StepRow>
        ))}
      </div>
    </StepDialog>
  );
}
